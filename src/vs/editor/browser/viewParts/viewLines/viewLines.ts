/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode } from '../../../../base/browser/fastDomNode.js';
import { MOUSE_CURSOR_TEXT_CSS_CLASS_NAME } from '../../../../base/browser/ui/mouseCursor/mouseCursor.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import * as platform from '../../../../base/common/platform.js';
import { Constants } from '../../../../base/common/uint.js';
import './viewLines.css';
import { applyFontInfo } from '../../config/domFontInfo.js';
import { HorizontalPosition, HorizontalRange, IViewLines, LineVisibleRanges, VisibleRanges } from '../../view/renderingContext.js';
import { VisibleLinesCollection } from '../../view/viewLayer.js';
import { PartFingerprint, PartFingerprints, ViewPart } from '../../view/viewPart.js';
import { DomReadingContext } from './domReadingContext.js';
import { ViewLine } from './viewLine.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { ScrollType } from '../../../common/editorCommon.js';
import * as viewEvents from '../../../common/viewEvents.js';
import { ViewportData } from '../../../common/viewLayout/viewLinesViewportData.js';
import { Viewport } from '../../../common/viewModel.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import { ViewLineOptions } from './viewLineOptions.js';
import type { ViewGpuContext } from '../../gpu/viewGpuContext.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { TextDirection } from '../../../common/model.js';

class LastRenderedData {

	private _currentVisibleRange: Range;

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._currentVisibleRange = new Range(1, 1, 1, 1);
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public getCurrentVisibleRange(): Range {
		consoleObservableLogger.debug('>>> Entering getCurrentVisibleRange()');
		consoleObservableLogger.debug('<<< Exiting getCurrentVisibleRange()');
		return this._currentVisibleRange;
	}

	public setCurrentVisibleRange(currentVisibleRange: Range): void {
		consoleObservableLogger.debug(`>>> Entering setCurrentVisibleRange(currentVisibleRange=${currentVisibleRange})`);
		this._currentVisibleRange = currentVisibleRange;
		consoleObservableLogger.debug(`<<< Exiting setCurrentVisibleRange(currentVisibleRange=${currentVisibleRange})`);
	}
}

class HorizontalRevealRangeRequest {
	public readonly type = 'range';
	public readonly minLineNumber: number;
	public readonly maxLineNumber: number;

	constructor(
		public readonly minimalReveal: boolean,
		public readonly lineNumber: number,
		public readonly startColumn: number,
		public readonly endColumn: number,
		public readonly startScrollTop: number,
		public readonly stopScrollTop: number,
		public readonly scrollType: ScrollType
	) {
		this.minLineNumber = lineNumber;
		this.maxLineNumber = lineNumber;
	}
}

class HorizontalRevealSelectionsRequest {
	public readonly type = 'selections';
	public readonly minLineNumber: number;
	public readonly maxLineNumber: number;

	constructor(
		public readonly minimalReveal: boolean,
		public readonly selections: Selection[],
		public readonly startScrollTop: number,
		public readonly stopScrollTop: number,
		public readonly scrollType: ScrollType
	) {
		let minLineNumber = selections[0].startLineNumber;
		let maxLineNumber = selections[0].endLineNumber;
		for (let i = 1, len = selections.length; i < len; i++) {
			const selection = selections[i];
			minLineNumber = Math.min(minLineNumber, selection.startLineNumber);
			maxLineNumber = Math.max(maxLineNumber, selection.endLineNumber);
		}
		this.minLineNumber = minLineNumber;
		this.maxLineNumber = maxLineNumber;
	}
}

type HorizontalRevealRequest = HorizontalRevealRangeRequest | HorizontalRevealSelectionsRequest;

/**
 * The view lines part is responsible for rendering the actual content of a
 * file.
 */
export class ViewLines extends ViewPart implements IViewLines {
	/**
	 * Adds this amount of pixels to the right of lines (no-one wants to type near the edge of the viewport)
	 */
	private static readonly HORIZONTAL_EXTRA_PX = 30;

	private readonly _linesContent: FastDomNode<HTMLElement>;
	private readonly _textRangeRestingSpot: HTMLElement;
	private readonly _visibleLines: VisibleLinesCollection<ViewLine>;
	private readonly domNode: FastDomNode<HTMLElement>;

	// --- config
	private _lineHeight: number;
	private _typicalHalfwidthCharacterWidth: number;
	private _isViewportWrapping: boolean;
	private _revealHorizontalRightPadding: number;
	private _cursorSurroundingLines: number;
	private _cursorSurroundingLinesStyle: 'default' | 'all';
	private _canUseLayerHinting: boolean;
	private _viewLineOptions: ViewLineOptions;

	// --- width
	private _maxLineWidth: number;
	private readonly _asyncUpdateLineWidths: RunOnceScheduler;
	private readonly _asyncCheckMonospaceFontAssumptions: RunOnceScheduler;

	private _horizontalRevealRequest: HorizontalRevealRequest | null;
	private readonly _lastRenderedData: LastRenderedData;

	// Sticky Scroll
	private _stickyScrollEnabled: boolean;
	private _maxNumberStickyLines: number;

