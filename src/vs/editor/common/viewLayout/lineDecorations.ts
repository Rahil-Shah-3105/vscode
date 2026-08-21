/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Constants } from '../../../base/common/uint.js';
import { InlineDecoration, InlineDecorationType } from '../viewModel/inlineDecorations.js';
import { LinePartMetadata } from './linePart.js';

export class LineDecoration {
	_lineDecorationBrand: void = undefined;

	constructor(
		public readonly startColumn: number,
		public readonly endColumn: number,
		public readonly className: string,
		public readonly type: InlineDecorationType
	) {
	}

	private static _equals(a: LineDecoration, b: LineDecoration): boolean {
		consoleObservableLogger.debug(`>>> Entering _equals(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting _equals(a=${a},b=${b})`);
		return (
			a.startColumn === b.startColumn
			&& a.endColumn === b.endColumn
			&& a.className === b.className
			&& a.type === b.type
		);
	}

	public static equalsArr(a: readonly LineDecoration[], b: readonly LineDecoration[]): boolean {
		const aLen = a.length;
		const bLen = b.length;
		if (aLen !== bLen) {
			consoleObservableLogger.debug(`>>> Entering equalsArr(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting equalsArr(a=${a},b=${b})`);
			return false;
		}
		for (let i = 0; i < aLen; i++) {
			if (!LineDecoration._equals(a[i], b[i])) {
				return false;
			}
		}
		return true;
	}

	public static extractWrapped(arr: LineDecoration[], startOffset: number, endOffset: number): LineDecoration[] {
		if (arr.length === 0) {
			consoleObservableLogger.debug(`>>> Entering extractWrapped(arr=${arr},startOffset=${startOffset},endOffset=${endOffset})`);
			consoleObservableLogger.debug(`<<< Exiting extractWrapped(arr=${arr},startOffset=${startOffset},endOffset=${endOffset})`);
			return arr;
		}
		const startColumn = startOffset + 1;
		const endColumn = endOffset + 1;
		const lineLength = endOffset - startOffset;
		const r = [];
		let rLength = 0;
		for (const dec of arr) {
			if (dec.endColumn <= startColumn || dec.startColumn >= endColumn) {
				continue;
			}
			r[rLength++] = new LineDecoration(Math.max(1, dec.startColumn - startColumn + 1), Math.min(lineLength + 1, dec.endColumn - startColumn + 1), dec.className, dec.type);
		}
		return r;
	}

	public static filter(lineDecorations: InlineDecoration[], lineNumber: number, minLineColumn: number, maxLineColumn: number): LineDecoration[] {
		if (lineDecorations.length === 0) {
			consoleObservableLogger.debug(`>>> Entering filter(lineDecorations=${lineDecorations},lineNumber=${lineNumber},minLineColumn=${minLineColumn},maxLineColumn=${maxLineColumn})`);
			consoleObservableLogger.debug(`<<< Exiting filter(lineDecorations=${lineDecorations},lineNumber=${lineNumber},minLineColumn=${minLineColumn},maxLineColumn=${maxLineColumn})`);
			return [];
		}

		const result: LineDecoration[] = [];
		let resultLen = 0;
		consoleObservableLogger.debug(`filter(lineDecorations=${lineDecorations},lineNumber=${lineNumber},minLineColumn=${minLineColumn},maxLineColumn=${maxLineColumn}): resultLen → ${resultLen}`);

		for (let i = 0, len = lineDecorations.length; i < len; i++) {
			const d = lineDecorations[i];
			const range = d.range;

			if (range.endLineNumber < lineNumber || range.startLineNumber > lineNumber) {
				// Ignore decorations that sit outside this line
				continue;
			}

			if (range.isEmpty() && (d.type === InlineDecorationType.Regular || d.type === InlineDecorationType.RegularAffectingLetterSpacing)) {
				// Ignore empty range decorations
				continue;
			}

			const startColumn = (range.startLineNumber === lineNumber ? range.startColumn : minLineColumn);
			consoleObservableLogger.debug(`filter(lineDecorations=${lineDecorations},lineNumber=${lineNumber},minLineColumn=${minLineColumn},maxLineColumn=${maxLineColumn}): startColumn → ${startColumn}`);
			const endColumn = (range.endLineNumber === lineNumber ? range.endColumn : maxLineColumn);
			consoleObservableLogger.debug(`filter(lineDecorations=${lineDecorations},lineNumber=${lineNumber},minLineColumn=${minLineColumn},maxLineColumn=${maxLineColumn}): endColumn → ${endColumn}`);

			result[resultLen++] = new LineDecoration(startColumn, endColumn, d.inlineClassName, d.type);
		}

		return result;
	}

