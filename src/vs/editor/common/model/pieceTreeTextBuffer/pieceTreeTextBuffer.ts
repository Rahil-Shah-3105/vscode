/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Position } from '../../core/position.js';
import { Range } from '../../core/range.js';
import { ApplyEditsResult, EndOfLinePreference, FindMatch, IInternalModelContentChange, ISingleEditOperationIdentifier, ITextBuffer, ITextSnapshot, ValidAnnotatedEditOperation, IValidEditOperation, SearchData } from '../../model.js';
import { PieceTreeBase, StringBuffer } from './pieceTreeBase.js';
import { countEOL, StringEOL } from '../../core/misc/eolCounter.js';
import { TextChange } from '../../core/textChange.js';
import { Disposable } from '../../../../base/common/lifecycle.js';

export interface IValidatedEditOperation {
	sortIndex: number;
	identifier: ISingleEditOperationIdentifier | null;
	range: Range;
	rangeOffset: number;
	rangeLength: number;
	text: string;
	eolCount: number;
	firstLineLength: number;
	lastLineLength: number;
	forceMoveMarkers: boolean;
	isAutoWhitespaceEdit: boolean;
}

interface IReverseSingleEditOperation extends IValidEditOperation {
	sortIndex: number;
}

export class PieceTreeTextBuffer extends Disposable implements ITextBuffer {
	private _pieceTree: PieceTreeBase;
	private readonly _BOM: string;
	private _mightContainRTL: boolean;
	private _mightContainUnusualLineTerminators: boolean;
	private _mightContainNonBasicASCII: boolean;

	private readonly _onDidChangeContent: Emitter<void> = this._register(new Emitter<void>());
	public get onDidChangeContent(): Event<void> { return this._onDidChangeContent.event; }

