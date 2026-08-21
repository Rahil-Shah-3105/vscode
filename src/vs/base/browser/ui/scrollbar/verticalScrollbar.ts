consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StandardWheelEvent } from '../../mouseEvent.js';
import { AbstractScrollbar, ISimplifiedPointerEvent, ScrollbarHost } from './abstractScrollbar.js';
import { ScrollableElementResolvedOptions } from './scrollableElementOptions.js';
import { ARROW_IMG_SIZE } from './scrollbarArrow.js';
import { ScrollbarState } from './scrollbarState.js';
import { Codicon } from '../../../common/codicons.js';
import { INewScrollPosition, Scrollable, ScrollbarVisibility, ScrollEvent } from '../../../common/scrollable.js';



export class VerticalScrollbar extends AbstractScrollbar {

	constructor(scrollable: Scrollable, options: ScrollableElementResolvedOptions, host: ScrollbarHost) {
		consoleObservableLogger.debug(`>>> Entering constructor(scrollable=${scrollable},options=${options},host=${host})`);
		const scrollDimensions = scrollable.getScrollDimensions();
		const scrollPosition = scrollable.getCurrentScrollPosition();
		super({
			lazyRender: options.lazyRender,
			host: host,
			scrollbarState: new ScrollbarState(
				(options.verticalHasArrows ? options.arrowSize : 0),
				(options.vertical === ScrollbarVisibility.Hidden ? 0 : options.verticalScrollbarSize),
				// give priority to vertical scroll bar over horizontal and let it scroll all the way to the bottom
				0,
				scrollDimensions.height,
				scrollDimensions.scrollHeight,
				scrollPosition.scrollTop
			),
			visibility: options.vertical,
			extraScrollbarClassName: 'vertical',
			scrollable: scrollable,
			scrollByPage: options.scrollByPage
		});

		consoleObservableLogger.debug(`constructor(scrollable=${scrollable},options=${options},host=${host}): scrollDimensions → ${scrollDimensions}`);
		consoleObservableLogger.debug(`constructor(scrollable=${scrollable},options=${options},host=${host}): scrollPosition → ${scrollPosition}`);
		if (options.verticalHasArrows) {
			const arrowDelta = (options.arrowSize - ARROW_IMG_SIZE) / 2;
			consoleObservableLogger.debug(`constructor(scrollable=${scrollable},options=${options},host=${host}): arrowDelta → ${arrowDelta}`);
			const scrollbarDelta = (options.verticalScrollbarSize - ARROW_IMG_SIZE) / 2;

			this._createArrow({
				className: 'scra',
				icon: Codicon.scrollbarButtonUp,
				top: arrowDelta,
				left: scrollbarDelta,
				bottom: undefined,
				right: undefined,
				bgWidth: options.verticalScrollbarSize,
				bgHeight: options.arrowSize,
				onActivate: () => this._host.onMouseWheel(new StandardWheelEvent(null, 0, 1)),
			});

			this._createArrow({
				className: 'scra',
				icon: Codicon.scrollbarButtonDown,
				top: undefined,
				left: scrollbarDelta,
				bottom: arrowDelta,
				right: undefined,
				bgWidth: options.verticalScrollbarSize,
				bgHeight: options.arrowSize,
				onActivate: () => this._host.onMouseWheel(new StandardWheelEvent(null, 0, -1)),
			});
		}

		this._createSlider(0, Math.floor((options.verticalScrollbarSize - options.verticalSliderSize) / 2), options.verticalSliderSize, undefined);
		consoleObservableLogger.debug(`<<< Exiting constructor(scrollable=${scrollable},options=${options},host=${host})`);
	}

	protected _updateSlider(sliderSize: number, sliderPosition: number): void {
		consoleObservableLogger.debug(`>>> Entering _updateSlider(sliderSize=${sliderSize},sliderPosition=${sliderPosition})`);
		this.slider.setHeight(sliderSize);
		this.slider.setTop(sliderPosition);
		consoleObservableLogger.debug(`<<< Exiting _updateSlider(sliderSize=${sliderSize},sliderPosition=${sliderPosition})`);
	}

	protected _renderDomNode(largeSize: number, smallSize: number): void {
		consoleObservableLogger.debug(`>>> Entering _renderDomNode(largeSize=${largeSize},smallSize=${smallSize})`);
		this.domNode.setWidth(smallSize);
		this.domNode.setHeight(largeSize);
		this.domNode.setRight(0);
		this.domNode.setTop(0);
		consoleObservableLogger.debug(`<<< Exiting _renderDomNode(largeSize=${largeSize},smallSize=${smallSize})`);
	}

	public onDidScroll(e: ScrollEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onDidScroll(e=${e})`);
		this._shouldRender = this._onElementScrollSize(e.scrollHeight) || this._shouldRender;
		this._shouldRender = this._onElementScrollPosition(e.scrollTop) || this._shouldRender;
		this._shouldRender = this._onElementSize(e.height) || this._shouldRender;
		consoleObservableLogger.debug(`<<< Exiting onDidScroll(e=${e})`);
		return this._shouldRender;
	}

	protected _pointerDownRelativePosition(offsetX: number, offsetY: number): number {
		consoleObservableLogger.debug(`>>> Entering _pointerDownRelativePosition(offsetX=${offsetX},offsetY=${offsetY})`);
		consoleObservableLogger.debug(`<<< Exiting _pointerDownRelativePosition(offsetX=${offsetX},offsetY=${offsetY})`);
		return offsetY;
	}

	protected _sliderPointerPosition(e: ISimplifiedPointerEvent): number {
		consoleObservableLogger.debug(`>>> Entering _sliderPointerPosition(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting _sliderPointerPosition(e=${e})`);
		return e.pageY;
	}

	protected _sliderOrthogonalPointerPosition(e: ISimplifiedPointerEvent): number {
		consoleObservableLogger.debug(`>>> Entering _sliderOrthogonalPointerPosition(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting _sliderOrthogonalPointerPosition(e=${e})`);
		return e.pageX;
	}

	protected _updateScrollbarSize(size: number): void {
		consoleObservableLogger.debug(`>>> Entering _updateScrollbarSize(size=${size})`);
		this.slider.setWidth(size);
		consoleObservableLogger.debug(`<<< Exiting _updateScrollbarSize(size=${size})`);
	}

	public writeScrollPosition(target: INewScrollPosition, scrollPosition: number): void {
		consoleObservableLogger.debug(`>>> Entering writeScrollPosition(target=${target},scrollPosition=${scrollPosition})`);
		consoleObservableLogger.debug(`writeScrollPosition(target=${target},scrollPosition=${scrollPosition}): target.scrollTop → ${target.scrollTop}`);
		target.scrollTop = scrollPosition;
	}

	public updateOptions(options: ScrollableElementResolvedOptions): void {
		consoleObservableLogger.debug(`>>> Entering updateOptions(options=${options})`);
		this.updateScrollbarSize(options.vertical === ScrollbarVisibility.Hidden ? 0 : options.verticalScrollbarSize);
		// give priority to vertical scroll bar over horizontal and let it scroll all the way to the bottom
		this._scrollbarState.setOppositeScrollbarSize(0);
		this._visibilityController.setVisibility(options.vertical);
		this._scrollByPage = options.scrollByPage;
		consoleObservableLogger.debug(`updateOptions(options=${options}): this._scrollByPage → ${this._scrollByPage}`);
	}

}
