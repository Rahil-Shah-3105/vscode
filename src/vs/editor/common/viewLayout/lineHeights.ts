consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { binarySearch2 } from '../../../base/common/arrays.js';
import { intersection } from '../../../base/common/collections.js';
import { IEditorConfiguration } from '../config/editorConfiguration.js';
import { EditorOption } from '../config/editorOptions.js';
import { ICoordinatesConverter } from '../coordinatesConverter.js';
import { IModelDecoration } from '../model.js';

const enum PendingChangeKind {
	InsertOrChange,
	Remove,
	LinesDeleted,
	LinesInserted,
}

type PendingChange =
	| { readonly kind: PendingChangeKind.InsertOrChange; readonly decorationId: string; readonly startLineNumber: number; readonly endLineNumber: number; readonly lineHeight: number }
	| { readonly kind: PendingChangeKind.Remove; readonly decorationId: string }
	| { readonly kind: PendingChangeKind.LinesDeleted; readonly fromLineNumber: number; readonly toLineNumber: number }
	| { readonly kind: PendingChangeKind.LinesInserted; readonly fromLineNumber: number; readonly toLineNumber: number };

export class CustomLine {

	public index: number;
	public lineNumber: number;
	public specialHeight: number;
	public prefixSum: number;
	public maximumSpecialHeight: number;
	public decorationId: string;
	public deleted: boolean;

