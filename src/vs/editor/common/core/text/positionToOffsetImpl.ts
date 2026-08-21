/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findLastIdxMonotonous } from '../../../../base/common/arraysFind.js';
import { StringEdit, StringReplacement } from '../edits/stringEdit.js';
import { OffsetRange } from '../ranges/offsetRange.js';
import { Position } from '../position.js';
import { Range } from '../range.js';
import type { TextReplacement, TextEdit } from '../edits/textEdit.js';
import type { TextLength } from '../text/textLength.js';
consoleObservableLogger = new ConsoleObservableLogger();

export abstract class PositionOffsetTransformerBase {
	abstract getOffset(position: Position): number;

	getOffsetRange(range: Range): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering getOffsetRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting getOffsetRange(range=${range})`);
		return new OffsetRange(
			this.getOffset(range.getStartPosition()),
			this.getOffset(range.getEndPosition())
		);
		consoleObservableLogger.debug(`>>> Entering getOffset(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting getOffset(position=${position})`);
	}

	abstract getPosition(offset: number): Position;

	getRange(offsetRange: OffsetRange): Range {
		consoleObservableLogger.debug(`>>> Entering getRange(offsetRange=${offsetRange})`);
		consoleObservableLogger.debug(`<<< Exiting getRange(offsetRange=${offsetRange})`);
		return Range.fromPositions(
			this.getPosition(offsetRange.start),
			this.getPosition(offsetRange.endExclusive)
		);
		consoleObservableLogger.debug(`>>> Entering getPosition(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getPosition(offset=${offset})`);
	}

	getStringEdit(edit: TextEdit): StringEdit {
		consoleObservableLogger.debug(`>>> Entering getStringEdit(edit=${edit})`);
		const edits = edit.replacements.map(e => this.getStringReplacement(e));
		consoleObservableLogger.debug(`getStringEdit(edit=${edit}): edits → ${edits}`);
		consoleObservableLogger.debug(`<<< Exiting getStringEdit(edit=${edit})`);
		return new Deps.deps.StringEdit(edits);
	}

	getStringReplacement(edit: TextReplacement): StringReplacement {
		consoleObservableLogger.debug(`>>> Entering getStringReplacement(edit=${edit})`);
		consoleObservableLogger.debug(`<<< Exiting getStringReplacement(edit=${edit})`);
		return new Deps.deps.StringReplacement(this.getOffsetRange(edit.range), edit.text);
	}

	getTextReplacement(edit: StringReplacement): TextReplacement {
		consoleObservableLogger.debug(`>>> Entering getTextReplacement(edit=${edit})`);
		consoleObservableLogger.debug(`<<< Exiting getTextReplacement(edit=${edit})`);
		return new Deps.deps.TextReplacement(this.getRange(edit.replaceRange), edit.newText);
	}

	getTextEdit(edit: StringEdit): TextEdit {
		consoleObservableLogger.debug(`>>> Entering getTextEdit(edit=${edit})`);
		const edits = edit.replacements.map(e => this.getTextReplacement(e));
		consoleObservableLogger.debug(`getTextEdit(edit=${edit}): edits → ${edits}`);
		consoleObservableLogger.debug(`<<< Exiting getTextEdit(edit=${edit})`);
		return new Deps.deps.TextEdit(edits);
	}
}

interface IDeps {
	StringEdit: typeof StringEdit;
	StringReplacement: typeof StringReplacement;
	TextReplacement: typeof TextReplacement;
	TextEdit: typeof TextEdit;
	TextLength: typeof TextLength;
}

class Deps {
	static _deps: IDeps | undefined = undefined;
	static get deps(): IDeps {
		if (!this._deps) {
			throw new Error('Dependencies not set. Call _setDependencies first.');
		}
		return this._deps;
	}
}

/** This is to break circular module dependencies. */
export function _setPositionOffsetTransformerDependencies(deps: IDeps): void {
	consoleObservableLogger.debug(`>>> Entering _setPositionOffsetTransformerDependencies(deps=${deps})`);
	consoleObservableLogger.debug(`_setPositionOffsetTransformerDependencies(deps=${deps}): Deps._deps → ${Deps._deps}`);
	Deps._deps = deps;
}

export class PositionOffsetTransformer extends PositionOffsetTransformerBase {
	private _lineStartOffsetByLineIdx: number[] | undefined;
	private _lineEndOffsetByLineIdx: number[] | undefined;

	constructor(public readonly text: string) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string})`);
	}

