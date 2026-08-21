/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../nls.js';
import { onUnexpectedError } from '../../../base/common/errors.js';
import { Selection } from '../core/selection.js';
import { EndOfLineSequence, ICursorStateComputer, IValidEditOperation, ITextModel } from '../model.js';
import { TextModel } from './textModel.js';
import { IUndoRedoService, IResourceUndoRedoElement, UndoRedoElementType, IWorkspaceUndoRedoElement, UndoRedoGroup } from '../../../platform/undoRedo/common/undoRedo.js';
import { URI } from '../../../base/common/uri.js';
import { TextChange, compressConsecutiveTextChanges } from '../core/textChange.js';
import * as buffer from '../../../base/common/buffer.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IDisposable } from '../../../base/common/lifecycle.js';
import { basename } from '../../../base/common/resources.js';
import { ISingleEditOperation } from '../core/editOperation.js';
import { EditSources, TextModelEditSource } from '../textModelEditSource.js';

function uriGetComparisonKey(resource: URI): string {
	consoleObservableLogger.debug(`>>> Entering uriGetComparisonKey(resource=${resource})`);
	consoleObservableLogger.debug(`<<< Exiting uriGetComparisonKey(resource=${resource})`);
	return resource.toString();
}

export class SingleModelEditStackData {

	public static create(model: ITextModel, beforeCursorState: Selection[] | null): SingleModelEditStackData {
		consoleObservableLogger.debug(`>>> Entering create(model=${model},beforeCursorState=${beforeCursorState})`);
		const alternativeVersionId = model.getAlternativeVersionId();
		consoleObservableLogger.debug(`create(model=${model},beforeCursorState=${beforeCursorState}): alternativeVersionId → ${alternativeVersionId}`);
		const eol = getModelEOL(model);
		consoleObservableLogger.debug(`create(model=${model},beforeCursorState=${beforeCursorState}): eol → ${eol}`);
		consoleObservableLogger.debug(`<<< Exiting create(model=${model},beforeCursorState=${beforeCursorState})`);
		return new SingleModelEditStackData(
			alternativeVersionId,
			alternativeVersionId,
			eol,
			eol,
			beforeCursorState,
			beforeCursorState,
			[]
		);
	}

	constructor(
		public readonly beforeVersionId: number,
		public afterVersionId: number,
		public readonly beforeEOL: EndOfLineSequence,
		public afterEOL: EndOfLineSequence,
		public readonly beforeCursorState: Selection[] | null,
		public afterCursorState: Selection[] | null,
		public changes: TextChange[]
	) { }

	public append(model: ITextModel, textChanges: TextChange[], afterEOL: EndOfLineSequence, afterVersionId: number, afterCursorState: Selection[] | null): void {
		if (textChanges.length > 0) {
			consoleObservableLogger.debug(`>>> Entering append(model=${model},textChanges=${textChanges},afterEOL=${afterEOL},afterVersionId=${afterVersionId},afterCursorState=${afterCursorState})`);
			this.changes = compressConsecutiveTextChanges(this.changes, textChanges);
		}
		this.afterEOL = afterEOL;
		this.afterVersionId = afterVersionId;
		consoleObservableLogger.debug(`append(model=${model},textChanges=${textChanges},afterEOL=${afterEOL},afterVersionId=${afterVersionId},afterCursorState=${afterCursorState}): this.afterEOL → ${this.afterEOL}`);
		consoleObservableLogger.debug(`append(model=${model},textChanges=${textChanges},afterEOL=${afterEOL},afterVersionId=${afterVersionId},afterCursorState=${afterCursorState}): this.afterVersionId → ${this.afterVersionId}`);
		this.afterCursorState = afterCursorState;
	}

	private static _writeSelectionsSize(selections: Selection[] | null): number {
		consoleObservableLogger.debug(`>>> Entering _writeSelectionsSize(selections=${selections})`);
		consoleObservableLogger.debug(`<<< Exiting _writeSelectionsSize(selections=${selections})`);
		return 4 + 4 * 4 * (selections ? selections.length : 0);
	}

