consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Position } from './core/position.js';
import { Range } from './core/range.js';
import { ITextModel, PositionAffinity } from './model.js';

export interface ICoordinatesConverter {
	// View -> Model conversion and related methods
	convertViewPositionToModelPosition(viewPosition: Position): Position;
	convertViewRangeToModelRange(viewRange: Range): Range;
	validateViewPosition(viewPosition: Position, expectedModelPosition: Position): Position;
	validateViewRange(viewRange: Range, expectedModelRange: Range): Range;

	// Model -> View conversion and related methods
	/**
	 * @param allowZeroLineNumber Should it return 0 when there are hidden lines at the top and the position is in the hidden area?
	 * @param belowHiddenRanges When the model position is in a hidden area, should it return the first view position after or before?
	 */
	convertModelPositionToViewPosition(modelPosition: Position, affinity?: PositionAffinity, allowZeroLineNumber?: boolean, belowHiddenRanges?: boolean): Position;
	/**
	 * @param affinity Only has an effect if the range is empty.
	*/
	convertModelRangeToViewRange(modelRange: Range, affinity?: PositionAffinity): Range;
	modelPositionIsVisible(modelPosition: Position): boolean;
	getModelLineViewLineCount(modelLineNumber: number): number;
	getViewLineNumberOfModelPosition(modelLineNumber: number, modelColumn: number): number;
}

export class IdentityCoordinatesConverter implements ICoordinatesConverter {

	private readonly _model: ITextModel;

	constructor(model: ITextModel) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model})`);
		consoleObservableLogger.debug(`constructor(model=${model}): this._model → ${this._model}`);
		this._model = model;
	}

	private _validPosition(pos: Position): Position {
		consoleObservableLogger.debug(`>>> Entering _validPosition(pos=${pos})`);
		consoleObservableLogger.debug(`<<< Exiting _validPosition(pos=${pos})`);
		return this._model.validatePosition(pos);
	}

	private _validRange(range: Range): Range {
		consoleObservableLogger.debug(`>>> Entering _validRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting _validRange(range=${range})`);
		return this._model.validateRange(range);
	}

	// View -> Model conversion and related methods

	public convertViewPositionToModelPosition(viewPosition: Position): Position {
		consoleObservableLogger.debug(`>>> Entering convertViewPositionToModelPosition(viewPosition=${viewPosition})`);
		consoleObservableLogger.debug(`<<< Exiting convertViewPositionToModelPosition(viewPosition=${viewPosition})`);
		return this._validPosition(viewPosition);
	}

	public convertViewRangeToModelRange(viewRange: Range): Range {
		consoleObservableLogger.debug(`>>> Entering convertViewRangeToModelRange(viewRange=${viewRange})`);
		consoleObservableLogger.debug(`<<< Exiting convertViewRangeToModelRange(viewRange=${viewRange})`);
		return this._validRange(viewRange);
	}

	public validateViewPosition(_viewPosition: Position, expectedModelPosition: Position): Position {
		consoleObservableLogger.debug(`>>> Entering validateViewPosition(_viewPosition=${_viewPosition},expectedModelPosition=${expectedModelPosition})`);
		consoleObservableLogger.debug(`<<< Exiting validateViewPosition(_viewPosition=${_viewPosition},expectedModelPosition=${expectedModelPosition})`);
		return this._validPosition(expectedModelPosition);
	}

	public validateViewRange(_viewRange: Range, expectedModelRange: Range): Range {
		consoleObservableLogger.debug(`>>> Entering validateViewRange(_viewRange=${_viewRange},expectedModelRange=${expectedModelRange})`);
		consoleObservableLogger.debug(`<<< Exiting validateViewRange(_viewRange=${_viewRange},expectedModelRange=${expectedModelRange})`);
		return this._validRange(expectedModelRange);
	}

	// Model -> View conversion and related methods

	public convertModelPositionToViewPosition(modelPosition: Position): Position {
		consoleObservableLogger.debug(`>>> Entering convertModelPositionToViewPosition(modelPosition=${modelPosition})`);
		consoleObservableLogger.debug(`<<< Exiting convertModelPositionToViewPosition(modelPosition=${modelPosition})`);
		return this._validPosition(modelPosition);
	}

	public convertModelRangeToViewRange(modelRange: Range): Range {
		consoleObservableLogger.debug(`>>> Entering convertModelRangeToViewRange(modelRange=${modelRange})`);
		consoleObservableLogger.debug(`<<< Exiting convertModelRangeToViewRange(modelRange=${modelRange})`);
		return this._validRange(modelRange);
	}

	public modelPositionIsVisible(modelPosition: Position): boolean {
		const lineCount = this._model.getLineCount();
		consoleObservableLogger.debug(`modelPositionIsVisible(modelPosition=${modelPosition}): lineCount → ${lineCount}`);
		if (modelPosition.lineNumber < 1 || modelPosition.lineNumber > lineCount) {
			consoleObservableLogger.debug(`>>> Entering modelPositionIsVisible(modelPosition=${modelPosition})`);
			consoleObservableLogger.debug(`<<< Exiting modelPositionIsVisible(modelPosition=${modelPosition})`);
			// invalid arguments
			return false;
		}
		return true;
	}

	public modelRangeIsVisible(modelRange: Range): boolean {
		const lineCount = this._model.getLineCount();
		consoleObservableLogger.debug(`modelRangeIsVisible(modelRange=${modelRange}): lineCount → ${lineCount}`);
		if (modelRange.startLineNumber < 1 || modelRange.startLineNumber > lineCount) {
			consoleObservableLogger.debug(`>>> Entering modelRangeIsVisible(modelRange=${modelRange})`);
			// invalid arguments
			consoleObservableLogger.debug(`<<< Exiting modelRangeIsVisible(modelRange=${modelRange})`);
			return false;
		}
		if (modelRange.endLineNumber < 1 || modelRange.endLineNumber > lineCount) {
			// invalid arguments
			return false;
		}
		return true;
	}

	public getModelLineViewLineCount(modelLineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getModelLineViewLineCount(modelLineNumber=${modelLineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getModelLineViewLineCount(modelLineNumber=${modelLineNumber})`);
		return 1;
	}

	public getViewLineNumberOfModelPosition(modelLineNumber: number, modelColumn: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineNumberOfModelPosition(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineNumberOfModelPosition(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn})`);
		return modelLineNumber;
	}
}
