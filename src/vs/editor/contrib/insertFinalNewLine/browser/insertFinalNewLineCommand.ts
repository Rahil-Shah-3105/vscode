consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditOperation, ISingleEditOperation } from '../../../common/core/editOperation.js';
import { Position } from '../../../common/core/position.js';
import { Selection } from '../../../common/core/selection.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../../../common/editorCommon.js';
import { ITextModel } from '../../../common/model.js';

export class InsertFinalNewLineCommand implements ICommand {

	private readonly _selection: Selection;
	private _selectionId: string | null;


	constructor(selection: Selection) {
		consoleObservableLogger.debug(`>>> Entering constructor(selection=${selection})`);
		this._selection = selection;
		this._selectionId = null;
		consoleObservableLogger.debug(`constructor(selection=${selection}): this._selectionId → ${this._selectionId}`);
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		const op = insertFinalNewLine(model);
		if (op) {
			consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
			builder.addEditOperation(op.range, op.text);
		}
		this._selectionId = builder.trackSelection(this._selection);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
		consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
		return helper.getTrackedSelection(this._selectionId!);
	}
}

/**
 * Generate edit operations for inserting a final new line if needed.
 * Returns undefined if no edit is needed.
 */
export function insertFinalNewLine(model: ITextModel): ISingleEditOperation | undefined {
	consoleObservableLogger.debug(`>>> Entering insertFinalNewLine(model=${model})`);
	const lineCount = model.getLineCount();
	consoleObservableLogger.debug(`insertFinalNewLine(model=${model}): lineCount → ${lineCount}`);
	consoleObservableLogger.debug(`<<< Exiting insertFinalNewLine(model=${model})`);
	return EditOperation.insert(
		new Position(lineCount, model.getLineMaxColumn(lineCount)),
		model.getEOL()
	);
}
