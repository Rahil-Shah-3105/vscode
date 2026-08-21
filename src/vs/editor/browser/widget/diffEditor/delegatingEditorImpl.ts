consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { CodeEditorWidget } from '../codeEditor/codeEditorWidget.js';
import { IEditorOptions } from '../../../common/config/editorOptions.js';
import { IDimension } from '../../../common/core/2d/dimension.js';
import { IPosition, Position } from '../../../common/core/position.js';
import { IRange, Range } from '../../../common/core/range.js';
import { ISelection, Selection } from '../../../common/core/selection.js';
import { IDiffEditorViewModel, IEditor, IEditorAction, IEditorDecorationsCollection, IEditorModel, IEditorViewState, ScrollType } from '../../../common/editorCommon.js';
import { IModelDecorationsChangeAccessor, IModelDeltaDecoration } from '../../../common/model.js';

export abstract class DelegatingEditor extends Disposable implements IEditor {
	private static idCounter = 0;
	private readonly _id = ++DelegatingEditor.idCounter;

	private readonly _onDidDispose = this._register(new Emitter<void>());
	public readonly onDidDispose = this._onDidDispose.event;

	protected abstract get _targetEditor(): CodeEditorWidget;

	getId(): string { return this.getEditorType() + ':v2:' + this._id; }

	abstract getEditorType(): string;
	abstract updateOptions(newOptions: IEditorOptions): void;
	abstract onVisible(): void;
	abstract onHide(): void;
	abstract layout(dimension?: IDimension | undefined): void;
	abstract hasTextFocus(): boolean;
	abstract saveViewState(): IEditorViewState | null;
	abstract restoreViewState(state: IEditorViewState | null): void;
	abstract getModel(): IEditorModel | null;
	abstract setModel(model: IEditorModel | null | IDiffEditorViewModel): void;

	// #region editorBrowser.IDiffEditor: Delegating to modified Editor

	public getVisibleColumnFromPosition(position: IPosition): number {
		consoleObservableLogger.debug(`>>> Entering getVisibleColumnFromPosition(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting getVisibleColumnFromPosition(position=${position})`);
		return this._targetEditor.getVisibleColumnFromPosition(position);
	}

	public getStatusbarColumn(position: IPosition): number {
		consoleObservableLogger.debug(`>>> Entering getStatusbarColumn(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting getStatusbarColumn(position=${position})`);
		return this._targetEditor.getStatusbarColumn(position);
	}

	public getPosition(): Position | null {
		consoleObservableLogger.debug('>>> Entering getPosition()');
		consoleObservableLogger.debug('<<< Exiting getPosition()');
		return this._targetEditor.getPosition();
	}

	public setPosition(position: IPosition, source: string = 'api'): void {
		consoleObservableLogger.debug(`>>> Entering setPosition(position=${position},source=${source})`);
		this._targetEditor.setPosition(position, source);
		consoleObservableLogger.debug(`<<< Exiting setPosition(position=${position},source=${source})`);
	}

	public revealLine(lineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLine(lineNumber=${lineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLine(lineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLine(lineNumber=${lineNumber},scrollType=${scrollType})`);
	}

	public revealLineInCenter(lineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLineInCenter(lineNumber=${lineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLineInCenter(lineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLineInCenter(lineNumber=${lineNumber},scrollType=${scrollType})`);
	}

	public revealLineInCenterIfOutsideViewport(lineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLineInCenterIfOutsideViewport(lineNumber=${lineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLineInCenterIfOutsideViewport(lineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLineInCenterIfOutsideViewport(lineNumber=${lineNumber},scrollType=${scrollType})`);
	}

	public revealLineNearTop(lineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLineNearTop(lineNumber=${lineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLineNearTop(lineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLineNearTop(lineNumber=${lineNumber},scrollType=${scrollType})`);
	}

	public revealPosition(position: IPosition, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealPosition(position=${position},scrollType=${scrollType})`);
		this._targetEditor.revealPosition(position, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealPosition(position=${position},scrollType=${scrollType})`);
	}

	public revealPositionInCenter(position: IPosition, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealPositionInCenter(position=${position},scrollType=${scrollType})`);
		this._targetEditor.revealPositionInCenter(position, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealPositionInCenter(position=${position},scrollType=${scrollType})`);
	}

	public revealPositionInCenterIfOutsideViewport(position: IPosition, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealPositionInCenterIfOutsideViewport(position=${position},scrollType=${scrollType})`);
		this._targetEditor.revealPositionInCenterIfOutsideViewport(position, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealPositionInCenterIfOutsideViewport(position=${position},scrollType=${scrollType})`);
	}

	public revealPositionNearTop(position: IPosition, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealPositionNearTop(position=${position},scrollType=${scrollType})`);
		this._targetEditor.revealPositionNearTop(position, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealPositionNearTop(position=${position},scrollType=${scrollType})`);
	}

	public getSelection(): Selection | null {
		consoleObservableLogger.debug('>>> Entering getSelection()');
		consoleObservableLogger.debug('<<< Exiting getSelection()');
		return this._targetEditor.getSelection();
	}

	public getSelections(): Selection[] | null {
		consoleObservableLogger.debug('>>> Entering getSelections()');
		consoleObservableLogger.debug('<<< Exiting getSelections()');
		return this._targetEditor.getSelections();
	}

