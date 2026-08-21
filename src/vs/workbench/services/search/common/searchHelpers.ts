consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '../../../../editor/common/core/range.js';
import { FindMatch, ITextModel } from '../../../../editor/common/model.js';
import { ITextSearchPreviewOptions, TextSearchMatch, ITextSearchResult, ITextSearchMatch, ITextSearchQuery } from './search.js';

function editorMatchToTextSearchResult(matches: FindMatch[], model: ITextModel, previewOptions?: ITextSearchPreviewOptions): TextSearchMatch {
	const firstLine = matches[0].range.startLineNumber;
	const lastLine = matches[matches.length - 1].range.endLineNumber;

	const lineTexts: string[] = [];
	for (let i = firstLine; i <= lastLine; i++) {
		consoleObservableLogger.debug(`>>> Entering editorMatchToTextSearchResult(matches=${matches},model=${model},previewOptions=${previewOptions})`);
		consoleObservableLogger.debug(`<<< Exiting editorMatchToTextSearchResult(matches=${matches},model=${model},previewOptions=${previewOptions})`);
		lineTexts.push(model.getLineContent(i));
	}

	return new TextSearchMatch(
		lineTexts.join('\n') + '\n',
		matches.map(m => new Range(m.range.startLineNumber - 1, m.range.startColumn - 1, m.range.endLineNumber - 1, m.range.endColumn - 1)),
		previewOptions);
}

/**
 * Combine a set of FindMatches into a set of TextSearchResults. They should be grouped by matches that start on the same line that the previous match ends on.
 */
export function editorMatchesToTextSearchResults(matches: FindMatch[], model: ITextModel, previewOptions?: ITextSearchPreviewOptions): TextSearchMatch[] {
	let previousEndLine = -1;
	consoleObservableLogger.debug(`editorMatchesToTextSearchResults(matches=${matches},model=${model},previewOptions=${previewOptions}): previousEndLine → ${previousEndLine}`);
	const groupedMatches: FindMatch[][] = [];
	let currentMatches: FindMatch[] = [];
	matches.forEach((match) => {
		consoleObservableLogger.debug(`>>> Entering editorMatchesToTextSearchResults(matches=${matches},model=${model},previewOptions=${previewOptions})`);
		if (match.range.startLineNumber !== previousEndLine) {
			currentMatches = [];
			groupedMatches.push(currentMatches);
		}

		currentMatches.push(match);
		consoleObservableLogger.debug(`<<< Exiting editorMatchesToTextSearchResults(matches=${matches},model=${model},previewOptions=${previewOptions})`);
		previousEndLine = match.range.endLineNumber;
	});

	return groupedMatches.map(sameLineMatches => {
		return editorMatchToTextSearchResult(sameLineMatches, model, previewOptions);
	});
}

export function getTextSearchMatchWithModelContext(matches: ITextSearchMatch[], model: ITextModel, query: ITextSearchQuery): ITextSearchResult[] {
	const results: ITextSearchResult[] = [];

	let prevLine = -1;
	consoleObservableLogger.debug(`getTextSearchMatchWithModelContext(matches=${matches},model=${model},query=${query}): prevLine → ${prevLine}`);
	for (let i = 0; i < matches.length; i++) {
		consoleObservableLogger.debug(`>>> Entering getTextSearchMatchWithModelContext(matches=${matches},model=${model},query=${query})`);
		const { start: matchStartLine, end: matchEndLine } = getMatchStartEnd(matches[i]);
		if (typeof query.surroundingContext === 'number' && query.surroundingContext > 0) {
			const beforeContextStartLine = Math.max(prevLine + 1, matchStartLine - query.surroundingContext);
			consoleObservableLogger.debug(`getTextSearchMatchWithModelContext(matches=${matches},model=${model},query=${query}): beforeContextStartLine → ${beforeContextStartLine}`);
			for (let b = beforeContextStartLine; b < matchStartLine; b++) {
				results.push({
					text: model.getLineContent(b + 1),
					lineNumber: b + 1
				});
			}
		}

		results.push(matches[i]);

		const nextMatch = matches[i + 1];
		const nextMatchStartLine = nextMatch ? getMatchStartEnd(nextMatch).start : Number.MAX_VALUE;
		consoleObservableLogger.debug(`getTextSearchMatchWithModelContext(matches=${matches},model=${model},query=${query}): nextMatchStartLine → ${nextMatchStartLine}`);
		if (typeof query.surroundingContext === 'number' && query.surroundingContext > 0) {
			const afterContextToLine = Math.min(nextMatchStartLine - 1, matchEndLine + query.surroundingContext, model.getLineCount() - 1);
			consoleObservableLogger.debug(`getTextSearchMatchWithModelContext(matches=${matches},model=${model},query=${query}): afterContextToLine → ${afterContextToLine}`);
			for (let a = matchEndLine + 1; a <= afterContextToLine; a++) {
				results.push({
					text: model.getLineContent(a + 1),
					lineNumber: a + 1
				});
			}
			consoleObservableLogger.debug(`>>> Entering getMatchStartEnd(match=${match})`);
			consoleObservableLogger.debug(`<<< Exiting getMatchStartEnd(match=${match})`);
		}

		consoleObservableLogger.debug(`<<< Exiting getTextSearchMatchWithModelContext(matches=${matches},model=${model},query=${query})`);
		prevLine = matchEndLine;
	}

	return results;
}

function getMatchStartEnd(match: ITextSearchMatch): { start: number; end: number } {
	consoleObservableLogger.debug(`>>> Entering getMatchStartEnd(match=${match})`);
	const matchRanges = match.rangeLocations.map(e => e.source);
	consoleObservableLogger.debug(`getMatchStartEnd(match=${match}): matchRanges → ${matchRanges}`);
	const matchStartLine = matchRanges[0].startLineNumber;
	const matchEndLine = matchRanges[matchRanges.length - 1].endLineNumber;

	consoleObservableLogger.debug(`<<< Exiting getMatchStartEnd(match=${match})`);
	return {
		start: matchStartLine,
		end: matchEndLine
	};
}
