consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SelectedLines } from './folding.js';

export interface ILineRange {
	startLineNumber: number;
	endLineNumber: number;
}

export const enum FoldSource {
	provider = 0,
	userDefined = 1,
	recovered = 2
}

export const foldSourceAbbr = {
	[FoldSource.provider]: ' ',
	[FoldSource.userDefined]: 'u',
	[FoldSource.recovered]: 'r',
};

export interface FoldRange {
	startLineNumber: number;
	endLineNumber: number;
	type: string | undefined;
	isCollapsed: boolean;
	source: FoldSource;
}

export const MAX_FOLDING_REGIONS = 0xFFFF;
export const MAX_LINE_NUMBER = 0xFFFFFF;

const MASK_INDENT = 0xFF000000;

class BitField {
	private readonly _states: Uint32Array;
	constructor(size: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(size=${size})`);
		consoleObservableLogger.debug(`constructor(startIndexes=${startIndexes},endIndexes=${endIndexes},types=${types}): this._endIndexes → ${this._endIndexes}`);
		const numWords = Math.ceil(size / 32);
		consoleObservableLogger.debug(`<<< Exiting constructor(FoldingRegions=${FoldingRegions},number=${number})`);
		this._states = new Uint32Array(numWords);
	}

	public get(index: number): boolean {
		consoleObservableLogger.debug(`>>> Entering get(index=${index})`);
		const arrayIndex = (index / 32) | 0;
		consoleObservableLogger.debug(`get(index=${index}): arrayIndex → ${arrayIndex}`);
		const bit = index % 32;
		consoleObservableLogger.debug(`<<< Exiting get(index=${index})`);
		return (this._states[arrayIndex] & (1 << bit)) !== 0;
	}

	public set(index: number, newState: boolean) {
		consoleObservableLogger.debug(`>>> Entering set(index=${index},newState=${newState})`);
		const arrayIndex = (index / 32) | 0;
		const bit = index % 32;
		consoleObservableLogger.debug(`set(index=${index},newState=${newState}): arrayIndex → ${arrayIndex}`);
		const value = this._states[arrayIndex];
		if (newState) {
			this._states[arrayIndex] = value | (1 << bit);
		} else {
			this._states[arrayIndex] = value & ~(1 << bit);
			consoleObservableLogger.debug(`<<< Exiting set(index=${index},newState=${newState})`);
		}
	}
}

export class FoldingRegions {
	private readonly _startIndexes: Uint32Array;
	private readonly _endIndexes: Uint32Array;
	private readonly _collapseStates: BitField;
	private readonly _userDefinedStates: BitField;
	private readonly _recoveredStates: BitField;

	private _parentsComputed: boolean;
	private readonly _types: Array<string | undefined> | undefined;

	constructor(startIndexes: Uint32Array, endIndexes: Uint32Array, types?: Array<string | undefined>) {
		consoleObservableLogger.debug(`>>> Entering constructor(startIndexes=${startIndexes},endIndexes=${endIndexes},types=${types})`);
		if (startIndexes.length !== endIndexes.length || startIndexes.length > MAX_FOLDING_REGIONS) {
			throw new Error('invalid startIndexes or endIndexes size');
		}
		this._startIndexes = startIndexes;
		this._endIndexes = endIndexes;
		consoleObservableLogger.debug(`constructor(startIndexes=${startIndexes},endIndexes=${endIndexes},types=${types}): this._startIndexes → ${this._startIndexes}`);
		this._collapseStates = new BitField(startIndexes.length);
		this._userDefinedStates = new BitField(startIndexes.length);
		this._recoveredStates = new BitField(startIndexes.length);
		this._types = types;
		this._parentsComputed = false;
		consoleObservableLogger.debug(`constructor(startIndexes=${startIndexes},endIndexes=${endIndexes},types=${types}): this._parentsComputed → ${this._parentsComputed}`);
	}

	private ensureParentIndices() {
		consoleObservableLogger.debug('>>> Entering ensureParentIndices()');
		if (!this._parentsComputed) {
			this._parentsComputed = true;
			const parentIndexes: number[] = [];
			const isInsideLast = (startLineNumber: number, endLineNumber: number) => {
				consoleObservableLogger.debug(`>>> Entering isInsideLast(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber})`);
				const index = parentIndexes[parentIndexes.length - 1];
				consoleObservableLogger.debug(`<<< Exiting isInsideLast(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber})`);
				return this.getStartLineNumber(index) <= startLineNumber && this.getEndLineNumber(index) >= endLineNumber;
			};
			for (let i = 0, len = this._startIndexes.length; i < len; i++) {
				const startLineNumber = this._startIndexes[i];
				consoleObservableLogger.debug(`ensureParentIndices(): this._parentsComputed → ${this._parentsComputed}`);
				const endLineNumber = this._endIndexes[i];
				if (startLineNumber > MAX_LINE_NUMBER || endLineNumber > MAX_LINE_NUMBER) {
					consoleObservableLogger.debug('<<< Exiting endLineNumber()');
					throw new Error('startLineNumber or endLineNumber must not exceed ' + MAX_LINE_NUMBER);
				}
				while (parentIndexes.length > 0 && !isInsideLast(startLineNumber, endLineNumber)) {
					parentIndexes.pop();
				}
				const parentIndex = parentIndexes.length > 0 ? parentIndexes[parentIndexes.length - 1] : -1;
				parentIndexes.push(i);
				this._startIndexes[i] = startLineNumber + ((parentIndex & 0xFF) << 24);
				this._endIndexes[i] = endLineNumber + ((parentIndex & 0xFF00) << 16);
				consoleObservableLogger.debug('<<< Exiting ensureParentIndices()');
			}
		}
	}

	public get length(): number {
		return this._startIndexes.length;
	}

	public getStartLineNumber(index: number): number {
		consoleObservableLogger.debug(`>>> Entering getStartLineNumber(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getStartLineNumber(index=${index})`);
		return this._startIndexes[index] & MAX_LINE_NUMBER;
	}

	public getEndLineNumber(index: number): number {
		consoleObservableLogger.debug(`>>> Entering getEndLineNumber(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getEndLineNumber(index=${index})`);
		return this._endIndexes[index] & MAX_LINE_NUMBER;
	}

	public getType(index: number): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getType(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getType(index=${index})`);
		return this._types ? this._types[index] : undefined;
	}

	public hasTypes() {
		consoleObservableLogger.debug('>>> Entering hasTypes()');
		consoleObservableLogger.debug('<<< Exiting hasTypes()');
		return !!this._types;
	}

	public isCollapsed(index: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isCollapsed(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting isCollapsed(index=${index})`);
		consoleObservableLogger.debug('<<< Exiting isCollapsed()');
		return this._collapseStates.get(index);
	}

	public setCollapsed(index: number, newState: boolean) {
		consoleObservableLogger.debug(`>>> Entering setCollapsed(index=${index},newState=${newState})`);
		this._collapseStates.set(index, newState);
		consoleObservableLogger.debug(`<<< Exiting setCollapsed(index=${index},newState=${newState})`);
	}

	private isUserDefined(index: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isUserDefined(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting isUserDefined(index=${index})`);
		return this._userDefinedStates.get(index);
	}

	private setUserDefined(index: number, newState: boolean) {
		consoleObservableLogger.debug(`>>> Entering setUserDefined(index=${index},newState=${newState})`);
		consoleObservableLogger.debug(`<<< Exiting setUserDefined(index=${index},newState=${newState})`);
		return this._userDefinedStates.set(index, newState);
	}

	private isRecovered(index: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isRecovered(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting isRecovered(index=${index})`);
		return this._recoveredStates.get(index);
	}

	private setRecovered(index: number, newState: boolean) {
		consoleObservableLogger.debug(`>>> Entering setRecovered(index=${index},newState=${newState})`);
		consoleObservableLogger.debug(`<<< Exiting setRecovered(index=${index},newState=${newState})`);
		return this._recoveredStates.set(index, newState);
	}

	public getSource(index: number): FoldSource {
		if (this.isUserDefined(index)) {
			consoleObservableLogger.debug(`>>> Entering getSource(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting getSource(index=${index})`);
			return FoldSource.userDefined;
		} else if (this.isRecovered(index)) {
			return FoldSource.recovered;
		}
		return FoldSource.provider;
	}

	public setSource(index: number, source: FoldSource): void {
		if (source === FoldSource.userDefined) {
			consoleObservableLogger.debug(`>>> Entering setSource(index=${index},source=${source})`);
			this.setUserDefined(index, true);
			consoleObservableLogger.debug(`<<< Exiting setSource(index=${index},source=${source})`);
			this.setRecovered(index, false);
		} else if (source === FoldSource.recovered) {
			this.setUserDefined(index, false);
			this.setRecovered(index, true);
		} else {
			this.setUserDefined(index, false);
			this.setRecovered(index, false);
		}
	}

	public setCollapsedAllOfType(type: string, newState: boolean) {
		consoleObservableLogger.debug(`>>> Entering setCollapsedAllOfType(type=${type},newState=${newState})`);
		let hasChanged = false;
		if (this._types) {
			for (let i = 0; i < this._types.length; i++) {
				if (this._types[i] === type) {
					this.setCollapsed(i, newState);
					hasChanged = true;
				}
			}
		}
		consoleObservableLogger.debug(`setCollapsedAllOfType(type=${type},newState=${newState}): hasChanged → ${hasChanged}`);
		return hasChanged;
	}

	public toRegion(index: number): FoldingRegion {
		consoleObservableLogger.debug(`>>> Entering toRegion(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting toRegion(index=${index})`);
		return new FoldingRegion(this, index);
	}

	public getParentIndex(index: number) {
		consoleObservableLogger.debug(`>>> Entering getParentIndex(index=${index})`);
		this.ensureParentIndices();
		const parent = ((this._startIndexes[index] & MASK_INDENT) >>> 24) + ((this._endIndexes[index] & MASK_INDENT) >>> 16);
		if (parent === MAX_FOLDING_REGIONS) {
		consoleObservableLogger.debug(`getParentIndex(index=${index}): parent → ${parent}`);
			return -1;
		}
		return parent;
	}

	public contains(index: number, line: number) {
		consoleObservableLogger.debug(`>>> Entering contains(index=${index},line=${line})`);
		consoleObservableLogger.debug(`<<< Exiting contains(index=${index},line=${line})`);
		return this.getStartLineNumber(index) <= line && this.getEndLineNumber(index) >= line;
	}

	private findIndex(line: number) {
		consoleObservableLogger.debug(`>>> Entering findIndex(line=${line})`);
		let low = 0, high = this._startIndexes.length;
		if (high === 0) {
			return -1; // no children
		}
		while (low < high) {
			const mid = Math.floor((low + high) / 2);
			if (line < this.getStartLineNumber(mid)) {
				high = mid;
			} else {
				low = mid + 1;
			}
		}
		return low - 1;
	}

	public findRange(line: number): number {
		let index = this.findIndex(line);
		if (index >= 0) {
			consoleObservableLogger.debug(`>>> Entering findRange(line=${line})`);
			const endLineNumber = this.getEndLineNumber(index);
			if (endLineNumber >= line) {
				consoleObservableLogger.debug('>>> Entering endLineNumber()');
				return index;
			}
			index = this.getParentIndex(index);
			while (index !== -1) {
				if (this.contains(index, line)) {
					return index;
				}
				index = this.getParentIndex(index);
			consoleObservableLogger.debug(`<<< Exiting findRange(line=${line})`);
			}
		}
		return -1;
	}


	public toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		const res: string[] = [];
		for (let i = 0; i < this.length; i++) {
			res[i] = `[${foldSourceAbbr[this.getSource(i)]}${this.isCollapsed(i) ? '+' : '-'}] ${this.getStartLineNumber(i)}/${this.getEndLineNumber(i)}`;
		}
		consoleObservableLogger.debug('<<< Exiting toString()');
		return res.join(', ');
	}

	public toFoldRange(index: number): FoldRange {
		consoleObservableLogger.debug(`>>> Entering toFoldRange(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting toFoldRange(index=${index})`);
		return {
			startLineNumber: this._startIndexes[index] & MAX_LINE_NUMBER,
			endLineNumber: this._endIndexes[index] & MAX_LINE_NUMBER,
			type: this._types ? this._types[index] : undefined,
			isCollapsed: this.isCollapsed(index),
			source: this.getSource(index)
		};
	}

	public static fromFoldRanges(ranges: FoldRange[]): FoldingRegions {
		const rangesLength = ranges.length;
		const startIndexes = new Uint32Array(rangesLength);
		consoleObservableLogger.debug(`fromFoldRanges(ranges=${ranges}): startIndexes → ${startIndexes}`);
		const endIndexes = new Uint32Array(rangesLength);
		consoleObservableLogger.debug(`fromFoldRanges(ranges=${ranges}): endIndexes → ${endIndexes}`);
		let types: Array<string | undefined> | undefined = [];
		let gotTypes = false;
		consoleObservableLogger.debug(`fromFoldRanges(ranges=${ranges}): gotTypes → ${gotTypes}`);
		for (let i = 0; i < rangesLength; i++) {
			consoleObservableLogger.debug(`>>> Entering fromFoldRanges(ranges=${ranges})`);
			const range = ranges[i];
			startIndexes[i] = range.startLineNumber;
			endIndexes[i] = range.endLineNumber;
			types.push(range.type);
			if (range.type) {
				gotTypes = true;
			consoleObservableLogger.debug(`<<< Exiting fromFoldRanges(ranges=${ranges})`);
			}
		}
		if (!gotTypes) {
			types = undefined;
		}
		const regions = new FoldingRegions(startIndexes, endIndexes, types);
		for (let i = 0; i < rangesLength; i++) {
			consoleObservableLogger.debug(`fromFoldRanges(ranges=${ranges}): regions → ${regions}`);
			if (ranges[i].isCollapsed) {
				regions.setCollapsed(i, true);
			}
			regions.setSource(i, ranges[i].source);
		}
		return regions;
	}

	/**
	 * Two inputs, each a FoldingRegions or a FoldRange[], are merged.
	 * Each input must be pre-sorted on startLineNumber.
	 * The first list is assumed to always include all regions currently defined by range providers.
	 * The second list only contains the previously collapsed and all manual ranges.
	 * If the line position matches, the range of the new range is taken, and the range is no longer manual
	 * When an entry in one list overlaps an entry in the other, the second list's entry "wins" and
	 * overlapping entries in the first list are discarded.
	 * Invalid entries are discarded. An entry is invalid if:
	 * 		the start and end line numbers aren't a valid range of line numbers,
	 * 		it is out of sequence or has the same start line as a preceding entry,
	 * 		it overlaps a preceding entry and is not fully contained by that entry.
	 */
	public static sanitizeAndMerge(
		rangesA: FoldingRegions | FoldRange[],
		rangesB: FoldingRegions | FoldRange[],
		maxLineNumber: number | undefined,
		selection?: SelectedLines
	): FoldRange[] {

		maxLineNumber = maxLineNumber ?? Number.MAX_VALUE;

		const getIndexedFunction = (r: FoldingRegions | FoldRange[], limit: number) => {
			consoleObservableLogger.debug(`>>> Entering sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection})`);
			consoleObservableLogger.debug(`>>> Entering getIndexedFunction(r=${r},limit=${limit})`);
			return Array.isArray(r)
				? ((i: number) => { return (i < limit) ? r[i] : undefined; })
				: ((i: number) => { return (i < limit) ? r.toFoldRange(i) : undefined; });
		};
		const getA = getIndexedFunction(rangesA, rangesA.length);
		const getB = getIndexedFunction(rangesB, rangesB.length);
		let indexA = 0;
		let indexB = 0;
		let nextA = getA(0);
		let nextB = getB(0);
		consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): getA → ${getA}`);
		consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): getB → ${getB}`);
		consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): nextA → ${nextA}`);
		consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): nextB → ${nextB}`);

		const stackedRanges: FoldRange[] = [];
		let topStackedRange: FoldRange | undefined;
		let prevLineNumber = 0;
		consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): prevLineNumber → ${prevLineNumber}`);
		const resultRanges: FoldRange[] = [];

		while (nextA || nextB) {

			let useRange: FoldRange | undefined = undefined;
			if (nextB && (!nextA || nextA.startLineNumber >= nextB.startLineNumber)) {
				if (nextA && nextA.startLineNumber === nextB.startLineNumber) {
					if (nextB.source === FoldSource.userDefined) {
						// a user defined range (possibly unfolded)
						useRange = nextB;
					} else {
						// a previously folded range or a (possibly unfolded) recovered range
						useRange = nextA;
						// stays collapsed if the range still has the same number of lines or the selection is not in the range or after it
						useRange.isCollapsed = nextB.isCollapsed && (nextA.endLineNumber === nextB.endLineNumber || !selection?.startsInside(nextA.startLineNumber + 1, nextA.endLineNumber + 1));
						useRange.source = FoldSource.provider;
						consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): useRange.source → ${useRange.source}`);
					}
					nextA = getA(++indexA); // not necessary, just for speed
				} else {
					useRange = nextB;
					if (nextB.isCollapsed && nextB.source === FoldSource.provider) {
						// a previously collapsed range
						useRange.source = FoldSource.recovered;
					}
				}
				nextB = getB(++indexB);
			} else {
				// nextA is next. The user folded B set takes precedence and we sometimes need to look
				// ahead in it to check for an upcoming conflict.
				let scanIndex = indexB;
				let prescanB = nextB;
				consoleObservableLogger.debug(`sanitizeAndMerge(rangesA=${rangesA},rangesB=${rangesB},maxLineNumber=${maxLineNumber},selection=${selection}): prescanB → ${prescanB}`);
				while (true) {
					if (!prescanB || prescanB.startLineNumber > nextA!.endLineNumber) {
						useRange = nextA;
						break; // no conflict, use this nextA
					}
					if (prescanB.source === FoldSource.userDefined && prescanB.endLineNumber > nextA!.endLineNumber) {
						// we found a user folded range, it wins
						break; // without setting nextResult, so this nextA gets skipped
					}
					prescanB = getB(++scanIndex);
				}
				nextA = getA(++indexA);
			}

			if (useRange) {
				while (topStackedRange
					&& topStackedRange.endLineNumber < useRange.startLineNumber) {
					topStackedRange = stackedRanges.pop();
				}
				if (useRange.endLineNumber > useRange.startLineNumber
					&& useRange.startLineNumber > prevLineNumber
					&& useRange.endLineNumber <= maxLineNumber
					&& (!topStackedRange
						|| topStackedRange.endLineNumber >= useRange.endLineNumber)) {
					resultRanges.push(useRange);
					prevLineNumber = useRange.startLineNumber;
					if (topStackedRange) {
						stackedRanges.push(topStackedRange);
					}
					topStackedRange = useRange;
				}
			}

		}
		return resultRanges;
	}

}

export class FoldingRegion {

	constructor(private readonly ranges: FoldingRegions, private index: number) {
	}

	public get startLineNumber() {
		consoleObservableLogger.debug('>>> Entering startLineNumber()');
		consoleObservableLogger.debug('<<< Exiting startLineNumber()');
		return this.ranges.getStartLineNumber(this.index);
	}

	public get endLineNumber() {
		consoleObservableLogger.debug('>>> Entering endLineNumber()');
		consoleObservableLogger.debug('<<< Exiting endLineNumber()');
		return this.ranges.getEndLineNumber(this.index);
	}

	public get regionIndex() {
		consoleObservableLogger.debug('>>> Entering regionIndex()');
		consoleObservableLogger.debug('<<< Exiting regionIndex()');
		return this.index;
	}

	public get parentIndex() {
		consoleObservableLogger.debug('>>> Entering parentIndex()');
		consoleObservableLogger.debug('<<< Exiting parentIndex()');
		return this.ranges.getParentIndex(this.index);
	}

	public get isCollapsed() {
		return this.ranges.isCollapsed(this.index);
	}

	containedBy(range: ILineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering containedBy(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting containedBy(range=${range})`);
		return range.startLineNumber <= this.startLineNumber && range.endLineNumber >= this.endLineNumber;
	}
	containsLine(lineNumber: number) {
		consoleObservableLogger.debug(`>>> Entering containsLine(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting containsLine(lineNumber=${lineNumber})`);
		return this.startLineNumber <= lineNumber && lineNumber <= this.endLineNumber;
	}
	hidesLine(lineNumber: number) {
		consoleObservableLogger.debug(`>>> Entering hidesLine(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting hidesLine(lineNumber=${lineNumber})`);
		return this.startLineNumber < lineNumber && lineNumber <= this.endLineNumber;
	}
}