	constructor(decorationId: string, index: number, lineNumber: number, specialHeight: number, prefixSum: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(decorationId=${decorationId},index=${index},lineNumber=${lineNumber},specialHeight=${specialHeight},prefixSum=${prefixSum})`);
		this.decorationId = decorationId;
		consoleObservableLogger.debug('<<< Exiting constructor()');
		this.index = index;
		this.lineNumber = lineNumber;
		consoleObservableLogger.debug(`constructor(decorationId=${decorationId},index=${index},lineNumber=${lineNumber},specialHeight=${specialHeight},prefixSum=${prefixSum}): this.decorationId → ${this.decorationId}`);
		this.specialHeight = specialHeight;
		this.prefixSum = prefixSum;
		consoleObservableLogger.debug(`constructor(decorationId=${decorationId},index=${index},lineNumber=${lineNumber},specialHeight=${specialHeight},prefixSum=${prefixSum}): this.index → ${this.index}`);
		this.maximumSpecialHeight = specialHeight;
		this.deleted = false;
		consoleObservableLogger.debug(`constructor(decorationId=${decorationId},index=${index},lineNumber=${lineNumber},specialHeight=${specialHeight},prefixSum=${prefixSum}): this.deleted → ${this.deleted}`);
	}
}

/**
 * Manages line heights in the editor with support for custom line heights from decorations.
 *
 * This class maintains an ordered collection of line heights, where each line can have either
 * the default height or a custom height specified by decorations. It supports efficient querying
 * of individual line heights as well as accumulated heights up to a specific line.
 *
 * Line heights are stored in a sorted array for efficient binary search operations. Each line
 * with custom height is represented by a {@link CustomLine} object which tracks its special height,
 * accumulated height prefix sum, and associated decoration ID.
 *
 * The class optimizes performance by:
 * - Using binary search to locate lines in the ordered array
 * - Batching updates through a pending changes mechanism
 * - Computing prefix sums for O(1) accumulated height lookup
 * - Tracking maximum height for lines with multiple decorations
 * - Efficiently handling document changes (line insertions and deletions)
 *
 * When lines are inserted or deleted, the manager updates line numbers and prefix sums
 * for all affected lines. It also handles special cases like decorations that span
 * the insertion/deletion points by re-applying those decorations appropriately.
 *
 * All query operations automatically commit pending changes to ensure consistent results.
 * Clients can modify line heights by adding or removing custom line height decorations,
 * which are tracked by their unique decoration IDs.
 */
export class LineHeightsManager {

	private _decorationIDToCustomLine: ArrayMap<string, CustomLine> = new ArrayMap<string, CustomLine>();
	private _orderedCustomLines: CustomLine[] = [];
	private _pendingChanges: PendingChange[] = [];
	private _invalidIndex: number = Infinity;
	private _defaultLineHeight: number;
	private _hasPending: boolean = false;

	constructor(defaultLineHeight: number, customLineHeightData: CustomLineHeightData[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(defaultLineHeight=${defaultLineHeight},customLineHeightData=${customLineHeightData})`);
		this._defaultLineHeight = defaultLineHeight;
		for (const data of customLineHeightData) {
			this.insertOrChangeCustomLineHeight(data.decorationId, data.startLineNumber, data.endLineNumber, data.lineHeight);
			consoleObservableLogger.debug(`<<< Exiting constructor(defaultLineHeight=${defaultLineHeight},customLineHeightData=${customLineHeightData})`);
		}
	}

	set defaultLineHeight(defaultLineHeight: number) {
		consoleObservableLogger.debug(`>>> Entering defaultLineHeight(defaultLineHeight=${defaultLineHeight})`);
		this._defaultLineHeight = defaultLineHeight;
		consoleObservableLogger.debug(`<<< Exiting defaultLineHeight(defaultLineHeight=${defaultLineHeight})`);
		consoleObservableLogger.debug('>>> Entering defaultLineHeight()');
		consoleObservableLogger.debug('<<< Exiting defaultLineHeight()');
	}

	get defaultLineHeight() {
		return this._defaultLineHeight;
	}

	public removeCustomLineHeight(decorationID: string): void {
		consoleObservableLogger.debug(`>>> Entering removeCustomLineHeight(decorationID=${decorationID})`);
		this._pendingChanges.push({ kind: PendingChangeKind.Remove, decorationId: decorationID });
		this._hasPending = true;
		consoleObservableLogger.debug(`removeCustomLineHeight(decorationID=${decorationID}): this._hasPending → ${this._hasPending}`);
	}

	public insertOrChangeCustomLineHeight(decorationId: string, startLineNumber: number, endLineNumber: number, lineHeight: number): void {
		consoleObservableLogger.debug(`>>> Entering insertOrChangeCustomLineHeight(decorationId=${decorationId},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},lineHeight=${lineHeight})`);
		this._pendingChanges.push({ kind: PendingChangeKind.InsertOrChange, decorationId, startLineNumber, endLineNumber, lineHeight });
		this._hasPending = true;
		consoleObservableLogger.debug(`insertOrChangeCustomLineHeight(decorationId=${decorationId},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},lineHeight=${lineHeight}): this._hasPending → ${this._hasPending}`);
	}

	public heightForLineNumber(lineNumber: number): number {
		this._commit();
		const searchIndex = this._binarySearchOverOrderedCustomLinesArray(lineNumber);
		consoleObservableLogger.debug(`heightForLineNumber(lineNumber=${lineNumber}): searchIndex → ${searchIndex}`);
		if (searchIndex >= 0) {
			consoleObservableLogger.debug(`>>> Entering heightForLineNumber(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting heightForLineNumber(lineNumber=${lineNumber})`);
			return this._orderedCustomLines[searchIndex].maximumSpecialHeight;
		}
		return this._defaultLineHeight;
	}

	public getAccumulatedLineHeightsIncludingLineNumber(lineNumber: number): number {
		this._commit();
		const searchIndex = this._binarySearchOverOrderedCustomLinesArray(lineNumber);
		consoleObservableLogger.debug(`getAccumulatedLineHeightsIncludingLineNumber(lineNumber=${lineNumber}): searchIndex → ${searchIndex}`);
		if (searchIndex >= 0) {
			consoleObservableLogger.debug(`>>> Entering getAccumulatedLineHeightsIncludingLineNumber(lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting getAccumulatedLineHeightsIncludingLineNumber(lineNumber=${lineNumber})`);
			return this._orderedCustomLines[searchIndex].prefixSum + this._orderedCustomLines[searchIndex].maximumSpecialHeight;
		}
		if (searchIndex === -1) {
			return this._defaultLineHeight * lineNumber;
		}
		const modifiedIndex = -(searchIndex + 1);
		const previousSpecialLine = this._orderedCustomLines[modifiedIndex - 1];
		consoleObservableLogger.debug(`getAccumulatedLineHeightsIncludingLineNumber(lineNumber=${lineNumber}): modifiedIndex → ${modifiedIndex}`);
		return previousSpecialLine.prefixSum + previousSpecialLine.maximumSpecialHeight + this._defaultLineHeight * (lineNumber - previousSpecialLine.lineNumber);
	}

	public onLinesDeleted(fromLineNumber: number, toLineNumber: number): void {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
		this._pendingChanges.push({ kind: PendingChangeKind.LinesDeleted, fromLineNumber, toLineNumber });
		this._hasPending = true;
		consoleObservableLogger.debug(`onLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): this._hasPending → ${this._hasPending}`);
	}

	public onLinesInserted(fromLineNumber: number, toLineNumber: number): void {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
		this._pendingChanges.push({ kind: PendingChangeKind.LinesInserted, fromLineNumber, toLineNumber });
		this._hasPending = true;
		consoleObservableLogger.debug(`onLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): this._hasPending → ${this._hasPending}`);
	}

	private _commit(): void {
		if (!this._hasPending) {
			consoleObservableLogger.debug('>>> Entering _commit()');
			return;
		}
		const changes = this._pendingChanges;
		this._pendingChanges = [];
		this._hasPending = false;
		consoleObservableLogger.debug(`_commit(): this._pendingChanges → ${this._pendingChanges}`);

		const stagedInserts: CustomLine[] = [];
		consoleObservableLogger.debug(`_commit(): this._hasPending → ${this._hasPending}`);
		const stagedIdMap = new ArrayMap<string, CustomLine>();
		for (const change of changes) {
			switch (change.kind) {
				case PendingChangeKind.Remove:
					this._doRemoveCustomLineHeight(change.decorationId, stagedIdMap);
					break;
				case PendingChangeKind.InsertOrChange:
					this._doInsertOrChangeCustomLineHeight(change.decorationId, change.startLineNumber, change.endLineNumber, change.lineHeight, stagedInserts, stagedIdMap);
					break;
				case PendingChangeKind.LinesDeleted:
					this._flushStagedDecorationChanges(stagedInserts, stagedIdMap);
					this._doLinesDeleted(change.fromLineNumber, change.toLineNumber);
					break;
				case PendingChangeKind.LinesInserted:
					this._flushStagedDecorationChanges(stagedInserts, stagedIdMap);
					this._doLinesInserted(change.fromLineNumber, change.toLineNumber, stagedInserts, stagedIdMap);
					break;
			}
		}
		this._flushStagedDecorationChanges(stagedInserts, stagedIdMap);
		consoleObservableLogger.debug(`_commit(): stagedIdMap → ${stagedIdMap}`);
	}

	private _doRemoveCustomLineHeight(decorationID: string, stagedIdMap: ArrayMap<string, CustomLine>): void {
		const customLines = this._decorationIDToCustomLine.get(decorationID);
		consoleObservableLogger.debug(`_doRemoveCustomLineHeight(decorationID=${decorationID},stagedIdMap=${stagedIdMap}): customLines → ${customLines}`);
		if (customLines) {
			consoleObservableLogger.debug(`>>> Entering _doRemoveCustomLineHeight(decorationID=${decorationID},stagedIdMap=${stagedIdMap})`);
			this._decorationIDToCustomLine.delete(decorationID);
			for (const customLine of customLines) {
				customLine.deleted = true;
				this._invalidIndex = Math.min(this._invalidIndex, customLine.index);
			}
		}
		const stagedLines = stagedIdMap.get(decorationID);
		if (stagedLines) {
			consoleObservableLogger.debug(`_doRemoveCustomLineHeight(decorationID=${decorationID},stagedIdMap=${stagedIdMap}): stagedLines → ${stagedLines}`);
			stagedIdMap.delete(decorationID);
			for (const line of stagedLines) {
				line.deleted = true;
			}
		}
	}

	private _doInsertOrChangeCustomLineHeight(decorationId: string, startLineNumber: number, endLineNumber: number, lineHeight: number, stagedInserts: CustomLine[], stagedIdMap: ArrayMap<string, CustomLine>): void {
		this._doRemoveCustomLineHeight(decorationId, stagedIdMap);
		for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering _doInsertOrChangeCustomLineHeight(decorationId=${decorationId},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},lineHeight=${lineHeight},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap})`);
			const customLine = new CustomLine(decorationId, -1, lineNumber, lineHeight, 0);
			stagedInserts.push(customLine);
			consoleObservableLogger.debug(`_doInsertOrChangeCustomLineHeight(decorationId=${decorationId},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},lineHeight=${lineHeight},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): customLine → ${customLine}`);
			stagedIdMap.add(decorationId, customLine);
			consoleObservableLogger.debug(`<<< Exiting _doInsertOrChangeCustomLineHeight(decorationId=${decorationId},startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},lineHeight=${lineHeight},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap})`);
		}
	}

	private _flushStagedDecorationChanges(stagedInserts: CustomLine[], stagedIdMap: ArrayMap<string, CustomLine>): void {
		if (stagedInserts.length === 0 && this._invalidIndex === Infinity) {
			consoleObservableLogger.debug(`>>> Entering _flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap})`);
			return;
		}
		for (const pendingChange of stagedInserts) {
			if (pendingChange.deleted) {
				continue;
			}
			const candidateInsertionIndex = this._binarySearchOverOrderedCustomLinesArray(pendingChange.lineNumber);
			consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): candidateInsertionIndex → ${candidateInsertionIndex}`);
			const insertionIndex = candidateInsertionIndex >= 0 ? candidateInsertionIndex : -(candidateInsertionIndex + 1);
			consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): insertionIndex → ${insertionIndex}`);
			this._orderedCustomLines.splice(insertionIndex, 0, pendingChange);
			this._invalidIndex = Math.min(this._invalidIndex, insertionIndex);
		}
		stagedInserts.length = 0;
		consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): stagedInserts.length → ${stagedInserts.length}`);
		stagedIdMap.clear();
		if (this._invalidIndex === Infinity) {
			return;
		}
		const newDecorationIDToSpecialLine = new ArrayMap<string, CustomLine>();
		consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): newDecorationIDToSpecialLine → ${newDecorationIDToSpecialLine}`);
		const newOrderedSpecialLines: CustomLine[] = [];

		for (let i = 0; i < this._invalidIndex; i++) {
			const customLine = this._orderedCustomLines[i];
			newOrderedSpecialLines.push(customLine);
			newDecorationIDToSpecialLine.add(customLine.decorationId, customLine);
		}

		let numberOfDeletions = 0;
		let previousSpecialLine: CustomLine | undefined = (this._invalidIndex > 0) ? newOrderedSpecialLines[this._invalidIndex - 1] : undefined;
		for (let i = this._invalidIndex; i < this._orderedCustomLines.length; i++) {
			const customLine = this._orderedCustomLines[i];
			if (customLine.deleted) {
				numberOfDeletions++;
				continue;
			}
			customLine.index = i - numberOfDeletions;
			consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): customLine.index → ${customLine.index}`);
			if (previousSpecialLine && previousSpecialLine.lineNumber === customLine.lineNumber) {
				customLine.maximumSpecialHeight = previousSpecialLine.maximumSpecialHeight;
				consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): customLine.maximumSpecialHeight → ${customLine.maximumSpecialHeight}`);
				customLine.prefixSum = previousSpecialLine.prefixSum;
			} else {
				let maximumSpecialHeight = customLine.specialHeight;
				consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): maximumSpecialHeight → ${maximumSpecialHeight}`);
				consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): customLine.prefixSum → ${customLine.prefixSum}`);
				for (let j = i; j < this._orderedCustomLines.length; j++) {
					const nextSpecialLine = this._orderedCustomLines[j];
					if (nextSpecialLine.deleted) {
						continue;
					}
					if (nextSpecialLine.lineNumber !== customLine.lineNumber) {
						break;
					}
					maximumSpecialHeight = Math.max(maximumSpecialHeight, nextSpecialLine.specialHeight);
				}
				customLine.maximumSpecialHeight = maximumSpecialHeight;

				let prefixSum: number;
				if (previousSpecialLine) {
					prefixSum = previousSpecialLine.prefixSum + previousSpecialLine.maximumSpecialHeight + this._defaultLineHeight * (customLine.lineNumber - previousSpecialLine.lineNumber - 1);
				} else {
					prefixSum = this._defaultLineHeight * (customLine.lineNumber - 1);
				}
				customLine.prefixSum = prefixSum;
			}
			previousSpecialLine = customLine;
			newOrderedSpecialLines.push(customLine);
			newDecorationIDToSpecialLine.add(customLine.decorationId, customLine);
		}
		this._orderedCustomLines = newOrderedSpecialLines;
		this._decorationIDToCustomLine = newDecorationIDToSpecialLine;
		consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): this._orderedCustomLines → ${this._orderedCustomLines}`);
		consoleObservableLogger.debug(`_flushStagedDecorationChanges(stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): this._invalidIndex → ${this._invalidIndex}`);
		this._invalidIndex = Infinity;
	}

	private _doLinesDeleted(fromLineNumber: number, toLineNumber: number): void {
		const deleteCount = toLineNumber - fromLineNumber + 1;
		const numberOfCustomLines = this._orderedCustomLines.length;
		const candidateStartIndexOfDeletion = this._binarySearchOverOrderedCustomLinesArray(fromLineNumber);
		consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): candidateStartIndexOfDeletion → ${candidateStartIndexOfDeletion}`);
		let startIndexOfDeletion: number;
		if (candidateStartIndexOfDeletion >= 0) {
			consoleObservableLogger.debug(`>>> Entering _doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			startIndexOfDeletion = candidateStartIndexOfDeletion;
			for (let i = candidateStartIndexOfDeletion - 1; i >= 0; i--) {
				if (this._orderedCustomLines[i].lineNumber === fromLineNumber) {
					startIndexOfDeletion--;
				} else {
					break;
				}
			consoleObservableLogger.debug(`<<< Exiting _doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			}
		} else {
			startIndexOfDeletion = candidateStartIndexOfDeletion === -(numberOfCustomLines + 1) && candidateStartIndexOfDeletion !== -1 ? numberOfCustomLines - 1 : - (candidateStartIndexOfDeletion + 1);
		}
		const candidateEndIndexOfDeletion = this._binarySearchOverOrderedCustomLinesArray(toLineNumber);
		let endIndexOfDeletion: number;
		consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): candidateEndIndexOfDeletion → ${candidateEndIndexOfDeletion}`);
		if (candidateEndIndexOfDeletion >= 0) {
			endIndexOfDeletion = candidateEndIndexOfDeletion;
			for (let i = candidateEndIndexOfDeletion + 1; i < numberOfCustomLines; i++) {
				if (this._orderedCustomLines[i].lineNumber === toLineNumber) {
					endIndexOfDeletion++;
				} else {
					break;
				}
			}
		} else {
			endIndexOfDeletion = candidateEndIndexOfDeletion === -(numberOfCustomLines + 1) && candidateEndIndexOfDeletion !== -1 ? numberOfCustomLines - 1 : - (candidateEndIndexOfDeletion + 1);
		}
		const isEndIndexBiggerThanStartIndex = endIndexOfDeletion > startIndexOfDeletion;
		const isEndIndexEqualToStartIndexAndCoversCustomLine = endIndexOfDeletion === startIndexOfDeletion
			&& this._orderedCustomLines[startIndexOfDeletion]
			&& this._orderedCustomLines[startIndexOfDeletion].lineNumber >= fromLineNumber
			&& this._orderedCustomLines[startIndexOfDeletion].lineNumber <= toLineNumber;

		if (isEndIndexBiggerThanStartIndex || isEndIndexEqualToStartIndexAndCoversCustomLine) {
			let maximumSpecialHeightOnDeletedInterval = 0;
			consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): maximumSpecialHeightOnDeletedInterval → ${maximumSpecialHeightOnDeletedInterval}`);
			for (let i = startIndexOfDeletion; i <= endIndexOfDeletion; i++) {
				maximumSpecialHeightOnDeletedInterval = Math.max(maximumSpecialHeightOnDeletedInterval, this._orderedCustomLines[i].maximumSpecialHeight);
			}
			let prefixSumOnDeletedInterval = 0;
			consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): prefixSumOnDeletedInterval → ${prefixSumOnDeletedInterval}`);
			if (startIndexOfDeletion > 0) {
				const previousSpecialLine = this._orderedCustomLines[startIndexOfDeletion - 1];
				prefixSumOnDeletedInterval = previousSpecialLine.prefixSum + previousSpecialLine.maximumSpecialHeight + this._defaultLineHeight * (fromLineNumber - previousSpecialLine.lineNumber - 1);
			} else {
				prefixSumOnDeletedInterval = fromLineNumber > 0 ? (fromLineNumber - 1) * this._defaultLineHeight : 0;
			}
			const firstSpecialLineDeleted = this._orderedCustomLines[startIndexOfDeletion];
			const lastSpecialLineDeleted = this._orderedCustomLines[endIndexOfDeletion];
			const firstSpecialLineAfterDeletion = this._orderedCustomLines[endIndexOfDeletion + 1];
			const heightOfFirstLineAfterDeletion = firstSpecialLineAfterDeletion && firstSpecialLineAfterDeletion.lineNumber === toLineNumber + 1 ? firstSpecialLineAfterDeletion.maximumSpecialHeight : this._defaultLineHeight;
			const totalHeightDeleted = lastSpecialLineDeleted.prefixSum
				+ lastSpecialLineDeleted.maximumSpecialHeight
				- firstSpecialLineDeleted.prefixSum
				+ this._defaultLineHeight * (toLineNumber - lastSpecialLineDeleted.lineNumber)
				+ this._defaultLineHeight * (firstSpecialLineDeleted.lineNumber - fromLineNumber)
				+ heightOfFirstLineAfterDeletion - maximumSpecialHeightOnDeletedInterval;

			const decorationIdsSeen = new Set<string>();
			consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): decorationIdsSeen → ${decorationIdsSeen}`);
			const newOrderedCustomLines: CustomLine[] = [];
			const newDecorationIDToSpecialLine = new ArrayMap<string, CustomLine>();
			consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): newDecorationIDToSpecialLine → ${newDecorationIDToSpecialLine}`);
			let numberOfDeletions = 0;
			for (let i = 0; i < this._orderedCustomLines.length; i++) {
				const customLine = this._orderedCustomLines[i];
				if (i < startIndexOfDeletion) {
					newOrderedCustomLines.push(customLine);
					newDecorationIDToSpecialLine.add(customLine.decorationId, customLine);
				} else if (i >= startIndexOfDeletion && i <= endIndexOfDeletion) {
					const decorationId = customLine.decorationId;
					if (!decorationIdsSeen.has(decorationId)) {
						customLine.index -= numberOfDeletions;
						customLine.lineNumber = fromLineNumber;
						consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): customLine.lineNumber → ${customLine.lineNumber}`);
						consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): customLine.prefixSum → ${customLine.prefixSum}`);
						consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): customLine.maximumSpecialHeight → ${customLine.maximumSpecialHeight}`);
						customLine.prefixSum = prefixSumOnDeletedInterval;
						customLine.maximumSpecialHeight = maximumSpecialHeightOnDeletedInterval;
						newOrderedCustomLines.push(customLine);
						newDecorationIDToSpecialLine.add(customLine.decorationId, customLine);
					} else {
						numberOfDeletions++;
					}
				} else if (i > endIndexOfDeletion) {
					customLine.index -= numberOfDeletions;
					customLine.lineNumber -= deleteCount;
					customLine.prefixSum -= totalHeightDeleted;
					newOrderedCustomLines.push(customLine);
					newDecorationIDToSpecialLine.add(customLine.decorationId, customLine);
				}
				decorationIdsSeen.add(customLine.decorationId);
			}
			this._orderedCustomLines = newOrderedCustomLines;
			this._decorationIDToCustomLine = newDecorationIDToSpecialLine;
		} else {
			const totalHeightDeleted = deleteCount * this._defaultLineHeight;
			consoleObservableLogger.debug(`_doLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): this._decorationIDToCustomLine → ${this._decorationIDToCustomLine}`);
			for (let i = endIndexOfDeletion; i < this._orderedCustomLines.length; i++) {
				const customLine = this._orderedCustomLines[i];
				if (customLine.lineNumber > toLineNumber) {
					customLine.lineNumber -= deleteCount;
					customLine.prefixSum -= totalHeightDeleted;
				}
			}
		}
	}

	private _doLinesInserted(fromLineNumber: number, toLineNumber: number, stagedInserts: CustomLine[], stagedIdMap: ArrayMap<string, CustomLine>): void {
		const insertCount = toLineNumber - fromLineNumber + 1;
		const candidateStartIndexOfInsertion = this._binarySearchOverOrderedCustomLinesArray(fromLineNumber);
		consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): candidateStartIndexOfInsertion → ${candidateStartIndexOfInsertion}`);
		let startIndexOfInsertion: number;
		if (candidateStartIndexOfInsertion >= 0) {
			consoleObservableLogger.debug(`>>> Entering _doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap})`);
			startIndexOfInsertion = candidateStartIndexOfInsertion;
			for (let i = candidateStartIndexOfInsertion - 1; i >= 0; i--) {
				if (this._orderedCustomLines[i].lineNumber === fromLineNumber) {
					startIndexOfInsertion--;
				} else {
					break;
				}
			consoleObservableLogger.debug(`<<< Exiting _doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap})`);
			}
		} else {
			startIndexOfInsertion = -(candidateStartIndexOfInsertion + 1);
		}
		const toReAdd: CustomLineHeightData[] = [];
		const decorationsImmediatelyAfter = new Set<string>();
		consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): decorationsImmediatelyAfter → ${decorationsImmediatelyAfter}`);
		for (let i = startIndexOfInsertion; i < this._orderedCustomLines.length; i++) {
			if (this._orderedCustomLines[i].lineNumber === fromLineNumber) {
				decorationsImmediatelyAfter.add(this._orderedCustomLines[i].decorationId);
			}
		}
		const decorationsImmediatelyBefore = new Set<string>();
		consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): decorationsImmediatelyBefore → ${decorationsImmediatelyBefore}`);
		for (let i = startIndexOfInsertion - 1; i >= 0; i--) {
			if (this._orderedCustomLines[i].lineNumber === fromLineNumber - 1) {
				decorationsImmediatelyBefore.add(this._orderedCustomLines[i].decorationId);
			}
		}
		const decorationsWithGaps = intersection(decorationsImmediatelyBefore, decorationsImmediatelyAfter);
		consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): decorationsWithGaps → ${decorationsWithGaps}`);
		const prefixSumToAdd = insertCount * this._defaultLineHeight;
		for (let i = startIndexOfInsertion; i < this._orderedCustomLines.length; i++) {
			this._orderedCustomLines[i].lineNumber += insertCount;
			this._orderedCustomLines[i].prefixSum += prefixSumToAdd;
		}

		if (decorationsWithGaps.size > 0) {
			for (const decorationId of decorationsWithGaps) {
				const decoration = this._decorationIDToCustomLine.get(decorationId);
				consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): decoration → ${decoration}`);
				if (decoration) {
					const startLineNumber = decoration.reduce((min, l) => Math.min(min, l.lineNumber), fromLineNumber); // min
					consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): startLineNumber → ${startLineNumber}`);
					const endLineNumber = decoration.reduce((max, l) => Math.max(max, l.lineNumber), fromLineNumber); // max
					consoleObservableLogger.debug(`_doLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},stagedInserts=${stagedInserts},stagedIdMap=${stagedIdMap}): endLineNumber → ${endLineNumber}`);
					const lineHeight = decoration.reduce((max, l) => Math.max(max, l.specialHeight), 0);
					toReAdd.push({
						decorationId,
						startLineNumber,
						endLineNumber,
						lineHeight
					});
				}
			}

			for (const dec of toReAdd) {
				this._doInsertOrChangeCustomLineHeight(dec.decorationId, dec.startLineNumber, dec.endLineNumber, dec.lineHeight, stagedInserts, stagedIdMap);
			}
		}
	}

	private _binarySearchOverOrderedCustomLinesArray(lineNumber: number): number {
		return binarySearch2(this._orderedCustomLines.length, (index) => {
		consoleObservableLogger.debug(`>>> Entering _binarySearchOverOrderedCustomLinesArray(lineNumber=${lineNumber})`);
			const line = this._orderedCustomLines[index];
			if (line.lineNumber === lineNumber) {
				return 0;
			} else if (line.lineNumber < lineNumber) {
				return -1;
			} else {
				consoleObservableLogger.debug(`<<< Exiting _binarySearchOverOrderedCustomLinesArray(lineNumber=${lineNumber})`);
				return 1;
			}
		});
	}
}

export class CustomLineHeightData {

	constructor(
		readonly decorationId: string,
		readonly startLineNumber: number,
		readonly endLineNumber: number,
		readonly lineHeight: number
	) { }

	public static fromDecorations(decorations: IModelDecoration[], coordinatesConverter: ICoordinatesConverter, configuration: IEditorConfiguration): CustomLineHeightData[] {
		const defaultLineHeight = configuration.options.get(EditorOption.lineHeight);
		return decorations.map((d) => {
		consoleObservableLogger.debug(`>>> Entering fromDecorations(decorations=${decorations},coordinatesConverter=${coordinatesConverter},configuration=${configuration})`);
			const viewRange = coordinatesConverter.convertModelRangeToViewRange(d.range);
			consoleObservableLogger.debug(`<<< Exiting fromDecorations(decorations=${decorations},coordinatesConverter=${coordinatesConverter},configuration=${configuration})`);
			return new CustomLineHeightData(
				d.id,
				viewRange.startLineNumber,
				viewRange.endLineNumber,
				d.options.lineHeight ? d.options.lineHeight * defaultLineHeight : 0
			);
		});
	}
}

class ArrayMap<K, T> {

	private _map: Map<K, T[]> = new Map<K, T[]>();

	constructor() { }

	add(key: K, value: T) {
		consoleObservableLogger.debug(`>>> Entering add(key=${key},value=${value})`);
		const array = this._map.get(key);
		if (!array) {
			consoleObservableLogger.debug(`add(key=${key},value=${value}): array → ${array}`);
			this._map.set(key, [value]);
		} else {
			array.push(value);
			consoleObservableLogger.debug(`<<< Exiting add(key=${key},value=${value})`);
		}
	}

	get(key: K): T[] | undefined {
		consoleObservableLogger.debug(`>>> Entering get(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting get(key=${key})`);
		return this._map.get(key);
	}

	delete(key: K): void {
		consoleObservableLogger.debug(`>>> Entering delete(key=${key})`);
		this._map.delete(key);
		consoleObservableLogger.debug(`<<< Exiting delete(key=${key})`);
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._map.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}
}
