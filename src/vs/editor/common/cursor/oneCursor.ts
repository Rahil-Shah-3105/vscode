consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CursorState, ICursorSimpleModel, SelectionStartKind, SingleCursorState } from '../cursorCommon.js';
import { CursorContext } from './cursorContext.js';
import { Position } from '../core/position.js';
import { Range } from '../core/range.js';
import { Selection } from '../core/selection.js';
import { PositionAffinity, TrackedRangeStickiness } from '../model.js';

/**
 * Represents a single cursor.
*/
export class Cursor {

	public modelState!: SingleCursorState;
	public viewState!: SingleCursorState;

	private _selTrackedRange: string | null;
	private _trackSelection: boolean;

	constructor(context: CursorContext) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._selTrackedRange = null;
		this._trackSelection = true;

		this._setState(
			context,
			new SingleCursorState(new Range(1, 1, 1, 1), SelectionStartKind.Simple, 0, new Position(1, 1), 0),
			new SingleCursorState(new Range(1, 1, 1, 1), SelectionStartKind.Simple, 0, new Position(1, 1), 0)
		);
		consoleObservableLogger.debug(`constructor(context=${context}): this._selTrackedRange → ${this._selTrackedRange}`);
	}

	public dispose(context: CursorContext): void {
		consoleObservableLogger.debug(`>>> Entering dispose(context=${context})`);
		this._removeTrackedRange(context);
		consoleObservableLogger.debug(`<<< Exiting dispose(context=${context})`);
	}

	public startTrackingSelection(context: CursorContext): void {
		consoleObservableLogger.debug(`>>> Entering startTrackingSelection(context=${context})`);
		this._trackSelection = true;
		this._updateTrackedRange(context);
		consoleObservableLogger.debug(`startTrackingSelection(context=${context}): this._trackSelection → ${this._trackSelection}`);
	}

	public stopTrackingSelection(context: CursorContext): void {
		consoleObservableLogger.debug(`>>> Entering stopTrackingSelection(context=${context})`);
		this._trackSelection = false;
		this._removeTrackedRange(context);
		consoleObservableLogger.debug(`stopTrackingSelection(context=${context}): this._trackSelection → ${this._trackSelection}`);
	}

	private _updateTrackedRange(context: CursorContext): void {
		if (!this._trackSelection) {
			consoleObservableLogger.debug(`>>> Entering _updateTrackedRange(context=${context})`);
			// don't track the selection
			consoleObservableLogger.debug(`<<< Exiting _updateTrackedRange(context=${context})`);
			return;
		}
		this._selTrackedRange = context.model._setTrackedRange(this._selTrackedRange, this.modelState.selection, TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges);
	}

	private _removeTrackedRange(context: CursorContext): void {
		consoleObservableLogger.debug(`>>> Entering _removeTrackedRange(context=${context})`);
		this._selTrackedRange = context.model._setTrackedRange(this._selTrackedRange, null, TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges);
		consoleObservableLogger.debug(`<<< Exiting _removeTrackedRange(context=${context})`);
	}

	public asCursorState(): CursorState {
		consoleObservableLogger.debug('>>> Entering asCursorState()');
		consoleObservableLogger.debug('<<< Exiting asCursorState()');
		return new CursorState(this.modelState, this.viewState);
	}

	public readSelectionFromMarkers(context: CursorContext): Selection {
		const range = context.model._getTrackedRange(this._selTrackedRange!)!;
		consoleObservableLogger.debug(`readSelectionFromMarkers(context=${context}): range → ${range}`);

		if (this.modelState.selection.isEmpty() && !range.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering readSelectionFromMarkers(context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting readSelectionFromMarkers(context=${context})`);
			// Avoid selecting text when recovering from markers
			return Selection.fromRange(range.collapseToEnd(), this.modelState.selection.getDirection());
		}

		return Selection.fromRange(range, this.modelState.selection.getDirection());
	}

	public ensureValidState(context: CursorContext): void {
		consoleObservableLogger.debug(`>>> Entering ensureValidState(context=${context})`);
		this._setState(context, this.modelState, this.viewState);
		consoleObservableLogger.debug(`<<< Exiting ensureValidState(context=${context})`);
	}

	public setState(context: CursorContext, modelState: SingleCursorState | null, viewState: SingleCursorState | null): void {
		consoleObservableLogger.debug(`>>> Entering setState(context=${context},modelState=${modelState},viewState=${viewState})`);
		this._setState(context, modelState, viewState);
		consoleObservableLogger.debug(`<<< Exiting setState(context=${context},modelState=${modelState},viewState=${viewState})`);
	}

	private static _validatePositionWithCache(viewModel: ICursorSimpleModel, position: Position, cacheInput: Position, cacheOutput: Position): Position {
		if (position.equals(cacheInput)) {
			consoleObservableLogger.debug(`>>> Entering _validatePositionWithCache(viewModel=${viewModel},position=${position},cacheInput=${cacheInput},cacheOutput=${cacheOutput})`);
		consoleObservableLogger.debug(`<<< Exiting _validatePositionWithCache(viewModel=${viewModel},position=${position},cacheInput=${cacheInput},cacheOutput=${cacheOutput})`);
			return cacheOutput;
		}
		return viewModel.normalizePosition(position, PositionAffinity.None);
	}

	private static _validateViewState(viewModel: ICursorSimpleModel, viewState: SingleCursorState): SingleCursorState {
		const position = viewState.position;
		const sStartPosition = viewState.selectionStart.getStartPosition();
		consoleObservableLogger.debug(`_validateViewState(viewModel=${viewModel},viewState=${viewState}): sStartPosition → ${sStartPosition}`);
		const sEndPosition = viewState.selectionStart.getEndPosition();
		consoleObservableLogger.debug(`_validateViewState(viewModel=${viewModel},viewState=${viewState}): sEndPosition → ${sEndPosition}`);

		const validPosition = viewModel.normalizePosition(position, PositionAffinity.None);
		consoleObservableLogger.debug(`_validateViewState(viewModel=${viewModel},viewState=${viewState}): validPosition → ${validPosition}`);
		const validSStartPosition = this._validatePositionWithCache(viewModel, sStartPosition, position, validPosition);
		consoleObservableLogger.debug(`_validateViewState(viewModel=${viewModel},viewState=${viewState}): validSStartPosition → ${validSStartPosition}`);
		const validSEndPosition = this._validatePositionWithCache(viewModel, sEndPosition, sStartPosition, validSStartPosition);
		consoleObservableLogger.debug(`_validateViewState(viewModel=${viewModel},viewState=${viewState}): validSEndPosition → ${validSEndPosition}`);

		if (position.equals(validPosition) && sStartPosition.equals(validSStartPosition) && sEndPosition.equals(validSEndPosition)) {
			consoleObservableLogger.debug(`>>> Entering _validateViewState(viewModel=${viewModel},viewState=${viewState})`);
			consoleObservableLogger.debug(`<<< Exiting _validateViewState(viewModel=${viewModel},viewState=${viewState})`);
			// fast path: the state is valid
			return viewState;
		}

		return new SingleCursorState(
			Range.fromPositions(validSStartPosition, validSEndPosition),
			viewState.selectionStartKind,
			viewState.selectionStartLeftoverVisibleColumns + sStartPosition.column - validSStartPosition.column,
			validPosition,
			viewState.leftoverVisibleColumns + position.column - validPosition.column,
		);
	}

	private _setState(context: CursorContext, modelState: SingleCursorState | null, viewState: SingleCursorState | null): void {
		if (viewState) {
			consoleObservableLogger.debug(`>>> Entering _setState(context=${context},modelState=${modelState},viewState=${viewState})`);
			consoleObservableLogger.debug(`<<< Exiting _setState(context=${context},modelState=${modelState},viewState=${viewState})`);
			viewState = Cursor._validateViewState(context.viewModel, viewState);
		}

		if (!modelState) {
			if (!viewState) {
				return;
			}
			// We only have the view state => compute the model state
			const selectionStart = context.model.validateRange(
				context.coordinatesConverter.convertViewRangeToModelRange(viewState.selectionStart)
			);

			const position = context.model.validatePosition(
				context.coordinatesConverter.convertViewPositionToModelPosition(viewState.position)
			);

			modelState = new SingleCursorState(selectionStart, viewState.selectionStartKind, viewState.selectionStartLeftoverVisibleColumns, position, viewState.leftoverVisibleColumns);
		} else {
			// Validate new model state
			const selectionStart = context.model.validateRange(modelState.selectionStart);
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): selectionStart → ${selectionStart}`);
			const selectionStartLeftoverVisibleColumns = modelState.selectionStart.equalsRange(selectionStart) ? modelState.selectionStartLeftoverVisibleColumns : 0;

			const position = context.model.validatePosition(
				modelState.position
			);
			const leftoverVisibleColumns = modelState.position.equals(position) ? modelState.leftoverVisibleColumns : 0;
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): selectionStartLeftoverVisibleColumns → ${selectionStartLeftoverVisibleColumns}`);
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): leftoverVisibleColumns → ${leftoverVisibleColumns}`);

			modelState = new SingleCursorState(selectionStart, modelState.selectionStartKind, selectionStartLeftoverVisibleColumns, position, leftoverVisibleColumns);
		}

		if (!viewState) {
			// We only have the model state => compute the view state
			const viewSelectionStart1 = context.coordinatesConverter.convertModelPositionToViewPosition(new Position(modelState.selectionStart.startLineNumber, modelState.selectionStart.startColumn));
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): viewSelectionStart1 → ${viewSelectionStart1}`);
			const viewSelectionStart2 = context.coordinatesConverter.convertModelPositionToViewPosition(new Position(modelState.selectionStart.endLineNumber, modelState.selectionStart.endColumn));
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): viewSelectionStart2 → ${viewSelectionStart2}`);
			const viewSelectionStart = new Range(viewSelectionStart1.lineNumber, viewSelectionStart1.column, viewSelectionStart2.lineNumber, viewSelectionStart2.column);
			const viewPosition = context.coordinatesConverter.convertModelPositionToViewPosition(modelState.position);
			viewState = new SingleCursorState(viewSelectionStart, modelState.selectionStartKind, modelState.selectionStartLeftoverVisibleColumns, viewPosition, modelState.leftoverVisibleColumns);
		} else {
			// Validate new view state
			const viewSelectionStart = context.coordinatesConverter.validateViewRange(viewState.selectionStart, modelState.selectionStart);
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): viewSelectionStart → ${viewSelectionStart}`);
			const viewPosition = context.coordinatesConverter.validateViewPosition(viewState.position, modelState.position);
			consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): viewPosition → ${viewPosition}`);
			viewState = new SingleCursorState(viewSelectionStart, modelState.selectionStartKind, modelState.selectionStartLeftoverVisibleColumns, viewPosition, modelState.leftoverVisibleColumns);
		}

		this.modelState = modelState;
		this.viewState = viewState;
		consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): modelState → ${modelState}`);
		consoleObservableLogger.debug(`_setState(context=${context},modelState=${modelState},viewState=${viewState}): this.modelState → ${this.modelState}`);

		this._updateTrackedRange(context);
	}
}