	private static _writeSelections(b: Uint8Array, selections: Selection[] | null, offset: number): number {
		buffer.writeUInt32BE(b, (selections ? selections.length : 0), offset); offset += 4;
		if (selections) {
			consoleObservableLogger.debug(`>>> Entering _writeSelections(b=${b},selections=${selections},offset=${offset})`);
			for (const selection of selections) {
				buffer.writeUInt32BE(b, selection.selectionStartLineNumber, offset); offset += 4;
				buffer.writeUInt32BE(b, selection.selectionStartColumn, offset); offset += 4;
				buffer.writeUInt32BE(b, selection.positionLineNumber, offset); offset += 4;
				buffer.writeUInt32BE(b, selection.positionColumn, offset); offset += 4;
			consoleObservableLogger.debug(`<<< Exiting _writeSelections(b=${b},selections=${selections},offset=${offset})`);
			}
		}
		return offset;
	}

	private static _readSelections(b: Uint8Array, offset: number, dest: Selection[]): number {
		const count = buffer.readUInt32BE(b, offset); offset += 4;
		consoleObservableLogger.debug(`_readSelections(b=${b},offset=${offset},dest=${dest}): count → ${count}`);
		for (let i = 0; i < count; i++) {
			consoleObservableLogger.debug(`>>> Entering _readSelections(b=${b},offset=${offset},dest=${dest})`);
			const selectionStartLineNumber = buffer.readUInt32BE(b, offset); offset += 4;
			const selectionStartColumn = buffer.readUInt32BE(b, offset); offset += 4;
			consoleObservableLogger.debug(`_readSelections(b=${b},offset=${offset},dest=${dest}): selectionStartLineNumber → ${selectionStartLineNumber}`);
			consoleObservableLogger.debug(`_readSelections(b=${b},offset=${offset},dest=${dest}): selectionStartColumn → ${selectionStartColumn}`);
			const positionLineNumber = buffer.readUInt32BE(b, offset); offset += 4;
			const positionColumn = buffer.readUInt32BE(b, offset); offset += 4;
			consoleObservableLogger.debug(`_readSelections(b=${b},offset=${offset},dest=${dest}): positionLineNumber → ${positionLineNumber}`);
			consoleObservableLogger.debug(`_readSelections(b=${b},offset=${offset},dest=${dest}): positionColumn → ${positionColumn}`);
			dest.push(new Selection(selectionStartLineNumber, selectionStartColumn, positionLineNumber, positionColumn));
		}
		return offset;
	}

	public serialize(): ArrayBuffer {
		let necessarySize = (
			+ 4 // beforeVersionId
			+ 4 // afterVersionId
			+ 1 // beforeEOL
			+ 1 // afterEOL
			+ SingleModelEditStackData._writeSelectionsSize(this.beforeCursorState)
			+ SingleModelEditStackData._writeSelectionsSize(this.afterCursorState)
			+ 4 // change count
		);
		for (const change of this.changes) {
			consoleObservableLogger.debug('>>> Entering serialize()');
			necessarySize += change.writeSize();
		}

		const b = new Uint8Array(necessarySize);
		consoleObservableLogger.debug(`serialize(): b → ${b}`);
		let offset = 0;
		buffer.writeUInt32BE(b, this.beforeVersionId, offset); offset += 4;
		buffer.writeUInt32BE(b, this.afterVersionId, offset); offset += 4;
		buffer.writeUInt8(b, this.beforeEOL, offset); offset += 1;
		buffer.writeUInt8(b, this.afterEOL, offset); offset += 1;
		offset = SingleModelEditStackData._writeSelections(b, this.beforeCursorState, offset);
		offset = SingleModelEditStackData._writeSelections(b, this.afterCursorState, offset);
		buffer.writeUInt32BE(b, this.changes.length, offset); offset += 4;
		for (const change of this.changes) {
			offset = change.write(b, offset);
		}
		consoleObservableLogger.debug(`serialize(): offset → ${offset}`);
		return b.buffer;
	}

