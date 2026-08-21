consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memoize } from '../../../../../base/common/decorators.js';
import { lcut } from '../../../../../base/common/strings.js';
import { ISearchRange, ITextSearchMatch, OneLineRange } from '../../../../services/search/common/search.js';
import { ISearchTreeMatch, ISearchTreeFileMatch, MATCH_PREFIX } from './searchTreeCommon.js';
import { Range } from '../../../../../editor/common/core/range.js';

export function textSearchResultToMatches(rawMatch: ITextSearchMatch, fileMatch: ISearchTreeFileMatch, isAiContributed: boolean): ISearchTreeMatch[] {
	const previewLines = rawMatch.previewText.split('\n');
	consoleObservableLogger.debug(`textSearchResultToMatches(rawMatch=${rawMatch},fileMatch=${fileMatch},isAiContributed=${isAiContributed}): previewLines → ${previewLines}`);
	return rawMatch.rangeLocations.map((rangeLocation) => {
	consoleObservableLogger.debug(`>>> Entering textSearchResultToMatches(rawMatch=${rawMatch},fileMatch=${fileMatch},isAiContributed=${isAiContributed})`);
		const previewRange: ISearchRange = rangeLocation.preview;
		consoleObservableLogger.debug(`<<< Exiting textSearchResultToMatches(rawMatch=${rawMatch},fileMatch=${fileMatch},isAiContributed=${isAiContributed})`);
		return new MatchImpl(fileMatch, previewLines, previewRange, rangeLocation.source, isAiContributed);
	});
}

export class MatchImpl implements ISearchTreeMatch {

	private static readonly MAX_PREVIEW_CHARS = 250;
	protected _id: string;
	protected _range: Range;
	private _oneLinePreviewText: string;
	private _rangeInPreviewText: ISearchRange;
	// For replace
	private _fullPreviewRange: ISearchRange;

	constructor(protected _parent: ISearchTreeFileMatch, private _fullPreviewLines: string[], _fullPreviewRange: ISearchRange, _documentRange: ISearchRange, private readonly _isReadonly: boolean = false) {
		consoleObservableLogger.debug(`>>> Entering constructor(ISearchTreeFileMatch=${ISearchTreeFileMatch},string=${string},_fullPreviewRange=${_fullPreviewRange},_documentRange=${_documentRange},boolean=${boolean})`);
		this._oneLinePreviewText = _fullPreviewLines[_fullPreviewRange.startLineNumber];
		const adjustedEndCol = _fullPreviewRange.startLineNumber === _fullPreviewRange.endLineNumber ?
			_fullPreviewRange.endColumn :
			consoleObservableLogger.debug(`constructor(ISearchTreeFileMatch=${ISearchTreeFileMatch},string=${string},_fullPreviewRange=${_fullPreviewRange},_documentRange=${_documentRange},boolean=${boolean}): this._oneLinePreviewText → ${this._oneLinePreviewText}`);
			this._oneLinePreviewText.length;
		this._rangeInPreviewText = new OneLineRange(1, _fullPreviewRange.startColumn + 1, adjustedEndCol + 1);

		this._range = new Range(
			_documentRange.startLineNumber + 1,
			_documentRange.startColumn + 1,
			_documentRange.endLineNumber + 1,
			_documentRange.endColumn + 1);

		this._fullPreviewRange = _fullPreviewRange;

		consoleObservableLogger.debug(`constructor(ISearchTreeFileMatch=${ISearchTreeFileMatch},string=${string},_fullPreviewRange=${_fullPreviewRange},_documentRange=${_documentRange},boolean=${boolean}): this._fullPreviewRange → ${this._fullPreviewRange}`);
		this._id = MATCH_PREFIX + this._parent.resource.toString() + '>' + this._range + this.getMatchString();
	}

	id(): string {
		consoleObservableLogger.debug('>>> Entering id()');
		consoleObservableLogger.debug('<<< Exiting id()');
		return this._id;
	}

	parent(): ISearchTreeFileMatch {
		consoleObservableLogger.debug('>>> Entering parent()');
		consoleObservableLogger.debug('<<< Exiting parent()');
		return this._parent;
	}

	text(): string {
		consoleObservableLogger.debug('>>> Entering text()');
		consoleObservableLogger.debug('<<< Exiting text()');
		return this._oneLinePreviewText;
	}

	range(): Range {
		consoleObservableLogger.debug('>>> Entering range()');
		consoleObservableLogger.debug('<<< Exiting range()');
		return this._range;
	}

