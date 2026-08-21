consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CursorConfiguration, ICursorSimpleModel, SingleCursorState, IColumnSelectData, SelectionStartKind } from '../cursorCommon.js';
import { Position } from '../core/position.js';
import { Range } from '../core/range.js';

export class ColumnSelection {

	public static columnSelect(config: CursorConfiguration, model: ICursorSimpleModel, fromLineNumber: number, fromVisibleColumn: number, toLineNumber: number, toVisibleColumn: number): IColumnSelectResult {
		consoleObservableLogger.debug(`>>> Entering columnSelect(config=${config},model=${model},fromLineNumber=${fromLineNumber},fromVisibleColumn=${fromVisibleColumn},toLineNumber=${toLineNumber},toVisibleColumn=${toVisibleColumn})`);
		const lineCount = Math.abs(toLineNumber - fromLineNumber) + 1;
		const reversed = (fromLineNumber > toLineNumber);
		const isRTL = (fromVisibleColumn > toVisibleColumn);
		const isLTR = (fromVisibleColumn < toVisibleColumn);

		const result: SingleCursorState[] = [];

		// console.log(`fromVisibleColumn: ${fromVisibleColumn}, toVisibleColumn: ${toVisibleColumn}`);

		for (let i = 0; i < lineCount; i++) {
			const lineNumber = fromLineNumber + (reversed ? -i : i);

			const startColumn = config.columnFromVisibleColumn(model, lineNumber, fromVisibleColumn);
			const endColumn = config.columnFromVisibleColumn(model, lineNumber, toVisibleColumn);
			const visibleStartColumn = config.visibleColumnFromColumn(model, new Position(lineNumber, startColumn));
			const visibleEndColumn = config.visibleColumnFromColumn(model, new Position(lineNumber, endColumn));

			// console.log(`lineNumber: ${lineNumber}: visibleStartColumn: ${visibleStartColumn}, visibleEndColumn: ${visibleEndColumn}`);

			if (isLTR) {
				if (visibleStartColumn > toVisibleColumn) {
					continue;
				}
				if (visibleEndColumn < fromVisibleColumn) {
					continue;
				}
			}

			if (isRTL) {
				if (visibleEndColumn > fromVisibleColumn) {
					continue;
				}
				if (visibleStartColumn < toVisibleColumn) {
					continue;
				}
			}

			result.push(new SingleCursorState(
				new Range(lineNumber, startColumn, lineNumber, startColumn), SelectionStartKind.Simple, 0,
				new Position(lineNumber, endColumn), 0
			));
		}

		if (result.length === 0) {
			// We are after all the lines, so add cursor at the end of each line
			for (let i = 0; i < lineCount; i++) {
				const lineNumber = fromLineNumber + (reversed ? -i : i);
				const maxColumn = model.getLineMaxColumn(lineNumber);

				result.push(new SingleCursorState(
					new Range(lineNumber, maxColumn, lineNumber, maxColumn), SelectionStartKind.Simple, 0,
					new Position(lineNumber, maxColumn), 0
				));
			}
		}

		consoleObservableLogger.debug(`<<< Exiting columnSelect(config=${config},model=${model},fromLineNumber=${fromLineNumber},fromVisibleColumn=${fromVisibleColumn},toLineNumber=${toLineNumber},toVisibleColumn=${toVisibleColumn})`);
		return {
			viewStates: result,
			reversed: reversed,
			fromLineNumber: fromLineNumber,
			fromVisualColumn: fromVisibleColumn,
			toLineNumber: toLineNumber,
			toVisualColumn: toVisibleColumn
		};
	}

	public static columnSelectLeft(config: CursorConfiguration, model: ICursorSimpleModel, prevColumnSelectData: IColumnSelectData): IColumnSelectResult {
		let toViewVisualColumn = prevColumnSelectData.toViewVisualColumn;
		if (toViewVisualColumn > 0) {
			consoleObservableLogger.debug(`>>> Entering columnSelectLeft(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData})`);
			consoleObservableLogger.debug(`<<< Exiting columnSelectLeft(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData})`);
			toViewVisualColumn--;
		}

		return ColumnSelection.columnSelect(config, model, prevColumnSelectData.fromViewLineNumber, prevColumnSelectData.fromViewVisualColumn, prevColumnSelectData.toViewLineNumber, toViewVisualColumn);
	}

