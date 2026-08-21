consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BugIndicatingError } from '../../../../base/common/errors.js';
import { OffsetRange } from './offsetRange.js';
import { IRange, Range } from '../range.js';
import { findFirstIdxMonotonousOrArrLen, findLastIdxMonotonous, findLastMonotonous } from '../../../../base/common/arraysFind.js';
import { Comparator, compareBy, numberComparator } from '../../../../base/common/arrays.js';

/**
 * A range of lines (1-based).
 */
export class LineRange {
	public static ofLength(startLineNumber: number, length: number): LineRange {
		consoleObservableLogger.debug(`>>> Entering ofLength(startLineNumber=${startLineNumber},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting ofLength(startLineNumber=${startLineNumber},length=${length})`);
		return new LineRange(startLineNumber, startLineNumber + length);
	}

	public static fromRange(range: IRange): LineRange {
		consoleObservableLogger.debug(`>>> Entering fromRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting fromRange(range=${range})`);
		return new LineRange(range.startLineNumber, range.endLineNumber);
	}

	public static fromRangeInclusive(range: IRange): LineRange {
		consoleObservableLogger.debug(`>>> Entering fromRangeInclusive(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting fromRangeInclusive(range=${range})`);
		return new LineRange(range.startLineNumber, range.endLineNumber + 1);
	}

	public static readonly compareByStart: Comparator<LineRange> = compareBy(l => l.startLineNumber, numberComparator);

	public static subtract(a: LineRange, b: LineRange | undefined): LineRange[] {
		if (!b) {
			consoleObservableLogger.debug(`>>> Entering subtract(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting subtract(a=${a},b=${b})`);
			return [a];
		}
		if (a.startLineNumber < b.startLineNumber && b.endLineNumberExclusive < a.endLineNumberExclusive) {
			return [
				new LineRange(a.startLineNumber, b.startLineNumber),
				new LineRange(b.endLineNumberExclusive, a.endLineNumberExclusive)
			];
		} else if (b.startLineNumber <= a.startLineNumber && a.endLineNumberExclusive <= b.endLineNumberExclusive) {
			return [];
		} else if (b.endLineNumberExclusive < a.endLineNumberExclusive) {
			return [new LineRange(Math.max(b.endLineNumberExclusive, a.startLineNumber), a.endLineNumberExclusive)];
		} else {
			return [new LineRange(a.startLineNumber, Math.min(b.startLineNumber, a.endLineNumberExclusive))];
		}
	}

	/**
	 * @param lineRanges An array of arrays of of sorted line ranges.
	 */
	public static joinMany(lineRanges: readonly (readonly LineRange[])[]): readonly LineRange[] {
		if (lineRanges.length === 0) {
			consoleObservableLogger.debug(`>>> Entering joinMany(lineRanges=${lineRanges})`);
			return [];
		}
		let result = new LineRangeSet(lineRanges[0].slice());
		for (let i = 1; i < lineRanges.length; i++) {
			result = result.getUnion(new LineRangeSet(lineRanges[i].slice()));
		}
		consoleObservableLogger.debug(`joinMany(lineRanges=${lineRanges}): result → ${result}`);
		return result.ranges;
	}

	public static join(lineRanges: LineRange[]): LineRange {
		if (lineRanges.length === 0) {
			consoleObservableLogger.debug(`>>> Entering join(lineRanges=${lineRanges})`);
			consoleObservableLogger.debug(`<<< Exiting join(lineRanges=${lineRanges})`);
			consoleObservableLogger.debug(`<<< Exiting join(other=${other})`);
			throw new BugIndicatingError('lineRanges cannot be empty');
		}
		let startLineNumber = lineRanges[0].startLineNumber;
		consoleObservableLogger.debug(`join(lineRanges=${lineRanges}): startLineNumber → ${startLineNumber}`);
		let endLineNumberExclusive = lineRanges[0].endLineNumberExclusive;
		consoleObservableLogger.debug(`join(lineRanges=${lineRanges}): endLineNumberExclusive → ${endLineNumberExclusive}`);
		for (let i = 1; i < lineRanges.length; i++) {
			startLineNumber = Math.min(startLineNumber, lineRanges[i].startLineNumber);
			endLineNumberExclusive = Math.max(endLineNumberExclusive, lineRanges[i].endLineNumberExclusive);
		}
		return new LineRange(startLineNumber, endLineNumberExclusive);
	}