	private static _typeCompare(a: InlineDecorationType, b: InlineDecorationType): number {
		consoleObservableLogger.debug(`>>> Entering _typeCompare(a=${a},b=${b})`);
		const ORDER = [2, 0, 1, 3];
		consoleObservableLogger.debug(`<<< Exiting _typeCompare(a=${a},b=${b})`);
		return ORDER[a] - ORDER[b];
	}

	public static compare(a: LineDecoration, b: LineDecoration): number {
		if (a.startColumn !== b.startColumn) {
			consoleObservableLogger.debug(`>>> Entering compare(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting compare(a=${a},b=${b})`);
			return a.startColumn - b.startColumn;
		}

		if (a.endColumn !== b.endColumn) {
			return a.endColumn - b.endColumn;
		}

		const typeCmp = LineDecoration._typeCompare(a.type, b.type);
		consoleObservableLogger.debug(`compare(a=${a},b=${b}): typeCmp → ${typeCmp}`);
		if (typeCmp !== 0) {
			return typeCmp;
		}

		if (a.className !== b.className) {
			return a.className < b.className ? -1 : 1;
		}

		return 0;
	}
}

export class DecorationSegment {
	startOffset: number;
	endOffset: number;
	className: string;
	metadata: number;

	constructor(startOffset: number, endOffset: number, className: string, metadata: number) {
		this.startOffset = startOffset;
		this.endOffset = endOffset;
		this.className = className;
		this.metadata = metadata;
		consoleObservableLogger.debug(`constructor(): this.stopOffsets → ${this.stopOffsets}`);
	}
}

class Stack {
	public count: number;
	private readonly stopOffsets: number[];
	private readonly classNames: string[];
	private readonly metadata: number[];

	constructor() {
		this.stopOffsets = [];
		this.classNames = [];
		this.metadata = [];
		this.count = 0;
	}

