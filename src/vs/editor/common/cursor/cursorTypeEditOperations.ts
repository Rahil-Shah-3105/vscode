/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../base/common/charCode.js';
import { onUnexpectedError } from '../../../base/common/errors.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ReplaceCommand, ReplaceCommandWithOffsetCursorState, ReplaceCommandWithoutChangingPosition, ReplaceCommandThatPreservesSelection, ReplaceOvertypeCommand, ReplaceOvertypeCommandOnCompositionEnd } from '../commands/replaceCommand.js';
import { ShiftCommand } from '../commands/shiftCommand.js';
import { SurroundSelectionCommand } from '../commands/surroundSelectionCommand.js';
import { CursorConfiguration, EditOperationResult, EditOperationType, ICursorSimpleModel, isQuote } from '../cursorCommon.js';
import { WordCharacterClass, getMapForWordSeparators } from '../core/wordCharacterClassifier.js';
import { Range } from '../core/range.js';
import { Selection } from '../core/selection.js';
import { Position } from '../core/position.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../editorCommon.js';
import { ITextModel } from '../model.js';
import { EnterAction, IndentAction, StandardAutoClosingPairConditional } from '../languages/languageConfiguration.js';
import { getIndentationAtPosition } from '../languages/languageConfigurationRegistry.js';
import { IElectricAction } from '../languages/supports/electricCharacter.js';
import { EditorAutoClosingStrategy, EditorAutoIndentStrategy } from '../config/editorOptions.js';
import { createScopedLineTokens } from '../languages/supports.js';
import { getIndentActionForType, getIndentForEnter, getInheritIndentForLine } from '../languages/autoIndent.js';
import { getEnterAction } from '../languages/enterAction.js';
import { CompositionOutcome } from './cursorTypeOperations.js';

export class AutoIndentOperation {

	public static getEdits(config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string, isDoingComposition: boolean): EditOperationResult | undefined {
		if (!isDoingComposition && this._isAutoIndentType(config, model, selections)) {
			consoleObservableLogger.debug(`>>> Entering getEdits(config=${config},model=${model},selections=${selections},ch=${ch},isDoingComposition=${isDoingComposition})`);
			const indentationForSelections: { selection: Selection; indentation: string }[] = [];
			for (const selection of selections) {
				const indentation = this._findActualIndentationForSelection(config, model, selection, ch);
				consoleObservableLogger.debug(`getEdits(config=${config},model=${model},selections=${selections},ch=${ch},isDoingComposition=${isDoingComposition}): indentation → ${indentation}`);
				if (indentation === null) {
					// Auto indentation failed
					return;
				}
				indentationForSelections.push({ selection, indentation });
			}
			const autoClosingPairClose = AutoClosingOpenCharTypeOperation.getAutoClosingPairClose(config, model, selections, ch, false);
			consoleObservableLogger.debug(`<<< Exiting getEdits(config=${config},model=${model},selections=${selections},ch=${ch},isDoingComposition=${isDoingComposition})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped},isDoingComposition=${isDoingComposition})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(config=${config},compositions=${compositions})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},ch=${ch},isDoingComposition=${isDoingComposition})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(config=${config},prevEditOperationType=${prevEditOperationType},selections=${selections},ch=${ch},isDoingComposition=${isDoingComposition})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine},multicursorText=${multicursorText})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(prevEditOperationType=${prevEditOperationType},selections=${selections},str=${str})`);
			consoleObservableLogger.debug(`getEdits(config=${config},model=${model},selections=${selections},ch=${ch},isDoingComposition=${isDoingComposition}): autoClosingPairClose → ${autoClosingPairClose}`);
			return this._getIndentationAndAutoClosingPairEdits(config, model, indentationForSelections, ch, autoClosingPairClose);
		}
		return;
	}

	private static _isAutoIndentType(config: CursorConfiguration, model: ITextModel, selections: Selection[]): boolean {
		if (config.autoIndent < EditorAutoIndentStrategy.Full) {
			consoleObservableLogger.debug(`>>> Entering _isAutoIndentType(config=${config},model=${model},selections=${selections})`);
			consoleObservableLogger.debug(`<<< Exiting _isAutoIndentType(config=${config},model=${model},selections=${selections})`);
			return false;
		}
		for (let i = 0, len = selections.length; i < len; i++) {
			if (!model.tokenization.isCheapToTokenize(selections[i].getEndPosition().lineNumber)) {
				return false;
			}
		}
		return true;
	}

	private static _findActualIndentationForSelection(config: CursorConfiguration, model: ITextModel, selection: Selection, ch: string): string | null {
		const actualIndentation = getIndentActionForType(config, model, selection, ch, {
			shiftIndent: (indentation) => {
				consoleObservableLogger.debug(`>>> Entering _findActualIndentationForSelection(config=${config},model=${model},selection=${selection},ch=${ch})`);
				return shiftIndent(config, indentation);
			},
			unshiftIndent: (indentation) => {
				return unshiftIndent(config, indentation);
			},
		}, config.languageConfigurationService);

		if (actualIndentation === null) {
			return null;
		}

		const currentIndentation = getIndentationAtPosition(model, selection.startLineNumber, selection.startColumn);
		if (actualIndentation === config.normalizeIndentation(currentIndentation)) {
		consoleObservableLogger.debug(`_findActualIndentationForSelection(config=${config},model=${model},selection=${selection},ch=${ch}): currentIndentation → ${currentIndentation}`);
			return null;
		}
		return actualIndentation;
	}

	private static _getIndentationAndAutoClosingPairEdits(config: CursorConfiguration, model: ITextModel, indentationForSelections: { selection: Selection; indentation: string }[], ch: string, autoClosingPairClose: string | null): EditOperationResult {
		const commands: ICommand[] = indentationForSelections.map(({ selection, indentation }) => {
			consoleObservableLogger.debug(`>>> Entering _getIndentationAndAutoClosingPairEdits(config=${config},model=${model},indentationForSelections=${indentationForSelections},ch=${ch},autoClosingPairClose=${autoClosingPairClose})`);
			if (autoClosingPairClose !== null) {
				// Apply both auto closing pair edits and auto indentation edits
				const indentationEdit = this._getEditFromIndentationAndSelection(config, model, indentation, selection, ch, false);
				return new TypeWithIndentationAndAutoClosingCommand(indentationEdit, selection, ch, autoClosingPairClose);
			} else {
				// Apply only auto indentation edits
				const indentationEdit = this._getEditFromIndentationAndSelection(config, model, indentation, selection, ch, true);
				consoleObservableLogger.debug(`_getIndentationAndAutoClosingPairEdits(config=${config},model=${model},indentationForSelections=${indentationForSelections},ch=${ch},autoClosingPairClose=${autoClosingPairClose}): indentationEdit → ${indentationEdit}`);
				return typeCommand(indentationEdit.range, indentationEdit.text, false);
			consoleObservableLogger.debug(`<<< Exiting _getIndentationAndAutoClosingPairEdits(config=${config},model=${model},indentationForSelections=${indentationForSelections},ch=${ch},autoClosingPairClose=${autoClosingPairClose})`);
			}
		});
		const editOptions = { shouldPushStackElementBefore: true, shouldPushStackElementAfter: false };
		return new EditOperationResult(EditOperationType.TypingOther, commands, editOptions);
	}

