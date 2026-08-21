consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findFirstIdxMonotonousOrArrLen } from '../../../../base/common/arraysFind.js';

import { Emitter, Event } from '../../../../base/common/event.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { IRange, Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { IModelContentChangedEvent } from '../../../common/textModelEvents.js';
import { countEOL } from '../../../common/core/misc/eolCounter.js';
import { FoldingModel } from './foldingModel.js';

export class HiddenRangeModel implements IDisposable {

	private readonly _foldingModel: FoldingModel;
	private _hiddenRanges: IRange[];
	private _foldingModelListener: IDisposable | null;
	private readonly _updateEventEmitter = new Emitter<IRange[]>();
	private _hasLineChanges: boolean = false;

	public get onDidChange(): Event<IRange[]> { return this._updateEventEmitter.event; }
	public get hiddenRanges() { return this._hiddenRanges; }

	public constructor(model: FoldingModel) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model})`);
		this._foldingModel = model;
		this._foldingModelListener = model.onDidChange(_ => this.updateHiddenRanges());
		this._hiddenRanges = [];
		if (model.regions.length) {
			consoleObservableLogger.debug(`constructor(model=${model}): this._foldingModel → ${this._foldingModel}`);
			consoleObservableLogger.debug(`constructor(model=${model}): this._hiddenRanges → ${this._hiddenRanges}`);
			this.updateHiddenRanges();
			consoleObservableLogger.debug(`<<< Exiting constructor(model=${model})`);
		}
	}

	public notifyChangeModelContent(e: IModelContentChangedEvent) {
		consoleObservableLogger.debug(`>>> Entering notifyChangeModelContent(e=${e})`);
		if (this._hiddenRanges.length && !this._hasLineChanges) {
			this._hasLineChanges = e.changes.some(change => {
			consoleObservableLogger.debug(`<<< Exiting notifyChangeModelContent(e=${e})`);
				return change.range.endLineNumber !== change.range.startLineNumber || countEOL(change.text)[0] !== 0;
			});
		}
	}

	private updateHiddenRanges(): void {
		let updateHiddenAreas = false;
		consoleObservableLogger.debug(`updateHiddenRanges(): updateHiddenAreas → ${updateHiddenAreas}`);
		const newHiddenAreas: IRange[] = [];
		let i = 0; // index into hidden
		let k = 0;

		let lastCollapsedStart = Number.MAX_VALUE;
		consoleObservableLogger.debug(`updateHiddenRanges(): lastCollapsedStart → ${lastCollapsedStart}`);
		let lastCollapsedEnd = -1;
		consoleObservableLogger.debug(`updateHiddenRanges(): lastCollapsedEnd → ${lastCollapsedEnd}`);

		const ranges = this._foldingModel.regions;
		for (; i < ranges.length; i++) {
			consoleObservableLogger.debug('>>> Entering updateHiddenRanges()');
			if (!ranges.isCollapsed(i)) {
				continue;
			}

			const startLineNumber = ranges.getStartLineNumber(i) + 1; // the first line is not hidden
			consoleObservableLogger.debug(`updateHiddenRanges(): startLineNumber → ${startLineNumber}`);
			const endLineNumber = ranges.getEndLineNumber(i);
			consoleObservableLogger.debug(`updateHiddenRanges(): endLineNumber → ${endLineNumber}`);
			if (lastCollapsedStart <= startLineNumber && endLineNumber <= lastCollapsedEnd) {
				// ignore ranges contained in collapsed regions
				continue;
			}

			if (!updateHiddenAreas && k < this._hiddenRanges.length && this._hiddenRanges[k].startLineNumber === startLineNumber && this._hiddenRanges[k].endLineNumber === endLineNumber) {
				// reuse the old ranges
				newHiddenAreas.push(this._hiddenRanges[k]);
				k++;
			} else {
				updateHiddenAreas = true;
				newHiddenAreas.push(new Range(startLineNumber, 1, endLineNumber, 1));
			}
			lastCollapsedStart = startLineNumber;
			consoleObservableLogger.debug('<<< Exiting updateHiddenRanges()');
			lastCollapsedEnd = endLineNumber;
		}
		if (this._hasLineChanges || updateHiddenAreas || k < this._hiddenRanges.length) {
			this.applyHiddenRanges(newHiddenAreas);
		}
	}

	private applyHiddenRanges(newHiddenAreas: IRange[]) {
		consoleObservableLogger.debug(`>>> Entering applyHiddenRanges(newHiddenAreas=${newHiddenAreas})`);
		this._hiddenRanges = newHiddenAreas;
		this._hasLineChanges = false;
		this._updateEventEmitter.fire(newHiddenAreas);
	}

	public hasRanges() {
		consoleObservableLogger.debug('>>> Entering hasRanges()');
		consoleObservableLogger.debug('<<< Exiting hasRanges()');
		return this._hiddenRanges.length > 0;
	}

	public isHidden(line: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isHidden(line=${line})`);
		consoleObservableLogger.debug(`<<< Exiting isHidden(line=${line})`);
		return findRange(this._hiddenRanges, line) !== null;
	}

	public adjustSelections(selections: Selection[]): boolean {
		let hasChanges = false;
		const editorModel = this._foldingModel.textModel;
		let lastRange: IRange | null = null;

		const adjustLine = (line: number) => {
			consoleObservableLogger.debug(`>>> Entering adjustSelections(selections=${selections})`);
			if (!lastRange || !isInside(line, lastRange)) {
				consoleObservableLogger.debug(`>>> Entering adjustLine(line=${line})`);
				lastRange = findRange(this._hiddenRanges, line);
			}
			if (lastRange) {
			consoleObservableLogger.debug(`adjustLine(line=${line}): lastRange → ${lastRange}`);
				return lastRange.startLineNumber - 1;
			}
			return null;
		};
		for (let i = 0, len = selections.length; i < len; i++) {
			let selection = selections[i];
			consoleObservableLogger.debug(`adjustSelections(selections=${selections}): selection → ${selection}`);
			const adjustedStartLine = adjustLine(selection.startLineNumber);
			consoleObservableLogger.debug(`adjustSelections(selections=${selections}): adjustedStartLine → ${adjustedStartLine}`);
			if (adjustedStartLine) {
				selection = selection.setStartPosition(adjustedStartLine, editorModel.getLineMaxColumn(adjustedStartLine));
				hasChanges = true;
			}
			const adjustedEndLine = adjustLine(selection.endLineNumber);
			if (adjustedEndLine) {
				selection = selection.setEndPosition(adjustedEndLine, editorModel.getLineMaxColumn(adjustedEndLine));
				hasChanges = true;
			}
			selections[i] = selection;
			consoleObservableLogger.debug(`adjustSelections(selections=${selections}): adjustedEndLine → ${adjustedEndLine}`);
		}
		return hasChanges;
	}


	public dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		if (this.hiddenRanges.length > 0) {
			this._hiddenRanges = [];
			this._updateEventEmitter.fire(this._hiddenRanges);
			consoleObservableLogger.debug(`dispose(): this._hiddenRanges → ${this._hiddenRanges}`);
		}
		if (this._foldingModelListener) {
			this._foldingModelListener.dispose();
			this._foldingModelListener = null;
		}
		this._updateEventEmitter.dispose();
	}
}

function isInside(line: number, range: IRange) {
	consoleObservableLogger.debug(`>>> Entering isInside(line=${line},range=${range})`);
	consoleObservableLogger.debug(`<<< Exiting isInside(line=${line},range=${range})`);
	return line >= range.startLineNumber && line <= range.endLineNumber;
}
function findRange(ranges: IRange[], line: number): IRange | null {
	const i = findFirstIdxMonotonousOrArrLen(ranges, r => line < r.startLineNumber) - 1;
	if (i >= 0 && ranges[i].endLineNumber >= line) {
		consoleObservableLogger.debug(`>>> Entering findRange(ranges=${ranges},line=${line})`);
	consoleObservableLogger.debug(`<<< Exiting findRange(ranges=${ranges},line=${line})`);
		return ranges[i];
	}
	return null;
}
