/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ReplaceCommand } from '../commands/replaceCommand.js';
import { EditorAutoClosingEditStrategy, EditorAutoClosingStrategy } from '../config/editorOptions.js';
import { CursorConfiguration, EditOperationResult, EditOperationType, ICursorSimpleModel, isQuote } from '../cursorCommon.js';
import { CursorColumns } from '../core/cursorColumns.js';
import { MoveOperations } from './cursorMoveOperations.js';
import { Range } from '../core/range.js';
import { Selection } from '../core/selection.js';
import { ICommand } from '../editorCommon.js';
import { StandardAutoClosingPairConditional } from '../languages/languageConfiguration.js';
import { Position } from '../core/position.js';

export class DeleteOperations {

	public static deleteRight(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[]): [boolean, Array<ICommand | null>] {
		const commands: Array<ICommand | null> = [];
		let shouldPushStackElementBefore = (prevEditOperationType !== EditOperationType.DeletingRight);
		consoleObservableLogger.debug(`deleteRight(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections}): shouldPushStackElementBefore → ${shouldPushStackElementBefore}`);
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering deleteRight(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections})`);
			const selection = selections[i];

			const deleteSelection = this.getDeleteRightRange(selection, model, config);
			consoleObservableLogger.debug(`deleteRight(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections}): deleteSelection → ${deleteSelection}`);

			if (deleteSelection.isEmpty()) {
				// Probably at end of file => ignore
				commands[i] = null;
				continue;
			}

			if (deleteSelection.startLineNumber !== deleteSelection.endLineNumber) {
				shouldPushStackElementBefore = true;
			}

			consoleObservableLogger.debug(`<<< Exiting deleteRight(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections})`);
			commands[i] = new ReplaceCommand(deleteSelection, '');
		}
		return [shouldPushStackElementBefore, commands];
	}

	private static getDeleteRightRange(selection: Selection, model: ICursorSimpleModel, config: CursorConfiguration): Range {
		if (!selection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering getDeleteRightRange(selection=${selection},model=${model},config=${config})`);
			consoleObservableLogger.debug(`<<< Exiting getDeleteRightRange(selection=${selection},model=${model},config=${config})`);
			return selection;
		}

		const position = selection.getPosition();
		consoleObservableLogger.debug(`getDeleteRightRange(selection=${selection},model=${model},config=${config}): position → ${position}`);
		const rightOfPosition = MoveOperations.right(config, model, position);
		consoleObservableLogger.debug(`getDeleteRightRange(selection=${selection},model=${model},config=${config}): rightOfPosition → ${rightOfPosition}`);

		if (config.trimWhitespaceOnDelete && rightOfPosition.lineNumber !== position.lineNumber) {
			// Smart line join (deleting leading whitespace) is on
			// (and) Delete is happening at the end of a line
			const currentLineHasContent = (model.getLineFirstNonWhitespaceColumn(position.lineNumber) > 0);
			consoleObservableLogger.debug(`getDeleteRightRange(selection=${selection},model=${model},config=${config}): currentLineHasContent → ${currentLineHasContent}`);
			const firstNonWhitespaceColumn = model.getLineFirstNonWhitespaceColumn(rightOfPosition.lineNumber);
			if (currentLineHasContent && firstNonWhitespaceColumn > 0) {
				// The next line has content
				return new Range(
					rightOfPosition.lineNumber,
					firstNonWhitespaceColumn,
					position.lineNumber,
					position.column
				);
			}
		}

		return new Range(
			rightOfPosition.lineNumber,
			rightOfPosition.column,
			position.lineNumber,
			position.column
		);
	}

	public static isAutoClosingPairDelete(
		autoClosingDelete: EditorAutoClosingEditStrategy,
		autoClosingBrackets: EditorAutoClosingStrategy,
		autoClosingQuotes: EditorAutoClosingStrategy,
		autoClosingPairsOpen: Map<string, StandardAutoClosingPairConditional[]>,
		model: ICursorSimpleModel,
		selections: Selection[],
		autoClosedCharacters: Range[]
	): boolean {
		if (autoClosingBrackets === 'never' && autoClosingQuotes === 'never') {
			consoleObservableLogger.debug(`>>> Entering isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters})`);
			consoleObservableLogger.debug(`<<< Exiting isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters})`);
			return false;
		}
		if (autoClosingDelete === 'never') {
			return false;
		}

		for (let i = 0, len = selections.length; i < len; i++) {
			const selection = selections[i];
			const position = selection.getPosition();
			consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): position → ${position}`);

			if (!selection.isEmpty()) {
				return false;
			}

			const lineText = model.getLineContent(position.lineNumber);
			consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): lineText → ${lineText}`);
			if (position.column < 2 || position.column >= lineText.length + 1) {
				return false;
			}
			const character = lineText.charAt(position.column - 2);
			consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): character → ${character}`);

			const autoClosingPairCandidates = autoClosingPairsOpen.get(character);
			consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): autoClosingPairCandidates → ${autoClosingPairCandidates}`);
			if (!autoClosingPairCandidates) {
				return false;
			}

			if (isQuote(character)) {
				if (autoClosingQuotes === 'never') {
					return false;
				}
			} else {
				if (autoClosingBrackets === 'never') {
					return false;
				}
			}

			const afterCharacter = lineText.charAt(position.column - 1);
			consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): afterCharacter → ${afterCharacter}`);

			let foundAutoClosingPair = false;
			consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): foundAutoClosingPair → ${foundAutoClosingPair}`);
			for (const autoClosingPairCandidate of autoClosingPairCandidates) {
				if (autoClosingPairCandidate.open === character && autoClosingPairCandidate.close === afterCharacter) {
					foundAutoClosingPair = true;
				}
			}
			if (!foundAutoClosingPair) {
				return false;
			}

			// Must delete the pair only if it was automatically inserted by the editor
			if (autoClosingDelete === 'auto') {
				let found = false;
				consoleObservableLogger.debug(`isAutoClosingPairDelete(autoClosingDelete=${autoClosingDelete},autoClosingBrackets=${autoClosingBrackets},autoClosingQuotes=${autoClosingQuotes},autoClosingPairsOpen=${autoClosingPairsOpen},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): found → ${found}`);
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

	private static _runAutoClosingPairDelete(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[]): [boolean, ICommand[]] {
		const commands: ICommand[] = [];
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _runAutoClosingPairDelete(config=${config},model=${model},selections=${selections})`);
			const position = selections[i].getPosition();
			const deleteSelection = new Range(
				position.lineNumber,
				position.column - 1,
				position.lineNumber,
				position.column + 1
			);
			commands[i] = new ReplaceCommand(deleteSelection, '');
			consoleObservableLogger.debug(`_runAutoClosingPairDelete(config=${config},model=${model},selections=${selections}): position → ${position}`);
		}
		return [true, commands];
	}

	public static deleteLeft(prevEditOperationType: EditOperationType, config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[], autoClosedCharacters: Range[]): [boolean, Array<ICommand | null>] {
		if (this.isAutoClosingPairDelete(config.autoClosingDelete, config.autoClosingBrackets, config.autoClosingQuotes, config.autoClosingPairs.autoClosingPairsOpenByEnd, model, selections, autoClosedCharacters)) {
			consoleObservableLogger.debug(`>>> Entering deleteLeft(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters})`);
			consoleObservableLogger.debug(`<<< Exiting deleteLeft(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters})`);
			return this._runAutoClosingPairDelete(config, model, selections);
		}

		const commands: Array<ICommand | null> = [];
		let shouldPushStackElementBefore = (prevEditOperationType !== EditOperationType.DeletingLeft);
		consoleObservableLogger.debug(`deleteLeft(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): shouldPushStackElementBefore → ${shouldPushStackElementBefore}`);
		for (let i = 0, len = selections.length; i < len; i++) {
			const deleteRange = DeleteOperations.getDeleteLeftRange(selections[i], model, config);
			consoleObservableLogger.debug(`deleteLeft(prevEditOperationType=${prevEditOperationType},config=${config},model=${model},selections=${selections},autoClosedCharacters=${autoClosedCharacters}): deleteRange → ${deleteRange}`);

			// Ignore empty delete ranges, as they have no effect
			// They happen if the cursor is at the beginning of the file.
			if (deleteRange.isEmpty()) {
				commands[i] = null;
				continue;
			}

			if (deleteRange.startLineNumber !== deleteRange.endLineNumber) {
				shouldPushStackElementBefore = true;
			}

			commands[i] = new ReplaceCommand(deleteRange, '');
		}
		return [shouldPushStackElementBefore, commands];

	}

	private static getDeleteLeftRange(selection: Selection, model: ICursorSimpleModel, config: CursorConfiguration): Range {
		if (!selection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering getDeleteLeftRange(selection=${selection},model=${model},config=${config})`);
			consoleObservableLogger.debug(`<<< Exiting getDeleteLeftRange(selection=${selection},model=${model},config=${config})`);
			return selection;
		}

		const position = selection.getPosition();
		consoleObservableLogger.debug(`getDeleteLeftRange(selection=${selection},model=${model},config=${config}): position → ${position}`);

		// Unintend when using tab stops and cursor is within indentation
		if (config.useTabStops && position.column > 1) {
			const lineContent = model.getLineContent(position.lineNumber);
			consoleObservableLogger.debug(`getDeleteLeftRange(selection=${selection},model=${model},config=${config}): lineContent → ${lineContent}`);

			const firstNonWhitespaceIndex = strings.firstNonWhitespaceIndex(lineContent);
			const lastIndentationColumn = (
				firstNonWhitespaceIndex === -1
					? /* entire string is whitespace */ lineContent.length + 1
					: firstNonWhitespaceIndex + 1
			);

			consoleObservableLogger.debug(`getDeleteLeftRange(selection=${selection},model=${model},config=${config}): firstNonWhitespaceIndex → ${firstNonWhitespaceIndex}`);
			if (position.column <= lastIndentationColumn) {
				const fromVisibleColumn = config.visibleColumnFromColumn(model, position);
				consoleObservableLogger.debug(`getDeleteLeftRange(selection=${selection},model=${model},config=${config}): fromVisibleColumn → ${fromVisibleColumn}`);
				const toVisibleColumn = CursorColumns.prevIndentTabStop(fromVisibleColumn, config.indentSize);
				consoleObservableLogger.debug(`getDeleteLeftRange(selection=${selection},model=${model},config=${config}): toVisibleColumn → ${toVisibleColumn}`);
				const toColumn = config.columnFromVisibleColumn(model, position.lineNumber, toVisibleColumn);
				consoleObservableLogger.debug(`getDeleteLeftRange(selection=${selection},model=${model},config=${config}): toColumn → ${toColumn}`);
				return new Range(position.lineNumber, toColumn, position.lineNumber, position.column);
			}
		}

		return Range.fromPositions(DeleteOperations.getPositionAfterDeleteLeft(position, model), position);
	}

	private static getPositionAfterDeleteLeft(position: Position, model: ICursorSimpleModel): Position {
		if (position.column > 1) {
			consoleObservableLogger.debug(`>>> Entering getPositionAfterDeleteLeft(position=${position},model=${model})`);
			// Convert 1-based columns to 0-based offsets and back.
			const idx = strings.getLeftDeleteOffset(position.column - 1, model.getLineContent(position.lineNumber));
			consoleObservableLogger.debug(`getPositionAfterDeleteLeft(position=${position},model=${model}): idx → ${idx}`);
			consoleObservableLogger.debug(`<<< Exiting getPositionAfterDeleteLeft(position=${position},model=${model})`);
			return position.with(undefined, idx + 1);
		} else if (position.lineNumber > 1) {
			const newLine = position.lineNumber - 1;
			return new Position(newLine, model.getLineMaxColumn(newLine));
		} else {
			return position;
		}
	}

	public static cut(config: CursorConfiguration, model: ICursorSimpleModel, selections: Selection[]): EditOperationResult {
		const commands: Array<ICommand | null> = [];
		let lastCutRange: Range | null = null;
		selections.sort((a, b) => Position.compare(a.getStartPosition(), b.getEndPosition()));
		for (let i = 0, len = selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering cut(config=${config},model=${model},selections=${selections})`);
			const selection = selections[i];

			if (selection.isEmpty()) {
				if (config.emptySelectionClipboard) {
					// This is a full line cut

					const position = selection.getPosition();
					consoleObservableLogger.debug(`cut(config=${config},model=${model},selections=${selections}): position → ${position}`);

					let startLineNumber: number,
						startColumn: number,
						endLineNumber: number,
						endColumn: number;

					if (position.lineNumber < model.getLineCount()) {
						// Cutting a line in the middle of the model
						startLineNumber = position.lineNumber;
						startColumn = 1;
						endLineNumber = position.lineNumber + 1;
						endColumn = 1;
					} else if (position.lineNumber > 1 && lastCutRange?.endLineNumber !== position.lineNumber) {
						// Cutting the last line & there are more than 1 lines in the model & a previous cut operation does not touch the current cut operation
						startLineNumber = position.lineNumber - 1;
						startColumn = model.getLineMaxColumn(position.lineNumber - 1);
						endLineNumber = position.lineNumber;
						endColumn = model.getLineMaxColumn(position.lineNumber);
					} else {
						// Cutting the single line that the model contains
						startLineNumber = position.lineNumber;
						startColumn = 1;
						endLineNumber = position.lineNumber;
						endColumn = model.getLineMaxColumn(position.lineNumber);
					}

					const deleteSelection = new Range(
						startLineNumber,
						startColumn,
						endLineNumber,
						endColumn
					);
					lastCutRange = deleteSelection;

					if (!deleteSelection.isEmpty()) {
						commands[i] = new ReplaceCommand(deleteSelection, '');
					} else {
						commands[i] = null;
					}
				} else {
					// Cannot cut empty selection
					commands[i] = null;
				}
			} else {
				commands[i] = new ReplaceCommand(selection, '');
			consoleObservableLogger.debug(`<<< Exiting cut(config=${config},model=${model},selections=${selections})`);
			}
		}
		return new EditOperationResult(EditOperationType.Other, commands, {
			shouldPushStackElementBefore: true,
			shouldPushStackElementAfter: true
		});
	}
}