	private static _getEditFromIndentationAndSelection(config: CursorConfiguration, model: ITextModel, indentation: string, selection: Selection, ch: string, includeChInEdit: boolean = true): { range: Range; text: string } {
		const startLineNumber = selection.startLineNumber;
		const firstNonWhitespaceColumn = model.getLineFirstNonWhitespaceColumn(startLineNumber);
		consoleObservableLogger.debug(`_getEditFromIndentationAndSelection(config=${config},model=${model},indentation=${indentation},selection=${selection},ch=${ch},includeChInEdit=${includeChInEdit}): firstNonWhitespaceColumn → ${firstNonWhitespaceColumn}`);
		let text: string = config.normalizeIndentation(indentation);
		if (firstNonWhitespaceColumn !== 0) {
			consoleObservableLogger.debug(`>>> Entering _getEditFromIndentationAndSelection(config=${config},model=${model},indentation=${indentation},selection=${selection},ch=${ch},includeChInEdit=${includeChInEdit})`);
			const startLine = model.getLineContent(startLineNumber);
			text += startLine.substring(firstNonWhitespaceColumn - 1, selection.startColumn - 1);
			consoleObservableLogger.debug(`<<< Exiting _getEditFromIndentationAndSelection(config=${config},model=${model},indentation=${indentation},selection=${selection},ch=${ch},includeChInEdit=${includeChInEdit})`);
			consoleObservableLogger.debug(`_getEditFromIndentationAndSelection(config=${config},model=${model},indentation=${indentation},selection=${selection},ch=${ch},includeChInEdit=${includeChInEdit}): startLine → ${startLine}`);
		}
		text += includeChInEdit ? ch : '';
		const range = new Range(startLineNumber, 1, selection.endLineNumber, selection.endColumn);
		consoleObservableLogger.debug(`_getEditFromIndentationAndSelection(config=${config},model=${model},indentation=${indentation},selection=${selection},ch=${ch},includeChInEdit=${includeChInEdit}): range → ${range}`);
		return { range, text };
	}
}

export class AutoClosingOvertypeOperation {

	public static getEdits(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selections: Selection[], autoClosedCharacters: Range[], ch: string): EditOperationResult | undefined {
		if (isAutoClosingOvertype(config, model, selections, autoClosedCharacters, ch)) {
			return this._runAutoClosingOvertype(prevEditOperationType, selections, ch);
		}
		return;
	}