	/**
	 * @internal
	 */
	public static deserialize(lineRange: ISerializedLineRange): LineRange {
		consoleObservableLogger.debug(`>>> Entering deserialize(lineRange=${lineRange})`);
		consoleObservableLogger.debug('>>> Entering serialize()');
		consoleObservableLogger.debug('<<< Exiting serialize()');
		consoleObservableLogger.debug(`<<< Exiting deserialize(lineRange=${lineRange})`);
		return new LineRange(lineRange[0], lineRange[1]);
	}

	/**
	 * The start line number.
	 */
	public readonly startLineNumber: number;

	/**
	 * The end line number (exclusive).
	 */
	public readonly endLineNumberExclusive: number;

	constructor(
		startLineNumber: number,
		endLineNumberExclusive: number,
	) {
		if (startLineNumber > endLineNumberExclusive) {
			throw new BugIndicatingError(`startLineNumber ${startLineNumber} cannot be after endLineNumberExclusive ${endLineNumberExclusive}`);
		}
		this.startLineNumber = startLineNumber;
		this.endLineNumberExclusive = endLineNumberExclusive;
		consoleObservableLogger.debug(`constructor(startLineNumber=${startLineNumber},endLineNumberExclusive=${endLineNumberExclusive}): this.startLineNumber → ${this.startLineNumber}`);
	}

	/**
	 * Indicates if this line range contains the given line number.
	 */
	public contains(lineNumber: number): boolean {
		consoleObservableLogger.debug(`>>> Entering contains(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting contains(lineNumber=${lineNumber})`);
		return this.startLineNumber <= lineNumber && lineNumber < this.endLineNumberExclusive;
	}