	public setSelection(range: IRange, source?: string): void;
	public setSelection(editorRange: Range, source?: string): void;
	public setSelection(selection: ISelection, source?: string): void;
	public setSelection(editorSelection: Selection, source?: string): void;
	public setSelection(something: unknown, source: string = 'api'): void {
		consoleObservableLogger.debug(`>>> Entering setSelection(something=${something},source=${source})`);
		this._targetEditor.setSelection(something, source);
		consoleObservableLogger.debug(`<<< Exiting setSelection(something=${something},source=${source})`);
	}

	public setSelections(ranges: readonly ISelection[], source: string = 'api'): void {
		consoleObservableLogger.debug(`>>> Entering setSelections(ranges=${ranges},source=${source})`);
		this._targetEditor.setSelections(ranges, source);
		consoleObservableLogger.debug(`<<< Exiting setSelections(ranges=${ranges},source=${source})`);
	}

	public revealLines(startLineNumber: number, endLineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLines(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLines(startLineNumber, endLineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLines(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
	}

	public revealLinesInCenter(startLineNumber: number, endLineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLinesInCenter(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLinesInCenter(startLineNumber, endLineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLinesInCenter(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
	}

	public revealLinesInCenterIfOutsideViewport(startLineNumber: number, endLineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLinesInCenterIfOutsideViewport(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLinesInCenterIfOutsideViewport(startLineNumber, endLineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLinesInCenterIfOutsideViewport(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
	}

	public revealLinesNearTop(startLineNumber: number, endLineNumber: number, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealLinesNearTop(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
		this._targetEditor.revealLinesNearTop(startLineNumber, endLineNumber, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealLinesNearTop(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},scrollType=${scrollType})`);
	}

	public revealRange(range: IRange, scrollType: ScrollType = ScrollType.Smooth, revealVerticalInCenter: boolean = false, revealHorizontal: boolean = true): void {
		consoleObservableLogger.debug(`>>> Entering revealRange(range=${range},scrollType=${scrollType},revealVerticalInCenter=${revealVerticalInCenter},revealHorizontal=${revealHorizontal})`);
		this._targetEditor.revealRange(range, scrollType, revealVerticalInCenter, revealHorizontal);
		consoleObservableLogger.debug(`<<< Exiting revealRange(range=${range},scrollType=${scrollType},revealVerticalInCenter=${revealVerticalInCenter},revealHorizontal=${revealHorizontal})`);
	}

	public revealRangeInCenter(range: IRange, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealRangeInCenter(range=${range},scrollType=${scrollType})`);
		this._targetEditor.revealRangeInCenter(range, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealRangeInCenter(range=${range},scrollType=${scrollType})`);
	}

	public revealRangeInCenterIfOutsideViewport(range: IRange, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealRangeInCenterIfOutsideViewport(range=${range},scrollType=${scrollType})`);
		this._targetEditor.revealRangeInCenterIfOutsideViewport(range, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealRangeInCenterIfOutsideViewport(range=${range},scrollType=${scrollType})`);
	}

	public revealRangeNearTop(range: IRange, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealRangeNearTop(range=${range},scrollType=${scrollType})`);
		this._targetEditor.revealRangeNearTop(range, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealRangeNearTop(range=${range},scrollType=${scrollType})`);
	}

	public revealRangeNearTopIfOutsideViewport(range: IRange, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealRangeNearTopIfOutsideViewport(range=${range},scrollType=${scrollType})`);
		this._targetEditor.revealRangeNearTopIfOutsideViewport(range, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealRangeNearTopIfOutsideViewport(range=${range},scrollType=${scrollType})`);
	}

	public revealRangeAtTop(range: IRange, scrollType: ScrollType = ScrollType.Smooth): void {
		consoleObservableLogger.debug(`>>> Entering revealRangeAtTop(range=${range},scrollType=${scrollType})`);
		this._targetEditor.revealRangeAtTop(range, scrollType);
		consoleObservableLogger.debug(`<<< Exiting revealRangeAtTop(range=${range},scrollType=${scrollType})`);
	}

	public getSupportedActions(): IEditorAction[] {
		consoleObservableLogger.debug('>>> Entering getSupportedActions()');
		consoleObservableLogger.debug('<<< Exiting getSupportedActions()');
		return this._targetEditor.getSupportedActions();
	}

	public focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this._targetEditor.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	public trigger(source: string | null | undefined, handlerId: string, payload: unknown): void {
		consoleObservableLogger.debug(`>>> Entering trigger(source=${source},handlerId=${handlerId},payload=${payload})`);
		this._targetEditor.trigger(source, handlerId, payload);
		consoleObservableLogger.debug(`<<< Exiting trigger(source=${source},handlerId=${handlerId},payload=${payload})`);
	}

	public createDecorationsCollection(decorations?: IModelDeltaDecoration[]): IEditorDecorationsCollection {
		consoleObservableLogger.debug(`>>> Entering createDecorationsCollection(decorations=${decorations})`);
		consoleObservableLogger.debug(`<<< Exiting createDecorationsCollection(decorations=${decorations})`);
		return this._targetEditor.createDecorationsCollection(decorations);
	}

	public changeDecorations<T>(callback: (changeAccessor: IModelDecorationsChangeAccessor) => T): T | null {
		return this._targetEditor.changeDecorations(callback);
	}

	// #endregion
}