	public static deserialize(source: ArrayBuffer): SingleModelEditStackData {
		const b = new Uint8Array(source);
		consoleObservableLogger.debug(`deserialize(source=${source}): b → ${b}`);
		let offset = 0;
		consoleObservableLogger.debug(`deserialize(source=${source}): offset → ${offset}`);
		const beforeVersionId = buffer.readUInt32BE(b, offset); offset += 4;
		consoleObservableLogger.debug(`deserialize(source=${source}): beforeVersionId → ${beforeVersionId}`);
		const afterVersionId = buffer.readUInt32BE(b, offset); offset += 4;
		consoleObservableLogger.debug(`deserialize(source=${source}): afterVersionId → ${afterVersionId}`);
		const beforeEOL = buffer.readUInt8(b, offset); offset += 1;
		consoleObservableLogger.debug(`deserialize(source=${source}): beforeEOL → ${beforeEOL}`);
		const afterEOL = buffer.readUInt8(b, offset); offset += 1;
		consoleObservableLogger.debug(`deserialize(source=${source}): afterEOL → ${afterEOL}`);
		const beforeCursorState: Selection[] = [];
		offset = SingleModelEditStackData._readSelections(b, offset, beforeCursorState);
		const afterCursorState: Selection[] = [];
		offset = SingleModelEditStackData._readSelections(b, offset, afterCursorState);
		const changeCount = buffer.readUInt32BE(b, offset); offset += 4;
		consoleObservableLogger.debug(`deserialize(source=${source}): changeCount → ${changeCount}`);
		const changes: TextChange[] = [];
		for (let i = 0; i < changeCount; i++) {
			consoleObservableLogger.debug(`>>> Entering deserialize(source=${source})`);
			consoleObservableLogger.debug(`<<< Exiting deserialize(source=${source})`);
			offset = TextChange.read(b, offset, changes);
		}
		return new SingleModelEditStackData(
			beforeVersionId,
			afterVersionId,
			beforeEOL,
			afterEOL,
			beforeCursorState,
			afterCursorState,
			changes
		);
	}
}

export interface IUndoRedoDelegate {
	prepareUndoRedo(element: MultiModelEditStackElement): Promise<IDisposable> | IDisposable | void;
}

export class SingleModelEditStackElement implements IResourceUndoRedoElement {

	public model: ITextModel | URI;
	private _data: SingleModelEditStackData | ArrayBuffer;

	public get type(): UndoRedoElementType.Resource {
		return UndoRedoElementType.Resource;
	}

	public get resource(): URI {
		if (URI.isUri(this.model)) {
			return this.model;
		}
		return this.model.uri;
	}

