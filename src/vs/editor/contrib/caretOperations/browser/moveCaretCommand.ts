consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../../../common/editorCommon.js';
import { ITextModel } from '../../../common/model.js';

export class MoveCaretCommand implements ICommand {

	private readonly _selection: Selection;
	private readonly _isMovingLeft: boolean;

	constructor(selection: Selection, isMovingLeft: boolean) {
		consoleObservableLogger.debug(`>>> Entering constructor(selection=${selection},isMovingLeft=${isMovingLeft})`);
		this._selection = selection;
		this._isMovingLeft = isMovingLeft;
		consoleObservableLogger.debug(`constructor(selection=${selection},isMovingLeft=${isMovingLeft}): this._isMovingLeft → ${this._isMovingLeft}`);
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		if (this._selection.startLineNumber !== this._selection.endLineNumber || this._selection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
			consoleObservableLogger.debug(`<<< Exiting getEditOperations(model=${model},builder=${builder})`);
			return;
		}
		const lineNumber = this._selection.startLineNumber;
		const startColumn = this._selection.startColumn;
		const endColumn = this._selection.endColumn;
		if (this._isMovingLeft && startColumn === 1) {
			return;
		}
		if (!this._isMovingLeft && endColumn === model.getLineMaxColumn(lineNumber)) {
			return;
		}

		if (this._isMovingLeft) {
			const rangeBefore = new Range(lineNumber, startColumn - 1, lineNumber, startColumn);
			consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): rangeBefore → ${rangeBefore}`);
			const charBefore = model.getValueInRange(rangeBefore);
			consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): charBefore → ${charBefore}`);
			builder.addEditOperation(rangeBefore, null);
			builder.addEditOperation(new Range(lineNumber, endColumn, lineNumber, endColumn), charBefore);
		} else {
			const rangeAfter = new Range(lineNumber, endColumn, lineNumber, endColumn + 1);
			consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): rangeAfter → ${rangeAfter}`);
			const charAfter = model.getValueInRange(rangeAfter);
			consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): charAfter → ${charAfter}`);
			builder.addEditOperation(rangeAfter, null);
			builder.addEditOperation(new Range(lineNumber, startColumn, lineNumber, startColumn), charAfter);
		}
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		if (this._isMovingLeft) {
			consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
			consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
			return new Selection(this._selection.startLineNumber, this._selection.startColumn - 1, this._selection.endLineNumber, this._selection.endColumn - 1);
		} else {
			return new Selection(this._selection.startLineNumber, this._selection.startColumn + 1, this._selection.endLineNumber, this._selection.endColumn + 1);
		}
	}
}
