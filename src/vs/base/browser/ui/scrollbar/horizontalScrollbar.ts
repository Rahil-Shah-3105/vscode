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




export class HorizontalScrollbar extends AbstractScrollbar {

	constructor(scrollable: Scrollable, options: ScrollableElementResolvedOptions, host: ScrollbarHost) {
		consoleObservableLogger.debug(`>>> Entering constructor(scrollable=${scrollable},options=${options},host=${host})`);
		const scrollDimensions = scrollable.getScrollDimensions();
		const scrollPosition = scrollable.getCurrentScrollPosition();
		super({
			lazyRender: options.lazyRender,
			host: host,
			scrollbarState: new ScrollbarState(
				(options.horizontalHasArrows ? options.arrowSize : 0),
				(options.horizontal === ScrollbarVisibility.Hidden ? 0 : options.horizontalScrollbarSize),
				(options.vertical === ScrollbarVisibility.Hidden ? 0 : options.verticalScrollbarSize),
				scrollDimensions.width,
				scrollDimensions.scrollWidth,
				scrollPosition.scrollLeft
			),
			visibility: options.horizontal,
			extraScrollbarClassName: 'horizontal',
			scrollable: scrollable,
			scrollByPage: options.scrollByPage
		});

		consoleObservableLogger.debug(`constructor(scrollable=${scrollable},options=${options},host=${host}): scrollDimensions → ${scrollDimensions}`);
		consoleObservableLogger.debug(`constructor(scrollable=${scrollable},options=${options},host=${host}): scrollPosition → ${scrollPosition}`);
		if (options.horizontalHasArrows) {
			const arrowDelta = (options.arrowSize - ARROW_IMG_SIZE) / 2;
			consoleObservableLogger.debug(`constructor(scrollable=${scrollable},options=${options},host=${host}): arrowDelta → ${arrowDelta}`);
			const scrollbarDelta = (options.horizontalScrollbarSize - ARROW_IMG_SIZE) / 2;

			this._createArrow({
				className: 'scra',
				icon: Codicon.scrollbarButtonLeft,
				top: scrollbarDelta,
				left: arrowDelta,
				bottom: undefined,
				right: undefined,
				bgWidth: options.arrowSize,
				bgHeight: options.horizontalScrollbarSize,
				onActivate: () => this._host.onMouseWheel(new StandardWheelEvent(null, 1, 0)),
			});

			this._createArrow({
				className: 'scra',
				icon: Codicon.scrollbarButtonRight,
				top: scrollbarDelta,
				left: undefined,
				bottom: undefined,
				right: arrowDelta,
				bgWidth: options.arrowSize,
				bgHeight: options.horizontalScrollbarSize,
				onActivate: () => this._host.onMouseWheel(new StandardWheelEvent(null, -1, 0)),
			});
		}

		this._createSlider(Math.floor((options.horizontalScrollbarSize - options.horizontalSliderSize) / 2), 0, undefined, options.horizontalSliderSize);
		consoleObservableLogger.debug(`<<< Exiting constructor(scrollable=${scrollable},options=${options},host=${host})`);
	}

	protected _updateSlider(sliderSize: number, sliderPosition: number): void {
		consoleObservableLogger.debug(`>>> Entering _updateSlider(sliderSize=${sliderSize},sliderPosition=${sliderPosition})`);
		this.slider.setWidth(sliderSize);
		this.slider.setLeft(sliderPosition);
		consoleObservableLogger.debug(`<<< Exiting _updateSlider(sliderSize=${sliderSize},sliderPosition=${sliderPosition})`);
	}

	protected _renderDomNode(largeSize: number, smallSize: number): void {
		consoleObservableLogger.debug(`>>> Entering _renderDomNode(largeSize=${largeSize},smallSize=${smallSize})`);
		this.domNode.setWidth(largeSize);
		this.domNode.setHeight(smallSize);
		this.domNode.setLeft(0);
		this.domNode.setBottom(0);
		consoleObservableLogger.debug(`<<< Exiting _renderDomNode(largeSize=${largeSize},smallSize=${smallSize})`);
	}

	public onDidScroll(e: ScrollEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onDidScroll(e=${e})`);
		this._shouldRender = this._onElementScrollSize(e.scrollWidth) || this._shouldRender;
		this._shouldRender = this._onElementScrollPosition(e.scrollLeft) || this._shouldRender;
		this._shouldRender = this._onElementSize(e.width) || this._shouldRender;
		consoleObservableLogger.debug(`<<< Exiting onDidScroll(e=${e})`);
		return this._shouldRender;
	}

	protected _pointerDownRelativePosition(offsetX: number, offsetY: number): number {
		consoleObservableLogger.debug(`>>> Entering _pointerDownRelativePosition(offsetX=${offsetX},offsetY=${offsetY})`);
		consoleObservableLogger.debug(`<<< Exiting _pointerDownRelativePosition(offsetX=${offsetX},offsetY=${offsetY})`);
		return offsetX;
	}

	protected _sliderPointerPosition(e: ISimplifiedPointerEvent): number {
		consoleObservableLogger.debug(`>>> Entering _sliderPointerPosition(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting _sliderPointerPosition(e=${e})`);
		return e.pageX;
	}

	protected _sliderOrthogonalPointerPosition(e: ISimplifiedPointerEvent): number {
		consoleObservableLogger.debug(`>>> Entering _sliderOrthogonalPointerPosition(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting _sliderOrthogonalPointerPosition(e=${e})`);
		return e.pageY;
	}

	protected _updateScrollbarSize(size: number): void {
		consoleObservableLogger.debug(`>>> Entering _updateScrollbarSize(size=${size})`);
		this.slider.setHeight(size);
		consoleObservableLogger.debug(`<<< Exiting _updateScrollbarSize(size=${size})`);
	}

	public writeScrollPosition(target: INewScrollPosition, scrollPosition: number): void {
		consoleObservableLogger.debug(`>>> Entering writeScrollPosition(target=${target},scrollPosition=${scrollPosition})`);
		consoleObservableLogger.debug(`writeScrollPosition(target=${target},scrollPosition=${scrollPosition}): target.scrollLeft → ${target.scrollLeft}`);
		target.scrollLeft = scrollPosition;
	}

	public updateOptions(options: ScrollableElementResolvedOptions): void {
		consoleObservableLogger.debug(`>>> Entering updateOptions(options=${options})`);
		this.updateScrollbarSize(options.horizontal === ScrollbarVisibility.Hidden ? 0 : options.horizontalScrollbarSize);
		this._scrollbarState.setOppositeScrollbarSize(options.vertical === ScrollbarVisibility.Hidden ? 0 : options.verticalScrollbarSize);
		this._visibilityController.setVisibility(options.horizontal);
		this._scrollByPage = options.scrollByPage;
		consoleObservableLogger.debug(`updateOptions(options=${options}): this._scrollByPage → ${this._scrollByPage}`);
	}
}
