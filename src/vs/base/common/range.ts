consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface IRange {
	start: number;
	end: number;
}

export interface IRangedGroup {
	range: IRange;
	size: number;
}

export namespace Range {

	/**
	 * Returns the intersection between two ranges as a range itself.
	 * Returns `{ start: 0, end: 0 }` if the intersection is empty.
	 */
	export function intersect(one: IRange, other: IRange): IRange {
		if (one.start >= other.end || other.start >= one.end) {
			consoleObservableLogger.debug(`>>> Entering intersect(one=${one},other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting intersect(one=${one},other=${other})`);
			return { start: 0, end: 0 };
		}

		const start = Math.max(one.start, other.start);
		const end = Math.min(one.end, other.end);
		consoleObservableLogger.debug(`intersect(one=${one},other=${other}): end → ${end}`);

		if (end - start <= 0) {
			return { start: 0, end: 0 };
		}

		return { start, end };
	}

	export function isEmpty(range: IRange): boolean {
		consoleObservableLogger.debug(`>>> Entering isEmpty(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting isEmpty(range=${range})`);
		return range.end - range.start <= 0;
	}

	export function intersects(one: IRange, other: IRange): boolean {
		consoleObservableLogger.debug(`>>> Entering intersects(one=${one},other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersects(one=${one},other=${other})`);
		return !isEmpty(intersect(one, other));
	}

	export function relativeComplement(one: IRange, other: IRange): IRange[] {
		const result: IRange[] = [];
		const first = { start: one.start, end: Math.min(other.start, one.end) };
		consoleObservableLogger.debug(`relativeComplement(one=${one},other=${other}): first → ${first}`);
		const second = { start: Math.max(other.end, one.start), end: one.end };
		consoleObservableLogger.debug(`relativeComplement(one=${one},other=${other}): second → ${second}`);

		if (!isEmpty(first)) {
			consoleObservableLogger.debug(`>>> Entering relativeComplement(one=${one},other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting relativeComplement(one=${one},other=${other})`);
			result.push(first);
		}

		if (!isEmpty(second)) {
			result.push(second);
		}

		return result;
	}
}
