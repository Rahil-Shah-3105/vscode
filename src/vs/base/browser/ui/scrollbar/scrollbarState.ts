consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The minimal size of the slider (such that it can still be clickable) -- it is artificially enlarged.
 */
const MINIMUM_SLIDER_SIZE = 20;

export class ScrollbarState {

	/**
	 * For the vertical scrollbar: the width.
	 * For the horizontal scrollbar: the height.
	 */
	private _scrollbarSize: number;

	/**
	 * For the vertical scrollbar: the height of the pair horizontal scrollbar.
	 * For the horizontal scrollbar: the width of the pair vertical scrollbar.
	 */
	private _oppositeScrollbarSize: number;

	/**
	 * For the vertical scrollbar: the height of the scrollbar's arrows.
	 * For the horizontal scrollbar: the width of the scrollbar's arrows.
	 */
	private readonly _arrowSize: number;

	// --- variables
	/**
	 * For the vertical scrollbar: the viewport height.
	 * For the horizontal scrollbar: the viewport width.
	 */
	private _visibleSize: number;

	/**
	 * For the vertical scrollbar: the scroll height.
	 * For the horizontal scrollbar: the scroll width.
	 */
	private _scrollSize: number;

	/**
	 * For the vertical scrollbar: the scroll top.
	 * For the horizontal scrollbar: the scroll left.
	 */
	private _scrollPosition: number;

	// --- computed variables

	/**
	 * `visibleSize` - `oppositeScrollbarSize`
	 */
	private _computedAvailableSize: number;
	/**
	 * (`scrollSize` > 0 && `scrollSize` > `visibleSize`)
	 */
	private _computedIsNeeded: boolean;

	private _computedSliderSize: number;
	private _computedSliderRatio: number;
	private _computedSliderPosition: number;