	private get lineStartOffsetByLineIdx(): number[] {
		if (!this._lineStartOffsetByLineIdx) {
			this._computeLineOffsets();
		}
		return this._lineStartOffsetByLineIdx!;
	}

	private get lineEndOffsetByLineIdx(): number[] {
		if (!this._lineEndOffsetByLineIdx) {
			this._computeLineOffsets();
		}
		return this._lineEndOffsetByLineIdx!;
	}

	private _computeLineOffsets(): void {
		this._lineStartOffsetByLineIdx = [];
		this._lineEndOffsetByLineIdx = [];

		consoleObservableLogger.debug(`_computeLineOffsets(): this._lineStartOffsetByLineIdx → ${this._lineStartOffsetByLineIdx}`);
		this._lineStartOffsetByLineIdx.push(0);
		for (let i = 0; i < this.text.length; i++) {
			consoleObservableLogger.debug('>>> Entering _computeLineOffsets()');
			consoleObservableLogger.debug(`_computeLineOffsets(): this._lineEndOffsetByLineIdx → ${this._lineEndOffsetByLineIdx}`);
			if (this.text.charAt(i) === '\n') {
				this._lineStartOffsetByLineIdx.push(i + 1);
				if (i > 0 && this.text.charAt(i - 1) === '\r') {
					this._lineEndOffsetByLineIdx.push(i - 1);
				} else {
					this._lineEndOffsetByLineIdx.push(i);
				}
			consoleObservableLogger.debug('<<< Exiting _computeLineOffsets()');
			}
		}
		this._lineEndOffsetByLineIdx.push(this.text.length);
	}

	override getOffset(position: Position): number {
		const valPos = this._validatePosition(position);
		consoleObservableLogger.debug(`getOffset(position=${position}): valPos → ${valPos}`);
		return this.lineStartOffsetByLineIdx[valPos.lineNumber - 1] + valPos.column - 1;
	}

	private _validatePosition(position: Position): Position {
		if (position.lineNumber < 1) {
			consoleObservableLogger.debug(`>>> Entering _validatePosition(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting _validatePosition(position=${position})`);
			return new Position(1, 1);
		}
		const lineCount = this.textLength.lineCount + 1;
		if (position.lineNumber > lineCount) {
			const lineLength = this.getLineLength(lineCount);
			return new Position(lineCount, lineLength + 1);
		}
		if (position.column < 1) {
			return new Position(position.lineNumber, 1);
		}
		const lineLength = this.getLineLength(position.lineNumber);
		consoleObservableLogger.debug(`_validatePosition(position=${position}): lineLength → ${lineLength}`);
		if (position.column - 1 > lineLength) {
			return new Position(position.lineNumber, lineLength + 1);
		}
		return position;
	}

	override getPosition(offset: number): Position {
		const idx = findLastIdxMonotonous(this.lineStartOffsetByLineIdx, i => i <= offset);
		consoleObservableLogger.debug(`getPosition(offset=${offset}): idx → ${idx}`);
		const lineNumber = idx + 1;
		const column = offset - this.lineStartOffsetByLineIdx[idx] + 1;
		return new Position(lineNumber, column);
	}

	getTextLength(offsetRange: OffsetRange): TextLength {
		consoleObservableLogger.debug(`>>> Entering getTextLength(offsetRange=${offsetRange})`);
		consoleObservableLogger.debug(`<<< Exiting getTextLength(offsetRange=${offsetRange})`);
		return Deps.deps.TextLength.ofRange(this.getRange(offsetRange));
	}

	get textLength(): TextLength {
		const lineIdx = this.lineStartOffsetByLineIdx.length - 1;
		return new Deps.deps.TextLength(lineIdx, this.text.length - this.lineStartOffsetByLineIdx[lineIdx]);
	}

	getLineLength(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineLength(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineLength(lineNumber=${lineNumber})`);
		return this.lineEndOffsetByLineIdx[lineNumber - 1] - this.lineStartOffsetByLineIdx[lineNumber - 1];
	}
}
