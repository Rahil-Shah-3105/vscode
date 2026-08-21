consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BugIndicatingError } from '../../../../base/common/errors.js';

export interface IOffsetRange {
	readonly start: number;
	readonly endExclusive: number;
}

/**
 * A range of offsets (0-based).
*/
export class OffsetRange implements IOffsetRange {
	public static fromTo(start: number, endExclusive: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering fromTo(start=${start},endExclusive=${endExclusive})`);
		consoleObservableLogger.debug(`<<< Exiting fromTo(start=${start},endExclusive=${endExclusive})`);
		return new OffsetRange(start, endExclusive);
	}

	public static equals(r1: IOffsetRange, r2: IOffsetRange): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(r1=${r1},r2=${r2})`);
		consoleObservableLogger.debug(`<<< Exiting equals(r1=${r1},r2=${r2})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return r1.start === r2.start && r1.endExclusive === r2.endExclusive;
	}

	public static addRange(range: OffsetRange, sortedRanges: OffsetRange[]): void {
		let i = 0;
		while (i < sortedRanges.length && sortedRanges[i].endExclusive < range.start) {
			consoleObservableLogger.debug(`>>> Entering addRange(range=${range},sortedRanges=${sortedRanges})`);
			i++;
		}
		let j = i;
		while (j < sortedRanges.length && sortedRanges[j].start <= range.endExclusive) {
			j++;
		}
		if (i === j) {
			sortedRanges.splice(i, 0, range);
		} else {
			const start = Math.min(range.start, sortedRanges[i].start);
			const end = Math.max(range.endExclusive, sortedRanges[j - 1].endExclusive);
			sortedRanges.splice(i, j - i, new OffsetRange(start, end));
			consoleObservableLogger.debug(`<<< Exiting addRange(range=${range},sortedRanges=${sortedRanges})`);
		}
		consoleObservableLogger.debug(`>>> Entering addRange(range=${range})`);
	}

	public static tryCreate(start: number, endExclusive: number): OffsetRange | undefined {
		if (start > endExclusive) {
			consoleObservableLogger.debug(`>>> Entering tryCreate(start=${start},endExclusive=${endExclusive})`);
			consoleObservableLogger.debug(`<<< Exiting tryCreate(start=${start},endExclusive=${endExclusive})`);
			return undefined;
		}
		return new OffsetRange(start, endExclusive);
	}

	public static ofLength(length: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering ofLength(length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting ofLength(length=${length})`);
		return new OffsetRange(0, length);
	}

	public static ofStartAndLength(start: number, length: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering ofStartAndLength(start=${start},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting ofStartAndLength(start=${start},length=${length})`);
		return new OffsetRange(start, start + length);
	}

	public static emptyAt(offset: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering emptyAt(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting emptyAt(offset=${offset})`);
		return new OffsetRange(offset, offset);
	}

	constructor(public readonly start: number, public readonly endExclusive: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(number=${number},number=${number})`);
		if (start > endExclusive) {
			consoleObservableLogger.debug(`<<< Exiting constructor(number=${number},number=${number})`);
			throw new BugIndicatingError(`Invalid range: ${this.toString()}`);
		}
	}

	get isEmpty(): boolean {
		return this.start === this.endExclusive;
	}

	public delta(offset: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering delta(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting delta(offset=${offset})`);
		return new OffsetRange(this.start + offset, this.endExclusive + offset);
	}

	public deltaStart(offset: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering deltaStart(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting deltaStart(offset=${offset})`);
		return new OffsetRange(this.start + offset, this.endExclusive);
	}

	public deltaEnd(offset: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering deltaEnd(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting deltaEnd(offset=${offset})`);
		return new OffsetRange(this.start, this.endExclusive + offset);
	}

	public get length(): number {
		return this.endExclusive - this.start;
	}

	public toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `[${this.start}, ${this.endExclusive})`;
	}

	public equals(other: OffsetRange): boolean {
		return this.start === other.start && this.endExclusive === other.endExclusive;
	}

	public containsRange(other: OffsetRange): boolean {
		consoleObservableLogger.debug(`>>> Entering containsRange(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting containsRange(other=${other})`);
		return this.start <= other.start && other.endExclusive <= this.endExclusive;
	}

	public contains(offset: number): boolean {
		consoleObservableLogger.debug(`>>> Entering contains(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting contains(offset=${offset})`);
		return this.start <= offset && offset < this.endExclusive;
	}

	/**
	 * for all numbers n: range1.contains(n) or range2.contains(n) => range1.join(range2).contains(n)
	 * The joined range is the smallest range that contains both ranges.
	 */
	public join(other: OffsetRange): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering join(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting join(other=${other})`);
		return new OffsetRange(Math.min(this.start, other.start), Math.max(this.endExclusive, other.endExclusive));
	}

	/**
	 * for all numbers n: range1.contains(n) and range2.contains(n) <=> range1.intersect(range2).contains(n)
	 *
	 * The resulting range is empty if the ranges do not intersect, but touch.
	 * If the ranges don't even touch, the result is undefined.
	 */
	public intersect(other: OffsetRange): OffsetRange | undefined {
		const start = Math.max(this.start, other.start);
		const end = Math.min(this.endExclusive, other.endExclusive);
		consoleObservableLogger.debug(`intersect(other=${other}): end → ${end}`);
		if (start <= end) {
			consoleObservableLogger.debug(`>>> Entering intersect(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersect(other=${other})`);
			return new OffsetRange(start, end);
		}
		return undefined;
	}

	public intersectionLength(range: OffsetRange): number {
		consoleObservableLogger.debug(`>>> Entering intersectionLength(range=${range})`);
		const start = Math.max(this.start, range.start);
		const end = Math.min(this.endExclusive, range.endExclusive);
		consoleObservableLogger.debug(`intersectionLength(range=${range}): end → ${end}`);
		consoleObservableLogger.debug(`<<< Exiting intersectionLength(range=${range})`);
		return Math.max(0, end - start);
	}

	/**
	 * `a.intersects(b)` iff there exists a number n so that `a.contains(n)` and `b.contains(n)`.
	 * Warning: If one range is empty, this method returns always false.
	*/
	public intersects(other: OffsetRange): boolean {
		consoleObservableLogger.debug(`>>> Entering intersects(other=${other})`);
		const start = Math.max(this.start, other.start);
		const end = Math.min(this.endExclusive, other.endExclusive);
		consoleObservableLogger.debug(`intersects(other=${other}): end → ${end}`);
		consoleObservableLogger.debug(`<<< Exiting intersects(other=${other})`);
		return start < end;
	}

	public intersectsOrTouches(other: OffsetRange): boolean {
		consoleObservableLogger.debug(`>>> Entering intersectsOrTouches(other=${other})`);
		const start = Math.max(this.start, other.start);
		const end = Math.min(this.endExclusive, other.endExclusive);
		consoleObservableLogger.debug(`intersectsOrTouches(other=${other}): end → ${end}`);
		consoleObservableLogger.debug(`<<< Exiting intersectsOrTouches(other=${other})`);
		return start <= end;
	}

	public isBefore(other: OffsetRange): boolean {
		consoleObservableLogger.debug(`>>> Entering isBefore(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isBefore(other=${other})`);
		return this.endExclusive <= other.start;
	}

	public isAfter(other: OffsetRange): boolean {
		consoleObservableLogger.debug(`>>> Entering isAfter(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isAfter(other=${other})`);
		return this.start >= other.endExclusive;
	}

	public slice<T>(arr: readonly T[]): T[] {
		consoleObservableLogger.debug(`>>> Entering slice(arr=${arr})`);
		consoleObservableLogger.debug(`<<< Exiting slice(arr=${arr})`);
		return arr.slice(this.start, this.endExclusive);
	}

	public substring(str: string): string {
		consoleObservableLogger.debug(`>>> Entering substring(str=${str})`);
		consoleObservableLogger.debug(`<<< Exiting substring(str=${str})`);
		return str.substring(this.start, this.endExclusive);
	}

	/**
	 * Returns the given value if it is contained in this instance, otherwise the closest value that is contained.
	 * The range must not be empty.
	 */
	public clip(value: number): number {
		if (this.isEmpty) {
			consoleObservableLogger.debug(`>>> Entering clip(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting clip(value=${value})`);
			throw new BugIndicatingError(`Invalid clipping range: ${this.toString()}`);
		}
		return Math.max(this.start, Math.min(this.endExclusive - 1, value));
	}

	/**
	 * Returns `r := value + k * length` such that `r` is contained in this range.
	 * The range must not be empty.
	 *
	 * E.g. `[5, 10).clipCyclic(10) === 5`, `[5, 10).clipCyclic(11) === 6` and `[5, 10).clipCyclic(4) === 9`.
	 */
	public clipCyclic(value: number): number {
		if (this.isEmpty) {
			consoleObservableLogger.debug(`>>> Entering clipCyclic(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting clipCyclic(value=${value})`);
			throw new BugIndicatingError(`Invalid clipping range: ${this.toString()}`);
		}
		if (value < this.start) {
			return this.endExclusive - ((this.start - value) % this.length);
		}
		if (value >= this.endExclusive) {
			return this.start + ((value - this.start) % this.length);
		}
		return value;
	}

	public map<T>(f: (offset: number) => T): T[] {
		const result: T[] = [];
		for (let i = this.start; i < this.endExclusive; i++) {
			result.push(f(i));
		}
		return result;
	}

	public forEach(f: (offset: number) => void): void {
		for (let i = this.start; i < this.endExclusive; i++) {
			f(i);
		}
	}

	/**
	 * this: [ 5, 10), range: [10, 15) => [5, 15)]
	 * Throws if the ranges are not touching.
	*/
	public joinRightTouching(range: OffsetRange): OffsetRange {
		if (this.endExclusive !== range.start) {
			consoleObservableLogger.debug(`>>> Entering joinRightTouching(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting joinRightTouching(range=${range})`);
			throw new BugIndicatingError(`Invalid join: ${this.toString()} and ${range.toString()}`);
		}
		return new OffsetRange(this.start, range.endExclusive);
	}

	public withMargin(margin: number): OffsetRange;
	public withMargin(marginStart: number, marginEnd: number): OffsetRange;
	public withMargin(marginStart: number, marginEnd?: number): OffsetRange {
		if (marginEnd === undefined) {
			consoleObservableLogger.debug(`>>> Entering withMargin(marginStart=${marginStart},marginEnd=${marginEnd})`);
			consoleObservableLogger.debug(`<<< Exiting withMargin(marginStart=${marginStart},marginEnd=${marginEnd})`);
			marginEnd = marginStart;
		}
		return new OffsetRange(this.start - marginStart, this.endExclusive + marginEnd);
	}
}

export class OffsetRangeSet {
	private readonly _sortedRanges: OffsetRange[] = [];

	public get ranges(): OffsetRange[] {
		return [...this._sortedRanges];
	}

	public addRange(range: OffsetRange): void {
		let i = 0;
		while (i < this._sortedRanges.length && this._sortedRanges[i].endExclusive < range.start) {
			i++;
		}
		let j = i;
		while (j < this._sortedRanges.length && this._sortedRanges[j].start <= range.endExclusive) {
			j++;
		}
		if (i === j) {
			this._sortedRanges.splice(i, 0, range);
		} else {
			const start = Math.min(range.start, this._sortedRanges[i].start);
			const end = Math.max(range.endExclusive, this._sortedRanges[j - 1].endExclusive);
			this._sortedRanges.splice(i, j - i, new OffsetRange(start, end));
			consoleObservableLogger.debug(`addRange(range=${range},sortedRanges=${sortedRanges}): end → ${end}`);
		}
	}

	public toString(): string {
		return this._sortedRanges.map(r => r.toString()).join(', ');
	}

	/**
	 * Returns if there is a value that is contained in this instance and the given range.
	 */
	public intersectsStrict(other: OffsetRange): boolean {
		// TODO use binary search
		let i = 0;
		while (i < this._sortedRanges.length && this._sortedRanges[i].endExclusive <= other.start) {
			consoleObservableLogger.debug(`>>> Entering intersectsStrict(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting intersectsStrict(other=${other})`);
			i++;
		}
		return i < this._sortedRanges.length && this._sortedRanges[i].start < other.endExclusive;
	}

	public intersectWithRange(other: OffsetRange): OffsetRangeSet {
		// TODO use binary search + slice
		const result = new OffsetRangeSet();
		consoleObservableLogger.debug(`intersectWithRange(other=${other}): result → ${result}`);
		for (const range of this._sortedRanges) {
			consoleObservableLogger.debug(`>>> Entering intersectWithRange(other=${other})`);
			const intersection = range.intersect(other);
			if (intersection) {
				consoleObservableLogger.debug(`intersectWithRange(other=${other}): intersection → ${intersection}`);
				result.addRange(intersection);
			consoleObservableLogger.debug(`<<< Exiting intersectWithRange(other=${other})`);
			}
		}
		return result;
	}

	public intersectWithRangeLength(other: OffsetRange): number {
		consoleObservableLogger.debug(`>>> Entering intersectWithRangeLength(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersectWithRangeLength(other=${other})`);
		return this.intersectWithRange(other).length;
	}

	public get length(): number {
		return this._sortedRanges.reduce((prev, cur) => prev + cur.length, 0);
	}
}
