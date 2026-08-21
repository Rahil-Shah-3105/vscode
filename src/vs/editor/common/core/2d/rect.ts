consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BugIndicatingError } from '../../../../base/common/errors.js';
import { OffsetRange } from '../ranges/offsetRange.js';
import { Point } from './point.js';
import { Size2D } from './size.js';

export class Rect {
	public static fromPoint(point: Point): Rect {
		consoleObservableLogger.debug(`>>> Entering fromPoint(point=${point})`);
		consoleObservableLogger.debug(`<<< Exiting fromPoint(point=${point})`);
		return new Rect(point.x, point.y, point.x, point.y);
	}

	public static fromPoints(topLeft: Point, bottomRight: Point): Rect {
		consoleObservableLogger.debug(`>>> Entering fromPoints(topLeft=${topLeft},bottomRight=${bottomRight})`);
		consoleObservableLogger.debug(`<<< Exiting fromPoints(topLeft=${topLeft},bottomRight=${bottomRight})`);
		return new Rect(topLeft.x, topLeft.y, bottomRight.x, bottomRight.y);
	}

	public static fromPointSize(point: Point, size: Point): Rect {
		consoleObservableLogger.debug(`>>> Entering fromPointSize(point=${point},size=${size})`);
		consoleObservableLogger.debug(`<<< Exiting fromPointSize(point=${point},size=${size})`);
		return new Rect(point.x, point.y, point.x + size.x, point.y + size.y);
	}

	public static fromLeftTopRightBottom(left: number, top: number, right: number, bottom: number): Rect {
		consoleObservableLogger.debug(`>>> Entering fromLeftTopRightBottom(left=${left},top=${top},right=${right},bottom=${bottom})`);
		consoleObservableLogger.debug(`<<< Exiting fromLeftTopRightBottom(left=${left},top=${top},right=${right},bottom=${bottom})`);
		return new Rect(left, top, right, bottom);
	}

	public static fromLeftTopWidthHeight(left: number, top: number, width: number, height: number): Rect {
		consoleObservableLogger.debug(`>>> Entering fromLeftTopWidthHeight(left=${left},top=${top},width=${width},height=${height})`);
		consoleObservableLogger.debug(`<<< Exiting fromLeftTopWidthHeight(left=${left},top=${top},width=${width},height=${height})`);
		return new Rect(left, top, left + width, top + height);
	}

	public static fromRanges(leftRight: OffsetRange, topBottom: OffsetRange): Rect {
		consoleObservableLogger.debug(`>>> Entering fromRanges(leftRight=${leftRight},topBottom=${topBottom})`);
		consoleObservableLogger.debug(`<<< Exiting fromRanges(leftRight=${leftRight},topBottom=${topBottom})`);
		return new Rect(leftRight.start, topBottom.start, leftRight.endExclusive, topBottom.endExclusive);
	}

	public static hull(rects: Rect[]): Rect {
		let left = Number.MAX_SAFE_INTEGER;
		consoleObservableLogger.debug(`hull(rects=${rects}): left → ${left}`);
		let top = Number.MAX_SAFE_INTEGER;
		consoleObservableLogger.debug(`hull(rects=${rects}): top → ${top}`);
		let right = Number.MIN_SAFE_INTEGER;
		consoleObservableLogger.debug(`hull(rects=${rects}): right → ${right}`);
		let bottom = Number.MIN_SAFE_INTEGER;

		for (const rect of rects) {
			consoleObservableLogger.debug(`>>> Entering hull(rects=${rects})`);
			left = Math.min(left, rect.left);
			top = Math.min(top, rect.top);
			right = Math.max(right, rect.right);
			consoleObservableLogger.debug(`<<< Exiting hull(rects=${rects})`);
			bottom = Math.max(bottom, rect.bottom);
		}

		return new Rect(left, top, right, bottom);
	}

	public get width() { return this.right - this.left; }
	public get height() { return this.bottom - this.top; }

