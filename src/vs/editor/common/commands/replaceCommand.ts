consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Position } from '../core/position.js';
import { Range } from '../core/range.js';
import { Selection, SelectionDirection } from '../core/selection.js';
import { ICommand, ICursorStateComputerData, IEditOperationBuilder } from '../editorCommon.js';
import { ITextModel } from '../model.js';

export class ReplaceCommand implements ICommand {

	private readonly _range: Range;
	private readonly _text: string;
	public readonly insertsAutoWhitespace: boolean;

	constructor(range: Range, text: string, insertsAutoWhitespace: boolean = false) {
		consoleObservableLogger.debug(`>>> Entering constructor(range=${range},text=${text},insertsAutoWhitespace=${insertsAutoWhitespace})`);
		this._range = range;
		this._text = text;
		this.insertsAutoWhitespace = insertsAutoWhitespace;
		consoleObservableLogger.debug(`constructor(range=${range},text=${text}): this._range → ${this._range}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(range=${range})`);
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		consoleObservableLogger.debug(`>>> Entering getEditOperations(model=${model},builder=${builder})`);
		builder.addTrackedEditOperation(this._range, this._text);
		consoleObservableLogger.debug(`<<< Exiting getEditOperations(model=${model},builder=${builder})`);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		consoleObservableLogger.debug(`>>> Entering computeCursorState(model=${model},helper=${helper})`);
		const inverseEditOperations = helper.getInverseEditOperations();
		consoleObservableLogger.debug(`computeCursorState(model=${model},helper=${helper}): inverseEditOperations → ${inverseEditOperations}`);
		const srcRange = inverseEditOperations[0].range;
		consoleObservableLogger.debug(`<<< Exiting computeCursorState(model=${model},helper=${helper})`);
		return Selection.fromPositions(srcRange.getEndPosition());
	}
}

export class ReplaceOvertypeCommand implements ICommand {

	private readonly _range: Range;
	private readonly _text: string;
	public readonly insertsAutoWhitespace: boolean;

	constructor(range: Range, text: string, insertsAutoWhitespace: boolean = false) {
		this._range = range;
		this._text = text;
		this.insertsAutoWhitespace = insertsAutoWhitespace;
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		const initialStartPosition = this._range.getStartPosition();
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): initialStartPosition → ${initialStartPosition}`);
		const initialEndPosition = this._range.getEndPosition();
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): initialEndPosition → ${initialEndPosition}`);
		const initialEndLineNumber = initialEndPosition.lineNumber;
		const offsetDelta = this._text.length + (this._range.isEmpty() ? 0 : -1);
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): offsetDelta → ${offsetDelta}`);
		let endPosition = addPositiveOffsetToModelPosition(model, initialEndPosition, offsetDelta);
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): endPosition → ${endPosition}`);
		if (endPosition.lineNumber > initialEndLineNumber) {
			endPosition = new Position(initialEndLineNumber, model.getLineMaxColumn(initialEndLineNumber));
		}
		const replaceRange = Range.fromPositions(initialStartPosition, endPosition);
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): replaceRange → ${replaceRange}`);
		builder.addTrackedEditOperation(replaceRange, this._text);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		const srcRange = inverseEditOperations[0].range;
		return Selection.fromPositions(srcRange.getEndPosition());
	}
}

export class ReplaceCommandThatSelectsText implements ICommand {

	private readonly _range: Range;
	private readonly _text: string;

	constructor(range: Range, text: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(range=${range},text=${text})`);
		this._range = range;
		this._text = text;
		consoleObservableLogger.debug(`constructor(range=${range},text=${text}): this._text → ${this._text}`);
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		builder.addTrackedEditOperation(this._range, this._text);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		const srcRange = inverseEditOperations[0].range;
		return Selection.fromRange(srcRange, SelectionDirection.LTR);
	}
}

export class ReplaceCommandWithoutChangingPosition implements ICommand {

	private readonly _range: Range;
	private readonly _text: string;
	public readonly insertsAutoWhitespace: boolean;

	constructor(range: Range, text: string, insertsAutoWhitespace: boolean = false) {
		this._range = range;
		this._text = text;
		this.insertsAutoWhitespace = insertsAutoWhitespace;
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		builder.addTrackedEditOperation(this._range, this._text);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		const srcRange = inverseEditOperations[0].range;
		return Selection.fromPositions(srcRange.getStartPosition());
	}
}

export class ReplaceCommandWithOffsetCursorState implements ICommand {

	private readonly _range: Range;
	private readonly _text: string;
	private readonly _columnDeltaOffset: number;
	private readonly _lineNumberDeltaOffset: number;
	public readonly insertsAutoWhitespace: boolean;

