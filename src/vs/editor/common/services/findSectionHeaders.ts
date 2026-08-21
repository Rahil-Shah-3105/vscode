consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRange } from '../core/range.js';
import { FoldingRules } from '../languages/languageConfiguration.js';
import { isMultilineRegexSource } from '../model/textModelSearch.js';
import { regExpLeadsToEndlessLoop } from '../../../base/common/strings.js';

export interface ISectionHeaderFinderTarget {
	getLineCount(): number;
	getLineContent(lineNumber: number): string;
}

export interface FindSectionHeaderOptions {
	foldingRules?: FoldingRules;
	findRegionSectionHeaders: boolean;
	findMarkSectionHeaders: boolean;
	markSectionHeaderRegex: string;
}

export interface SectionHeader {
	/**
	 * The location of the header text in the text model.
	 */
	range: IRange;
	/**
	 * The section header text.
	 */
	text: string;
	/**
	 * Whether the section header includes a separator line.
	 */
	hasSeparatorLine: boolean;
	/**
	 * This section should be omitted before rendering if it's not in a comment.
	 */
	shouldBeInComments: boolean;
}

const trimDashesRegex = /^-+|-+$/g;

const CHUNK_SIZE = 100;
const MAX_SECTION_LINES = 5;

/**
 * Find section headers in the model.
 *
 * @param model the text model to search in
 * @param options options to search with
 * @returns an array of section headers
 */
export function findSectionHeaders(model: ISectionHeaderFinderTarget, options: FindSectionHeaderOptions): SectionHeader[] {
	let headers: SectionHeader[] = [];
	if (options.findRegionSectionHeaders && options.foldingRules?.markers) {
		consoleObservableLogger.debug(`>>> Entering findSectionHeaders(model=${model},options=${options})`);
		const regionHeaders = collectRegionHeaders(model, options);
		headers = headers.concat(regionHeaders);
		consoleObservableLogger.debug(`findSectionHeaders(model=${model},options=${options}): regionHeaders → ${regionHeaders}`);
	}
	if (options.findMarkSectionHeaders) {
		const markHeaders = collectMarkHeaders(model, options);
		consoleObservableLogger.debug(`findSectionHeaders(model=${model},options=${options}): markHeaders → ${markHeaders}`);
		headers = headers.concat(markHeaders);
	}
	consoleObservableLogger.debug(`findSectionHeaders(model=${model},options=${options}): headers → ${headers}`);
	return headers;
}

function collectRegionHeaders(model: ISectionHeaderFinderTarget, options: FindSectionHeaderOptions): SectionHeader[] {
	const regionHeaders: SectionHeader[] = [];
	const endLineNumber = model.getLineCount();
	for (let lineNumber = 1; lineNumber <= endLineNumber; lineNumber++) {
		consoleObservableLogger.debug(`>>> Entering collectRegionHeaders(model=${model},options=${options})`);
		const lineContent = model.getLineContent(lineNumber);
		const match = lineContent.match(options.foldingRules!.markers!.start);
		consoleObservableLogger.debug(`collectRegionHeaders(model=${model},options=${options}): lineContent → ${lineContent}`);
		if (match) {
			const range = { startLineNumber: lineNumber, startColumn: match[0].length + 1, endLineNumber: lineNumber, endColumn: lineContent.length + 1 };
			if (range.endColumn > range.startColumn) {
				const sectionHeader = {
					range,
					...getHeaderText(lineContent.substring(match[0].length)),
					shouldBeInComments: false
				};
				if (sectionHeader.text || sectionHeader.hasSeparatorLine) {
					regionHeaders.push(sectionHeader);
				}
			}
		}
	}
	return regionHeaders;
}

