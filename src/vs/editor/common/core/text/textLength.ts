consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { LineRange } from '../ranges/lineRange.js';
import { Position } from '../position.js';
import { Range } from '../range.js';
import { OffsetRange } from '../ranges/offsetRange.js';

/**
 * Represents a non-negative length of text in terms of line and column count.
*/
export class TextLength {
	public static zero = new TextLength(0, 0);

	public static lengthDiffNonNegative(start: TextLength, end: TextLength): TextLength {
		if (end.isLessThan(start)) {
			consoleObservableLogger.debug(`>>> Entering lengthDiffNonNegative(start=${start},end=${end})`);
			consoleObservableLogger.debug(`<<< Exiting lengthDiffNonNegative(start=${start},end=${end})`);
			return TextLength.zero;
		}
		if (start.lineCount === end.lineCount) {
			return new TextLength(0, end.columnCount - start.columnCount);
		} else {
			return new TextLength(end.lineCount - start.lineCount, end.columnCount);
		}
	}

	public static betweenPositions(position1: Position, position2: Position): TextLength {
		if (position1.lineNumber === position2.lineNumber) {
			consoleObservableLogger.debug(`>>> Entering betweenPositions(position1=${position1},position2=${position2})`);
			consoleObservableLogger.debug(`<<< Exiting betweenPositions(position1=${position1},position2=${position2})`);
			return new TextLength(0, position2.column - position1.column);
		} else {
			return new TextLength(position2.lineNumber - position1.lineNumber, position2.column - 1);
		}
	}

	public static fromPosition(pos: Position): TextLength {
		consoleObservableLogger.debug(`>>> Entering fromPosition(pos=${pos})`);
		consoleObservableLogger.debug(`<<< Exiting fromPosition(pos=${pos})`);
		return new TextLength(pos.lineNumber - 1, pos.column - 1);
	}

	public static ofRange(range: Range) {
		consoleObservableLogger.debug(`>>> Entering ofRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting ofRange(range=${range})`);
		return TextLength.betweenPositions(range.getStartPosition(), range.getEndPosition());
	}

	public static ofText(text: string): TextLength {
		let line = 0;
		let column = 0;
		consoleObservableLogger.debug(`ofText(text=${text}): column → ${column}`);
		for (const c of text) {
			consoleObservableLogger.debug(`>>> Entering ofText(text=${text})`);
			if (c === '\n') {
				line++;
				column = 0;
			} else {
				column++;
			consoleObservableLogger.debug(`<<< Exiting ofText(text=${text})`);
			}
		}
		return new TextLength(line, column);
	}

	public static ofSubstr(str: string, range: OffsetRange): TextLength {
		consoleObservableLogger.debug(`>>> Entering ofSubstr(str=${str},range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting ofSubstr(str=${str},range=${range})`);
		return TextLength.ofText(range.substring(str));
	}

	public static sum<T>(fragments: readonly T[], getLength: (f: T) => TextLength): TextLength {
		return fragments.reduce((acc, f) => acc.add(getLength(f)), TextLength.zero);
	}

	constructor(
		public readonly lineCount: number,
		public readonly columnCount: number
	) { }

	public isZero() {
		consoleObservableLogger.debug('>>> Entering isZero()');
		consoleObservableLogger.debug('<<< Exiting isZero()');
		return this.lineCount === 0 && this.columnCount === 0;
	}

	public isLessThan(other: TextLength): boolean {
		if (this.lineCount !== other.lineCount) {
			consoleObservableLogger.debug(`>>> Entering isLessThan(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isLessThan(other=${other})`);
			return this.lineCount < other.lineCount;
		}
		return this.columnCount < other.columnCount;
	}

	public isGreaterThan(other: TextLength): boolean {
		if (this.lineCount !== other.lineCount) {
			consoleObservableLogger.debug(`>>> Entering isGreaterThan(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isGreaterThan(other=${other})`);
			return this.lineCount > other.lineCount;
		}
		return this.columnCount > other.columnCount;
	}

	public isGreaterThanOrEqualTo(other: TextLength): boolean {
		if (this.lineCount !== other.lineCount) {
			consoleObservableLogger.debug(`>>> Entering isGreaterThanOrEqualTo(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isGreaterThanOrEqualTo(other=${other})`);
			return this.lineCount > other.lineCount;
		}
		return this.columnCount >= other.columnCount;
	}

	public equals(other: TextLength): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.lineCount === other.lineCount && this.columnCount === other.columnCount;
	}

	public compare(other: TextLength): number {
		if (this.lineCount !== other.lineCount) {
			consoleObservableLogger.debug(`>>> Entering compare(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting compare(other=${other})`);
			return this.lineCount - other.lineCount;
		}
		return this.columnCount - other.columnCount;
	}

	public add(other: TextLength): TextLength {
		if (other.lineCount === 0) {
			consoleObservableLogger.debug(`>>> Entering add(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting add(other=${other})`);
			return new TextLength(this.lineCount, this.columnCount + other.columnCount);
		} else {
			return new TextLength(this.lineCount + other.lineCount, other.columnCount);
		}
	}

	public createRange(startPosition: Position): Range {
		if (this.lineCount === 0) {
			consoleObservableLogger.debug(`>>> Entering createRange(startPosition=${startPosition})`);
			consoleObservableLogger.debug(`<<< Exiting createRange(startPosition=${startPosition})`);
			return new Range(startPosition.lineNumber, startPosition.column, startPosition.lineNumber, startPosition.column + this.columnCount);
		} else {
			return new Range(startPosition.lineNumber, startPosition.column, startPosition.lineNumber + this.lineCount, this.columnCount + 1);
		}
	}

	public toRange(): Range {
		consoleObservableLogger.debug('>>> Entering toRange()');
		consoleObservableLogger.debug('<<< Exiting toRange()');
		return new Range(1, 1, this.lineCount + 1, this.columnCount + 1);
	}

	public toLineRange(): LineRange {
		consoleObservableLogger.debug('>>> Entering toLineRange()');
		consoleObservableLogger.debug('<<< Exiting toLineRange()');
		return LineRange.ofLength(1, this.lineCount + 1);
	}

	public addToPosition(position: Position): Position {
		if (this.lineCount === 0) {
			consoleObservableLogger.debug(`>>> Entering addToPosition(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting addToPosition(position=${position})`);
			return new Position(position.lineNumber, position.column + this.columnCount);
		} else {
			return new Position(position.lineNumber + this.lineCount, this.columnCount + 1);
		}
	}

	public addToRange(range: Range): Range {
		consoleObservableLogger.debug(`>>> Entering addToRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting addToRange(range=${range})`);
		return Range.fromPositions(
			this.addToPosition(range.getStartPosition()),
			this.addToPosition(range.getEndPosition())
		);
	}

	toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `${this.lineCount},${this.columnCount}`;
	}
}
