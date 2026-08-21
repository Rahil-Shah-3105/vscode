consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, Emitter } from '../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import { IScrollPosition, ScrollEvent, Scrollable, ScrollbarVisibility, INewScrollPosition } from '../../../base/common/scrollable.js';
import { ConfigurationChangedEvent, EditorOption } from '../config/editorOptions.js';
import { ScrollType } from '../editorCommon.js';
import { IEditorConfiguration } from '../config/editorConfiguration.js';
import { LinesLayout } from './linesLayout.js';
import { IEditorWhitespace, IPartialViewLinesViewportData, ILineHeightChangeAccessor, IViewLayout, IViewWhitespaceViewportData, IWhitespaceChangeAccessor, Viewport } from '../viewModel.js';
import { ContentSizeChangedEvent } from '../viewModelEventDispatcher.js';
import { CustomLineHeightData } from './lineHeights.js';

const SMOOTH_SCROLLING_TIME = 125;

class EditorScrollDimensions {

	public readonly width: number;
	public readonly contentWidth: number;
	public readonly scrollWidth: number;

	public readonly height: number;
	public readonly contentHeight: number;
	public readonly scrollHeight: number;

	constructor(
		width: number,
		contentWidth: number,
		height: number,
		contentHeight: number,
	) {
		width = width | 0;
		contentWidth = contentWidth | 0;
		height = height | 0;
		contentHeight = contentHeight | 0;

		if (width < 0) {
			width = 0;
		}
		if (contentWidth < 0) {
			contentWidth = 0;
		}

		if (height < 0) {
			height = 0;
		}
		if (contentHeight < 0) {
			contentHeight = 0;
		}

		this.width = width;
		this.contentWidth = contentWidth;
		consoleObservableLogger.debug(`constructor(width=${width},contentWidth=${contentWidth},height=${height},contentHeight=${contentHeight}): this.width → ${this.width}`);
		this.scrollWidth = Math.max(width, contentWidth);

		this.height = height;
		consoleObservableLogger.debug(`constructor(width=${width},contentWidth=${contentWidth},height=${height},contentHeight=${contentHeight}): this.contentWidth → ${this.contentWidth}`);
		this.contentHeight = contentHeight;
		this.scrollHeight = Math.max(height, contentHeight);
		consoleObservableLogger.debug(`constructor(smoothScrollDuration=${smoothScrollDuration},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): this.onDidScroll → ${this.onDidScroll}`);
	}

	public equals(other: EditorScrollDimensions): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return (
			this.width === other.width
			&& this.contentWidth === other.contentWidth
			&& this.height === other.height
			&& this.contentHeight === other.contentHeight
		);
	}
}

class EditorScrollable extends Disposable {

	private readonly _scrollable: Scrollable;
	private _dimensions: EditorScrollDimensions;

	public readonly onDidScroll: Event<ScrollEvent>;

	private readonly _onDidContentSizeChange = this._register(new Emitter<ContentSizeChangedEvent>());
	public readonly onDidContentSizeChange: Event<ContentSizeChangedEvent> = this._onDidContentSizeChange.event;

	constructor(smoothScrollDuration: number, scheduleAtNextAnimationFrame: (callback: () => void) => IDisposable) {
		super();
		this._dimensions = new EditorScrollDimensions(0, 0, 0, 0);
		this._scrollable = this._register(new Scrollable({
			forceIntegerValues: true,
			smoothScrollDuration,
			scheduleAtNextAnimationFrame
		}));
		this.onDidScroll = this._scrollable.onScroll;
	}

	public getScrollable(): Scrollable {
		consoleObservableLogger.debug('>>> Entering getScrollable()');
		consoleObservableLogger.debug('<<< Exiting getScrollable()');
		return this._scrollable;
	}

	public setSmoothScrollDuration(smoothScrollDuration: number): void {
		consoleObservableLogger.debug(`>>> Entering setSmoothScrollDuration(smoothScrollDuration=${smoothScrollDuration})`);
		this._scrollable.setSmoothScrollDuration(smoothScrollDuration);
		consoleObservableLogger.debug(`<<< Exiting setSmoothScrollDuration(smoothScrollDuration=${smoothScrollDuration})`);
	}

