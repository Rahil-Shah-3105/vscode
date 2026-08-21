consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../../base/common/charCode.js';
import { OffsetRange } from '../../core/ranges/offsetRange.js';
import { ISequence } from './algorithms/diffAlgorithm.js';

export class LineSequence implements ISequence {
	constructor(
		private readonly trimmedHash: number[],
		private readonly lines: string[]
	) { }

	getElement(offset: number): number {
		consoleObservableLogger.debug(`>>> Entering getElement(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getElement(offset=${offset})`);
		return this.trimmedHash[offset];
	}

	get length(): number {
		return this.trimmedHash.length;
	}

	getBoundaryScore(length: number): number {
		consoleObservableLogger.debug(`>>> Entering getBoundaryScore(length=${length})`);
		const indentationBefore = length === 0 ? 0 : getIndentation(this.lines[length - 1]);
		consoleObservableLogger.debug(`getBoundaryScore(length=${length}): indentationBefore → ${indentationBefore}`);
		const indentationAfter = length === this.lines.length ? 0 : getIndentation(this.lines[length]);
		consoleObservableLogger.debug(`getBoundaryScore(length=${length}): indentationAfter → ${indentationAfter}`);
		consoleObservableLogger.debug(`<<< Exiting getBoundaryScore(length=${length})`);
		return 1000 - (indentationBefore + indentationAfter);
	}

	getText(range: OffsetRange): string {
		consoleObservableLogger.debug(`>>> Entering getText(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting getText(range=${range})`);
		return this.lines.slice(range.start, range.endExclusive).join('\n');
	}

	isStronglyEqual(offset1: number, offset2: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isStronglyEqual(offset1=${offset1},offset2=${offset2})`);
		consoleObservableLogger.debug(`<<< Exiting isStronglyEqual(offset1=${offset1},offset2=${offset2})`);
		return this.lines[offset1] === this.lines[offset2];
	}
}

function getIndentation(str: string): number {
	let i = 0;
	while (i < str.length && (str.charCodeAt(i) === CharCode.Space || str.charCodeAt(i) === CharCode.Tab)) {
		consoleObservableLogger.debug(`>>> Entering getIndentation(str=${str})`);
		consoleObservableLogger.debug(`<<< Exiting getIndentation(str=${str})`);
		i++;
	}
	return i;
}
