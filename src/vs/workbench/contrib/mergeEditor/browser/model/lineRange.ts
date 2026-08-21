consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Constants } from '../../../../../base/common/uint.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { LineRange } from '../../../../../editor/common/core/ranges/lineRange.js';
import { ITextModel } from '../../../../../editor/common/model.js';

/**
 * TODO: Deprecate in favor of LineRange!
 */
export class MergeEditorLineRange extends LineRange {
	static fromLineNumbers(startLineNumber: number, endExclusiveLineNumber: number): MergeEditorLineRange {
		consoleObservableLogger.debug(`>>> Entering fromLineNumbers(startLineNumber=${startLineNumber},endExclusiveLineNumber=${endExclusiveLineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting fromLineNumbers(startLineNumber=${startLineNumber},endExclusiveLineNumber=${endExclusiveLineNumber})`);
		return MergeEditorLineRange.fromLength(startLineNumber, endExclusiveLineNumber - startLineNumber);
	}

	static fromLength(startLineNumber: number, length: number): MergeEditorLineRange {
		consoleObservableLogger.debug(`>>> Entering fromLength(startLineNumber=${startLineNumber},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting fromLength(startLineNumber=${startLineNumber},length=${length})`);
		return new MergeEditorLineRange(startLineNumber, startLineNumber + length);
	}

	public override join(other: MergeEditorLineRange): MergeEditorLineRange {
		consoleObservableLogger.debug(`>>> Entering join(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting join(other=${other})`);
		return MergeEditorLineRange.fromLineNumbers(Math.min(this.startLineNumber, other.startLineNumber), Math.max(this.endLineNumberExclusive, other.endLineNumberExclusive));
	}

	public isAfter(range: MergeEditorLineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering isAfter(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting isAfter(range=${range})`);
		return this.startLineNumber >= range.endLineNumberExclusive;
	}

	public isBefore(range: MergeEditorLineRange): boolean {
		consoleObservableLogger.debug(`>>> Entering isBefore(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting isBefore(range=${range})`);
		return range.startLineNumber >= this.endLineNumberExclusive;
	}

	public override delta(lineDelta: number): MergeEditorLineRange {
		consoleObservableLogger.debug(`>>> Entering delta(lineDelta=${lineDelta})`);
		consoleObservableLogger.debug(`<<< Exiting delta(lineDelta=${lineDelta})`);
		return MergeEditorLineRange.fromLength(this.startLineNumber + lineDelta, this.length);
	}

	public deltaEnd(delta: number): MergeEditorLineRange {
		consoleObservableLogger.debug(`>>> Entering deltaEnd(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaEnd(delta=${delta})`);
		return MergeEditorLineRange.fromLength(this.startLineNumber, this.length + delta);
	}

	public deltaStart(lineDelta: number): MergeEditorLineRange {
		consoleObservableLogger.debug(`>>> Entering deltaStart(lineDelta=${lineDelta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaStart(lineDelta=${lineDelta})`);
		return MergeEditorLineRange.fromLength(this.startLineNumber + lineDelta, this.length - lineDelta);
	}

	public getLines(model: ITextModel): string[] {
		const result = new Array(this.length);
		for (let i = 0; i < this.length; i++) {
			consoleObservableLogger.debug(`>>> Entering getLines(model=${model})`);
			result[i] = model.getLineContent(this.startLineNumber + i);
		}
		return result;
	}

	public toInclusiveRangeOrEmpty(): Range {
		if (this.isEmpty) {
			consoleObservableLogger.debug('>>> Entering toInclusiveRangeOrEmpty()');
		consoleObservableLogger.debug('<<< Exiting toInclusiveRangeOrEmpty()');
			return new Range(this.startLineNumber, 1, this.startLineNumber, 1);
		}
		return new Range(this.startLineNumber, 1, this.endLineNumberExclusive - 1, Constants.MAX_SAFE_SMALL_INTEGER);
	}
}