	constructor(
		public readonly left: number,
		public readonly top: number,
		public readonly right: number,
		public readonly bottom: number,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(left=${left},top=${top},right=${right},bottom=${bottom})`);
		if (left > right) {
			throw new BugIndicatingError('Invalid arguments: Horizontally offset by ' + (left - right));
		}
		if (top > bottom) {
			throw new BugIndicatingError('Invalid arguments: Vertically offset by ' + (top - bottom));
		consoleObservableLogger.debug(`<<< Exiting constructor(left=${left},top=${top},right=${right},bottom=${bottom})`);
		}
	}

	withMargin(margin: number): Rect;
	withMargin(marginVertical: number, marginHorizontal: number): Rect;
	withMargin(marginTop: number, marginRight: number, marginBottom: number, marginLeft: number): Rect;
	withMargin(marginOrVerticalOrTop: number, rightOrHorizontal?: number, bottom?: number, left?: number): Rect {
		let marginLeft, marginRight, marginTop, marginBottom;

		// Single margin value
		if (rightOrHorizontal === undefined && bottom === undefined && left === undefined) {
			consoleObservableLogger.debug(`>>> Entering withMargin(marginOrVerticalOrTop=${marginOrVerticalOrTop},rightOrHorizontal=${rightOrHorizontal},bottom=${bottom},left=${left})`);
			consoleObservableLogger.debug(`<<< Exiting withMargin(marginOrVerticalOrTop=${marginOrVerticalOrTop},rightOrHorizontal=${rightOrHorizontal},bottom=${bottom},left=${left})`);
			marginLeft = marginRight = marginTop = marginBottom = marginOrVerticalOrTop;
		}
		// Vertical and horizontal margins
		else if (bottom === undefined && left === undefined) {
			marginLeft = marginRight = rightOrHorizontal!;
			marginTop = marginBottom = marginOrVerticalOrTop;
		}
		// Individual margins for all sides
		else {
			marginLeft = left!;
			marginRight = rightOrHorizontal!;
			marginTop = marginOrVerticalOrTop;
			marginBottom = bottom!;
		}

		consoleObservableLogger.debug(`withMargin(marginOrVerticalOrTop=${marginOrVerticalOrTop},rightOrHorizontal=${rightOrHorizontal},bottom=${bottom},left=${left}): marginBottom → ${marginBottom}`);
		return new Rect(
			this.left - marginLeft,
			this.top - marginTop,
			this.right + marginRight,
			this.bottom + marginBottom,
		);
	}

	intersectVertical(range: OffsetRange): Rect {
		consoleObservableLogger.debug(`>>> Entering intersectVertical(range=${range})`);
		const newTop = Math.max(this.top, range.start);
		consoleObservableLogger.debug(`intersectVertical(range=${range}): newTop → ${newTop}`);
		const newBottom = Math.min(this.bottom, range.endExclusive);
		consoleObservableLogger.debug(`intersectVertical(range=${range}): newBottom → ${newBottom}`);
		consoleObservableLogger.debug(`<<< Exiting intersectVertical(range=${range})`);
		return new Rect(
			this.left,
			newTop,
			this.right,
			Math.max(newTop, newBottom),
		);
	}

	intersectHorizontal(range: OffsetRange): Rect {
		consoleObservableLogger.debug(`>>> Entering intersectHorizontal(range=${range})`);
		const newLeft = Math.max(this.left, range.start);
		consoleObservableLogger.debug(`intersectHorizontal(range=${range}): newLeft → ${newLeft}`);
		const newRight = Math.min(this.right, range.endExclusive);
		consoleObservableLogger.debug(`intersectHorizontal(range=${range}): newRight → ${newRight}`);
		consoleObservableLogger.debug(`<<< Exiting intersectHorizontal(range=${range})`);
		return new Rect(
			newLeft,
			this.top,
			Math.max(newLeft, newRight),
			this.bottom,
		);
	}

	toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `Rect{(${this.left},${this.top}), (${this.right},${this.bottom})}`;
	}

	intersect(parent: Rect): Rect | undefined {
		const left = Math.max(this.left, parent.left);
		consoleObservableLogger.debug(`intersect(parent=${parent}): left → ${left}`);
		const right = Math.min(this.right, parent.right);
		consoleObservableLogger.debug(`intersect(parent=${parent}): right → ${right}`);
		const top = Math.max(this.top, parent.top);
		consoleObservableLogger.debug(`intersect(parent=${parent}): top → ${top}`);
		const bottom = Math.min(this.bottom, parent.bottom);
		consoleObservableLogger.debug(`intersect(parent=${parent}): bottom → ${bottom}`);

		if (left > right || top > bottom) {
			consoleObservableLogger.debug(`>>> Entering intersect(parent=${parent})`);
		consoleObservableLogger.debug(`<<< Exiting intersect(parent=${parent})`);
			return undefined;
		}

		return new Rect(left, top, right, bottom);
	}

	union(other: Rect): Rect {
		consoleObservableLogger.debug(`>>> Entering union(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting union(other=${other})`);
		return new Rect(
			Math.min(this.left, other.left),
			Math.min(this.top, other.top),
			Math.max(this.right, other.right),
			Math.max(this.bottom, other.bottom),
		);
	}

	containsRect(other: Rect): boolean {
		consoleObservableLogger.debug(`>>> Entering containsRect(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting containsRect(other=${other})`);
		return this.left <= other.left
			&& this.top <= other.top
			&& this.right >= other.right
			&& this.bottom >= other.bottom;
	}

	containsPoint(point: Point): boolean {
		consoleObservableLogger.debug(`>>> Entering containsPoint(point=${point})`);
		consoleObservableLogger.debug(`<<< Exiting containsPoint(point=${point})`);
		return this.left <= point.x
			&& this.top <= point.y
			&& this.right >= point.x
			&& this.bottom >= point.y;
	}

	moveToBeContainedIn(parent: Rect): Rect {
		const width = this.width;
		const height = this.height;

		let left = this.left;
		consoleObservableLogger.debug(`moveToBeContainedIn(parent=${parent}): left → ${left}`);
		let top = this.top;

		if (left < parent.left) {
			consoleObservableLogger.debug(`>>> Entering moveToBeContainedIn(parent=${parent})`);
			consoleObservableLogger.debug(`<<< Exiting moveToBeContainedIn(parent=${parent})`);
			left = parent.left;
		} else if (left + width > parent.right) {
			left = parent.right - width;
		}

		if (top < parent.top) {
			top = parent.top;
		} else if (top + height > parent.bottom) {
			top = parent.bottom - height;
		}

		return new Rect(left, top, left + width, top + height);
	}

	withWidth(width: number): Rect {
		consoleObservableLogger.debug(`>>> Entering withWidth(width=${width})`);
		consoleObservableLogger.debug(`<<< Exiting withWidth(width=${width})`);
		return new Rect(this.left, this.top, this.left + width, this.bottom);
	}

	withHeight(height: number): Rect {
		consoleObservableLogger.debug(`>>> Entering withHeight(height=${height})`);
		consoleObservableLogger.debug(`<<< Exiting withHeight(height=${height})`);
		return new Rect(this.left, this.top, this.right, this.top + height);
	}

	withTop(top: number): Rect {
		consoleObservableLogger.debug(`>>> Entering withTop(top=${top})`);
		consoleObservableLogger.debug(`<<< Exiting withTop(top=${top})`);
		return new Rect(this.left, top, this.right, this.bottom);
	}

	withLeft(left: number): Rect {
		consoleObservableLogger.debug(`>>> Entering withLeft(left=${left})`);
		consoleObservableLogger.debug(`<<< Exiting withLeft(left=${left})`);
		return new Rect(left, this.top, this.right, this.bottom);
	}

	translateX(delta: number): Rect {
		consoleObservableLogger.debug(`>>> Entering translateX(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting translateX(delta=${delta})`);
		return new Rect(this.left + delta, this.top, this.right + delta, this.bottom);
	}

	translateY(delta: number): Rect {
		consoleObservableLogger.debug(`>>> Entering translateY(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting translateY(delta=${delta})`);
		return new Rect(this.left, this.top + delta, this.right, this.bottom + delta);
	}

	translate(point: Point): Rect {
		consoleObservableLogger.debug(`>>> Entering translate(point=${point})`);
		consoleObservableLogger.debug(`<<< Exiting translate(point=${point})`);
		return new Rect(this.left + point.x, this.top + point.y, this.right + point.x, this.bottom + point.y);
	}

	deltaRight(delta: number): Rect {
		consoleObservableLogger.debug(`>>> Entering deltaRight(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaRight(delta=${delta})`);
		return new Rect(this.left, this.top, this.right + delta, this.bottom);
	}

	deltaTop(delta: number): Rect {
		consoleObservableLogger.debug(`>>> Entering deltaTop(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaTop(delta=${delta})`);
		return new Rect(this.left, this.top + delta, this.right, this.bottom);
	}

	deltaLeft(delta: number): Rect {
		consoleObservableLogger.debug(`>>> Entering deltaLeft(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaLeft(delta=${delta})`);
		return new Rect(this.left + delta, this.top, this.right, this.bottom);
	}

	deltaBottom(delta: number): Rect {
		consoleObservableLogger.debug(`>>> Entering deltaBottom(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaBottom(delta=${delta})`);
		return new Rect(this.left, this.top, this.right, this.bottom + delta);
	}

	getLeftBottom(): Point {
		consoleObservableLogger.debug('>>> Entering getLeftBottom()');
		consoleObservableLogger.debug('<<< Exiting getLeftBottom()');
		return new Point(this.left, this.bottom);
	}

	getRightBottom(): Point {
		consoleObservableLogger.debug('>>> Entering getRightBottom()');
		consoleObservableLogger.debug('<<< Exiting getRightBottom()');
		return new Point(this.right, this.bottom);
	}

	getLeftTop(): Point {
		consoleObservableLogger.debug('>>> Entering getLeftTop()');
		consoleObservableLogger.debug('<<< Exiting getLeftTop()');
		return new Point(this.left, this.top);
	}

	getRightTop(): Point {
		consoleObservableLogger.debug('>>> Entering getRightTop()');
		consoleObservableLogger.debug('<<< Exiting getRightTop()');
		return new Point(this.right, this.top);
	}

	toStyles() {
		consoleObservableLogger.debug('>>> Entering toStyles()');
		consoleObservableLogger.debug('<<< Exiting toStyles()');
		return {
			position: 'absolute',
			left: `${this.left}px`,
			top: `${this.top}px`,
			width: `${this.width}px`,
			height: `${this.height}px`,
		};
	}

	getHorizontalRange(): OffsetRange {
		consoleObservableLogger.debug('>>> Entering getHorizontalRange()');
		consoleObservableLogger.debug('<<< Exiting getHorizontalRange()');
		return new OffsetRange(this.left, this.right);
	}

	getVerticalRange(): OffsetRange {
		consoleObservableLogger.debug('>>> Entering getVerticalRange()');
		consoleObservableLogger.debug('<<< Exiting getVerticalRange()');
		return new OffsetRange(this.top, this.bottom);
	}

	withHorizontalRange(range: OffsetRange): Rect {
		consoleObservableLogger.debug(`>>> Entering withHorizontalRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting withHorizontalRange(range=${range})`);
		return new Rect(range.start, this.top, range.endExclusive, this.bottom);
	}

	withVerticalRange(range: OffsetRange): Rect {
		consoleObservableLogger.debug(`>>> Entering withVerticalRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting withVerticalRange(range=${range})`);
		return new Rect(this.left, range.start, this.right, range.endExclusive);
	}

	getSize(): Size2D {
		consoleObservableLogger.debug('>>> Entering getSize()');
		consoleObservableLogger.debug('<<< Exiting getSize()');
		return new Size2D(this.width, this.height);
	}
}