	private static _runAutoClosingOvertype(prevEditOperationType: EditOperationType, selections: Selection[], ch: string): EditOperationResult {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _runAutoClosingOvertype(prevEditOperationType=${prevEditOperationType},selections=${selections},ch=${ch})`);
			const selection = selections[i];
			const position = selection.getPosition();
			consoleObservableLogger.debug(`_runAutoClosingOvertype(prevEditOperationType=${prevEditOperationType},selections=${selections},ch=${ch}): position → ${position}`);
			const typeSelection = new Range(position.lineNumber, position.column, position.lineNumber, position.column + 1);
			commands[i] = new ReplaceCommand(typeSelection, ch);
			consoleObservableLogger.debug(`_runAutoClosingOvertype(prevEditOperationType=${prevEditOperationType},selections=${selections},ch=${ch}): typeSelection → ${typeSelection}`);
		}
		return new EditOperationResult(EditOperationType.TypingOther, commands, {
			shouldPushStackElementBefore: shouldPushStackElementBetween(prevEditOperationType, EditOperationType.TypingOther),
			shouldPushStackElementAfter: false
		});
	}
}

export class AutoClosingOvertypeWithInterceptorsOperation {

	public static getEdits(config: CursorConfiguration, model: ITextModel, selections: Selection[], autoClosedCharacters: Range[], ch: string): EditOperationResult | undefined {
		if (isAutoClosingOvertype(config, model, selections, autoClosedCharacters, ch)) {
			// Unfortunately, the close character is at this point "doubled", so we need to delete it...
			const commands = selections.map(s => new ReplaceCommand(new Range(s.positionLineNumber, s.positionColumn, s.positionLineNumber, s.positionColumn + 1), '', false));
			return new EditOperationResult(EditOperationType.TypingOther, commands, {
				shouldPushStackElementBefore: true,
				shouldPushStackElementAfter: false
			});
		}
		return;
	}
}

export class AutoClosingOpenCharTypeOperation {

	public static getEdits(config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string, chIsAlreadyTyped: boolean, isDoingComposition: boolean): EditOperationResult | undefined {
		if (!isDoingComposition) {
			const autoClosingPairClose = this.getAutoClosingPairClose(config, model, selections, ch, chIsAlreadyTyped);
			if (autoClosingPairClose !== null) {
				return this._runAutoClosingOpenCharType(selections, ch, chIsAlreadyTyped, autoClosingPairClose);
			}
		}
		return;
	}

	private static _runAutoClosingOpenCharType(selections: Selection[], ch: string, chIsAlreadyTyped: boolean, autoClosingPairClose: string): EditOperationResult {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _runAutoClosingOpenCharType(selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped},autoClosingPairClose=${autoClosingPairClose})`);
			const selection = selections[i];
			consoleObservableLogger.debug(`<<< Exiting _runAutoClosingOpenCharType(selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped},autoClosingPairClose=${autoClosingPairClose})`);
			commands[i] = new TypeWithAutoClosingCommand(selection, ch, !chIsAlreadyTyped, autoClosingPairClose);
		}
		return new EditOperationResult(EditOperationType.TypingOther, commands, {
			shouldPushStackElementBefore: true,
			shouldPushStackElementAfter: false
		});
	}

	public static getAutoClosingPairClose(config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string, chIsAlreadyTyped: boolean): string | null {
		for (const selection of selections) {
			consoleObservableLogger.debug(`>>> Entering getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped})`);
			if (!selection.isEmpty()) {
				return null;
			consoleObservableLogger.debug(`<<< Exiting getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped})`);
			}
		}
		// This method is called both when typing (regularly) and when composition ends
		// This means that we need to work with a text buffer where sometimes `ch` is not
		// there (it is being typed right now) or with a text buffer where `ch` has already been typed
		//
		// In order to avoid adding checks for `chIsAlreadyTyped` in all places, we will work
		// with two conceptual positions, the position before `ch` and the position after `ch`
		//
		const positions: { lineNumber: number; beforeColumn: number; afterColumn: number }[] = selections.map((s) => {
			const position = s.getPosition();
			consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): position → ${position}`);
			if (chIsAlreadyTyped) {
				return { lineNumber: position.lineNumber, beforeColumn: position.column - ch.length, afterColumn: position.column };
			} else {
				return { lineNumber: position.lineNumber, beforeColumn: position.column, afterColumn: position.column };
			}
		});
		// Find the longest auto-closing open pair in case of multiple ending in `ch`
		// e.g. when having [f","] and [","], it picks [f","] if the character before is f
		const pair = this._findAutoClosingPairOpen(config, model, positions.map(p => new Position(p.lineNumber, p.beforeColumn)), ch);
		consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): pair → ${pair}`);
		if (!pair) {
			return null;
		}
		let autoCloseConfig: EditorAutoClosingStrategy;
		let shouldAutoCloseBefore: (ch: string) => boolean;

		const chIsQuote = isQuote(ch);
		consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): chIsQuote → ${chIsQuote}`);
		if (chIsQuote) {
			autoCloseConfig = config.autoClosingQuotes;
			shouldAutoCloseBefore = config.shouldAutoCloseBefore.quote;
		} else {
			const pairIsForComments = config.blockCommentStartToken ? pair.open.includes(config.blockCommentStartToken) : false;
			consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): pairIsForComments → ${pairIsForComments}`);
			if (pairIsForComments) {
				autoCloseConfig = config.autoClosingComments;
				shouldAutoCloseBefore = config.shouldAutoCloseBefore.comment;
			} else {
				autoCloseConfig = config.autoClosingBrackets;
				shouldAutoCloseBefore = config.shouldAutoCloseBefore.bracket;
			}
		}
		if (autoCloseConfig === 'never') {
			return null;
		}
		// Sometimes, it is possible to have two auto-closing pairs that have a containment relationship
		// e.g. when having [(,)] and [(*,*)]
		// - when typing (, the resulting state is (|)
		// - when typing *, the desired resulting state is (*|*), not (*|*))
		const containedPair = this._findContainedAutoClosingPair(config, pair);
		const containedPairClose = containedPair ? containedPair.close : '';
		let isContainedPairPresent = true;
		consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): containedPair → ${containedPair}`);
		consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): containedPairClose → ${containedPairClose}`);
		consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): isContainedPairPresent → ${isContainedPairPresent}`);

		for (const position of positions) {
			const { lineNumber, beforeColumn, afterColumn } = position;
			const lineText = model.getLineContent(lineNumber);
			consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): lineText → ${lineText}`);
			const lineBefore = lineText.substring(0, beforeColumn - 1);
			consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): lineBefore → ${lineBefore}`);
			const lineAfter = lineText.substring(afterColumn - 1);
			consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): lineAfter → ${lineAfter}`);

			if (!lineAfter.startsWith(containedPairClose)) {
				isContainedPairPresent = false;
			}
			// Only consider auto closing the pair if an allowed character follows or if another autoclosed pair closing brace follows
			if (lineAfter.length > 0) {
				const characterAfter = lineAfter.charAt(0);
				consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): characterAfter → ${characterAfter}`);
				const isBeforeCloseBrace = this._isBeforeClosingBrace(config, lineAfter);
				consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): isBeforeCloseBrace → ${isBeforeCloseBrace}`);
				if (!isBeforeCloseBrace && !shouldAutoCloseBefore(characterAfter)) {
					return null;
				}
			}
			// Do not auto-close ' or " after a word character
			if (pair.open.length === 1 && (ch === '\'' || ch === '"') && autoCloseConfig !== 'always') {
				const wordSeparators = getMapForWordSeparators(config.wordSeparators, []);
				consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): wordSeparators → ${wordSeparators}`);
				if (lineBefore.length > 0) {
					const characterBefore = lineBefore.charCodeAt(lineBefore.length - 1);
					consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): characterBefore → ${characterBefore}`);
					if (wordSeparators.get(characterBefore) === WordCharacterClass.Regular) {
						return null;
					}
				}
			}
			if (!model.tokenization.isCheapToTokenize(lineNumber)) {
				// Do not force tokenization
				return null;
			}
			model.tokenization.forceTokenization(lineNumber);
			const lineTokens = model.tokenization.getLineTokens(lineNumber);
			const scopedLineTokens = createScopedLineTokens(lineTokens, beforeColumn - 1);
			if (!pair.shouldAutoClose(scopedLineTokens, beforeColumn - scopedLineTokens.firstCharOffset)) {
				return null;
			}
			// Typing for example a quote could either start a new string, in which case auto-closing is desirable
			// or it could end a previously started string, in which case auto-closing is not desirable
			//
			// In certain cases, it is really not possible to look at the previous token to determine
			// what would happen. That's why we do something really unusual, we pretend to type a different
			// character and ask the tokenizer what the outcome of doing that is: after typing a neutral
			// character, are we in a string (i.e. the quote would most likely end a string) or not?
			//
			const neutralCharacter = pair.findNeutralCharacter();
			consoleObservableLogger.debug(`getAutoClosingPairClose(config=${config},model=${model},selections=${selections},ch=${ch},chIsAlreadyTyped=${chIsAlreadyTyped}): neutralCharacter → ${neutralCharacter}`);
			if (neutralCharacter) {
				const tokenType = model.tokenization.getTokenTypeIfInsertingCharacter(lineNumber, beforeColumn, neutralCharacter);
				if (!pair.isOK(tokenType)) {
					return null;
				}
			}
		}
		if (isContainedPairPresent) {
			return pair.close.substring(0, pair.close.length - containedPairClose.length);
		} else {
			return pair.close;
		}
	}

	/**
	 * Find another auto-closing pair that is contained by the one passed in.
	 *
	 * e.g. when having [(,)] and [(*,*)] as auto-closing pairs
	 * this method will find [(,)] as a containment pair for [(*,*)]
	 */
	private static _findContainedAutoClosingPair(config: CursorConfiguration, pair: StandardAutoClosingPairConditional): StandardAutoClosingPairConditional | null {
		if (pair.open.length <= 1) {
			consoleObservableLogger.debug(`>>> Entering _findContainedAutoClosingPair(config=${config},pair=${pair})`);
			return null;
		}
		const lastChar = pair.close.charAt(pair.close.length - 1);
		consoleObservableLogger.debug(`_findContainedAutoClosingPair(config=${config},pair=${pair}): lastChar → ${lastChar}`);
		// get candidates with the same last character as close
		const candidates = config.autoClosingPairs.autoClosingPairsCloseByEnd.get(lastChar) || [];
		consoleObservableLogger.debug(`_findContainedAutoClosingPair(config=${config},pair=${pair}): candidates → ${candidates}`);
		let result: StandardAutoClosingPairConditional | null = null;
		for (const candidate of candidates) {
			if (candidate.open !== pair.open && pair.open.includes(candidate.open) && pair.close.endsWith(candidate.close)) {
				if (!result || candidate.open.length > result.open.length) {
					result = candidate;
				}
			}
		}
		consoleObservableLogger.debug(`_findContainedAutoClosingPair(config=${config},pair=${pair}): result → ${result}`);
		return result;
	}

	/**
	 * Determine if typing `ch` at all `positions` in the `model` results in an
	 * auto closing open sequence being typed.
	 *
	 * Auto closing open sequences can consist of multiple characters, which
	 * can lead to ambiguities. In such a case, the longest auto-closing open
	 * sequence is returned.
	 */
	private static _findAutoClosingPairOpen(config: CursorConfiguration, model: ITextModel, positions: Position[], ch: string): StandardAutoClosingPairConditional | null {
		const candidates = config.autoClosingPairs.autoClosingPairsOpenByEnd.get(ch);
		consoleObservableLogger.debug(`_findAutoClosingPairOpen(config=${config},model=${model},positions=${positions},ch=${ch}): candidates → ${candidates}`);
		if (!candidates) {
			consoleObservableLogger.debug(`>>> Entering _findAutoClosingPairOpen(config=${config},model=${model},positions=${positions},ch=${ch})`);
			return null;
		}
		// Determine which auto-closing pair it is
		let result: StandardAutoClosingPairConditional | null = null;
		for (const candidate of candidates) {
			if (result === null || candidate.open.length > result.open.length) {
				let candidateIsMatch = true;
				consoleObservableLogger.debug(`_findAutoClosingPairOpen(config=${config},model=${model},positions=${positions},ch=${ch}): candidateIsMatch → ${candidateIsMatch}`);
				for (const position of positions) {
					const relevantText = model.getValueInRange(new Range(position.lineNumber, position.column - candidate.open.length + 1, position.lineNumber, position.column));
					if (relevantText + ch !== candidate.open) {
						candidateIsMatch = false;
						break;
					}
				}
				if (candidateIsMatch) {
					result = candidate;
				}
			}
		}
		consoleObservableLogger.debug(`_findAutoClosingPairOpen(config=${config},model=${model},positions=${positions},ch=${ch}): result → ${result}`);
		return result;
	}

	private static _isBeforeClosingBrace(config: CursorConfiguration, lineAfter: string) {
		consoleObservableLogger.debug(`>>> Entering _isBeforeClosingBrace(config=${config},lineAfter=${lineAfter})`);
		// If the start of lineAfter can be interpretted as both a starting or ending brace, default to returning false
		const nextChar = lineAfter.charAt(0);
		consoleObservableLogger.debug(`_isBeforeClosingBrace(config=${config},lineAfter=${lineAfter}): nextChar → ${nextChar}`);
		const potentialStartingBraces = config.autoClosingPairs.autoClosingPairsOpenByStart.get(nextChar) || [];
		consoleObservableLogger.debug(`_isBeforeClosingBrace(config=${config},lineAfter=${lineAfter}): potentialStartingBraces → ${potentialStartingBraces}`);
		const potentialClosingBraces = config.autoClosingPairs.autoClosingPairsCloseByStart.get(nextChar) || [];
		consoleObservableLogger.debug(`_isBeforeClosingBrace(config=${config},lineAfter=${lineAfter}): potentialClosingBraces → ${potentialClosingBraces}`);

		const isBeforeStartingBrace = potentialStartingBraces.some(x => lineAfter.startsWith(x.open));
		consoleObservableLogger.debug(`_isBeforeClosingBrace(config=${config},lineAfter=${lineAfter}): isBeforeStartingBrace → ${isBeforeStartingBrace}`);
		const isBeforeClosingBrace = potentialClosingBraces.some(x => lineAfter.startsWith(x.close));
		consoleObservableLogger.debug(`_isBeforeClosingBrace(config=${config},lineAfter=${lineAfter}): isBeforeClosingBrace → ${isBeforeClosingBrace}`);

		consoleObservableLogger.debug(`<<< Exiting _isBeforeClosingBrace(config=${config},lineAfter=${lineAfter})`);
		return !isBeforeStartingBrace && isBeforeClosingBrace;
	}
}

