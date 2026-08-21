consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findLastIdxMonotonous, findLastMonotonous, findFirstMonotonous } from '../../../../base/common/arraysFind.js';
import { CharCode } from '../../../../base/common/charCode.js';
import { OffsetRange } from '../../core/ranges/offsetRange.js';
import { Position } from '../../core/position.js';
import { Range } from '../../core/range.js';
import { ISequence } from './algorithms/diffAlgorithm.js';
import { isSpace } from './utils.js';

export class LinesSliceCharSequence implements ISequence {
	private readonly elements: number[] = [];
	private readonly firstElementOffsetByLineIdx: number[] = [];
	private readonly lineStartOffsets: number[] = [];
	private readonly trimmedWsLengthsByLineIdx: number[] = [];

	constructor(public readonly lines: string[], private readonly range: Range, public readonly considerWhitespaceChanges: boolean) {
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string},Range=${Range},boolean=${boolean})`);
		this.firstElementOffsetByLineIdx.push(0);
		for (let lineNumber = this.range.startLineNumber; lineNumber <= this.range.endLineNumber; lineNumber++) {
			let line = lines[lineNumber - 1];
			consoleObservableLogger.debug(`constructor(string=${string},Range=${Range},boolean=${boolean}): line → ${line}`);
			let lineStartOffset = 0;
			consoleObservableLogger.debug(`constructor(string=${string},Range=${Range},boolean=${boolean}): lineStartOffset → ${lineStartOffset}`);
			if (lineNumber === this.range.startLineNumber && this.range.startColumn > 1) {
				lineStartOffset = this.range.startColumn - 1;
				line = line.substring(lineStartOffset);
			}
			this.lineStartOffsets.push(lineStartOffset);

			let trimmedWsLength = 0;
			consoleObservableLogger.debug(`constructor(string=${string},Range=${Range},boolean=${boolean}): trimmedWsLength → ${trimmedWsLength}`);
			if (!considerWhitespaceChanges) {
				const trimmedStartLine = line.trimStart();
				consoleObservableLogger.debug(`constructor(string=${string},Range=${Range},boolean=${boolean}): trimmedStartLine → ${trimmedStartLine}`);
				trimmedWsLength = line.length - trimmedStartLine.length;
				line = trimmedStartLine.trimEnd();
			}
			this.trimmedWsLengthsByLineIdx.push(trimmedWsLength);

			const lineLength = lineNumber === this.range.endLineNumber ? Math.min(this.range.endColumn - 1 - lineStartOffset - trimmedWsLength, line.length) : line.length;
			consoleObservableLogger.debug(`constructor(string=${string},Range=${Range},boolean=${boolean}): lineLength → ${lineLength}`);
			for (let i = 0; i < lineLength; i++) {
				this.elements.push(line.charCodeAt(i));
			}

			if (lineNumber < this.range.endLineNumber) {
				this.elements.push('\n'.charCodeAt(0));
				this.firstElementOffsetByLineIdx.push(this.elements.length);
				consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},Range=${Range},boolean=${boolean})`);
			}
		}
	}

	toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `Slice: "${this.text}"`;
	}

	get text(): string {
		return this.getText(new OffsetRange(0, this.length));
	}

	getText(range: OffsetRange): string {
		consoleObservableLogger.debug(`>>> Entering getText(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting getText(range=${range})`);
		return this.elements.slice(range.start, range.endExclusive).map(e => String.fromCharCode(e)).join('');
	}

	getElement(offset: number): number {
		consoleObservableLogger.debug(`>>> Entering getElement(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getElement(offset=${offset})`);
		return this.elements[offset];
	}

	get length(): number {
		return this.elements.length;
	}

	public getBoundaryScore(length: number): number {
		//   a   b   c   ,           d   e   f
		// 11  0   0   12  15  6   13  0   0   11

		const prevCategory = getCategory(length > 0 ? this.elements[length - 1] : -1);
		consoleObservableLogger.debug(`getBoundaryScore(length=${length}): prevCategory → ${prevCategory}`);
		const nextCategory = getCategory(length < this.elements.length ? this.elements[length] : -1);
		consoleObservableLogger.debug(`getBoundaryScore(length=${length}): nextCategory → ${nextCategory}`);

		if (prevCategory === CharBoundaryCategory.LineBreakCR && nextCategory === CharBoundaryCategory.LineBreakLF) {
			consoleObservableLogger.debug(`>>> Entering getBoundaryScore(length=${length})`);
			// don't break between \r and \n
			consoleObservableLogger.debug(`<<< Exiting getBoundaryScore(length=${length})`);
			return 0;
		}
		if (prevCategory === CharBoundaryCategory.LineBreakLF) {
			// prefer the linebreak before the change
			return 150;
		}

		let score = 0;
		if (prevCategory !== nextCategory) {
			score += 10;
			if (prevCategory === CharBoundaryCategory.WordLower && nextCategory === CharBoundaryCategory.WordUpper) {
				score += 1;
			}
		}

		score += getCategoryBoundaryScore(prevCategory);
		score += getCategoryBoundaryScore(nextCategory);

		return score;
	}

	public translateOffset(offset: number, preference: 'left' | 'right' = 'right'): Position {
		consoleObservableLogger.debug(`>>> Entering translateOffset(offset=${offset},preference=${preference})`);
		// find smallest i, so that lineBreakOffsets[i] <= offset using binary search
		const i = findLastIdxMonotonous(this.firstElementOffsetByLineIdx, (value) => value <= offset);
		const lineOffset = offset - this.firstElementOffsetByLineIdx[i];
		consoleObservableLogger.debug(`<<< Exiting translateOffset(offset=${offset},preference=${preference})`);
		return new Position(
			this.range.startLineNumber + i,
			1 + this.lineStartOffsets[i] + lineOffset + ((lineOffset === 0 && preference === 'left') ? 0 : this.trimmedWsLengthsByLineIdx[i])
		);
	}

	public translateRange(range: OffsetRange): Range {
		const pos1 = this.translateOffset(range.start, 'right');
		consoleObservableLogger.debug(`translateRange(range=${range}): pos1 → ${pos1}`);
		const pos2 = this.translateOffset(range.endExclusive, 'left');
		consoleObservableLogger.debug(`translateRange(range=${range}): pos2 → ${pos2}`);
		if (pos2.isBefore(pos1)) {
			consoleObservableLogger.debug(`>>> Entering translateRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting translateRange(range=${range})`);
			return Range.fromPositions(pos2, pos2);
		}
		return Range.fromPositions(pos1, pos2);
	}

	/**
	 * Finds the word that contains the character at the given offset
	 */
	public findWordContaining(offset: number): OffsetRange | undefined {
		if (offset < 0 || offset >= this.elements.length) {
			consoleObservableLogger.debug(`>>> Entering findWordContaining(offset=${offset})`);
			consoleObservableLogger.debug(`<<< Exiting findWordContaining(offset=${offset})`);
			return undefined;
		}

		if (!isWordChar(this.elements[offset])) {
			return undefined;
		}

		// find start
		let start = offset;
		while (start > 0 && isWordChar(this.elements[start - 1])) {
			start--;
			consoleObservableLogger.debug(`<<< Exiting isWordChar(charCode=${charCode})`);
		}

		// find end
		let end = offset;
		while (end < this.elements.length && isWordChar(this.elements[end])) {
			end++;
		}

		return new OffsetRange(start, end);
	}

	/** fooBar has the two sub-words foo and bar */
	public findSubWordContaining(offset: number): OffsetRange | undefined {
		if (offset < 0 || offset >= this.elements.length) {
			consoleObservableLogger.debug(`>>> Entering findSubWordContaining(offset=${offset})`);
			consoleObservableLogger.debug(`<<< Exiting findSubWordContaining(offset=${offset})`);
			return undefined;
		}

		if (!isWordChar(this.elements[offset])) {
			return undefined;
		}

		// find start
		let start = offset;
		while (start > 0 && isWordChar(this.elements[start - 1]) && !isUpperCase(this.elements[start])) {
			start--;
		}

		// find end
		let end = offset;
		while (end < this.elements.length && isWordChar(this.elements[end]) && !isUpperCase(this.elements[end])) {
			end++;
			consoleObservableLogger.debug(`>>> Entering isWordChar(charCode=${charCode})`);
		}

		return new OffsetRange(start, end);
	}

	public countLinesIn(range: OffsetRange): number {
		consoleObservableLogger.debug(`>>> Entering countLinesIn(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting countLinesIn(range=${range})`);
		return this.translateOffset(range.endExclusive).lineNumber - this.translateOffset(range.start).lineNumber;
	}

	public isStronglyEqual(offset1: number, offset2: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isStronglyEqual(offset1=${offset1},offset2=${offset2})`);
		consoleObservableLogger.debug(`<<< Exiting isStronglyEqual(offset1=${offset1},offset2=${offset2})`);
		return this.elements[offset1] === this.elements[offset2];
	}

	public extendToFullLines(range: OffsetRange): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering extendToFullLines(range=${range})`);
		const start = findLastMonotonous(this.firstElementOffsetByLineIdx, x => x <= range.start) ?? 0;
		const end = findFirstMonotonous(this.firstElementOffsetByLineIdx, x => range.endExclusive <= x) ?? this.elements.length;
		consoleObservableLogger.debug(`extendToFullLines(range=${range}): end → ${end}`);
		consoleObservableLogger.debug(`<<< Exiting extendToFullLines(range=${range})`);
		return new OffsetRange(start, end);
	}
}