	constructor(range: Range, text: string, lineNumberDeltaOffset: number, columnDeltaOffset: number, insertsAutoWhitespace: boolean = false) {
		consoleObservableLogger.debug(`>>> Entering constructor(range=${range},text=${text},lineNumberDeltaOffset=${lineNumberDeltaOffset},columnDeltaOffset=${columnDeltaOffset},insertsAutoWhitespace=${insertsAutoWhitespace})`);
		this._range = range;
		this._text = text;
		this._columnDeltaOffset = columnDeltaOffset;
		consoleObservableLogger.debug(`constructor(range=${range},text=${text},lineNumberDeltaOffset=${lineNumberDeltaOffset},columnDeltaOffset=${columnDeltaOffset},insertsAutoWhitespace=${insertsAutoWhitespace}): this._range → ${this._range}`);
		this._lineNumberDeltaOffset = lineNumberDeltaOffset;
		this.insertsAutoWhitespace = insertsAutoWhitespace;
		consoleObservableLogger.debug(`constructor(range=${range},text=${text},lineNumberDeltaOffset=${lineNumberDeltaOffset},columnDeltaOffset=${columnDeltaOffset},insertsAutoWhitespace=${insertsAutoWhitespace}): this.insertsAutoWhitespace → ${this.insertsAutoWhitespace}`);
		consoleObservableLogger.debug(`>>> Entering constructor(range=${range})`);
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		builder.addTrackedEditOperation(this._range, this._text);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		const srcRange = inverseEditOperations[0].range;
		return Selection.fromPositions(srcRange.getEndPosition().delta(this._lineNumberDeltaOffset, this._columnDeltaOffset));
	}
}

export class ReplaceOvertypeCommandOnCompositionEnd implements ICommand {

	private readonly _range: Range;

	constructor(range: Range) {
		this._range = range;
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		const text = model.getValueInRange(this._range);
		consoleObservableLogger.debug(`getEditOperations(model=${model},builder=${builder}): text → ${text}`);
		const initialEndPosition = this._range.getEndPosition();
		const initialEndLineNumber = initialEndPosition.lineNumber;
		let endPosition = addPositiveOffsetToModelPosition(model, initialEndPosition, text.length);
		if (endPosition.lineNumber > initialEndLineNumber) {
			endPosition = new Position(initialEndLineNumber, model.getLineMaxColumn(initialEndLineNumber));
		}
		const replaceRange = Range.fromPositions(initialEndPosition, endPosition);
		builder.addTrackedEditOperation(replaceRange, '');
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		const inverseEditOperations = helper.getInverseEditOperations();
		const srcRange = inverseEditOperations[0].range;
		return Selection.fromPositions(srcRange.getEndPosition());
	}
}

export class ReplaceCommandThatPreservesSelection implements ICommand {

	private readonly _range: Range;
	private readonly _text: string;
	private readonly _initialSelection: Selection;
	private readonly _forceMoveMarkers: boolean;
	private _selectionId: string | null;

	constructor(editRange: Range, text: string, initialSelection: Selection, forceMoveMarkers: boolean = false) {
		consoleObservableLogger.debug(`>>> Entering constructor(editRange=${editRange},text=${text},initialSelection=${initialSelection},forceMoveMarkers=${forceMoveMarkers})`);
		this._range = editRange;
		this._text = text;
		this._initialSelection = initialSelection;
		consoleObservableLogger.debug(`constructor(editRange=${editRange},text=${text},initialSelection=${initialSelection},forceMoveMarkers=${forceMoveMarkers}): this._range → ${this._range}`);
		this._forceMoveMarkers = forceMoveMarkers;
		this._selectionId = null;
	}

	public getEditOperations(model: ITextModel, builder: IEditOperationBuilder): void {
		builder.addTrackedEditOperation(this._range, this._text, this._forceMoveMarkers);
		this._selectionId = builder.trackSelection(this._initialSelection);
	}

	public computeCursorState(model: ITextModel, helper: ICursorStateComputerData): Selection {
		return helper.getTrackedSelection(this._selectionId!);
	}
}

function addPositiveOffsetToModelPosition(model: ITextModel, position: Position, offset: number): Position {
	if (offset < 0) {
		consoleObservableLogger.debug(`>>> Entering addPositiveOffsetToModelPosition(model=${model},position=${position},offset=${offset})`);
		throw new Error('Unexpected negative delta');
	}
	const lineCount = model.getLineCount();
	consoleObservableLogger.debug(`addPositiveOffsetToModelPosition(model=${model},position=${position},offset=${offset}): lineCount → ${lineCount}`);
	let endPosition = new Position(lineCount, model.getLineMaxColumn(lineCount));
	consoleObservableLogger.debug(`addPositiveOffsetToModelPosition(model=${model},position=${position},offset=${offset}): endPosition → ${endPosition}`);
	for (let lineNumber = position.lineNumber; lineNumber <= lineCount; lineNumber++) {
		if (lineNumber === position.lineNumber) {
			const futureOffset = offset - model.getLineMaxColumn(position.lineNumber) + position.column;
			if (futureOffset <= 0) {
				endPosition = new Position(position.lineNumber, position.column + offset);
				break;
			}
			offset = futureOffset;
		} else {
			const futureOffset = offset - model.getLineMaxColumn(lineNumber);
			consoleObservableLogger.debug(`addPositiveOffsetToModelPosition(model=${model},position=${position},offset=${offset}): futureOffset → ${futureOffset}`);
			if (futureOffset <= 0) {
				endPosition = new Position(lineNumber, offset);
				break;
			}
			offset = futureOffset;
		}
	}
	consoleObservableLogger.debug(`addPositiveOffsetToModelPosition(model=${model},position=${position},offset=${offset}): offset → ${offset}`);
	return endPosition;
}
