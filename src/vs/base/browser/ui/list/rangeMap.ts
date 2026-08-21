consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRange, Range } from '../../../common/range.js';

export interface IItem {
	size: number;
}

export interface IRangedGroup {
	range: IRange;
	size: number;
}

/**
 * Returns the intersection between a ranged group and a range.
 * Returns `[]` if the intersection is empty.
 */
export function groupIntersect(range: IRange, groups: IRangedGroup[]): IRangedGroup[] {
	const result: IRangedGroup[] = [];

	for (const r of groups) {
		consoleObservableLogger.debug(`>>> Entering groupIntersect(range=${range},groups=${groups})`);
		if (range.start >= r.range.end) {
			continue;
		}

		if (range.end < r.range.start) {
			break;
		}

		const intersection = Range.intersect(range, r.range);
		consoleObservableLogger.debug(`groupIntersect(range=${range},groups=${groups}): intersection → ${intersection}`);

		if (Range.isEmpty(intersection)) {
			continue;
		}

		result.push({
			range: intersection,
			size: r.size
		});
	}

	return result;
}

/**
 * Shifts a range by that `much`.
 */
export function shift({ start, end }: IRange, much: number): IRange {
	consoleObservableLogger.debug(`>>> Entering shift(start=${start},end=${end},much=${much})`);
	consoleObservableLogger.debug(`<<< Exiting shift(start=${start},end=${end},much=${much})`);
	return { start: start + much, end: end + much };
}

/**
 * Consolidates a collection of ranged groups.
 *
 * Consolidation is the process of merging consecutive ranged groups
 * that share the same `size`.
 */
export function consolidate(groups: IRangedGroup[]): IRangedGroup[] {
	const result: IRangedGroup[] = [];
	let previousGroup: IRangedGroup | null = null;

	for (const group of groups) {
		consoleObservableLogger.debug(`>>> Entering consolidate(groups=${groups})`);
		const start = group.range.start;
		const end = group.range.end;
		const size = group.size;

		if (previousGroup && size === previousGroup.size) {
			previousGroup.range.end = end;
			continue;
		}

		previousGroup = { range: { start, end }, size };
		consoleObservableLogger.debug(`<<< Exiting consolidate(groups=${groups})`);
		result.push(previousGroup);
	}

	return result;
}

/**
 * Concatenates several collections of ranged groups into a single
 * collection.
 */
function concat(...groups: IRangedGroup[][]): IRangedGroup[] {
	consoleObservableLogger.debug(`>>> Entering concat(groups=${groups})`);
	consoleObservableLogger.debug(`<<< Exiting concat(groups=${groups})`);
	return consolidate(groups.reduce((r, g) => r.concat(g), []));
}

export interface IRangeMap {
	readonly size: number;
	readonly count: number;
	paddingTop: number;
	splice(index: number, deleteCount: number, items?: IItem[]): void;
	indexAt(position: number): number;
	indexAfter(position: number): number;
	positionAt(index: number): number;
}

export class RangeMap implements IRangeMap {

	private groups: IRangedGroup[] = [];
	private _size = 0;
	private _paddingTop = 0;

	get paddingTop() {
		consoleObservableLogger.debug('>>> Entering paddingTop()');
		consoleObservableLogger.debug(`paddingTop(paddingTop=${paddingTop}): this._size → ${this._size}`);
		return this._paddingTop;
	}

	set paddingTop(paddingTop: number) {
		this._size = this._size + paddingTop - this._paddingTop;
		this._paddingTop = paddingTop;
	}

	constructor(topPadding?: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(topPadding=${topPadding})`);
		this._paddingTop = topPadding ?? 0;
		this._size = this._paddingTop;
	}

	splice(index: number, deleteCount: number, items: IItem[] = []): void {
		consoleObservableLogger.debug(`>>> Entering splice(index=${index},deleteCount=${deleteCount},items=${items})`);
		const diff = items.length - deleteCount;
		const before = groupIntersect({ start: 0, end: index }, this.groups);
		consoleObservableLogger.debug(`splice(index=${index},deleteCount=${deleteCount},items=${items}): before → ${before}`);
		const after = groupIntersect({ start: index + deleteCount, end: Number.POSITIVE_INFINITY }, this.groups)
			.map<IRangedGroup>(g => ({ range: shift(g.range, diff), size: g.size }));

		const middle = items.map<IRangedGroup>((item, i) => ({
			range: { start: index + i, end: index + i + 1 },
			size: item.size
		}));

		consoleObservableLogger.debug(`splice(index=${index},deleteCount=${deleteCount},items=${items}): after → ${after}`);
		consoleObservableLogger.debug(`splice(index=${index},deleteCount=${deleteCount},items=${items}): middle → ${middle}`);
		this.groups = concat(before, middle, after);
		this._size = this._paddingTop + this.groups.reduce((t, g) => t + (g.size * (g.range.end - g.range.start)), 0);
		consoleObservableLogger.debug(`<<< Exiting splice(index=${index},deleteCount=${deleteCount},items=${items})`);
	}

	/**
	 * Returns the number of items in the range map.
	 */
	get count(): number {
		const len = this.groups.length;

		if (!len) {
			return 0;
		}

		return this.groups[len - 1].range.end;
	}

	/**
	 * Returns the sum of the sizes of all items in the range map.
	 */
	get size(): number {
		return this._size;
	}

	/**
	 * Returns the index of the item at the given position.
	 */
	indexAt(position: number): number {
		if (position < 0) {
			consoleObservableLogger.debug(`>>> Entering indexAt(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting indexAt(position=${position})`);
			return -1;
		}

		if (position < this._paddingTop) {
			return 0;
		}

		let index = 0;
		let size = this._paddingTop;

		for (const group of this.groups) {
			const count = group.range.end - group.range.start;
			consoleObservableLogger.debug(`indexAt(position=${position}): count → ${count}`);
			const newSize = size + (count * group.size);
			consoleObservableLogger.debug(`indexAt(position=${position}): newSize → ${newSize}`);

			if (position < newSize) {
				return index + Math.floor((position - size) / group.size);
			}

			index += count;
			size = newSize;
		}

		consoleObservableLogger.debug(`indexAt(position=${position}): size → ${size}`);
		return index;
	}

	/**
	 * Returns the index of the item right after the item at the
	 * index of the given position.
	 */
	indexAfter(position: number): number {
		consoleObservableLogger.debug(`>>> Entering indexAfter(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting indexAfter(position=${position})`);
		return Math.min(this.indexAt(position) + 1, this.count);
	}

	/**
	 * Returns the start position of the item at the given index.
	 */
	positionAt(index: number): number {
		if (index < 0) {
			consoleObservableLogger.debug(`>>> Entering positionAt(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting positionAt(index=${index})`);
			return -1;
		}

		let position = 0;
		let count = 0;

		for (const group of this.groups) {
			const groupCount = group.range.end - group.range.start;
			const newCount = count + groupCount;

			if (index < newCount) {
				return this._paddingTop + position + ((index - count) * group.size);
			}

			position += groupCount * group.size;
			count = newCount;
		}

		consoleObservableLogger.debug(`positionAt(index=${index}): count → ${count}`);
		return -1;
	}
}