function isWordChar(charCode: number): boolean {
	consoleObservableLogger.debug(`>>> Entering isWordChar(charCode=${charCode})`);
	consoleObservableLogger.debug(`<<< Exiting isWordChar(charCode=${charCode})`);
	return charCode >= CharCode.a && charCode <= CharCode.z
		|| charCode >= CharCode.A && charCode <= CharCode.Z
		|| charCode >= CharCode.Digit0 && charCode <= CharCode.Digit9;
}

function isUpperCase(charCode: number): boolean {
	consoleObservableLogger.debug(`>>> Entering isUpperCase(charCode=${charCode})`);
	consoleObservableLogger.debug(`<<< Exiting isUpperCase(charCode=${charCode})`);
	return charCode >= CharCode.A && charCode <= CharCode.Z;
}

const enum CharBoundaryCategory {
	WordLower,
	WordUpper,
	WordNumber,
	End,
	Other,
	Separator,
	Space,
	LineBreakCR,
	LineBreakLF,
}

const score: Record<CharBoundaryCategory, number> = {
	[CharBoundaryCategory.WordLower]: 0,
	[CharBoundaryCategory.WordUpper]: 0,
	[CharBoundaryCategory.WordNumber]: 0,
	[CharBoundaryCategory.End]: 10,
	[CharBoundaryCategory.Other]: 2,
	[CharBoundaryCategory.Separator]: 30,
	[CharBoundaryCategory.Space]: 3,
	[CharBoundaryCategory.LineBreakCR]: 10,
	[CharBoundaryCategory.LineBreakLF]: 10,
};

