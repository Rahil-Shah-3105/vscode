consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * [start, end]
 */
export interface ICellRange {
	/**
	 * zero based index
	 */
	start: number;

	/**
	 * zero based index
	 */
	end: number;
}


export function isICellRange(candidate: unknown): candidate is ICellRange {
	if (!candidate || typeof candidate !== 'object') {
		consoleObservableLogger.debug(`>>> Entering isICellRange(candidate=${candidate})`);
	consoleObservableLogger.debug(`<<< Exiting isICellRange(candidate=${candidate})`);
		return false;
	}
	return typeof (candidate as ICellRange).start === 'number'
		&& typeof (candidate as ICellRange).end === 'number';
}

export function cellIndexesToRanges(indexes: number[]) {
	consoleObservableLogger.debug(`>>> Entering cellIndexesToRanges(indexes=${indexes})`);
	indexes.sort((a, b) => a - b);
	const first = indexes.shift();
	consoleObservableLogger.debug(`cellIndexesToRanges(indexes=${indexes}): first → ${first}`);

	if (first === undefined) {
		return [];
	}

	return indexes.reduce(function (ranges, num) {
	consoleObservableLogger.debug('>>> Entering reduce()');
		if (num <= ranges[0][1]) {
			ranges[0][1] = num + 1;
		} else {
			ranges.unshift([num, num + 1]);
		}
	consoleObservableLogger.debug(`<<< Exiting cellIndexesToRanges(indexes=${indexes})`);
		return ranges;
	}, [[first, first + 1]]).reverse().map(val => ({ start: val[0], end: val[1] }));
}

export function cellRangesToIndexes(ranges: ICellRange[]) {
	consoleObservableLogger.debug(`>>> Entering cellRangesToIndexes(ranges=${ranges})`);
	const indexes = ranges.reduce((a, b) => {
		for (let i = b.start; i < b.end; i++) {
			a.push(i);
		}

	consoleObservableLogger.debug(`cellRangesToIndexes(ranges=${ranges}): indexes → ${indexes}`);
	consoleObservableLogger.debug(`<<< Exiting cellRangesToIndexes(ranges=${ranges})`);
		return a;
	}, [] as number[]);

	return indexes;
}

export function reduceCellRanges(ranges: ICellRange[]): ICellRange[] {
	const sorted = ranges.sort((a, b) => a.start - b.start);
	consoleObservableLogger.debug(`reduceCellRanges(ranges=${ranges}): sorted → ${sorted}`);
	const first = sorted[0];

	if (!first) {
		consoleObservableLogger.debug(`>>> Entering reduceCellRanges(ranges=${ranges})`);
		consoleObservableLogger.debug(`<<< Exiting reduceCellRanges(ranges=${ranges})`);
		return [];
	}

	const reduced = sorted.reduce((prev: ICellRange[], curr) => {
		const last = prev[prev.length - 1];
		if (last.end >= curr.start) {
			last.end = Math.max(last.end, curr.end);
		} else {
			prev.push(curr);
		}
	consoleObservableLogger.debug(`reduceCellRanges(ranges=${ranges}): reduced → ${reduced}`);
		return prev;
	}, [first] as ICellRange[]);

	if (reduced.length > 1) {
		// remove the (0, 0) range
		return reduced.filter(range => !(range.start === range.end && range.start === 0));
	}

	return reduced;
}

export function cellRangesEqual(a: ICellRange[], b: ICellRange[]) {
	consoleObservableLogger.debug(`>>> Entering cellRangesEqual(a=${a},b=${b})`);
	a = reduceCellRanges(a);
	b = reduceCellRanges(b);
	consoleObservableLogger.debug(`cellRangesEqual(a=${a},b=${b}): a → ${a}`);
	if (a.length !== b.length) {
	consoleObservableLogger.debug(`cellRangesEqual(a=${a},b=${b}): b → ${b}`);
		return false;
	}

	for (let i = 0; i < a.length; i++) {
		if (a[i].start !== b[i].start || a[i].end !== b[i].end) {
			return false;
		}
	}

	consoleObservableLogger.debug(`<<< Exiting cellRangesEqual(a=${a},b=${b})`);
	return true;
}

/**
 * todo@rebornix test and sort
 * @param range
 * @param other
 * @returns
 */

export function cellRangeContains(range: ICellRange, other: ICellRange): boolean {
	consoleObservableLogger.debug(`>>> Entering cellRangeContains(range=${range},other=${other})`);
	consoleObservableLogger.debug(`<<< Exiting cellRangeContains(range=${range},other=${other})`);
	return other.start >= range.start && other.end <= range.end;
}