export class CompositionEndOvertypeOperation {

	public static getEdits(config: CursorConfiguration, compositions: CompositionOutcome[]): EditOperationResult | null {
		const isOvertypeMode = config.inputMode === 'overtype';
		if (!isOvertypeMode) {
			return null;
		}
		const commands = compositions.map(composition => new ReplaceOvertypeCommandOnCompositionEnd(composition.insertedTextRange));
		return new EditOperationResult(EditOperationType.TypingOther, commands, {
			shouldPushStackElementBefore: true,
			shouldPushStackElementAfter: false
		});
	}
}

export class SurroundSelectionOperation {

	public static getEdits(config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string, isDoingComposition: boolean): EditOperationResult | undefined {
		if (!isDoingComposition && this._isSurroundSelectionType(config, model, selections, ch)) {
			return this._runSurroundSelectionType(config, selections, ch);
		}
		return;
	}

	private static _runSurroundSelectionType(config: CursorConfiguration, selections: Selection[], ch: string): EditOperationResult {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _runSurroundSelectionType(config=${config},selections=${selections},ch=${ch})`);
			const selection = selections[i];
			const closeCharacter = config.surroundingPairs[ch];
			consoleObservableLogger.debug(`<<< Exiting _runSurroundSelectionType(config=${config},selections=${selections},ch=${ch})`);
			commands[i] = new SurroundSelectionCommand(selection, ch, closeCharacter);
		}
		return new EditOperationResult(EditOperationType.Other, commands, {
			shouldPushStackElementBefore: true,
			shouldPushStackElementAfter: true
		});
	}

	private static _isSurroundSelectionType(config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string): boolean {
		if (!shouldSurroundChar(config, ch) || !config.surroundingPairs.hasOwnProperty(ch)) {
			consoleObservableLogger.debug(`>>> Entering _isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch})`);
			consoleObservableLogger.debug(`<<< Exiting _isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch})`);
			return false;
		}
		const isTypingAQuoteCharacter = isQuote(ch);
		for (const selection of selections) {
			if (selection.isEmpty()) {
				return false;
			}
			let selectionContainsOnlyWhitespace = true;
			consoleObservableLogger.debug(`_isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch}): selectionContainsOnlyWhitespace → ${selectionContainsOnlyWhitespace}`);
			for (let lineNumber = selection.startLineNumber; lineNumber <= selection.endLineNumber; lineNumber++) {
				const lineText = model.getLineContent(lineNumber);
				consoleObservableLogger.debug(`_isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch}): lineText → ${lineText}`);
				const startIndex = (lineNumber === selection.startLineNumber ? selection.startColumn - 1 : 0);
				consoleObservableLogger.debug(`_isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch}): startIndex → ${startIndex}`);
				const endIndex = (lineNumber === selection.endLineNumber ? selection.endColumn - 1 : lineText.length);
				consoleObservableLogger.debug(`_isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch}): endIndex → ${endIndex}`);
				const selectedText = lineText.substring(startIndex, endIndex);
				consoleObservableLogger.debug(`_isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch}): selectedText → ${selectedText}`);
				if (/[^ \t]/.test(selectedText)) {
					// this selected text contains something other than whitespace
					selectionContainsOnlyWhitespace = false;
					break;
				}
			}
			if (selectionContainsOnlyWhitespace) {
				return false;
			}
			if (isTypingAQuoteCharacter && selection.startLineNumber === selection.endLineNumber && selection.startColumn + 1 === selection.endColumn) {
				const selectionText = model.getValueInRange(selection);
				consoleObservableLogger.debug(`_isSurroundSelectionType(config=${config},model=${model},selections=${selections},ch=${ch}): selectionText → ${selectionText}`);
				if (isQuote(selectionText)) {
					// Typing a quote character on top of another quote character
					// => disable surround selection type
					return false;
				}
			}
		}
		return true;
	}
}

export class InterceptorElectricCharOperation {

	public static getEdits(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string, isDoingComposition: boolean): EditOperationResult | undefined {
		// Electric characters make sense only when dealing with a single cursor,
		// as multiple cursors typing brackets for example would interfer with bracket matching
		if (!isDoingComposition && this._isTypeInterceptorElectricChar(config, model, selections)) {
			const r = this._typeInterceptorElectricChar(prevEditOperationType, config, model, selections[0], ch);
			if (r) {
				return r;
			}
		}
		return;
	}

	private static _isTypeInterceptorElectricChar(config: CursorConfiguration, model: ITextModel, selections: Selection[]) {
		consoleObservableLogger.debug(`>>> Entering _isTypeInterceptorElectricChar(config=${config},model=${model},selections=${selections})`);
		if (selections.length === 1 && model.tokenization.isCheapToTokenize(selections[0].getEndPosition().lineNumber)) {
		consoleObservableLogger.debug(`<<< Exiting _isTypeInterceptorElectricChar(config=${config},model=${model},selections=${selections})`);
			return true;
		}
		return false;
	}

	private static _typeInterceptorElectricChar(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selection: Selection, ch: string): EditOperationResult | null {
		if (!config.electricChars.hasOwnProperty(ch) || !selection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering _typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch})`);
			consoleObservableLogger.error(`Exception in _typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): ${(e as Error).message}`, e);
			return null;
		}
		const position = selection.getPosition();
		consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): position → ${position}`);
		model.tokenization.forceTokenization(position.lineNumber);
		const lineTokens = model.tokenization.getLineTokens(position.lineNumber);
		let electricAction: IElectricAction | null;
		try {
			electricAction = config.onElectricCharacter(ch, lineTokens, position.column);
		} catch (e) {
			onUnexpectedError(e);
			return null;
		}
		if (!electricAction) {
			return null;
		}
		if (electricAction.matchOpenBracket) {
			const endColumn = (lineTokens.getLineContent() + ch).lastIndexOf(electricAction.matchOpenBracket) + 1;
			const match = model.bracketPairs.findMatchingBracketUp(electricAction.matchOpenBracket, {
				lineNumber: position.lineNumber,
				column: endColumn
			}, 500 /* give at most 500ms to compute */);
			if (match) {
				if (match.startLineNumber === position.lineNumber) {
					// matched something on the same line => no change in indentation
					return null;
				}
				const matchLine = model.getLineContent(match.startLineNumber);
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): matchLine → ${matchLine}`);
				const matchLineIndentation = strings.getLeadingWhitespace(matchLine);
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): matchLineIndentation → ${matchLineIndentation}`);
				const newIndentation = config.normalizeIndentation(matchLineIndentation);
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): newIndentation → ${newIndentation}`);
				const lineText = model.getLineContent(position.lineNumber);
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): lineText → ${lineText}`);
				const lineFirstNonBlankColumn = model.getLineFirstNonWhitespaceColumn(position.lineNumber) || position.column;
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): lineFirstNonBlankColumn → ${lineFirstNonBlankColumn}`);
				const prefix = lineText.substring(lineFirstNonBlankColumn - 1, position.column - 1);
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): prefix → ${prefix}`);
				const typeText = newIndentation + prefix + ch;
				const typeSelection = new Range(position.lineNumber, 1, position.lineNumber, position.column);
				consoleObservableLogger.debug(`_typeInterceptorElectricChar(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selection=${selection},ch=${ch}): typeSelection → ${typeSelection}`);
				const command = new ReplaceCommand(typeSelection, typeText);
				return new EditOperationResult(getTypingOperation(typeText, prevEditOperationType), [command], {
					shouldPushStackElementBefore: false,
					shouldPushStackElementAfter: true
				});
			}
		}
		return null;
	}
}

export class SimpleCharacterTypeOperation {

	public static getEdits(config: CursorConfiguration, prevEditOperationType: EditOperationType, selections: Selection[], ch: string, isDoingComposition: boolean): EditOperationResult {
		// A simple character type
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			const ChosenReplaceCommand = config.inputMode === 'overtype' && !isDoingComposition ? ReplaceOvertypeCommand : ReplaceCommand;
			commands[i] = new ChosenReplaceCommand(selections[i], ch);
		}

		const opType = getTypingOperation(ch, prevEditOperationType);
		return new EditOperationResult(opType, commands, {
			shouldPushStackElementBefore: shouldPushStackElementBetween(prevEditOperationType, opType),
			shouldPushStackElementAfter: false
		});
	}
}

export class EnterOperation {

	public static getEdits(config: CursorConfiguration, model: ITextModel, selections: Selection[], ch: string, isDoingComposition: boolean): EditOperationResult | undefined {
		if (!isDoingComposition && ch === '\n') {
			const commands: ICommand[] = [];
			for (let i = 0, len = selections.length; i < len; i++) {
				commands[i] = this._enter(config, model, false, selections[i]);
			}
			return new EditOperationResult(EditOperationType.TypingOther, commands, {
				shouldPushStackElementBefore: true,
				shouldPushStackElementAfter: false,
			});
		}
		return;
	}

	private static _enter(config: CursorConfiguration, model: ITextModel, keepPosition: boolean, range: Range): ICommand {
		if (config.autoIndent === EditorAutoIndentStrategy.None) {
			consoleObservableLogger.debug(`>>> Entering _enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range})`);
			return typeCommand(range, '\n', keepPosition);
		}
		if (!model.tokenization.isCheapToTokenize(range.getStartPosition().lineNumber) || config.autoIndent === EditorAutoIndentStrategy.Keep) {
			const lineText = model.getLineContent(range.startLineNumber);
			const indentation = strings.getLeadingWhitespace(lineText).substring(0, range.startColumn - 1);
			return typeCommand(range, '\n' + config.normalizeIndentation(indentation), keepPosition);
		}
		const r = getEnterAction(config.autoIndent, model, range, config.languageConfigurationService);
		consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): r → ${r}`);
		if (r) {
			if (r.indentAction === IndentAction.None) {
				// Nothing special
				return typeCommand(range, '\n' + config.normalizeIndentation(r.indentation + r.appendText), keepPosition);

			} else if (r.indentAction === IndentAction.Indent) {
				// Indent once
				return typeCommand(range, '\n' + config.normalizeIndentation(r.indentation + r.appendText), keepPosition);

			} else if (r.indentAction === IndentAction.IndentOutdent) {
				// Ultra special
				const normalIndent = config.normalizeIndentation(r.indentation);
				consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): normalIndent → ${normalIndent}`);
				const increasedIndent = config.normalizeIndentation(r.indentation + r.appendText);
				consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): increasedIndent → ${increasedIndent}`);
				const typeText = '\n' + increasedIndent + '\n' + normalIndent;
				consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): typeText → ${typeText}`);
				if (keepPosition) {
					return new ReplaceCommandWithoutChangingPosition(range, typeText, true);
				} else {
					return new ReplaceCommandWithOffsetCursorState(range, typeText, -1, increasedIndent.length - normalIndent.length, true);
				}
			} else if (r.indentAction === IndentAction.Outdent) {
				const actualIndentation = unshiftIndent(config, r.indentation);
				consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): actualIndentation → ${actualIndentation}`);
				return typeCommand(range, '\n' + config.normalizeIndentation(actualIndentation + r.appendText), keepPosition);
			}
		}

		const lineText = model.getLineContent(range.startLineNumber);
		consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): lineText → ${lineText}`);
		const indentation = strings.getLeadingWhitespace(lineText).substring(0, range.startColumn - 1);
		consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): indentation → ${indentation}`);

		if (config.autoIndent >= EditorAutoIndentStrategy.Full) {
			const ir = getIndentForEnter(config.autoIndent, model, range, {
				unshiftIndent: (indent) => {
					consoleObservableLogger.debug(`>>> Entering unshiftIndent(config=${config},indentation=${indentation},count=${count})`);
					consoleObservableLogger.debug(`unshiftIndent(config=${config},indentation=${indentation},count=${count}): count → ${count}`);
					return unshiftIndent(config, indent);
				},
				shiftIndent: (indent) => {
					consoleObservableLogger.debug(`>>> Entering shiftIndent(config=${config},indentation=${indentation},count=${count})`);
					consoleObservableLogger.debug(`shiftIndent(config=${config},indentation=${indentation},count=${count}): count → ${count}`);
					return shiftIndent(config, indent);
				},
				normalizeIndentation: (indent) => {
					return config.normalizeIndentation(indent);
				}
			}, config.languageConfigurationService);

			if (ir) {
				let oldEndViewColumn = config.visibleColumnFromColumn(model, range.getEndPosition());
				const oldEndColumn = range.endColumn;
				const newLineContent = model.getLineContent(range.endLineNumber);
				consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): newLineContent → ${newLineContent}`);
				const firstNonWhitespace = strings.firstNonWhitespaceIndex(newLineContent);
				consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): firstNonWhitespace → ${firstNonWhitespace}`);
				if (firstNonWhitespace >= 0) {
					range = range.setEndPosition(range.endLineNumber, Math.max(range.endColumn, firstNonWhitespace + 1));
				} else {
					range = range.setEndPosition(range.endLineNumber, model.getLineMaxColumn(range.endLineNumber));
				}
				if (keepPosition) {
					return new ReplaceCommandWithoutChangingPosition(range, '\n' + config.normalizeIndentation(ir.afterEnter), true);
				} else {
					let offset = 0;
					consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): offset → ${offset}`);
					if (oldEndColumn <= firstNonWhitespace + 1) {
						if (!config.insertSpaces) {
							oldEndViewColumn = Math.ceil(oldEndViewColumn / config.indentSize);
						}
						offset = Math.min(oldEndViewColumn + 1 - config.normalizeIndentation(ir.afterEnter).length - 1, 0);
						consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): oldEndViewColumn → ${oldEndViewColumn}`);
					}
					return new ReplaceCommandWithOffsetCursorState(range, '\n' + config.normalizeIndentation(ir.afterEnter), 0, offset, true);
				}
			}
		}
		consoleObservableLogger.debug(`_enter(config=${config},model=${model},keepPosition=${keepPosition},range=${range}): range → ${range}`);
		return typeCommand(range, '\n' + config.normalizeIndentation(indentation), keepPosition);
	}


	public static lineInsertBefore(config: CursorConfiguration, model: ITextModel | null, selections: Selection[] | null): ICommand[] {
		if (model === null || selections === null) {
			consoleObservableLogger.debug(`>>> Entering lineInsertBefore(config=${config},model=${model},selections=${selections})`);
			consoleObservableLogger.debug(`<<< Exiting lineInsertBefore(config=${config},model=${model},selections=${selections})`);
			return [];
		}
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			let lineNumber = selections[i].positionLineNumber;
			if (lineNumber === 1) {
				commands[i] = new ReplaceCommandWithoutChangingPosition(new Range(1, 1, 1, 1), '\n');
			} else {
				lineNumber--;
				const column = model.getLineMaxColumn(lineNumber);
				consoleObservableLogger.debug(`lineInsertBefore(config=${config},model=${model},selections=${selections}): column → ${column}`);

				commands[i] = this._enter(config, model, false, new Range(lineNumber, column, lineNumber, column));
			}
		}
		return commands;
	}

	public static lineInsertAfter(config: CursorConfiguration, model: ITextModel | null, selections: Selection[] | null): ICommand[] {
		if (model === null || selections === null) {
			consoleObservableLogger.debug(`>>> Entering lineInsertAfter(config=${config},model=${model},selections=${selections})`);
			consoleObservableLogger.debug(`<<< Exiting lineInsertAfter(config=${config},model=${model},selections=${selections})`);
			return [];
		}
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			const lineNumber = selections[i].positionLineNumber;
			const column = model.getLineMaxColumn(lineNumber);
			consoleObservableLogger.debug(`lineInsertAfter(config=${config},model=${model},selections=${selections}): column → ${column}`);
			commands[i] = this._enter(config, model, false, new Range(lineNumber, column, lineNumber, column));
		}
		return commands;
	}

	public static lineBreakInsert(config: CursorConfiguration, model: ITextModel, selections: Selection[]): ICommand[] {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering lineBreakInsert(config=${config},model=${model},selections=${selections})`);
			consoleObservableLogger.debug(`<<< Exiting lineBreakInsert(config=${config},model=${model},selections=${selections})`);
			commands[i] = this._enter(config, model, true, selections[i]);
		}
		return commands;
	}
}

export class PasteOperation {

	public static getEdits(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[], text: string, pasteOnNewLine: boolean, multicursorText: string[]) {
		const distributedPaste = this._distributePasteToCursors(config, selections, text, pasteOnNewLine, multicursorText);
		if (distributedPaste) {
			selections = selections.sort(Range.compareRangesUsingStarts);
			return this._distributedPaste(config, model, selections, distributedPaste);
		} else {
			return this._simplePaste(config, model, selections, text, pasteOnNewLine);
		}
	}

	private static _distributePasteToCursors(config: CursorConfiguration, selections: Selection[], text: string, pasteOnNewLine: boolean, multicursorText: string[]): string[] | null {
		if (selections.length === 1) {
			consoleObservableLogger.debug(`>>> Entering _distributePasteToCursors(config=${config},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine},multicursorText=${multicursorText})`);
			return null;
		}
		if (multicursorText && multicursorText.length === selections.length) {
			return multicursorText;
		}
		if (pasteOnNewLine) {
			return null;
		}
		if (config.multiCursorPaste === 'spread') {
			// Try to spread the pasted text in case the line count matches the cursor count
			// Remove trailing \n if present
			if (text.charCodeAt(text.length - 1) === CharCode.LineFeed) {
				text = text.substring(0, text.length - 1);
			}
			// Remove trailing \r if present
			if (text.charCodeAt(text.length - 1) === CharCode.CarriageReturn) {
				text = text.substring(0, text.length - 1);
			}
			const lines = strings.splitLines(text);
			consoleObservableLogger.debug(`_distributePasteToCursors(config=${config},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine},multicursorText=${multicursorText}): text → ${text}`);
			if (lines.length === selections.length) {
				return lines;
			}
		}
		return null;
	}

	private static _distributedPaste(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[], text: string[]): EditOperationResult {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _distributedPaste(config=${config},model=${model},selections=${selections},text=${text})`);
			const shouldOvertypeOnPaste = config.overtypeOnPaste && config.inputMode === 'overtype';
			const ChosenReplaceCommand = shouldOvertypeOnPaste ? ReplaceOvertypeCommand : ReplaceCommand;
			consoleObservableLogger.debug(`_distributedPaste(config=${config},model=${model},selections=${selections},text=${text}): shouldOvertypeOnPaste → ${shouldOvertypeOnPaste}`);
			consoleObservableLogger.debug(`<<< Exiting _distributedPaste(config=${config},model=${model},selections=${selections},text=${text})`);
			commands[i] = new ChosenReplaceCommand(selections[i], text[i]);
		}
		return new EditOperationResult(EditOperationType.Other, commands, {
			shouldPushStackElementBefore: true,
			shouldPushStackElementAfter: true
		});
	}

	private static _simplePaste(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[], text: string, pasteOnNewLine: boolean): EditOperationResult {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _simplePaste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine})`);
			const selection = selections[i];
			const position = selection.getPosition();
			consoleObservableLogger.debug(`_simplePaste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine}): position → ${position}`);
			if (pasteOnNewLine && !selection.isEmpty()) {
				pasteOnNewLine = false;
			}
			if (pasteOnNewLine && text.indexOf('\n') !== text.length - 1) {
				pasteOnNewLine = false;
			}
			if (pasteOnNewLine) {
				// Paste entire line at the beginning of line
				const typeSelection = new Range(position.lineNumber, 1, position.lineNumber, 1);
				consoleObservableLogger.debug(`_simplePaste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine}): typeSelection → ${typeSelection}`);
				commands[i] = new ReplaceCommandThatPreservesSelection(typeSelection, text, selection, true);
			} else {
				const shouldOvertypeOnPaste = config.overtypeOnPaste && config.inputMode === 'overtype';
				consoleObservableLogger.debug(`_simplePaste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine}): shouldOvertypeOnPaste → ${shouldOvertypeOnPaste}`);
				const ChosenReplaceCommand = shouldOvertypeOnPaste ? ReplaceOvertypeCommand : ReplaceCommand;
				commands[i] = new ChosenReplaceCommand(selection, text);
			consoleObservableLogger.debug(`<<< Exiting _simplePaste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine})`);
			}
		}
		return new EditOperationResult(EditOperationType.Other, commands, {
			shouldPushStackElementBefore: true,
			shouldPushStackElementAfter: true
		});
	}
}

export class CompositionOperation {

	public static getEdits(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selections: Selection[], text: string, replacePrevCharCnt: number, replaceNextCharCnt: number, positionDelta: number) {
		const commands = selections.map(selection => this._compositionType(model, selection, text, replacePrevCharCnt, replaceNextCharCnt, positionDelta));
		return new EditOperationResult(EditOperationType.TypingOther, commands, {
			shouldPushStackElementBefore: shouldPushStackElementBetween(prevEditOperationType, EditOperationType.TypingOther),
			shouldPushStackElementAfter: false
		});
	}

	private static _compositionType(model: ITextModel, selection: Selection, text: string, replacePrevCharCnt: number, replaceNextCharCnt: number, positionDelta: number): ICommand | null {
		if (!selection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering _compositionType(model=${model},selection=${selection},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta})`);
			// looks like https://github.com/microsoft/vscode/issues/2773
			// where a cursor operation occurred before a canceled composition
			// => ignore composition
			return null;
		}
		const pos = selection.getPosition();
		consoleObservableLogger.debug(`_compositionType(model=${model},selection=${selection},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta}): pos → ${pos}`);
		const startColumn = Math.max(1, pos.column - replacePrevCharCnt);
		consoleObservableLogger.debug(`_compositionType(model=${model},selection=${selection},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta}): startColumn → ${startColumn}`);
		const endColumn = Math.min(model.getLineMaxColumn(pos.lineNumber), pos.column + replaceNextCharCnt);
		consoleObservableLogger.debug(`_compositionType(model=${model},selection=${selection},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta}): endColumn → ${endColumn}`);
		const range = new Range(pos.lineNumber, startColumn, pos.lineNumber, endColumn);
		consoleObservableLogger.debug(`_compositionType(model=${model},selection=${selection},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta}): range → ${range}`);
		return new ReplaceCommandWithOffsetCursorState(range, text, 0, positionDelta);
	}
}