export function collectMarkHeaders(model: ISectionHeaderFinderTarget, options: FindSectionHeaderOptions): SectionHeader[] {
	const markHeaders: SectionHeader[] = [];
	const endLineNumber = model.getLineCount();
	consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): endLineNumber → ${endLineNumber}`);

	// Validate regex to prevent infinite loops
	if (!options.markSectionHeaderRegex || options.markSectionHeaderRegex.trim() === '') {
		consoleObservableLogger.debug(`>>> Entering collectMarkHeaders(model=${model},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting collectMarkHeaders(model=${model},options=${options})`);
		return markHeaders;
	}

	// Create regex with flags for:
	// - 'd' for indices to get proper match positions
	// - 'm' for multi-line mode so ^ and $ match line starts/ends
	// - 's' for dot-all mode so . matches newlines
	const multiline = isMultilineRegexSource(options.markSectionHeaderRegex);
	consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): multiline → ${multiline}`);
	const regex = new RegExp(options.markSectionHeaderRegex, `gdm${multiline ? 's' : ''}`);
	consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): regex → ${regex}`);

	// Check if the regex would lead to an endless loop
	if (regExpLeadsToEndlessLoop(regex)) {
		return markHeaders;
	}

	// Process text in overlapping chunks for better performance
	for (let startLine = 1; startLine <= endLineNumber; startLine += CHUNK_SIZE - MAX_SECTION_LINES) {
		const endLine = Math.min(startLine + CHUNK_SIZE - 1, endLineNumber);
		consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): endLine → ${endLine}`);
		const lines: string[] = [];

		// Collect lines for the current chunk
		for (let i = startLine; i <= endLine; i++) {
			lines.push(model.getLineContent(i));
		}

		const text = lines.join('\n');
		consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): text → ${text}`);
		regex.lastIndex = 0;

		consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): regex.lastIndex → ${regex.lastIndex}`);
		let match: RegExpExecArray | null;
		while ((match = regex.exec(text)) !== null) {
			// Calculate which line this match starts on by counting newlines before it
			const precedingText = text.substring(0, match.index);
			consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): precedingText → ${precedingText}`);
			const lineOffset = (precedingText.match(/\n/g) || []).length;
			consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): lineOffset → ${lineOffset}`);
			const lineNumber = startLine + lineOffset;

			// Calculate match height to check overlap properly
			const matchLines = match[0].split('\n');
			consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): matchLines → ${matchLines}`);
			const matchHeight = matchLines.length;
			const matchEndLine = lineNumber + matchHeight - 1;

			// Calculate start column - need to find the start of the line containing the match
			const lineStartIndex = precedingText.lastIndexOf('\n') + 1;
			consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): lineStartIndex → ${lineStartIndex}`);
			const startColumn = match.index - lineStartIndex + 1;

			// Calculate end column - need to handle multi-line matches
			const lastMatchLine = matchLines[matchLines.length - 1];
			const endColumn = matchHeight === 1 ? startColumn + match[0].length : lastMatchLine.length + 1;

			const range = {
				startLineNumber: lineNumber,
				startColumn,
				endLineNumber: matchEndLine,
				endColumn
			};

			const text2 = (match.groups ?? {})['label'] ?? '';
			consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): text2 → ${text2}`);
			const hasSeparatorLine = ((match.groups ?? {})['separator'] ?? '') !== '';
			consoleObservableLogger.debug(`collectMarkHeaders(model=${model},options=${options}): hasSeparatorLine → ${hasSeparatorLine}`);

			const sectionHeader = {
				range,
				text: text2,
				hasSeparatorLine,
				shouldBeInComments: true
			};

			if (sectionHeader.text || sectionHeader.hasSeparatorLine) {
				// only push if the previous one doesn't have this same linbe
				if (markHeaders.length === 0 || markHeaders[markHeaders.length - 1].range.endLineNumber < sectionHeader.range.startLineNumber) {
					markHeaders.push(sectionHeader);
				}
			}

			// Move lastIndex past the current match to avoid infinite loop
			regex.lastIndex = match.index + match[0].length;
		}
	}

	return markHeaders;
}

function getHeaderText(text: string): { text: string; hasSeparatorLine: boolean } {
	consoleObservableLogger.debug(`>>> Entering getHeaderText(text=${text})`);
	text = text.trim();
	const hasSeparatorLine = text.startsWith('-');
	consoleObservableLogger.debug(`getHeaderText(text=${text}): hasSeparatorLine → ${hasSeparatorLine}`);
	text = text.replace(trimDashesRegex, '');
	consoleObservableLogger.debug(`getHeaderText(text=${text}): text → ${text}`);
	return { text, hasSeparatorLine };
}
