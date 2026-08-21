consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Position } from '../../common/core/position.js';
import { Range } from '../../common/core/range.js';
import { ViewportData } from '../../common/viewLayout/viewLinesViewportData.js';
import { IViewLayout } from '../../common/viewModel.js';
import { ViewModelDecoration } from '../../common/viewModel/viewModelDecoration.js';

export interface IViewLines {
	linesVisibleRangesForRange(range: Range, includeNewLines: boolean): LineVisibleRanges[] | null;
	visibleRangeForPosition(position: Position): HorizontalPosition | null;
}

export abstract class RestrictedRenderingContext {
	_restrictedRenderingContextBrand: void = undefined;

	public readonly viewportData: ViewportData;

	public readonly scrollWidth: number;
	public readonly scrollHeight: number;

	public readonly visibleRange: Range;
	public readonly bigNumbersDelta: number;

	public readonly scrollTop: number;
	public readonly scrollLeft: number;

	public readonly viewportWidth: number;
	public readonly viewportHeight: number;

	private readonly _viewLayout: IViewLayout;

	constructor(viewLayout: IViewLayout, viewportData: ViewportData) {
		consoleObservableLogger.debug(`>>> Entering constructor(viewLayout=${viewLayout},viewportData=${viewportData})`);
		this._viewLayout = viewLayout;
		this.viewportData = viewportData;

		consoleObservableLogger.debug(`constructor(viewLayout=${viewLayout},viewportData=${viewportData}): this._viewLayout → ${this._viewLayout}`);
		this.scrollWidth = this._viewLayout.getScrollWidth();
		this.scrollHeight = this._viewLayout.getScrollHeight();

		this.visibleRange = this.viewportData.visibleRange;
		consoleObservableLogger.debug(`constructor(viewLayout=${viewLayout},viewportData=${viewportData}): this.viewportData → ${this.viewportData}`);
		this.bigNumbersDelta = this.viewportData.bigNumbersDelta;

		const vInfo = this._viewLayout.getCurrentViewport();
		consoleObservableLogger.debug(`constructor(viewLayout=${viewLayout},viewportData=${viewportData}): vInfo → ${vInfo}`);
		this.scrollTop = vInfo.top;
		this.scrollLeft = vInfo.left;
		consoleObservableLogger.debug(`constructor(viewLayout=${viewLayout},viewportData=${viewportData}): this.visibleRange → ${this.visibleRange}`);
		this.viewportWidth = vInfo.width;
		this.viewportHeight = vInfo.height;
		consoleObservableLogger.debug(`constructor(viewLayout=${viewLayout},viewportData=${viewportData}): this.viewportHeight → ${this.viewportHeight}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(outsideRenderedLine=${outsideRenderedLine},left=${left})`);
	}

	public getScrolledTopFromAbsoluteTop(absoluteTop: number): number {
		consoleObservableLogger.debug(`>>> Entering getScrolledTopFromAbsoluteTop(absoluteTop=${absoluteTop})`);
		consoleObservableLogger.debug(`<<< Exiting getScrolledTopFromAbsoluteTop(absoluteTop=${absoluteTop})`);
		return absoluteTop - this.scrollTop;
	}

