/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './currentLineHighlight.css';
import { DynamicViewOverlay } from '../../view/dynamicViewOverlay.js';
import { editorLineHighlight, editorInactiveLineHighlight, editorLineHighlightBorder } from '../../../common/core/editorColorRegistry.js';
import { RenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
import * as arrays from '../../../../base/common/arrays.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { registerThemingParticipant } from '../../../../platform/theme/common/themeService.js';
import { Selection } from '../../../common/core/selection.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { isHighContrast } from '../../../../platform/theme/common/theme.js';
import { Position } from '../../../common/core/position.js';

export abstract class AbstractLineHighlightOverlay extends DynamicViewOverlay {
	private readonly _context: ViewContext;
	protected _renderLineHighlight: 'none' | 'gutter' | 'line' | 'all';
	protected _wordWrap: boolean;
	protected _contentLeft: number;
	protected _contentWidth: number;
	protected _selectionIsEmpty: boolean;
	protected _renderLineHighlightOnlyWhenFocus: boolean;
	protected _focused: boolean;
	/**
	 * Unique sorted list of view line numbers which have cursors sitting on them.
	 */
	private _cursorLineNumbers: number[];
	private _selections: Selection[];
	private _renderData: string[] | null;

	constructor(context: ViewContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._context = context;

		consoleObservableLogger.debug(`constructor(context=${context}): this._context → ${this._context}`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context}): layoutInfo → ${layoutInfo}`);
		this._renderLineHighlight = options.get(EditorOption.renderLineHighlight);
		this._renderLineHighlightOnlyWhenFocus = options.get(EditorOption.renderLineHighlightOnlyWhenFocus);
		this._wordWrap = layoutInfo.isViewportWrapping;
		this._contentLeft = layoutInfo.contentLeft;
		this._contentWidth = layoutInfo.contentWidth;
		this._selectionIsEmpty = true;
		this._focused = false;
		consoleObservableLogger.debug(`constructor(context=${context}): this._wordWrap → ${this._wordWrap}`);
		this._cursorLineNumbers = [1];
		this._selections = [new Selection(1, 1, 1, 1)];
		consoleObservableLogger.debug(`constructor(context=${context}): this._contentLeft → ${this._contentLeft}`);
		this._renderData = null;

		this._context.addEventHandler(this);
		consoleObservableLogger.debug(`constructor(context=${context}): this._contentWidth → ${this._contentWidth}`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._context.removeEventHandler(this);
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private _readFromSelections(): boolean {
		let hasChanged = false;

		const lineNumbers = new Set<number>();
		consoleObservableLogger.debug(`_readFromSelections(): lineNumbers → ${lineNumbers}`);
		consoleObservableLogger.debug('>>> Entering _readFromSelections()');
		for (const selection of this._selections) {
			lineNumbers.add(selection.positionLineNumber);
		}
		const cursorsLineNumbers = Array.from(lineNumbers);
		consoleObservableLogger.debug(`_readFromSelections(): cursorsLineNumbers → ${cursorsLineNumbers}`);
		cursorsLineNumbers.sort((a, b) => a - b);
		if (!arrays.equals(this._cursorLineNumbers, cursorsLineNumbers)) {
			this._cursorLineNumbers = cursorsLineNumbers;
			hasChanged = true;
			consoleObservableLogger.debug(`_readFromSelections(): this._cursorLineNumbers → ${this._cursorLineNumbers}`);
		}

		const selectionIsEmpty = this._selections.every(s => s.isEmpty());
		if (this._selectionIsEmpty !== selectionIsEmpty) {
			this._selectionIsEmpty = selectionIsEmpty;
			hasChanged = true;
			consoleObservableLogger.debug(`_readFromSelections(): this._selectionIsEmpty → ${this._selectionIsEmpty}`);
		}

		consoleObservableLogger.debug(`_readFromSelections(): selectionIsEmpty → ${selectionIsEmpty}`);
		return hasChanged;
	}

	// --- begin event handlers
	public override onThemeChanged(e: viewEvents.ViewThemeChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onThemeChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onThemeChanged(e=${e})`);
		return this._readFromSelections();
	}
	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): layoutInfo → ${layoutInfo}`);
		this._renderLineHighlight = options.get(EditorOption.renderLineHighlight);
		this._renderLineHighlightOnlyWhenFocus = options.get(EditorOption.renderLineHighlightOnlyWhenFocus);
		this._wordWrap = layoutInfo.isViewportWrapping;
		this._contentLeft = layoutInfo.contentLeft;
		this._contentWidth = layoutInfo.contentWidth;
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return true;
	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
		this._selections = e.selections;
		consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
		return this._readFromSelections();
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return true;
	}
	public override onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return true;
	}
	public override onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return e.scrollWidthChanged || e.scrollTopChanged;
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return true;
	}
	public override onFocusChanged(e: viewEvents.ViewFocusChangedEvent): boolean {
		if (!this._renderLineHighlightOnlyWhenFocus) {
			consoleObservableLogger.debug(`>>> Entering onFocusChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onFocusChanged(e=${e})`);
			return false;
		}

		this._focused = e.isFocused;
		return true;
	}
	// --- end event handlers

	public prepareRender(ctx: RenderingContext): void {
		if (!this._shouldRenderThis()) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			this._renderData = null;
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
			return;
		}
		const visibleStartLineNumber = ctx.visibleRange.startLineNumber;
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): this._renderData → ${this._renderData}`);
		const visibleEndLineNumber = ctx.visibleRange.endLineNumber;

		// initialize renderData
		const renderData: string[] = [];
		for (let lineNumber = visibleStartLineNumber; lineNumber <= visibleEndLineNumber; lineNumber++) {
			const lineIndex = lineNumber - visibleStartLineNumber;
			renderData[lineIndex] = '';
		}

		if (this._wordWrap) {
			// do a first pass to render wrapped lines
			const renderedLineWrapped = this._renderOne(ctx, false);
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): renderedLineWrapped → ${renderedLineWrapped}`);
			for (const cursorLineNumber of this._cursorLineNumbers) {

				const coordinatesConverter = this._context.viewModel.coordinatesConverter;
				const modelLineNumber = coordinatesConverter.convertViewPositionToModelPosition(new Position(cursorLineNumber, 1)).lineNumber;
				consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): modelLineNumber → ${modelLineNumber}`);
				const firstViewLineNumber = coordinatesConverter.convertModelPositionToViewPosition(new Position(modelLineNumber, 1)).lineNumber;
				consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): firstViewLineNumber → ${firstViewLineNumber}`);
				const lastViewLineNumber = coordinatesConverter.convertModelPositionToViewPosition(new Position(modelLineNumber, this._context.viewModel.model.getLineMaxColumn(modelLineNumber))).lineNumber;
				consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): lastViewLineNumber → ${lastViewLineNumber}`);

				const firstLine = Math.max(firstViewLineNumber, visibleStartLineNumber);
				consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): firstLine → ${firstLine}`);
				const lastLine = Math.min(lastViewLineNumber, visibleEndLineNumber);
				consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): lastLine → ${lastLine}`);
				for (let lineNumber = firstLine; lineNumber <= lastLine; lineNumber++) {
					const lineIndex = lineNumber - visibleStartLineNumber;
					renderData[lineIndex] = renderedLineWrapped;
				}
			}
		}

		// do a second pass to render exact lines
		const renderedLineExact = this._renderOne(ctx, true);
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): renderedLineExact → ${renderedLineExact}`);
		for (const cursorLineNumber of this._cursorLineNumbers) {
			if (cursorLineNumber < visibleStartLineNumber || cursorLineNumber > visibleEndLineNumber) {
				continue;
			}
			const lineIndex = cursorLineNumber - visibleStartLineNumber;
			renderData[lineIndex] = renderedLineExact;
		}

		this._renderData = renderData;
	}

	public render(startLineNumber: number, lineNumber: number): string {
		if (!this._renderData) {
			consoleObservableLogger.debug(`>>> Entering render(startLineNumber=${startLineNumber},lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting render(startLineNumber=${startLineNumber},lineNumber=${lineNumber})`);
			return '';
		}
		const lineIndex = lineNumber - startLineNumber;
		if (lineIndex >= this._renderData.length) {
			return '';
		}
		return this._renderData[lineIndex];
	}

	protected _shouldRenderInMargin(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldRenderInMargin()');
		consoleObservableLogger.debug('<<< Exiting _shouldRenderInMargin()');
		return (
			(this._renderLineHighlight === 'gutter' || this._renderLineHighlight === 'all')
			&& (!this._renderLineHighlightOnlyWhenFocus || this._focused)
		);
	}

	protected _shouldRenderInContent(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldRenderInContent()');
		consoleObservableLogger.debug('<<< Exiting _shouldRenderInContent()');
		return (
			(this._renderLineHighlight === 'line' || this._renderLineHighlight === 'all')
			&& this._selectionIsEmpty
			&& (!this._renderLineHighlightOnlyWhenFocus || this._focused)
		);
	}

	protected abstract _shouldRenderThis(): boolean;
	protected abstract _shouldRenderOther(): boolean;
	protected abstract _renderOne(ctx: RenderingContext, exact: boolean): string;
}

/**
 * Emphasizes the current line by drawing a border around it.
 */
export class CurrentLineHighlightOverlay extends AbstractLineHighlightOverlay {

	protected _renderOne(ctx: RenderingContext, exact: boolean): string {
		consoleObservableLogger.debug(`>>> Entering _renderOne(ctx=${ctx},exact=${exact})`);
		const className = 'current-line' + (this._shouldRenderInMargin() ? ' current-line-both' : '') + (exact ? ' current-line-exact' : '');
		consoleObservableLogger.debug(`<<< Exiting _renderOne(ctx=${ctx},exact=${exact})`);
		return `<div class="${className}" style="width:${Math.max(ctx.scrollWidth, this._contentWidth)}px;"></div>`;
	}
	protected _shouldRenderThis(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldRenderThis()');
		consoleObservableLogger.debug('<<< Exiting _shouldRenderThis()');
		return this._shouldRenderInContent();
	}
	protected _shouldRenderOther(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldRenderOther()');
		consoleObservableLogger.debug('<<< Exiting _shouldRenderOther()');
		return this._shouldRenderInMargin();
	}
}

/**
 * Emphasizes the current line margin/gutter by drawing a border around it.
 */
export class CurrentLineMarginHighlightOverlay extends AbstractLineHighlightOverlay {
	protected _renderOne(ctx: RenderingContext, exact: boolean): string {
		const className = 'current-line' + (this._shouldRenderInMargin() ? ' current-line-margin' : '') + (this._shouldRenderOther() ? ' current-line-margin-both' : '') + (this._shouldRenderInMargin() && exact ? ' current-line-exact-margin' : '');
		return `<div class="${className}" style="width:${this._contentLeft}px"></div>`;
	}
	protected _shouldRenderThis(): boolean {
		return true;
	}
	protected _shouldRenderOther(): boolean {
		return this._shouldRenderInContent();
	}
}

registerThemingParticipant((theme, collector) => {
	const lineHighlight = theme.getColor(editorLineHighlight);
	const inactiveLineHighlight = theme.getColor(editorInactiveLineHighlight);

	// Apply active line highlight when editor is focused
	if (lineHighlight) {
		collector.addRule(`.monaco-editor.focused .view-overlays .current-line { background-color: ${lineHighlight}; }`);
		collector.addRule(`.monaco-editor.focused .margin-view-overlays .current-line-margin { background-color: ${lineHighlight}; border: none; }`);
	}

	// Apply inactive line highlight when editor is not focused
	if (inactiveLineHighlight) {
		collector.addRule(`.monaco-editor .view-overlays .current-line { background-color: ${inactiveLineHighlight}; }`);
		collector.addRule(`.monaco-editor .margin-view-overlays .current-line-margin { background-color: ${inactiveLineHighlight}; border: none; }`);
	}

	if (!lineHighlight || lineHighlight.isTransparent() || theme.defines(editorLineHighlightBorder)) {
		const lineHighlightBorder = theme.getColor(editorLineHighlightBorder);
		if (lineHighlightBorder) {
			collector.addRule(`.monaco-editor .view-overlays .current-line-exact { border: 2px solid ${lineHighlightBorder}; }`);
			collector.addRule(`.monaco-editor .margin-view-overlays .current-line-exact-margin { border: 2px solid ${lineHighlightBorder}; }`);
			if (isHighContrast(theme.type)) {
				collector.addRule(`.monaco-editor .view-overlays .current-line-exact { border-width: 1px; }`);
				collector.addRule(`.monaco-editor .margin-view-overlays .current-line-exact-margin { border-width: 1px; }`);
			}
		}
	}
});
