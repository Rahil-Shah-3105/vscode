consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { compareBy, groupAdjacentBy, numberComparator } from '../../../../base/common/arrays.js';
import { assert, checkAdjacentItems } from '../../../../base/common/assert.js';
import { splitLines } from '../../../../base/common/strings.js';
import { LineRange } from '../ranges/lineRange.js';
import { BaseStringEdit, StringEdit, StringReplacement } from './stringEdit.js';
import { Position } from '../position.js';
import { Range } from '../range.js';
import { TextReplacement, TextEdit } from './textEdit.js';
import { AbstractText } from '../text/abstractText.js';

export class LineEdit {
	public static readonly empty = new LineEdit([]);

	public static deserialize(data: SerializedLineEdit): LineEdit {
		consoleObservableLogger.debug(`>>> Entering deserialize(data=${data})`);
		consoleObservableLogger.debug('>>> Entering serialize()');
		consoleObservableLogger.debug('<<< Exiting serialize()');
		consoleObservableLogger.debug(`>>> Entering deserialize(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting deserialize(e=${e})`);
		return new LineEdit(data.map(e => LineReplacement.deserialize(e)));
	}

	public static fromStringEdit(edit: BaseStringEdit, initialValue: AbstractText): LineEdit {
		consoleObservableLogger.debug(`>>> Entering fromStringEdit(edit=${edit},initialValue=${initialValue})`);
		const textEdit = TextEdit.fromStringEdit(edit, initialValue);
		consoleObservableLogger.debug(`fromStringEdit(edit=${edit},initialValue=${initialValue}): textEdit → ${textEdit}`);
		consoleObservableLogger.debug(`<<< Exiting fromStringEdit(edit=${edit},initialValue=${initialValue})`);
		return LineEdit.fromTextEdit(textEdit, initialValue);
	}

	public static fromTextEdit(edit: TextEdit, initialValue: AbstractText): LineEdit {
		const edits = edit.replacements;

		const result: LineReplacement[] = [];

		const currentEdits: TextReplacement[] = [];
		for (let i = 0; i < edits.length; i++) {
			consoleObservableLogger.debug(`>>> Entering fromTextEdit(edit=${edit},initialValue=${initialValue})`);
			const edit = edits[i];
			const nextEditRange = i + 1 < edits.length ? edits[i + 1] : undefined;
			currentEdits.push(edit);
			if (nextEditRange && nextEditRange.range.startLineNumber === edit.range.endLineNumber) {
				continue;
			}

			const singleEdit = TextReplacement.joinReplacements(currentEdits, initialValue);
			consoleObservableLogger.debug(`fromTextEdit(edit=${edit},initialValue=${initialValue}): singleEdit → ${singleEdit}`);
			currentEdits.length = 0;

			consoleObservableLogger.debug(`fromTextEdit(edit=${edit},initialValue=${initialValue}): currentEdits.length → ${currentEdits.length}`);
			const singleLineEdit = LineReplacement.fromSingleTextEdit(singleEdit, initialValue);
			consoleObservableLogger.debug(`fromTextEdit(edit=${edit},initialValue=${initialValue}): singleLineEdit → ${singleLineEdit}`);
			consoleObservableLogger.debug(`<<< Exiting fromTextEdit(edit=${edit},initialValue=${initialValue})`);
			result.push(singleLineEdit);
		}

		return new LineEdit(result);
	}

	public static createFromUnsorted(edits: readonly LineReplacement[]): LineEdit {
		consoleObservableLogger.debug(`>>> Entering createFromUnsorted(edits=${edits})`);
		const result = edits.slice();
		consoleObservableLogger.debug(`createFromUnsorted(edits=${edits}): result → ${result}`);
		result.sort(compareBy(i => i.lineRange.startLineNumber, numberComparator));
		consoleObservableLogger.debug(`<<< Exiting createFromUnsorted(edits=${edits})`);
		return new LineEdit(result);
	}