	public getVerticalOffsetForLineNumber(lineNumber: number, includeViewZones?: boolean): number {
		consoleObservableLogger.debug(`>>> Entering getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetForLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		return this._viewLayout.getVerticalOffsetForLineNumber(lineNumber, includeViewZones);
	}

	public getVerticalOffsetAfterLineNumber(lineNumber: number, includeViewZones?: boolean): number {
		consoleObservableLogger.debug(`>>> Entering getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		consoleObservableLogger.debug(`<<< Exiting getVerticalOffsetAfterLineNumber(lineNumber=${lineNumber},includeViewZones=${includeViewZones})`);
		return this._viewLayout.getVerticalOffsetAfterLineNumber(lineNumber, includeViewZones);
	}

	public getLineHeightForLineNumber(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineHeightForLineNumber(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineHeightForLineNumber(lineNumber=${lineNumber})`);
		return this._viewLayout.getLineHeightForLineNumber(lineNumber);
	}

	public getDecorationsInViewport(): ViewModelDecoration[] {
		consoleObservableLogger.debug('>>> Entering getDecorationsInViewport()');
		consoleObservableLogger.debug('<<< Exiting getDecorationsInViewport()');
		return this.viewportData.getDecorationsInViewport();
	}

}

export class RenderingContext extends RestrictedRenderingContext {
	_renderingContextBrand: void = undefined;

	private readonly _viewLines: IViewLines;
	private readonly _viewLinesGpu?: IViewLines;

	constructor(viewLayout: IViewLayout, viewportData: ViewportData, viewLines: IViewLines, viewLinesGpu?: IViewLines) {
		super(viewLayout, viewportData);
		consoleObservableLogger.debug(`>>> Entering constructor(viewLayout=${viewLayout},viewportData=${viewportData},viewLines=${viewLines},viewLinesGpu=${viewLinesGpu})`);
		this._viewLines = viewLines;
		this._viewLinesGpu = viewLinesGpu;
		consoleObservableLogger.debug(`constructor(viewLayout=${viewLayout},viewportData=${viewportData},viewLines=${viewLines},viewLinesGpu=${viewLinesGpu}): this._viewLinesGpu → ${this._viewLinesGpu}`);
	}

	public linesVisibleRangesForRange(range: Range, includeNewLines: boolean): LineVisibleRanges[] | null {
		const domRanges = this._viewLines.linesVisibleRangesForRange(range, includeNewLines);
		consoleObservableLogger.debug(`linesVisibleRangesForRange(range=${range},includeNewLines=${includeNewLines}): domRanges → ${domRanges}`);
		if (!this._viewLinesGpu) {
			consoleObservableLogger.debug(`>>> Entering linesVisibleRangesForRange(range=${range},includeNewLines=${includeNewLines})`);
			consoleObservableLogger.debug(`<<< Exiting linesVisibleRangesForRange(range=${range},includeNewLines=${includeNewLines})`);
			return domRanges;
		}
		const gpuRanges = this._viewLinesGpu.linesVisibleRangesForRange(range, includeNewLines);
		consoleObservableLogger.debug(`linesVisibleRangesForRange(range=${range},includeNewLines=${includeNewLines}): gpuRanges → ${gpuRanges}`);
		if (!domRanges) {
			return gpuRanges;
		}
		if (!gpuRanges) {
			return domRanges;
		}
		return domRanges.concat(gpuRanges).sort((a, b) => a.lineNumber - b.lineNumber);
	}

	public visibleRangeForPosition(position: Position): HorizontalPosition | null {
		consoleObservableLogger.debug(`>>> Entering visibleRangeForPosition(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting visibleRangeForPosition(position=${position})`);
		return this._viewLines.visibleRangeForPosition(position) ?? this._viewLinesGpu?.visibleRangeForPosition(position) ?? null;
	}
}

export class LineVisibleRanges {
	/**
	 * Returns the element with the smallest `lineNumber`.
	 */
	public static firstLine(ranges: LineVisibleRanges[] | null): LineVisibleRanges | null {
		if (!ranges) {
			consoleObservableLogger.debug(`>>> Entering firstLine(ranges=${ranges})`);
			return null;
		}
		let result: LineVisibleRanges | null = null;
		for (const range of ranges) {
			if (!result || range.lineNumber < result.lineNumber) {
				result = range;
			}
		}
		return result;
	}

	/**
	 * Returns the element with the largest `lineNumber`.
	 */
	public static lastLine(ranges: LineVisibleRanges[] | null): LineVisibleRanges | null {
		if (!ranges) {
			consoleObservableLogger.debug(`>>> Entering lastLine(ranges=${ranges})`);
			return null;
		}
		let result: LineVisibleRanges | null = null;
		for (const range of ranges) {
			if (!result || range.lineNumber > result.lineNumber) {
				result = range;
			}
		}
		return result;
	}

	constructor(
		public readonly outsideRenderedLine: boolean,
		public readonly lineNumber: number,
		public readonly ranges: HorizontalRange[],
		/**
		 * Indicates if the requested range does not end in this line, but continues on the next line.
		 */
		public readonly continuesOnNextLine: boolean,
	) { }
}

export class HorizontalRange {
	_horizontalRangeBrand: void = undefined;

	public left: number;
	public width: number;

	public static from(ranges: FloatHorizontalRange[]): HorizontalRange[] {
		const result = new Array(ranges.length);
		for (let i = 0, len = ranges.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering from(ranges=${ranges})`);
			const range = ranges[i];
			result[i] = new HorizontalRange(range.left, range.width);
		}
		return result;
	}

	constructor(left: number, width: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(left=${left},width=${width})`);
		this.left = Math.round(left);
		this.width = Math.round(width);
	}

	public toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `[${this.left},${this.width}]`;
	}
}

export class FloatHorizontalRange {
	_floatHorizontalRangeBrand: void = undefined;

	public left: number;
	public width: number;

	constructor(left: number, width: number) {
		this.left = left;
		this.width = width;
		consoleObservableLogger.debug(`constructor(left=${left},width=${width}): this.width → ${this.width}`);
	}

	public toString(): string {
		return `[${this.left},${this.width}]`;
	}

	public static compare(a: FloatHorizontalRange, b: FloatHorizontalRange): number {
		consoleObservableLogger.debug(`>>> Entering compare(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting compare(a=${a},b=${b})`);
		return a.left - b.left;
	}
}

export class HorizontalPosition {
	public outsideRenderedLine: boolean;
	/**
	 * Math.round(this.originalLeft)
	 */
	public left: number;
	public originalLeft: number;

	constructor(outsideRenderedLine: boolean, left: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(outsideRenderedLine=${outsideRenderedLine},left=${left})`);
		this.outsideRenderedLine = outsideRenderedLine;
		consoleObservableLogger.debug(`>>> Entering constructor(outsideRenderedLine=${outsideRenderedLine},ranges=${ranges})`);
		this.originalLeft = left;
		this.left = Math.round(this.originalLeft);
	}
}

export class VisibleRanges {
	constructor(
		public readonly outsideRenderedLine: boolean,
		public readonly ranges: FloatHorizontalRange[]
	) {
	consoleObservableLogger.debug(`constructor(outsideRenderedLine=${outsideRenderedLine},left=${left}): this.originalLeft → ${this.originalLeft}`);
	}
}
