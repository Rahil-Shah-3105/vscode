consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { compareBy } from '../../../base/common/arrays.js';
import { findLastMax, findFirstMin } from '../../../base/common/arraysFind.js';
import { CursorState, PartialCursorState } from '../cursorCommon.js';
import { CursorContext } from './cursorContext.js';
import { Cursor } from './oneCursor.js';
import { Position } from '../core/position.js';
import { Range } from '../core/range.js';
import { ISelection, Selection } from '../core/selection.js';

export class CursorCollection {

	private context: CursorContext;

	/**
	 * `cursors[0]` is the primary cursor, thus `cursors.length >= 1` is always true.
	 * `cursors.slice(1)` are secondary cursors.
	*/
	private cursors: Cursor[];

	// An index which identifies the last cursor that was added / moved (think Ctrl+drag)
	// This index refers to `cursors.slice(1)`, i.e. after removing the primary cursor.
	private lastAddedCursorIndex: number;

	constructor(context: CursorContext) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this.context = context;
		this.cursors = [new Cursor(context)];
		consoleObservableLogger.debug(`constructor(context=${context}): this.lastAddedCursorIndex → ${this.lastAddedCursorIndex}`);
		this.lastAddedCursorIndex = 0;
	}

	public dispose(): void {
		for (const cursor of this.cursors) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			cursor.dispose(this.context);
			consoleObservableLogger.debug('<<< Exiting dispose()');
		}
	}

	public startTrackingSelections(): void {
		for (const cursor of this.cursors) {
			consoleObservableLogger.debug('>>> Entering startTrackingSelections()');
			cursor.startTrackingSelection(this.context);
			consoleObservableLogger.debug('<<< Exiting startTrackingSelections()');
		}
	}

	public stopTrackingSelections(): void {
		for (const cursor of this.cursors) {
			consoleObservableLogger.debug('>>> Entering stopTrackingSelections()');
			cursor.stopTrackingSelection(this.context);
			consoleObservableLogger.debug('<<< Exiting stopTrackingSelections()');
		}
	}

	public updateContext(context: CursorContext): void {
		consoleObservableLogger.debug(`>>> Entering updateContext(context=${context})`);
		this.context = context;
	}

	public ensureValidState(): void {
		for (const cursor of this.cursors) {
			consoleObservableLogger.debug('>>> Entering ensureValidState()');
			cursor.ensureValidState(this.context);
			consoleObservableLogger.debug('<<< Exiting ensureValidState()');
		}
	}

	public readSelectionFromMarkers(): Selection[] {
		consoleObservableLogger.debug('>>> Entering readSelectionFromMarkers()');
		consoleObservableLogger.debug('<<< Exiting readSelectionFromMarkers()');
		return this.cursors.map(c => c.readSelectionFromMarkers(this.context));
	}

	public getAll(): CursorState[] {
		consoleObservableLogger.debug('>>> Entering getAll()');
		consoleObservableLogger.debug('<<< Exiting getAll()');
		return this.cursors.map(c => c.asCursorState());
	}

	public getViewPositions(): Position[] {
		consoleObservableLogger.debug('>>> Entering getViewPositions()');
		consoleObservableLogger.debug('<<< Exiting getViewPositions()');
		return this.cursors.map(c => c.viewState.position);
	}

	public getTopMostViewPosition(): Position {
		consoleObservableLogger.debug('>>> Entering getTopMostViewPosition()');
		consoleObservableLogger.debug('<<< Exiting getTopMostViewPosition()');
		return findFirstMin(
			this.cursors,
			compareBy(c => c.viewState.position, Position.compare)
		)!.viewState.position;
	}

	public getBottomMostViewPosition(): Position {
		consoleObservableLogger.debug('>>> Entering getBottomMostViewPosition()');
		consoleObservableLogger.debug('<<< Exiting getBottomMostViewPosition()');
		return findLastMax(
			this.cursors,
			compareBy(c => c.viewState.position, Position.compare)
		)!.viewState.position;
	}

	public getSelections(): Selection[] {
		consoleObservableLogger.debug('>>> Entering getSelections()');
		consoleObservableLogger.debug('<<< Exiting getSelections()');
		return this.cursors.map(c => c.modelState.selection);
	}

	public getViewSelections(): Selection[] {
		consoleObservableLogger.debug('>>> Entering getViewSelections()');
		consoleObservableLogger.debug('<<< Exiting getViewSelections()');
		return this.cursors.map(c => c.viewState.selection);
	}

	public setSelections(selections: ISelection[]): void {
		consoleObservableLogger.debug(`>>> Entering setSelections(selections=${selections})`);
		this.setStates(CursorState.fromModelSelections(selections));
		consoleObservableLogger.debug(`<<< Exiting setSelections(selections=${selections})`);
	}

	public getPrimaryCursor(): CursorState {
		consoleObservableLogger.debug('>>> Entering getPrimaryCursor()');
		consoleObservableLogger.debug('<<< Exiting getPrimaryCursor()');
		return this.cursors[0].asCursorState();
	}

	public setStates(states: PartialCursorState[] | null): void {
		if (states === null) {
			consoleObservableLogger.debug(`>>> Entering setStates(states=${states})`);
			consoleObservableLogger.debug(`<<< Exiting setStates(states=${states})`);
			return;
		}
		this.cursors[0].setState(this.context, states[0].modelState, states[0].viewState);
		this._setSecondaryStates(states.slice(1));
	}

	/**
	 * Creates or disposes secondary cursors as necessary to match the number of `secondarySelections`.
	 */
	private _setSecondaryStates(secondaryStates: PartialCursorState[]): void {
		const secondaryCursorsLength = this.cursors.length - 1;
		const secondaryStatesLength = secondaryStates.length;

		if (secondaryCursorsLength < secondaryStatesLength) {
			consoleObservableLogger.debug(`>>> Entering _setSecondaryStates(secondaryStates=${secondaryStates})`);
			const createCnt = secondaryStatesLength - secondaryCursorsLength;
			for (let i = 0; i < createCnt; i++) {
				this._addSecondaryCursor();
			consoleObservableLogger.debug(`<<< Exiting _setSecondaryStates(secondaryStates=${secondaryStates})`);
			}
		} else if (secondaryCursorsLength > secondaryStatesLength) {
			const removeCnt = secondaryCursorsLength - secondaryStatesLength;
			for (let i = 0; i < removeCnt; i++) {
				this._removeSecondaryCursor(this.cursors.length - 2);
			}
		}

		for (let i = 0; i < secondaryStatesLength; i++) {
			this.cursors[i + 1].setState(this.context, secondaryStates[i].modelState, secondaryStates[i].viewState);
		}
	}

	public killSecondaryCursors(): void {
		consoleObservableLogger.debug('>>> Entering killSecondaryCursors()');
		this._setSecondaryStates([]);
		consoleObservableLogger.debug('<<< Exiting killSecondaryCursors()');
	}

	private _addSecondaryCursor(): void {
		consoleObservableLogger.debug('>>> Entering _addSecondaryCursor()');
		this.cursors.push(new Cursor(this.context));
		this.lastAddedCursorIndex = this.cursors.length - 1;
		consoleObservableLogger.debug(`_addSecondaryCursor(): this.lastAddedCursorIndex → ${this.lastAddedCursorIndex}`);
	}

	public getLastAddedCursorIndex(): number {
		if (this.cursors.length === 1 || this.lastAddedCursorIndex === 0) {
			consoleObservableLogger.debug('>>> Entering getLastAddedCursorIndex()');
		consoleObservableLogger.debug('<<< Exiting getLastAddedCursorIndex()');
			return 0;
		}
		return this.lastAddedCursorIndex;
	}

	private _removeSecondaryCursor(removeIndex: number): void {
		if (this.lastAddedCursorIndex >= removeIndex + 1) {
			consoleObservableLogger.debug(`>>> Entering _removeSecondaryCursor(removeIndex=${removeIndex})`);
			consoleObservableLogger.debug(`<<< Exiting _removeSecondaryCursor(removeIndex=${removeIndex})`);
			this.lastAddedCursorIndex--;
		}
		this.cursors[removeIndex + 1].dispose(this.context);
		this.cursors.splice(removeIndex + 1, 1);
	}

	public normalize(): void {
		if (this.cursors.length === 1) {
			consoleObservableLogger.debug('>>> Entering normalize()');
			consoleObservableLogger.debug('<<< Exiting normalize()');
			return;
		}
		const cursors = this.cursors.slice(0);
		consoleObservableLogger.debug(`normalize(): cursors → ${cursors}`);

		interface SortedCursor {
			index: number;
			selection: Selection;
		}
		const sortedCursors: SortedCursor[] = [];
		for (let i = 0, len = cursors.length; i < len; i++) {
			sortedCursors.push({
				index: i,
				selection: cursors[i].modelState.selection,
			});
		}

		sortedCursors.sort(compareBy(s => s.selection, Range.compareRangesUsingStarts));

		for (let sortedCursorIndex = 0; sortedCursorIndex < sortedCursors.length - 1; sortedCursorIndex++) {
			const current = sortedCursors[sortedCursorIndex];
			const next = sortedCursors[sortedCursorIndex + 1];

			const currentSelection = current.selection;
			const nextSelection = next.selection;

			if (!this.context.cursorConfig.multiCursorMergeOverlapping) {
				continue;
			}

			let shouldMergeCursors: boolean;
			if (nextSelection.isEmpty() || currentSelection.isEmpty()) {
				// Merge touching cursors if one of them is collapsed
				shouldMergeCursors = nextSelection.getStartPosition().isBeforeOrEqual(currentSelection.getEndPosition());
			} else {
				// Merge only overlapping cursors (i.e. allow touching ranges)
				shouldMergeCursors = nextSelection.getStartPosition().isBefore(currentSelection.getEndPosition());
			}

			if (shouldMergeCursors) {
				const winnerSortedCursorIndex = current.index < next.index ? sortedCursorIndex : sortedCursorIndex + 1;
				const looserSortedCursorIndex = current.index < next.index ? sortedCursorIndex + 1 : sortedCursorIndex;

				const looserIndex = sortedCursors[looserSortedCursorIndex].index;
				const winnerIndex = sortedCursors[winnerSortedCursorIndex].index;

				const looserSelection = sortedCursors[looserSortedCursorIndex].selection;
				const winnerSelection = sortedCursors[winnerSortedCursorIndex].selection;

				if (!looserSelection.equalsSelection(winnerSelection)) {
					const resultingRange = looserSelection.plusRange(winnerSelection);
					consoleObservableLogger.debug(`normalize(): resultingRange → ${resultingRange}`);
					const looserSelectionIsLTR = (looserSelection.selectionStartLineNumber === looserSelection.startLineNumber && looserSelection.selectionStartColumn === looserSelection.startColumn);
					consoleObservableLogger.debug(`normalize(): looserSelectionIsLTR → ${looserSelectionIsLTR}`);
					const winnerSelectionIsLTR = (winnerSelection.selectionStartLineNumber === winnerSelection.startLineNumber && winnerSelection.selectionStartColumn === winnerSelection.startColumn);
					consoleObservableLogger.debug(`normalize(): winnerSelectionIsLTR → ${winnerSelectionIsLTR}`);

					// Give more importance to the last added cursor (think Ctrl-dragging + hitting another cursor)
					let resultingSelectionIsLTR: boolean;
					if (looserIndex === this.lastAddedCursorIndex) {
						resultingSelectionIsLTR = looserSelectionIsLTR;
						this.lastAddedCursorIndex = winnerIndex;
					} else {
						// Winner takes it all
						resultingSelectionIsLTR = winnerSelectionIsLTR;
						consoleObservableLogger.debug(`normalize(): this.lastAddedCursorIndex → ${this.lastAddedCursorIndex}`);
					}

					let resultingSelection: Selection;
					if (resultingSelectionIsLTR) {
						resultingSelection = new Selection(resultingRange.startLineNumber, resultingRange.startColumn, resultingRange.endLineNumber, resultingRange.endColumn);
					} else {
						resultingSelection = new Selection(resultingRange.endLineNumber, resultingRange.endColumn, resultingRange.startLineNumber, resultingRange.startColumn);
					}

					sortedCursors[winnerSortedCursorIndex].selection = resultingSelection;
					const resultingState = CursorState.fromModelSelection(resultingSelection);
					consoleObservableLogger.debug(`normalize(): resultingState → ${resultingState}`);
					cursors[winnerIndex].setState(this.context, resultingState.modelState, resultingState.viewState);
				}

				for (const sortedCursor of sortedCursors) {
					if (sortedCursor.index > looserIndex) {
						sortedCursor.index--;
					}
				}

				cursors.splice(looserIndex, 1);
				sortedCursors.splice(looserSortedCursorIndex, 1);
				this._removeSecondaryCursor(looserIndex - 1);

				sortedCursorIndex--;
			}
		}
	}
}