export class TypeWithoutInterceptorsOperation {

	public static getEdits(prevEditOperationType: EditOperationType, selections: Selection[], str: string): EditOperationResult {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			commands[i] = new ReplaceCommand(selections[i], str);
		}
		const opType = getTypingOperation(str, prevEditOperationType);
		return new EditOperationResult(opType, commands, {
			shouldPushStackElementBefore: shouldPushStackElementBetween(prevEditOperationType, opType),
			shouldPushStackElementAfter: false
		});
	}
}

export class TabOperation {

	public static getCommands(config: CursorConfiguration, model: ITextModel, selections: Selection[]) {
		consoleObservableLogger.debug(`>>> Entering getCommands(config=${config},model=${model},selections=${selections})`);
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			const selection = selections[i];
			if (selection.isEmpty()) {
				const lineText = model.getLineContent(selection.startLineNumber);
				consoleObservableLogger.debug(`getCommands(config=${config},model=${model},selections=${selections}): lineText → ${lineText}`);
				if (/^\s*$/.test(lineText) && model.tokenization.isCheapToTokenize(selection.startLineNumber)) {
					let goodIndent = this._goodIndentForLine(config, model, selection.startLineNumber);
					consoleObservableLogger.debug(`getCommands(config=${config},model=${model},selections=${selections}): goodIndent → ${goodIndent}`);
					goodIndent = goodIndent || '\t';
					const possibleTypeText = config.normalizeIndentation(goodIndent);
					consoleObservableLogger.debug(`getCommands(config=${config},model=${model},selections=${selections}): possibleTypeText → ${possibleTypeText}`);
					if (!lineText.startsWith(possibleTypeText)) {
						commands[i] = new ReplaceCommand(new Range(selection.startLineNumber, 1, selection.startLineNumber, lineText.length + 1), possibleTypeText, true);
						continue;
					}
				}
				commands[i] = this._replaceJumpToNextIndent(config, model, selection, true);
			} else {
				if (selection.startLineNumber === selection.endLineNumber) {
					const lineMaxColumn = model.getLineMaxColumn(selection.startLineNumber);
					if (selection.startColumn !== 1 || selection.endColumn !== lineMaxColumn) {
						// This is a single line selection that is not the entire line
						commands[i] = this._replaceJumpToNextIndent(config, model, selection, false);
						continue;
					}
				}
				commands[i] = new ShiftCommand(selection, {
					isUnshift: false,
					tabSize: config.tabSize,
					indentSize: config.indentSize,
					insertSpaces: config.insertSpaces,
					useTabStops: config.useTabStops,
					autoIndent: config.autoIndent
				}, config.languageConfigurationService);
			}
		}
		return commands;
	}

	private static _goodIndentForLine(config: CursorConfiguration, model: ITextModel, lineNumber: number): string | null {
		let action: IndentAction | EnterAction | null = null;
		let indentation: string = '';
		const expectedIndentAction = getInheritIndentForLine(config.autoIndent, model, lineNumber, false, config.languageConfigurationService);
		consoleObservableLogger.debug(`_goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber}): expectedIndentAction → ${expectedIndentAction}`);
		if (expectedIndentAction) {
			consoleObservableLogger.debug(`>>> Entering _goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber})`);
			action = expectedIndentAction.action;
			consoleObservableLogger.debug(`<<< Exiting _goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber})`);
			indentation = expectedIndentAction.indentation;
		} else if (lineNumber > 1) {
			let lastLineNumber: number;
			for (lastLineNumber = lineNumber - 1; lastLineNumber >= 1; lastLineNumber--) {
				const lineText = model.getLineContent(lastLineNumber);
				consoleObservableLogger.debug(`_goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber}): lineText → ${lineText}`);
				const nonWhitespaceIdx = strings.lastNonWhitespaceIndex(lineText);
				consoleObservableLogger.debug(`_goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber}): nonWhitespaceIdx → ${nonWhitespaceIdx}`);
				if (nonWhitespaceIdx >= 0) {
					break;
				}
			}
			if (lastLineNumber < 1) {
				// No previous line with content found
				return null;
			}
			const maxColumn = model.getLineMaxColumn(lastLineNumber);
			consoleObservableLogger.debug(`_goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber}): maxColumn → ${maxColumn}`);
			const expectedEnterAction = getEnterAction(config.autoIndent, model, new Range(lastLineNumber, maxColumn, lastLineNumber, maxColumn), config.languageConfigurationService);
			consoleObservableLogger.debug(`_goodIndentForLine(config=${config},model=${model},lineNumber=${lineNumber}): expectedEnterAction → ${expectedEnterAction}`);
			if (expectedEnterAction) {
				indentation = expectedEnterAction.indentation + expectedEnterAction.appendText;
			}
		}
		if (action) {
			if (action === IndentAction.Indent) {
				indentation = shiftIndent(config, indentation);
			}
			if (action === IndentAction.Outdent) {
				indentation = unshiftIndent(config, indentation);
			}
			indentation = config.normalizeIndentation(indentation);
		}
		if (!indentation) {
			return null;
		}
		return indentation;
	}

	private static _replaceJumpToNextIndent(config: CursorConfiguration, model: ICursorSimpleModel, selection: Selection, insertsAutoWhitespace: boolean): ReplaceCommand {
		let typeText = '';
		consoleObservableLogger.debug(`_replaceJumpToNextIndent(config=${config},model=${model},selection=${selection},insertsAutoWhitespace=${insertsAutoWhitespace}): typeText → ${typeText}`);
		const position = selection.getStartPosition();
		consoleObservableLogger.debug(`_replaceJumpToNextIndent(config=${config},model=${model},selection=${selection},insertsAutoWhitespace=${insertsAutoWhitespace}): position → ${position}`);
		if (config.insertSpaces) {
			consoleObservableLogger.debug(`>>> Entering _replaceJumpToNextIndent(config=${config},model=${model},selection=${selection},insertsAutoWhitespace=${insertsAutoWhitespace})`);
			const visibleColumnFromColumn = config.visibleColumnFromColumn(model, position);
			const indentSize = config.indentSize;
			consoleObservableLogger.debug(`_replaceJumpToNextIndent(config=${config},model=${model},selection=${selection},insertsAutoWhitespace=${insertsAutoWhitespace}): visibleColumnFromColumn → ${visibleColumnFromColumn}`);
			const spacesCnt = indentSize - (visibleColumnFromColumn % indentSize);
			consoleObservableLogger.debug(`_replaceJumpToNextIndent(config=${config},model=${model},selection=${selection},insertsAutoWhitespace=${insertsAutoWhitespace}): spacesCnt → ${spacesCnt}`);
			for (let i = 0; i < spacesCnt; i++) {
				typeText += ' ';
			consoleObservableLogger.debug(`<<< Exiting _replaceJumpToNextIndent(config=${config},model=${model},selection=${selection},insertsAutoWhitespace=${insertsAutoWhitespace})`);
			}
		} else {
			typeText = '\t';
		}
		return new ReplaceCommand(selection, typeText, insertsAutoWhitespace);
	}
}

