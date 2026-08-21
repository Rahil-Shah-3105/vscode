/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Constants } from '../../../base/common/uint.js';
import { CursorColumns } from '../core/cursorColumns.js';
import { Position } from '../core/position.js';
import { Range } from '../core/range.js';
import { AtomicTabMoveOperations, Direction } from './cursorAtomicMoveOperations.js';
import { CursorConfiguration, ICursorSimpleModel, SelectionStartKind, SingleCursorState } from '../cursorCommon.js';
import { PositionAffinity } from '../model.js';

export class CursorPosition {
	_cursorPositionBrand: void = undefined;

	public readonly lineNumber: number;
	public readonly column: number;
	public readonly leftoverVisibleColumns: number;

	constructor(lineNumber: number, column: number, leftoverVisibleColumns: number) {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this.lineNumber = lineNumber;
		this.column = column;
		this.leftoverVisibleColumns = leftoverVisibleColumns;
		consoleObservableLogger.debug(`constructor(): column → ${column}`);
	}
}

export class MoveOperations {
	public static leftPosition(model: ICursorSimpleModel, position: Position): Position {
		if (position.column > model.getLineMinColumn(position.lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering leftPosition(model=${model},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting leftPosition(model=${model},position=${position})`);
			return position.delta(undefined, -strings.prevCharLength(model.getLineContent(position.lineNumber), position.column - 1));
		} else if (position.lineNumber > 1) {
			const newLineNumber = position.lineNumber - 1;
			return new Position(newLineNumber, model.getLineMaxColumn(newLineNumber));
		} else {
			return position;
		}
	}

	private static leftPositionAtomicSoftTabs(model: ICursorSimpleModel, position: Position, tabSize: number): Position {
		if (position.column <= model.getLineIndentColumn(position.lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering leftPositionAtomicSoftTabs(model=${model},position=${position},tabSize=${tabSize})`);
			const minColumn = model.getLineMinColumn(position.lineNumber);
			const lineContent = model.getLineContent(position.lineNumber);
			consoleObservableLogger.debug(`leftPositionAtomicSoftTabs(model=${model},position=${position},tabSize=${tabSize}): minColumn → ${minColumn}`);
			consoleObservableLogger.debug(`leftPositionAtomicSoftTabs(model=${model},position=${position},tabSize=${tabSize}): lineContent → ${lineContent}`);
			const newPosition = AtomicTabMoveOperations.atomicPosition(lineContent, position.column - 1, tabSize, Direction.Left);
			if (newPosition !== -1 && newPosition + 1 >= minColumn) {
				consoleObservableLogger.debug(`leftPositionAtomicSoftTabs(model=${model},position=${position},tabSize=${tabSize}): newPosition → ${newPosition}`);
				return new Position(position.lineNumber, newPosition + 1);
			consoleObservableLogger.debug(`<<< Exiting leftPositionAtomicSoftTabs(model=${model},position=${position},tabSize=${tabSize})`);
			}
		}
		return this.leftPosition(model, position);
	}

	private static left(config: CursorConfiguration, model: ICursorSimpleModel, position: Position): CursorPosition {
		consoleObservableLogger.debug(`>>> Entering left(config=${config},model=${model},position=${position})`);
		const pos = config.stickyTabStops
			? MoveOperations.leftPositionAtomicSoftTabs(model, position, config.tabSize)
			: MoveOperations.leftPosition(model, position);
		consoleObservableLogger.debug(`<<< Exiting left(config=${config},model=${model},position=${position})`);
		return new CursorPosition(pos.lineNumber, pos.column, 0);
	}

	/**
	 * @param noOfColumns Must be either `1`
	 * or `Math.round(viewModel.getLineContent(viewLineNumber).length / 2)` (for half lines).
	*/
	public static moveLeft(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean, noOfColumns: number): SingleCursorState {
		let lineNumber: number,
			column: number;

		if (cursor.hasSelection() && !inSelectionMode) {
			consoleObservableLogger.debug(`>>> Entering moveLeft(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns})`);
			// If the user has a selection and does not want to extend it,
			// put the cursor at the beginning of the selection.
			lineNumber = cursor.selection.startLineNumber;
			consoleObservableLogger.debug(`<<< Exiting moveLeft(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns})`);
			column = cursor.selection.startColumn;
		} else {
			// This has no effect if noOfColumns === 1.
			// It is ok to do so in the half-line scenario.
			const pos = cursor.position.delta(undefined, -(noOfColumns - 1));
			consoleObservableLogger.debug(`moveLeft(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns}): pos → ${pos}`);
			// We clip the position before normalization, as normalization is not defined
			// for possibly negative columns.
			const normalizedPos = model.normalizePosition(MoveOperations.clipPositionColumn(pos, model), PositionAffinity.Left);
			consoleObservableLogger.debug(`moveLeft(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns}): normalizedPos → ${normalizedPos}`);
			const p = MoveOperations.left(config, model, normalizedPos);
			consoleObservableLogger.debug(`moveLeft(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns}): p → ${p}`);

			lineNumber = p.lineNumber;
			column = p.column;
		}

		return cursor.move(inSelectionMode, lineNumber, column, 0);
	}

	/**
	 * Adjusts the column so that it is within min/max of the line.
	*/
	private static clipPositionColumn(position: Position, model: ICursorSimpleModel): Position {
		consoleObservableLogger.debug(`>>> Entering clipPositionColumn(position=${position},model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting clipPositionColumn(position=${position},model=${model})`);
		return new Position(
			position.lineNumber,
			MoveOperations.clipRange(position.column, model.getLineMinColumn(position.lineNumber),
				model.getLineMaxColumn(position.lineNumber))
		);
	}

	private static clipRange(value: number, min: number, max: number): number {
		if (value < min) {
			consoleObservableLogger.debug(`>>> Entering clipRange(value=${value},min=${min},max=${max})`);
			consoleObservableLogger.debug(`<<< Exiting clipRange(value=${value},min=${min},max=${max})`);
			return min;
		}
		if (value > max) {
			return max;
		}
		return value;
	}

	public static rightPosition(model: ICursorSimpleModel, lineNumber: number, column: number): Position {
		if (column < model.getLineMaxColumn(lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering rightPosition(model=${model},lineNumber=${lineNumber},column=${column})`);
			consoleObservableLogger.debug(`<<< Exiting rightPosition(model=${model},lineNumber=${lineNumber},column=${column})`);
			column = column + strings.nextCharLength(model.getLineContent(lineNumber), column - 1);
		} else if (lineNumber < model.getLineCount()) {
			lineNumber = lineNumber + 1;
			column = model.getLineMinColumn(lineNumber);
		}
		consoleObservableLogger.debug(`rightPosition(model=${model},lineNumber=${lineNumber},column=${column}): column → ${column}`);
		return new Position(lineNumber, column);
	}

	public static rightPositionAtomicSoftTabs(model: ICursorSimpleModel, lineNumber: number, column: number, tabSize: number, indentSize: number): Position {
		if (column < model.getLineIndentColumn(lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering rightPositionAtomicSoftTabs(model=${model},lineNumber=${lineNumber},column=${column},tabSize=${tabSize},indentSize=${indentSize})`);
			const lineContent = model.getLineContent(lineNumber);
			const newPosition = AtomicTabMoveOperations.atomicPosition(lineContent, column - 1, tabSize, Direction.Right);
			consoleObservableLogger.debug(`rightPositionAtomicSoftTabs(model=${model},lineNumber=${lineNumber},column=${column},tabSize=${tabSize},indentSize=${indentSize}): lineContent → ${lineContent}`);
			if (newPosition !== -1) {
				consoleObservableLogger.debug(`rightPositionAtomicSoftTabs(model=${model},lineNumber=${lineNumber},column=${column},tabSize=${tabSize},indentSize=${indentSize}): newPosition → ${newPosition}`);
				return new Position(lineNumber, newPosition + 1);
			consoleObservableLogger.debug(`<<< Exiting rightPositionAtomicSoftTabs(model=${model},lineNumber=${lineNumber},column=${column},tabSize=${tabSize},indentSize=${indentSize})`);
			}
		}
		return this.rightPosition(model, lineNumber, column);
	}

	public static right(config: CursorConfiguration, model: ICursorSimpleModel, position: Position): CursorPosition {
		consoleObservableLogger.debug(`>>> Entering right(config=${config},model=${model},position=${position})`);
		const pos = config.stickyTabStops
			? MoveOperations.rightPositionAtomicSoftTabs(model, position.lineNumber, position.column, config.tabSize, config.indentSize)
			: MoveOperations.rightPosition(model, position.lineNumber, position.column);
		consoleObservableLogger.debug(`<<< Exiting right(config=${config},model=${model},position=${position})`);
		return new CursorPosition(pos.lineNumber, pos.column, 0);
	}

	public static moveRight(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean, noOfColumns: number): SingleCursorState {
		let lineNumber: number,
			column: number;

		if (cursor.hasSelection() && !inSelectionMode) {
			consoleObservableLogger.debug(`>>> Entering moveRight(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns})`);
			// If we are in selection mode, move right without selection cancels selection and puts cursor at the end of the selection
			lineNumber = cursor.selection.endLineNumber;
			consoleObservableLogger.debug(`<<< Exiting moveRight(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns})`);
			column = cursor.selection.endColumn;
		} else {
			const pos = cursor.position.delta(undefined, noOfColumns - 1);
			consoleObservableLogger.debug(`moveRight(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns}): pos → ${pos}`);
			const normalizedPos = model.normalizePosition(MoveOperations.clipPositionColumn(pos, model), PositionAffinity.Right);
			consoleObservableLogger.debug(`moveRight(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns}): normalizedPos → ${normalizedPos}`);
			const r = MoveOperations.right(config, model, normalizedPos);
			consoleObservableLogger.debug(`moveRight(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},noOfColumns=${noOfColumns}): r → ${r}`);
			lineNumber = r.lineNumber;
			column = r.column;
		}

		return cursor.move(inSelectionMode, lineNumber, column, 0);
	}

	public static vertical(config: CursorConfiguration, model: ICursorSimpleModel, lineNumber: number, column: number, leftoverVisibleColumns: number, newLineNumber: number, allowMoveOnEdgeLine: boolean, normalizationAffinity?: PositionAffinity): CursorPosition {
		const currentVisibleColumn = CursorColumns.visibleColumnFromColumn(model.getLineContent(lineNumber), column, config.tabSize) + leftoverVisibleColumns;
		consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): currentVisibleColumn → ${currentVisibleColumn}`);
		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): lineCount → ${lineCount}`);
		const wasOnFirstPosition = (lineNumber === 1 && column === 1);
		consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): wasOnFirstPosition → ${wasOnFirstPosition}`);
		const wasOnLastPosition = (lineNumber === lineCount && column === model.getLineMaxColumn(lineNumber));
		consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): wasOnLastPosition → ${wasOnLastPosition}`);
		const wasAtEdgePosition = (newLineNumber < lineNumber ? wasOnFirstPosition : wasOnLastPosition);
		consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): wasAtEdgePosition → ${wasAtEdgePosition}`);

		lineNumber = newLineNumber;
		if (lineNumber < 1) {
			consoleObservableLogger.debug(`>>> Entering vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity})`);
			lineNumber = 1;
			if (allowMoveOnEdgeLine) {
				column = model.getLineMinColumn(lineNumber);
			} else {
				column = Math.min(model.getLineMaxColumn(lineNumber), column);
			}
		} else if (lineNumber > lineCount) {
			lineNumber = lineCount;
			if (allowMoveOnEdgeLine) {
				column = model.getLineMaxColumn(lineNumber);
			} else {
				column = Math.min(model.getLineMaxColumn(lineNumber), column);
			}
		} else {
			column = config.columnFromVisibleColumn(model, lineNumber, currentVisibleColumn);
		}

		if (wasAtEdgePosition) {
			leftoverVisibleColumns = 0;
		} else {
			leftoverVisibleColumns = currentVisibleColumn - CursorColumns.visibleColumnFromColumn(model.getLineContent(lineNumber), column, config.tabSize);
		}

		if (normalizationAffinity !== undefined) {
			const position = new Position(lineNumber, column);
			consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): position → ${position}`);
			const newPosition = model.normalizePosition(position, normalizationAffinity);
			consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): newPosition → ${newPosition}`);
			leftoverVisibleColumns = leftoverVisibleColumns + (column - newPosition.column);
			lineNumber = newPosition.lineNumber;
			consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): leftoverVisibleColumns → ${leftoverVisibleColumns}`);
			consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): lineNumber → ${lineNumber}`);
			column = newPosition.column;
		}
		consoleObservableLogger.debug(`vertical(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},newLineNumber=${newLineNumber},allowMoveOnEdgeLine=${allowMoveOnEdgeLine},normalizationAffinity=${normalizationAffinity}): column → ${column}`);
		return new CursorPosition(lineNumber, column, leftoverVisibleColumns);
	}

	public static down(config: CursorConfiguration, model: ICursorSimpleModel, lineNumber: number, column: number, leftoverVisibleColumns: number, count: number, allowMoveOnLastLine: boolean): CursorPosition {
		consoleObservableLogger.debug(`>>> Entering down(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},count=${count},allowMoveOnLastLine=${allowMoveOnLastLine})`);
		consoleObservableLogger.debug(`<<< Exiting down(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},count=${count},allowMoveOnLastLine=${allowMoveOnLastLine})`);
		return this.vertical(config, model, lineNumber, column, leftoverVisibleColumns, lineNumber + count, allowMoveOnLastLine, PositionAffinity.RightOfInjectedText);
	}

	public static moveDown(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean, linesCount: number): SingleCursorState {
		let lineNumber: number,
			column: number;

		if (cursor.hasSelection() && !inSelectionMode) {
			consoleObservableLogger.debug(`>>> Entering moveDown(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},linesCount=${linesCount})`);
			// If we are in selection mode, move down acts relative to the end of selection
			lineNumber = cursor.selection.endLineNumber;
			consoleObservableLogger.debug(`<<< Exiting moveDown(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},linesCount=${linesCount})`);
			column = cursor.selection.endColumn;
		} else {
			lineNumber = cursor.position.lineNumber;
			column = cursor.position.column;
		}

		let i = 0;
		let r: CursorPosition;
		do {
			r = MoveOperations.down(config, model, lineNumber + i, column, cursor.leftoverVisibleColumns, linesCount, true);
			const np = model.normalizePosition(new Position(r.lineNumber, r.column), PositionAffinity.None);
			if (np.lineNumber > lineNumber) {
				consoleObservableLogger.debug(`moveDown(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},linesCount=${linesCount}): np → ${np}`);
				break;
			}
		} while (i++ < 10 && lineNumber + i < model.getLineCount());

		return cursor.move(inSelectionMode, r.lineNumber, r.column, r.leftoverVisibleColumns);
	}

	public static translateDown(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState): SingleCursorState {
		consoleObservableLogger.debug(`>>> Entering translateDown(config=${config},model=${model},cursor=${cursor})`);
		const selection = cursor.selection;

		const selectionStart = MoveOperations.down(config, model, selection.selectionStartLineNumber, selection.selectionStartColumn, cursor.selectionStartLeftoverVisibleColumns, 1, false);
		consoleObservableLogger.debug(`translateDown(config=${config},model=${model},cursor=${cursor}): selectionStart → ${selectionStart}`);
		const position = MoveOperations.down(config, model, selection.positionLineNumber, selection.positionColumn, cursor.leftoverVisibleColumns, 1, false);
		consoleObservableLogger.debug(`translateDown(config=${config},model=${model},cursor=${cursor}): position → ${position}`);

		consoleObservableLogger.debug(`<<< Exiting translateDown(config=${config},model=${model},cursor=${cursor})`);
		return new SingleCursorState(
			new Range(selectionStart.lineNumber, selectionStart.column, selectionStart.lineNumber, selectionStart.column),
			SelectionStartKind.Simple,
			selectionStart.leftoverVisibleColumns,
			new Position(position.lineNumber, position.column),
			position.leftoverVisibleColumns
		);
	}

	public static up(config: CursorConfiguration, model: ICursorSimpleModel, lineNumber: number, column: number, leftoverVisibleColumns: number, count: number, allowMoveOnFirstLine: boolean): CursorPosition {
		consoleObservableLogger.debug(`>>> Entering up(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},count=${count},allowMoveOnFirstLine=${allowMoveOnFirstLine})`);
		consoleObservableLogger.debug(`<<< Exiting up(config=${config},model=${model},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns},count=${count},allowMoveOnFirstLine=${allowMoveOnFirstLine})`);
		return this.vertical(config, model, lineNumber, column, leftoverVisibleColumns, lineNumber - count, allowMoveOnFirstLine, PositionAffinity.LeftOfInjectedText);
	}

	public static moveUp(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean, linesCount: number): SingleCursorState {
		let lineNumber: number,
			column: number;

		if (cursor.hasSelection() && !inSelectionMode) {
			consoleObservableLogger.debug(`>>> Entering moveUp(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},linesCount=${linesCount})`);
			// If we are in selection mode, move up acts relative to the beginning of selection
			lineNumber = cursor.selection.startLineNumber;
			consoleObservableLogger.debug(`<<< Exiting moveUp(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},linesCount=${linesCount})`);
			column = cursor.selection.startColumn;
		} else {
			lineNumber = cursor.position.lineNumber;
			column = cursor.position.column;
		}

		const r = MoveOperations.up(config, model, lineNumber, column, cursor.leftoverVisibleColumns, linesCount, true);
		consoleObservableLogger.debug(`moveUp(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},linesCount=${linesCount}): r → ${r}`);

		return cursor.move(inSelectionMode, r.lineNumber, r.column, r.leftoverVisibleColumns);
	}

	public static translateUp(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState): SingleCursorState {
	consoleObservableLogger.debug(`>>> Entering translateUp(config=${config},model=${model},cursor=${cursor})`);

		const selection = cursor.selection;

		const selectionStart = MoveOperations.up(config, model, selection.selectionStartLineNumber, selection.selectionStartColumn, cursor.selectionStartLeftoverVisibleColumns, 1, false);
		consoleObservableLogger.debug(`translateUp(config=${config},model=${model},cursor=${cursor}): selectionStart → ${selectionStart}`);
		const position = MoveOperations.up(config, model, selection.positionLineNumber, selection.positionColumn, cursor.leftoverVisibleColumns, 1, false);
		consoleObservableLogger.debug(`translateUp(config=${config},model=${model},cursor=${cursor}): position → ${position}`);

		consoleObservableLogger.debug(`<<< Exiting translateUp(config=${config},model=${model},cursor=${cursor})`);
		return new SingleCursorState(
			new Range(selectionStart.lineNumber, selectionStart.column, selectionStart.lineNumber, selectionStart.column),
			SelectionStartKind.Simple,
			selectionStart.leftoverVisibleColumns,
			new Position(position.lineNumber, position.column),
			position.leftoverVisibleColumns
		);
	}

	private static _isBlankLine(model: ICursorSimpleModel, lineNumber: number): boolean {
		if (model.getLineFirstNonWhitespaceColumn(lineNumber) === 0) {
			consoleObservableLogger.debug(`>>> Entering _isBlankLine(model=${model},lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting _isBlankLine(model=${model},lineNumber=${lineNumber})`);
			// empty or contains only whitespace
			return true;
		}
		return false;
	}

	public static moveToPrevBlankLine(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean): SingleCursorState {
		let lineNumber = cursor.position.lineNumber;

		// If our current line is blank, move to the previous non-blank line
		while (lineNumber > 1 && this._isBlankLine(model, lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering moveToPrevBlankLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
			consoleObservableLogger.debug(`<<< Exiting moveToPrevBlankLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
			lineNumber--;
		}

		// Find the previous blank line
		while (lineNumber > 1 && !this._isBlankLine(model, lineNumber)) {
			lineNumber--;
		}

		return cursor.move(inSelectionMode, lineNumber, model.getLineMinColumn(lineNumber), 0);
	}

	public static moveToNextBlankLine(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean): SingleCursorState {
		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`moveToNextBlankLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode}): lineCount → ${lineCount}`);
		let lineNumber = cursor.position.lineNumber;

		// If our current line is blank, move to the next non-blank line
		while (lineNumber < lineCount && this._isBlankLine(model, lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering moveToNextBlankLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
			consoleObservableLogger.debug(`<<< Exiting moveToNextBlankLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
			lineNumber++;
		}

		// Find the next blank line
		while (lineNumber < lineCount && !this._isBlankLine(model, lineNumber)) {
			lineNumber++;
		}

		return cursor.move(inSelectionMode, lineNumber, model.getLineMinColumn(lineNumber), 0);
	}

	public static moveToBeginningOfLine(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean): SingleCursorState {
		const lineNumber = cursor.position.lineNumber;
		const minColumn = model.getLineMinColumn(lineNumber);
		consoleObservableLogger.debug(`moveToBeginningOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode}): minColumn → ${minColumn}`);
		const firstNonBlankColumn = model.getLineFirstNonWhitespaceColumn(lineNumber) || minColumn;
		consoleObservableLogger.debug(`moveToBeginningOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode}): firstNonBlankColumn → ${firstNonBlankColumn}`);

		let column: number;

		const relevantColumnNumber = cursor.position.column;
		if (relevantColumnNumber === firstNonBlankColumn) {
			consoleObservableLogger.debug(`>>> Entering moveToBeginningOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
			consoleObservableLogger.debug(`<<< Exiting moveToBeginningOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
			column = minColumn;
		} else {
			column = firstNonBlankColumn;
		}

		consoleObservableLogger.debug(`moveToBeginningOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode}): column → ${column}`);
		return cursor.move(inSelectionMode, lineNumber, column, 0);
	}

	public static moveToEndOfLine(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean, sticky: boolean): SingleCursorState {
		consoleObservableLogger.debug(`>>> Entering moveToEndOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},sticky=${sticky})`);
		const lineNumber = cursor.position.lineNumber;
		const maxColumn = model.getLineMaxColumn(lineNumber);
		consoleObservableLogger.debug(`moveToEndOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},sticky=${sticky}): maxColumn → ${maxColumn}`);
		consoleObservableLogger.debug(`<<< Exiting moveToEndOfLine(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode},sticky=${sticky})`);
		return cursor.move(inSelectionMode, lineNumber, maxColumn, sticky ? Constants.MAX_SAFE_SMALL_INTEGER - maxColumn : 0);
	}

	public static moveToBeginningOfBuffer(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean): SingleCursorState {
		consoleObservableLogger.debug(`>>> Entering moveToBeginningOfBuffer(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
		consoleObservableLogger.debug(`<<< Exiting moveToBeginningOfBuffer(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
		return cursor.move(inSelectionMode, 1, 1, 0);
	}

	public static moveToEndOfBuffer(config: CursorConfiguration, model: ICursorSimpleModel, cursor: SingleCursorState, inSelectionMode: boolean): SingleCursorState {
		consoleObservableLogger.debug(`>>> Entering moveToEndOfBuffer(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
		const lastLineNumber = model.getLineCount();
		consoleObservableLogger.debug(`moveToEndOfBuffer(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode}): lastLineNumber → ${lastLineNumber}`);
		const lastColumn = model.getLineMaxColumn(lastLineNumber);
		consoleObservableLogger.debug(`moveToEndOfBuffer(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode}): lastColumn → ${lastColumn}`);

		consoleObservableLogger.debug(`<<< Exiting moveToEndOfBuffer(config=${config},model=${model},cursor=${cursor},inSelectionMode=${inSelectionMode})`);
		return cursor.move(inSelectionMode, lastLineNumber, lastColumn, 0);
	}
}