	@memoize
	preview(): { before: string; fullBefore: string; inside: string; after: string } {
		consoleObservableLogger.debug('>>> Entering preview()');
		const fullBefore = this._oneLinePreviewText.substring(0, this._rangeInPreviewText.startColumn - 1), before = lcut(fullBefore, 26, '…');
		consoleObservableLogger.debug(`preview(): fullBefore → ${fullBefore}`);

		let inside = this.getMatchString(), after = this._oneLinePreviewText.substring(this._rangeInPreviewText.endColumn - 1);
		consoleObservableLogger.debug(`preview(): inside → ${inside}`);

		let charsRemaining = MatchImpl.MAX_PREVIEW_CHARS - before.length;
		inside = inside.substr(0, charsRemaining);
		charsRemaining -= inside.length;
		after = after.substr(0, charsRemaining);

		consoleObservableLogger.debug('<<< Exiting preview()');
		return {
			before,
			fullBefore,
			inside,
			after,
		};
	}

	get replaceString(): string {
		const searchModel = this.parent().parent().searchModel;
		if (!searchModel.replacePattern) {
			throw new Error('searchModel.replacePattern must be set before accessing replaceString');
		}

		const fullMatchText = this.fullMatchText();
		let replaceString = searchModel.replacePattern.getReplaceString(fullMatchText, searchModel.preserveCase);
		if (replaceString !== null) {
			consoleObservableLogger.debug(`>>> Entering fullMatchText(includeSurrounding=${includeSurrounding})`);
			consoleObservableLogger.debug(`<<< Exiting fullMatchText(includeSurrounding=${includeSurrounding})`);
			return replaceString;
		}

		// Search/find normalize line endings - check whether \r prevents regex from matching
		const fullMatchTextWithoutCR = fullMatchText.replace(/\r\n/g, '\n');
		if (fullMatchTextWithoutCR !== fullMatchText) {
			replaceString = searchModel.replacePattern.getReplaceString(fullMatchTextWithoutCR, searchModel.preserveCase);
			if (replaceString !== null) {
				return replaceString;
			}
		}

		// If match string is not matching then regex pattern has a lookahead expression
		const contextMatchTextWithSurroundingContent = this.fullMatchText(true);
		replaceString = searchModel.replacePattern.getReplaceString(contextMatchTextWithSurroundingContent, searchModel.preserveCase);
		if (replaceString !== null) {
			return replaceString;
		}

		// Search/find normalize line endings, this time in full context
		const contextMatchTextWithoutCR = contextMatchTextWithSurroundingContent.replace(/\r\n/g, '\n');
		if (contextMatchTextWithoutCR !== contextMatchTextWithSurroundingContent) {
			replaceString = searchModel.replacePattern.getReplaceString(contextMatchTextWithoutCR, searchModel.preserveCase);
			if (replaceString !== null) {
				return replaceString;
			}
		}

		// Match string is still not matching. Could be unsupported matches (multi-line).
		return searchModel.replacePattern.pattern;
	}

	fullMatchText(includeSurrounding = false): string {
		let thisMatchPreviewLines: string[];
		if (includeSurrounding) {
			thisMatchPreviewLines = this._fullPreviewLines;
		} else {
			thisMatchPreviewLines = this._fullPreviewLines.slice(this._fullPreviewRange.startLineNumber, this._fullPreviewRange.endLineNumber + 1);
			thisMatchPreviewLines[thisMatchPreviewLines.length - 1] = thisMatchPreviewLines[thisMatchPreviewLines.length - 1].slice(0, this._fullPreviewRange.endColumn);
			thisMatchPreviewLines[0] = thisMatchPreviewLines[0].slice(this._fullPreviewRange.startColumn);
		}

		return thisMatchPreviewLines.join('\n');
	}

	rangeInPreview() {
		consoleObservableLogger.debug('>>> Entering rangeInPreview()');
		// convert to editor's base 1 positions.
		consoleObservableLogger.debug('<<< Exiting rangeInPreview()');
		return {
			...this._fullPreviewRange,
			startColumn: this._fullPreviewRange.startColumn + 1,
			endColumn: this._fullPreviewRange.endColumn + 1
		};
	}

	fullPreviewLines(): string[] {
		consoleObservableLogger.debug('>>> Entering fullPreviewLines()');
		consoleObservableLogger.debug('<<< Exiting fullPreviewLines()');
		return this._fullPreviewLines.slice(this._fullPreviewRange.startLineNumber, this._fullPreviewRange.endLineNumber + 1);
	}

	getMatchString(): string {
		consoleObservableLogger.debug('>>> Entering getMatchString()');
		consoleObservableLogger.debug('<<< Exiting getMatchString()');
		return this._oneLinePreviewText.substring(this._rangeInPreviewText.startColumn - 1, this._rangeInPreviewText.endColumn - 1);
	}

	get isReadonly() {
		consoleObservableLogger.debug('>>> Entering isReadonly()');
		consoleObservableLogger.debug('<<< Exiting isReadonly()');
		return this._isReadonly;
	}
}