	public static columnSelectRight(config: CursorConfiguration, model: ICursorSimpleModel, prevColumnSelectData: IColumnSelectData): IColumnSelectResult {
		let maxVisualViewColumn = 0;
		consoleObservableLogger.debug(`columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData}): maxVisualViewColumn → ${maxVisualViewColumn}`);
		const minViewLineNumber = Math.min(prevColumnSelectData.fromViewLineNumber, prevColumnSelectData.toViewLineNumber);
		consoleObservableLogger.debug(`columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData}): minViewLineNumber → ${minViewLineNumber}`);
		const maxViewLineNumber = Math.max(prevColumnSelectData.fromViewLineNumber, prevColumnSelectData.toViewLineNumber);
		consoleObservableLogger.debug(`columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData}): maxViewLineNumber → ${maxViewLineNumber}`);
		for (let lineNumber = minViewLineNumber; lineNumber <= maxViewLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData})`);
			const lineMaxViewColumn = model.getLineMaxColumn(lineNumber);
			const lineMaxVisualViewColumn = config.visibleColumnFromColumn(model, new Position(lineNumber, lineMaxViewColumn));
			consoleObservableLogger.debug(`columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData}): lineMaxViewColumn → ${lineMaxViewColumn}`);
			consoleObservableLogger.debug(`columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData}): lineMaxVisualViewColumn → ${lineMaxVisualViewColumn}`);
			consoleObservableLogger.debug(`<<< Exiting columnSelectRight(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData})`);
			maxVisualViewColumn = Math.max(maxVisualViewColumn, lineMaxVisualViewColumn);
		}

		let toViewVisualColumn = prevColumnSelectData.toViewVisualColumn;
		if (toViewVisualColumn < maxVisualViewColumn) {
			toViewVisualColumn++;
		}

		return this.columnSelect(config, model, prevColumnSelectData.fromViewLineNumber, prevColumnSelectData.fromViewVisualColumn, prevColumnSelectData.toViewLineNumber, toViewVisualColumn);
	}

	public static columnSelectUp(config: CursorConfiguration, model: ICursorSimpleModel, prevColumnSelectData: IColumnSelectData, isPaged: boolean): IColumnSelectResult {
		consoleObservableLogger.debug(`>>> Entering columnSelectUp(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData},isPaged=${isPaged})`);
		const linesCount = isPaged ? config.pageSize : 1;
		const toViewLineNumber = Math.max(1, prevColumnSelectData.toViewLineNumber - linesCount);
		consoleObservableLogger.debug(`columnSelectUp(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData},isPaged=${isPaged}): toViewLineNumber → ${toViewLineNumber}`);
		consoleObservableLogger.debug(`<<< Exiting columnSelectUp(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData},isPaged=${isPaged})`);
		return this.columnSelect(config, model, prevColumnSelectData.fromViewLineNumber, prevColumnSelectData.fromViewVisualColumn, toViewLineNumber, prevColumnSelectData.toViewVisualColumn);
	}

	public static columnSelectDown(config: CursorConfiguration, model: ICursorSimpleModel, prevColumnSelectData: IColumnSelectData, isPaged: boolean): IColumnSelectResult {
		consoleObservableLogger.debug(`>>> Entering columnSelectDown(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData},isPaged=${isPaged})`);
		const linesCount = isPaged ? config.pageSize : 1;
		const toViewLineNumber = Math.min(model.getLineCount(), prevColumnSelectData.toViewLineNumber + linesCount);
		consoleObservableLogger.debug(`columnSelectDown(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData},isPaged=${isPaged}): toViewLineNumber → ${toViewLineNumber}`);
		consoleObservableLogger.debug(`<<< Exiting columnSelectDown(config=${config},model=${model},prevColumnSelectData=${prevColumnSelectData},isPaged=${isPaged})`);
		return this.columnSelect(config, model, prevColumnSelectData.fromViewLineNumber, prevColumnSelectData.fromViewVisualColumn, toViewLineNumber, prevColumnSelectData.toViewVisualColumn);
	}
}

export interface IColumnSelectResult {
	viewStates: SingleCursorState[];
	reversed: boolean;
	fromLineNumber: number;
	fromVisualColumn: number;
	toLineNumber: number;
	toVisualColumn: number;
}