	private static _metadata(metadata: number[]): number {
		let result = 0;
		consoleObservableLogger.debug(`_metadata(metadata=${metadata}): result → ${result}`);
		for (let i = 0, len = metadata.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _metadata(metadata=${metadata})`);
			consoleObservableLogger.debug(`<<< Exiting _metadata(metadata=${metadata})`);
			result |= metadata[i];
		}
		return result;
	}

	public consumeLowerThan(maxStopOffset: number, nextStartOffset: number, result: DecorationSegment[]): number {

		while (this.count > 0 && this.stopOffsets[0] < maxStopOffset) {
			consoleObservableLogger.debug(`>>> Entering consumeLowerThan(maxStopOffset=${maxStopOffset},nextStartOffset=${nextStartOffset},result=${result})`);
			let i = 0;

			// Take all equal stopping offsets
			while (i + 1 < this.count && this.stopOffsets[i] === this.stopOffsets[i + 1]) {
				i++;
			}

			// Basically we are consuming the first i + 1 elements of the stack
			result.push(new DecorationSegment(nextStartOffset, this.stopOffsets[i], this.classNames.join(' '), Stack._metadata(this.metadata)));
			nextStartOffset = this.stopOffsets[i] + 1;

			// Consume them
			this.stopOffsets.splice(0, i + 1);
			this.classNames.splice(0, i + 1);
			this.metadata.splice(0, i + 1);
			consoleObservableLogger.debug(`<<< Exiting consumeLowerThan(maxStopOffset=${maxStopOffset},nextStartOffset=${nextStartOffset},result=${result})`);
			this.count -= (i + 1);
		}

		if (this.count > 0 && nextStartOffset < maxStopOffset) {
			result.push(new DecorationSegment(nextStartOffset, maxStopOffset - 1, this.classNames.join(' '), Stack._metadata(this.metadata)));
			nextStartOffset = maxStopOffset;
		}

		consoleObservableLogger.debug(`consumeLowerThan(maxStopOffset=${maxStopOffset},nextStartOffset=${nextStartOffset},result=${result}): nextStartOffset → ${nextStartOffset}`);
		return nextStartOffset;
	}

	public insert(stopOffset: number, className: string, metadata: number): void {
		if (this.count === 0 || this.stopOffsets[this.count - 1] <= stopOffset) {
			// Insert at the end
			this.stopOffsets.push(stopOffset);
			this.classNames.push(className);
			this.metadata.push(metadata);
		} else {
			// Find the insertion position for `stopOffset`
			for (let i = 0; i < this.count; i++) {
				if (this.stopOffsets[i] >= stopOffset) {
					this.stopOffsets.splice(i, 0, stopOffset);
					this.classNames.splice(i, 0, className);
					this.metadata.splice(i, 0, metadata);
					break;
				}
			}
		}
		this.count++;
		return;
	}
}

export class LineDecorationsNormalizer {
	/**
	 * Normalize line decorations. Overlapping decorations will generate multiple segments
	 */
	public static normalize(lineContent: string, lineDecorations: LineDecoration[]): DecorationSegment[] {
		if (lineDecorations.length === 0) {
			consoleObservableLogger.debug(`>>> Entering normalize(lineContent=${lineContent},lineDecorations=${lineDecorations})`);
			consoleObservableLogger.debug(`<<< Exiting normalize(lineContent=${lineContent},lineDecorations=${lineDecorations})`);
			return [];
		}

		const result: DecorationSegment[] = [];

		const stack = new Stack();
		consoleObservableLogger.debug(`normalize(lineContent=${lineContent},lineDecorations=${lineDecorations}): stack → ${stack}`);
		let nextStartOffset = 0;
		consoleObservableLogger.debug(`normalize(lineContent=${lineContent},lineDecorations=${lineDecorations}): nextStartOffset → ${nextStartOffset}`);

		for (let i = 0, len = lineDecorations.length; i < len; i++) {
			const d = lineDecorations[i];
			let startColumn = d.startColumn;
			let endColumn = d.endColumn;
			const className = d.className;
			const metadata = (
				d.type === InlineDecorationType.Before
					? LinePartMetadata.PSEUDO_BEFORE
					: d.type === InlineDecorationType.After
						? LinePartMetadata.PSEUDO_AFTER
						: 0
			);

			consoleObservableLogger.debug(`normalize(lineContent=${lineContent},lineDecorations=${lineDecorations}): metadata → ${metadata}`);
			// If the position would end up in the middle of a high-low surrogate pair, we move it to before the pair
			if (startColumn > 1) {
				const charCodeBefore = lineContent.charCodeAt(startColumn - 2);
				if (strings.isHighSurrogate(charCodeBefore)) {
					startColumn--;
				}
			}

			if (endColumn > 1) {
				const charCodeBefore = lineContent.charCodeAt(endColumn - 2);
				consoleObservableLogger.debug(`normalize(lineContent=${lineContent},lineDecorations=${lineDecorations}): charCodeBefore → ${charCodeBefore}`);
				if (strings.isHighSurrogate(charCodeBefore)) {
					endColumn--;
				}
			}

			const currentStartOffset = startColumn - 1;
			const currentEndOffset = endColumn - 2;

			nextStartOffset = stack.consumeLowerThan(currentStartOffset, nextStartOffset, result);

			if (stack.count === 0) {
				nextStartOffset = currentStartOffset;
			}
			stack.insert(currentEndOffset, className, metadata);
		}

		stack.consumeLowerThan(Constants.MAX_SAFE_SMALL_INTEGER, nextStartOffset, result);

		return result;
	}

}
