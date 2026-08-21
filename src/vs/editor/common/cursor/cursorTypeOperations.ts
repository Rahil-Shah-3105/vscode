consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ShiftCommand } from '../commands/shiftCommand.js';
import { CompositionSurroundSelectionCommand } from '../commands/surroundSelectionCommand.js';
import { CursorConfiguration, EditOperationResult, EditOperationType, ICursorSimpleModel, isQuote } from '../cursorCommon.js';
import { Range } from '../core/range.js';
import { Selection } from '../core/selection.js';
import { Position } from '../core/position.js';
import { ICommand } from '../editorCommon.js';
import { ITextModel } from '../model.js';
import { AutoClosingOpenCharTypeOperation, AutoClosingOvertypeOperation, AutoClosingOvertypeWithInterceptorsOperation, AutoIndentOperation, CompositionOperation, CompositionEndOvertypeOperation, EnterOperation, InterceptorElectricCharOperation, PasteOperation, shiftIndent, shouldSurroundChar, SimpleCharacterTypeOperation, SurroundSelectionOperation, TabOperation, TypeWithoutInterceptorsOperation, unshiftIndent } from './cursorTypeEditOperations.js';

export class TypeOperations {

	public static indent(config: CursorConfiguration, model: ICursorSimpleModel | null, selections: Selection[] | null): ICommand[] {
		if (model === null || selections === null) {
			consoleObservableLogger.debug(`>>> Entering indent(config=${config},model=${model},selections=${selections})`);
			consoleObservableLogger.debug(`<<< Exiting indent(config=${config},model=${model},selections=${selections})`);
			return [];
		}

		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			commands[i] = new ShiftCommand(selections[i], {
				isUnshift: false,
				tabSize: config.tabSize,
				indentSize: config.indentSize,
				insertSpaces: config.insertSpaces,
				useTabStops: config.useTabStops,
				autoIndent: config.autoIndent
			}, config.languageConfigurationService);
		}
		return commands;
	}

	public static outdent(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[]): ICommand[] {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering outdent(config=${config},model=${model},selections=${selections})`);
			commands[i] = new ShiftCommand(selections[i], {
				isUnshift: true,
				tabSize: config.tabSize,
				indentSize: config.indentSize,
				insertSpaces: config.insertSpaces,
				useTabStops: config.useTabStops,
				autoIndent: config.autoIndent
			}, config.languageConfigurationService);
		}
		return commands;
	}

	public static shiftIndent(config: CursorConfiguration, indentation: string, count?: number): string {
		consoleObservableLogger.debug(`>>> Entering shiftIndent(config=${config},indentation=${indentation},count=${count})`);
		consoleObservableLogger.debug(`<<< Exiting shiftIndent(config=${config},indentation=${indentation},count=${count})`);
		return shiftIndent(config, indentation, count);
	}

	public static unshiftIndent(config: CursorConfiguration, indentation: string, count?: number): string {
		consoleObservableLogger.debug(`>>> Entering unshiftIndent(config=${config},indentation=${indentation},count=${count})`);
		consoleObservableLogger.debug(`<<< Exiting unshiftIndent(config=${config},indentation=${indentation},count=${count})`);
		return unshiftIndent(config, indentation, count);
	}

	public static paste(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[], text: string, pasteOnNewLine: boolean, multicursorText: string[]): EditOperationResult {
		consoleObservableLogger.debug(`>>> Entering paste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine},multicursorText=${multicursorText})`);
		consoleObservableLogger.debug(`<<< Exiting paste(config=${config},model=${model},selections=${selections},text=${text},pasteOnNewLine=${pasteOnNewLine},multicursorText=${multicursorText})`);
		return PasteOperation.getEdits(config, model, selections, text, pasteOnNewLine, multicursorText);
	}

	public static tab(config: CursorConfiguration, model: ITextModel, selections: Selection[]): ICommand[] {
		consoleObservableLogger.debug(`>>> Entering tab(config=${config},model=${model},selections=${selections})`);
		consoleObservableLogger.debug(`<<< Exiting tab(config=${config},model=${model},selections=${selections})`);
		return TabOperation.getCommands(config, model, selections);
	}

	public static compositionType(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selections: Selection[], text: string, replacePrevCharCnt: number, replaceNextCharCnt: number, positionDelta: number): EditOperationResult {
		consoleObservableLogger.debug(`>>> Entering compositionType(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta})`);
		consoleObservableLogger.debug(`<<< Exiting compositionType(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},text=${text},replacePrevCharCnt=${replacePrevCharCnt},replaceNextCharCnt=${replaceNextCharCnt},positionDelta=${positionDelta})`);
		return CompositionOperation.getEdits(prevEditOperationType, config, model, selections, text, replacePrevCharCnt, replaceNextCharCnt, positionDelta);
	}

	/**
	 * This is very similar with typing, but the character is already in the text buffer!
	 */
	public static compositionEndWithInterceptors(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, compositions: CompositionOutcome[] | null, selections: Selection[], autoClosedCharacters: Range[]): EditOperationResult | null {
		if (!compositions) {
			consoleObservableLogger.debug(`>>> Entering compositionEndWithInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},compositions=${compositions},selections=${selections},autoClosedCharacters=${autoClosedCharacters})`);
			// could not deduce what the composition did
			consoleObservableLogger.debug(`<<< Exiting compositionEndWithInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},compositions=${compositions},selections=${selections},autoClosedCharacters=${autoClosedCharacters})`);
			return null;
		}

		let insertedText: string | null = null;
		for (const composition of compositions) {
			if (insertedText === null) {
				insertedText = composition.insertedText;
			} else if (insertedText !== composition.insertedText) {
				// not all selections agree on what was typed
				return null;
			}
		}

		if (!insertedText || insertedText.length !== 1) {
			// we're only interested in the case where a single character was inserted
			return CompositionEndOvertypeOperation.getEdits(config, compositions);
		}

		const ch = insertedText;

		let hasDeletion = false;
		consoleObservableLogger.debug(`compositionEndWithInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},compositions=${compositions},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): hasDeletion → ${hasDeletion}`);
		for (const composition of compositions) {
			if (composition.deletedText.length !== 0) {
				hasDeletion = true;
				break;
			}
		}

		if (hasDeletion) {
			// Check if this could have been a surround selection

			if (!shouldSurroundChar(config, ch) || !config.surroundingPairs.hasOwnProperty(ch)) {
				return null;
			}

			const isTypingAQuoteCharacter = isQuote(ch);

			for (const composition of compositions) {
				if (composition.deletedSelectionStart !== 0 || composition.deletedSelectionEnd !== composition.deletedText.length) {
					// more text was deleted than was selected, so this could not have been a surround selection
					return null;
				}
				if (/^[ \t]+$/.test(composition.deletedText)) {
					// deleted text was only whitespace
					return null;
				}
				if (isTypingAQuoteCharacter && isQuote(composition.deletedText)) {
					// deleted text was a quote
					return null;
				}
			}

			const positions: Position[] = [];
			for (const selection of selections) {
				if (!selection.isEmpty()) {
					return null;
				}
				positions.push(selection.getPosition());
			}

			if (positions.length !== compositions.length) {
				return null;
			}

			const commands: ICommand[] = [];
			for (let i = 0, len = positions.length; i < len; i++) {
				commands.push(new CompositionSurroundSelectionCommand(positions[i], compositions[i].deletedText, config.surroundingPairs[ch]));
			}
			return new EditOperationResult(EditOperationType.TypingOther, commands, {
				shouldPushStackElementBefore: true,
				shouldPushStackElementAfter: false
			});
		}

		const autoClosingOvertypeEdits = AutoClosingOvertypeWithInterceptorsOperation.getEdits(config, model, selections, autoClosedCharacters, ch);
		consoleObservableLogger.debug(`compositionEndWithInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},compositions=${compositions},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): autoClosingOvertypeEdits → ${autoClosingOvertypeEdits}`);
		if (autoClosingOvertypeEdits !== undefined) {
			return autoClosingOvertypeEdits;
		}

		const autoClosingOpenCharEdits = AutoClosingOpenCharTypeOperation.getEdits(config, model, selections, ch, true, false);
		consoleObservableLogger.debug(`compositionEndWithInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},compositions=${compositions},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): autoClosingOpenCharEdits → ${autoClosingOpenCharEdits}`);
		if (autoClosingOpenCharEdits !== undefined) {
			return autoClosingOpenCharEdits;
		}

		return CompositionEndOvertypeOperation.getEdits(config, compositions);
	}

	public static typeWithInterceptors(isDoingComposition: boolean, prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selections: Selection[], autoClosedCharacters: Range[], ch: string): EditOperationResult {

		const enterEdits = EnterOperation.getEdits(config, model, selections, ch, isDoingComposition);
		consoleObservableLogger.debug(`typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): enterEdits → ${enterEdits}`);
		if (enterEdits !== undefined) {
			consoleObservableLogger.debug(`>>> Entering typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch})`);
			consoleObservableLogger.debug(`<<< Exiting typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch})`);
			return enterEdits;
		}

		const autoIndentEdits = AutoIndentOperation.getEdits(config, model, selections, ch, isDoingComposition);
		consoleObservableLogger.debug(`typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): autoIndentEdits → ${autoIndentEdits}`);
		if (autoIndentEdits !== undefined) {
			return autoIndentEdits;
		}

		const autoClosingOverTypeEdits = AutoClosingOvertypeOperation.getEdits(prevEditOperationType, config, model, selections, autoClosedCharacters, ch);
		consoleObservableLogger.debug(`typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): autoClosingOverTypeEdits → ${autoClosingOverTypeEdits}`);
		if (autoClosingOverTypeEdits !== undefined) {
			return autoClosingOverTypeEdits;
		}

		const autoClosingOpenCharEdits = AutoClosingOpenCharTypeOperation.getEdits(config, model, selections, ch, false, isDoingComposition);
		consoleObservableLogger.debug(`typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): autoClosingOpenCharEdits → ${autoClosingOpenCharEdits}`);
		if (autoClosingOpenCharEdits !== undefined) {
			return autoClosingOpenCharEdits;
		}

		const surroundSelectionEdits = SurroundSelectionOperation.getEdits(config, model, selections, ch, isDoingComposition);
		consoleObservableLogger.debug(`typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): surroundSelectionEdits → ${surroundSelectionEdits}`);
		if (surroundSelectionEdits !== undefined) {
			return surroundSelectionEdits;
		}

		const interceptorElectricCharOperation = InterceptorElectricCharOperation.getEdits(prevEditOperationType, config, model, selections, ch, isDoingComposition);
		if (interceptorElectricCharOperation !== undefined) {
		consoleObservableLogger.debug(`typeWithInterceptors(isDoingComposition=${isDoingComposition},prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters},ch=${ch}): interceptorElectricCharOperation → ${interceptorElectricCharOperation}`);
			return interceptorElectricCharOperation;
		}

		return SimpleCharacterTypeOperation.getEdits(config, prevEditOperationType, selections, ch, isDoingComposition);
	}

	public static typeWithoutInterceptors(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ITextModel, selections: Selection[], str: string): EditOperationResult {
		consoleObservableLogger.debug(`>>> Entering typeWithoutInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},str=${str})`);
		consoleObservableLogger.debug(`<<< Exiting typeWithoutInterceptors(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},str=${str})`);
		return TypeWithoutInterceptorsOperation.getEdits(prevEditOperationType, selections, str);
	}
}

export class CompositionOutcome {
	constructor(
		public readonly deletedText: string,
		public readonly deletedSelectionStart: number,
		public readonly deletedSelectionEnd: number,
		public readonly insertedText: string,
		public readonly insertedSelectionStart: number,
		public readonly insertedSelectionEnd: number,
		public readonly insertedTextRange: Range,
	) { }
}