export class BaseTypeWithAutoClosingCommand extends ReplaceCommandWithOffsetCursorState {

	private readonly _openCharacter: string;
	private readonly _closeCharacter: string;
	public closeCharacterRange: Range | null;
	public enclosingRange: Range | null;

	constructor(selection: Selection, text: string, lineNumberDeltaOffset: number, columnDeltaOffset: number, openCharacter: string, closeCharacter: string) {
		super(selection, text, lineNumberDeltaOffset, columnDeltaOffset);
		consoleObservableLogger.debug(`>>> Entering constructor(selection=${selection},text=${text},lineNumberDeltaOffset=${lineNumberDeltaOffset},columnDeltaOffset=${columnDeltaOffset},openCharacter=${openCharacter},closeCharacter=${closeCharacter})`);
		this._openCharacter = openCharacter;
		this._closeCharacter = closeCharacter;
		consoleObservableLogger.debug(`constructor(selection=${selection},text=${text},lineNumberDeltaOffset=${lineNumberDeltaOffset},columnDeltaOffset=${columnDeltaOffset},openCharacter=${openCharacter},closeCharacter=${closeCharacter}): this._openCharacter → ${this._openCharacter}`);
		this.closeCharacterRange = null;
		this.enclosingRange = null;
		consoleObservableLogger.debug(`constructor(selection=${selection},text=${text},lineNumberDeltaOffset=${lineNumberDeltaOffset},columnDeltaOffset=${columnDeltaOffset},openCharacter=${openCharacter},closeCharacter=${closeCharacter}): this._closeCharacter → ${this._closeCharacter}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(selection=${selection},openCharacter=${openCharacter},insertOpenCharacter=${insertOpenCharacter},closeCharacter=${closeCharacter})`);
	}