	public containsRange(range: LineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering containsRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting containsRange(range=${range})`);
		return this.startLineNumber <= range.startLineNumber && range.endLineNumberExclusive <= this.endLineNumberExclusive;
	}

	/**
	 * Indicates if this line range is empty.
	 */
	get isEmpty(): boolean {
		return this.startLineNumber === this.endLineNumberExclusive;
	}

	/**
	 * Moves this line range by the given offset of line numbers.
	 */
	public delta(offset: number): LineRange {
		consoleObservableLogger.debug(`>>> Entering delta(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting delta(offset=${offset})`);
		return new LineRange(this.startLineNumber + offset, this.endLineNumberExclusive + offset);
	}

	public deltaLength(offset: number): LineRange {
		consoleObservableLogger.debug(`>>> Entering deltaLength(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting deltaLength(offset=${offset})`);
		return new LineRange(this.startLineNumber, this.endLineNumberExclusive + offset);
	}

	/**
	 * The number of lines this line range spans.
	 */
	public get length(): number {
		return this.endLineNumberExclusive - this.startLineNumber;
	}

	/**
	 * Creates a line range that combines this and the given line range.
	 */
	public join(other: LineRange): LineRange {
		return new LineRange(
			Math.min(this.startLineNumber, other.startLineNumber),
			Math.max(this.endLineNumberExclusive, other.endLineNumberExclusive)
		);
	}

	public toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `[${this.startLineNumber},${this.endLineNumberExclusive})`;
	}

	/**
	 * The resulting range is empty if the ranges do not intersect, but touch.
	 * If the ranges don't even touch, the result is undefined.
	 */
	public intersect(other: LineRange): LineRange | undefined {
		const startLineNumber = Math.max(this.startLineNumber, other.startLineNumber);
		consoleObservableLogger.debug(`intersect(other=${other}): startLineNumber → ${startLineNumber}`);
		const endLineNumberExclusive = Math.min(this.endLineNumberExclusive, other.endLineNumberExclusive);
		consoleObservableLogger.debug(`intersect(other=${other}): endLineNumberExclusive → ${endLineNumberExclusive}`);
		if (startLineNumber <= endLineNumberExclusive) {
			consoleObservableLogger.debug(`>>> Entering intersect(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersect(other=${other})`);
			return new LineRange(startLineNumber, endLineNumberExclusive);
		}
		return undefined;
	}

	public intersectsStrict(other: LineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering intersectsStrict(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersectsStrict(other=${other})`);
		return this.startLineNumber < other.endLineNumberExclusive && other.startLineNumber < this.endLineNumberExclusive;
	}

	public intersectsOrTouches(other: LineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering intersectsOrTouches(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersectsOrTouches(other=${other})`);
		return this.startLineNumber <= other.endLineNumberExclusive && other.startLineNumber <= this.endLineNumberExclusive;
	}

	public equals(b: LineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting equals(b=${b})`);
		return this.startLineNumber === b.startLineNumber && this.endLineNumberExclusive === b.endLineNumberExclusive;
	}

	public toInclusiveRange(): Range | null {
		if (this.isEmpty) {
			consoleObservableLogger.debug('>>> Entering toInclusiveRange()');
		consoleObservableLogger.debug('<<< Exiting toInclusiveRange()');
			return null;
		}
		return new Range(this.startLineNumber, 1, this.endLineNumberExclusive - 1, Number.MAX_SAFE_INTEGER);
	}

	/**
	 * @deprecated Using this function is discouraged because it might lead to bugs: The end position is not guaranteed to be a valid position!
	*/
	public toExclusiveRange(): Range {
		consoleObservableLogger.debug('>>> Entering toExclusiveRange()');
		consoleObservableLogger.debug('<<< Exiting toExclusiveRange()');
		return new Range(this.startLineNumber, 1, this.endLineNumberExclusive, 1);
	}

	public mapToLineArray<T>(f: (lineNumber: number) => T): T[] {
		const result: T[] = [];
		for (let lineNumber = this.startLineNumber; lineNumber < this.endLineNumberExclusive; lineNumber++) {
			result.push(f(lineNumber));
		}
		return result;
	}

	public forEach(f: (lineNumber: number) => void): void {
		for (let lineNumber = this.startLineNumber; lineNumber < this.endLineNumberExclusive; lineNumber++) {
			f(lineNumber);
		}
	}

	/**
	 * @internal
	 */
	public serialize(): ISerializedLineRange {
		return [this.startLineNumber, this.endLineNumberExclusive];
	}

	/**
	 * Converts this 1-based line range to a 0-based offset range (subtracts 1!).
	 * @internal
	 */
	public toOffsetRange(): OffsetRange {
		consoleObservableLogger.debug('>>> Entering toOffsetRange()');
		consoleObservableLogger.debug('<<< Exiting toOffsetRange()');
		return new OffsetRange(this.startLineNumber - 1, this.endLineNumberExclusive - 1);
	}

	public distanceToRange(other: LineRange): number {
		if (this.endLineNumberExclusive <= other.startLineNumber) {
			consoleObservableLogger.debug(`>>> Entering distanceToRange(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting distanceToRange(other=${other})`);
			return other.startLineNumber - this.endLineNumberExclusive;
		}
		if (other.endLineNumberExclusive <= this.startLineNumber) {
			return this.startLineNumber - other.endLineNumberExclusive;
		}
		return 0;
	}

	public distanceToLine(lineNumber: number): number {
		if (this.contains(lineNumber)) {
			consoleObservableLogger.debug(`>>> Entering distanceToLine(lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting distanceToLine(lineNumber=${lineNumber})`);
			return 0;
		}
		if (lineNumber < this.startLineNumber) {
			return this.startLineNumber - lineNumber;
		}
		return lineNumber - this.endLineNumberExclusive;
	}

	public addMargin(marginTop: number, marginBottom: number): LineRange {
		consoleObservableLogger.debug(`>>> Entering addMargin(marginTop=${marginTop},marginBottom=${marginBottom})`);
		consoleObservableLogger.debug(`<<< Exiting addMargin(marginTop=${marginTop},marginBottom=${marginBottom})`);
		return new LineRange(
			this.startLineNumber - marginTop,
			this.endLineNumberExclusive + marginBottom
		);
	}
}

export type ISerializedLineRange = [startLineNumber: number, endLineNumberExclusive: number];


export class LineRangeSet {
	constructor(
		/**
		 * Sorted by start line number.
		 * No two line ranges are touching or intersecting.
		 */
		private readonly _normalizedRanges: LineRange[] = []
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(_normalizedRanges=${_normalizedRanges})`);
	}

	get ranges(): readonly LineRange[] {
		return this._normalizedRanges;
	}

	addRange(range: LineRange): void {
		if (range.length === 0) {
			consoleObservableLogger.debug(`>>> Entering addRange(range=${range})`);
			return;
		}

		// Idea: Find joinRange such that:
		// replaceRange = _normalizedRanges.replaceRange(joinRange, range.joinAll(joinRange.map(idx => this._normalizedRanges[idx])))

		// idx of first element that touches range or that is after range
		const joinRangeStartIdx = findFirstIdxMonotonousOrArrLen(this._normalizedRanges, r => r.endLineNumberExclusive >= range.startLineNumber);
		consoleObservableLogger.debug(`addRange(range=${range}): joinRangeStartIdx → ${joinRangeStartIdx}`);
		// idx of element after { last element that touches range or that is before range }
		const joinRangeEndIdxExclusive = findLastIdxMonotonous(this._normalizedRanges, r => r.startLineNumber <= range.endLineNumberExclusive) + 1;
		consoleObservableLogger.debug(`addRange(range=${range}): joinRangeEndIdxExclusive → ${joinRangeEndIdxExclusive}`);

		if (joinRangeStartIdx === joinRangeEndIdxExclusive) {
			// If there is no element that touches range, then joinRangeStartIdx === joinRangeEndIdxExclusive and that value is the index of the element after range
			this._normalizedRanges.splice(joinRangeStartIdx, 0, range);
		} else if (joinRangeStartIdx === joinRangeEndIdxExclusive - 1) {
			// Else, there is an element that touches range and in this case it is both the first and last element. Thus we can replace it
			const joinRange = this._normalizedRanges[joinRangeStartIdx];
			this._normalizedRanges[joinRangeStartIdx] = joinRange.join(range);
		} else {
			// First and last element are different - we need to replace the entire range
			const joinRange = this._normalizedRanges[joinRangeStartIdx].join(this._normalizedRanges[joinRangeEndIdxExclusive - 1]).join(range);
			this._normalizedRanges.splice(joinRangeStartIdx, joinRangeEndIdxExclusive - joinRangeStartIdx, joinRange);
			consoleObservableLogger.debug(`addRange(range=${range}): joinRange → ${joinRange}`);
		}
	}

	contains(lineNumber: number): boolean {
		const rangeThatStartsBeforeEnd = findLastMonotonous(this._normalizedRanges, r => r.startLineNumber <= lineNumber);
		return !!rangeThatStartsBeforeEnd && rangeThatStartsBeforeEnd.endLineNumberExclusive > lineNumber;
	}

	intersects(range: LineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering intersects(range=${range})`);
		const rangeThatStartsBeforeEnd = findLastMonotonous(this._normalizedRanges, r => r.startLineNumber < range.endLineNumberExclusive);
		consoleObservableLogger.debug(`intersects(range=${range}): rangeThatStartsBeforeEnd → ${rangeThatStartsBeforeEnd}`);
		consoleObservableLogger.debug(`<<< Exiting intersects(range=${range})`);
		return !!rangeThatStartsBeforeEnd && rangeThatStartsBeforeEnd.endLineNumberExclusive > range.startLineNumber;
	}

	getUnion(other: LineRangeSet): LineRangeSet {
		if (this._normalizedRanges.length === 0) {
			consoleObservableLogger.debug(`>>> Entering getUnion(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting getUnion(other=${other})`);
			return other;
		}
		if (other._normalizedRanges.length === 0) {
			return this;
		}

		const result: LineRange[] = [];
		let i1 = 0;
		let i2 = 0;
		let current: LineRange | null = null;
		while (i1 < this._normalizedRanges.length || i2 < other._normalizedRanges.length) {
			let next: LineRange | null = null;
			if (i1 < this._normalizedRanges.length && i2 < other._normalizedRanges.length) {
				const lineRange1 = this._normalizedRanges[i1];
				const lineRange2 = other._normalizedRanges[i2];
				if (lineRange1.startLineNumber < lineRange2.startLineNumber) {
					next = lineRange1;
					i1++;
				} else {
					next = lineRange2;
					i2++;
				}
			} else if (i1 < this._normalizedRanges.length) {
				next = this._normalizedRanges[i1];
				i1++;
			} else {
				next = other._normalizedRanges[i2];
				i2++;
			}

			if (current === null) {
				current = next;
			} else {
				if (current.endLineNumberExclusive >= next.startLineNumber) {
					// merge
					current = new LineRange(current.startLineNumber, Math.max(current.endLineNumberExclusive, next.endLineNumberExclusive));
				} else {
					// push
					result.push(current);
					current = next;
				}
			}
		}
		if (current !== null) {
			result.push(current);
		}
		return new LineRangeSet(result);
	}

	/**
	 * Subtracts all ranges in this set from `range` and returns the result.
	 */
	subtractFrom(range: LineRange): LineRangeSet {
		// idx of first element that touches range or that is after range
		const joinRangeStartIdx = findFirstIdxMonotonousOrArrLen(this._normalizedRanges, r => r.endLineNumberExclusive >= range.startLineNumber);
		consoleObservableLogger.debug(`subtractFrom(range=${range}): joinRangeStartIdx → ${joinRangeStartIdx}`);
		// idx of element after { last element that touches range or that is before range }
		const joinRangeEndIdxExclusive = findLastIdxMonotonous(this._normalizedRanges, r => r.startLineNumber <= range.endLineNumberExclusive) + 1;
		consoleObservableLogger.debug(`subtractFrom(range=${range}): joinRangeEndIdxExclusive → ${joinRangeEndIdxExclusive}`);

		if (joinRangeStartIdx === joinRangeEndIdxExclusive) {
			consoleObservableLogger.debug(`>>> Entering subtractFrom(range=${range})`);
			consoleObservableLogger.debug(`<<< Exiting subtractFrom(range=${range})`);
			return new LineRangeSet([range]);
		}

		const result: LineRange[] = [];
		let startLineNumber = range.startLineNumber;
		for (let i = joinRangeStartIdx; i < joinRangeEndIdxExclusive; i++) {
			const r = this._normalizedRanges[i];
			if (r.startLineNumber > startLineNumber) {
				result.push(new LineRange(startLineNumber, r.startLineNumber));
			}
			startLineNumber = r.endLineNumberExclusive;
		}
		if (startLineNumber < range.endLineNumberExclusive) {
			result.push(new LineRange(startLineNumber, range.endLineNumberExclusive));
		}

		consoleObservableLogger.debug(`subtractFrom(range=${range}): startLineNumber → ${startLineNumber}`);
		return new LineRangeSet(result);
	}

	toString() {
		return this._normalizedRanges.map(r => r.toString()).join(', ');
	}

	getIntersection(other: LineRangeSet): LineRangeSet {
		const result: LineRange[] = [];

		let i1 = 0;
		let i2 = 0;
		while (i1 < this._normalizedRanges.length && i2 < other._normalizedRanges.length) {
			consoleObservableLogger.debug(`>>> Entering getIntersection(other=${other})`);
			const r1 = this._normalizedRanges[i1];
			const r2 = other._normalizedRanges[i2];

			const i = r1.intersect(r2);
			if (i && !i.isEmpty) {
				result.push(i);
			}

			if (r1.endLineNumberExclusive < r2.endLineNumberExclusive) {
				i1++;
			} else {
				i2++;
			consoleObservableLogger.debug(`<<< Exiting getIntersection(other=${other})`);
			}
		}

		return new LineRangeSet(result);
	}

	getWithDelta(value: number): LineRangeSet {
		consoleObservableLogger.debug(`>>> Entering getWithDelta(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting getWithDelta(value=${value})`);
		return new LineRangeSet(this._normalizedRanges.map(r => r.delta(value)));
	}
}