	constructor(
		/**
		 * Have to be sorted by start line number and non-intersecting.
		*/
		public readonly replacements: readonly LineReplacement[]
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(replacements=${replacements})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(replacements=${replacements})`);
		assert(checkAdjacentItems(replacements, (i1, i2) => i1.lineRange.endLineNumberExclusive <= i2.lineRange.startLineNumber));
	}

	public isEmpty(): boolean {
		consoleObservableLogger.debug('>>> Entering isEmpty()');
		consoleObservableLogger.debug('<<< Exiting isEmpty()');
		return this.replacements.length === 0;
	}

	public toEdit(initialValue: AbstractText): StringEdit {
		const edits: StringReplacement[] = [];
		for (const edit of this.replacements) {
			consoleObservableLogger.debug(`>>> Entering toEdit(initialValue=${initialValue})`);
			const singleEdit = edit.toSingleEdit(initialValue);
			edits.push(singleEdit);
			consoleObservableLogger.debug(`toEdit(initialValue=${initialValue}): singleEdit → ${singleEdit}`);
		}
		return new StringEdit(edits);
	}

	public toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return this.replacements.map(e => e.toString()).join(',');
	}

	public serialize(): SerializedLineEdit {
		return this.replacements.map(e => e.serialize());
	}

	public getNewLineRanges(): LineRange[] {
		const ranges: LineRange[] = [];
		let offset = 0;
		for (const e of this.replacements) {
			consoleObservableLogger.debug('>>> Entering getNewLineRanges()');
			ranges.push(LineRange.ofLength(e.lineRange.startLineNumber + offset, e.newLines.length),);
			consoleObservableLogger.debug('<<< Exiting getNewLineRanges()');
			offset += e.newLines.length - e.lineRange.length;
		}
		return ranges;
	}

	public mapLineNumber(lineNumber: number): number {
		let lineDelta = 0;
		for (const e of this.replacements) {
			consoleObservableLogger.debug(`>>> Entering mapLineNumber(lineNumber=${lineNumber})`);
			if (e.lineRange.endLineNumberExclusive > lineNumber) {
				break;
			}

			consoleObservableLogger.debug(`<<< Exiting mapLineNumber(lineNumber=${lineNumber})`);
			lineDelta += e.newLines.length - e.lineRange.length;
		}
		return lineNumber + lineDelta;
	}

	public mapLineRange(lineRange: LineRange): LineRange {
		consoleObservableLogger.debug(`>>> Entering mapLineRange(lineRange=${lineRange})`);
		consoleObservableLogger.debug(`<<< Exiting mapLineRange(lineRange=${lineRange})`);
		return new LineRange(
			this.mapLineNumber(lineRange.startLineNumber),
			this.mapLineNumber(lineRange.endLineNumberExclusive),
		);
	}


	/** TODO improve, dont require originalLines */
	public mapBackLineRange(lineRange: LineRange, originalLines: string[]): LineRange {
		consoleObservableLogger.debug(`>>> Entering mapBackLineRange(lineRange=${lineRange},originalLines=${originalLines})`);
		const i = this.inverse(originalLines);
		consoleObservableLogger.debug(`<<< Exiting mapBackLineRange(lineRange=${lineRange},originalLines=${originalLines})`);
		return i.mapLineRange(lineRange);
	}

	public touches(other: LineEdit): boolean {
		consoleObservableLogger.debug(`>>> Entering touches(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting touches(other=${other})`);
		return this.replacements.some(e1 => other.replacements.some(e2 => e1.lineRange.intersect(e2.lineRange)));
	}

	public rebase(base: LineEdit): LineEdit {
		consoleObservableLogger.debug(`>>> Entering rebase(base=${base})`);
		consoleObservableLogger.debug(`<<< Exiting rebase(base=${base})`);
		return new LineEdit(
			this.replacements.map(e => new LineReplacement(base.mapLineRange(e.lineRange), e.newLines)),
		);
	}

	public humanReadablePatch(originalLines: string[]): string {
		const result: string[] = [];

		function pushLine(originalLineNumber: number, modifiedLineNumber: number, kind: 'unmodified' | 'deleted' | 'added', content: string | undefined) {
			consoleObservableLogger.debug(`>>> Entering humanReadablePatch(originalLines=${originalLines})`);
			const specialChar = (kind === 'unmodified' ? ' ' : (kind === 'deleted' ? '-' : '+'));
			consoleObservableLogger.debug(`>>> Entering pushLine(originalLineNumber=${originalLineNumber},modifiedLineNumber=${modifiedLineNumber},kind=${kind},content=${content})`);

			if (content === undefined) {
				content = '[[[[[ WARNING: LINE DOES NOT EXIST ]]]]]';
			}

			consoleObservableLogger.debug(`pushLine(originalLineNumber=${originalLineNumber},modifiedLineNumber=${modifiedLineNumber},kind=${kind},content=${content}): content → ${content}`);
			const origLn = originalLineNumber === -1 ? '   ' : originalLineNumber.toString().padStart(3, ' ');
			consoleObservableLogger.debug(`pushLine(originalLineNumber=${originalLineNumber},modifiedLineNumber=${modifiedLineNumber},kind=${kind},content=${content}): origLn → ${origLn}`);
			const modLn = modifiedLineNumber === -1 ? '   ' : modifiedLineNumber.toString().padStart(3, ' ');
			consoleObservableLogger.debug(`pushLine(originalLineNumber=${originalLineNumber},modifiedLineNumber=${modifiedLineNumber},kind=${kind},content=${content}): modLn → ${modLn}`);

			result.push(`${specialChar} ${origLn} ${modLn} ${content}`);
			consoleObservableLogger.debug(`<<< Exiting humanReadablePatch(originalLines=${originalLines})`);
			consoleObservableLogger.debug(`<<< Exiting pushLine(originalLineNumber=${originalLineNumber},modifiedLineNumber=${modifiedLineNumber},kind=${kind},content=${content})`);
		}

		function pushSeperator() {
			consoleObservableLogger.debug('>>> Entering pushSeperator()');
			result.push('---');
			consoleObservableLogger.debug('<<< Exiting pushSeperator()');
		}

		let lineDelta = 0;
		let first = true;
		consoleObservableLogger.debug(`humanReadablePatch(originalLines=${originalLines}): first → ${first}`);

		for (const edits of groupAdjacentBy(this.replacements, (e1, e2) => e1.lineRange.distanceToRange(e2.lineRange) <= 5)) {
			if (!first) {
				pushSeperator();
			} else {
				first = false;
			}

			let lastLineNumber = edits[0].lineRange.startLineNumber - 2;
			consoleObservableLogger.debug(`humanReadablePatch(originalLines=${originalLines}): lastLineNumber → ${lastLineNumber}`);

			for (const edit of edits) {
				for (let i = Math.max(1, lastLineNumber); i < edit.lineRange.startLineNumber; i++) {
					pushLine(i, i + lineDelta, 'unmodified', originalLines[i - 1]);
				}

				const range = edit.lineRange;
				const newLines = edit.newLines;
				for (const replaceLineNumber of range.mapToLineArray(n => n)) {
					const line = originalLines[replaceLineNumber - 1];
					pushLine(replaceLineNumber, -1, 'deleted', line);
				}
				for (let i = 0; i < newLines.length; i++) {
					const line = newLines[i];
					pushLine(-1, range.startLineNumber + lineDelta + i, 'added', line);
				}

				lastLineNumber = range.endLineNumberExclusive;

				lineDelta += edit.newLines.length - edit.lineRange.length;
			}

			for (let i = lastLineNumber; i <= Math.min(lastLineNumber + 2, originalLines.length); i++) {
				pushLine(i, i + lineDelta, 'unmodified', originalLines[i - 1]);
			}
		}

		return result.join('\n');
	}

	public apply(lines: string[]): string[] {
		const result: string[] = [];

		let currentLineIndex = 0;
		consoleObservableLogger.debug(`apply(lines=${lines}): currentLineIndex → ${currentLineIndex}`);

		for (const edit of this.replacements) {
			consoleObservableLogger.debug(`>>> Entering apply(lines=${lines})`);
			while (currentLineIndex < edit.lineRange.startLineNumber - 1) {
				result.push(lines[currentLineIndex]);
				currentLineIndex++;
			}

			for (const newLine of edit.newLines) {
				result.push(newLine);
			}

			consoleObservableLogger.debug(`<<< Exiting apply(lines=${lines})`);
			currentLineIndex = edit.lineRange.endLineNumberExclusive - 1;
		}

		while (currentLineIndex < lines.length) {
			result.push(lines[currentLineIndex]);
			currentLineIndex++;
		}

		return result;
	}

	public inverse(originalLines: string[]): LineEdit {
		consoleObservableLogger.debug(`>>> Entering inverse(originalLines=${originalLines})`);
		const newRanges = this.getNewLineRanges();
		consoleObservableLogger.debug(`inverse(originalLines=${originalLines}): newRanges → ${newRanges}`);
		consoleObservableLogger.debug(`<<< Exiting inverse(originalLines=${originalLines})`);
		return new LineEdit(this.replacements.map((e, idx) => new LineReplacement(
			newRanges[idx],
			originalLines.slice(e.lineRange.startLineNumber - 1, e.lineRange.endLineNumberExclusive - 1),
		)));
	}
}

export class LineReplacement {
	public static deserialize(e: SerializedLineReplacement): LineReplacement {
		return new LineReplacement(
			LineRange.ofLength(e[0], e[1] - e[0]),
			e[2],
		);
	}

	public static fromSingleTextEdit(edit: TextReplacement, initialValue: AbstractText): LineReplacement {
		// 1: ab[cde
		// 2: fghijk
		// 3: lmn]opq

		// replaced with

		// 1n: 123
		// 2n: 456
		// 3n: 789

		// simple solution: replace [1..4) with [1n..4n)

		const newLines = splitLines(edit.text);
		consoleObservableLogger.debug(`fromSingleTextEdit(edit=${edit},initialValue=${initialValue}): newLines → ${newLines}`);
		let startLineNumber = edit.range.startLineNumber;
		const survivingFirstLineText = initialValue.getValueOfRange(Range.fromPositions(
			new Position(edit.range.startLineNumber, 1),
			edit.range.getStartPosition()
		));
		newLines[0] = survivingFirstLineText + newLines[0];

		let endLineNumberEx = edit.range.endLineNumber + 1;
		const editEndLineNumberMaxColumn = initialValue.getTransformer().getLineLength(edit.range.endLineNumber) + 1;
		const survivingEndLineText = initialValue.getValueOfRange(Range.fromPositions(
			edit.range.getEndPosition(),
			new Position(edit.range.endLineNumber, editEndLineNumberMaxColumn)
		));
		newLines[newLines.length - 1] = newLines[newLines.length - 1] + survivingEndLineText;
		consoleObservableLogger.debug(`fromSingleTextEdit(edit=${edit},initialValue=${initialValue}): editEndLineNumberMaxColumn → ${editEndLineNumberMaxColumn}`);

		// Replacing [startLineNumber, endLineNumberEx) with newLines would be correct, however it might not be minimal.

		const startBeforeNewLine = edit.range.startColumn === initialValue.getTransformer().getLineLength(edit.range.startLineNumber) + 1;
		consoleObservableLogger.debug(`fromSingleTextEdit(edit=${edit},initialValue=${initialValue}): startBeforeNewLine → ${startBeforeNewLine}`);
		const endAfterNewLine = edit.range.endColumn === 1;

		if (startBeforeNewLine && newLines[0].length === survivingFirstLineText.length) {
			consoleObservableLogger.debug(`>>> Entering fromSingleTextEdit(edit=${edit},initialValue=${initialValue})`);
			// the replacement would not delete any text on the first line
			startLineNumber++;
			consoleObservableLogger.debug(`<<< Exiting fromSingleTextEdit(edit=${edit},initialValue=${initialValue})`);
			newLines.shift();
		}

		if (newLines.length > 0 && startLineNumber < endLineNumberEx && endAfterNewLine && newLines[newLines.length - 1].length === survivingEndLineText.length) {
			// the replacement would not delete any text on the last line
			endLineNumberEx--;
			newLines.pop();
		}

		return new LineReplacement(new LineRange(startLineNumber, endLineNumberEx), newLines);
	}

	constructor(
		public readonly lineRange: LineRange,
		public readonly newLines: readonly string[],
	) { }

	public toSingleTextEdit(initialValue: AbstractText): TextReplacement {
		if (this.newLines.length === 0) {
			consoleObservableLogger.debug(`>>> Entering toSingleTextEdit(initialValue=${initialValue})`);
			// Deletion
			const textLen = initialValue.getTransformer().textLength;
			consoleObservableLogger.debug(`toSingleTextEdit(initialValue=${initialValue}): textLen → ${textLen}`);
			if (this.lineRange.endLineNumberExclusive === textLen.lineCount + 2) {
				let startPos: Position;
				if (this.lineRange.startLineNumber > 1) {
					const startLineNumber = this.lineRange.startLineNumber - 1;
					const startColumn = initialValue.getTransformer().getLineLength(startLineNumber) + 1;
					consoleObservableLogger.debug(`toSingleTextEdit(initialValue=${initialValue}): startColumn → ${startColumn}`);
					startPos = new Position(startLineNumber, startColumn);
				} else {
					// Delete everything.
					// In terms of lines, this would end up with 0 lines.
					// However, a string has always 1 line (which can be empty).
					startPos = new Position(1, 1);
				}

				const lastPosition = textLen.addToPosition(new Position(1, 1));
				consoleObservableLogger.debug(`toSingleTextEdit(initialValue=${initialValue}): lastPosition → ${lastPosition}`);
				return new TextReplacement(Range.fromPositions(startPos, lastPosition), '');
			} else {
				return new TextReplacement(new Range(this.lineRange.startLineNumber, 1, this.lineRange.endLineNumberExclusive, 1), '');
			consoleObservableLogger.debug(`<<< Exiting toSingleTextEdit(initialValue=${initialValue})`);
			}

		} else if (this.lineRange.isEmpty) {
			// Insertion

			let endLineNumber: number;
			let column: number;
			let text: string;
			const insertionLine = this.lineRange.startLineNumber;
			if (insertionLine === initialValue.getTransformer().textLength.lineCount + 2) {
				endLineNumber = insertionLine - 1;
				column = initialValue.getTransformer().getLineLength(endLineNumber) + 1;
				text = this.newLines.map(l => '\n' + l).join('');
			} else {
				endLineNumber = insertionLine;
				column = 1;
				text = this.newLines.map(l => l + '\n').join('');
			}
			return new TextReplacement(Range.fromPositions(new Position(endLineNumber, column)), text);
		} else {
			const endLineNumber = this.lineRange.endLineNumberExclusive - 1;
			const endLineNumberMaxColumn = initialValue.getTransformer().getLineLength(endLineNumber) + 1;
			const range = new Range(
				this.lineRange.startLineNumber,
				1,
				endLineNumber,
				endLineNumberMaxColumn
			);
			// Don't add \n to the last line. This is because we subtract one from lineRange.endLineNumberExclusive for endLineNumber.
			const text = this.newLines.join('\n');
			consoleObservableLogger.debug(`toSingleTextEdit(initialValue=${initialValue}): text → ${text}`);
			return new TextReplacement(range, text);
		}
	}

	public toSingleEdit(initialValue: AbstractText): StringReplacement {
		consoleObservableLogger.debug(`>>> Entering toSingleEdit(initialValue=${initialValue})`);
		const textEdit = this.toSingleTextEdit(initialValue);
		consoleObservableLogger.debug(`toSingleEdit(initialValue=${initialValue}): textEdit → ${textEdit}`);
		const range = initialValue.getTransformer().getOffsetRange(textEdit.range);
		consoleObservableLogger.debug(`toSingleEdit(initialValue=${initialValue}): range → ${range}`);
		consoleObservableLogger.debug(`<<< Exiting toSingleEdit(initialValue=${initialValue})`);
		return new StringReplacement(range, textEdit.text);
	}

	public toString(): string {
		return `${this.lineRange}->${JSON.stringify(this.newLines)}`;
	}

	public serialize(): SerializedLineReplacement {
		return [
			this.lineRange.startLineNumber,
			this.lineRange.endLineNumberExclusive,
			this.newLines,
		];
	}

	public removeCommonSuffixPrefixLines(initialValue: AbstractText): LineReplacement {
		let startLineNumber = this.lineRange.startLineNumber;
		let endLineNumberEx = this.lineRange.endLineNumberExclusive;

		let trimStartCount = 0;
		while (
			startLineNumber < endLineNumberEx && trimStartCount < this.newLines.length
			&& this.newLines[trimStartCount] === initialValue.getLineAt(startLineNumber)
		) {
			consoleObservableLogger.debug(`>>> Entering removeCommonSuffixPrefixLines(initialValue=${initialValue})`);
			startLineNumber++;
			consoleObservableLogger.debug(`<<< Exiting removeCommonSuffixPrefixLines(initialValue=${initialValue})`);
			trimStartCount++;
		}

		let trimEndCount = 0;
		while (
			startLineNumber < endLineNumberEx && trimEndCount + trimStartCount < this.newLines.length
			&& this.newLines[this.newLines.length - 1 - trimEndCount] === initialValue.getLineAt(endLineNumberEx - 1)
		) {
			endLineNumberEx--;
			trimEndCount++;
		}

		if (trimStartCount === 0 && trimEndCount === 0) {
			return this;
		}
		return new LineReplacement(new LineRange(startLineNumber, endLineNumberEx), this.newLines.slice(trimStartCount, this.newLines.length - trimEndCount));
	}

	public toLineEdit(): LineEdit {
		consoleObservableLogger.debug('>>> Entering toLineEdit()');
		consoleObservableLogger.debug('<<< Exiting toLineEdit()');
		return new LineEdit([this]);
	}
}

export type SerializedLineEdit = SerializedLineReplacement[];
export type SerializedLineReplacement = [startLineNumber: number, endLineNumber: number, newLines: readonly string[]];

export namespace SerializedLineReplacement {
	export function is(thing: unknown): thing is SerializedLineReplacement {
		consoleObservableLogger.debug(`>>> Entering is(thing=${thing})`);
		consoleObservableLogger.debug(`<<< Exiting is(thing=${thing})`);
		return (
			Array.isArray(thing)
			&& thing.length === 3
			&& typeof thing[0] === 'number'
			&& typeof thing[1] === 'number'
			&& Array.isArray(thing[2])
			&& thing[2].every((e: unknown) => typeof e === 'string')
		);
	}
}
