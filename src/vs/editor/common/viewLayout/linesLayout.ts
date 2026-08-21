/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IEditorWhitespace, IPartialViewLinesViewportData, ILineHeightChangeAccessor, IViewWhitespaceViewportData, IWhitespaceChangeAccessor } from '../viewModel.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CustomLineHeightData, LineHeightsManager } from './lineHeights.js';

interface IPendingChange { id: string; newAfterLineNumber: number; newHeight: number }
interface IPendingRemove { id: string }

class PendingChanges {
	private _hasPending: boolean;
	private _inserts: EditorWhitespace[];
	private _changes: IPendingChange[];
	private _removes: IPendingRemove[];

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._hasPending = false;
		this._inserts = [];
		this._changes = [];
		consoleObservableLogger.debug(`constructor(): this._hasPending → ${this._hasPending}`);
		consoleObservableLogger.debug(`constructor(): this._inserts → ${this._inserts}`);
		this._removes = [];
	}

	public insert(x: EditorWhitespace): void {
		consoleObservableLogger.debug(`>>> Entering insert(x=${x})`);
		this._hasPending = true;
		this._inserts.push(x);
		consoleObservableLogger.debug(`insert(x=${x}): this._hasPending → ${this._hasPending}`);
	}

	public change(x: IPendingChange): void {
		consoleObservableLogger.debug(`>>> Entering change(x=${x})`);
		this._hasPending = true;
		this._changes.push(x);
		consoleObservableLogger.debug(`change(x=${x}): this._hasPending → ${this._hasPending}`);
	}

	public remove(x: IPendingRemove): void {
		consoleObservableLogger.debug(`>>> Entering remove(x=${x})`);
		this._hasPending = true;
		this._removes.push(x);
		consoleObservableLogger.debug(`remove(x=${x}): this._hasPending → ${this._hasPending}`);
	}

	public commit(linesLayout: LinesLayout): void {
		if (!this._hasPending) {
			consoleObservableLogger.debug(`>>> Entering commit(linesLayout=${linesLayout})`);
			consoleObservableLogger.debug(`<<< Exiting commit(linesLayout=${linesLayout})`);
			return;
		}

		const inserts = this._inserts;
		const changes = this._changes;
		const removes = this._removes;

		this._hasPending = false;
		this._inserts = [];
		consoleObservableLogger.debug(`commit(linesLayout=${linesLayout}): this._hasPending → ${this._hasPending}`);
		this._changes = [];
		this._removes = [];
		consoleObservableLogger.debug(`commit(linesLayout=${linesLayout}): this._inserts → ${this._inserts}`);

		linesLayout._commitPendingChanges(inserts, changes, removes);
	}
}

export class EditorWhitespace implements IEditorWhitespace {
	public id: string;
	public afterLineNumber: number;
	public ordinal: number;
	public height: number;
	public minWidth: number;
	public prefixSum: number;

