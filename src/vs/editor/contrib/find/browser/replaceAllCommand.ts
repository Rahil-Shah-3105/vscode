consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../../../common/editorCommon.js';
import { ITextModel } from '../../../common/model.js';

interface IEditOperation {
	range: Range;
	text: string;
}

export class ReplaceAllCommand implements ICommand {

	private readonly _editorSelection: Selection;
	private _trackedEditorSelectionId: string | null;
	private readonly _ranges: Range[];
	private readonly _replaceStrings: string[];

	constructor(editorSelection: Selection, ranges: Range[], replaceStrings: string[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(editorSelection=${editorSelection},ranges=${ranges},replaceStrings=${replaceStrings})`);
		this._editorSelection = editorSelection;
		this._ranges = ranges;
		this._replaceStrings = replaceStrings;
		consoleObservableLogger.debug(`constructor(editorSelection=${editorSelection},ranges=${ranges},replaceStrings=${replaceStrings}): this._editorSelection → ${this._editorSelection}`);
		consoleObservableLogger.debug(`constructor(editorSelection=${editorSelection},ranges=${ranges},replaceStrings=${replaceStrings}): this._trackedEditorSelectionId → ${this._trackedEditorSelectionId}`);
		this._trackedEditorSelectionId = null;
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		if (this._ranges.length > 0) {
			consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
			// Collect all edit operations
			const ops: IEditOperation[] = [];
			for (let i = 0; i < this._ranges.length; i++) {
				ops.push({
					range: this._ranges[i],
					text: this._replaceStrings[i]
				});
			}

			// Sort them in ascending order by range starts
			ops.sort((o1, o2) => {
				return Range.compareRangesUsingStarts(o1.range, o2.range);
			});

			// Merge operations that touch each other
			const resultOps: IEditOperation[] = [];
			let previousOp = ops[0];
			consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): previousOp → ${previousOp}`);
			for (let i = 1; i < ops.length; i++) {
				if (previousOp.range.endLineNumber === ops[i].range.startLineNumber && previousOp.range.endColumn === ops[i].range.startColumn) {
					// These operations are one after another and can be merged
					previousOp.range = previousOp.range.plusRange(ops[i].range);
					previousOp.text = previousOp.text + ops[i].text;
				} else {
					resultOps.push(previousOp);
					previousOp = ops[i];
				}
			}
			resultOps.push(previousOp);

			for (const op of resultOps) {
				builder.addEditOperation(op.range, op.text);
			consoleObservableLogger.debug(`<<< Exiting getEditOperations(model=${model},builder=${builder})`);
			}
		}

		this._trackedEditorSelectionId = builder.trackSelection(this._editorSelection);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
		consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
		return helper.getTrackedSelection(this._trackedEditorSelectionId!);
	}
}