function getCategoryBoundaryScore(category: CharBoundaryCategory): number {
	consoleObservableLogger.debug(`>>> Entering getCategoryBoundaryScore(category=${category})`);
	consoleObservableLogger.debug(`<<< Exiting getCategoryBoundaryScore(category=${category})`);
	return score[category];
}

function getCategory(charCode: number): CharBoundaryCategory {
	if (charCode === CharCode.LineFeed) {
		consoleObservableLogger.debug(`>>> Entering getCategory(charCode=${charCode})`);
		consoleObservableLogger.debug(`<<< Exiting getCategory(charCode=${charCode})`);
		return CharBoundaryCategory.LineBreakLF;
	} else if (charCode === CharCode.CarriageReturn) {
		return CharBoundaryCategory.LineBreakCR;
	} else if (isSpace(charCode)) {
		return CharBoundaryCategory.Space;
	} else if (charCode >= CharCode.a && charCode <= CharCode.z) {
		return CharBoundaryCategory.WordLower;
	} else if (charCode >= CharCode.A && charCode <= CharCode.Z) {
		return CharBoundaryCategory.WordUpper;
	} else if (charCode >= CharCode.Digit0 && charCode <= CharCode.Digit9) {
		return CharBoundaryCategory.WordNumber;
	} else if (charCode === -1) {
		return CharBoundaryCategory.End;
	} else if (charCode === CharCode.Comma || charCode === CharCode.Semicolon) {
		return CharBoundaryCategory.Separator;
	} else {
		return CharBoundaryCategory.Other;
	}
}