	constructor(arrowSize: number, scrollbarSize: number, oppositeScrollbarSize: number, visibleSize: number, scrollSize: number, scrollPosition: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(arrowSize=${arrowSize},scrollbarSize=${scrollbarSize},oppositeScrollbarSize=${oppositeScrollbarSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition})`);
		this._scrollbarSize = Math.round(scrollbarSize);
		this._oppositeScrollbarSize = Math.round(oppositeScrollbarSize);
		this._arrowSize = Math.round(arrowSize);

		this._visibleSize = visibleSize;
		this._scrollSize = scrollSize;
		this._scrollPosition = scrollPosition;

		this._computedAvailableSize = 0;
		consoleObservableLogger.debug(`constructor(arrowSize=${arrowSize},scrollbarSize=${scrollbarSize},oppositeScrollbarSize=${oppositeScrollbarSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): this._visibleSize → ${this._visibleSize}`);
		this._computedIsNeeded = false;
		this._computedSliderSize = 0;
		consoleObservableLogger.debug(`constructor(arrowSize=${arrowSize},scrollbarSize=${scrollbarSize},oppositeScrollbarSize=${oppositeScrollbarSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): this._scrollSize → ${this._scrollSize}`);
		this._computedSliderRatio = 0;
		this._computedSliderPosition = 0;
		consoleObservableLogger.debug(`constructor(arrowSize=${arrowSize},scrollbarSize=${scrollbarSize},oppositeScrollbarSize=${oppositeScrollbarSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): this._scrollPosition → ${this._scrollPosition}`);

		this._refreshComputedValues();
		consoleObservableLogger.debug(`constructor(arrowSize=${arrowSize},scrollbarSize=${scrollbarSize},oppositeScrollbarSize=${oppositeScrollbarSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): this._computedAvailableSize → ${this._computedAvailableSize}`);
	}

	public clone(): ScrollbarState {
		consoleObservableLogger.debug('>>> Entering clone()');
		consoleObservableLogger.debug('<<< Exiting clone()');
		return new ScrollbarState(this._arrowSize, this._scrollbarSize, this._oppositeScrollbarSize, this._visibleSize, this._scrollSize, this._scrollPosition);
	}

	public setVisibleSize(visibleSize: number): boolean {
		const iVisibleSize = Math.round(visibleSize);
		consoleObservableLogger.debug(`setVisibleSize(visibleSize=${visibleSize}): iVisibleSize → ${iVisibleSize}`);
		if (this._visibleSize !== iVisibleSize) {
			consoleObservableLogger.debug(`>>> Entering setVisibleSize(visibleSize=${visibleSize})`);
			this._visibleSize = iVisibleSize;
			this._refreshComputedValues();
			consoleObservableLogger.debug(`setVisibleSize(visibleSize=${visibleSize}): this._visibleSize → ${this._visibleSize}`);
			return true;
		}
		return false;
	}

	public setScrollSize(scrollSize: number): boolean {
		const iScrollSize = Math.round(scrollSize);
		consoleObservableLogger.debug(`setScrollSize(scrollSize=${scrollSize}): iScrollSize → ${iScrollSize}`);
		if (this._scrollSize !== iScrollSize) {
			consoleObservableLogger.debug(`>>> Entering setScrollSize(scrollSize=${scrollSize})`);
			this._scrollSize = iScrollSize;
			this._refreshComputedValues();
			consoleObservableLogger.debug(`setScrollSize(scrollSize=${scrollSize}): this._scrollSize → ${this._scrollSize}`);
			return true;
		}
		return false;
	}

	public setScrollPosition(scrollPosition: number): boolean {
		const iScrollPosition = Math.round(scrollPosition);
		consoleObservableLogger.debug(`setScrollPosition(scrollPosition=${scrollPosition}): iScrollPosition → ${iScrollPosition}`);
		if (this._scrollPosition !== iScrollPosition) {
			consoleObservableLogger.debug(`>>> Entering setScrollPosition(scrollPosition=${scrollPosition})`);
			this._scrollPosition = iScrollPosition;
			this._refreshComputedValues();
			consoleObservableLogger.debug(`setScrollPosition(scrollPosition=${scrollPosition}): this._scrollPosition → ${this._scrollPosition}`);
			return true;
		}
		return false;
	}

	public setScrollbarSize(scrollbarSize: number): void {
		consoleObservableLogger.debug(`>>> Entering setScrollbarSize(scrollbarSize=${scrollbarSize})`);
		this._scrollbarSize = Math.round(scrollbarSize);
		consoleObservableLogger.debug(`<<< Exiting setScrollbarSize(scrollbarSize=${scrollbarSize})`);
	}

	public setOppositeScrollbarSize(oppositeScrollbarSize: number): void {
		consoleObservableLogger.debug(`>>> Entering setOppositeScrollbarSize(oppositeScrollbarSize=${oppositeScrollbarSize})`);
		this._oppositeScrollbarSize = Math.round(oppositeScrollbarSize);
		consoleObservableLogger.debug(`<<< Exiting setOppositeScrollbarSize(oppositeScrollbarSize=${oppositeScrollbarSize})`);
	}

	private static _computeValues(oppositeScrollbarSize: number, arrowSize: number, visibleSize: number, scrollSize: number, scrollPosition: number) {
		consoleObservableLogger.debug(`>>> Entering _computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition})`);
		const computedAvailableSize = Math.max(0, visibleSize - oppositeScrollbarSize);
		const computedRepresentableSize = Math.max(0, computedAvailableSize - 2 * arrowSize);
		consoleObservableLogger.debug(`_computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): computedAvailableSize → ${computedAvailableSize}`);
		consoleObservableLogger.debug(`_computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): computedRepresentableSize → ${computedRepresentableSize}`);
		const computedIsNeeded = (scrollSize > 0 && scrollSize > visibleSize);

		consoleObservableLogger.debug(`_computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): computedIsNeeded → ${computedIsNeeded}`);
		if (!computedIsNeeded) {
			// There is no need for a slider
			return {
				computedAvailableSize: Math.round(computedAvailableSize),
				computedIsNeeded: computedIsNeeded,
				computedSliderSize: Math.round(computedRepresentableSize),
				computedSliderRatio: 0,
				computedSliderPosition: 0,
			};
		}

		// We must artificially increase the size of the slider if needed, since the slider would be too small to grab with the mouse otherwise
		const computedSliderSize = Math.round(Math.max(MINIMUM_SLIDER_SIZE, Math.floor(visibleSize * computedRepresentableSize / scrollSize)));
		consoleObservableLogger.debug(`_computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): computedSliderSize → ${computedSliderSize}`);

		// The slider can move from 0 to `computedRepresentableSize` - `computedSliderSize`
		// in the same way `scrollPosition` can move from 0 to `scrollSize` - `visibleSize`.
		const computedSliderRatio = (computedRepresentableSize - computedSliderSize) / (scrollSize - visibleSize);
		consoleObservableLogger.debug(`_computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition}): computedSliderRatio → ${computedSliderRatio}`);
		const computedSliderPosition = (scrollPosition * computedSliderRatio);

		consoleObservableLogger.debug(`<<< Exiting _computeValues(oppositeScrollbarSize=${oppositeScrollbarSize},arrowSize=${arrowSize},visibleSize=${visibleSize},scrollSize=${scrollSize},scrollPosition=${scrollPosition})`);
		return {
			computedAvailableSize: Math.round(computedAvailableSize),
			computedIsNeeded: computedIsNeeded,
			computedSliderSize: Math.round(computedSliderSize),
			computedSliderRatio: computedSliderRatio,
			computedSliderPosition: Math.round(computedSliderPosition),
		};
	}

	private _refreshComputedValues(): void {
		consoleObservableLogger.debug('>>> Entering _refreshComputedValues()');
		const r = ScrollbarState._computeValues(this._oppositeScrollbarSize, this._arrowSize, this._visibleSize, this._scrollSize, this._scrollPosition);
		consoleObservableLogger.debug(`_refreshComputedValues(): r → ${r}`);
		this._computedAvailableSize = r.computedAvailableSize;
		this._computedIsNeeded = r.computedIsNeeded;
		this._computedSliderSize = r.computedSliderSize;
		consoleObservableLogger.debug(`_refreshComputedValues(): this._computedAvailableSize → ${this._computedAvailableSize}`);
		this._computedSliderRatio = r.computedSliderRatio;
		this._computedSliderPosition = r.computedSliderPosition;
		consoleObservableLogger.debug(`_refreshComputedValues(): this._computedIsNeeded → ${this._computedIsNeeded}`);
	}

	public getArrowSize(): number {
		consoleObservableLogger.debug('>>> Entering getArrowSize()');
		consoleObservableLogger.debug('<<< Exiting getArrowSize()');
		return this._arrowSize;
	}

	public getScrollPosition(): number {
		consoleObservableLogger.debug('>>> Entering getScrollPosition()');
		consoleObservableLogger.debug('<<< Exiting getScrollPosition()');
		return this._scrollPosition;
	}

	public getRectangleLargeSize(): number {
		consoleObservableLogger.debug('>>> Entering getRectangleLargeSize()');
		consoleObservableLogger.debug('<<< Exiting getRectangleLargeSize()');
		return this._computedAvailableSize;
	}

	public getRectangleSmallSize(): number {
		consoleObservableLogger.debug('>>> Entering getRectangleSmallSize()');
		consoleObservableLogger.debug('<<< Exiting getRectangleSmallSize()');
		return this._scrollbarSize;
	}

	public isNeeded(): boolean {
		consoleObservableLogger.debug('>>> Entering isNeeded()');
		consoleObservableLogger.debug('<<< Exiting isNeeded()');
		return this._computedIsNeeded;
	}

	public getSliderSize(): number {
		consoleObservableLogger.debug('>>> Entering getSliderSize()');
		consoleObservableLogger.debug('<<< Exiting getSliderSize()');
		return this._computedSliderSize;
	}

	public getSliderPosition(): number {
		consoleObservableLogger.debug('>>> Entering getSliderPosition()');
		consoleObservableLogger.debug('<<< Exiting getSliderPosition()');
		return this._computedSliderPosition;
	}

	/**
	 * Compute a desired `scrollPosition` such that `offset` ends up in the center of the slider.
	 * `offset` is based on the same coordinate system as the `sliderPosition`.
	 */
	public getDesiredScrollPositionFromOffset(offset: number): number {
		if (!this._computedIsNeeded) {
			consoleObservableLogger.debug(`>>> Entering getDesiredScrollPositionFromOffset(offset=${offset})`);
			// no need for a slider
			consoleObservableLogger.debug(`<<< Exiting getDesiredScrollPositionFromOffset(offset=${offset})`);
			return 0;
		}

		const desiredSliderPosition = offset - this._arrowSize - this._computedSliderSize / 2;
		return Math.round(desiredSliderPosition / this._computedSliderRatio);
	}

	/**
	 * Compute a desired `scrollPosition` from if offset is before or after the slider position.
	 * If offset is before slider, treat as a page up (or left).  If after, page down (or right).
	 * `offset` and `_computedSliderPosition` are based on the same coordinate system.
	 * `_visibleSize` corresponds to a "page" of lines in the returned coordinate system.
	 */
	public getDesiredScrollPositionFromOffsetPaged(offset: number): number {
		if (!this._computedIsNeeded) {
			consoleObservableLogger.debug(`>>> Entering getDesiredScrollPositionFromOffsetPaged(offset=${offset})`);
			// no need for a slider
			consoleObservableLogger.debug(`<<< Exiting getDesiredScrollPositionFromOffsetPaged(offset=${offset})`);
			return 0;
		}

		const correctedOffset = offset - this._arrowSize;  // compensate if has arrows
		let desiredScrollPosition = this._scrollPosition;
		if (correctedOffset < this._computedSliderPosition) {
			desiredScrollPosition -= this._visibleSize;  // page up/left
		} else {
			desiredScrollPosition += this._visibleSize;  // page down/right
		}
		return desiredScrollPosition;
	}

	/**
	 * Compute a desired `scrollPosition` such that the slider moves by `delta`.
	 */
	public getDesiredScrollPositionFromDelta(delta: number): number {
		if (!this._computedIsNeeded) {
			consoleObservableLogger.debug(`>>> Entering getDesiredScrollPositionFromDelta(delta=${delta})`);
			// no need for a slider
			consoleObservableLogger.debug(`<<< Exiting getDesiredScrollPositionFromDelta(delta=${delta})`);
			return 0;
		}

		const desiredSliderPosition = this._computedSliderPosition + delta;
		return Math.round(desiredSliderPosition / this._computedSliderRatio);
	}
}
