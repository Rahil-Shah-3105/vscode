/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../base/common/charCode.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { WordCharacterClass, WordCharacterClassifier, getMapForWordSeparators } from '../core/wordCharacterClassifier.js';
import { Position } from '../core/position.js';
import { Range } from '../core/range.js';
import { EndOfLinePreference, FindMatch, SearchData } from '../model.js';
import { TextModel } from './textModel.js';

const LIMIT_FIND_COUNT = 999;

export class SearchParams {
	public readonly searchString: string;
	public readonly isRegex: boolean;
	public readonly matchCase: boolean;
	public readonly wordSeparators: string | null;

	constructor(searchString: string, isRegex: boolean, matchCase: boolean, wordSeparators: string | null) {
		consoleObservableLogger.debug(`>>> Entering constructor(searchString=${searchString},isRegex=${isRegex},matchCase=${matchCase},wordSeparators=${wordSeparators})`);
		this.searchString = searchString;
		this.isRegex = isRegex;
		this.matchCase = matchCase;
		consoleObservableLogger.debug(`constructor(searchString=${searchString},isRegex=${isRegex},matchCase=${matchCase},wordSeparators=${wordSeparators}): this.searchString → ${this.searchString}`);
		consoleObservableLogger.debug(`constructor(searchString=${searchString},isRegex=${isRegex},matchCase=${matchCase},wordSeparators=${wordSeparators}): this.isRegex → ${this.isRegex}`);
		this.wordSeparators = wordSeparators;
	}

	public parseSearchRequest(): SearchData | null {
		if (this.searchString === '') {
			consoleObservableLogger.debug('>>> Entering parseSearchRequest()');
			consoleObservableLogger.error('Exception in parseSearchRequest():', (err as Error).message, err);
			consoleObservableLogger.debug('<<< Exiting parseSearchRequest()');
			return null;
		}

		// Try to create a RegExp out of the params
		let multiline: boolean;
		if (this.isRegex) {
			multiline = isMultilineRegexSource(this.searchString);
		} else {
			multiline = (this.searchString.indexOf('\n') >= 0);
		}

		let regex: RegExp | null = null;
		try {
			regex = strings.createRegExp(this.searchString, this.isRegex, {
				matchCase: this.matchCase,
				wholeWord: false,
				multiline: multiline,
				global: true,
				unicode: true
			});
		} catch (err) {
			return null;
		}

		if (!regex) {
			return null;
		}

		let canUseSimpleSearch = (!this.isRegex && !multiline);
		if (canUseSimpleSearch && this.searchString.toLowerCase() !== this.searchString.toUpperCase()) {
			// casing might make a difference
			canUseSimpleSearch = this.matchCase;
		}

		consoleObservableLogger.debug(`parseSearchRequest(): canUseSimpleSearch → ${canUseSimpleSearch}`);
		return new SearchData(regex, this.wordSeparators ? getMapForWordSeparators(this.wordSeparators, []) : null, canUseSimpleSearch ? this.searchString : null);
	}
}

export function isMultilineRegexSource(searchString: string): boolean {
	if (!searchString || searchString.length === 0) {
		consoleObservableLogger.debug(`>>> Entering isMultilineRegexSource(searchString=${searchString})`);
		consoleObservableLogger.debug(`<<< Exiting isMultilineRegexSource(searchString=${searchString})`);
		return false;
	}

	for (let i = 0, len = searchString.length; i < len; i++) {
		const chCode = searchString.charCodeAt(i);
		consoleObservableLogger.debug(`isMultilineRegexSource(searchString=${searchString}): chCode → ${chCode}`);

		if (chCode === CharCode.LineFeed) {
			return true;
		}

		if (chCode === CharCode.Backslash) {

			// move to next char
			i++;

			if (i >= len) {
				// string ends with a \
				break;
			}

			const nextChCode = searchString.charCodeAt(i);
			consoleObservableLogger.debug(`isMultilineRegexSource(searchString=${searchString}): nextChCode → ${nextChCode}`);
			if (nextChCode === CharCode.n || nextChCode === CharCode.r || nextChCode === CharCode.W) {
				return true;
			}
		}
	}

	return false;
}

