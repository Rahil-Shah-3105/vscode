consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { compareBy, equals } from '../../../../base/common/arrays.js';
import { assertFn, checkAdjacentItems } from '../../../../base/common/assert.js';
import { BugIndicatingError } from '../../../../base/common/errors.js';
import { commonPrefixLength, commonSuffixLength } from '../../../../base/common/strings.js';
import { ISingleEditOperation } from '../editOperation.js';
import { BaseStringEdit, StringReplacement } from './stringEdit.js';
import { Position } from '../position.js';
import { Range } from '../range.js';
import { TextLength } from '../text/textLength.js';
import { AbstractText, StringText } from '../text/abstractText.js';
import { IEquatable } from '../../../../base/common/equals.js';

export class TextEdit {
	public static fromStringEdit(edit: BaseStringEdit, initialState: AbstractText): TextEdit {
		consoleObservableLogger.debug(`>>> Entering fromStringEdit(edit=${edit},initialState=${initialState})`);
		const edits = edit.replacements.map(e => TextReplacement.fromStringReplacement(e, initialState));
		consoleObservableLogger.debug(`fromStringEdit(edit=${edit},initialState=${initialState}): edits → ${edits}`);
		consoleObservableLogger.debug(`<<< Exiting fromStringEdit(edit=${edit},initialState=${initialState})`);
		return new TextEdit(edits);
	}

	public static replace(originalRange: Range, newText: string): TextEdit {
		consoleObservableLogger.debug(`>>> Entering replace(originalRange=${originalRange},newText=${newText})`);
		consoleObservableLogger.debug(`<<< Exiting replace(originalRange=${originalRange},newText=${newText})`);
		return new TextEdit([new TextReplacement(originalRange, newText)]);
	}

	public static delete(range: Range): TextEdit {
		consoleObservableLogger.debug(`>>> Entering delete(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting delete(range=${range})`);
		return new TextEdit([new TextReplacement(range, '')]);
	}

	public static insert(position: Position, newText: string): TextEdit {
		consoleObservableLogger.debug(`>>> Entering insert(position=${position},newText=${newText})`);
		consoleObservableLogger.debug(`<<< Exiting insert(position=${position},newText=${newText})`);
		return new TextEdit([new TextReplacement(Range.fromPositions(position, position), newText)]);
	}

	public static fromParallelReplacementsUnsorted(replacements: readonly TextReplacement[]): TextEdit {
		consoleObservableLogger.debug(`>>> Entering fromParallelReplacementsUnsorted(replacements=${replacements})`);
		const r = replacements.slice().sort(compareBy(i => i.range, Range.compareRangesUsingStarts));
		consoleObservableLogger.debug(`fromParallelReplacementsUnsorted(replacements=${replacements}): r → ${r}`);
		consoleObservableLogger.debug(`<<< Exiting fromParallelReplacementsUnsorted(replacements=${replacements})`);
		return new TextEdit(r);
	}

