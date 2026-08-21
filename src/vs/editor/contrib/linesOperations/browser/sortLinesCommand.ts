consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { safeIntl } from '../../../../base/common/date.js';
import { Lazy } from '../../../../base/common/lazy.js';
import { EditOperation, ISingleEditOperation } from '../../../common/core/editOperation.js';
import { Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../../../common/editorCommon.js';
import { ITextModel } from '../../../common/model.js';

export class SortLinesCommand implements ICommand {

	static _COLLATOR: Lazy<Intl.Collator> = safeIntl.Collator();

	private readonly selection: Selection;
	private readonly descending: boolean;
	private selectionId: string | null;

	constructor(selection: Selection, descending: boolean) {
		consoleObservableLogger.debug(`>>> Entering constructor(selection=${selection},descending=${descending})`);
		this.selection = selection;
		this.descending = descending;
		consoleObservableLogger.debug(`constructor(selection=${selection},descending=${descending}): this.selection → ${this.selection}`);
		this.selectionId = null;
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		const op = sortLines(model, this.selection, this.descending);
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): op → ${op}`);
		if (op) {
			consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
			consoleObservableLogger.debug(`<<< Exiting getEditOperations(model=${model},builder=${builder})`);
			builder.addEditOperation(op.range, op.text);
		}

		this.selectionId = builder.trackSelection(this.selection);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
		consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
		return helper.getTrackedSelection(this.selectionId!);
	}

	public static canRun(model: ITextModel | null, selection: Selection, descending: boolean): boolean {
		if (model === null) {
			consoleObservableLogger.debug(`>>> Entering canRun(model=${model},selection=${selection},descending=${descending})`);
			consoleObservableLogger.debug(`<<< Exiting canRun(model=${model},selection=${selection},descending=${descending})`);
			return false;
		}

		const data = getSortData(model, selection, descending);
		consoleObservableLogger.debug(`canRun(model=${model},selection=${selection},descending=${descending}): data → ${data}`);

		if (!data) {
			return false;
		}

		for (let i = 0, len = data.before.length; i < len; i++) {
			if (data.before[i] !== data.after[i]) {
				return true;
			}
		}

		return false;
	}
}

function getSortData(model: ITextModel, selection: Selection, descending: boolean) {
	consoleObservableLogger.debug(`>>> Entering getSortData(model=${model},selection=${selection},descending=${descending})`);
	const startLineNumber = selection.startLineNumber;
	let endLineNumber = selection.endLineNumber;

	if (selection.endColumn === 1) {
		endLineNumber--;
	}

	// Nothing to sort if user didn't select anything.
	if (startLineNumber >= endLineNumber) {
		return null;
	}

	const linesToSort: string[] = [];

	// Get the contents of the selection to be sorted.
	for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
		linesToSort.push(model.getLineContent(lineNumber));
	}

	let sorted = linesToSort.slice(0);
	consoleObservableLogger.debug(`getSortData(model=${model},selection=${selection},descending=${descending}): sorted → ${sorted}`);
	sorted.sort(SortLinesCommand._COLLATOR.value.compare);

	// If descending, reverse the order.
	if (descending === true) {
		sorted = sorted.reverse();
	}

	consoleObservableLogger.debug(`<<< Exiting getSortData(model=${model},selection=${selection},descending=${descending})`);
	return {
		startLineNumber: startLineNumber,
		endLineNumber: endLineNumber,
		before: linesToSort,
		after: sorted
	};
}

/**
 * Generate commands for sorting lines on a model.
 */
function sortLines(model: ITextModel, selection: Selection, descending: boolean): ISingleEditOperation | null {
	const data = getSortData(model, selection, descending);
	consoleObservableLogger.debug(`sortLines(model=${model},selection=${selection},descending=${descending}): data → ${data}`);

	if (!data) {
		consoleObservableLogger.debug(`>>> Entering sortLines(model=${model},selection=${selection},descending=${descending})`);
	consoleObservableLogger.debug(`<<< Exiting sortLines(model=${model},selection=${selection},descending=${descending})`);
		return null;
	}

	return EditOperation.replace(
		new Range(data.startLineNumber, 1, data.endLineNumber, model.getLineMaxColumn(data.endLineNumber)),
		data.after.join('\n')
	);
}