	public validateScrollPosition(scrollPosition: INewScrollPosition): IScrollPosition {
		consoleObservableLogger.debug(`>>> Entering validateScrollPosition(scrollPosition=${scrollPosition})`);
		consoleObservableLogger.debug(`<<< Exiting validateScrollPosition(scrollPosition=${scrollPosition})`);
		return this._scrollable.validateScrollPosition(scrollPosition);
	}

	public getScrollDimensions(): EditorScrollDimensions {
		consoleObservableLogger.debug('>>> Entering getScrollDimensions()');
		consoleObservableLogger.debug('<<< Exiting getScrollDimensions()');
		return this._dimensions;
	}

	public setScrollDimensions(dimensions: EditorScrollDimensions): void {
		if (this._dimensions.equals(dimensions)) {
			consoleObservableLogger.debug(`>>> Entering setScrollDimensions(dimensions=${dimensions})`);
			consoleObservableLogger.debug(`<<< Exiting setScrollDimensions(dimensions=${dimensions})`);
			return;
		}

		const oldDimensions = this._dimensions;
		this._dimensions = dimensions;

		this._scrollable.setScrollDimensions({
			width: dimensions.width,
			scrollWidth: dimensions.scrollWidth,
			height: dimensions.height,
			scrollHeight: dimensions.scrollHeight
		}, true);

		const contentWidthChanged = (oldDimensions.contentWidth !== dimensions.contentWidth);
		const contentHeightChanged = (oldDimensions.contentHeight !== dimensions.contentHeight);
		if (contentWidthChanged || contentHeightChanged) {
			this._onDidContentSizeChange.fire(new ContentSizeChangedEvent(
				oldDimensions.contentWidth, oldDimensions.contentHeight,
				dimensions.contentWidth, dimensions.contentHeight
			));
		}
		consoleObservableLogger.debug(`setScrollDimensions(dimensions=${dimensions}): this._dimensions → ${this._dimensions}`);
	}

	public getFutureScrollPosition(): IScrollPosition {
		consoleObservableLogger.debug('>>> Entering getFutureScrollPosition()');
		consoleObservableLogger.debug('<<< Exiting getFutureScrollPosition()');
		return this._scrollable.getFutureScrollPosition();
	}

	public getCurrentScrollPosition(): IScrollPosition {
		consoleObservableLogger.debug('>>> Entering getCurrentScrollPosition()');
		consoleObservableLogger.debug('<<< Exiting getCurrentScrollPosition()');
		return this._scrollable.getCurrentScrollPosition();
	}

	public setScrollPositionNow(update: INewScrollPosition): void {
		consoleObservableLogger.debug(`>>> Entering setScrollPositionNow(update=${update})`);
		this._scrollable.setScrollPositionNow(update);
		consoleObservableLogger.debug(`<<< Exiting setScrollPositionNow(update=${update})`);
	}

	public setScrollPositionSmooth(update: INewScrollPosition): void {
		consoleObservableLogger.debug(`>>> Entering setScrollPositionSmooth(update=${update})`);
		this._scrollable.setScrollPositionSmooth(update);
		consoleObservableLogger.debug(`<<< Exiting setScrollPositionSmooth(update=${update})`);
	}

	public hasPendingScrollAnimation(): boolean {
		consoleObservableLogger.debug('>>> Entering hasPendingScrollAnimation()');
		consoleObservableLogger.debug('<<< Exiting hasPendingScrollAnimation()');
		return this._scrollable.hasPendingScrollAnimation();
	}
}

export class ViewLayout extends Disposable implements IViewLayout {

	private readonly _configuration: IEditorConfiguration;
	private readonly _linesLayout: LinesLayout;
	private _maxLineWidth: number;
	private _overlayWidgetsMinWidth: number;

	private readonly _scrollable: EditorScrollable;
	public readonly onDidScroll: Event<ScrollEvent>;
	public readonly onDidContentSizeChange: Event<ContentSizeChangedEvent>;