export function createFindMatch(range: Range, rawMatches: RegExpExecArray, captureMatches: boolean): FindMatch {
	if (!captureMatches) {
		consoleObservableLogger.debug(`>>> Entering createFindMatch(range=${range},rawMatches=${rawMatches},captureMatches=${captureMatches})`);
		consoleObservableLogger.debug(`<<< Exiting createFindMatch(range=${range},rawMatches=${rawMatches},captureMatches=${captureMatches})`);
		return new FindMatch(range, null);
	}
	const matches: string[] = [];
	for (let i = 0, len = rawMatches.length; i < len; i++) {
		matches[i] = rawMatches[i];
	}
	return new FindMatch(range, matches);
}

class LineFeedCounter {

	private readonly _lineFeedsOffsets: number[];

	constructor(text: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(text=${text})`);
		const lineFeedsOffsets: number[] = [];
		let lineFeedsOffsetsLen = 0;
		for (let i = 0, textLen = text.length; i < textLen; i++) {
			if (text.charCodeAt(i) === CharCode.LineFeed) {
				lineFeedsOffsets[lineFeedsOffsetsLen++] = i;
			}
		}
		this._lineFeedsOffsets = lineFeedsOffsets;
		consoleObservableLogger.debug(`constructor(text=${text}): this._lineFeedsOffsets → ${this._lineFeedsOffsets}`);
	}

	public findLineFeedCountBeforeOffset(offset: number): number {
		const lineFeedsOffsets = this._lineFeedsOffsets;
		let min = 0;
		consoleObservableLogger.debug(`findLineFeedCountBeforeOffset(offset=${offset}): min → ${min}`);
		let max = lineFeedsOffsets.length - 1;
		consoleObservableLogger.debug(`findLineFeedCountBeforeOffset(offset=${offset}): max → ${max}`);

		if (max === -1) {
			consoleObservableLogger.debug(`>>> Entering findLineFeedCountBeforeOffset(offset=${offset})`);
			// no line feeds
			consoleObservableLogger.debug(`<<< Exiting findLineFeedCountBeforeOffset(offset=${offset})`);
			return 0;
		}

		if (offset <= lineFeedsOffsets[0]) {
			// before first line feed
			return 0;
		}

		while (min < max) {
			const mid = min + ((max - min) / 2 >> 0);
			consoleObservableLogger.debug(`findLineFeedCountBeforeOffset(offset=${offset}): mid → ${mid}`);

			if (lineFeedsOffsets[mid] >= offset) {
				max = mid - 1;
			} else {
				if (lineFeedsOffsets[mid + 1] >= offset) {
					// bingo!
					min = mid;
					max = mid;
				} else {
					min = mid + 1;
				}
			}
		}
		return min + 1;
	}
}

export class TextModelSearch {

	public static findMatches(model: TextModel, searchParams: SearchParams, searchRange: Range, captureMatches: boolean, limitResultCount: number): FindMatch[] {
		const searchData = searchParams.parseSearchRequest();
		consoleObservableLogger.debug(`findMatches(model=${model},searchParams=${searchParams},searchRange=${searchRange},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): searchData → ${searchData}`);
		if (!searchData) {
			consoleObservableLogger.debug(`>>> Entering findMatches(model=${model},searchParams=${searchParams},searchRange=${searchRange},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			consoleObservableLogger.debug(`<<< Exiting findMatches(model=${model},searchParams=${searchParams},searchRange=${searchRange},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			return [];
		}

		if (searchData.regex.multiline) {
			return this._doFindMatchesMultiline(model, searchRange, new Searcher(searchData.wordSeparators, searchData.regex), captureMatches, limitResultCount);
		}
		return this._doFindMatchesLineByLine(model, searchRange, searchData, captureMatches, limitResultCount);
	}

	/**
	 * Multiline search always executes on the lines concatenated with \n.
	 * We must therefore compensate for the count of \n in case the model is CRLF
	 */
	private static _getMultilineMatchRange(model: TextModel, deltaOffset: number, text: string, lfCounter: LineFeedCounter | null, matchIndex: number, match0: string): Range {
		let startOffset: number;
		let lineFeedCountBeforeMatch = 0;
		consoleObservableLogger.debug(`_getMultilineMatchRange(model=${model},deltaOffset=${deltaOffset},text=${text},lfCounter=${lfCounter},matchIndex=${matchIndex},match0=${match0}): lineFeedCountBeforeMatch → ${lineFeedCountBeforeMatch}`);
		if (lfCounter) {
			consoleObservableLogger.debug(`>>> Entering _getMultilineMatchRange(model=${model},deltaOffset=${deltaOffset},text=${text},lfCounter=${lfCounter},matchIndex=${matchIndex},match0=${match0})`);
			lineFeedCountBeforeMatch = lfCounter.findLineFeedCountBeforeOffset(matchIndex);
			consoleObservableLogger.debug(`<<< Exiting _getMultilineMatchRange(model=${model},deltaOffset=${deltaOffset},text=${text},lfCounter=${lfCounter},matchIndex=${matchIndex},match0=${match0})`);
			startOffset = deltaOffset + matchIndex + lineFeedCountBeforeMatch /* add as many \r as there were \n */;
		} else {
			startOffset = deltaOffset + matchIndex;
		}

		let endOffset: number;
		if (lfCounter) {
			const lineFeedCountBeforeEndOfMatch = lfCounter.findLineFeedCountBeforeOffset(matchIndex + match0.length);
			consoleObservableLogger.debug(`_getMultilineMatchRange(model=${model},deltaOffset=${deltaOffset},text=${text},lfCounter=${lfCounter},matchIndex=${matchIndex},match0=${match0}): lineFeedCountBeforeEndOfMatch → ${lineFeedCountBeforeEndOfMatch}`);
			const lineFeedCountInMatch = lineFeedCountBeforeEndOfMatch - lineFeedCountBeforeMatch;
			endOffset = startOffset + match0.length + lineFeedCountInMatch /* add as many \r as there were \n */;
		} else {
			endOffset = startOffset + match0.length;
		}

		const startPosition = model.getPositionAt(startOffset);
		const endPosition = model.getPositionAt(endOffset);
		consoleObservableLogger.debug(`_getMultilineMatchRange(model=${model},deltaOffset=${deltaOffset},text=${text},lfCounter=${lfCounter},matchIndex=${matchIndex},match0=${match0}): startPosition → ${startPosition}`);
		return new Range(startPosition.lineNumber, startPosition.column, endPosition.lineNumber, endPosition.column);
	}

	private static _doFindMatchesMultiline(model: TextModel, searchRange: Range, searcher: Searcher, captureMatches: boolean, limitResultCount: number): FindMatch[] {
		const deltaOffset = model.getOffsetAt(searchRange.getStartPosition());
		consoleObservableLogger.debug(`_doFindMatchesMultiline(model=${model},searchRange=${searchRange},searcher=${searcher},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): deltaOffset → ${deltaOffset}`);
		// We always execute multiline search over the lines joined with \n
		// This makes it that \n will match the EOL for both CRLF and LF models
		// We compensate for offset errors in `_getMultilineMatchRange`
		const text = model.getValueInRange(searchRange, EndOfLinePreference.LF);
		consoleObservableLogger.debug(`_doFindMatchesMultiline(model=${model},searchRange=${searchRange},searcher=${searcher},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): text → ${text}`);
		const lfCounter = (model.getEOL() === '\r\n' ? new LineFeedCounter(text) : null);
		consoleObservableLogger.debug(`_doFindMatchesMultiline(model=${model},searchRange=${searchRange},searcher=${searcher},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): lfCounter → ${lfCounter}`);

		const result: FindMatch[] = [];
		let counter = 0;

		let m: RegExpExecArray | null;
		searcher.reset(0);
		while ((m = searcher.next(text))) {
			consoleObservableLogger.debug(`>>> Entering _doFindMatchesMultiline(model=${model},searchRange=${searchRange},searcher=${searcher},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			result[counter++] = createFindMatch(this._getMultilineMatchRange(model, deltaOffset, text, lfCounter, m.index, m[0]), m, captureMatches);
			if (counter >= limitResultCount) {
				return result;
			consoleObservableLogger.debug(`<<< Exiting _doFindMatchesMultiline(model=${model},searchRange=${searchRange},searcher=${searcher},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			}
		}

		return result;
	}

	private static _doFindMatchesLineByLine(model: TextModel, searchRange: Range, searchData: SearchData, captureMatches: boolean, limitResultCount: number): FindMatch[] {
		const result: FindMatch[] = [];
		let resultLen = 0;
		consoleObservableLogger.debug(`_doFindMatchesLineByLine(model=${model},searchRange=${searchRange},searchData=${searchData},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): resultLen → ${resultLen}`);

		// Early case for a search range that starts & stops on the same line number
		if (searchRange.startLineNumber === searchRange.endLineNumber) {
			consoleObservableLogger.debug(`>>> Entering _doFindMatchesLineByLine(model=${model},searchRange=${searchRange},searchData=${searchData},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			const text = model.getLineContent(searchRange.startLineNumber).substring(searchRange.startColumn - 1, searchRange.endColumn - 1);
			resultLen = this._findMatchesInLine(searchData, text, searchRange.startLineNumber, searchRange.startColumn - 1, resultLen, result, captureMatches, limitResultCount);
			consoleObservableLogger.debug(`<<< Exiting _doFindMatchesLineByLine(model=${model},searchRange=${searchRange},searchData=${searchData},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			return result;
		}

		// Collect results from first line
		const text = model.getLineContent(searchRange.startLineNumber).substring(searchRange.startColumn - 1);
		resultLen = this._findMatchesInLine(searchData, text, searchRange.startLineNumber, searchRange.startColumn - 1, resultLen, result, captureMatches, limitResultCount);

		// Collect results from middle lines
		for (let lineNumber = searchRange.startLineNumber + 1; lineNumber < searchRange.endLineNumber && resultLen < limitResultCount; lineNumber++) {
			resultLen = this._findMatchesInLine(searchData, model.getLineContent(lineNumber), lineNumber, 0, resultLen, result, captureMatches, limitResultCount);
		}

		// Collect results from last line
		if (resultLen < limitResultCount) {
			const text = model.getLineContent(searchRange.endLineNumber).substring(0, searchRange.endColumn - 1);
			consoleObservableLogger.debug(`_doFindMatchesLineByLine(model=${model},searchRange=${searchRange},searchData=${searchData},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): text → ${text}`);
			resultLen = this._findMatchesInLine(searchData, text, searchRange.endLineNumber, 0, resultLen, result, captureMatches, limitResultCount);
		}

		return result;
	}

	private static _findMatchesInLine(searchData: SearchData, text: string, lineNumber: number, deltaOffset: number, resultLen: number, result: FindMatch[], captureMatches: boolean, limitResultCount: number): number {
		const wordSeparators = searchData.wordSeparators;
		if (!captureMatches && searchData.simpleSearch) {
			consoleObservableLogger.debug(`>>> Entering _findMatchesInLine(searchData=${searchData},text=${text},lineNumber=${lineNumber},deltaOffset=${deltaOffset},resultLen=${resultLen},result=${result},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			const searchString = searchData.simpleSearch;
			const searchStringLen = searchString.length;
			const textLength = text.length;

			let lastMatchIndex = -searchStringLen;
			while ((lastMatchIndex = text.indexOf(searchString, lastMatchIndex + searchStringLen)) !== -1) {
				if (!wordSeparators || isValidMatch(wordSeparators, text, textLength, lastMatchIndex, searchStringLen)) {
					result[resultLen++] = new FindMatch(new Range(lineNumber, lastMatchIndex + 1 + deltaOffset, lineNumber, lastMatchIndex + 1 + searchStringLen + deltaOffset), null);
					if (resultLen >= limitResultCount) {
						return resultLen;
					}
				}
			}
			consoleObservableLogger.debug(`<<< Exiting _findMatchesInLine(searchData=${searchData},text=${text},lineNumber=${lineNumber},deltaOffset=${deltaOffset},resultLen=${resultLen},result=${result},captureMatches=${captureMatches},limitResultCount=${limitResultCount})`);
			return resultLen;
		}

		const searcher = new Searcher(searchData.wordSeparators, searchData.regex);
		consoleObservableLogger.debug(`_findMatchesInLine(searchData=${searchData},text=${text},lineNumber=${lineNumber},deltaOffset=${deltaOffset},resultLen=${resultLen},result=${result},captureMatches=${captureMatches},limitResultCount=${limitResultCount}): searcher → ${searcher}`);
		let m: RegExpExecArray | null;
		// Reset regex to search from the beginning
		searcher.reset(0);
		do {
			m = searcher.next(text);
			if (m) {
				result[resultLen++] = createFindMatch(new Range(lineNumber, m.index + 1 + deltaOffset, lineNumber, m.index + 1 + m[0].length + deltaOffset), m, captureMatches);
				if (resultLen >= limitResultCount) {
					return resultLen;
				}
			}
		} while (m);
		return resultLen;
	}

	public static findNextMatch(model: TextModel, searchParams: SearchParams, searchStart: Position, captureMatches: boolean): FindMatch | null {
		const searchData = searchParams.parseSearchRequest();
		consoleObservableLogger.debug(`findNextMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches}): searchData → ${searchData}`);
		if (!searchData) {
			consoleObservableLogger.debug(`>>> Entering findNextMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches})`);
			consoleObservableLogger.debug(`<<< Exiting findNextMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches})`);
			return null;
		}

		const searcher = new Searcher(searchData.wordSeparators, searchData.regex);
		consoleObservableLogger.debug(`findNextMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches}): searcher → ${searcher}`);

		if (searchData.regex.multiline) {
			return this._doFindNextMatchMultiline(model, searchStart, searcher, captureMatches);
		}
		return this._doFindNextMatchLineByLine(model, searchStart, searcher, captureMatches);
	}

	private static _doFindNextMatchMultiline(model: TextModel, searchStart: Position, searcher: Searcher, captureMatches: boolean): FindMatch | null {
		const searchTextStart = new Position(searchStart.lineNumber, 1);
		consoleObservableLogger.debug(`_doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): searchTextStart → ${searchTextStart}`);
		const deltaOffset = model.getOffsetAt(searchTextStart);
		consoleObservableLogger.debug(`_doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): deltaOffset → ${deltaOffset}`);
		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`_doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lineCount → ${lineCount}`);
		// We always execute multiline search over the lines joined with \n
		// This makes it that \n will match the EOL for both CRLF and LF models
		// We compensate for offset errors in `_getMultilineMatchRange`
		const text = model.getValueInRange(new Range(searchTextStart.lineNumber, searchTextStart.column, lineCount, model.getLineMaxColumn(lineCount)), EndOfLinePreference.LF);
		consoleObservableLogger.debug(`_doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): text → ${text}`);
		const lfCounter = (model.getEOL() === '\r\n' ? new LineFeedCounter(text) : null);
		consoleObservableLogger.debug(`_doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lfCounter → ${lfCounter}`);
		searcher.reset(searchStart.column - 1);
		const m = searcher.next(text);
		consoleObservableLogger.debug(`_doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): m → ${m}`);
		if (m) {
			consoleObservableLogger.debug(`>>> Entering _doFindNextMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			return createFindMatch(
				this._getMultilineMatchRange(model, deltaOffset, text, lfCounter, m.index, m[0]),
				m,
				captureMatches
			);
		}

		if (searchStart.lineNumber !== 1 || searchStart.column !== 1) {
			// Try again from the top
			return this._doFindNextMatchMultiline(model, new Position(1, 1), searcher, captureMatches);
		}

		return null;
	}

	private static _doFindNextMatchLineByLine(model: TextModel, searchStart: Position, searcher: Searcher, captureMatches: boolean): FindMatch | null {
		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`_doFindNextMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lineCount → ${lineCount}`);
		const startLineNumber = searchStart.lineNumber;

		// Look in first line
		const text = model.getLineContent(startLineNumber);
		const r = this._findFirstMatchInLine(searcher, text, startLineNumber, searchStart.column, captureMatches);
		if (r) {
			consoleObservableLogger.debug(`>>> Entering _doFindNextMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			consoleObservableLogger.debug(`<<< Exiting _doFindNextMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			return r;
		}

		for (let i = 1; i <= lineCount; i++) {
			const lineIndex = (startLineNumber + i - 1) % lineCount;
			consoleObservableLogger.debug(`_doFindNextMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lineIndex → ${lineIndex}`);
			const text = model.getLineContent(lineIndex + 1);
			consoleObservableLogger.debug(`_doFindNextMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): text → ${text}`);
			const r = this._findFirstMatchInLine(searcher, text, lineIndex + 1, 1, captureMatches);
			consoleObservableLogger.debug(`_doFindNextMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): r → ${r}`);
			if (r) {
				return r;
			}
		}

		return null;
	}

	private static _findFirstMatchInLine(searcher: Searcher, text: string, lineNumber: number, fromColumn: number, captureMatches: boolean): FindMatch | null {
		// Set regex to search from column
		searcher.reset(fromColumn - 1);
		const m: RegExpExecArray | null = searcher.next(text);
		if (m) {
			consoleObservableLogger.debug(`>>> Entering _findFirstMatchInLine(searcher=${searcher},text=${text},lineNumber=${lineNumber},fromColumn=${fromColumn},captureMatches=${captureMatches})`);
		consoleObservableLogger.debug(`<<< Exiting _findFirstMatchInLine(searcher=${searcher},text=${text},lineNumber=${lineNumber},fromColumn=${fromColumn},captureMatches=${captureMatches})`);
			return createFindMatch(
				new Range(lineNumber, m.index + 1, lineNumber, m.index + 1 + m[0].length),
				m,
				captureMatches
			);
		}
		return null;
	}

	public static findPreviousMatch(model: TextModel, searchParams: SearchParams, searchStart: Position, captureMatches: boolean): FindMatch | null {
		const searchData = searchParams.parseSearchRequest();
		consoleObservableLogger.debug(`findPreviousMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches}): searchData → ${searchData}`);
		if (!searchData) {
			consoleObservableLogger.debug(`>>> Entering findPreviousMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches})`);
			consoleObservableLogger.debug(`<<< Exiting findPreviousMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches})`);
			return null;
		}

		const searcher = new Searcher(searchData.wordSeparators, searchData.regex);
		consoleObservableLogger.debug(`findPreviousMatch(model=${model},searchParams=${searchParams},searchStart=${searchStart},captureMatches=${captureMatches}): searcher → ${searcher}`);

		if (searchData.regex.multiline) {
			return this._doFindPreviousMatchMultiline(model, searchStart, searcher, captureMatches);
		}
		return this._doFindPreviousMatchLineByLine(model, searchStart, searcher, captureMatches);
	}

	private static _doFindPreviousMatchMultiline(model: TextModel, searchStart: Position, searcher: Searcher, captureMatches: boolean): FindMatch | null {
		const matches = this._doFindMatchesMultiline(model, new Range(1, 1, searchStart.lineNumber, searchStart.column), searcher, captureMatches, 10 * LIMIT_FIND_COUNT);
		consoleObservableLogger.debug(`_doFindPreviousMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): matches → ${matches}`);
		if (matches.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _doFindPreviousMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			consoleObservableLogger.debug(`<<< Exiting _doFindPreviousMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			return matches[matches.length - 1];
		}

		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`_doFindPreviousMatchMultiline(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lineCount → ${lineCount}`);
		if (searchStart.lineNumber !== lineCount || searchStart.column !== model.getLineMaxColumn(lineCount)) {
			// Try again with all content
			return this._doFindPreviousMatchMultiline(model, new Position(lineCount, model.getLineMaxColumn(lineCount)), searcher, captureMatches);
		}

		return null;
	}

	private static _doFindPreviousMatchLineByLine(model: TextModel, searchStart: Position, searcher: Searcher, captureMatches: boolean): FindMatch | null {
		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`_doFindPreviousMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lineCount → ${lineCount}`);
		const startLineNumber = searchStart.lineNumber;

		// Look in first line
		const text = model.getLineContent(startLineNumber).substring(0, searchStart.column - 1);
		const r = this._findLastMatchInLine(searcher, text, startLineNumber, captureMatches);
		if (r) {
			consoleObservableLogger.debug(`>>> Entering _doFindPreviousMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			consoleObservableLogger.debug(`<<< Exiting _doFindPreviousMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches})`);
			return r;
		}

		for (let i = 1; i <= lineCount; i++) {
			const lineIndex = (lineCount + startLineNumber - i - 1) % lineCount;
			consoleObservableLogger.debug(`_doFindPreviousMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): lineIndex → ${lineIndex}`);
			const text = model.getLineContent(lineIndex + 1);
			consoleObservableLogger.debug(`_doFindPreviousMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): text → ${text}`);
			const r = this._findLastMatchInLine(searcher, text, lineIndex + 1, captureMatches);
			consoleObservableLogger.debug(`_doFindPreviousMatchLineByLine(model=${model},searchStart=${searchStart},searcher=${searcher},captureMatches=${captureMatches}): r → ${r}`);
			if (r) {
				return r;
			}
		}

		return null;
	}

	private static _findLastMatchInLine(searcher: Searcher, text: string, lineNumber: number, captureMatches: boolean): FindMatch | null {
		let bestResult: FindMatch | null = null;
		let m: RegExpExecArray | null;
		searcher.reset(0);
		while ((m = searcher.next(text))) {
			consoleObservableLogger.debug(`>>> Entering _findLastMatchInLine(searcher=${searcher},text=${text},lineNumber=${lineNumber},captureMatches=${captureMatches})`);
			consoleObservableLogger.debug(`<<< Exiting _findLastMatchInLine(searcher=${searcher},text=${text},lineNumber=${lineNumber},captureMatches=${captureMatches})`);
			bestResult = createFindMatch(new Range(lineNumber, m.index + 1, lineNumber, m.index + 1 + m[0].length), m, captureMatches);
		}
		return bestResult;
	}
}

function leftIsWordBounday(wordSeparators: WordCharacterClassifier, text: string, textLength: number, matchStartIndex: number, matchLength: number): boolean {
	if (matchStartIndex === 0) {
		consoleObservableLogger.debug(`>>> Entering leftIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength})`);
		// Match starts at start of string
		consoleObservableLogger.debug(`<<< Exiting leftIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength})`);
		return true;
	}

	const charBefore = text.charCodeAt(matchStartIndex - 1);
	consoleObservableLogger.debug(`leftIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength}): charBefore → ${charBefore}`);
	if (wordSeparators.get(charBefore) !== WordCharacterClass.Regular) {
		// The character before the match is a word separator
		return true;
	}

	if (charBefore === CharCode.CarriageReturn || charBefore === CharCode.LineFeed) {
		// The character before the match is line break or carriage return.
		return true;
	}

	if (matchLength > 0) {
		const firstCharInMatch = text.charCodeAt(matchStartIndex);
		consoleObservableLogger.debug(`leftIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength}): firstCharInMatch → ${firstCharInMatch}`);
		if (wordSeparators.get(firstCharInMatch) !== WordCharacterClass.Regular) {
			// The first character inside the match is a word separator
			return true;
		}
	}

	return false;
}

function rightIsWordBounday(wordSeparators: WordCharacterClassifier, text: string, textLength: number, matchStartIndex: number, matchLength: number): boolean {
	if (matchStartIndex + matchLength === textLength) {
		consoleObservableLogger.debug(`>>> Entering rightIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength})`);
		// Match ends at end of string
		consoleObservableLogger.debug(`<<< Exiting rightIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength})`);
		return true;
	}

	const charAfter = text.charCodeAt(matchStartIndex + matchLength);
	consoleObservableLogger.debug(`rightIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength}): charAfter → ${charAfter}`);
	if (wordSeparators.get(charAfter) !== WordCharacterClass.Regular) {
		// The character after the match is a word separator
		return true;
	}

	if (charAfter === CharCode.CarriageReturn || charAfter === CharCode.LineFeed) {
		// The character after the match is line break or carriage return.
		return true;
	}

	if (matchLength > 0) {
		const lastCharInMatch = text.charCodeAt(matchStartIndex + matchLength - 1);
		consoleObservableLogger.debug(`rightIsWordBounday(wordSeparators=${wordSeparators},text=${text},textLength=${textLength},matchStartIndex=${matchStartIndex},matchLength=${matchLength}): lastCharInMatch → ${lastCharInMatch}`);
		if (wordSeparators.get(lastCharInMatch) !== WordCharacterClass.Regular) {
			// The last character in the match is a word separator
			return true;
		}
	}

	return false;
}

export function isValidMatch(wordSeparators: WordCharacterClassifier, text: string, textLength: number, matchStartIndex: number, matchLength: number): boolean {
	return (
		leftIsWordBounday(wordSeparators, text, textLength, matchStartIndex, matchLength)
		&& rightIsWordBounday(wordSeparators, text, textLength, matchStartIndex, matchLength)
	);
}

export class Searcher {
	public readonly _wordSeparators: WordCharacterClassifier | null;
	private readonly _searchRegex: RegExp;
	private _prevMatchStartIndex: number;
	private _prevMatchLength: number;

	constructor(wordSeparators: WordCharacterClassifier | null, searchRegex: RegExp,) {
		consoleObservableLogger.debug(`>>> Entering constructor(wordSeparators=${wordSeparators},searchRegex=${searchRegex})`);
		this._wordSeparators = wordSeparators;
		this._searchRegex = searchRegex;
		this._prevMatchStartIndex = -1;
		consoleObservableLogger.debug(`constructor(wordSeparators=${wordSeparators},searchRegex=${searchRegex}): this._wordSeparators → ${this._wordSeparators}`);
		this._prevMatchLength = 0;
	}

	public reset(lastIndex: number): void {
		consoleObservableLogger.debug(`>>> Entering reset(lastIndex=${lastIndex})`);
		this._searchRegex.lastIndex = lastIndex;
		this._prevMatchStartIndex = -1;
		this._prevMatchLength = 0;
		consoleObservableLogger.debug(`reset(lastIndex=${lastIndex}): this._prevMatchStartIndex → ${this._prevMatchStartIndex}`);
	}

	public next(text: string): RegExpExecArray | null {
		const textLength = text.length;

		let m: RegExpExecArray | null;
		do {
			if (this._prevMatchStartIndex + this._prevMatchLength === textLength) {
				consoleObservableLogger.debug(`>>> Entering next(text=${text})`);
				// Reached the end of the line
				consoleObservableLogger.debug(`<<< Exiting next(text=${text})`);
				return null;
			}

			m = this._searchRegex.exec(text);
			if (!m) {
				return null;
			}

			const matchStartIndex = m.index;
			const matchLength = m[0].length;
			if (matchStartIndex === this._prevMatchStartIndex && matchLength === this._prevMatchLength) {
				if (matchLength === 0) {
					// the search result is an empty string and won't advance `regex.lastIndex`, so `regex.exec` will stuck here
					// we attempt to recover from that by advancing by two if surrogate pair found and by one otherwise
					if (strings.getNextCodePoint(text, textLength, this._searchRegex.lastIndex) > 0xFFFF) {
						this._searchRegex.lastIndex += 2;
					} else {
						this._searchRegex.lastIndex += 1;
					}
					continue;
				}
				// Exit early if the regex matches the same range twice
				return null;
			}
			this._prevMatchStartIndex = matchStartIndex;
			this._prevMatchLength = matchLength;
			consoleObservableLogger.debug(`next(text=${text}): this._prevMatchStartIndex → ${this._prevMatchStartIndex}`);

			if (!this._wordSeparators || isValidMatch(this._wordSeparators, text, textLength, matchStartIndex, matchLength)) {
				consoleObservableLogger.debug(`next(text=${text}): this._prevMatchLength → ${this._prevMatchLength}`);
				return m;
			}

		} while (m);

		return null;
	}
}