	constructor(context: ViewContext, viewGpuContext: ViewGpuContext | undefined, linesContent: FastDomNode<HTMLElement>) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent})`);

		const conf = this._context.configuration;
		const options = this._context.configuration.options;
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): fontInfo → ${fontInfo}`);
		const wrappingInfo = options.get(EditorOption.wrappingInfo);

		this._lineHeight = options.get(EditorOption.lineHeight);
		this._typicalHalfwidthCharacterWidth = fontInfo.typicalHalfwidthCharacterWidth;
		this._isViewportWrapping = wrappingInfo.isViewportWrapping;
		this._revealHorizontalRightPadding = options.get(EditorOption.revealHorizontalRightPadding);
		consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): this._typicalHalfwidthCharacterWidth → ${this._typicalHalfwidthCharacterWidth}`);
		this._cursorSurroundingLines = options.get(EditorOption.cursorSurroundingLines);
		this._cursorSurroundingLinesStyle = options.get(EditorOption.cursorSurroundingLinesStyle);
		this._canUseLayerHinting = !options.get(EditorOption.disableLayerHinting);
		this._viewLineOptions = new ViewLineOptions(conf, this._context.theme.type);

		this._linesContent = linesContent;
		this._textRangeRestingSpot = document.createElement('div');
		this._visibleLines = new VisibleLinesCollection(this._context, {
			createLine: () => new ViewLine(viewGpuContext, this._viewLineOptions),
		});
		this.domNode = this._visibleLines.domNode;
		consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): this._isViewportWrapping → ${this._isViewportWrapping}`);

		PartFingerprints.write(this.domNode, PartFingerprint.ViewLines);
		this.domNode.setClassName(`view-lines ${MOUSE_CURSOR_TEXT_CSS_CLASS_NAME}`);
		applyFontInfo(this.domNode, fontInfo);

		consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): this._linesContent → ${this._linesContent}`);
		// --- width & height
		this._maxLineWidth = 0;
		this._asyncUpdateLineWidths = new RunOnceScheduler(() => {
			this._updateLineWidthsSlow();
			consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): this.domNode → ${this.domNode}`);
		}, 200);
		this._asyncCheckMonospaceFontAssumptions = new RunOnceScheduler(() => {
			consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): this._maxLineWidth → ${this._maxLineWidth}`);
			this._checkMonospaceFontAssumptions();
		}, 2000);

		this._lastRenderedData = new LastRenderedData();

		this._horizontalRevealRequest = null;

		consoleObservableLogger.debug(`constructor(context=${context},viewGpuContext=${viewGpuContext},linesContent=${linesContent}): this._horizontalRevealRequest → ${this._horizontalRevealRequest}`);
		// sticky scroll widget
		this._stickyScrollEnabled = options.get(EditorOption.stickyScroll).enabled;
		this._maxNumberStickyLines = options.get(EditorOption.stickyScroll).maxLineCount;
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._asyncUpdateLineWidths.dispose();
		this._asyncCheckMonospaceFontAssumptions.dispose();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public getDomNode(): FastDomNode<HTMLElement> {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this.domNode;
	}

	// ---- begin view event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		this._visibleLines.onConfigurationChanged(e);
		if (e.hasChanged(EditorOption.wrappingInfo)) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			this._maxLineWidth = 0;
		}

		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._maxLineWidth → ${this._maxLineWidth}`);
		const options = this._context.configuration.options;
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): fontInfo → ${fontInfo}`);
		const wrappingInfo = options.get(EditorOption.wrappingInfo);

		this._lineHeight = options.get(EditorOption.lineHeight);
		this._typicalHalfwidthCharacterWidth = fontInfo.typicalHalfwidthCharacterWidth;
		this._isViewportWrapping = wrappingInfo.isViewportWrapping;
		this._revealHorizontalRightPadding = options.get(EditorOption.revealHorizontalRightPadding);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._typicalHalfwidthCharacterWidth → ${this._typicalHalfwidthCharacterWidth}`);
		this._cursorSurroundingLines = options.get(EditorOption.cursorSurroundingLines);
		this._cursorSurroundingLinesStyle = options.get(EditorOption.cursorSurroundingLinesStyle);
		this._canUseLayerHinting = !options.get(EditorOption.disableLayerHinting);

		// sticky scroll
		this._stickyScrollEnabled = options.get(EditorOption.stickyScroll).enabled;
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._isViewportWrapping → ${this._isViewportWrapping}`);
		this._maxNumberStickyLines = options.get(EditorOption.stickyScroll).maxLineCount;

		applyFontInfo(this.domNode, fontInfo);

		this._onOptionsMaybeChanged();

		if (e.hasChanged(EditorOption.layoutInfo)) {
			this._maxLineWidth = 0;
		}

		return true;
	}
	private _onOptionsMaybeChanged(): boolean {
		const conf = this._context.configuration;

		const newViewLineOptions = new ViewLineOptions(conf, this._context.theme.type);
		if (!this._viewLineOptions.equals(newViewLineOptions)) {
			consoleObservableLogger.debug('>>> Entering _onOptionsMaybeChanged()');
			this._viewLineOptions = newViewLineOptions;

			consoleObservableLogger.debug(`_onOptionsMaybeChanged(): this._viewLineOptions → ${this._viewLineOptions}`);
			const startLineNumber = this._visibleLines.getStartLineNumber();
			consoleObservableLogger.debug(`_onOptionsMaybeChanged(): startLineNumber → ${startLineNumber}`);
			const endLineNumber = this._visibleLines.getEndLineNumber();
			consoleObservableLogger.debug(`_onOptionsMaybeChanged(): endLineNumber → ${endLineNumber}`);
			for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
				const line = this._visibleLines.getVisibleLine(lineNumber);
				consoleObservableLogger.debug(`_onOptionsMaybeChanged(): line → ${line}`);
				line.onOptionsChanged(this._viewLineOptions);
			consoleObservableLogger.debug('<<< Exiting _onOptionsMaybeChanged()');
			}
			return true;
		}

		return false;
	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): rendEndLineNumber → ${rendEndLineNumber}`);
		let r = false;
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): r → ${r}`);
		for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
			r = this._visibleLines.getVisibleLine(lineNumber).onSelectionChanged() || r;
		}
		return r;
	}
	public override onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`onDecorationsChanged(e=${e}): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`onDecorationsChanged(e=${e}): rendEndLineNumber → ${rendEndLineNumber}`);
		for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
			this._visibleLines.getVisibleLine(lineNumber).onDecorationsChanged();
		}
		return true;
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		const shouldRender = this._visibleLines.onFlushed(e, this._viewLineOptions.useGpu);
		consoleObservableLogger.debug(`onFlushed(e=${e}): shouldRender → ${shouldRender}`);
		this._maxLineWidth = 0;
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return shouldRender;
	}
	public override onLinesChanged(e: viewEvents.ViewLinesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesChanged(e=${e})`);
		return this._visibleLines.onLinesChanged(e);
	}
	public override onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return this._visibleLines.onLinesDeleted(e);
	}
	public override onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return this._visibleLines.onLinesInserted(e);
	}
	public override onRevealRangeRequest(e: viewEvents.ViewRevealRangeRequestEvent): boolean {
		// Using the future viewport here in order to handle multiple
		// incoming reveal range requests that might all desire to be animated
		const desiredScrollTop = this._computeScrollTopToRevealRange(this._context.viewLayout.getFutureViewport(), e.source, e.minimalReveal, e.range, e.selections, e.verticalType);
		consoleObservableLogger.debug(`onRevealRangeRequest(e=${e}): desiredScrollTop → ${desiredScrollTop}`);

		if (desiredScrollTop === -1) {
			consoleObservableLogger.debug(`>>> Entering onRevealRangeRequest(e=${e})`);
			// marker to abort the reveal range request
			consoleObservableLogger.debug(`<<< Exiting onRevealRangeRequest(e=${e})`);
			return false;
		}

		// validate the new desired scroll top
		let newScrollPosition = this._context.viewLayout.validateScrollPosition({ scrollTop: desiredScrollTop });
		consoleObservableLogger.debug(`onRevealRangeRequest(e=${e}): newScrollPosition → ${newScrollPosition}`);

		if (e.revealHorizontal) {
			if (e.range && e.range.startLineNumber !== e.range.endLineNumber) {
				// Two or more lines? => scroll to base (That's how you see most of the two lines)
				newScrollPosition = {
					scrollTop: newScrollPosition.scrollTop,
					scrollLeft: 0
				};
			} else if (e.range) {
				// We don't necessarily know the horizontal offset of this range since the line might not be in the view...
				this._horizontalRevealRequest = new HorizontalRevealRangeRequest(e.minimalReveal, e.range.startLineNumber, e.range.startColumn, e.range.endColumn, this._context.viewLayout.getCurrentScrollTop(), newScrollPosition.scrollTop, e.scrollType);
			} else if (e.selections && e.selections.length > 0) {
				this._horizontalRevealRequest = new HorizontalRevealSelectionsRequest(e.minimalReveal, e.selections, this._context.viewLayout.getCurrentScrollTop(), newScrollPosition.scrollTop, e.scrollType);
			}
		} else {
			this._horizontalRevealRequest = null;
		}

		consoleObservableLogger.debug(`onRevealRangeRequest(e=${e}): this._horizontalRevealRequest → ${this._horizontalRevealRequest}`);
		const scrollTopDelta = Math.abs(this._context.viewLayout.getCurrentScrollTop() - newScrollPosition.scrollTop);
		consoleObservableLogger.debug(`onRevealRangeRequest(e=${e}): scrollTopDelta → ${scrollTopDelta}`);
		const scrollType = (scrollTopDelta <= this._lineHeight ? ScrollType.Immediate : e.scrollType);
		consoleObservableLogger.debug(`onRevealRangeRequest(e=${e}): scrollType → ${scrollType}`);
		this._context.viewModel.viewLayout.setScrollPosition(newScrollPosition, scrollType);

		return true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		if (this._horizontalRevealRequest && e.scrollLeftChanged) {
			consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
			// cancel any outstanding horizontal reveal request if someone else scrolls horizontally.
			this._horizontalRevealRequest = null;
		}
		if (this._horizontalRevealRequest && e.scrollTopChanged) {
			consoleObservableLogger.debug(`onScrollChanged(e=${e}): this._horizontalRevealRequest → ${this._horizontalRevealRequest}`);
			const min = Math.min(this._horizontalRevealRequest.startScrollTop, this._horizontalRevealRequest.stopScrollTop);
			consoleObservableLogger.debug(`onScrollChanged(e=${e}): min → ${min}`);
			const max = Math.max(this._horizontalRevealRequest.startScrollTop, this._horizontalRevealRequest.stopScrollTop);
			if (e.scrollTop < min || e.scrollTop > max) {
				// cancel any outstanding horizontal reveal request if someone else scrolls vertically.
				this._horizontalRevealRequest = null;
			}
		}
		this.domNode.setWidth(e.scrollWidth);
		return this._visibleLines.onScrollChanged(e) || e.scrollTopChanged || e.scrollLeftChanged;
	}

	public override onTokensChanged(e: viewEvents.ViewTokensChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onTokensChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onTokensChanged(e=${e})`);
		return this._visibleLines.onTokensChanged(e);
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		this._context.viewModel.viewLayout.setMaxLineWidth(this._maxLineWidth);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return this._visibleLines.onZonesChanged(e);
	}
	public override onThemeChanged(e: viewEvents.ViewThemeChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onThemeChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onThemeChanged(e=${e})`);
		return this._onOptionsMaybeChanged();
	}

	// ---- end view event handlers

	// ----------- HELPERS FOR OTHERS

	public getPositionFromDOMInfo(spanNode: HTMLElement, offset: number): Position | null {
		const viewLineDomNode = this._getViewLineDomNode(spanNode);
		consoleObservableLogger.debug(`getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset}): viewLineDomNode → ${viewLineDomNode}`);
		if (viewLineDomNode === null) {
			consoleObservableLogger.debug(`>>> Entering getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset})`);
			// Couldn't find view line node
			consoleObservableLogger.debug(`<<< Exiting getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset})`);
			return null;
		}
		const lineNumber = this._getLineNumberFor(viewLineDomNode);
		consoleObservableLogger.debug(`getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset}): lineNumber → ${lineNumber}`);

		if (lineNumber === -1) {
			// Couldn't find view line node
			return null;
		}

		if (lineNumber < 1 || lineNumber > this._context.viewModel.getLineCount()) {
			// lineNumber is outside range
			return null;
		}

		if (this._context.viewModel.getLineMaxColumn(lineNumber) === 1) {
			// Line is empty
			return new Position(lineNumber, 1);
		}

		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset}): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset}): rendEndLineNumber → ${rendEndLineNumber}`);
		if (lineNumber < rendStartLineNumber || lineNumber > rendEndLineNumber) {
			// Couldn't find line
			return null;
		}

		let column = this._visibleLines.getVisibleLine(lineNumber).getColumnOfNodeOffset(spanNode, offset);
		consoleObservableLogger.debug(`getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset}): column → ${column}`);
		const minColumn = this._context.viewModel.getLineMinColumn(lineNumber);
		consoleObservableLogger.debug(`getPositionFromDOMInfo(spanNode=${spanNode},offset=${offset}): minColumn → ${minColumn}`);
		if (column < minColumn) {
			column = minColumn;
		}
		return new Position(lineNumber, column);
	}

	private _getViewLineDomNode(node: HTMLElement | null): HTMLElement | null {
		while (node && node.nodeType === 1) {
			consoleObservableLogger.debug(`>>> Entering _getViewLineDomNode(node=${node})`);
			if (node.className === ViewLine.CLASS_NAME) {
				return node;
			}
			consoleObservableLogger.debug(`<<< Exiting _getViewLineDomNode(node=${node})`);
			node = node.parentElement;
		}
		return null;
	}

	/**
	 * @returns the line number of this view line dom node.
	 */
	private _getLineNumberFor(domNode: HTMLElement): number {
		const startLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`_getLineNumberFor(domNode=${domNode}): startLineNumber → ${startLineNumber}`);
		const endLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`_getLineNumberFor(domNode=${domNode}): endLineNumber → ${endLineNumber}`);
		for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering _getLineNumberFor(domNode=${domNode})`);
			const line = this._visibleLines.getVisibleLine(lineNumber);
			if (domNode === line.getDomNode()) {
				consoleObservableLogger.debug(`_getLineNumberFor(domNode=${domNode}): line → ${line}`);
				return lineNumber;
			consoleObservableLogger.debug(`<<< Exiting _getLineNumberFor(domNode=${domNode})`);
			}
		}
		return -1;
	}

	public getLineWidth(lineNumber: number): number {
		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`getLineWidth(lineNumber=${lineNumber}): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`getLineWidth(lineNumber=${lineNumber}): rendEndLineNumber → ${rendEndLineNumber}`);
		if (lineNumber < rendStartLineNumber || lineNumber > rendEndLineNumber) {
			consoleObservableLogger.debug(`>>> Entering getLineWidth(lineNumber=${lineNumber})`);
			// Couldn't find line
			consoleObservableLogger.debug(`<<< Exiting getLineWidth(lineNumber=${lineNumber})`);
			return -1;
		}

		const context = new DomReadingContext(this.domNode.domNode, this._textRangeRestingSpot);
		consoleObservableLogger.debug(`getLineWidth(lineNumber=${lineNumber}): context → ${context}`);
		const result = this._visibleLines.getVisibleLine(lineNumber).getWidth(context);
		consoleObservableLogger.debug(`getLineWidth(lineNumber=${lineNumber}): result → ${result}`);
		this._updateLineWidthsSlowIfDomDidLayout(context);

		return result;
	}

	public resetLineWidthCaches(): void {
		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`resetLineWidthCaches(): rendStartLineNumber → ${rendStartLineNumber}`);
		consoleObservableLogger.debug('>>> Entering resetLineWidthCaches()');
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`resetLineWidthCaches(): rendEndLineNumber → ${rendEndLineNumber}`);
		for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
			this._visibleLines.getVisibleLine(lineNumber).resetCachedWidth();
			consoleObservableLogger.debug('<<< Exiting resetLineWidthCaches()');
		}
	}

	public linesVisibleRangesForRange(_range: Range, includeNewLines: boolean): LineVisibleRanges[] | null {
		const originalEndLineNumber = _range.endLineNumber;
		const range = Range.intersectRanges(_range, this._lastRenderedData.getCurrentVisibleRange());
		consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): range → ${range}`);
		if (!range) {
			consoleObservableLogger.debug(`>>> Entering linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines})`);
			consoleObservableLogger.debug(`<<< Exiting linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines})`);
			return null;
		}

		const visibleRanges: LineVisibleRanges[] = [];
		let visibleRangesLen = 0;
		const domReadingContext = new DomReadingContext(this.domNode.domNode, this._textRangeRestingSpot);
		consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): domReadingContext → ${domReadingContext}`);

		let nextLineModelLineNumber: number = 0;
		if (includeNewLines) {
			nextLineModelLineNumber = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(range.startLineNumber, 1)).lineNumber;
		}

		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): rendEndLineNumber → ${rendEndLineNumber}`);
		for (let lineNumber = range.startLineNumber; lineNumber <= range.endLineNumber; lineNumber++) {

			if (lineNumber < rendStartLineNumber || lineNumber > rendEndLineNumber) {
				continue;
			}

			const startColumn = lineNumber === range.startLineNumber ? range.startColumn : 1;
			const continuesInNextLine = lineNumber !== originalEndLineNumber;
			const endColumn = continuesInNextLine ? this._context.viewModel.getLineMaxColumn(lineNumber) : range.endColumn;
			consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): endColumn → ${endColumn}`);
			const visibleLine = this._visibleLines.getVisibleLine(lineNumber);
			consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): visibleLine → ${visibleLine}`);
			const visibleRangesForLine = visibleLine.getVisibleRangesForRange(lineNumber, startColumn, endColumn, domReadingContext);
			consoleObservableLogger.debug(`linesVisibleRangesForRange(_range=${_range},includeNewLines=${includeNewLines}): visibleRangesForLine → ${visibleRangesForLine}`);

			if (!visibleRangesForLine) {
				continue;
			}

			if (includeNewLines && lineNumber < originalEndLineNumber) {
				const currentLineModelLineNumber = nextLineModelLineNumber;
				nextLineModelLineNumber = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(lineNumber + 1, 1)).lineNumber;

				if (currentLineModelLineNumber !== nextLineModelLineNumber) {
					const floatHorizontalRange = visibleRangesForLine.ranges[visibleRangesForLine.ranges.length - 1];
					floatHorizontalRange.width += this._typicalHalfwidthCharacterWidth;
					if (this._context.viewModel.getTextDirection(currentLineModelLineNumber) === TextDirection.RTL) {
						floatHorizontalRange.left -= this._typicalHalfwidthCharacterWidth;
					}
				}
			}

			visibleRanges[visibleRangesLen++] = new LineVisibleRanges(visibleRangesForLine.outsideRenderedLine, lineNumber, HorizontalRange.from(visibleRangesForLine.ranges), continuesInNextLine);
		}

		this._updateLineWidthsSlowIfDomDidLayout(domReadingContext);

		if (visibleRangesLen === 0) {
			return null;
		}

		return visibleRanges;
	}

	private _visibleRangesForLineRange(lineNumber: number, startColumn: number, endColumn: number): VisibleRanges | null {
		if (lineNumber < this._visibleLines.getStartLineNumber() || lineNumber > this._visibleLines.getEndLineNumber()) {
			consoleObservableLogger.debug(`>>> Entering _visibleRangesForLineRange(lineNumber=${lineNumber},startColumn=${startColumn},endColumn=${endColumn})`);
			consoleObservableLogger.debug(`<<< Exiting _visibleRangesForLineRange(lineNumber=${lineNumber},startColumn=${startColumn},endColumn=${endColumn})`);
			return null;
		}

		const domReadingContext = new DomReadingContext(this.domNode.domNode, this._textRangeRestingSpot);
		consoleObservableLogger.debug(`_visibleRangesForLineRange(lineNumber=${lineNumber},startColumn=${startColumn},endColumn=${endColumn}): domReadingContext → ${domReadingContext}`);
		const result = this._visibleLines.getVisibleLine(lineNumber).getVisibleRangesForRange(lineNumber, startColumn, endColumn, domReadingContext);
		consoleObservableLogger.debug(`_visibleRangesForLineRange(lineNumber=${lineNumber},startColumn=${startColumn},endColumn=${endColumn}): result → ${result}`);
		this._updateLineWidthsSlowIfDomDidLayout(domReadingContext);

		return result;
	}

	private _lineIsRenderedRTL(lineNumber: number): boolean {
		if (lineNumber < this._visibleLines.getStartLineNumber() || lineNumber > this._visibleLines.getEndLineNumber()) {
			consoleObservableLogger.debug(`>>> Entering _lineIsRenderedRTL(lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting _lineIsRenderedRTL(lineNumber=${lineNumber})`);
			return false;
		}
		const visibleLine = this._visibleLines.getVisibleLine(lineNumber);
		consoleObservableLogger.debug(`_lineIsRenderedRTL(lineNumber=${lineNumber}): visibleLine → ${visibleLine}`);
		return visibleLine.isRenderedRTL();
	}

	public visibleRangeForPosition(position: Position): HorizontalPosition | null {
		const visibleRanges = this._visibleRangesForLineRange(position.lineNumber, position.column, position.column);
		consoleObservableLogger.debug(`visibleRangeForPosition(position=${position}): visibleRanges → ${visibleRanges}`);
		if (!visibleRanges) {
			consoleObservableLogger.debug(`>>> Entering visibleRangeForPosition(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting visibleRangeForPosition(position=${position})`);
			return null;
		}
		return new HorizontalPosition(visibleRanges.outsideRenderedLine, visibleRanges.ranges[0].left);
	}

	// --- implementation

	public updateLineWidths(): void {
		consoleObservableLogger.debug('>>> Entering updateLineWidths()');
		this._updateLineWidths(false);
		consoleObservableLogger.debug('<<< Exiting updateLineWidths()');
	}

	/**
	 * Updates the max line width if it is fast to compute.
	 * Returns true if all lines were taken into account.
	 * Returns false if some lines need to be reevaluated (in a slow fashion).
	 */
	private _updateLineWidthsFast(): boolean {
		consoleObservableLogger.debug('>>> Entering _updateLineWidthsFast()');
		consoleObservableLogger.debug('<<< Exiting _updateLineWidthsFast()');
		return this._updateLineWidths(true);
	}

	private _updateLineWidthsSlow(): void {
		consoleObservableLogger.debug('>>> Entering _updateLineWidthsSlow()');
		this._updateLineWidths(false);
		consoleObservableLogger.debug('<<< Exiting _updateLineWidthsSlow()');
	}

	/**
	 * Update the line widths using DOM layout information after someone else
	 * has caused a synchronous layout.
	 */
	private _updateLineWidthsSlowIfDomDidLayout(domReadingContext: DomReadingContext): void {
		if (!domReadingContext.didDomLayout) {
			consoleObservableLogger.debug(`>>> Entering _updateLineWidthsSlowIfDomDidLayout(domReadingContext=${domReadingContext})`);
			// only proceed if we just did a layout
			consoleObservableLogger.debug(`<<< Exiting _updateLineWidthsSlowIfDomDidLayout(domReadingContext=${domReadingContext})`);
			return;
		}
		if (!this._asyncUpdateLineWidths.isScheduled()) {
			// reading widths is not scheduled => widths are up-to-date
			return;
		}
		this._asyncUpdateLineWidths.cancel();
		this._updateLineWidthsSlow();
	}

	private _updateLineWidths(fast: boolean): boolean {
		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`_updateLineWidths(fast=${fast}): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`_updateLineWidths(fast=${fast}): rendEndLineNumber → ${rendEndLineNumber}`);

		let localMaxLineWidth = 1;
		consoleObservableLogger.debug(`_updateLineWidths(fast=${fast}): localMaxLineWidth → ${localMaxLineWidth}`);
		let allWidthsComputed = true;
		consoleObservableLogger.debug(`_updateLineWidths(fast=${fast}): allWidthsComputed → ${allWidthsComputed}`);
		for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering _updateLineWidths(fast=${fast})`);
			const visibleLine = this._visibleLines.getVisibleLine(lineNumber);

			consoleObservableLogger.debug(`_updateLineWidths(fast=${fast}): visibleLine → ${visibleLine}`);
			if (fast && !visibleLine.getWidthIsFast()) {
				// Cannot compute width in a fast way for this line
				allWidthsComputed = false;
				continue;
			}

			consoleObservableLogger.debug(`<<< Exiting _updateLineWidths(fast=${fast})`);
			localMaxLineWidth = Math.max(localMaxLineWidth, visibleLine.getWidth(null));
		}

		if (allWidthsComputed && rendStartLineNumber === 1 && rendEndLineNumber === this._context.viewModel.getLineCount()) {
			// we know the max line width for all the lines
			this._maxLineWidth = 0;
		}

		consoleObservableLogger.debug(`_updateLineWidths(fast=${fast}): this._maxLineWidth → ${this._maxLineWidth}`);
		this._ensureMaxLineWidth(localMaxLineWidth);

		return allWidthsComputed;
	}

	private _checkMonospaceFontAssumptions(): void {
		// Problems with monospace assumptions are more apparent for longer lines,
		// as small rounding errors start to sum up, so we will select the longest
		// line for a closer inspection
		let longestLineNumber = -1;
		consoleObservableLogger.debug(`_checkMonospaceFontAssumptions(): longestLineNumber → ${longestLineNumber}`);
		consoleObservableLogger.debug('>>> Entering _checkMonospaceFontAssumptions()');
		let longestWidth = -1;
		consoleObservableLogger.debug(`_checkMonospaceFontAssumptions(): longestWidth → ${longestWidth}`);
		const rendStartLineNumber = this._visibleLines.getStartLineNumber();
		consoleObservableLogger.debug(`_checkMonospaceFontAssumptions(): rendStartLineNumber → ${rendStartLineNumber}`);
		const rendEndLineNumber = this._visibleLines.getEndLineNumber();
		consoleObservableLogger.debug(`_checkMonospaceFontAssumptions(): rendEndLineNumber → ${rendEndLineNumber}`);
		for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
			const visibleLine = this._visibleLines.getVisibleLine(lineNumber);
			if (visibleLine.needsMonospaceFontCheck()) {
				const lineWidth = visibleLine.getWidth(null);
				consoleObservableLogger.debug(`_checkMonospaceFontAssumptions(): lineWidth → ${lineWidth}`);
				if (lineWidth > longestWidth) {
					longestWidth = lineWidth;
					longestLineNumber = lineNumber;
				}
			}
		}

		if (longestLineNumber === -1) {
			return;
		}

		if (!this._visibleLines.getVisibleLine(longestLineNumber).monospaceAssumptionsAreValid()) {
			for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
				const visibleLine = this._visibleLines.getVisibleLine(lineNumber);
				visibleLine.onMonospaceAssumptionsInvalidated();
				consoleObservableLogger.debug(`_checkMonospaceFontAssumptions(): visibleLine → ${visibleLine}`);
			}
		}
	}

	public prepareRender(): void {
		consoleObservableLogger.debug('>>> Entering prepareRender()');
		consoleObservableLogger.debug('<<< Exiting prepareRender()');
		throw new Error('Not supported');
	}

	public render(): void {
		consoleObservableLogger.debug('>>> Entering render()');
		consoleObservableLogger.debug('<<< Exiting render()');
		throw new Error('Not supported');
	}

	public renderText(viewportData: ViewportData): void {
		// (1) render lines - ensures lines are in the DOM
		this._visibleLines.renderLines(viewportData);
		this._lastRenderedData.setCurrentVisibleRange(viewportData.visibleRange);
		this.domNode.setWidth(this._context.viewLayout.getScrollWidth());
		this.domNode.setHeight(Math.min(this._context.viewLayout.getScrollHeight(), 1000000));

		// (2) compute horizontal scroll position:
		//  - this must happen after the lines are in the DOM since it might need a line that rendered just now
		//  - it might change `scrollWidth` and `scrollLeft`
		if (this._horizontalRevealRequest) {
		consoleObservableLogger.debug(`>>> Entering renderText(viewportData=${viewportData})`);

			const horizontalRevealRequest = this._horizontalRevealRequest;

			// Check that we have the line that contains the horizontal range in the viewport
			if (viewportData.startLineNumber <= horizontalRevealRequest.minLineNumber && horizontalRevealRequest.maxLineNumber <= viewportData.endLineNumber) {

				this._horizontalRevealRequest = null;

				consoleObservableLogger.debug(`renderText(viewportData=${viewportData}): this._horizontalRevealRequest → ${this._horizontalRevealRequest}`);
				// allow `visibleRangesForRange2` to work
				this.onDidRender();

				// compute new scroll position
				const newScrollLeft = this._computeScrollLeftToReveal(horizontalRevealRequest);
				consoleObservableLogger.debug(`renderText(viewportData=${viewportData}): newScrollLeft → ${newScrollLeft}`);

				if (newScrollLeft) {
					if (!this._isViewportWrapping && !newScrollLeft.hasRTL) {
						// ensure `scrollWidth` is large enough
						this._ensureMaxLineWidth(newScrollLeft.maxHorizontalOffset);
					}
					// set `scrollLeft`
					this._context.viewModel.viewLayout.setScrollPosition({
						scrollLeft: newScrollLeft.scrollLeft
					}, horizontalRevealRequest.scrollType);
				}
			}
		}

		// Update max line width (not so important, it is just so the horizontal scrollbar doesn't get too small)
		if (!this._updateLineWidthsFast()) {
			// Computing the width of some lines would be slow => delay it
			this._asyncUpdateLineWidths.schedule();
		} else {
			this._asyncUpdateLineWidths.cancel();
		}

		if (platform.isLinux && !this._asyncCheckMonospaceFontAssumptions.isScheduled()) {
			const rendStartLineNumber = this._visibleLines.getStartLineNumber();
			consoleObservableLogger.debug(`renderText(viewportData=${viewportData}): rendStartLineNumber → ${rendStartLineNumber}`);
			const rendEndLineNumber = this._visibleLines.getEndLineNumber();
			consoleObservableLogger.debug(`renderText(viewportData=${viewportData}): rendEndLineNumber → ${rendEndLineNumber}`);
			for (let lineNumber = rendStartLineNumber; lineNumber <= rendEndLineNumber; lineNumber++) {
				const visibleLine = this._visibleLines.getVisibleLine(lineNumber);
				consoleObservableLogger.debug(`renderText(viewportData=${viewportData}): visibleLine → ${visibleLine}`);
				if (visibleLine.needsMonospaceFontCheck()) {
					this._asyncCheckMonospaceFontAssumptions.schedule();
					break;
				}
			}
		}

		// (3) handle scrolling
		this._linesContent.setLayerHinting(this._canUseLayerHinting);
		this._linesContent.setContain('strict');
		const adjustedScrollTop = this._context.viewLayout.getCurrentScrollTop() - viewportData.bigNumbersDelta;
		consoleObservableLogger.debug(`renderText(viewportData=${viewportData}): adjustedScrollTop → ${adjustedScrollTop}`);
		this._linesContent.setTop(-adjustedScrollTop);
		this._linesContent.setLeft(-this._context.viewLayout.getCurrentScrollLeft());
		consoleObservableLogger.debug(`<<< Exiting renderText(viewportData=${viewportData})`);
	}

	// --- width

	private _ensureMaxLineWidth(lineWidth: number): void {
		// When GPU rendering is enabled, ViewLinesGpu handles max line width tracking
		if (this._viewLineOptions.useGpu) {
			consoleObservableLogger.debug(`>>> Entering _ensureMaxLineWidth(lineWidth=${lineWidth})`);
			return;
		}
		const iLineWidth = Math.ceil(lineWidth);
		consoleObservableLogger.debug(`_ensureMaxLineWidth(lineWidth=${lineWidth}): iLineWidth → ${iLineWidth}`);
		if (this._maxLineWidth < iLineWidth) {
			this._maxLineWidth = iLineWidth;
			this._context.viewModel.viewLayout.setMaxLineWidth(this._maxLineWidth);
			consoleObservableLogger.debug(`_ensureMaxLineWidth(lineWidth=${lineWidth}): this._maxLineWidth → ${this._maxLineWidth}`);
		}
	}

	private _computeScrollTopToRevealRange(viewport: Viewport, source: string | null | undefined, minimalReveal: boolean, range: Range | null, selections: Selection[] | null, verticalType: viewEvents.VerticalRevealType): number {
		const viewportStartY = viewport.top;
		const viewportHeight = viewport.height;
		const viewportEndY = viewportStartY + viewportHeight;
		let boxIsSingleRange: boolean;
		let boxStartY: number;
		let boxEndY: number;

		if (selections && selections.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType})`);
			let minLineNumber = selections[0].startLineNumber;
			let maxLineNumber = selections[0].endLineNumber;
			consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): minLineNumber → ${minLineNumber}`);
			consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): maxLineNumber → ${maxLineNumber}`);
			for (let i = 1, len = selections.length; i < len; i++) {
				const selection = selections[i];
				minLineNumber = Math.min(minLineNumber, selection.startLineNumber);
				maxLineNumber = Math.max(maxLineNumber, selection.endLineNumber);
			}
			boxIsSingleRange = false;
			boxStartY = this._context.viewLayout.getVerticalOffsetForLineNumber(minLineNumber);
			consoleObservableLogger.debug(`<<< Exiting _computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType})`);
			boxEndY = this._context.viewLayout.getVerticalOffsetForLineNumber(maxLineNumber) + this._lineHeight;
		} else if (range) {
			boxIsSingleRange = true;
			boxStartY = this._context.viewLayout.getVerticalOffsetForLineNumber(range.startLineNumber);
			boxEndY = this._context.viewLayout.getVerticalOffsetForLineNumber(range.endLineNumber) + this._lineHeight;
		} else {
			return -1;
		}

		const shouldIgnoreScrollOff = (source === 'mouse' || minimalReveal) && this._cursorSurroundingLinesStyle === 'default';
		consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): shouldIgnoreScrollOff → ${shouldIgnoreScrollOff}`);

		let paddingTop: number = 0;
		let paddingBottom: number = 0;

		if (!shouldIgnoreScrollOff) {
			const maxLinesInViewport = (viewportHeight / this._lineHeight);
			consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): maxLinesInViewport → ${maxLinesInViewport}`);
			const surroundingLines = Math.max(this._cursorSurroundingLines, this._stickyScrollEnabled ? this._maxNumberStickyLines : 0);
			consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): surroundingLines → ${surroundingLines}`);
			const context = Math.min(maxLinesInViewport / 2, surroundingLines);
			consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): context → ${context}`);
			paddingTop = context * this._lineHeight;
			paddingBottom = Math.max(0, (context - 1)) * this._lineHeight;
		} else {
			if (!minimalReveal) {
				// Reveal one more line above (this case is hit when dragging)
				paddingTop = this._lineHeight;
			}
		}
		if (!minimalReveal) {
			if (verticalType === viewEvents.VerticalRevealType.Simple || verticalType === viewEvents.VerticalRevealType.Bottom) {
				// Reveal one line more when the last line would be covered by the scrollbar - arrow down case or revealing a line explicitly at bottom
				paddingBottom += this._lineHeight;
			}
		}

		boxStartY -= paddingTop;
		boxEndY += paddingBottom;
		let newScrollTop: number;

		if (boxEndY - boxStartY > viewportHeight) {
			// the box is larger than the viewport ... scroll to its top
			if (!boxIsSingleRange) {
				// do not reveal multiple cursors if there are more than fit the viewport
				return -1;
			}
			newScrollTop = boxStartY;
		} else if (verticalType === viewEvents.VerticalRevealType.NearTop || verticalType === viewEvents.VerticalRevealType.NearTopIfOutsideViewport) {
			if (verticalType === viewEvents.VerticalRevealType.NearTopIfOutsideViewport && viewportStartY <= boxStartY && boxEndY <= viewportEndY) {
				// Box is already in the viewport... do nothing
				newScrollTop = viewportStartY;
			} else {
				// We want a gap that is 20% of the viewport, but with a minimum of 5 lines
				const desiredGapAbove = Math.max(5 * this._lineHeight, viewportHeight * 0.2);
				consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): desiredGapAbove → ${desiredGapAbove}`);
				// Try to scroll just above the box with the desired gap
				const desiredScrollTop = boxStartY - desiredGapAbove;
				// But ensure that the box is not pushed out of viewport
				const minScrollTop = boxEndY - viewportHeight;
				newScrollTop = Math.max(minScrollTop, desiredScrollTop);
			}
		} else if (verticalType === viewEvents.VerticalRevealType.Center || verticalType === viewEvents.VerticalRevealType.CenterIfOutsideViewport) {
			if (verticalType === viewEvents.VerticalRevealType.CenterIfOutsideViewport && viewportStartY <= boxStartY && boxEndY <= viewportEndY) {
				// Box is already in the viewport... do nothing
				newScrollTop = viewportStartY;
			} else {
				// Box is outside the viewport... center it
				const boxMiddleY = (boxStartY + boxEndY) / 2;
				consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): boxMiddleY → ${boxMiddleY}`);
				newScrollTop = Math.max(0, boxMiddleY - viewportHeight / 2);
			}
		} else {
			newScrollTop = this._computeMinimumScrolling(viewportStartY, viewportEndY, boxStartY, boxEndY, verticalType === viewEvents.VerticalRevealType.Top, verticalType === viewEvents.VerticalRevealType.Bottom);
		}

		consoleObservableLogger.debug(`_computeScrollTopToRevealRange(viewport=${viewport},source=${source},minimalReveal=${minimalReveal},range=${range},selections=${selections},verticalType=${verticalType}): newScrollTop → ${newScrollTop}`);
		return newScrollTop;
	}

	private _computeScrollLeftToReveal(horizontalRevealRequest: HorizontalRevealRequest): { scrollLeft: number; maxHorizontalOffset: number; hasRTL: boolean } | null {

		const viewport = this._context.viewLayout.getCurrentViewport();
		consoleObservableLogger.debug(`_computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest}): viewport → ${viewport}`);
		const layoutInfo = this._context.configuration.options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`_computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest}): layoutInfo → ${layoutInfo}`);
		const viewportStartX = viewport.left;
		const viewportEndX = viewportStartX + viewport.width - layoutInfo.verticalScrollbarWidth;

		let boxStartX = Constants.MAX_SAFE_SMALL_INTEGER;
		consoleObservableLogger.debug(`_computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest}): boxStartX → ${boxStartX}`);
		let boxEndX = 0;
		consoleObservableLogger.debug(`_computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest}): boxEndX → ${boxEndX}`);
		let hasRTL = false;
		consoleObservableLogger.debug(`_computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest}): hasRTL → ${hasRTL}`);
		if (horizontalRevealRequest.type === 'range') {
			consoleObservableLogger.debug(`>>> Entering _computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest})`);
			hasRTL = this._lineIsRenderedRTL(horizontalRevealRequest.lineNumber);
			const visibleRanges = this._visibleRangesForLineRange(horizontalRevealRequest.lineNumber, horizontalRevealRequest.startColumn, horizontalRevealRequest.endColumn);
			if (!visibleRanges) {
				return null;
			}
			for (const visibleRange of visibleRanges.ranges) {
				boxStartX = Math.min(boxStartX, Math.round(visibleRange.left));
				boxEndX = Math.max(boxEndX, Math.round(visibleRange.left + visibleRange.width));
			consoleObservableLogger.debug(`<<< Exiting _computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest})`);
			}
		} else {
			for (const selection of horizontalRevealRequest.selections) {
				if (selection.startLineNumber !== selection.endLineNumber) {
					return null;
				}
				const visibleRanges = this._visibleRangesForLineRange(selection.startLineNumber, selection.startColumn, selection.endColumn);
				consoleObservableLogger.debug(`_computeScrollLeftToReveal(horizontalRevealRequest=${horizontalRevealRequest}): visibleRanges → ${visibleRanges}`);
				hasRTL ||= this._lineIsRenderedRTL(selection.startLineNumber);
				if (!visibleRanges) {
					return null;
				}
				for (const visibleRange of visibleRanges.ranges) {
					boxStartX = Math.min(boxStartX, Math.round(visibleRange.left));
					boxEndX = Math.max(boxEndX, Math.round(visibleRange.left + visibleRange.width));
				}
			}
		}

		if (!horizontalRevealRequest.minimalReveal) {
			boxStartX = Math.max(0, boxStartX - ViewLines.HORIZONTAL_EXTRA_PX);
			boxEndX += this._revealHorizontalRightPadding;
		}

		if (horizontalRevealRequest.type === 'selections' && boxEndX - boxStartX > viewport.width) {
			return null;
		}

		const newScrollLeft = this._computeMinimumScrolling(viewportStartX, viewportEndX, boxStartX, boxEndX);
		return {
			scrollLeft: newScrollLeft,
			maxHorizontalOffset: boxEndX,
			hasRTL
		};
	}

	private _computeMinimumScrolling(viewportStart: number, viewportEnd: number, boxStart: number, boxEnd: number, revealAtStart?: boolean, revealAtEnd?: boolean): number {
		viewportStart = viewportStart | 0;
		viewportEnd = viewportEnd | 0;
		boxStart = boxStart | 0;
		boxEnd = boxEnd | 0;
		revealAtStart = !!revealAtStart;
		revealAtEnd = !!revealAtEnd;

		const viewportLength = viewportEnd - viewportStart;
		const boxLength = boxEnd - boxStart;

		if (boxLength < viewportLength) {
			consoleObservableLogger.debug(`>>> Entering _computeMinimumScrolling(viewportStart=${viewportStart},viewportEnd=${viewportEnd},boxStart=${boxStart},boxEnd=${boxEnd},revealAtStart=${revealAtStart},revealAtEnd=${revealAtEnd})`);
			// The box would fit in the viewport

			if (revealAtStart) {
				return boxStart;
			}

			if (revealAtEnd) {
				return Math.max(0, boxEnd - viewportLength);
			}

			if (boxStart < viewportStart) {
				// The box is above the viewport
				return boxStart;
			} else if (boxEnd > viewportEnd) {
				// The box is below the viewport
				return Math.max(0, boxEnd - viewportLength);
			consoleObservableLogger.debug(`<<< Exiting _computeMinimumScrolling(viewportStart=${viewportStart},viewportEnd=${viewportEnd},boxStart=${boxStart},boxEnd=${boxEnd},revealAtStart=${revealAtStart},revealAtEnd=${revealAtEnd})`);
			}
		} else {
			// The box would not fit in the viewport
			// Reveal the beginning of the box
			return boxStart;
		}

		return viewportStart;
	}
}
