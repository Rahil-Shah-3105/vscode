/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Range } from '../../core/range.js';
import { ITextModel } from '../../model.js';
import { ILanguageConfigurationService } from '../languageConfigurationRegistry.js';
import { createScopedLineTokens, ScopedLineTokens } from '../supports.js';
import { IVirtualModel } from '../autoIndent.js';
import { IViewLineTokens, LineTokens } from '../../tokens/lineTokens.js';
import { IndentRulesSupport } from './indentRules.js';
import { StandardTokenType } from '../../encodedTokenAttributes.js';
import { Position } from '../../core/position.js';

/**
 * This class is a wrapper class around {@link IndentRulesSupport}.
 * It processes the lines by removing the language configuration brackets from the regex, string and comment tokens.
 * It then calls into the {@link IndentRulesSupport} to validate the indentation conditions.
 */
export class ProcessedIndentRulesSupport {

	private readonly _indentRulesSupport: IndentRulesSupport;
	private readonly _indentationLineProcessor: IndentationLineProcessor;

	constructor(
		model: IVirtualModel,
		indentRulesSupport: IndentRulesSupport,
		languageConfigurationService: ILanguageConfigurationService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},indentRulesSupport=${indentRulesSupport},languageConfigurationService=${languageConfigurationService})`);
		this._indentRulesSupport = indentRulesSupport;
		this._indentationLineProcessor = new IndentationLineProcessor(model, languageConfigurationService);
	}

	/**
	 * Apply the new indentation and return whether the indentation level should be increased after the given line number
	 */
	public shouldIncrease(lineNumber: number, newIndentation?: string): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldIncrease(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		const processedLine = this._indentationLineProcessor.getProcessedLine(lineNumber, newIndentation);
		consoleObservableLogger.debug(`shouldIncrease(lineNumber=${lineNumber},newIndentation=${newIndentation}): processedLine → ${processedLine}`);
		consoleObservableLogger.debug(`<<< Exiting shouldIncrease(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		return this._indentRulesSupport.shouldIncrease(processedLine);
	}

	/**
	 * Apply the new indentation and return whether the indentation level should be decreased after the given line number
	 */
	public shouldDecrease(lineNumber: number, newIndentation?: string): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldDecrease(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		const processedLine = this._indentationLineProcessor.getProcessedLine(lineNumber, newIndentation);
		consoleObservableLogger.debug(`shouldDecrease(lineNumber=${lineNumber},newIndentation=${newIndentation}): processedLine → ${processedLine}`);
		consoleObservableLogger.debug(`<<< Exiting shouldDecrease(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		return this._indentRulesSupport.shouldDecrease(processedLine);
	}

	/**
	 * Apply the new indentation and return whether the indentation level should remain unchanged at the given line number
	 */
	public shouldIgnore(lineNumber: number, newIndentation?: string): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldIgnore(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		const processedLine = this._indentationLineProcessor.getProcessedLine(lineNumber, newIndentation);
		consoleObservableLogger.debug(`shouldIgnore(lineNumber=${lineNumber},newIndentation=${newIndentation}): processedLine → ${processedLine}`);
		consoleObservableLogger.debug(`<<< Exiting shouldIgnore(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		return this._indentRulesSupport.shouldIgnore(processedLine);
	}

	/**
	 * Apply the new indentation and return whether the indentation level should increase on the line after the given line number
	 */
	public shouldIndentNextLine(lineNumber: number, newIndentation?: string): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldIndentNextLine(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		const processedLine = this._indentationLineProcessor.getProcessedLine(lineNumber, newIndentation);
		consoleObservableLogger.debug(`shouldIndentNextLine(lineNumber=${lineNumber},newIndentation=${newIndentation}): processedLine → ${processedLine}`);
		consoleObservableLogger.debug(`<<< Exiting shouldIndentNextLine(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
		return this._indentRulesSupport.shouldIndentNextLine(processedLine);
	}

}

/**
 * This class fetches the processed text around a range which can be used for indentation evaluation.
 * It returns:
 * - The processed text before the given range and on the same start line
 * - The processed text after the given range and on the same end line
 * - The processed text on the previous line
 */
export class IndentationContextProcessor {

	private readonly model: ITextModel;
	private readonly indentationLineProcessor: IndentationLineProcessor;

	constructor(
		model: ITextModel,
		languageConfigurationService: ILanguageConfigurationService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},languageConfigurationService=${languageConfigurationService})`);
		this.model = model;
		this.indentationLineProcessor = new IndentationLineProcessor(model, languageConfigurationService);
		consoleObservableLogger.debug(`<<< Exiting constructor(model=${model},languageConfigurationService=${languageConfigurationService})`);
	}

	/**
	 * Returns the processed text, stripped from the language configuration brackets within the string, comment and regex tokens, around the given range
	 */
	getProcessedTokenContextAroundRange(range: Range): {
		beforeRangeProcessedTokens: IViewLineTokens;
		afterRangeProcessedTokens: IViewLineTokens;
		previousLineProcessedTokens: IViewLineTokens;
	} {
		const beforeRangeProcessedTokens = this._getProcessedTokensBeforeRange(range);
		const afterRangeProcessedTokens = this._getProcessedTokensAfterRange(range);
		const previousLineProcessedTokens = this._getProcessedPreviousLineTokens(range);
		return { beforeRangeProcessedTokens, afterRangeProcessedTokens, previousLineProcessedTokens };
	}

	private _getProcessedTokensBeforeRange(range: Range): IViewLineTokens {
		this.model.tokenization.forceTokenization(range.startLineNumber);
		const lineTokens = this.model.tokenization.getLineTokens(range.startLineNumber);
		const scopedLineTokens = createScopedLineTokens(lineTokens, range.startColumn - 1);
		let slicedTokens: IViewLineTokens;
		if (isLanguageDifferentFromLineStart(this.model, range.getStartPosition())) {
			consoleObservableLogger.debug(`>>> Entering _getProcessedTokensBeforeRange(range=${range})`);
			const columnIndexWithinScope = (range.startColumn - 1) - scopedLineTokens.firstCharOffset;
			const firstCharacterOffset = scopedLineTokens.firstCharOffset;
			consoleObservableLogger.debug(`_getProcessedTokensBeforeRange(range=${range}): columnIndexWithinScope → ${columnIndexWithinScope}`);
			const lastCharacterOffset = firstCharacterOffset + columnIndexWithinScope;
			consoleObservableLogger.debug(`<<< Exiting _getProcessedTokensBeforeRange(range=${range})`);
			slicedTokens = lineTokens.sliceAndInflate(firstCharacterOffset, lastCharacterOffset, 0);
		} else {
			const columnWithinLine = range.startColumn - 1;
			slicedTokens = lineTokens.sliceAndInflate(0, columnWithinLine, 0);
		}
		const processedTokens = this.indentationLineProcessor.getProcessedTokens(slicedTokens);
		return processedTokens;
	}

	private _getProcessedTokensAfterRange(range: Range): IViewLineTokens {
		consoleObservableLogger.debug(`>>> Entering _getProcessedTokensAfterRange(range=${range})`);
		const position: Position = range.isEmpty() ? range.getStartPosition() : range.getEndPosition();
		this.model.tokenization.forceTokenization(position.lineNumber);
		const lineTokens = this.model.tokenization.getLineTokens(position.lineNumber);
		const scopedLineTokens = createScopedLineTokens(lineTokens, position.column - 1);
		const columnIndexWithinScope = position.column - 1 - scopedLineTokens.firstCharOffset;
		const firstCharacterOffset = scopedLineTokens.firstCharOffset + columnIndexWithinScope;
		const lastCharacterOffset = scopedLineTokens.firstCharOffset + scopedLineTokens.getLineLength();
		consoleObservableLogger.debug(`_getProcessedTokensAfterRange(range=${range}): lastCharacterOffset → ${lastCharacterOffset}`);
		const slicedTokens = lineTokens.sliceAndInflate(firstCharacterOffset, lastCharacterOffset, 0);
		const processedTokens = this.indentationLineProcessor.getProcessedTokens(slicedTokens);
		consoleObservableLogger.debug(`<<< Exiting _getProcessedTokensAfterRange(range=${range})`);
		return processedTokens;
	}

	private _getProcessedPreviousLineTokens(range: Range): IViewLineTokens {
		const getScopedLineTokensAtEndColumnOfLine = (lineNumber: number): ScopedLineTokens => {
			consoleObservableLogger.debug(`>>> Entering _getProcessedPreviousLineTokens(range=${range})`);
			this.model.tokenization.forceTokenization(lineNumber);
			consoleObservableLogger.debug(`>>> Entering getScopedLineTokensAtEndColumnOfLine(lineNumber=${lineNumber})`);
			const lineTokens = this.model.tokenization.getLineTokens(lineNumber);
			const endColumnOfLine = this.model.getLineMaxColumn(lineNumber) - 1;
			consoleObservableLogger.debug(`getScopedLineTokensAtEndColumnOfLine(lineNumber=${lineNumber}): endColumnOfLine → ${endColumnOfLine}`);
			const scopedLineTokensAtEndColumn = createScopedLineTokens(lineTokens, endColumnOfLine);
			consoleObservableLogger.debug(`<<< Exiting _getProcessedPreviousLineTokens(range=${range})`);
			return scopedLineTokensAtEndColumn;
		};

		this.model.tokenization.forceTokenization(range.startLineNumber);
		const lineTokens = this.model.tokenization.getLineTokens(range.startLineNumber);
		const scopedLineTokens = createScopedLineTokens(lineTokens, range.startColumn - 1);
		const emptyTokens = LineTokens.createEmpty('', scopedLineTokens.languageIdCodec);
		const previousLineNumber = range.startLineNumber - 1;
		const isFirstLine = previousLineNumber === 0;
		if (isFirstLine) {
			return emptyTokens;
		}
		const canScopeExtendOnPreviousLine = scopedLineTokens.firstCharOffset === 0;
		if (!canScopeExtendOnPreviousLine) {
			return emptyTokens;
		}
		const scopedLineTokensAtEndColumnOfPreviousLine = getScopedLineTokensAtEndColumnOfLine(previousLineNumber);
		const doesLanguageContinueOnPreviousLine = scopedLineTokens.languageId === scopedLineTokensAtEndColumnOfPreviousLine.languageId;
		if (!doesLanguageContinueOnPreviousLine) {
			return emptyTokens;
		}
		const previousSlicedLineTokens = scopedLineTokensAtEndColumnOfPreviousLine.toIViewLineTokens();
		const processedTokens = this.indentationLineProcessor.getProcessedTokens(previousSlicedLineTokens);
		return processedTokens;
	}
}

/**
 * This class performs the actual processing of the indentation lines.
 * The brackets of the language configuration are removed from the regex, string and comment tokens.
 */
class IndentationLineProcessor {

	constructor(
		private readonly model: IVirtualModel,
		private readonly languageConfigurationService: ILanguageConfigurationService
	) { }

	/**
	 * Get the processed line for the given line number and potentially adjust the indentation level.
	 * Remove the language configuration brackets from the regex, string and comment tokens.
	 */
	getProcessedLine(lineNumber: number, newIndentation?: string): string {
		const replaceIndentation = (line: string, newIndentation: string): string => {
			consoleObservableLogger.debug(`>>> Entering getProcessedLine(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
			const currentIndentation = strings.getLeadingWhitespace(line);
			consoleObservableLogger.debug(`>>> Entering replaceIndentation(line=${line},newIndentation=${newIndentation})`);
			const adjustedLine = newIndentation + line.substring(currentIndentation.length);
			consoleObservableLogger.debug(`replaceIndentation(line=${line},newIndentation=${newIndentation}): adjustedLine → ${adjustedLine}`);
			consoleObservableLogger.debug(`<<< Exiting getProcessedLine(lineNumber=${lineNumber},newIndentation=${newIndentation})`);
			return adjustedLine;
		};

		this.model.tokenization.forceTokenization?.(lineNumber);
		const tokens = this.model.tokenization.getLineTokens(lineNumber);
		let processedLine = this.getProcessedTokens(tokens).getLineContent();
		consoleObservableLogger.debug(`getProcessedLine(lineNumber=${lineNumber},newIndentation=${newIndentation}): processedLine → ${processedLine}`);
		if (newIndentation !== undefined) {
			processedLine = replaceIndentation(processedLine, newIndentation);
		}
		return processedLine;
	}

	/**
	 * Process the line with the given tokens, remove the language configuration brackets from the regex, string and comment tokens.
	 */
	getProcessedTokens(tokens: IViewLineTokens): IViewLineTokens {

		const shouldRemoveBracketsFromTokenType = (tokenType: StandardTokenType): boolean => {
			return tokenType === StandardTokenType.String
				|| tokenType === StandardTokenType.RegEx
				|| tokenType === StandardTokenType.Comment;
		};

		const languageId = tokens.getLanguageId(0);
		const bracketsConfiguration = this.languageConfigurationService.getLanguageConfiguration(languageId).bracketsNew;
		const bracketsRegExp = bracketsConfiguration.getBracketRegExp({ global: true });
		const textAndMetadata: { text: string; metadata: number }[] = [];
		tokens.forEach((tokenIndex: number) => {
			const tokenType = tokens.getStandardTokenType(tokenIndex);
			let text = tokens.getTokenText(tokenIndex);
			if (shouldRemoveBracketsFromTokenType(tokenType)) {
				text = text.replace(bracketsRegExp, '');
			}
			const metadata = tokens.getMetadata(tokenIndex);
			textAndMetadata.push({ text, metadata });
		});
		const processedLineTokens = LineTokens.createFromTextAndMetadata(textAndMetadata, tokens.languageIdCodec);
		return processedLineTokens;
	}
}

export function isLanguageDifferentFromLineStart(model: ITextModel, position: Position): boolean {
	consoleObservableLogger.debug(`>>> Entering isLanguageDifferentFromLineStart(model=${model},position=${position})`);
	model.tokenization.forceTokenization(position.lineNumber);
	const lineTokens = model.tokenization.getLineTokens(position.lineNumber);
	const scopedLineTokens = createScopedLineTokens(lineTokens, position.column - 1);
	const doesScopeStartAtOffsetZero = scopedLineTokens.firstCharOffset === 0;
	const isScopedLanguageEqualToFirstLanguageOnLine = lineTokens.getLanguageId(0) === scopedLineTokens.languageId;
	consoleObservableLogger.debug(`isLanguageDifferentFromLineStart(model=${model},position=${position}): isScopedLanguageEqualToFirstLanguageOnLine → ${isScopedLanguageEqualToFirstLanguageOnLine}`);
	const languageIsDifferentFromLineStart = !doesScopeStartAtOffsetZero && !isScopedLanguageEqualToFirstLanguageOnLine;
	consoleObservableLogger.debug(`<<< Exiting isLanguageDifferentFromLineStart(model=${model},position=${position})`);
	return languageIsDifferentFromLineStart;
}