	constructor(
		public readonly label: string,
		public readonly code: string,
		model: ITextModel,
		beforeCursorState: Selection[] | null
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(label=${label},code=${code},model=${model},beforeCursorState=${beforeCursorState})`);
		this.model = model;
		this._data = SingleModelEditStackData.create(model, beforeCursorState);
	}

	public toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		const data = (this._data instanceof SingleModelEditStackData ? this._data : SingleModelEditStackData.deserialize(this._data));
		consoleObservableLogger.debug(`toString(): data → ${data}`);
		consoleObservableLogger.debug('<<< Exiting toString()');
		return data.changes.map(change => change.toString()).join(', ');
	}

	public matchesResource(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering matchesResource(resource=${resource})`);
		const uri = (URI.isUri(this.model) ? this.model : this.model.uri);
		consoleObservableLogger.debug(`matchesResource(resource=${resource}): uri → ${uri}`);
		consoleObservableLogger.debug(`<<< Exiting matchesResource(resource=${resource})`);
		return (uri.toString() === resource.toString());
	}

	public setModel(model: ITextModel | URI): void {
		consoleObservableLogger.debug(`>>> Entering setModel(model=${model})`);
		consoleObservableLogger.debug(`setModel(model=${model}): this.model → ${this.model}`);
		this.model = model;
	}

	public canAppend(model: ITextModel): boolean {
		consoleObservableLogger.debug(`>>> Entering canAppend(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting canAppend(model=${model})`);
		return (this.model === model && this._data instanceof SingleModelEditStackData);
	}

	public append(model: ITextModel, textChanges: TextChange[], afterEOL: EndOfLineSequence, afterVersionId: number, afterCursorState: Selection[] | null): void {
		if (this._data instanceof SingleModelEditStackData) {
			this._data.append(model, textChanges, afterEOL, afterVersionId, afterCursorState);
		}
	}

	public close(): void {
		if (this._data instanceof SingleModelEditStackData) {
			consoleObservableLogger.debug('>>> Entering close()');
			consoleObservableLogger.debug(`close(): this._isOpen → ${this._isOpen}`);
			this._data = this._data.serialize();
			consoleObservableLogger.debug('<<< Exiting close()');
		}
	}

	public open(): void {
		if (!(this._data instanceof SingleModelEditStackData)) {
			consoleObservableLogger.debug('>>> Entering open()');
			this._data = SingleModelEditStackData.deserialize(this._data);
			consoleObservableLogger.debug('<<< Exiting open()');
		}
	}

	public undo(): void {
		if (URI.isUri(this.model)) {
			consoleObservableLogger.debug('>>> Entering undo()');
			// don't have a model
			consoleObservableLogger.debug('<<< Exiting undo()');
			throw new Error(`Invalid SingleModelEditStackElement`);
		}
		if (this._data instanceof SingleModelEditStackData) {
			this._data = this._data.serialize();
		}
		const data = SingleModelEditStackData.deserialize(this._data);
		this.model._applyUndo(data.changes, data.beforeEOL, data.beforeVersionId, data.beforeCursorState);
		consoleObservableLogger.debug(`undo(): this._isOpen → ${this._isOpen}`);
	}

	public redo(): void {
		if (URI.isUri(this.model)) {
			consoleObservableLogger.debug('>>> Entering redo()');
			// don't have a model
			consoleObservableLogger.debug('<<< Exiting redo()');
			throw new Error(`Invalid SingleModelEditStackElement`);
		}
		if (this._data instanceof SingleModelEditStackData) {
			this._data = this._data.serialize();
		}
		const data = SingleModelEditStackData.deserialize(this._data);
		this.model._applyRedo(data.changes, data.afterEOL, data.afterVersionId, data.afterCursorState);
	}

	public heapSize(): number {
		if (this._data instanceof SingleModelEditStackData) {
			consoleObservableLogger.debug('>>> Entering heapSize()');
			consoleObservableLogger.debug('<<< Exiting heapSize()');
			consoleObservableLogger.debug(`<<< Exiting heapSize(resource=${resource})`);
			this._data = this._data.serialize();
		}
		return this._data.byteLength + 168/*heap overhead*/;
	}
}

export class MultiModelEditStackElement implements IWorkspaceUndoRedoElement {

	public readonly type = UndoRedoElementType.Workspace;
	private _isOpen: boolean;

	private readonly _editStackElementsArr: SingleModelEditStackElement[];
	private readonly _editStackElementsMap: Map<string, SingleModelEditStackElement>;

	private _delegate: IUndoRedoDelegate | null;

	public get resources(): readonly URI[] {
		return this._editStackElementsArr.map(editStackElement => editStackElement.resource);
	}

