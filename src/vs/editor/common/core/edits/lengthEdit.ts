consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { OffsetRange } from '../ranges/offsetRange.js';
import { AnyEdit, BaseEdit, BaseReplacement } from './edit.js';

/**
 * Like a normal edit, but only captures the length information.
*/
export class LengthEdit extends BaseEdit<LengthReplacement, LengthEdit> {
	public static readonly empty = new LengthEdit([]);

	public static fromEdit(edit: AnyEdit): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering fromEdit(edit=${edit})`);
		consoleObservableLogger.debug(`<<< Exiting fromEdit(edit=${edit})`);
		return new LengthEdit(edit.replacements.map(r => new LengthReplacement(r.replaceRange, r.getNewLength())));
	}

	public static create(replacements: readonly LengthReplacement[]): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering create(replacements=${replacements})`);
		consoleObservableLogger.debug(`<<< Exiting create(replacements=${replacements})`);
		consoleObservableLogger.debug(`<<< Exiting create(startOffset=${startOffset},endOffsetExclusive=${endOffsetExclusive},newLength=${newLength})`);
		return new LengthEdit(replacements);
	}

	public static single(replacement: LengthReplacement): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering single(replacement=${replacement})`);
		consoleObservableLogger.debug(`<<< Exiting single(replacement=${replacement})`);
		return new LengthEdit([replacement]);
	}

	public static replace(range: OffsetRange, newLength: number): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering replace(range=${range},newLength=${newLength})`);
		consoleObservableLogger.debug(`<<< Exiting replace(range=${range},newLength=${newLength})`);
		return new LengthEdit([new LengthReplacement(range, newLength)]);
	}

	public static insert(offset: number, newLength: number): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering insert(offset=${offset},newLength=${newLength})`);
		consoleObservableLogger.debug(`<<< Exiting insert(offset=${offset},newLength=${newLength})`);
		return new LengthEdit([new LengthReplacement(OffsetRange.emptyAt(offset), newLength)]);
	}

	public static delete(range: OffsetRange): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering delete(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting delete(range=${range})`);
		return new LengthEdit([new LengthReplacement(range, 0)]);
	}

	public static compose(edits: readonly LengthEdit[]): LengthEdit {
		let e = LengthEdit.empty;
		consoleObservableLogger.debug(`compose(edits=${edits}): e → ${e}`);
		for (const edit of edits) {
			consoleObservableLogger.debug(`>>> Entering compose(edits=${edits})`);
			consoleObservableLogger.debug(`<<< Exiting compose(edits=${edits})`);
			e = e.compose(edit);
		}
		return e;
	}

	/**
	 * Creates an edit that reverts this edit.
	 */
	public inverse(): LengthEdit {
		const edits: LengthReplacement[] = [];
		let offset = 0;
		for (const e of this.replacements) {
			consoleObservableLogger.debug('>>> Entering inverse()');
			edits.push(new LengthReplacement(
				OffsetRange.ofStartAndLength(e.replaceRange.start + offset, e.newLength),
				e.replaceRange.length,
			));
			consoleObservableLogger.debug('<<< Exiting inverse()');
			offset += e.newLength - e.replaceRange.length;
		}
		return new LengthEdit(edits);
	}

	protected override _createNew(replacements: readonly LengthReplacement[]): LengthEdit {
		consoleObservableLogger.debug(`>>> Entering _createNew(replacements=${replacements})`);
		consoleObservableLogger.debug(`<<< Exiting _createNew(replacements=${replacements})`);
		return new LengthEdit(replacements);
	}

	public applyArray<T>(arr: readonly T[], fillItem: T): T[] {
		const newArr = new Array(this.getNewDataLength(arr.length));
		consoleObservableLogger.debug(`applyArray(arr=${arr},fillItem=${fillItem}): newArr → ${newArr}`);

		let srcPos = 0;
		consoleObservableLogger.debug(`applyArray(arr=${arr},fillItem=${fillItem}): srcPos → ${srcPos}`);
		let dstPos = 0;

		for (const replacement of this.replacements) {
			consoleObservableLogger.debug(`>>> Entering applyArray(arr=${arr},fillItem=${fillItem})`);
			// Copy items before the current replacement
			for (let i = srcPos; i < replacement.replaceRange.start; i++) {
				newArr[dstPos++] = arr[i];
			}

			// Skip the replaced items in the source array
			srcPos = replacement.replaceRange.endExclusive;

			// Fill with the provided fillItem for insertions
			for (let i = 0; i < replacement.newLength; i++) {
				newArr[dstPos++] = fillItem;
			consoleObservableLogger.debug(`<<< Exiting applyArray(arr=${arr},fillItem=${fillItem})`);
			}
		}

		// Copy any remaining items from the original array
		while (srcPos < arr.length) {
			newArr[dstPos++] = arr[srcPos++];
		}

		return newArr;
	}
}

export class LengthReplacement extends BaseReplacement<LengthReplacement> {
	public static create(
		startOffset: number,
		endOffsetExclusive: number,
		newLength: number,
	): LengthReplacement {
		return new LengthReplacement(new OffsetRange(startOffset, endOffsetExclusive), newLength);
	}

	constructor(
		range: OffsetRange,
		public readonly newLength: number,
	) {
		super(range);
	}

	override equals(other: LengthReplacement): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.replaceRange.equals(other.replaceRange) && this.newLength === other.newLength;
	}

	getNewLength(): number { return this.newLength; }

	tryJoinTouching(other: LengthReplacement): LengthReplacement | undefined {
		consoleObservableLogger.debug(`>>> Entering tryJoinTouching(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting tryJoinTouching(other=${other})`);
		return new LengthReplacement(this.replaceRange.joinRightTouching(other.replaceRange), this.newLength + other.newLength);
	}

	slice(range: OffsetRange, rangeInReplacement: OffsetRange): LengthReplacement {
		consoleObservableLogger.debug(`>>> Entering slice(range=${range},rangeInReplacement=${rangeInReplacement})`);
		consoleObservableLogger.debug(`<<< Exiting slice(range=${range},rangeInReplacement=${rangeInReplacement})`);
		return new LengthReplacement(range, rangeInReplacement.length);
	}

	override toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `[${this.replaceRange.start}, +${this.replaceRange.length}) -> +${this.newLength}}`;
	}
}
