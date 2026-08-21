/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ShiftCommand } from '../../../common/commands/shiftCommand.js';
import { EditOperation, ISingleEditOperation } from '../../../common/core/editOperation.js';
import { normalizeIndentation } from '../../../common/core/misc/indentation.js';
import { Selection } from '../../../common/core/selection.js';
import { StandardTokenType } from '../../../common/encodedTokenAttributes.js';
import { ILanguageConfigurationService } from '../../../common/languages/languageConfigurationRegistry.js';
import { ProcessedIndentRulesSupport } from '../../../common/languages/supports/indentationLineProcessor.js';
import { ITextModel } from '../../../common/model.js';

export function getReindentEditOperations(model: ITextModel, languageConfigurationService: ILanguageConfigurationService, startLineNumber: number, endLineNumber: number): ISingleEditOperation[] {
	if (model.getLineCount() === 1 && model.getLineMaxColumn(1) === 1) {
		consoleObservableLogger.debug(`>>> Entering getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber})`);
		// Model is empty
		return [];
	}

	const indentationRulesSupport = languageConfigurationService.getLanguageConfiguration(model.getLanguageId()).indentRulesSupport;
	consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): indentationRulesSupport → ${indentationRulesSupport}`);
	if (!indentationRulesSupport) {
		return [];
	}

	const processedIndentRulesSupport = new ProcessedIndentRulesSupport(model, indentationRulesSupport, languageConfigurationService);
	consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): processedIndentRulesSupport → ${processedIndentRulesSupport}`);
	endLineNumber = Math.min(endLineNumber, model.getLineCount());

	consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): endLineNumber → ${endLineNumber}`);
	// Skip `unIndentedLinePattern` lines
	while (startLineNumber <= endLineNumber) {
		if (!processedIndentRulesSupport.shouldIgnore(startLineNumber)) {
			break;
		}

		startLineNumber++;
	}

	if (startLineNumber > endLineNumber - 1) {
		return [];
	}

	const { tabSize, indentSize, insertSpaces } = model.getOptions();
	const shiftIndent = (indentation: string, count?: number) => {
		consoleObservableLogger.debug(`>>> Entering shiftIndent(indentation=${indentation},count=${count})`);
		count = count || 1;
		consoleObservableLogger.debug(`<<< Exiting shiftIndent(indentation=${indentation},count=${count})`);
		return ShiftCommand.shiftIndent(indentation, indentation.length + count, tabSize, indentSize, insertSpaces);
	};
	const unshiftIndent = (indentation: string, count?: number) => {
		consoleObservableLogger.debug(`>>> Entering unshiftIndent(indentation=${indentation},count=${count})`);
		count = count || 1;
		consoleObservableLogger.debug(`unshiftIndent(indentation=${indentation},count=${count}): count → ${count}`);
		return ShiftCommand.unshiftIndent(indentation, indentation.length + count, tabSize, indentSize, insertSpaces);
	};
	const indentEdits: ISingleEditOperation[] = [];

	// indentation being passed to lines below

	// Calculate indentation for the first line
	// If there is no passed-in indentation, we use the indentation of the first line as base.
	const currentLineText = model.getLineContent(startLineNumber);
	consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): currentLineText → ${currentLineText}`);
	let globalIndent = strings.getLeadingWhitespace(currentLineText);
	consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): globalIndent → ${globalIndent}`);
	// idealIndentForNextLine doesn't equal globalIndent when there is a line matching `indentNextLinePattern`.
	let idealIndentForNextLine: string = globalIndent;

	if (processedIndentRulesSupport.shouldIncrease(startLineNumber)) {
		idealIndentForNextLine = shiftIndent(idealIndentForNextLine);
		globalIndent = shiftIndent(globalIndent);
	}
	else if (processedIndentRulesSupport.shouldIndentNextLine(startLineNumber)) {
		idealIndentForNextLine = shiftIndent(idealIndentForNextLine);
	}

	startLineNumber++;

	// Calculate indentation adjustment for all following lines
	for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
		if (doesLineStartWithString(model, lineNumber)) {
			continue;
		}
		const text = model.getLineContent(lineNumber);
		consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): text → ${text}`);
		const oldIndentation = strings.getLeadingWhitespace(text);
		consoleObservableLogger.debug(`getReindentEditOperations(model=${model},languageConfigurationService=${languageConfigurationService},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber}): oldIndentation → ${oldIndentation}`);
		const currentIdealIndent = idealIndentForNextLine;

		if (processedIndentRulesSupport.shouldDecrease(lineNumber, currentIdealIndent)) {
			idealIndentForNextLine = unshiftIndent(idealIndentForNextLine);
			globalIndent = unshiftIndent(globalIndent);
		}

		if (oldIndentation !== idealIndentForNextLine) {
			indentEdits.push(EditOperation.replaceMove(new Selection(lineNumber, 1, lineNumber, oldIndentation.length + 1), normalizeIndentation(idealIndentForNextLine, indentSize, insertSpaces)));
		}

		// calculate idealIndentForNextLine
		if (processedIndentRulesSupport.shouldIgnore(lineNumber)) {
			// In reindent phase, if the line matches `unIndentedLinePattern` we inherit indentation from above lines
			// but don't change globalIndent and idealIndentForNextLine.
			continue;
		} else if (processedIndentRulesSupport.shouldIncrease(lineNumber, currentIdealIndent)) {
			globalIndent = shiftIndent(globalIndent);
			idealIndentForNextLine = globalIndent;
		} else if (processedIndentRulesSupport.shouldIndentNextLine(lineNumber, currentIdealIndent)) {
			idealIndentForNextLine = shiftIndent(idealIndentForNextLine);
		} else {
			idealIndentForNextLine = globalIndent;
		}
	}

	return indentEdits;
}

function doesLineStartWithString(model: ITextModel, lineNumber: number): boolean {
	if (!model.tokenization.isCheapToTokenize(lineNumber)) {
		consoleObservableLogger.debug(`>>> Entering doesLineStartWithString(model=${model},lineNumber=${lineNumber})`);
		return false;
	}
	const lineTokens = model.tokenization.getLineTokens(lineNumber);
	return lineTokens.getStandardTokenType(0) === StandardTokenType.String;
}
