consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../../../common/editorCommon.js';
import { ITextModel } from '../../../common/model.js';

export class InPlaceReplaceCommand implements ICommand {

	private readonly _editRange: Range;
	private readonly _originalSelection: Selection;
	private readonly _text: string;

	constructor(editRange: Range, originalSelection: Selection, text: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(editRange=${editRange},originalSelection=${originalSelection},text=${text})`);
		this._editRange = editRange;
		this._originalSelection = originalSelection;
		this._text = text;
		consoleObservableLogger.debug(`constructor(editRange=${editRange},originalSelection=${originalSelection},text=${text}): this._text → ${this._text}`);
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
		builder.addTrackedEditOperation(this._editRange, this._text);
		consoleObservableLogger.debug(`<<< Exiting getEditOperations(model=${model},builder=${builder})`);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		consoleObservableLogger.debug(`computeCursorState(model=${model},helper=${helper}): inverseEditOperations → ${inverseEditOperations}`);
		const srcRange = inverseEditOperations[0].range;

		if (!this._originalSelection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
			consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
			// Preserve selection and extends to typed text
			return new Selection(
				srcRange.endLineNumber,
				srcRange.endColumn - this._text.length,
				srcRange.endLineNumber,
				srcRange.endColumn
			);
		}

		return new Selection(
			srcRange.endLineNumber,
			Math.min(this._originalSelection.positionColumn, srcRange.endColumn),
			srcRange.endLineNumber,
			Math.min(this._originalSelection.positionColumn, srcRange.endColumn)
		);
	}
}
