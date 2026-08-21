consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '../../../core/range.js';
import { Length, lengthAdd, lengthDiffNonNegative, lengthLessThanEqual, lengthOfString, lengthToObj, positionToLength, toLength } from './length.js';
import { TextLength } from '../../../core/text/textLength.js';
import { IModelContentChange } from '../../mirrorTextModel.js';

export class TextEditInfo {
	public static fromModelContentChanges(changes: IModelContentChange[]): TextEditInfo[] {
		// Must be sorted in ascending order
		consoleObservableLogger.debug(`>>> Entering fromModelContentChanges(changes=${changes})`);
		const edits = changes.map(c => {
			const range = Range.lift(c.range);
			return new TextEditInfo(
				positionToLength(range.getStartPosition()),
				positionToLength(range.getEndPosition()),
				lengthOfString(c.text)
			);
		}).reverse();
		consoleObservableLogger.debug(`<<< Exiting fromModelContentChanges(changes=${changes})`);
		return edits;
	}

	constructor(
		public readonly startOffset: Length,
		public readonly endOffset: Length,
		public readonly newLength: Length
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(startOffset=${startOffset},endOffset=${endOffset},newLength=${newLength})`);
	}

	toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `[${lengthToObj(this.startOffset)}...${lengthToObj(this.endOffset)}) -> ${lengthToObj(this.newLength)}`;
	}
}

export class BeforeEditPositionMapper {
	private nextEditIdx = 0;
	private deltaOldToNewLineCount = 0;
	private deltaOldToNewColumnCount = 0;
	private deltaLineIdxInOld = -1;
	private readonly edits: readonly TextEditInfoCache[];

	/**
	 * @param edits Must be sorted by offset in ascending order.
	*/
	constructor(
		edits: readonly TextEditInfo[],
	) {
		this.edits = edits.map(edit => TextEditInfoCache.from(edit));
	}

	/**
	 * @param offset Must be equal to or greater than the last offset this method has been called with.
	*/
	getOffsetBeforeChange(offset: Length): Length {
		consoleObservableLogger.debug(`>>> Entering getOffsetBeforeChange(offset=${offset})`);
		this.adjustNextEdit(offset);
		consoleObservableLogger.debug(`<<< Exiting getOffsetBeforeChange(offset=${offset})`);
		return this.translateCurToOld(offset);
	}

	/**
	 * @param offset Must be equal to or greater than the last offset this method has been called with.
	 * Returns null if there is no edit anymore.
	*/
	getDistanceToNextChange(offset: Length): Length | null {
		this.adjustNextEdit(offset);

		const nextEdit = this.edits[this.nextEditIdx];
		const nextChangeOffset = nextEdit ? this.translateOldToCur(nextEdit.offsetObj) : null;
		if (nextChangeOffset === null) {
			consoleObservableLogger.debug(`>>> Entering getDistanceToNextChange(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getDistanceToNextChange(offset=${offset})`);
			return null;
		}

		return lengthDiffNonNegative(offset, nextChangeOffset);
	}

	private translateOldToCur(oldOffsetObj: TextLength): Length {
		if (oldOffsetObj.lineCount === this.deltaLineIdxInOld) {
			consoleObservableLogger.debug(`>>> Entering translateOldToCur(oldOffsetObj=${oldOffsetObj})`);
			consoleObservableLogger.debug(`<<< Exiting translateOldToCur(oldOffsetObj=${oldOffsetObj})`);
			return toLength(oldOffsetObj.lineCount + this.deltaOldToNewLineCount, oldOffsetObj.columnCount + this.deltaOldToNewColumnCount);
		} else {
			return toLength(oldOffsetObj.lineCount + this.deltaOldToNewLineCount, oldOffsetObj.columnCount);
		}
	}

	private translateCurToOld(newOffset: Length): Length {
		const offsetObj = lengthToObj(newOffset);
		consoleObservableLogger.debug(`translateCurToOld(newOffset=${newOffset}): offsetObj → ${offsetObj}`);
		if (offsetObj.lineCount - this.deltaOldToNewLineCount === this.deltaLineIdxInOld) {
			consoleObservableLogger.debug(`>>> Entering translateCurToOld(newOffset=${newOffset})`);
			consoleObservableLogger.debug(`<<< Exiting translateCurToOld(newOffset=${newOffset})`);
			return toLength(offsetObj.lineCount - this.deltaOldToNewLineCount, offsetObj.columnCount - this.deltaOldToNewColumnCount);
		} else {
			return toLength(offsetObj.lineCount - this.deltaOldToNewLineCount, offsetObj.columnCount);
		}
	}

	private adjustNextEdit(offset: Length) {
		consoleObservableLogger.debug(`>>> Entering adjustNextEdit(offset=${offset})`);
		while (this.nextEditIdx < this.edits.length) {
			const nextEdit = this.edits[this.nextEditIdx];

			// After applying the edit, what is its end offset (considering all previous edits)?
			const nextEditEndOffsetInCur = this.translateOldToCur(nextEdit.endOffsetAfterObj);
			consoleObservableLogger.debug(`adjustNextEdit(offset=${offset}): nextEditEndOffsetInCur → ${nextEditEndOffsetInCur}`);

			if (lengthLessThanEqual(nextEditEndOffsetInCur, offset)) {
				// We are after the edit, skip it
				this.nextEditIdx++;

				const nextEditEndOffsetInCurObj = lengthToObj(nextEditEndOffsetInCur);
				consoleObservableLogger.debug(`adjustNextEdit(offset=${offset}): nextEditEndOffsetInCurObj → ${nextEditEndOffsetInCurObj}`);

				// Before applying the edit, what is its end offset (considering all previous edits)?
				const nextEditEndOffsetBeforeInCurObj = lengthToObj(this.translateOldToCur(nextEdit.endOffsetBeforeObj));
				consoleObservableLogger.debug(`adjustNextEdit(offset=${offset}): nextEditEndOffsetBeforeInCurObj → ${nextEditEndOffsetBeforeInCurObj}`);

				const lineDelta = nextEditEndOffsetInCurObj.lineCount - nextEditEndOffsetBeforeInCurObj.lineCount;
				this.deltaOldToNewLineCount += lineDelta;

				const previousColumnDelta = this.deltaLineIdxInOld === nextEdit.endOffsetBeforeObj.lineCount ? this.deltaOldToNewColumnCount : 0;
				const columnDelta = nextEditEndOffsetInCurObj.columnCount - nextEditEndOffsetBeforeInCurObj.columnCount;
				this.deltaOldToNewColumnCount = previousColumnDelta + columnDelta;
				this.deltaLineIdxInOld = nextEdit.endOffsetBeforeObj.lineCount;
			} else {
				// We are in or before the edit.
				consoleObservableLogger.debug(`<<< Exiting adjustNextEdit(offset=${offset})`);
				break;
			}
		}
	}
}

class TextEditInfoCache {
	static from(edit: TextEditInfo): TextEditInfoCache {
		consoleObservableLogger.debug(`>>> Entering from(edit=${edit})`);
		consoleObservableLogger.debug(`<<< Exiting from(edit=${edit})`);
		return new TextEditInfoCache(edit.startOffset, edit.endOffset, edit.newLength);
	}

	public readonly endOffsetBeforeObj: TextLength;
	public readonly endOffsetAfterObj: TextLength;
	public readonly offsetObj: TextLength;

	constructor(
		startOffset: Length,
		endOffset: Length,
		textLength: Length,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(startOffset=${startOffset},endOffset=${endOffset},textLength=${textLength})`);
		this.endOffsetBeforeObj = lengthToObj(endOffset);
		this.endOffsetAfterObj = lengthToObj(lengthAdd(startOffset, textLength));
		this.offsetObj = lengthToObj(startOffset);
	}
}