	protected _computeCursorStateWithRange(model: ITextModel, range: Range, helper: ICursorStateComputerData): Selection {
		consoleObservableLogger.debug(`>>> Entering _computeCursorStateWithRange(model=${model},range=${range},helper=${helper})`);
		this.closeCharacterRange = new Range(range.startLineNumber, range.endColumn - this._closeCharacter.length, range.endLineNumber, range.endColumn);
		this.enclosingRange = new Range(range.startLineNumber, range.endColumn - this._openCharacter.length - this._closeCharacter.length, range.endLineNumber, range.endColumn);
		return super.computeCursorState(model, helper);
	}
}

class TypeWithAutoClosingCommand extends BaseTypeWithAutoClosingCommand {

	constructor(selection: Selection, openCharacter: string, insertOpenCharacter: boolean, closeCharacter: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(selection=${selection},openCharacter=${openCharacter},insertOpenCharacter=${insertOpenCharacter},closeCharacter=${closeCharacter})`);
		const text = (insertOpenCharacter ? openCharacter : '') + closeCharacter;
		const lineNumberDeltaOffset = 0;
		const columnDeltaOffset = -closeCharacter.length;
		super(selection, text, lineNumberDeltaOffset, columnDeltaOffset, openCharacter, closeCharacter);
	}

	public override computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
		const inverseEditOperations = helper.getInverseEditOperations();
		const range = inverseEditOperations[0].range;
		consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
		return this._computeCursorStateWithRange(model, range, helper);
	}
}

class TypeWithIndentationAndAutoClosingCommand extends BaseTypeWithAutoClosingCommand {

	private readonly _autoIndentationEdit: { range: Range; text: string };
	private readonly _autoClosingEdit: { range: Range; text: string };

	constructor(autoIndentationEdit: { range: Range; text: string }, selection: Selection, openCharacter: string, closeCharacter: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(autoIndentationEdit=${autoIndentationEdit},selection=${selection},openCharacter=${openCharacter},closeCharacter=${closeCharacter})`);
		const text = openCharacter + closeCharacter;
		const lineNumberDeltaOffset = 0;
		consoleObservableLogger.debug(`constructor(selection=${selection},openCharacter=${openCharacter},insertOpenCharacter=${insertOpenCharacter},closeCharacter=${closeCharacter}): text → ${text}`);
		const columnDeltaOffset = openCharacter.length;
		super(selection, text, lineNumberDeltaOffset, columnDeltaOffset, openCharacter, closeCharacter);
		this._autoIndentationEdit = autoIndentationEdit;
		this._autoClosingEdit = { range: selection, text };
		consoleObservableLogger.debug(`constructor(autoIndentationEdit=${autoIndentationEdit},selection=${selection},openCharacter=${openCharacter},closeCharacter=${closeCharacter}): this._autoClosingEdit → ${this._autoClosingEdit}`);
	}

	public override getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
		builder.addTrackedEditOperation(this._autoIndentationEdit.range, this._autoIndentationEdit.text);
		builder.addTrackedEditOperation(this._autoClosingEdit.range, this._autoClosingEdit.text);
		consoleObservableLogger.debug(`<<< Exiting getEditOperations(model=${model},builder=${builder})`);
	}

	public override computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		if (inverseEditOperations.length !== 2) {
			throw new Error('There should be two inverse edit operations!');
		}
		const range1 = inverseEditOperations[0].range;
		const range2 = inverseEditOperations[1].range;
		const range = range1.plusRange(range2);
		consoleObservableLogger.debug(`computeCursorState(model=${model},helper=${helper}): range → ${range}`);
		return this._computeCursorStateWithRange(model, range, helper);
	}
}