	constructor(configuration: IEditorConfiguration, lineCount: number, customLineHeightData: CustomLineHeightData[], scheduleAtNextAnimationFrame: (callback: () => void) => IDisposable) {
		super();

		this._configuration = configuration;
		const options = this._configuration.options;
		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): this._configuration → ${this._configuration}`);
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): layoutInfo → ${layoutInfo}`);
		const padding = options.get(EditorOption.padding);
		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): padding → ${padding}`);

		this._linesLayout = new LinesLayout(lineCount, options.get(EditorOption.lineHeight), padding.top, padding.bottom, customLineHeightData);
		this._maxLineWidth = 0;
		this._overlayWidgetsMinWidth = 0;

		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): this._maxLineWidth → ${this._maxLineWidth}`);
		this._scrollable = this._register(new EditorScrollable(0, scheduleAtNextAnimationFrame));
		this._configureSmoothScrollDuration();

		this._scrollable.setScrollDimensions(new EditorScrollDimensions(
			layoutInfo.contentWidth,
			0,
			layoutInfo.height,
			0
		));
		this.onDidScroll = this._scrollable.onDidScroll;
		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): this._overlayWidgetsMinWidth → ${this._overlayWidgetsMinWidth}`);
		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): this.onDidScroll → ${this.onDidScroll}`);
		this.onDidContentSizeChange = this._scrollable.onDidContentSizeChange;

		this._updateHeight();
		consoleObservableLogger.debug(`constructor(configuration=${configuration},lineCount=${lineCount},customLineHeightData=${customLineHeightData},scheduleAtNextAnimationFrame=${scheduleAtNextAnimationFrame}): this.onDidContentSizeChange → ${this.onDidContentSizeChange}`);
	}


	public getScrollable(): Scrollable {
		return this._scrollable.getScrollable();
	}

	public onHeightMaybeChanged(): void {
		consoleObservableLogger.debug('>>> Entering onHeightMaybeChanged()');
		this._updateHeight();
		consoleObservableLogger.debug('<<< Exiting onHeightMaybeChanged()');
	}

	private _configureSmoothScrollDuration(): void {
		consoleObservableLogger.debug('>>> Entering _configureSmoothScrollDuration()');
		this._scrollable.setSmoothScrollDuration(this._configuration.options.get(EditorOption.smoothScrolling) ? SMOOTH_SCROLLING_TIME : 0);
		consoleObservableLogger.debug('<<< Exiting _configureSmoothScrollDuration()');
	}

	// ---- begin view event handlers

	public onConfigurationChanged(e: ConfigurationChangedEvent): void {
		const options = this._configuration.options;
		if (e.hasChanged(EditorOption.lineHeight)) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			this._linesLayout.setDefaultLineHeight(options.get(EditorOption.lineHeight));
		}
		if (e.hasChanged(EditorOption.padding)) {
			const padding = options.get(EditorOption.padding);
			consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): padding → ${padding}`);
			this._linesLayout.setPadding(padding.top, padding.bottom);
		}
		if (e.hasChanged(EditorOption.layoutInfo)) {
			const layoutInfo = options.get(EditorOption.layoutInfo);
			consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): layoutInfo → ${layoutInfo}`);
			const width = layoutInfo.contentWidth;
			const height = layoutInfo.height;
			const scrollDimensions = this._scrollable.getScrollDimensions();
			consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): scrollDimensions → ${scrollDimensions}`);
			const contentWidth = scrollDimensions.contentWidth;
			this._scrollable.setScrollDimensions(new EditorScrollDimensions(
				width,
				scrollDimensions.contentWidth,
				height,
				this._getContentHeight(width, height, contentWidth)
			));
		} else {
			this._updateHeight();
		}
		if (e.hasChanged(EditorOption.smoothScrolling)) {
			this._configureSmoothScrollDuration();
		}
	}
	public onFlushed(lineCount: number, customLineHeightData: CustomLineHeightData[]): void {
		consoleObservableLogger.debug(`>>> Entering onFlushed(lineCount=${lineCount},customLineHeightData=${customLineHeightData})`);
		this._linesLayout.onFlushed(lineCount, customLineHeightData);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(lineCount=${lineCount},customLineHeightData=${customLineHeightData})`);
	}
	public onLinesDeleted(fromLineNumber: number, toLineNumber: number): void {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
		this._linesLayout.onLinesDeleted(fromLineNumber, toLineNumber);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
	}
	public onLinesInserted(fromLineNumber: number, toLineNumber: number): void {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
		this._linesLayout.onLinesInserted(fromLineNumber, toLineNumber);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
	}

	// ---- end view event handlers

	private _getHorizontalScrollbarHeight(width: number, scrollWidth: number): number {
		const options = this._configuration.options;
		const scrollbar = options.get(EditorOption.scrollbar);
		consoleObservableLogger.debug(`_getHorizontalScrollbarHeight(width=${width},scrollWidth=${scrollWidth}): scrollbar → ${scrollbar}`);
		if (scrollbar.horizontal === ScrollbarVisibility.Hidden) {
			consoleObservableLogger.debug(`>>> Entering _getHorizontalScrollbarHeight(width=${width},scrollWidth=${scrollWidth})`);
			// horizontal scrollbar not visible
			consoleObservableLogger.debug(`<<< Exiting _getHorizontalScrollbarHeight(width=${width},scrollWidth=${scrollWidth})`);
			return 0;
		}
		if (width >= scrollWidth) {
			// horizontal scrollbar not visible
			return 0;
		}
		return scrollbar.horizontalScrollbarSize;
	}

	private _getContentHeight(width: number, height: number, contentWidth: number): number {
		const options = this._configuration.options;

		let result = this._linesLayout.getLinesTotalHeight();
		if (options.get(EditorOption.scrollBeyondLastLine)) {
			consoleObservableLogger.debug(`>>> Entering _getContentHeight(width=${width},height=${height},contentWidth=${contentWidth})`);
			consoleObservableLogger.debug(`<<< Exiting _getContentHeight(width=${width},height=${height},contentWidth=${contentWidth})`);
			result += Math.max(0, height - options.get(EditorOption.lineHeight) - options.get(EditorOption.padding).bottom);
		} else if (!options.get(EditorOption.scrollbar).ignoreHorizontalScrollbarInContentHeight) {
			result += this._getHorizontalScrollbarHeight(width, contentWidth);
		}

		return result;
	}

	private _updateHeight(): void {
		consoleObservableLogger.debug('>>> Entering _updateHeight()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`_updateHeight(): scrollDimensions → ${scrollDimensions}`);
		const width = scrollDimensions.width;
		const height = scrollDimensions.height;
		const contentWidth = scrollDimensions.contentWidth;
		this._scrollable.setScrollDimensions(new EditorScrollDimensions(
			width,
			scrollDimensions.contentWidth,
			height,
			this._getContentHeight(width, height, contentWidth)
		));
		consoleObservableLogger.debug('<<< Exiting _updateHeight()');
	}

	// ---- Layouting logic

	public getCurrentViewport(): Viewport {
		consoleObservableLogger.debug('>>> Entering getCurrentViewport()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getCurrentViewport(): scrollDimensions → ${scrollDimensions}`);
		const currentScrollPosition = this._scrollable.getCurrentScrollPosition();
		consoleObservableLogger.debug(`getCurrentViewport(): currentScrollPosition → ${currentScrollPosition}`);
		consoleObservableLogger.debug('<<< Exiting getCurrentViewport()');
		return new Viewport(
			currentScrollPosition.scrollTop,
			currentScrollPosition.scrollLeft,
			scrollDimensions.width,
			scrollDimensions.height
		);
	}

	public getFutureViewport(): Viewport {
		consoleObservableLogger.debug('>>> Entering getFutureViewport()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getFutureViewport(): scrollDimensions → ${scrollDimensions}`);
		const currentScrollPosition = this._scrollable.getFutureScrollPosition();
		consoleObservableLogger.debug(`getFutureViewport(): currentScrollPosition → ${currentScrollPosition}`);
		consoleObservableLogger.debug('<<< Exiting getFutureViewport()');
		return new Viewport(
			currentScrollPosition.scrollTop,
			currentScrollPosition.scrollLeft,
			scrollDimensions.width,
			scrollDimensions.height
		);
	}

	private _computeContentWidth(): number {
		const options = this._configuration.options;
		const maxLineWidth = this._maxLineWidth;
		const wrappingInfo = options.get(EditorOption.wrappingInfo);
		consoleObservableLogger.debug('>>> Entering _computeContentWidth()');
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`_computeContentWidth(): fontInfo → ${fontInfo}`);
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`_computeContentWidth(): layoutInfo → ${layoutInfo}`);
		if (wrappingInfo.isViewportWrapping) {
			const minimap = options.get(EditorOption.minimap);
			if (maxLineWidth > layoutInfo.contentWidth + fontInfo.typicalHalfwidthCharacterWidth) {
				consoleObservableLogger.debug(`_computeContentWidth(): minimap → ${minimap}`);
				// This is a case where viewport wrapping is on, but the line extends above the viewport
				if (minimap.enabled && minimap.side === 'right') {
					// We need to accommodate the scrollbar width
					return maxLineWidth + layoutInfo.verticalScrollbarWidth;
				}
			}
			return maxLineWidth;
		} else {
			const extraHorizontalSpace = options.get(EditorOption.scrollBeyondLastColumn) * fontInfo.typicalHalfwidthCharacterWidth;
			const whitespaceMinWidth = this._linesLayout.getWhitespaceMinWidth();
			consoleObservableLogger.debug(`_computeContentWidth(): extraHorizontalSpace → ${extraHorizontalSpace}`);
			consoleObservableLogger.debug('<<< Exiting _computeContentWidth()');
			return Math.max(maxLineWidth + extraHorizontalSpace + layoutInfo.verticalScrollbarWidth, whitespaceMinWidth, this._overlayWidgetsMinWidth);
		}
	}

	public setMaxLineWidth(maxLineWidth: number): void {
		consoleObservableLogger.debug(`>>> Entering setMaxLineWidth(maxLineWidth=${maxLineWidth})`);
		this._maxLineWidth = maxLineWidth;
		this._updateContentWidth();
		consoleObservableLogger.debug(`setMaxLineWidth(maxLineWidth=${maxLineWidth}): this._maxLineWidth → ${this._maxLineWidth}`);
	}

	public setOverlayWidgetsMinWidth(maxMinWidth: number): void {
		consoleObservableLogger.debug(`>>> Entering setOverlayWidgetsMinWidth(maxMinWidth=${maxMinWidth})`);
		this._overlayWidgetsMinWidth = maxMinWidth;
		this._updateContentWidth();
		consoleObservableLogger.debug(`setOverlayWidgetsMinWidth(maxMinWidth=${maxMinWidth}): this._overlayWidgetsMinWidth → ${this._overlayWidgetsMinWidth}`);
	}

	private _updateContentWidth(): void {
		consoleObservableLogger.debug('>>> Entering _updateContentWidth()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		this._scrollable.setScrollDimensions(new EditorScrollDimensions(
			scrollDimensions.width,
			this._computeContentWidth(),
			scrollDimensions.height,
			scrollDimensions.contentHeight
		));

		consoleObservableLogger.debug(`_updateContentWidth(): scrollDimensions → ${scrollDimensions}`);
		// The height might depend on the fact that there is a horizontal scrollbar or not
		this._updateHeight();
		consoleObservableLogger.debug('<<< Exiting _updateContentWidth()');
	}

	// ---- view state

	public saveState(): { scrollTop: number; scrollTopWithoutViewZones: number; scrollLeft: number } {
		consoleObservableLogger.debug('>>> Entering saveState()');
		const currentScrollPosition = this._scrollable.getFutureScrollPosition();
		consoleObservableLogger.debug(`saveState(): currentScrollPosition → ${currentScrollPosition}`);
		const scrollTop = currentScrollPosition.scrollTop;
		const firstLineNumberInViewport = this._linesLayout.getLineNumberAtOrAfterVerticalOffset(scrollTop);
		consoleObservableLogger.debug(`saveState(): firstLineNumberInViewport → ${firstLineNumberInViewport}`);
		const whitespaceAboveFirstLine = this._linesLayout.getWhitespaceAccumulatedHeightBeforeLineNumber(firstLineNumberInViewport);
		consoleObservableLogger.debug('<<< Exiting saveState()');
		return {
			scrollTop: scrollTop,
			scrollTopWithoutViewZones: scrollTop - whitespaceAboveFirstLine,
			scrollLeft: currentScrollPosition.scrollLeft
		};
	}

	// ----
	public changeWhitespace(callback: (accessor: IWhitespaceChangeAccessor) => void): boolean {
		const hadAChange = this._linesLayout.changeWhitespace(callback);
		consoleObservableLogger.debug(`changeWhitespace(callback=${callback}): hadAChange → ${hadAChange}`);
		if (hadAChange) {
			this.onHeightMaybeChanged();
		}
		return hadAChange;
	}

	public changeSpecialLineHeights(callback: (accessor: ILineHeightChangeAccessor) => void): boolean {
		const hadAChange = this._linesLayout.changeLineHeights(callback);
		consoleObservableLogger.debug(`changeSpecialLineHeights(callback=${callback}): hadAChange → ${hadAChange}`);
		if (hadAChange) {
			this.onHeightMaybeChanged();
		}
		return hadAChange;
	}

	public getVerticalOffsetForLineNumber(lineNumber: number, includeViewZones: boolean = false): number {
		consoleObservableLogger.debug(`>>> Entering getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		return this._linesLayout.getVerticalOffsetForLineNumber(lineNumber, includeViewZones);
	}
	public getVerticalOffsetAfterLineNumber(lineNumber: number, includeViewZones: boolean = false): number {
		consoleObservableLogger.debug(`>>> Entering getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		return this._linesLayout.getVerticalOffsetAfterLineNumber(lineNumber, includeViewZones);
	}
	public getLineHeightForLineNumber(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineHeightForLineNumber(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineHeightForLineNumber(lineNumber=${lineNumber})`);
		return this._linesLayout.getLineHeightForLineNumber(lineNumber);
	}
	public isAfterLines(verticalOffset: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isAfterLines(verticalOffset=${verticalOffset})`);
		consoleObservableLogger.debug(`<<< Exiting isAfterLines(verticalOffset=${verticalOffset})`);
		return this._linesLayout.isAfterLines(verticalOffset);
	}
	public isInTopPadding(verticalOffset: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isInTopPadding(verticalOffset=${verticalOffset})`);
		consoleObservableLogger.debug(`<<< Exiting isInTopPadding(verticalOffset=${verticalOffset})`);
		return this._linesLayout.isInTopPadding(verticalOffset);
	}
	public isInBottomPadding(verticalOffset: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isInBottomPadding(verticalOffset=${verticalOffset})`);
		consoleObservableLogger.debug(`<<< Exiting isInBottomPadding(verticalOffset=${verticalOffset})`);
		return this._linesLayout.isInBottomPadding(verticalOffset);
	}

	public getLineNumberAtVerticalOffset(verticalOffset: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineNumberAtVerticalOffset(verticalOffset=${verticalOffset})`);
		consoleObservableLogger.debug(`<<< Exiting getLineNumberAtVerticalOffset(verticalOffset=${verticalOffset})`);
		return this._linesLayout.getLineNumberAtOrAfterVerticalOffset(verticalOffset);
	}

	public getWhitespaceAtVerticalOffset(verticalOffset: number): IViewWhitespaceViewportData | null {
		consoleObservableLogger.debug(`>>> Entering getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset})`);
		consoleObservableLogger.debug(`<<< Exiting getWhitespaceAtVerticalOffset(verticalOffset=${verticalOffset})`);
		return this._linesLayout.getWhitespaceAtVerticalOffset(verticalOffset);
	}
	public getLinesViewportData(): IPartialViewLinesViewportData {
		consoleObservableLogger.debug('>>> Entering getLinesViewportData()');
		const visibleBox = this.getCurrentViewport();
		consoleObservableLogger.debug(`getLinesViewportData(): visibleBox → ${visibleBox}`);
		return this._linesLayout.getLinesViewportData(visibleBox.top, visibleBox.top + visibleBox.height);
	}
	public getLinesViewportDataAtScrollTop(scrollTop: number): IPartialViewLinesViewportData {
		// do some minimal validations on scrollTop
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getLinesViewportDataAtScrollTop(scrollTop=${scrollTop}): scrollDimensions → ${scrollDimensions}`);
		if (scrollTop + scrollDimensions.height > scrollDimensions.scrollHeight) {
			consoleObservableLogger.debug(`>>> Entering getLinesViewportDataAtScrollTop(scrollTop=${scrollTop})`);
			consoleObservableLogger.debug(`<<< Exiting getLinesViewportDataAtScrollTop(scrollTop=${scrollTop})`);
			scrollTop = scrollDimensions.scrollHeight - scrollDimensions.height;
		}
		if (scrollTop < 0) {
			scrollTop = 0;
		}
		consoleObservableLogger.debug(`getLinesViewportDataAtScrollTop(scrollTop=${scrollTop}): scrollTop → ${scrollTop}`);
		return this._linesLayout.getLinesViewportData(scrollTop, scrollTop + scrollDimensions.height);
	}
	public getWhitespaceViewportData(): IViewWhitespaceViewportData[] {
		consoleObservableLogger.debug('>>> Entering getWhitespaceViewportData()');
		const visibleBox = this.getCurrentViewport();
		consoleObservableLogger.debug(`getWhitespaceViewportData(): visibleBox → ${visibleBox}`);
		return this._linesLayout.getWhitespaceViewportData(visibleBox.top, visibleBox.top + visibleBox.height);
	}
	public getWhitespaces(): IEditorWhitespace[] {
		consoleObservableLogger.debug('>>> Entering getWhitespaces()');
		consoleObservableLogger.debug('<<< Exiting getWhitespaces()');
		return this._linesLayout.getWhitespaces();
	}

	// ----

	public getContentWidth(): number {
		consoleObservableLogger.debug('>>> Entering getContentWidth()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getContentWidth(): scrollDimensions → ${scrollDimensions}`);
		consoleObservableLogger.debug('<<< Exiting getContentWidth()');
		return scrollDimensions.contentWidth;
	}
	public getScrollWidth(): number {
		consoleObservableLogger.debug('>>> Entering getScrollWidth()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getScrollWidth(): scrollDimensions → ${scrollDimensions}`);
		consoleObservableLogger.debug('<<< Exiting getScrollWidth()');
		return scrollDimensions.scrollWidth;
	}
	public getContentHeight(): number {
		consoleObservableLogger.debug('>>> Entering getContentHeight()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getContentHeight(): scrollDimensions → ${scrollDimensions}`);
		consoleObservableLogger.debug('<<< Exiting getContentHeight()');
		return scrollDimensions.contentHeight;
	}
	public getScrollHeight(): number {
		consoleObservableLogger.debug('>>> Entering getScrollHeight()');
		const scrollDimensions = this._scrollable.getScrollDimensions();
		consoleObservableLogger.debug(`getScrollHeight(): scrollDimensions → ${scrollDimensions}`);
		consoleObservableLogger.debug('<<< Exiting getScrollHeight()');
		return scrollDimensions.scrollHeight;
	}

	public getCurrentScrollLeft(): number {
		consoleObservableLogger.debug('>>> Entering getCurrentScrollLeft()');
		const currentScrollPosition = this._scrollable.getCurrentScrollPosition();
		consoleObservableLogger.debug(`getCurrentScrollLeft(): currentScrollPosition → ${currentScrollPosition}`);
		consoleObservableLogger.debug('<<< Exiting getCurrentScrollLeft()');
		return currentScrollPosition.scrollLeft;
	}
	public getCurrentScrollTop(): number {
		consoleObservableLogger.debug('>>> Entering getCurrentScrollTop()');
		const currentScrollPosition = this._scrollable.getCurrentScrollPosition();
		consoleObservableLogger.debug(`getCurrentScrollTop(): currentScrollPosition → ${currentScrollPosition}`);
		consoleObservableLogger.debug('<<< Exiting getCurrentScrollTop()');
		return currentScrollPosition.scrollTop;
	}

	public validateScrollPosition(scrollPosition: INewScrollPosition): IScrollPosition {
		return this._scrollable.validateScrollPosition(scrollPosition);
	}

	public setScrollPosition(position: INewScrollPosition, type: ScrollType): void {
		if (type === ScrollType.Immediate) {
			consoleObservableLogger.debug(`>>> Entering setScrollPosition(position=${position},type=${type})`);
			consoleObservableLogger.debug(`<<< Exiting setScrollPosition(position=${position},type=${type})`);
			this._scrollable.setScrollPositionNow(position);
		} else {
			this._scrollable.setScrollPositionSmooth(position);
		}
	}

	public hasPendingScrollAnimation(): boolean {
		return this._scrollable.hasPendingScrollAnimation();
	}

	public deltaScrollNow(deltaScrollLeft: number, deltaScrollTop: number): void {
		consoleObservableLogger.debug(`>>> Entering deltaScrollNow(deltaScrollLeft=${deltaScrollLeft},deltaScrollTop=${deltaScrollTop})`);
		const currentScrollPosition = this._scrollable.getCurrentScrollPosition();
		this._scrollable.setScrollPositionNow({
			scrollLeft: currentScrollPosition.scrollLeft + deltaScrollLeft,
			scrollTop: currentScrollPosition.scrollTop + deltaScrollTop
		});
		consoleObservableLogger.debug(`<<< Exiting deltaScrollNow(deltaScrollLeft=${deltaScrollLeft},deltaScrollTop=${deltaScrollTop})`);
	}
}