	constructor(chunks: StringBuffer[], BOM: string, eol: '\r\n' | '\n', containsRTL: boolean, containsUnusualLineTerminators: boolean, isBasicASCII: boolean, eolNormalized: boolean) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(chunks=${chunks},BOM=${BOM},eol=${eol},containsRTL=${containsRTL},containsUnusualLineTerminators=${containsUnusualLineTerminators},isBasicASCII=${isBasicASCII},eolNormalized=${eolNormalized})`);
		this._BOM = BOM;
		this._mightContainNonBasicASCII = !isBasicASCII;
		consoleObservableLogger.debug(`constructor(chunks=${chunks},BOM=${BOM},eol=${eol},containsRTL=${containsRTL},containsUnusualLineTerminators=${containsUnusualLineTerminators},isBasicASCII=${isBasicASCII},eolNormalized=${eolNormalized}): this._BOM → ${this._BOM}`);
		this._mightContainRTL = containsRTL;
		this._mightContainUnusualLineTerminators = containsUnusualLineTerminators;
		consoleObservableLogger.debug(`constructor(chunks=${chunks},BOM=${BOM},eol=${eol},containsRTL=${containsRTL},containsUnusualLineTerminators=${containsUnusualLineTerminators},isBasicASCII=${isBasicASCII},eolNormalized=${eolNormalized}): this._mightContainNonBasicASCII → ${this._mightContainNonBasicASCII}`);
		this._pieceTree = new PieceTreeBase(chunks, eol, eolNormalized);
	}

	// #region TextBuffer
	public equals(other: ITextBuffer): boolean {
		if (!(other instanceof PieceTreeTextBuffer)) {
			consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
			return false;
		}
		if (this._BOM !== other._BOM) {
			return false;
		}
		if (this.getEOL() !== other.getEOL()) {
			return false;
		}
		return this._pieceTree.equal(other._pieceTree);
	}
	public mightContainRTL(): boolean {
		consoleObservableLogger.debug('>>> Entering mightContainRTL()');
		consoleObservableLogger.debug('<<< Exiting mightContainRTL()');
		return this._mightContainRTL;
	}
	public mightContainUnusualLineTerminators(): boolean {
		consoleObservableLogger.debug('>>> Entering mightContainUnusualLineTerminators()');
		consoleObservableLogger.debug('<<< Exiting mightContainUnusualLineTerminators()');
		return this._mightContainUnusualLineTerminators;
	}
	public resetMightContainUnusualLineTerminators(): void {
		consoleObservableLogger.debug('>>> Entering resetMightContainUnusualLineTerminators()');
		this._mightContainUnusualLineTerminators = false;
		consoleObservableLogger.debug('<<< Exiting resetMightContainUnusualLineTerminators()');
	}
	public mightContainNonBasicASCII(): boolean {
		consoleObservableLogger.debug('>>> Entering mightContainNonBasicASCII()');
		consoleObservableLogger.debug('<<< Exiting mightContainNonBasicASCII()');
		return this._mightContainNonBasicASCII;
	}
	public getBOM(): string {
		consoleObservableLogger.debug('>>> Entering getBOM()');
		consoleObservableLogger.debug('<<< Exiting getBOM()');
		return this._BOM;
	}
	public getEOL(): '\r\n' | '\n' {
		consoleObservableLogger.debug('>>> Entering getEOL()');
		consoleObservableLogger.debug('<<< Exiting getEOL()');
		return this._pieceTree.getEOL();
	}

	public createSnapshot(preserveBOM: boolean): ITextSnapshot {
		consoleObservableLogger.debug(`>>> Entering createSnapshot(preserveBOM=${preserveBOM})`);
		consoleObservableLogger.debug(`<<< Exiting createSnapshot(preserveBOM=${preserveBOM})`);
		return this._pieceTree.createSnapshot(preserveBOM ? this._BOM : '');
	}

	public getOffsetAt(lineNumber: number, column: number): number {
		consoleObservableLogger.debug(`>>> Entering getOffsetAt(lineNumber=${lineNumber},column=${column})`);
		consoleObservableLogger.debug(`<<< Exiting getOffsetAt(lineNumber=${lineNumber},column=${column})`);
		return this._pieceTree.getOffsetAt(lineNumber, column);
	}

	public getPositionAt(offset: number): Position {
		consoleObservableLogger.debug(`>>> Entering getPositionAt(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getPositionAt(offset=${offset})`);
		return this._pieceTree.getPositionAt(offset);
	}

	public getRangeAt(start: number, length: number): Range {
		consoleObservableLogger.debug(`>>> Entering getRangeAt(start=${start},length=${length})`);
		const end = start + length;
		const startPosition = this.getPositionAt(start);
		consoleObservableLogger.debug(`getRangeAt(start=${start},length=${length}): startPosition → ${startPosition}`);
		const endPosition = this.getPositionAt(end);
		consoleObservableLogger.debug(`getRangeAt(start=${start},length=${length}): endPosition → ${endPosition}`);
		consoleObservableLogger.debug(`<<< Exiting getRangeAt(start=${start},length=${length})`);
		return new Range(startPosition.lineNumber, startPosition.column, endPosition.lineNumber, endPosition.column);
	}

	public getValueInRange(range: Range, eol: EndOfLinePreference = EndOfLinePreference.TextDefined): string {
		if (range.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering getValueInRange(range=${range},eol=${eol})`);
			consoleObservableLogger.debug(`<<< Exiting getValueInRange(range=${range},eol=${eol})`);
			return '';
		}

		const lineEnding = this._getEndOfLine(eol);
		consoleObservableLogger.debug(`getValueInRange(range=${range},eol=${eol}): lineEnding → ${lineEnding}`);
		return this._pieceTree.getValueInRange(range, lineEnding);
	}

	public getValueLengthInRange(range: Range, eol: EndOfLinePreference = EndOfLinePreference.TextDefined): number {
		if (range.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering getValueLengthInRange(range=${range},eol=${eol})`);
			return 0;
		}

		if (range.startLineNumber === range.endLineNumber) {
			return (range.endColumn - range.startColumn);
		}

		const startOffset = this.getOffsetAt(range.startLineNumber, range.startColumn);
		const endOffset = this.getOffsetAt(range.endLineNumber, range.endColumn);

		// offsets use the text EOL, so we need to compensate for length differences
		// if the requested EOL doesn't match the text EOL
		let eolOffsetCompensation = 0;
		const desiredEOL = this._getEndOfLine(eol);
		const actualEOL = this.getEOL();
		if (desiredEOL.length !== actualEOL.length) {
			const delta = desiredEOL.length - actualEOL.length;
			const eolCount = range.endLineNumber - range.startLineNumber;
			eolOffsetCompensation = delta * eolCount;
		}

		consoleObservableLogger.debug(`getValueLengthInRange(range=${range},eol=${eol}): actualEOL → ${actualEOL}`);
		consoleObservableLogger.debug(`getValueLengthInRange(range=${range},eol=${eol}): eolOffsetCompensation → ${eolOffsetCompensation}`);
		return endOffset - startOffset + eolOffsetCompensation;
	}

	public getCharacterCountInRange(range: Range, eol: EndOfLinePreference = EndOfLinePreference.TextDefined): number {
		if (this._mightContainNonBasicASCII) {
			consoleObservableLogger.debug(`>>> Entering getCharacterCountInRange(range=${range},eol=${eol})`);
			// we must count by iterating

			let result = 0;
			consoleObservableLogger.debug(`getCharacterCountInRange(range=${range},eol=${eol}): result → ${result}`);

			const fromLineNumber = range.startLineNumber;
			const toLineNumber = range.endLineNumber;
			for (let lineNumber = fromLineNumber; lineNumber <= toLineNumber; lineNumber++) {
				const lineContent = this.getLineContent(lineNumber);
				consoleObservableLogger.debug(`getCharacterCountInRange(range=${range},eol=${eol}): lineContent → ${lineContent}`);
				const fromOffset = (lineNumber === fromLineNumber ? range.startColumn - 1 : 0);
				consoleObservableLogger.debug(`getCharacterCountInRange(range=${range},eol=${eol}): fromOffset → ${fromOffset}`);
				const toOffset = (lineNumber === toLineNumber ? range.endColumn - 1 : lineContent.length);
				consoleObservableLogger.debug(`getCharacterCountInRange(range=${range},eol=${eol}): toOffset → ${toOffset}`);

				for (let offset = fromOffset; offset < toOffset; offset++) {
					if (strings.isHighSurrogate(lineContent.charCodeAt(offset))) {
						result = result + 1;
						offset = offset + 1;
					} else {
						result = result + 1;
					}
				}
			}

			consoleObservableLogger.debug(`getCharacterCountInRange(range=${range},eol=${eol}): offset → ${offset}`);
			consoleObservableLogger.debug(`<<< Exiting getCharacterCountInRange(range=${range},eol=${eol})`);
			result += this._getEndOfLine(eol).length * (toLineNumber - fromLineNumber);

			return result;
		}

		return this.getValueLengthInRange(range, eol);
	}

	public getNearestChunk(offset: number): string {
		consoleObservableLogger.debug(`>>> Entering getNearestChunk(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getNearestChunk(offset=${offset})`);
		return this._pieceTree.getNearestChunk(offset);
	}

	public getLength(): number {
		consoleObservableLogger.debug('>>> Entering getLength()');
		consoleObservableLogger.debug('<<< Exiting getLength()');
		return this._pieceTree.getLength();
	}

	public getLineCount(): number {
		consoleObservableLogger.debug('>>> Entering getLineCount()');
		consoleObservableLogger.debug('<<< Exiting getLineCount()');
		return this._pieceTree.getLineCount();
	}

	public getLinesContent(): string[] {
		consoleObservableLogger.debug('>>> Entering getLinesContent()');
		consoleObservableLogger.debug('<<< Exiting getLinesContent()');
		return this._pieceTree.getLinesContent();
	}

	public getLineContent(lineNumber: number): string {
		consoleObservableLogger.debug(`>>> Entering getLineContent(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineContent(lineNumber=${lineNumber})`);
		return this._pieceTree.getLineContent(lineNumber);
	}

	public getLineCharCode(lineNumber: number, index: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineCharCode(lineNumber=${lineNumber},index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getLineCharCode(lineNumber=${lineNumber},index=${index})`);
		return this._pieceTree.getLineCharCode(lineNumber, index);
	}

	public getCharCode(offset: number): number {
		consoleObservableLogger.debug(`>>> Entering getCharCode(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getCharCode(offset=${offset})`);
		return this._pieceTree.getCharCode(offset);
	}

	public getLineLength(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineLength(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineLength(lineNumber=${lineNumber})`);
		return this._pieceTree.getLineLength(lineNumber);
	}

	public getLineMinColumn(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineMinColumn(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineMinColumn(lineNumber=${lineNumber})`);
		return 1;
	}

	public getLineMaxColumn(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineMaxColumn(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineMaxColumn(lineNumber=${lineNumber})`);
		return this.getLineLength(lineNumber) + 1;
	}

	public getLineFirstNonWhitespaceColumn(lineNumber: number): number {
		const result = strings.firstNonWhitespaceIndex(this.getLineContent(lineNumber));
		consoleObservableLogger.debug(`getLineFirstNonWhitespaceColumn(lineNumber=${lineNumber}): result → ${result}`);
		if (result === -1) {
			consoleObservableLogger.debug(`>>> Entering getLineFirstNonWhitespaceColumn(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineFirstNonWhitespaceColumn(lineNumber=${lineNumber})`);
			return 0;
		}
		return result + 1;
	}

	public getLineLastNonWhitespaceColumn(lineNumber: number): number {
		const result = strings.lastNonWhitespaceIndex(this.getLineContent(lineNumber));
		consoleObservableLogger.debug(`getLineLastNonWhitespaceColumn(lineNumber=${lineNumber}): result → ${result}`);
		if (result === -1) {
			consoleObservableLogger.debug(`>>> Entering getLineLastNonWhitespaceColumn(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineLastNonWhitespaceColumn(lineNumber=${lineNumber})`);
			return 0;
		}
		return result + 2;
	}

	private _getEndOfLine(eol: EndOfLinePreference): string {
		switch (eol) {
			case EndOfLinePreference.LF:
				return '\n';
			case EndOfLinePreference.CRLF:
				return '\r\n';
			case EndOfLinePreference.TextDefined:
				return this.getEOL();
			default:
				consoleObservableLogger.debug(`<<< Exiting _getEndOfLine(eol=${eol})`);
				throw new Error('Unknown EOL preference');
		}
	}

	public setEOL(newEOL: '\r\n' | '\n'): void {
		consoleObservableLogger.debug(`>>> Entering setEOL(newEOL=${newEOL})`);
		this._pieceTree.setEOL(newEOL);
		consoleObservableLogger.debug(`<<< Exiting setEOL(newEOL=${newEOL})`);
	}

	public applyEdits(rawOperations: ValidAnnotatedEditOperation[], recordTrimAutoWhitespace: boolean, computeUndoEdits: boolean): ApplyEditsResult {
		let mightContainRTL = this._mightContainRTL;
		let mightContainUnusualLineTerminators = this._mightContainUnusualLineTerminators;
		let mightContainNonBasicASCII = this._mightContainNonBasicASCII;
		let canReduceOperations = true;
		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): canReduceOperations → ${canReduceOperations}`);

		let operations: IValidatedEditOperation[] = [];
		for (let i = 0; i < rawOperations.length; i++) {
			consoleObservableLogger.debug(`>>> Entering applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits})`);
			const op = rawOperations[i];
			if (canReduceOperations && op._isTracked) {
				canReduceOperations = false;
			}
			const validatedRange = op.range;
			if (op.text) {
				let textMightContainNonBasicASCII = true;
				consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): textMightContainNonBasicASCII → ${textMightContainNonBasicASCII}`);
				if (!mightContainNonBasicASCII) {
					textMightContainNonBasicASCII = !strings.isBasicASCII(op.text);
					mightContainNonBasicASCII = textMightContainNonBasicASCII;
				}
				if (!mightContainRTL && textMightContainNonBasicASCII) {
					// check if the new inserted text contains RTL
					mightContainRTL = strings.containsRTL(op.text);
				}
				if (!mightContainUnusualLineTerminators && textMightContainNonBasicASCII) {
					// check if the new inserted text contains unusual line terminators
					mightContainUnusualLineTerminators = strings.containsUnusualLineTerminators(op.text);
				}
			}

			let validText = '';
			consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): validText → ${validText}`);
			let eolCount = 0;
			let firstLineLength = 0;
			let lastLineLength = 0;
			if (op.text) {
				let strEOL: StringEOL;
				[eolCount, firstLineLength, lastLineLength, strEOL] = countEOL(op.text);

				const bufferEOL = this.getEOL();
				consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): bufferEOL → ${bufferEOL}`);
				const expectedStrEOL = (bufferEOL === '\r\n' ? StringEOL.CRLF : StringEOL.LF);
				consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): expectedStrEOL → ${expectedStrEOL}`);
				if (strEOL === StringEOL.Unknown || strEOL === expectedStrEOL) {
					validText = op.text;
				} else {
					validText = op.text.replace(/\r\n|\r|\n/g, bufferEOL);
				}
			}

			operations[i] = {
				sortIndex: i,
				identifier: op.identifier || null,
				range: validatedRange,
				rangeOffset: this.getOffsetAt(validatedRange.startLineNumber, validatedRange.startColumn),
				rangeLength: this.getValueLengthInRange(validatedRange),
				text: validText,
				eolCount: eolCount,
				firstLineLength: firstLineLength,
				lastLineLength: lastLineLength,
				forceMoveMarkers: Boolean(op.forceMoveMarkers),
				isAutoWhitespaceEdit: op.isAutoWhitespaceEdit || false
			};
		}

		// Sort operations ascending
		operations.sort(PieceTreeTextBuffer._sortOpsAscending);

		let hasTouchingRanges = false;
		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): hasTouchingRanges → ${hasTouchingRanges}`);
		for (let i = 0, count = operations.length - 1; i < count; i++) {
			const rangeEnd = operations[i].range.getEndPosition();
			consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): rangeEnd → ${rangeEnd}`);
			const nextRangeStart = operations[i + 1].range.getStartPosition();
			consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): nextRangeStart → ${nextRangeStart}`);

			if (nextRangeStart.isBeforeOrEqual(rangeEnd)) {
				if (nextRangeStart.isBefore(rangeEnd)) {
					// overlapping ranges
					throw new Error('Overlapping ranges are not allowed!');
				}
				hasTouchingRanges = true;
			}
		}

		if (canReduceOperations) {
			operations = this._reduceOperations(operations);
		}

		// Delta encode operations
		const reverseRanges = (computeUndoEdits || recordTrimAutoWhitespace ? PieceTreeTextBuffer._getInverseEditRanges(operations) : []);
		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): reverseRanges → ${reverseRanges}`);
		const newTrimAutoWhitespaceCandidates: { lineNumber: number; oldContent: string }[] = [];
		if (recordTrimAutoWhitespace) {
			for (let i = 0; i < operations.length; i++) {
				const op = operations[i];
				const reverseRange = reverseRanges[i];

				if (op.isAutoWhitespaceEdit && op.range.isEmpty()) {
					// Record already the future line numbers that might be auto whitespace removal candidates on next edit
					for (let lineNumber = reverseRange.startLineNumber; lineNumber <= reverseRange.endLineNumber; lineNumber++) {
						let currentLineContent = '';
						consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): currentLineContent → ${currentLineContent}`);
						if (lineNumber === reverseRange.startLineNumber) {
							currentLineContent = this.getLineContent(op.range.startLineNumber);
							if (strings.firstNonWhitespaceIndex(currentLineContent) !== -1) {
								continue;
							}
						}
						newTrimAutoWhitespaceCandidates.push({ lineNumber: lineNumber, oldContent: currentLineContent });
					}
				}
			}
		}

		let reverseOperations: IReverseSingleEditOperation[] | null = null;
		if (computeUndoEdits) {

			let reverseRangeDeltaOffset = 0;
			reverseOperations = [];
			for (let i = 0; i < operations.length; i++) {
				const op = operations[i];
				const reverseRange = reverseRanges[i];
				const bufferText = this.getValueInRange(op.range);
				consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): bufferText → ${bufferText}`);
				const reverseRangeOffset = op.rangeOffset + reverseRangeDeltaOffset;
				reverseRangeDeltaOffset += (op.text.length - bufferText.length);

				reverseOperations[i] = {
					sortIndex: op.sortIndex,
					identifier: op.identifier,
					range: reverseRange,
					text: bufferText,
					textChange: new TextChange(op.rangeOffset, bufferText, reverseRangeOffset, op.text)
				};
			}

			// Can only sort reverse operations when the order is not significant
			if (!hasTouchingRanges) {
				reverseOperations.sort((a, b) => a.sortIndex - b.sortIndex);
			}
		}


		this._mightContainRTL = mightContainRTL;
		this._mightContainUnusualLineTerminators = mightContainUnusualLineTerminators;
		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): this._mightContainRTL → ${this._mightContainRTL}`);
		this._mightContainNonBasicASCII = mightContainNonBasicASCII;

		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): this._mightContainUnusualLineTerminators → ${this._mightContainUnusualLineTerminators}`);
		const contentChanges = this._doApplyEdits(operations);
		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): contentChanges → ${contentChanges}`);

		let trimAutoWhitespaceLineNumbers: number[] | null = null;
		consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): this._mightContainNonBasicASCII → ${this._mightContainNonBasicASCII}`);
		if (recordTrimAutoWhitespace && newTrimAutoWhitespaceCandidates.length > 0) {
			// sort line numbers auto whitespace removal candidates for next edit descending
			newTrimAutoWhitespaceCandidates.sort((a, b) => b.lineNumber - a.lineNumber);

			trimAutoWhitespaceLineNumbers = [];
			for (let i = 0, len = newTrimAutoWhitespaceCandidates.length; i < len; i++) {
				const lineNumber = newTrimAutoWhitespaceCandidates[i].lineNumber;
				if (i > 0 && newTrimAutoWhitespaceCandidates[i - 1].lineNumber === lineNumber) {
					// Do not have the same line number twice
					continue;
				}

				const prevContent = newTrimAutoWhitespaceCandidates[i].oldContent;
				const lineContent = this.getLineContent(lineNumber);
				consoleObservableLogger.debug(`applyEdits(rawOperations=${rawOperations},recordTrimAutoWhitespace=${recordTrimAutoWhitespace},computeUndoEdits=${computeUndoEdits}): lineContent → ${lineContent}`);

				if (lineContent.length === 0 || lineContent === prevContent || strings.firstNonWhitespaceIndex(lineContent) !== -1) {
					continue;
				}

				trimAutoWhitespaceLineNumbers.push(lineNumber);
			}
		}

		this._onDidChangeContent.fire();

		return new ApplyEditsResult(
			reverseOperations,
			contentChanges,
			trimAutoWhitespaceLineNumbers
		);
	}

	/**
	 * Transform operations such that they represent the same logic edit,
	 * but that they also do not cause OOM crashes.
	 */
	private _reduceOperations(operations: IValidatedEditOperation[]): IValidatedEditOperation[] {
		if (operations.length < 1000) {
			consoleObservableLogger.debug(`>>> Entering _reduceOperations(operations=${operations})`);
			consoleObservableLogger.debug(`<<< Exiting _reduceOperations(operations=${operations})`);
			// We know from empirical testing that a thousand edits work fine regardless of their shape.
			return operations;
		}

		// At one point, due to how events are emitted and how each operation is handled,
		// some operations can trigger a high amount of temporary string allocations,
		// that will immediately get edited again.
		// e.g. a formatter inserting ridiculous ammounts of \n on a model with a single line
		// Therefore, the strategy is to collapse all the operations into a huge single edit operation
		return [this._toSingleEditOperation(operations)];
	}

	_toSingleEditOperation(operations: IValidatedEditOperation[]): IValidatedEditOperation {
		let forceMoveMarkers = false;
		consoleObservableLogger.debug(`_toSingleEditOperation(operations=${operations}): forceMoveMarkers → ${forceMoveMarkers}`);
		const firstEditRange = operations[0].range;
		const lastEditRange = operations[operations.length - 1].range;
		const entireEditRange = new Range(firstEditRange.startLineNumber, firstEditRange.startColumn, lastEditRange.endLineNumber, lastEditRange.endColumn);
		consoleObservableLogger.debug(`_toSingleEditOperation(operations=${operations}): entireEditRange → ${entireEditRange}`);
		let lastEndLineNumber = firstEditRange.startLineNumber;
		consoleObservableLogger.debug(`_toSingleEditOperation(operations=${operations}): lastEndLineNumber → ${lastEndLineNumber}`);
		let lastEndColumn = firstEditRange.startColumn;
		consoleObservableLogger.debug(`_toSingleEditOperation(operations=${operations}): lastEndColumn → ${lastEndColumn}`);
		const result: string[] = [];

		for (let i = 0, len = operations.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _toSingleEditOperation(operations=${operations})`);
			const operation = operations[i];
			const range = operation.range;

			forceMoveMarkers = forceMoveMarkers || operation.forceMoveMarkers;

			// (1) -- Push old text
			result.push(this.getValueInRange(new Range(lastEndLineNumber, lastEndColumn, range.startLineNumber, range.startColumn)));

			// (2) -- Push new text
			if (operation.text.length > 0) {
				result.push(operation.text);
			}

			lastEndLineNumber = range.endLineNumber;
			consoleObservableLogger.debug(`<<< Exiting _toSingleEditOperation(operations=${operations})`);
			lastEndColumn = range.endColumn;
		}

		const text = result.join('');
		const [eolCount, firstLineLength, lastLineLength] = countEOL(text);

		return {
			sortIndex: 0,
			identifier: operations[0].identifier,
			range: entireEditRange,
			rangeOffset: this.getOffsetAt(entireEditRange.startLineNumber, entireEditRange.startColumn),
			rangeLength: this.getValueLengthInRange(entireEditRange, EndOfLinePreference.TextDefined),
			text: text,
			eolCount: eolCount,
			firstLineLength: firstLineLength,
			lastLineLength: lastLineLength,
			forceMoveMarkers: forceMoveMarkers,
			isAutoWhitespaceEdit: false
		};
	}

	private _doApplyEdits(operations: IValidatedEditOperation[]): IInternalModelContentChange[] {
		operations.sort(PieceTreeTextBuffer._sortOpsDescending);

		const contentChanges: IInternalModelContentChange[] = [];

		// operations are from bottom to top
		for (let i = 0; i < operations.length; i++) {
			consoleObservableLogger.debug(`>>> Entering _doApplyEdits(operations=${operations})`);
			const op = operations[i];

			const startLineNumber = op.range.startLineNumber;
			const startColumn = op.range.startColumn;
			const endLineNumber = op.range.endLineNumber;
			const endColumn = op.range.endColumn;

			if (startLineNumber === endLineNumber && startColumn === endColumn && op.text.length === 0) {
				// no-op
				continue;
			}

			if (op.text) {
				// replacement
				this._pieceTree.delete(op.rangeOffset, op.rangeLength);
				this._pieceTree.insert(op.rangeOffset, op.text, true);

			} else {
				// deletion
				this._pieceTree.delete(op.rangeOffset, op.rangeLength);
			}

			const contentChangeRange = new Range(startLineNumber, startColumn, endLineNumber, endColumn);
			contentChanges.push({
				range: contentChangeRange,
				rangeLength: op.rangeLength,
				text: op.text,
				rangeOffset: op.rangeOffset,
				forceMoveMarkers: op.forceMoveMarkers
			});
		}
		return contentChanges;
	}

	findMatchesLineByLine(searchRange: Range, searchData: SearchData, captureMatches: boolean, limitResultCount: number): FindMatch[] {
		consoleObservableLogger.debug(`>>> Entering findMatchesLineByLine(searchRange=${searchRange},searchData=${searchData},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
		consoleObservableLogger.debug(`<<< Exiting findMatchesLineByLine(searchRange=${searchRange},searchData=${searchData},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
		return this._pieceTree.findMatchesLineByLine(searchRange, searchData, captureMatches, limitResultCount);
	}

	// #endregion

	// #region helper
	// testing purpose.
	public getPieceTree(): PieceTreeBase {
		consoleObservableLogger.debug('>>> Entering getPieceTree()');
		consoleObservableLogger.debug('<<< Exiting getPieceTree()');
		return this._pieceTree;
	}

	public static _getInverseEditRange(range: Range, text: string) {
		consoleObservableLogger.debug(`>>> Entering _getInverseEditRange(range=${range},text=${text})`);
		const startLineNumber = range.startLineNumber;
		const startColumn = range.startColumn;
		const [eolCount, firstLineLength, lastLineLength] = countEOL(text);
		let resultRange: Range;

		if (text.length > 0) {
			// the operation inserts something
			const lineCount = eolCount + 1;

			if (lineCount === 1) {
				// single line insert
				resultRange = new Range(startLineNumber, startColumn, startLineNumber, startColumn + firstLineLength);
			} else {
				// multi line insert
				resultRange = new Range(startLineNumber, startColumn, startLineNumber + lineCount - 1, lastLineLength + 1);
			}
		} else {
			// There is nothing to insert
			resultRange = new Range(startLineNumber, startColumn, startLineNumber, startColumn);
		}

		consoleObservableLogger.debug(`<<< Exiting _getInverseEditRange(range=${range},text=${text})`);
		return resultRange;
	}

	/**
	 * Assumes `operations` are validated and sorted ascending
	 */
	public static _getInverseEditRanges(operations: IValidatedEditOperation[]): Range[] {
		const result: Range[] = [];

		let prevOpEndLineNumber: number = 0;
		let prevOpEndColumn: number = 0;
		let prevOp: IValidatedEditOperation | null = null;
		for (let i = 0, len = operations.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _getInverseEditRanges(operations=${operations})`);
			const op = operations[i];

			let startLineNumber: number;
			let startColumn: number;

			if (prevOp) {
				if (prevOp.range.endLineNumber === op.range.startLineNumber) {
					startLineNumber = prevOpEndLineNumber;
					startColumn = prevOpEndColumn + (op.range.startColumn - prevOp.range.endColumn);
				} else {
					startLineNumber = prevOpEndLineNumber + (op.range.startLineNumber - prevOp.range.endLineNumber);
					startColumn = op.range.startColumn;
				}
			} else {
				startLineNumber = op.range.startLineNumber;
				startColumn = op.range.startColumn;
			}

			let resultRange: Range;

			if (op.text.length > 0) {
				// the operation inserts something
				const lineCount = op.eolCount + 1;

				if (lineCount === 1) {
					// single line insert
					resultRange = new Range(startLineNumber, startColumn, startLineNumber, startColumn + op.firstLineLength);
				} else {
					// multi line insert
					resultRange = new Range(startLineNumber, startColumn, startLineNumber + lineCount - 1, op.lastLineLength + 1);
				}
			} else {
				// There is nothing to insert
				resultRange = new Range(startLineNumber, startColumn, startLineNumber, startColumn);
			}

			prevOpEndLineNumber = resultRange.endLineNumber;
			prevOpEndColumn = resultRange.endColumn;

			result.push(resultRange);
			consoleObservableLogger.debug(`<<< Exiting _getInverseEditRanges(operations=${operations})`);
			prevOp = op;
		}

		return result;
	}

	private static _sortOpsAscending(a: IValidatedEditOperation, b: IValidatedEditOperation): number {
		const r = Range.compareRangesUsingEnds(a.range, b.range);
		consoleObservableLogger.debug(`_sortOpsAscending(a=${a},b=${b}): r → ${r}`);
		if (r === 0) {
			consoleObservableLogger.debug(`>>> Entering _sortOpsAscending(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting _sortOpsAscending(a=${a},b=${b})`);
			return a.sortIndex - b.sortIndex;
		}
		return r;
	}

	private static _sortOpsDescending(a: IValidatedEditOperation, b: IValidatedEditOperation): number {
		const r = Range.compareRangesUsingEnds(a.range, b.range);
		consoleObservableLogger.debug(`_sortOpsDescending(a=${a},b=${b}): r → ${r}`);
		if (r === 0) {
			consoleObservableLogger.debug(`>>> Entering _sortOpsDescending(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting _sortOpsDescending(a=${a},b=${b})`);
			return b.sortIndex - a.sortIndex;
		}
		return -r;
	}
	// #endregion
}