	constructor(
		public readonly replacements: readonly TextReplacement[]
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(replacements=${replacements})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(replacements=${replacements})`);
		assertFn(() => checkAdjacentItems(replacements, (a, b) => a.range.getEndPosition().isBeforeOrEqual(b.range.getStartPosition())));
	}

	/**
	 * Joins touching edits and removes empty edits.
	 */
	normalize(): TextEdit {
		const replacements: TextReplacement[] = [];
		for (const r of this.replacements) {
			consoleObservableLogger.debug('>>> Entering normalize()');
			if (replacements.length > 0 && replacements[replacements.length - 1].range.getEndPosition().equals(r.range.getStartPosition())) {
				const last = replacements[replacements.length - 1];
				replacements[replacements.length - 1] = new TextReplacement(last.range.plusRange(r.range), last.text + r.text);
			} else if (!r.isEmpty) {
				replacements.push(r);
			consoleObservableLogger.debug('<<< Exiting normalize()');
			}
		}
		return new TextEdit(replacements);
	}

	mapPosition(position: Position): Position | Range {
		let lineDelta = 0;
		let curLine = 0;
		let columnDeltaInCurLine = 0;
		consoleObservableLogger.debug(`mapPosition(position=${position}): columnDeltaInCurLine → ${columnDeltaInCurLine}`);

		for (const replacement of this.replacements) {
			consoleObservableLogger.debug(`>>> Entering mapPosition(position=${position})`);
			const start = replacement.range.getStartPosition();

			if (position.isBeforeOrEqual(start)) {
				break;
			}

			const end = replacement.range.getEndPosition();
			consoleObservableLogger.debug(`mapPosition(position=${position}): end → ${end}`);
			const len = TextLength.ofText(replacement.text);
			consoleObservableLogger.debug(`mapPosition(position=${position}): len → ${len}`);
			if (position.isBefore(end)) {
				const startPos = new Position(start.lineNumber + lineDelta, start.column + (start.lineNumber + lineDelta === curLine ? columnDeltaInCurLine : 0));
				consoleObservableLogger.debug(`mapPosition(position=${position}): startPos → ${startPos}`);
				const endPos = len.addToPosition(startPos);
				consoleObservableLogger.debug(`mapPosition(position=${position}): endPos → ${endPos}`);
				return rangeFromPositions(startPos, endPos);
			}

			if (start.lineNumber + lineDelta !== curLine) {
				columnDeltaInCurLine = 0;
			}

			lineDelta += len.lineCount - (replacement.range.endLineNumber - replacement.range.startLineNumber);

			if (len.lineCount === 0) {
				if (end.lineNumber !== start.lineNumber) {
					columnDeltaInCurLine += len.columnCount - (end.column - 1);
				} else {
					columnDeltaInCurLine += len.columnCount - (end.column - start.column);
				}
			} else {
				columnDeltaInCurLine = len.columnCount;
			}
			consoleObservableLogger.debug(`<<< Exiting mapPosition(position=${position})`);
			curLine = end.lineNumber + lineDelta;
		}

		return new Position(position.lineNumber + lineDelta, position.column + (position.lineNumber + lineDelta === curLine ? columnDeltaInCurLine : 0));
	}

	mapRange(range: Range): Range {
		function getStart(p: Position | Range) {
			consoleObservableLogger.debug(`>>> Entering mapRange(range=${range})`);
			consoleObservableLogger.debug(`>>> Entering getStart(p=${p})`);
			consoleObservableLogger.debug(`<<< Exiting mapRange(range=${range})`);
			return p instanceof Position ? p : p.getStartPosition();
		}

		function getEnd(p: Position | Range) {
			consoleObservableLogger.debug(`>>> Entering getEnd(p=${p})`);
			consoleObservableLogger.debug(`<<< Exiting getEnd(p=${p})`);
			return p instanceof Position ? p : p.getEndPosition();
		}

		const start = getStart(this.mapPosition(range.getStartPosition()));
		const end = getEnd(this.mapPosition(range.getEndPosition()));

		consoleObservableLogger.debug(`mapRange(range=${range}): end → ${end}`);
		return rangeFromPositions(start, end);
	}

	// TODO: `doc` is not needed for this!
	inverseMapPosition(positionAfterEdit: Position, doc: AbstractText): Position | Range {
		consoleObservableLogger.debug(`>>> Entering inverseMapPosition(positionAfterEdit=${positionAfterEdit},doc=${doc})`);
		const reversed = this.inverse(doc);
		consoleObservableLogger.debug(`inverseMapPosition(positionAfterEdit=${positionAfterEdit},doc=${doc}): reversed → ${reversed}`);
		consoleObservableLogger.debug(`<<< Exiting inverseMapPosition(positionAfterEdit=${positionAfterEdit},doc=${doc})`);
		return reversed.mapPosition(positionAfterEdit);
	}

	inverseMapRange(range: Range, doc: AbstractText): Range {
		consoleObservableLogger.debug(`>>> Entering inverseMapRange(range=${range},doc=${doc})`);
		const reversed = this.inverse(doc);
		consoleObservableLogger.debug(`inverseMapRange(range=${range},doc=${doc}): reversed → ${reversed}`);
		consoleObservableLogger.debug(`<<< Exiting inverseMapRange(range=${range},doc=${doc})`);
		return reversed.mapRange(range);
	}

	apply(text: AbstractText): string {
		let result = '';
		consoleObservableLogger.debug(`apply(text=${text}): result → ${result}`);
		let lastEditEnd = new Position(1, 1);
		consoleObservableLogger.debug(`apply(text=${text}): lastEditEnd → ${lastEditEnd}`);
		for (const replacement of this.replacements) {
			consoleObservableLogger.debug(`>>> Entering apply(text=${text})`);
			const editRange = replacement.range;
			const editStart = editRange.getStartPosition();
			consoleObservableLogger.debug(`apply(text=${text}): editStart → ${editStart}`);
			const editEnd = editRange.getEndPosition();
			consoleObservableLogger.debug(`apply(text=${text}): editEnd → ${editEnd}`);

			const r = rangeFromPositions(lastEditEnd, editStart);
			if (!r.isEmpty()) {
				result += text.getValueOfRange(r);
			}
			result += replacement.text;
			consoleObservableLogger.debug(`<<< Exiting apply(text=${text})`);
			lastEditEnd = editEnd;
		}
		const r = rangeFromPositions(lastEditEnd, text.endPositionExclusive);
		consoleObservableLogger.debug(`apply(text=${text}): r → ${r}`);
		if (!r.isEmpty()) {
			result += text.getValueOfRange(r);
		}
		return result;
	}

	applyToString(str: string): string {
		consoleObservableLogger.debug(`>>> Entering applyToString(str=${str})`);
		const strText = new StringText(str);
		consoleObservableLogger.debug(`applyToString(str=${str}): strText → ${strText}`);
		consoleObservableLogger.debug(`<<< Exiting applyToString(str=${str})`);
		return this.apply(strText);
	}

	inverse(doc: AbstractText): TextEdit {
		consoleObservableLogger.debug(`>>> Entering inverse(doc=${doc})`);
		const ranges = this.getNewRanges();
		consoleObservableLogger.debug(`inverse(doc=${doc}): ranges → ${ranges}`);
		consoleObservableLogger.debug(`<<< Exiting inverse(doc=${doc})`);
		return new TextEdit(this.replacements.map((e, idx) => new TextReplacement(ranges[idx], doc.getValueOfRange(e.range))));
	}

	getNewRanges(): Range[] {
		const newRanges: Range[] = [];
		let previousEditEndLineNumber = 0;
		let lineOffset = 0;
		consoleObservableLogger.debug(`getNewRanges(): lineOffset → ${lineOffset}`);
		consoleObservableLogger.debug('>>> Entering getNewRanges()');
		let columnOffset = 0;
		consoleObservableLogger.debug(`getNewRanges(): columnOffset → ${columnOffset}`);
		for (const replacement of this.replacements) {
			const textLength = TextLength.ofText(replacement.text);
			const newRangeStart = Position.lift({
				lineNumber: replacement.range.startLineNumber + lineOffset,
				column: replacement.range.startColumn + (replacement.range.startLineNumber === previousEditEndLineNumber ? columnOffset : 0)
			});
			const newRange = textLength.createRange(newRangeStart);
			consoleObservableLogger.debug(`getNewRanges(): textLength → ${textLength}`);
			consoleObservableLogger.debug(`getNewRanges(): newRange → ${newRange}`);
			newRanges.push(newRange);
			lineOffset = newRange.endLineNumber - replacement.range.endLineNumber;
			columnOffset = newRange.endColumn - replacement.range.endColumn;
			previousEditEndLineNumber = replacement.range.endLineNumber;
		}
		return newRanges;
	}

	toReplacement(text: AbstractText): TextReplacement {
		if (this.replacements.length === 0) { throw new BugIndicatingError(); }
		if (this.replacements.length === 1) { return this.replacements[0]; }

		const startPos = this.replacements[0].range.getStartPosition();
		consoleObservableLogger.debug(`toReplacement(text=${text}): startPos → ${startPos}`);
		const endPos = this.replacements[this.replacements.length - 1].range.getEndPosition();
		consoleObservableLogger.debug(`toReplacement(text=${text}): endPos → ${endPos}`);

		let newText = '';
		consoleObservableLogger.debug(`toReplacement(text=${text}): newText → ${newText}`);

		for (let i = 0; i < this.replacements.length; i++) {
			consoleObservableLogger.debug(`>>> Entering toReplacement(text=${text})`);
			const curEdit = this.replacements[i];
			newText += curEdit.text;
			if (i < this.replacements.length - 1) {
				const nextEdit = this.replacements[i + 1];
				const gapRange = Range.fromPositions(curEdit.range.getEndPosition(), nextEdit.range.getStartPosition());
				consoleObservableLogger.debug(`toReplacement(text=${text}): gapRange → ${gapRange}`);
				const gapText = text.getValueOfRange(gapRange);
				newText += gapText;
				consoleObservableLogger.debug(`toReplacement(text=${text}): gapText → ${gapText}`);
			}
		}
		return new TextReplacement(Range.fromPositions(startPos, endPos), newText);
	}

	equals(other: TextEdit): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`>>> Entering equals(first=${first},second=${second})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(first=${first},second=${second})`);
		return equals(this.replacements, other.replacements, (a, b) => a.equals(b));
	}

	/**
	 * Combines two edits into one with the same effect.
	 * WARNING: This is written by AI, but well tested. I do not understand the implementation myself.
	 *
	 * Invariant:
	 * ```
	 * other.applyToString(this.applyToString(s0)) = this.compose(other).applyToString(s0)
	 * ```
	 */
	compose(other: TextEdit): TextEdit {
		const edits1 = this.normalize();
		consoleObservableLogger.debug(`compose(other=${other}): edits1 → ${edits1}`);
		const edits2 = other.normalize();
		consoleObservableLogger.debug(`compose(other=${other}): edits2 → ${edits2}`);

		if (edits1.replacements.length === 0) { return edits2; }
		if (edits2.replacements.length === 0) { return edits1; }

		const resultReplacements: TextReplacement[] = [];

		let edit1Idx = 0;
		let lastEdit1EndS0Line = 1;
		consoleObservableLogger.debug(`compose(other=${other}): lastEdit1EndS0Line → ${lastEdit1EndS0Line}`);
		let lastEdit1EndS0Col = 1;
		consoleObservableLogger.debug(`compose(other=${other}): lastEdit1EndS0Col → ${lastEdit1EndS0Col}`);

		let headSrcRangeStartLine = 0;
		consoleObservableLogger.debug(`compose(other=${other}): headSrcRangeStartLine → ${headSrcRangeStartLine}`);
		let headSrcRangeStartCol = 0;
		consoleObservableLogger.debug(`compose(other=${other}): headSrcRangeStartCol → ${headSrcRangeStartCol}`);
		let headSrcRangeEndLine = 0;
		consoleObservableLogger.debug(`compose(other=${other}): headSrcRangeEndLine → ${headSrcRangeEndLine}`);
		let headSrcRangeEndCol = 0;
		consoleObservableLogger.debug(`compose(other=${other}): headSrcRangeEndCol → ${headSrcRangeEndCol}`);
		let headText: string | null = null;
		let headLengthLine = 0;
		consoleObservableLogger.debug(`compose(other=${other}): headLengthLine → ${headLengthLine}`);
		let headLengthCol = 0;
		consoleObservableLogger.debug(`compose(other=${other}): headLengthCol → ${headLengthCol}`);

		let headHasValue = false;
		let headIsInfinite = false;
		consoleObservableLogger.debug(`compose(other=${other}): headIsInfinite → ${headIsInfinite}`);

		let currentPosInS1Line = 1;
		consoleObservableLogger.debug(`compose(other=${other}): currentPosInS1Line → ${currentPosInS1Line}`);
		let currentPosInS1Col = 1;
		consoleObservableLogger.debug(`compose(other=${other}): currentPosInS1Col → ${currentPosInS1Col}`);

		function ensureHead() {
			consoleObservableLogger.debug(`>>> Entering compose(other=${other})`);
			if (headHasValue) { return; }
			consoleObservableLogger.debug('>>> Entering ensureHead()');

			if (edit1Idx < edits1.replacements.length) {
				const nextEdit = edits1.replacements[edit1Idx];
				const nextEditStart = nextEdit.range.getStartPosition();
				consoleObservableLogger.debug(`ensureHead(): nextEditStart → ${nextEditStart}`);

				const gapIsEmpty = (lastEdit1EndS0Line === nextEditStart.lineNumber) && (lastEdit1EndS0Col === nextEditStart.column);
				consoleObservableLogger.debug(`ensureHead(): gapIsEmpty → ${gapIsEmpty}`);

				if (!gapIsEmpty) {
					headSrcRangeStartLine = lastEdit1EndS0Line;
					headSrcRangeStartCol = lastEdit1EndS0Col;
					headSrcRangeEndLine = nextEditStart.lineNumber;
					headSrcRangeEndCol = nextEditStart.column;

					headText = null;

					if (lastEdit1EndS0Line === nextEditStart.lineNumber) {
						headLengthLine = 0;
						headLengthCol = nextEditStart.column - lastEdit1EndS0Col;
					} else {
						headLengthLine = nextEditStart.lineNumber - lastEdit1EndS0Line;
						headLengthCol = nextEditStart.column - 1;
					}

					headHasValue = true;
					lastEdit1EndS0Line = nextEditStart.lineNumber;
					lastEdit1EndS0Col = nextEditStart.column;
				} else {
					const nextEditEnd = nextEdit.range.getEndPosition();
					consoleObservableLogger.debug(`ensureHead(): nextEditEnd → ${nextEditEnd}`);
					headSrcRangeStartLine = nextEditStart.lineNumber;
					headSrcRangeStartCol = nextEditStart.column;
					headSrcRangeEndLine = nextEditEnd.lineNumber;
					headSrcRangeEndCol = nextEditEnd.column;

					headText = nextEdit.text;

					let line = 0;
					let column = 0;
					consoleObservableLogger.debug(`ensureHead(): column → ${column}`);
					const text = nextEdit.text;
					for (let i = 0; i < text.length; i++) {
						if (text.charCodeAt(i) === 10) {
							line++;
							column = 0;
						} else {
							column++;
						}
					}
					headLengthLine = line;
					headLengthCol = column;

					headHasValue = true;
					lastEdit1EndS0Line = nextEditEnd.lineNumber;
					lastEdit1EndS0Col = nextEditEnd.column;
					edit1Idx++;
				}
			} else {
				headIsInfinite = true;
				headSrcRangeStartLine = lastEdit1EndS0Line;
				headSrcRangeStartCol = lastEdit1EndS0Col;
				headHasValue = true;
				consoleObservableLogger.debug(`ensureHead(): headSrcRangeStartCol → ${headSrcRangeStartCol}`);
			consoleObservableLogger.debug(`<<< Exiting compose(other=${other})`);
			}
		}

		function splitText(text: string, lenLine: number, lenCol: number): [string, string] {
			if (lenLine === 0 && lenCol === 0) { return ['', text]; }
			let line = 0;
			let offset = 0;
			consoleObservableLogger.debug(`splitText(text=${text},lenLine=${lenLine},lenCol=${lenCol}): offset → ${offset}`);
			while (line < lenLine) {
				consoleObservableLogger.debug(`>>> Entering splitText(text=${text},lenLine=${lenLine},lenCol=${lenCol})`);
				const idx = text.indexOf('\n', offset);
				if (idx === -1) { throw new BugIndicatingError('Text length mismatch'); }
				consoleObservableLogger.debug(`splitText(text=${text},lenLine=${lenLine},lenCol=${lenCol}): idx → ${idx}`);
				offset = idx + 1;
				consoleObservableLogger.debug(`<<< Exiting splitText(text=${text},lenLine=${lenLine},lenCol=${lenCol})`);
				line++;
			}
			offset += lenCol;
			return [text.substring(0, offset), text.substring(offset)];
		}

		for (const r2 of edits2.replacements) {
			const r2Start = r2.range.getStartPosition();
			consoleObservableLogger.debug(`compose(other=${other}): r2Start → ${r2Start}`);
			const r2End = r2.range.getEndPosition();
			consoleObservableLogger.debug(`compose(other=${other}): r2End → ${r2End}`);

			while (true) {
				if (currentPosInS1Line === r2Start.lineNumber && currentPosInS1Col === r2Start.column) { break; }
				ensureHead();

				if (headIsInfinite) {
					let distLine: number, distCol: number;
					if (currentPosInS1Line === r2Start.lineNumber) {
						distLine = 0;
						distCol = r2Start.column - currentPosInS1Col;
					} else {
						distLine = r2Start.lineNumber - currentPosInS1Line;
						distCol = r2Start.column - 1;
					}

					currentPosInS1Line = r2Start.lineNumber;
					currentPosInS1Col = r2Start.column;

					if (distLine === 0) {
						headSrcRangeStartCol += distCol;
					} else {
						headSrcRangeStartLine += distLine;
						headSrcRangeStartCol = distCol + 1;
					}
					break;
				}

				let headEndInS1Line: number, headEndInS1Col: number;
				if (headLengthLine === 0) {
					headEndInS1Line = currentPosInS1Line;
					headEndInS1Col = currentPosInS1Col + headLengthCol;
				} else {
					headEndInS1Line = currentPosInS1Line + headLengthLine;
					headEndInS1Col = headLengthCol + 1;
				}

				let r2StartIsBeforeHeadEnd = false;
				consoleObservableLogger.debug(`compose(other=${other}): r2StartIsBeforeHeadEnd → ${r2StartIsBeforeHeadEnd}`);
				if (r2Start.lineNumber < headEndInS1Line) {
					r2StartIsBeforeHeadEnd = true;
				} else if (r2Start.lineNumber === headEndInS1Line) {
					r2StartIsBeforeHeadEnd = r2Start.column < headEndInS1Col;
				}

				if (r2StartIsBeforeHeadEnd) {
					let splitLenLine: number, splitLenCol: number;
					if (currentPosInS1Line === r2Start.lineNumber) {
						splitLenLine = 0;
						splitLenCol = r2Start.column - currentPosInS1Col;
					} else {
						splitLenLine = r2Start.lineNumber - currentPosInS1Line;
						splitLenCol = r2Start.column - 1;
					}

					let remainingLenLine: number, remainingLenCol: number;
					if (splitLenLine === headLengthLine) {
						remainingLenLine = 0;
						remainingLenCol = headLengthCol - splitLenCol;
					} else {
						remainingLenLine = headLengthLine - splitLenLine;
						remainingLenCol = headLengthCol;
					}

					if (headText !== null) {
						const [t1, t2] = splitText(headText, splitLenLine, splitLenCol);
						resultReplacements.push(new TextReplacement(new Range(headSrcRangeStartLine, headSrcRangeStartCol, headSrcRangeEndLine, headSrcRangeEndCol), t1));

						headText = t2;
						headLengthLine = remainingLenLine;
						headLengthCol = remainingLenCol;

						headSrcRangeStartLine = headSrcRangeEndLine;
						headSrcRangeStartCol = headSrcRangeEndCol;
					} else {
						let splitPosLine: number, splitPosCol: number;
						if (splitLenLine === 0) {
							splitPosLine = headSrcRangeStartLine;
							splitPosCol = headSrcRangeStartCol + splitLenCol;
						} else {
							splitPosLine = headSrcRangeStartLine + splitLenLine;
							splitPosCol = splitLenCol + 1;
						}

						headSrcRangeStartLine = splitPosLine;
						headSrcRangeStartCol = splitPosCol;

						headLengthLine = remainingLenLine;
						headLengthCol = remainingLenCol;
					}
					currentPosInS1Line = r2Start.lineNumber;
					currentPosInS1Col = r2Start.column;
					break;
				}

				if (headText !== null) {
					resultReplacements.push(new TextReplacement(new Range(headSrcRangeStartLine, headSrcRangeStartCol, headSrcRangeEndLine, headSrcRangeEndCol), headText));
				}

				currentPosInS1Line = headEndInS1Line;
				currentPosInS1Col = headEndInS1Col;
				headHasValue = false;
			}

			let consumedStartS0Line: number | null = null;
			let consumedStartS0Col: number | null = null;
			let consumedEndS0Line: number | null = null;
			let consumedEndS0Col: number | null = null;

			while (true) {
				if (currentPosInS1Line === r2End.lineNumber && currentPosInS1Col === r2End.column) { break; }
				ensureHead();

				if (headIsInfinite) {
					let distLine: number, distCol: number;
					if (currentPosInS1Line === r2End.lineNumber) {
						distLine = 0;
						distCol = r2End.column - currentPosInS1Col;
					} else {
						distLine = r2End.lineNumber - currentPosInS1Line;
						distCol = r2End.column - 1;
					}

					let rangeInS0EndLine: number, rangeInS0EndCol: number;
					if (distLine === 0) {
						rangeInS0EndLine = headSrcRangeStartLine;
						rangeInS0EndCol = headSrcRangeStartCol + distCol;
					} else {
						rangeInS0EndLine = headSrcRangeStartLine + distLine;
						rangeInS0EndCol = distCol + 1;
					}

					if (consumedStartS0Line === null) {
						consumedStartS0Line = headSrcRangeStartLine;
						consumedStartS0Col = headSrcRangeStartCol;
					}
					consumedEndS0Line = rangeInS0EndLine;
					consumedEndS0Col = rangeInS0EndCol;

					currentPosInS1Line = r2End.lineNumber;
					currentPosInS1Col = r2End.column;

					headSrcRangeStartLine = rangeInS0EndLine;
					headSrcRangeStartCol = rangeInS0EndCol;
					break;
				}

				let headEndInS1Line: number, headEndInS1Col: number;
				if (headLengthLine === 0) {
					headEndInS1Line = currentPosInS1Line;
					headEndInS1Col = currentPosInS1Col + headLengthCol;
				} else {
					headEndInS1Line = currentPosInS1Line + headLengthLine;
					headEndInS1Col = headLengthCol + 1;
				}

				let r2EndIsBeforeHeadEnd = false;
				consoleObservableLogger.debug(`compose(other=${other}): r2EndIsBeforeHeadEnd → ${r2EndIsBeforeHeadEnd}`);
				if (r2End.lineNumber < headEndInS1Line) {
					r2EndIsBeforeHeadEnd = true;
				} else if (r2End.lineNumber === headEndInS1Line) {
					r2EndIsBeforeHeadEnd = r2End.column < headEndInS1Col;
				}

				if (r2EndIsBeforeHeadEnd) {
					let splitLenLine: number, splitLenCol: number;
					if (currentPosInS1Line === r2End.lineNumber) {
						splitLenLine = 0;
						splitLenCol = r2End.column - currentPosInS1Col;
					} else {
						splitLenLine = r2End.lineNumber - currentPosInS1Line;
						splitLenCol = r2End.column - 1;
					}

					let remainingLenLine: number, remainingLenCol: number;
					if (splitLenLine === headLengthLine) {
						remainingLenLine = 0;
						remainingLenCol = headLengthCol - splitLenCol;
					} else {
						remainingLenLine = headLengthLine - splitLenLine;
						remainingLenCol = headLengthCol;
					}

					if (headText !== null) {
						if (consumedStartS0Line === null) {
							consumedStartS0Line = headSrcRangeStartLine;
							consumedStartS0Col = headSrcRangeStartCol;
						}
						consumedEndS0Line = headSrcRangeEndLine;
						consumedEndS0Col = headSrcRangeEndCol;

						const [, t2] = splitText(headText, splitLenLine, splitLenCol);
						headText = t2;
						headLengthLine = remainingLenLine;
						headLengthCol = remainingLenCol;

						headSrcRangeStartLine = headSrcRangeEndLine;
						headSrcRangeStartCol = headSrcRangeEndCol;
					} else {
						let splitPosLine: number, splitPosCol: number;
						if (splitLenLine === 0) {
							splitPosLine = headSrcRangeStartLine;
							splitPosCol = headSrcRangeStartCol + splitLenCol;
						} else {
							splitPosLine = headSrcRangeStartLine + splitLenLine;
							splitPosCol = splitLenCol + 1;
						}

						if (consumedStartS0Line === null) {
							consumedStartS0Line = headSrcRangeStartLine;
							consumedStartS0Col = headSrcRangeStartCol;
						}
						consumedEndS0Line = splitPosLine;
						consumedEndS0Col = splitPosCol;

						headSrcRangeStartLine = splitPosLine;
						headSrcRangeStartCol = splitPosCol;

						headLengthLine = remainingLenLine;
						headLengthCol = remainingLenCol;
					}
					currentPosInS1Line = r2End.lineNumber;
					currentPosInS1Col = r2End.column;
					break;
				}

				if (consumedStartS0Line === null) {
					consumedStartS0Line = headSrcRangeStartLine;
					consumedStartS0Col = headSrcRangeStartCol;
				}
				consumedEndS0Line = headSrcRangeEndLine;
				consumedEndS0Col = headSrcRangeEndCol;

				currentPosInS1Line = headEndInS1Line;
				currentPosInS1Col = headEndInS1Col;
				headHasValue = false;
			}

			if (consumedStartS0Line !== null) {
				resultReplacements.push(new TextReplacement(new Range(consumedStartS0Line, consumedStartS0Col!, consumedEndS0Line!, consumedEndS0Col!), r2.text));
			} else {
				ensureHead();
				const insertPosS0Line = headSrcRangeStartLine;
				const insertPosS0Col = headSrcRangeStartCol;
				resultReplacements.push(new TextReplacement(new Range(insertPosS0Line, insertPosS0Col, insertPosS0Line, insertPosS0Col), r2.text));
			}
		}

		while (true) {
			ensureHead();
			if (headIsInfinite) { break; }
			if (headText !== null) {
				resultReplacements.push(new TextReplacement(new Range(headSrcRangeStartLine, headSrcRangeStartCol, headSrcRangeEndLine, headSrcRangeEndCol), headText));
			}
			headHasValue = false;
		}

		return new TextEdit(resultReplacements).normalize();
	}

	toString(text: AbstractText | string | undefined): string {
		if (text === undefined) {
			consoleObservableLogger.debug(`>>> Entering toString(text=${text})`);
			consoleObservableLogger.debug('<<< Exiting toString()');
			return this.replacements.map(edit => edit.toString()).join('\n');
		}

		if (typeof text === 'string') {
			return this.toString(new StringText(text));
		}

		if (this.replacements.length === 0) {
			return '';
		}

		return this.replacements.map(r => {
			const maxLength = 10;
			const originalText = text.getValueOfRange(r.range);

			// Get text before the edit
			const beforeRange = Range.fromPositions(
				new Position(Math.max(1, r.range.startLineNumber - 1), 1),
				r.range.getStartPosition()
			);
			let beforeText = text.getValueOfRange(beforeRange);
			if (beforeText.length > maxLength) {
				consoleObservableLogger.debug(`toString(text=${text}): beforeText → ${beforeText}`);
				consoleObservableLogger.debug(`toString(text=${text}): originalText → ${originalText}`);
				beforeText = '...' + beforeText.substring(beforeText.length - maxLength);
			}

			// Get text after the edit
			const afterRange = Range.fromPositions(
				r.range.getEndPosition(),
				new Position(r.range.endLineNumber + 1, 1)
			);
			let afterText = text.getValueOfRange(afterRange);
			if (afterText.length > maxLength) {
				consoleObservableLogger.debug(`toString(text=${text}): afterText → ${afterText}`);
				afterText = afterText.substring(0, maxLength) + '...';
			}

			// Format the replaced text
			let replacedText = originalText;
			if (replacedText.length > maxLength) {
				const halfMax = Math.floor(maxLength / 2);
				consoleObservableLogger.debug(`toString(text=${text}): halfMax → ${halfMax}`);
				replacedText = replacedText.substring(0, halfMax) + '...' +
					replacedText.substring(replacedText.length - halfMax);
			}

			// Format the new text
			let newText = r.text;
			if (newText.length > maxLength) {
				const halfMax = Math.floor(maxLength / 2);
				newText = newText.substring(0, halfMax) + '...' +
					newText.substring(newText.length - halfMax);
			}

			if (replacedText.length === 0) {
				// allow-any-unicode-next-line
				return `${beforeText}❰${newText}❱${afterText}`;
			}
			// allow-any-unicode-next-line
			return `${beforeText}❰${replacedText}↦${newText}❱${afterText}`;
		}).join('\n');
	}
}

export class TextReplacement implements IEquatable<TextReplacement> {
	public static joinReplacements(replacements: TextReplacement[], initialValue: AbstractText): TextReplacement {
		if (replacements.length === 0) { throw new BugIndicatingError(); }
		if (replacements.length === 1) { return replacements[0]; }

		const startPos = replacements[0].range.getStartPosition();
		consoleObservableLogger.debug(`joinReplacements(replacements=${replacements},initialValue=${initialValue}): startPos → ${startPos}`);
		const endPos = replacements[replacements.length - 1].range.getEndPosition();
		consoleObservableLogger.debug(`joinReplacements(replacements=${replacements},initialValue=${initialValue}): endPos → ${endPos}`);

		let newText = '';
		consoleObservableLogger.debug(`joinReplacements(replacements=${replacements},initialValue=${initialValue}): newText → ${newText}`);

		for (let i = 0; i < replacements.length; i++) {
			consoleObservableLogger.debug(`>>> Entering joinReplacements(replacements=${replacements},initialValue=${initialValue})`);
			const curEdit = replacements[i];
			newText += curEdit.text;
			if (i < replacements.length - 1) {
				const nextEdit = replacements[i + 1];
				const gapRange = Range.fromPositions(curEdit.range.getEndPosition(), nextEdit.range.getStartPosition());
				consoleObservableLogger.debug(`joinReplacements(replacements=${replacements},initialValue=${initialValue}): gapRange → ${gapRange}`);
				const gapText = initialValue.getValueOfRange(gapRange);
				newText += gapText;
				consoleObservableLogger.debug(`joinReplacements(replacements=${replacements},initialValue=${initialValue}): gapText → ${gapText}`);
			}
		}
		return new TextReplacement(Range.fromPositions(startPos, endPos), newText);
	}

	public static fromStringReplacement(replacement: StringReplacement, initialState: AbstractText): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering fromStringReplacement(replacement=${replacement},initialState=${initialState})`);
		consoleObservableLogger.debug(`<<< Exiting fromStringReplacement(replacement=${replacement},initialState=${initialState})`);
		return new TextReplacement(initialState.getTransformer().getRange(replacement.replaceRange), replacement.newText);
	}

	public static delete(range: Range): TextReplacement {
		return new TextReplacement(range, '');
	}

	constructor(
		public readonly range: Range,
		public readonly text: string,
	) {
	}

	get isEmpty(): boolean {
		return this.range.isEmpty() && this.text.length === 0;
	}

	static equals(first: TextReplacement, second: TextReplacement) {
		return first.range.equalsRange(second.range) && first.text === second.text;
	}

	public toSingleEditOperation(): ISingleEditOperation {
		consoleObservableLogger.debug('>>> Entering toSingleEditOperation()');
		consoleObservableLogger.debug('<<< Exiting toSingleEditOperation()');
		return {
			range: this.range,
			text: this.text,
		};
	}

	public toEdit(): TextEdit {
		consoleObservableLogger.debug('>>> Entering toEdit()');
		consoleObservableLogger.debug('<<< Exiting toEdit()');
		return new TextEdit([this]);
	}

	public equals(other: TextReplacement): boolean {
		return TextReplacement.equals(this, other);
	}

	public extendToCoverRange(range: Range, initialValue: AbstractText): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering extendToCoverRange(range=${range},initialValue=${initialValue})`);
		if (this.range.containsRange(range)) { return this; }

		const newRange = this.range.plusRange(range);
		consoleObservableLogger.debug(`extendToCoverRange(range=${range},initialValue=${initialValue}): newRange → ${newRange}`);
		const textBefore = initialValue.getValueOfRange(Range.fromPositions(newRange.getStartPosition(), this.range.getStartPosition()));
		consoleObservableLogger.debug(`extendToCoverRange(range=${range},initialValue=${initialValue}): textBefore → ${textBefore}`);
		const textAfter = initialValue.getValueOfRange(Range.fromPositions(this.range.getEndPosition(), newRange.getEndPosition()));
		consoleObservableLogger.debug(`extendToCoverRange(range=${range},initialValue=${initialValue}): textAfter → ${textAfter}`);
		const newText = textBefore + this.text + textAfter;
		consoleObservableLogger.debug(`<<< Exiting extendToCoverRange(range=${range},initialValue=${initialValue})`);
		return new TextReplacement(newRange, newText);
	}

	public extendToFullLine(initialValue: AbstractText): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering extendToFullLine(initialValue=${initialValue})`);
		const newRange = new Range(
			this.range.startLineNumber,
			1,
			this.range.endLineNumber,
			initialValue.getTransformer().getLineLength(this.range.endLineNumber) + 1
		);
		consoleObservableLogger.debug(`extendToFullLine(initialValue=${initialValue}): newRange → ${newRange}`);
		return this.extendToCoverRange(newRange, initialValue);
	}

	public removeCommonPrefixAndSuffix(text: AbstractText): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering removeCommonPrefixAndSuffix(text=${text})`);
		const prefix = this.removeCommonPrefix(text);
		consoleObservableLogger.debug(`removeCommonPrefixAndSuffix(text=${text}): prefix → ${prefix}`);
		const suffix = prefix.removeCommonSuffix(text);
		consoleObservableLogger.debug(`removeCommonPrefixAndSuffix(text=${text}): suffix → ${suffix}`);
		consoleObservableLogger.debug(`<<< Exiting removeCommonPrefixAndSuffix(text=${text})`);
		return suffix;
	}

	public removeCommonPrefix(text: AbstractText): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering removeCommonPrefix(text=${text})`);
		const normalizedOriginalText = text.getValueOfRange(this.range).replaceAll('\r\n', '\n');
		consoleObservableLogger.debug(`removeCommonPrefix(text=${text}): normalizedOriginalText → ${normalizedOriginalText}`);
		const normalizedModifiedText = this.text.replaceAll('\r\n', '\n');
		consoleObservableLogger.debug(`removeCommonPrefix(text=${text}): normalizedModifiedText → ${normalizedModifiedText}`);

		const commonPrefixLen = commonPrefixLength(normalizedOriginalText, normalizedModifiedText);
		consoleObservableLogger.debug(`removeCommonPrefix(text=${text}): commonPrefixLen → ${commonPrefixLen}`);
		const start = TextLength.ofText(normalizedOriginalText.substring(0, commonPrefixLen))
			.addToPosition(this.range.getStartPosition());

		const newText = normalizedModifiedText.substring(commonPrefixLen);
		consoleObservableLogger.debug(`removeCommonPrefix(text=${text}): newText → ${newText}`);
		const range = Range.fromPositions(start, this.range.getEndPosition());
		consoleObservableLogger.debug(`removeCommonPrefix(text=${text}): range → ${range}`);
		consoleObservableLogger.debug(`<<< Exiting removeCommonPrefix(text=${text})`);
		return new TextReplacement(range, newText);
	}

	public removeCommonSuffix(text: AbstractText): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering removeCommonSuffix(text=${text})`);
		const normalizedOriginalText = text.getValueOfRange(this.range).replaceAll('\r\n', '\n');
		consoleObservableLogger.debug(`removeCommonSuffix(text=${text}): normalizedOriginalText → ${normalizedOriginalText}`);
		const normalizedModifiedText = this.text.replaceAll('\r\n', '\n');
		consoleObservableLogger.debug(`removeCommonSuffix(text=${text}): normalizedModifiedText → ${normalizedModifiedText}`);

		const commonSuffixLen = commonSuffixLength(normalizedOriginalText, normalizedModifiedText);
		consoleObservableLogger.debug(`removeCommonSuffix(text=${text}): commonSuffixLen → ${commonSuffixLen}`);
		const end = TextLength.ofText(normalizedOriginalText.substring(0, normalizedOriginalText.length - commonSuffixLen))
			.addToPosition(this.range.getStartPosition());

		consoleObservableLogger.debug(`removeCommonSuffix(text=${text}): end → ${end}`);
		const newText = normalizedModifiedText.substring(0, normalizedModifiedText.length - commonSuffixLen);
		consoleObservableLogger.debug(`removeCommonSuffix(text=${text}): newText → ${newText}`);
		const range = Range.fromPositions(this.range.getStartPosition(), end);
		consoleObservableLogger.debug(`removeCommonSuffix(text=${text}): range → ${range}`);
		consoleObservableLogger.debug(`<<< Exiting removeCommonSuffix(text=${text})`);
		return new TextReplacement(range, newText);
	}

	public isEffectiveDeletion(text: AbstractText): boolean {
		consoleObservableLogger.debug(`>>> Entering isEffectiveDeletion(text=${text})`);
		let newText = this.text.replaceAll('\r\n', '\n');
		consoleObservableLogger.debug(`isEffectiveDeletion(text=${text}): newText → ${newText}`);
		let existingText = text.getValueOfRange(this.range).replaceAll('\r\n', '\n');
		consoleObservableLogger.debug(`isEffectiveDeletion(text=${text}): existingText → ${existingText}`);
		const l = commonPrefixLength(newText, existingText);
		consoleObservableLogger.debug(`isEffectiveDeletion(text=${text}): l → ${l}`);
		newText = newText.substring(l);
		existingText = existingText.substring(l);
		const r = commonSuffixLength(newText, existingText);
		consoleObservableLogger.debug(`isEffectiveDeletion(text=${text}): r → ${r}`);
		newText = newText.substring(0, newText.length - r);
		existingText = existingText.substring(0, existingText.length - r);

		consoleObservableLogger.debug(`<<< Exiting isEffectiveDeletion(text=${text})`);
		return newText === '';
	}

	public toString(): string {
		const start = this.range.getStartPosition();
		const end = this.range.getEndPosition();
		consoleObservableLogger.debug(`toString(): end → ${end}`);
		return `(${start.lineNumber},${start.column} -> ${end.lineNumber},${end.column}): "${this.text}"`;
	}
}

function rangeFromPositions(start: Position, end: Position): Range {
	if (start.lineNumber === end.lineNumber && start.column === Number.MAX_SAFE_INTEGER) {
		consoleObservableLogger.debug(`>>> Entering rangeFromPositions(start=${start},end=${end})`);
		consoleObservableLogger.debug(`<<< Exiting rangeFromPositions(start=${start},end=${end})`);
		return Range.fromPositions(end, end);
	} else if (!start.isBeforeOrEqual(end)) {
		throw new BugIndicatingError('start must be before end');
	}
	return new Range(start.lineNumber, start.column, end.lineNumber, end.column);
}