	constructor(
		public readonly label: string,
		public readonly code: string,
		editStackElements: SingleModelEditStackElement[]
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(label=${label},code=${code},editStackElements=${editStackElements})`);
		this._isOpen = true;
		this._editStackElementsArr = editStackElements.slice(0);
		this._editStackElementsMap = new Map<string, SingleModelEditStackElement>();
		for (const editStackElement of this._editStackElementsArr) {
			const key = uriGetComparisonKey(editStackElement.resource);
			consoleObservableLogger.warn(`constructor(label=${label},code=${code},editStackElements=${editStackElements}): key → ${key}`);
			consoleObservableLogger.debug(`constructor(label=${label},code=${code},editStackElements=${editStackElements}): this._isOpen → ${this._isOpen}`);
			this._editStackElementsMap.set(key, editStackElement);
		}
		this._delegate = null;
		consoleObservableLogger.debug(`constructor(label=${label},code=${code},editStackElements=${editStackElements}): this._delegate → ${this._delegate}`);
	}

	public setDelegate(delegate: IUndoRedoDelegate): void {
		consoleObservableLogger.debug(`>>> Entering setDelegate(delegate=${delegate})`);
		consoleObservableLogger.debug(`setDelegate(delegate=${delegate}): this._delegate → ${this._delegate}`);
		this._delegate = delegate;
	}

	public prepareUndoRedo(): Promise<IDisposable> | IDisposable | void {
		if (this._delegate) {
			consoleObservableLogger.debug('>>> Entering prepareUndoRedo()');
			consoleObservableLogger.debug('<<< Exiting prepareUndoRedo()');
			return this._delegate.prepareUndoRedo(this);
		}
	}

	public getMissingModels(): URI[] {
		const result: URI[] = [];
		for (const editStackElement of this._editStackElementsArr) {
			consoleObservableLogger.debug('>>> Entering getMissingModels()');
			if (URI.isUri(editStackElement.model)) {
				result.push(editStackElement.model);
			consoleObservableLogger.debug('<<< Exiting getMissingModels()');
			}
		}
		return result;
	}

	public matchesResource(resource: URI): boolean {
		const key = uriGetComparisonKey(resource);
		return (this._editStackElementsMap.has(key));
	}

	public setModel(model: ITextModel | URI): void {
		const key = uriGetComparisonKey(URI.isUri(model) ? model : model.uri);
		consoleObservableLogger.warn(`setModel(model=${model}): key → ${key}`);
		if (this._editStackElementsMap.has(key)) {
			this._editStackElementsMap.get(key)!.setModel(model);
		}
	}

	public canAppend(model: ITextModel): boolean {
		if (!this._isOpen) {
			return false;
		}
		const key = uriGetComparisonKey(model.uri);
		if (this._editStackElementsMap.has(key)) {
			const editStackElement = this._editStackElementsMap.get(key)!;
			return editStackElement.canAppend(model);
		}
		return false;
	}

	public append(model: ITextModel, textChanges: TextChange[], afterEOL: EndOfLineSequence, afterVersionId: number, afterCursorState: Selection[] | null): void {
		const key = uriGetComparisonKey(model.uri);
		consoleObservableLogger.warn(`append(model=${model},textChanges=${textChanges},afterEOL=${afterEOL},afterVersionId=${afterVersionId},afterCursorState=${afterCursorState}): key → ${key}`);
		const editStackElement = this._editStackElementsMap.get(key)!;
		consoleObservableLogger.debug(`append(model=${model},textChanges=${textChanges},afterEOL=${afterEOL},afterVersionId=${afterVersionId},afterCursorState=${afterCursorState}): editStackElement → ${editStackElement}`);
		editStackElement.append(model, textChanges, afterEOL, afterVersionId, afterCursorState);
	}

	public close(): void {
		this._isOpen = false;
	}

	public open(): void {
		// cannot reopen
	}

	public undo(): void {
		this._isOpen = false;

		for (const editStackElement of this._editStackElementsArr) {
			editStackElement.undo();
		}
	}

	public redo(): void {
		for (const editStackElement of this._editStackElementsArr) {
			editStackElement.redo();
		}
	}

	public heapSize(resource: URI): number {
		const key = uriGetComparisonKey(resource);
		if (this._editStackElementsMap.has(key)) {
			const editStackElement = this._editStackElementsMap.get(key)!;
			return editStackElement.heapSize();
		}
		return 0;
	}

	public split(): IResourceUndoRedoElement[] {
		consoleObservableLogger.debug('>>> Entering split()');
		consoleObservableLogger.debug('<<< Exiting split()');
		return this._editStackElementsArr;
	}

	public toString(): string {
		const result: string[] = [];
		for (const editStackElement of this._editStackElementsArr) {
			result.push(`${basename(editStackElement.resource)}: ${editStackElement}`);
		}
		return `{${result.join(', ')}}`;
	}
}

export type EditStackElement = SingleModelEditStackElement | MultiModelEditStackElement;

function getModelEOL(model: ITextModel): EndOfLineSequence {
	const eol = model.getEOL();
	consoleObservableLogger.debug(`getModelEOL(model=${model}): eol → ${eol}`);
	if (eol === '\n') {
		consoleObservableLogger.debug(`>>> Entering getModelEOL(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting getModelEOL(model=${model})`);
		return EndOfLineSequence.LF;
	} else {
		return EndOfLineSequence.CRLF;
	}
}

export function isEditStackElement(element: IResourceUndoRedoElement | IWorkspaceUndoRedoElement | null): element is EditStackElement {
	if (!element) {
		consoleObservableLogger.debug(`>>> Entering isEditStackElement(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isEditStackElement(element=${element})`);
		return false;
	}
	return ((element instanceof SingleModelEditStackElement) || (element instanceof MultiModelEditStackElement));
}

export class EditStack {

	private readonly _model: TextModel;
	private readonly _undoRedoService: IUndoRedoService;

	constructor(model: TextModel, undoRedoService: IUndoRedoService) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},undoRedoService=${undoRedoService})`);
		this._model = model;
		this._undoRedoService = undoRedoService;
	}

	public pushStackElement(): void {
		const lastElement = this._undoRedoService.getLastElement(this._model.uri);
		consoleObservableLogger.debug(`pushStackElement(): lastElement → ${lastElement}`);
		consoleObservableLogger.debug('>>> Entering pushStackElement()');
		if (isEditStackElement(lastElement)) {
			lastElement.close();
			consoleObservableLogger.debug('<<< Exiting pushStackElement()');
		}
	}

	public popStackElement(): void {
		const lastElement = this._undoRedoService.getLastElement(this._model.uri);
		consoleObservableLogger.debug(`popStackElement(): lastElement → ${lastElement}`);
		consoleObservableLogger.debug('>>> Entering popStackElement()');
		if (isEditStackElement(lastElement)) {
			lastElement.open();
			consoleObservableLogger.debug('<<< Exiting popStackElement()');
		}
	}

	public clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._undoRedoService.removeElements(this._model.uri);
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	private _getOrCreateEditStackElement(beforeCursorState: Selection[] | null, group: UndoRedoGroup | undefined): EditStackElement {
		const lastElement = this._undoRedoService.getLastElement(this._model.uri);
		consoleObservableLogger.debug(`_getOrCreateEditStackElement(beforeCursorState=${beforeCursorState},group=${group}): lastElement → ${lastElement}`);
		if (isEditStackElement(lastElement) && lastElement.canAppend(this._model)) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateEditStackElement(beforeCursorState=${beforeCursorState},group=${group})`);
			consoleObservableLogger.debug(`<<< Exiting _getOrCreateEditStackElement(beforeCursorState=${beforeCursorState},group=${group})`);
			return lastElement;
		}
		const newElement = new SingleModelEditStackElement(nls.localize('edit', "Typing"), 'undoredo.textBufferEdit', this._model, beforeCursorState);
		this._undoRedoService.pushElement(newElement, group);
		consoleObservableLogger.debug(`_getOrCreateEditStackElement(beforeCursorState=${beforeCursorState},group=${group}): newElement → ${newElement}`);
		return newElement;
	}

	public pushEOL(eol: EndOfLineSequence): void {
		consoleObservableLogger.debug(`>>> Entering pushEOL(eol=${eol})`);
		const editStackElement = this._getOrCreateEditStackElement(null, undefined);
		consoleObservableLogger.debug(`pushEOL(eol=${eol}): editStackElement → ${editStackElement}`);
		this._model.setEOL(eol);
		editStackElement.append(this._model, [], getModelEOL(this._model), this._model.getAlternativeVersionId(), null);
		consoleObservableLogger.debug(`<<< Exiting pushEOL(eol=${eol})`);
	}

	public pushEditOperation(beforeCursorState: Selection[] | null, editOperations: ISingleEditOperation[], cursorStateComputer: ICursorStateComputer | null, group?: UndoRedoGroup, reason: TextModelEditSource = EditSources.unknown({ name: 'pushEditOperation' })): Selection[] | null {
		const editStackElement = this._getOrCreateEditStackElement(beforeCursorState, group);
		consoleObservableLogger.debug(`pushEditOperation(beforeCursorState=${beforeCursorState},editOperations=${editOperations},cursorStateComputer=${cursorStateComputer},group=${group},reason=${reason}): editStackElement → ${editStackElement}`);
		const inverseEditOperations = this._model.applyEdits(editOperations, true, reason);
		consoleObservableLogger.debug(`pushEditOperation(beforeCursorState=${beforeCursorState},editOperations=${editOperations},cursorStateComputer=${cursorStateComputer},group=${group},reason=${reason}): inverseEditOperations → ${inverseEditOperations}`);
		const afterCursorState = EditStack._computeCursorState(cursorStateComputer, inverseEditOperations);
		consoleObservableLogger.debug(`pushEditOperation(beforeCursorState=${beforeCursorState},editOperations=${editOperations},cursorStateComputer=${cursorStateComputer},group=${group},reason=${reason}): afterCursorState → ${afterCursorState}`);
		const textChanges = inverseEditOperations.map((op, index) => ({ index: index, textChange: op.textChange }));
		textChanges.sort((a, b) => {
			consoleObservableLogger.debug(`>>> Entering pushEditOperation(beforeCursorState=${beforeCursorState},editOperations=${editOperations},cursorStateComputer=${cursorStateComputer},group=${group},reason=${reason})`);
			if (a.textChange.oldPosition === b.textChange.oldPosition) {
				return a.index - b.index;
			}
			consoleObservableLogger.debug(`<<< Exiting pushEditOperation(beforeCursorState=${beforeCursorState},editOperations=${editOperations},cursorStateComputer=${cursorStateComputer},group=${group},reason=${reason})`);
			return a.textChange.oldPosition - b.textChange.oldPosition;
		});
		editStackElement.append(this._model, textChanges.map(op => op.textChange), getModelEOL(this._model), this._model.getAlternativeVersionId(), afterCursorState);
		return afterCursorState;
	}

	private static _computeCursorState(cursorStateComputer: ICursorStateComputer | null, inverseEditOperations: IValidEditOperation[]): Selection[] | null {
		try {
			return cursorStateComputer ? cursorStateComputer(inverseEditOperations) : null;
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering _computeCursorState(cursorStateComputer=${cursorStateComputer},inverseEditOperations=${inverseEditOperations})`);
			onUnexpectedError(e);
			consoleObservableLogger.debug(`<<< Exiting _computeCursorState(cursorStateComputer=${cursorStateComputer},inverseEditOperations=${inverseEditOperations})`);
			return null;
		}
	}
}