	constructor(id: string, afterLineNumber: number, ordinal: number, height: number, minWidth: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},afterLineNumber=${afterLineNumber},ordinal=${ordinal},height=${height},minWidth=${minWidth})`);
		this.id = id;
		this.afterLineNumber = afterLineNumber;
		consoleObservableLogger.debug(`constructor(id=${id},afterLineNumber=${afterLineNumber},ordinal=${ordinal},height=${height},minWidth=${minWidth}): id → ${id}`);
		this.ordinal = ordinal;
		this.height = height;
		consoleObservableLogger.debug(`constructor(id=${id},afterLineNumber=${afterLineNumber},ordinal=${ordinal},height=${height},minWidth=${minWidth}): this.id → ${this.id}`);
		this.minWidth = minWidth;
		this.prefixSum = 0;
		consoleObservableLogger.debug(`constructor(id=${id},afterLineNumber=${afterLineNumber},ordinal=${ordinal},height=${height},minWidth=${minWidth}): this.prefixSum → ${this.prefixSum}`);
	}
}

/**
 * Layouting of objects that take vertical space (by having a height) and push down other objects.
 *
 * These objects are basically either text (lines) or spaces between those lines (whitespaces).
 * This provides commodity operations for working with lines that contain whitespace that pushes lines lower (vertically).
 */
export class LinesLayout {

	private static INSTANCE_COUNT = 0;

	private readonly _instanceId: string;
	private readonly _pendingChanges: PendingChanges;
	private _lastWhitespaceId: number;
	private _arr: EditorWhitespace[];
	private _prefixSumValidIndex: number;
	private _minWidth: number;
	private _lineCount: number;
	private _paddingTop: number;
	private _paddingBottom: number;
	private _lineHeightsManager: LineHeightsManager;

	constructor(lineCount: number, defaultLineHeight: number, paddingTop: number, paddingBottom: number, customLineHeightData: CustomLineHeightData[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(lineCount=${lineCount},defaultLineHeight=${defaultLineHeight},paddingTop=${paddingTop},paddingBottom=${paddingBottom},customLineHeightData=${customLineHeightData})`);
		this._instanceId = strings.singleLetterHash(++LinesLayout.INSTANCE_COUNT);
		this._pendingChanges = new PendingChanges();
		this._lastWhitespaceId = 0;
		this._arr = [];
		this._prefixSumValidIndex = -1;
		this._minWidth = -1; /* marker for not being computed */
		this._lineCount = lineCount;
		consoleObservableLogger.debug(`constructor(lineCount=${lineCount},defaultLineHeight=${defaultLineHeight},paddingTop=${paddingTop},paddingBottom=${paddingBottom},customLineHeightData=${customLineHeightData}): this._lastWhitespaceId → ${this._lastWhitespaceId}`);
		this._paddingTop = paddingTop;
		this._paddingBottom = paddingBottom;
		consoleObservableLogger.debug(`constructor(lineCount=${lineCount},defaultLineHeight=${defaultLineHeight},paddingTop=${paddingTop},paddingBottom=${paddingBottom},customLineHeightData=${customLineHeightData}): this._arr → ${this._arr}`);
		this._lineHeightsManager = new LineHeightsManager(defaultLineHeight, customLineHeightData);
	}

	/**
	 * Find the insertion index for a new value inside a sorted array of values.
	 * If the value is already present in the sorted array, the insertion index will be after the already existing value.
	 */
	public static findInsertionIndex(arr: EditorWhitespace[], afterLineNumber: number, ordinal: number): number {
		let low = 0;
		let high = arr.length;
		consoleObservableLogger.debug(`findInsertionIndex(arr=${arr},afterLineNumber=${afterLineNumber},ordinal=${ordinal}): high → ${high}`);

		while (low < high) {
			consoleObservableLogger.debug(`>>> Entering findInsertionIndex(arr=${arr},afterLineNumber=${afterLineNumber},ordinal=${ordinal})`);
			const mid = ((low + high) >>> 1);

			consoleObservableLogger.debug(`findInsertionIndex(arr=${arr},afterLineNumber=${afterLineNumber},ordinal=${ordinal}): mid → ${mid}`);
			if (afterLineNumber === arr[mid].afterLineNumber) {
				if (ordinal < arr[mid].ordinal) {
					high = mid;
				} else {
					low = mid + 1;
				}
			} else if (afterLineNumber < arr[mid].afterLineNumber) {
				high = mid;
			} else {
				low = mid + 1;
			consoleObservableLogger.debug(`<<< Exiting findInsertionIndex(arr=${arr},afterLineNumber=${afterLineNumber},ordinal=${ordinal})`);
			}
		}

		return low;
	}

	/**
	 * Change the height of a line in pixels.
	 */
	public setDefaultLineHeight(lineHeight: number): void {
		consoleObservableLogger.debug(`>>> Entering setDefaultLineHeight(lineHeight=${lineHeight})`);
		this._lineHeightsManager.defaultLineHeight = lineHeight;
		consoleObservableLogger.debug(`<<< Exiting setDefaultLineHeight(lineHeight=${lineHeight})`);
	}

	/**
	 * Changes the padding used to calculate vertical offsets.
	 */
	public setPadding(paddingTop: number, paddingBottom: number): void {
		consoleObservableLogger.debug(`>>> Entering setPadding(paddingTop=${paddingTop},paddingBottom=${paddingBottom})`);
		this._paddingTop = paddingTop;
		this._paddingBottom = paddingBottom;
		consoleObservableLogger.debug(`setPadding(paddingTop=${paddingTop},paddingBottom=${paddingBottom}): this._paddingBottom → ${this._paddingBottom}`);
	}

	/**
	 * Set the number of lines.
	 *
	 * @param lineCount New number of lines.
	 */
	public onFlushed(lineCount: number, customLineHeightData: CustomLineHeightData[]): void {
		consoleObservableLogger.debug(`>>> Entering onFlushed(lineCount=${lineCount},customLineHeightData=${customLineHeightData})`);
		this._lineCount = lineCount;
		this._lineHeightsManager = new LineHeightsManager(this._lineHeightsManager.defaultLineHeight, customLineHeightData);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(lineCount=${lineCount},customLineHeightData=${customLineHeightData})`);
	}

	public changeLineHeights(callback: (accessor: ILineHeightChangeAccessor) => void): boolean {
		let hadAChange = false;
		consoleObservableLogger.debug(`changeLineHeights(callback=${callback}): hadAChange → ${hadAChange}`);
		const accessor: ILineHeightChangeAccessor = {
			insertOrChangeCustomLineHeight: (decorationId: string, startLineNumber: number, endLineNumber: number, lineHeight: number): void => {
				hadAChange = true;
				this._lineHeightsManager.insertOrChangeCustomLineHeight(decorationId, startLineNumber, endLineNumber, lineHeight);
			},
			removeCustomLineHeight: (decorationId: string): void => {
				hadAChange = true;
				this._lineHeightsManager.removeCustomLineHeight(decorationId);
			}
		};
		callback(accessor);
		return hadAChange;
	}

	public changeWhitespace(callback: (accessor: IWhitespaceChangeAccessor) => void): boolean {
		let hadAChange = false;
		consoleObservableLogger.debug(`changeWhitespace(callback=${callback}): hadAChange → ${hadAChange}`);
		try {
			const accessor: IWhitespaceChangeAccessor = {
				insertWhitespace: (afterLineNumber: number, ordinal: number, heightInPx: number, minWidth: number): string => {
					hadAChange = true;
					afterLineNumber = afterLineNumber | 0;
					ordinal = ordinal | 0;
					heightInPx = heightInPx | 0;
					minWidth = minWidth | 0;
					const id = this._instanceId + (++this._lastWhitespaceId);
					this._pendingChanges.insert(new EditorWhitespace(id, afterLineNumber, ordinal, heightInPx, minWidth));
					consoleObservableLogger.debug(`changeWhitespace(callback=${callback}): id → ${id}`);
					return id;
				},
				changeOneWhitespace: (id: string, newAfterLineNumber: number, newHeight: number): void => {
					hadAChange = true;
					newAfterLineNumber = newAfterLineNumber | 0;
					newHeight = newHeight | 0;
					this._pendingChanges.change({ id, newAfterLineNumber, newHeight });
				},
				removeWhitespace: (id: string): void => {
					hadAChange = true;
					this._pendingChanges.remove({ id });
				}
			};
			callback(accessor);
		} finally {
			this._pendingChanges.commit(this);
		}
		return hadAChange;
	}

	public _commitPendingChanges(inserts: EditorWhitespace[], changes: IPendingChange[], removes: IPendingRemove[]): void {
		if (inserts.length > 0 || removes.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _commitPendingChanges(inserts=${inserts},changes=${changes},removes=${removes})`);
			this._minWidth = -1; /* marker for not being computed */
		}

		consoleObservableLogger.debug(`_commitPendingChanges(inserts=${inserts},changes=${changes},removes=${removes}): this._minWidth → ${this._minWidth}`);
		if (inserts.length + changes.length + removes.length <= 1) {
			// when only one thing happened, handle it "delicately"
			for (const insert of inserts) {
				this._insertWhitespace(insert);
			}
			for (const change of changes) {
				this._changeOneWhitespace(change.id, change.newAfterLineNumber, change.newHeight);
			}
			for (const remove of removes) {
				const index = this._findWhitespaceIndex(remove.id);
				if (index === -1) {
					continue;
				}
				this._removeWhitespace(index);
			}
			return;
		}

		// simply rebuild the entire datastructure

		const toRemove = new Set<string>();
		consoleObservableLogger.debug(`_commitPendingChanges(inserts=${inserts},changes=${changes},removes=${removes}): toRemove → ${toRemove}`);
		for (const remove of removes) {
			toRemove.add(remove.id);
		}

		const toChange = new Map<string, IPendingChange>();
		consoleObservableLogger.debug(`_commitPendingChanges(inserts=${inserts},changes=${changes},removes=${removes}): toChange → ${toChange}`);
		for (const change of changes) {
			toChange.set(change.id, change);
		}

		const applyRemoveAndChange = (whitespaces: EditorWhitespace[]): EditorWhitespace[] => {
			consoleObservableLogger.debug(`>>> Entering applyRemoveAndChange(whitespaces=${whitespaces})`);
			const result: EditorWhitespace[] = [];
			for (const whitespace of whitespaces) {
				if (toRemove.has(whitespace.id)) {
					continue;
				}
				if (toChange.has(whitespace.id)) {
					const change = toChange.get(whitespace.id)!;
					whitespace.afterLineNumber = change.newAfterLineNumber;
					whitespace.height = change.newHeight;
				}
				result.push(whitespace);
			}
			consoleObservableLogger.debug(`<<< Exiting applyRemoveAndChange(whitespaces=${whitespaces})`);
			return result;
		};

		const result = applyRemoveAndChange(this._arr).concat(applyRemoveAndChange(inserts));
		consoleObservableLogger.debug(`_commitPendingChanges(inserts=${inserts},changes=${changes},removes=${removes}): result → ${result}`);
		result.sort((a, b) => {
			if (a.afterLineNumber === b.afterLineNumber) {
				return a.ordinal - b.ordinal;
			}
			return a.afterLineNumber - b.afterLineNumber;
		});

		this._arr = result;
		this._prefixSumValidIndex = -1;
		consoleObservableLogger.debug(`_commitPendingChanges(inserts=${inserts},changes=${changes},removes=${removes}): this._arr → ${this._arr}`);
	}

	private _insertWhitespace(whitespace: EditorWhitespace): void {
		consoleObservableLogger.debug(`>>> Entering _insertWhitespace(whitespace=${whitespace})`);
		const insertIndex = LinesLayout.findInsertionIndex(this._arr, whitespace.afterLineNumber, whitespace.ordinal);
		consoleObservableLogger.debug(`_insertWhitespace(whitespace=${whitespace}): insertIndex → ${insertIndex}`);
		this._arr.splice(insertIndex, 0, whitespace);
		this._prefixSumValidIndex = Math.min(this._prefixSumValidIndex, insertIndex - 1);
		consoleObservableLogger.debug(`<<< Exiting _insertWhitespace(whitespace=${whitespace})`);
	}

	private _findWhitespaceIndex(id: string): number {
		const arr = this._arr;
		for (let i = 0, len = arr.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _findWhitespaceIndex(id=${id})`);
			if (arr[i].id === id) {
				return i;
			consoleObservableLogger.debug(`<<< Exiting _findWhitespaceIndex(id=${id})`);
			}
		}
		return -1;
	}

	private _changeOneWhitespace(id: string, newAfterLineNumber: number, newHeight: number): void {
		const index = this._findWhitespaceIndex(id);
		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering _changeOneWhitespace(id=${id},newAfterLineNumber=${newAfterLineNumber},newHeight=${newHeight})`);
			consoleObservableLogger.debug(`<<< Exiting _changeOneWhitespace(id=${id},newAfterLineNumber=${newAfterLineNumber},newHeight=${newHeight})`);
			return;
		}
		if (this._arr[index].height !== newHeight) {
			this._arr[index].height = newHeight;
			this._prefixSumValidIndex = Math.min(this._prefixSumValidIndex, index - 1);
		}
		if (this._arr[index].afterLineNumber !== newAfterLineNumber) {
			// `afterLineNumber` changed for this whitespace

			// Record old whitespace
			const whitespace = this._arr[index];

			// Since changing `afterLineNumber` can trigger a reordering, we're gonna remove this whitespace
			this._removeWhitespace(index);

			whitespace.afterLineNumber = newAfterLineNumber;
			consoleObservableLogger.debug(`_changeOneWhitespace(id=${id},newAfterLineNumber=${newAfterLineNumber},newHeight=${newHeight}): whitespace.afterLineNumber → ${whitespace.afterLineNumber}`);

			// And add it again
			this._insertWhitespace(whitespace);
		}
	}

	private _removeWhitespace(removeIndex: number): void {
		consoleObservableLogger.debug(`>>> Entering _removeWhitespace(removeIndex=${removeIndex})`);
		this._arr.splice(removeIndex, 1);
		this._prefixSumValidIndex = Math.min(this._prefixSumValidIndex, removeIndex - 1);
		consoleObservableLogger.debug(`<<< Exiting _removeWhitespace(removeIndex=${removeIndex})`);
	}

	/**
	 * Notify the layouter that lines have been deleted (a continuous zone of lines).
	 *
	 * @param fromLineNumber The line number at which the deletion started, inclusive
	 * @param toLineNumber The line number at which the deletion ended, inclusive
	 */
	public onLinesDeleted(fromLineNumber: number, toLineNumber: number): void {
		fromLineNumber = fromLineNumber | 0;
		toLineNumber = toLineNumber | 0;

		this._lineCount -= (toLineNumber - fromLineNumber + 1);
		for (let i = 0, len = this._arr.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering onLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			const afterLineNumber = this._arr[i].afterLineNumber;

			if (fromLineNumber <= afterLineNumber && afterLineNumber <= toLineNumber) {
				// The line this whitespace was after has been deleted
				//  => move whitespace to before first deleted line
				this._arr[i].afterLineNumber = fromLineNumber - 1;
			} else if (afterLineNumber > toLineNumber) {
				// The line this whitespace was after has been moved up
				//  => move whitespace up
				this._arr[i].afterLineNumber -= (toLineNumber - fromLineNumber + 1);
			consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			}
		}
		this._lineHeightsManager.onLinesDeleted(fromLineNumber, toLineNumber);
	}

	/**
	 * Notify the layouter that lines have been inserted (a continuous zone of lines).
	 *
	 * @param fromLineNumber The line number at which the insertion started, inclusive
	 * @param toLineNumber The line number at which the insertion ended, inclusive.
	 */
	public onLinesInserted(fromLineNumber: number, toLineNumber: number): void {
		fromLineNumber = fromLineNumber | 0;
		toLineNumber = toLineNumber | 0;

		this._lineCount += (toLineNumber - fromLineNumber + 1);
		for (let i = 0, len = this._arr.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering onLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			const afterLineNumber = this._arr[i].afterLineNumber;

			if (fromLineNumber <= afterLineNumber) {
				this._arr[i].afterLineNumber += (toLineNumber - fromLineNumber + 1);
			consoleObservableLogger.debug(`<<< Exiting onLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			}
		}
		this._lineHeightsManager.onLinesInserted(fromLineNumber, toLineNumber);
	}

	/**
	 * Get the sum of all the whitespaces.
	 */
	public getWhitespacesTotalHeight(): number {
		if (this._arr.length === 0) {
			consoleObservableLogger.debug('>>> Entering getWhitespacesTotalHeight()');
		consoleObservableLogger.debug('<<< Exiting getWhitespacesTotalHeight()');
			return 0;
		}
		return this.getWhitespacesAccumulatedHeight(this._arr.length - 1);
	}

	/**
	 * Return the sum of the heights of the whitespaces at [0..index].
	 * This includes the whitespace at `index`.
	 *
	 * @param index The index of the whitespace.
	 * @return The sum of the heights of all whitespaces before the one at `index`, including the one at `index`.
	 */
	public getWhitespacesAccumulatedHeight(index: number): number {
		index = index | 0;

		let startIndex = Math.max(0, this._prefixSumValidIndex + 1);
		consoleObservableLogger.debug(`getWhitespacesAccumulatedHeight(index=${index}): startIndex → ${startIndex}`);
		if (startIndex === 0) {
			consoleObservableLogger.debug(`>>> Entering getWhitespacesAccumulatedHeight(index=${index})`);
			this._arr[0].prefixSum = this._arr[0].height;
			consoleObservableLogger.debug(`<<< Exiting getWhitespacesAccumulatedHeight(index=${index})`);
			startIndex++;
		}

		for (let i = startIndex; i <= index; i++) {
			this._arr[i].prefixSum = this._arr[i - 1].prefixSum + this._arr[i].height;
		}
		this._prefixSumValidIndex = Math.max(this._prefixSumValidIndex, index);
		return this._arr[index].prefixSum;
	}

	/**
	 * Get the sum of heights for all objects.
	 *
	 * @return The sum of heights for all objects.
	 */
	public getLinesTotalHeight(): number {
		consoleObservableLogger.debug('>>> Entering getLinesTotalHeight()');
		const linesHeight = this._lineHeightsManager.getAccumulatedLineHeightsIncludingLineNumber(this._lineCount);
		consoleObservableLogger.debug(`getLinesTotalHeight(): linesHeight → ${linesHeight}`);
		const whitespacesHeight = this.getWhitespacesTotalHeight();
		consoleObservableLogger.debug(`getLinesTotalHeight(): whitespacesHeight → ${whitespacesHeight}`);

		consoleObservableLogger.debug('<<< Exiting getLinesTotalHeight()');
		return linesHeight + whitespacesHeight + this._paddingTop + this._paddingBottom;
	}

	/**
	 * Returns the accumulated height of whitespaces before the given line number.
	 *
	 * @param lineNumber The line number
	 */
	public getWhitespaceAccumulatedHeightBeforeLineNumber(lineNumber: number): number {
		lineNumber = lineNumber | 0;

		const lastWhitespaceBeforeLineNumber = this._findLastWhitespaceBeforeLineNumber(lineNumber);
		consoleObservableLogger.debug(`getWhitespaceAccumulatedHeightBeforeLineNumber(lineNumber=${lineNumber}): lastWhitespaceBeforeLineNumber → ${lastWhitespaceBeforeLineNumber}`);

		if (lastWhitespaceBeforeLineNumber === -1) {
			consoleObservableLogger.debug(`>>> Entering getWhitespaceAccumulatedHeightBeforeLineNumber(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getWhitespaceAccumulatedHeightBeforeLineNumber(lineNumber=${lineNumber})`);
			return 0;
		}

		return this.getWhitespacesAccumulatedHeight(lastWhitespaceBeforeLineNumber);
	}

	private _findLastWhitespaceBeforeLineNumber(lineNumber: number): number {
		lineNumber = lineNumber | 0;

		// Find the whitespace before line number
		const arr = this._arr;
		let low = 0;
		consoleObservableLogger.debug(`_findLastWhitespaceBeforeLineNumber(lineNumber=${lineNumber}): low → ${low}`);
		let high = arr.length - 1;

		while (low <= high) {
			consoleObservableLogger.debug(`>>> Entering _findLastWhitespaceBeforeLineNumber(lineNumber=${lineNumber})`);
			const delta = (high - low) | 0;
			const halfDelta = (delta / 2) | 0;
			consoleObservableLogger.debug(`_findLastWhitespaceBeforeLineNumber(lineNumber=${lineNumber}): delta → ${delta}`);
			consoleObservableLogger.debug(`_findLastWhitespaceBeforeLineNumber(lineNumber=${lineNumber}): halfDelta → ${halfDelta}`);
			const mid = (low + halfDelta) | 0;

			consoleObservableLogger.debug(`_findLastWhitespaceBeforeLineNumber(lineNumber=${lineNumber}): mid → ${mid}`);
			if (arr[mid].afterLineNumber < lineNumber) {
				if (mid + 1 >= arr.length || arr[mid + 1].afterLineNumber >= lineNumber) {
					return mid;
				} else {
					low = (mid + 1) | 0;
				}
			} else {
				high = (mid - 1) | 0;
			consoleObservableLogger.debug(`<<< Exiting _findLastWhitespaceBeforeLineNumber(lineNumber=${lineNumber})`);
			}
		}

		return -1;
	}

	private _findFirstWhitespaceAfterLineNumber(lineNumber: number): number {
		lineNumber = lineNumber | 0;

		const lastWhitespaceBeforeLineNumber = this._findLastWhitespaceBeforeLineNumber(lineNumber);
		consoleObservableLogger.debug(`_findFirstWhitespaceAfterLineNumber(lineNumber=${lineNumber}): lastWhitespaceBeforeLineNumber → ${lastWhitespaceBeforeLineNumber}`);
		const firstWhitespaceAfterLineNumber = lastWhitespaceBeforeLineNumber + 1;

		if (firstWhitespaceAfterLineNumber < this._arr.length) {
			consoleObservableLogger.debug(`>>> Entering _findFirstWhitespaceAfterLineNumber(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting _findFirstWhitespaceAfterLineNumber(lineNumber=${lineNumber})`);
			return firstWhitespaceAfterLineNumber;
		}

		return -1;
	}

	/**
	 * Find the index of the first whitespace which has `afterLineNumber` >= `lineNumber`.
	 * @return The index of the first whitespace with `afterLineNumber` >= `lineNumber` or -1 if no whitespace is found.
	 */
	public getFirstWhitespaceIndexAfterLineNumber(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getFirstWhitespaceIndexAfterLineNumber(lineNumber=${lineNumber})`);
		lineNumber = lineNumber | 0;

		consoleObservableLogger.debug(`<<< Exiting getFirstWhitespaceIndexAfterLineNumber(lineNumber=${lineNumber})`);
		return this._findFirstWhitespaceAfterLineNumber(lineNumber);
	}

	/**
	 * Get the vertical offset (the sum of heights for all objects above) a certain line number.
	 *
	 * @param lineNumber The line number
	 * @return The sum of heights for all objects above `lineNumber`.
	 */
	public getVerticalOffsetForLineNumber(lineNumber: number, includeViewZones = false): number {
		lineNumber = lineNumber | 0;

		let previousLinesHeight: number;
		if (lineNumber > 1) {
			consoleObservableLogger.debug(`>>> Entering getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
			consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
			previousLinesHeight = this._lineHeightsManager.getAccumulatedLineHeightsIncludingLineNumber(lineNumber - 1);
		} else {
			previousLinesHeight = 0;
		}

		const previousWhitespacesHeight = this.getWhitespaceAccumulatedHeightBeforeLineNumber(lineNumber - (includeViewZones ? 1 : 0));

		consoleObservableLogger.debug(`getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones}): previousWhitespacesHeight → ${previousWhitespacesHeight}`);
		return previousLinesHeight + previousWhitespacesHeight + this._paddingTop;
	}

	public getLineHeightForLineNumber(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineHeightForLineNumber(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineHeightForLineNumber(lineNumber=${lineNumber})`);
		return this._lineHeightsManager.heightForLineNumber(lineNumber);
	}

	/**
	 * Get the vertical offset (the sum of heights for all objects above) a certain line number and also the line height of the line.
	 *
	 * @param lineNumber The line number
	 * @return The sum of heights for all objects above `lineNumber`.
	 */
	public getVerticalOffsetAfterLineNumber(lineNumber: number, includeViewZones = false): number {
		consoleObservableLogger.debug(`>>> Entering getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		lineNumber = lineNumber | 0;
		const previousLinesHeight = this._lineHeightsManager.getAccumulatedLineHeightsIncludingLineNumber(lineNumber);
		consoleObservableLogger.debug(`getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones}): previousLinesHeight → ${previousLinesHeight}`);
		const previousWhitespacesHeight = this.getWhitespaceAccumulatedHeightBeforeLineNumber(lineNumber + (includeViewZones ? 1 : 0));
		consoleObservableLogger.debug(`getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones}): previousWhitespacesHeight → ${previousWhitespacesHeight}`);
		consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		return previousLinesHeight + previousWhitespacesHeight + this._paddingTop;
	}

	/**
	 * Returns if there is any whitespace in the document.
	 */
	public hasWhitespace(): boolean {
		consoleObservableLogger.debug('>>> Entering hasWhitespace()');
		consoleObservableLogger.debug('<<< Exiting hasWhitespace()');
		return this.getWhitespacesCount() > 0;
	}

	/**
	 * The maximum min width for all whitespaces.
	 */
	public getWhitespaceMinWidth(): number {
		if (this._minWidth === -1) {
			consoleObservableLogger.debug('>>> Entering getWhitespaceMinWidth()');
			let minWidth = 0;
			for (let i = 0, len = this._arr.length; i < len; i++) {
				minWidth = Math.max(minWidth, this._arr[i].minWidth);
			}
			this._minWidth = minWidth;
			consoleObservableLogger.debug(`getWhitespaceMinWidth(): minWidth → ${minWidth}`);
		}
		consoleObservableLogger.debug(`getWhitespaceMinWidth(): this._minWidth → ${this._minWidth}`);
		return this._minWidth;
	}

	/**
	 * Check if `verticalOffset` is below all lines.
	 */
	public isAfterLines(verticalOffset: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isAfterLines(verticalOffset=${verticalOffset})`);
		const totalHeight = this.getLinesTotalHeight();
		consoleObservableLogger.debug(`isAfterLines(verticalOffset=${verticalOffset}): totalHeight → ${totalHeight}`);
		consoleObservableLogger.debug(`<<< Exiting isAfterLines(verticalOffset=${verticalOffset})`);
		return verticalOffset > totalHeight;
	}

	public isInTopPadding(verticalOffset: number): boolean {
		if (this._paddingTop === 0) {
			consoleObservableLogger.debug(`>>> Entering isInTopPadding(verticalOffset=${verticalOffset})`);
		consoleObservableLogger.debug(`<<< Exiting isInTopPadding(verticalOffset=${verticalOffset})`);
			return false;
		}
		return (verticalOffset < this._paddingTop);
	}

	public isInBottomPadding(verticalOffset: number): boolean {
		if (this._paddingBottom === 0) {
			consoleObservableLogger.debug(`>>> Entering isInBottomPadding(verticalOffset=${verticalOffset})`);
			consoleObservableLogger.debug(`<<< Exiting isInBottomPadding(verticalOffset=${verticalOffset})`);
			return false;
		}
		const totalHeight = this.getLinesTotalHeight();
		return (verticalOffset >= totalHeight - this._paddingBottom);
	}

	/**
	 * Find the first line number that is at or after vertical offset `verticalOffset`.
	 * i.e. if getVerticalOffsetForLine(line) is x and getVerticalOffsetForLine(line + 1) is y, then
	 * getLineNumberAtOrAfterVerticalOffset(i) = line, x <= i < y.
	 *
	 * @param verticalOffset The vertical offset to search at.
	 * @return The line number at or after vertical offset `verticalOffset`.
	 */
	public getLineNumberAtOrAfterVerticalOffset(verticalOffset: number): number {
		verticalOffset = verticalOffset | 0;

		if (verticalOffset < 0) {
			consoleObservableLogger.debug(`>>> Entering getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset})`);
			consoleObservableLogger.debug(`<<< Exiting getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset})`);
			return 1;
		}

		const linesCount = this._lineCount | 0;
		let minLineNumber = 1;
		consoleObservableLogger.debug(`getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset}): minLineNumber → ${minLineNumber}`);
		let maxLineNumber = linesCount;
		consoleObservableLogger.debug(`getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset}): maxLineNumber → ${maxLineNumber}`);

		while (minLineNumber < maxLineNumber) {
			const midLineNumber = ((minLineNumber + maxLineNumber) / 2) | 0;
			consoleObservableLogger.debug(`getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset}): midLineNumber → ${midLineNumber}`);

			const lineHeight = this.getLineHeightForLineNumber(midLineNumber);
			consoleObservableLogger.debug(`getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset}): lineHeight → ${lineHeight}`);
			const midLineNumberVerticalOffset = this.getVerticalOffsetForLineNumber(midLineNumber) | 0;
			consoleObservableLogger.debug(`getLineNumberAtOrAfterVerticalOffset(verticalOffset=${verticalOffset}): midLineNumberVerticalOffset → ${midLineNumberVerticalOffset}`);

			if (verticalOffset >= midLineNumberVerticalOffset + lineHeight) {
				// vertical offset is after mid line number
				minLineNumber = midLineNumber + 1;
			} else if (verticalOffset >= midLineNumberVerticalOffset) {
				// Hit
				return midLineNumber;
			} else {
				// vertical offset is before mid line number, but mid line number could still be what we're searching for
				maxLineNumber = midLineNumber;
			}
		}

		if (minLineNumber > linesCount) {
			return linesCount;
		}

		return minLineNumber;
	}

	/**
	 * Get all the lines and their relative vertical offsets that are positioned between `verticalOffset1` and `verticalOffset2`.
	 *
	 * @param verticalOffset1 The beginning of the viewport.
	 * @param verticalOffset2 The end of the viewport.
	 * @return A structure describing the lines positioned between `verticalOffset1` and `verticalOffset2`.
	 */
	public getLinesViewportData(verticalOffset1: number, verticalOffset2: number): IPartialViewLinesViewportData {
		verticalOffset1 = verticalOffset1 | 0;
		verticalOffset2 = verticalOffset2 | 0;

		// Find first line number
		// We don't live in a perfect world, so the line number might start before or after verticalOffset1
		const startLineNumber = this.getLineNumberAtOrAfterVerticalOffset(verticalOffset1) | 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): startLineNumber → ${startLineNumber}`);
		const startLineNumberVerticalOffset = this.getVerticalOffsetForLineNumber(startLineNumber) | 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): startLineNumberVerticalOffset → ${startLineNumberVerticalOffset}`);

		let endLineNumber = this._lineCount | 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): endLineNumber → ${endLineNumber}`);

		// Also keep track of what whitespace we've got
		let whitespaceIndex = this.getFirstWhitespaceIndexAfterLineNumber(startLineNumber) | 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): whitespaceIndex → ${whitespaceIndex}`);
		const whitespaceCount = this.getWhitespacesCount() | 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): whitespaceCount → ${whitespaceCount}`);
		let currentWhitespaceHeight: number;
		let currentWhitespaceAfterLineNumber: number;

		if (whitespaceIndex === -1) {
			consoleObservableLogger.debug(`>>> Entering getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2})`);
			whitespaceIndex = whitespaceCount;
			currentWhitespaceAfterLineNumber = endLineNumber + 1;
			consoleObservableLogger.debug(`<<< Exiting getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2})`);
			currentWhitespaceHeight = 0;
		} else {
			currentWhitespaceAfterLineNumber = this.getAfterLineNumberForWhitespaceIndex(whitespaceIndex) | 0;
			currentWhitespaceHeight = this.getHeightForWhitespaceIndex(whitespaceIndex) | 0;
		}

		let currentVerticalOffset = startLineNumberVerticalOffset;
		let currentLineRelativeOffset = currentVerticalOffset;

		// IE (all versions) cannot handle units above about 1,533,908 px, so every 500k pixels bring numbers down
		const STEP_SIZE = 500000;
		let bigNumbersDelta = 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): bigNumbersDelta → ${bigNumbersDelta}`);
		if (startLineNumberVerticalOffset >= STEP_SIZE) {
			// Compute a delta that guarantees that lines are positioned at `lineHeight` increments
			bigNumbersDelta = Math.floor(startLineNumberVerticalOffset / STEP_SIZE) * STEP_SIZE;
			bigNumbersDelta = Math.floor(bigNumbersDelta / this._lineHeightsManager.defaultLineHeight) * this._lineHeightsManager.defaultLineHeight;

			currentLineRelativeOffset -= bigNumbersDelta;
		}

		const linesOffsets: number[] = [];

		const verticalCenter = verticalOffset1 + (verticalOffset2 - verticalOffset1) / 2;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): verticalCenter → ${verticalCenter}`);
		let centeredLineNumber = -1;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): centeredLineNumber → ${centeredLineNumber}`);

		// Figure out how far the lines go
		for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
			const lineHeight = this.getLineHeightForLineNumber(lineNumber);
			consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): lineHeight → ${lineHeight}`);
			if (centeredLineNumber === -1) {
				const currentLineTop = currentVerticalOffset;
				const currentLineBottom = currentVerticalOffset + lineHeight;
				if ((currentLineTop <= verticalCenter && verticalCenter < currentLineBottom) || currentLineTop > verticalCenter) {
					centeredLineNumber = lineNumber;
				}
			}

			// Count current line height in the vertical offsets
			currentVerticalOffset += lineHeight;
			linesOffsets[lineNumber - startLineNumber] = currentLineRelativeOffset;

			// Next line starts immediately after this one
			currentLineRelativeOffset += lineHeight;
			while (currentWhitespaceAfterLineNumber === lineNumber) {
				// Push down next line with the height of the current whitespace
				currentLineRelativeOffset += currentWhitespaceHeight;

				// Count current whitespace in the vertical offsets
				currentVerticalOffset += currentWhitespaceHeight;
				whitespaceIndex++;

				if (whitespaceIndex >= whitespaceCount) {
					currentWhitespaceAfterLineNumber = endLineNumber + 1;
				} else {
					currentWhitespaceAfterLineNumber = this.getAfterLineNumberForWhitespaceIndex(whitespaceIndex) | 0;
					currentWhitespaceHeight = this.getHeightForWhitespaceIndex(whitespaceIndex) | 0;
				}
			}

			if (currentVerticalOffset >= verticalOffset2) {
				// We have covered the entire viewport area, time to stop
				endLineNumber = lineNumber;
				break;
			}
		}

		if (centeredLineNumber === -1) {
			centeredLineNumber = endLineNumber;
		}

		const endLineNumberVerticalOffset = this.getVerticalOffsetForLineNumber(endLineNumber) | 0;
		consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): endLineNumberVerticalOffset → ${endLineNumberVerticalOffset}`);

		let completelyVisibleStartLineNumber = startLineNumber;
		let completelyVisibleEndLineNumber = endLineNumber;

		if (completelyVisibleStartLineNumber < completelyVisibleEndLineNumber) {
			if (startLineNumberVerticalOffset < verticalOffset1) {
				completelyVisibleStartLineNumber++;
			}
		}
		if (completelyVisibleStartLineNumber < completelyVisibleEndLineNumber) {
			const endLineHeight = this.getLineHeightForLineNumber(endLineNumber);
			consoleObservableLogger.debug(`getLinesViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): endLineHeight → ${endLineHeight}`);
			if (endLineNumberVerticalOffset + endLineHeight > verticalOffset2) {
				completelyVisibleEndLineNumber--;
			}
		}

		return {
			bigNumbersDelta: bigNumbersDelta,
			startLineNumber: startLineNumber,
			endLineNumber: endLineNumber,
			relativeVerticalOffset: linesOffsets,
			centeredLineNumber: centeredLineNumber,
			completelyVisibleStartLineNumber: completelyVisibleStartLineNumber,
			completelyVisibleEndLineNumber: completelyVisibleEndLineNumber,
			lineHeight: this._lineHeightsManager.defaultLineHeight,
		};
	}

	public getVerticalOffsetForWhitespaceIndex(whitespaceIndex: number): number {
		whitespaceIndex = whitespaceIndex | 0;

		const afterLineNumber = this.getAfterLineNumberForWhitespaceIndex(whitespaceIndex);
		consoleObservableLogger.debug(`getVerticalOffsetForWhitespaceIndex(whitespaceIndex=${whitespaceIndex}): afterLineNumber → ${afterLineNumber}`);

		let previousLinesHeight: number;
		if (afterLineNumber >= 1) {
			consoleObservableLogger.debug(`>>> Entering getVerticalOffsetForWhitespaceIndex(whitespaceIndex=${whitespaceIndex})`);
			consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetForWhitespaceIndex(whitespaceIndex=${whitespaceIndex})`);
			previousLinesHeight = this._lineHeightsManager.getAccumulatedLineHeightsIncludingLineNumber(afterLineNumber);
		} else {
			previousLinesHeight = 0;
		}

		let previousWhitespacesHeight: number;
		if (whitespaceIndex > 0) {
			previousWhitespacesHeight = this.getWhitespacesAccumulatedHeight(whitespaceIndex - 1);
		} else {
			previousWhitespacesHeight = 0;
		}
		return previousLinesHeight + previousWhitespacesHeight + this._paddingTop;
	}

	public getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset: number): number {
		verticalOffset = verticalOffset | 0;

		let minWhitespaceIndex = 0;
		consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): minWhitespaceIndex → ${minWhitespaceIndex}`);
		let maxWhitespaceIndex = this.getWhitespacesCount() - 1;
		consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): maxWhitespaceIndex → ${maxWhitespaceIndex}`);

		if (maxWhitespaceIndex < 0) {
			consoleObservableLogger.debug(`>>> Entering getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset})`);
			consoleObservableLogger.debug(`<<< Exiting getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset})`);
			return -1;
		}

		// Special case: nothing to be found
		const maxWhitespaceVerticalOffset = this.getVerticalOffsetForWhitespaceIndex(maxWhitespaceIndex);
		consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): maxWhitespaceVerticalOffset → ${maxWhitespaceVerticalOffset}`);
		const maxWhitespaceHeight = this.getHeightForWhitespaceIndex(maxWhitespaceIndex);
		consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): maxWhitespaceHeight → ${maxWhitespaceHeight}`);
		if (verticalOffset >= maxWhitespaceVerticalOffset + maxWhitespaceHeight) {
			return -1;
		}

		while (minWhitespaceIndex < maxWhitespaceIndex) {
			const midWhitespaceIndex = Math.floor((minWhitespaceIndex + maxWhitespaceIndex) / 2);
			consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): midWhitespaceIndex → ${midWhitespaceIndex}`);

			const midWhitespaceVerticalOffset = this.getVerticalOffsetForWhitespaceIndex(midWhitespaceIndex);
			consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): midWhitespaceVerticalOffset → ${midWhitespaceVerticalOffset}`);
			const midWhitespaceHeight = this.getHeightForWhitespaceIndex(midWhitespaceIndex);
			consoleObservableLogger.debug(`getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset=${verticalOffset}): midWhitespaceHeight → ${midWhitespaceHeight}`);

			if (verticalOffset >= midWhitespaceVerticalOffset + midWhitespaceHeight) {
				// vertical offset is after whitespace
				minWhitespaceIndex = midWhitespaceIndex + 1;
			} else if (verticalOffset >= midWhitespaceVerticalOffset) {
				// Hit
				return midWhitespaceIndex;
			} else {
				// vertical offset is before whitespace, but midWhitespaceIndex might still be what we're searching for
				maxWhitespaceIndex = midWhitespaceIndex;
			}
		}
		return minWhitespaceIndex;
	}

	/**
	 * Get exactly the whitespace that is layouted at `verticalOffset`.
	 *
	 * @param verticalOffset The vertical offset.
	 * @return Precisely the whitespace that is layouted at `verticaloffset` or null.
	 */
	public getWhitespaceAtVerticalOffset(verticalOffset: number): IViewWhitespaceViewportData | null {
		verticalOffset = verticalOffset | 0;

		const candidateIndex = this.getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset);
		consoleObservableLogger.debug(`getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset}): candidateIndex → ${candidateIndex}`);

		if (candidateIndex < 0) {
			consoleObservableLogger.debug(`>>> Entering getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset})`);
			consoleObservableLogger.debug(`<<< Exiting getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset})`);
			return null;
		}

		if (candidateIndex >= this.getWhitespacesCount()) {
			return null;
		}

		const candidateTop = this.getVerticalOffsetForWhitespaceIndex(candidateIndex);
		consoleObservableLogger.debug(`getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset}): candidateTop → ${candidateTop}`);

		if (candidateTop > verticalOffset) {
			return null;
		}

		const candidateHeight = this.getHeightForWhitespaceIndex(candidateIndex);
		const candidateId = this.getIdForWhitespaceIndex(candidateIndex);
		consoleObservableLogger.debug(`getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset}): candidateHeight → ${candidateHeight}`);
		const candidateAfterLineNumber = this.getAfterLineNumberForWhitespaceIndex(candidateIndex);

		return {
			id: candidateId,
			afterLineNumber: candidateAfterLineNumber,
			verticalOffset: candidateTop,
			height: candidateHeight
		};
	}

	/**
	 * Get a list of whitespaces that are positioned between `verticalOffset1` and `verticalOffset2`.
	 *
	 * @param verticalOffset1 The beginning of the viewport.
	 * @param verticalOffset2 The end of the viewport.
	 * @return An array with all the whitespaces in the viewport. If no whitespace is in viewport, the array is empty.
	 */
	public getWhitespaceViewportData(verticalOffset1: number, verticalOffset2: number): IViewWhitespaceViewportData[] {
		verticalOffset1 = verticalOffset1 | 0;
		verticalOffset2 = verticalOffset2 | 0;

		const startIndex = this.getWhitespaceIndexAtOrAfterVerticallOffset(verticalOffset1);
		consoleObservableLogger.debug(`getWhitespaceViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): startIndex → ${startIndex}`);
		const endIndex = this.getWhitespacesCount() - 1;
		consoleObservableLogger.debug(`getWhitespaceViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): endIndex → ${endIndex}`);

		if (startIndex < 0) {
			consoleObservableLogger.debug(`>>> Entering getWhitespaceViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2})`);
			consoleObservableLogger.debug(`<<< Exiting getWhitespaceViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2})`);
			return [];
		}

		const result: IViewWhitespaceViewportData[] = [];
		for (let i = startIndex; i <= endIndex; i++) {
			const top = this.getVerticalOffsetForWhitespaceIndex(i);
			consoleObservableLogger.debug(`getWhitespaceViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): top → ${top}`);
			const height = this.getHeightForWhitespaceIndex(i);
			consoleObservableLogger.debug(`getWhitespaceViewportData(verticalOffset1=${verticalOffset1},verticalOffset2=${verticalOffset2}): height → ${height}`);
			if (top >= verticalOffset2) {
				break;
			}

			result.push({
				id: this.getIdForWhitespaceIndex(i),
				afterLineNumber: this.getAfterLineNumberForWhitespaceIndex(i),
				verticalOffset: top,
				height: height
			});
		}

		return result;
	}

	/**
	 * Get all whitespaces.
	 */
	public getWhitespaces(): IEditorWhitespace[] {
		consoleObservableLogger.debug('>>> Entering getWhitespaces()');
		consoleObservableLogger.debug('<<< Exiting getWhitespaces()');
		return this._arr.slice(0);
	}

	/**
	 * The number of whitespaces.
	 */
	public getWhitespacesCount(): number {
		consoleObservableLogger.debug('>>> Entering getWhitespacesCount()');
		consoleObservableLogger.debug('<<< Exiting getWhitespacesCount()');
		return this._arr.length;
	}

	/**
	 * Get the `id` for whitespace at index `index`.
	 *
	 * @param index The index of the whitespace.
	 * @return `id` of whitespace at `index`.
	 */
	public getIdForWhitespaceIndex(index: number): string {
		consoleObservableLogger.debug(`>>> Entering getIdForWhitespaceIndex(index=${index})`);
		index = index | 0;

		consoleObservableLogger.debug(`<<< Exiting getIdForWhitespaceIndex(index=${index})`);
		return this._arr[index].id;
	}

	/**
	 * Get the `afterLineNumber` for whitespace at index `index`.
	 *
	 * @param index The index of the whitespace.
	 * @return `afterLineNumber` of whitespace at `index`.
	 */
	public getAfterLineNumberForWhitespaceIndex(index: number): number {
		consoleObservableLogger.debug(`>>> Entering getAfterLineNumberForWhitespaceIndex(index=${index})`);
		index = index | 0;

		consoleObservableLogger.debug(`<<< Exiting getAfterLineNumberForWhitespaceIndex(index=${index})`);
		return this._arr[index].afterLineNumber;
	}

	/**
	 * Get the `height` for whitespace at index `index`.
	 *
	 * @param index The index of the whitespace.
	 * @return `height` of whitespace at `index`.
	 */
	public getHeightForWhitespaceIndex(index: number): number {
		consoleObservableLogger.debug(`>>> Entering getHeightForWhitespaceIndex(index=${index})`);
		index = index | 0;

		consoleObservableLogger.debug(`<<< Exiting getHeightForWhitespaceIndex(index=${index})`);
		return this._arr[index].height;
	}
}