function getTypingOperation(typedText: string, previousTypingOperation: EditOperationType): EditOperationType {
	if (typedText === ' ') {
		return previousTypingOperation === EditOperationType.TypingFirstSpace
			|| previousTypingOperation === EditOperationType.TypingConsecutiveSpace
			? EditOperationType.TypingConsecutiveSpace
			: EditOperationType.TypingFirstSpace;
	}

	consoleObservableLogger.debug(`<<< Exiting getTypingOperation(typedText=${typedText},previousTypingOperation=<redacted>)`);
	return EditOperationType.TypingOther;
}

function shouldPushStackElementBetween(previousTypingOperation: EditOperationType, typingOperation: EditOperationType): boolean {
	if (isTypingOperation(previousTypingOperation) && !isTypingOperation(typingOperation)) {
		// Always set an undo stop before non-type operations
		return true;
	}
	if (previousTypingOperation === EditOperationType.TypingFirstSpace) {
		// `abc |d`: No undo stop
		// `abc  |d`: Undo stop
		return false;
	}
	// Insert undo stop between different operation types
	return normalizeOperationType(previousTypingOperation) !== normalizeOperationType(typingOperation);
}

function normalizeOperationType(type: EditOperationType): EditOperationType | 'space' {
	consoleObservableLogger.debug(`>>> Entering normalizeOperationType(type=${type})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeOperationType(type=${type})`);
	return (type === EditOperationType.TypingConsecutiveSpace || type === EditOperationType.TypingFirstSpace)
		? 'space'
		: type;
}

function isTypingOperation(type: EditOperationType): boolean {
	consoleObservableLogger.debug(`>>> Entering isTypingOperation(type=${type})`);
	consoleObservableLogger.debug(`<<< Exiting isTypingOperation(type=${type})`);
	return type === EditOperationType.TypingOther
		|| type === EditOperationType.TypingFirstSpace
		|| type === EditOperationType.TypingConsecutiveSpace;
}

function isAutoClosingOvertype(config: CursorConfiguration, model: ITextModel, selections: Selection[], autoClosedCharacters: Range[], ch: string): boolean {
	if (config.autoClosingOvertype === 'never') {
		consoleObservableLogger.debug(`>>> Entering isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch})`);
		consoleObservableLogger.debug(`<<< Exiting isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch})`);
		return false;
	}
	if (!config.autoClosingPairs.autoClosingPairsCloseSingleChar.has(ch)) {
		return false;
	}
	for (let i = 0, len = selections.length; i < len; i++) {
		const selection = selections[i];
		if (!selection.isEmpty()) {
			return false;
		}
		const position = selection.getPosition();
		consoleObservableLogger.debug(`isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): position → ${position}`);
		const lineText = model.getLineContent(position.lineNumber);
		consoleObservableLogger.debug(`isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): lineText → ${lineText}`);
		const afterCharacter = lineText.charAt(position.column - 1);
		consoleObservableLogger.debug(`isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): afterCharacter → ${afterCharacter}`);
		if (afterCharacter !== ch) {
			return false;
		}
		// Do not over-type quotes after a backslash
		const chIsQuote = isQuote(ch);
		consoleObservableLogger.debug(`isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): chIsQuote → ${chIsQuote}`);
		const beforeCharacter = position.column > 2 ? lineText.charCodeAt(position.column - 2) : CharCode.Null;
		consoleObservableLogger.debug(`isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): beforeCharacter → ${beforeCharacter}`);
		if (beforeCharacter === CharCode.Backslash && chIsQuote) {
			return false;
		}
		// Must over-type a closing character typed by the editor
		if (config.autoClosingOvertype === 'auto') {
			let found = false;
			consoleObservableLogger.debug(`isAutoClosingOvertype(config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): found → ${found}`);
			for (let j = 0, lenJ = autoClosedCharacters.length; j < lenJ; j++) {
				const autoClosedCharacter = autoClosedCharacters[j];
				if (position.lineNumber === autoClosedCharacter.startLineNumber && position.column === autoClosedCharacter.startColumn) {
					found = true;
					break;
				}
			}
			if (!found) {
				return false;
			}
		}
	}
	return true;
}

function typeCommand(range: Range, text: string, keepPosition: boolean): ICommand {
	if (keepPosition) {
		consoleObservableLogger.debug(`>>> Entering typeCommand(range=${range},text=${text},keepPosition=${keepPosition})`);
		consoleObservableLogger.debug(`<<< Exiting typeCommand(range=${range},text=${text},keepPosition=${keepPosition})`);
		return new ReplaceCommandWithoutChangingPosition(range, text, true);
	} else {
		return new ReplaceCommand(range, text, true);
	}
}

export function shiftIndent(config: CursorConfiguration, indentation: string, count?: number): string {
	consoleObservableLogger.debug(`>>> Entering shiftIndent(config=${config},indentation=${indentation},count=${count})`);
	count = count || 1;
	return ShiftCommand.shiftIndent(indentation, indentation.length + count, config.tabSize, config.indentSize, config.insertSpaces);
}

export function unshiftIndent(config: CursorConfiguration, indentation: string, count?: number): string {
	consoleObservableLogger.debug(`>>> Entering unshiftIndent(config=${config},indentation=${indentation},count=${count})`);
	count = count || 1;
	return ShiftCommand.unshiftIndent(indentation, indentation.length + count, config.tabSize, config.indentSize, config.insertSpaces);
}

export function shouldSurroundChar(config: CursorConfiguration, ch: string): boolean {
	if (isQuote(ch)) {
		consoleObservableLogger.debug(`>>> Entering shouldSurroundChar(config=${config},ch=${ch})`);
		consoleObservableLogger.debug(`<<< Exiting shouldSurroundChar(config=${config},ch=${ch})`);
		return (config.autoSurround === 'quotes' || config.autoSurround === 'languageDefined');
	} else {
		// Character is a bracket
		return (config.autoSurround === 'brackets' || config.autoSurround === 'languageDefined');
	}
}
