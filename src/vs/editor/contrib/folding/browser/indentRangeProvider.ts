consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { ITextModel } from '../../../common/model.js';
import { computeIndentLevel } from '../../../common/model/utils.js';
import { FoldingMarkers } from '../../../common/languages/languageConfiguration.js';
import { ILanguageConfigurationService } from '../../../common/languages/languageConfigurationRegistry.js';
import { FoldingRegions, MAX_LINE_NUMBER } from './foldingRanges.js';
import { FoldingLimitReporter, RangeProvider } from './folding.js';

const MAX_FOLDING_REGIONS_FOR_INDENT_DEFAULT = 5000;

const ID_INDENT_PROVIDER = 'indent';

export class IndentRangeProvider implements RangeProvider {
	readonly id = ID_INDENT_PROVIDER;

	constructor(
		private readonly editorModel: ITextModel,
		private readonly languageConfigurationService: ILanguageConfigurationService,
		private readonly foldingRangesLimit: FoldingLimitReporter
	) { }

	dispose() { }

	compute(cancelationToken: CancellationToken,): Promise<FoldingRegions> {
		const foldingRules = this.languageConfigurationService.getLanguageConfiguration(this.editorModel.getLanguageId()).foldingRules;
		const offSide = foldingRules && !!foldingRules.offSide;
		const markers = foldingRules && foldingRules.markers;
		return Promise.resolve(computeRanges(this.editorModel, offSide, markers, this.foldingRangesLimit));
	}
}

// public only for testing
export class RangesCollector {
	private readonly _startIndexes: number[];
	private readonly _endIndexes: number[];
	private readonly _indentOccurrences: number[];
	private _length: number;
	private readonly _foldingRangesLimit: FoldingLimitReporter;

	constructor(foldingRangesLimit: FoldingLimitReporter) {
		consoleObservableLogger.debug(`>>> Entering constructor(foldingRangesLimit=${foldingRangesLimit})`);
		this._startIndexes = [];
		this._endIndexes = [];
		this._indentOccurrences = [];
		consoleObservableLogger.debug(`constructor(foldingRangesLimit=${foldingRangesLimit}): this._startIndexes → ${this._startIndexes}`);
		this._length = 0;
		this._foldingRangesLimit = foldingRangesLimit;
	}

	public insertFirst(startLineNumber: number, endLineNumber: number, indent: number) {
		consoleObservableLogger.debug(`>>> Entering insertFirst(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},indent=${indent})`);
		if (startLineNumber > MAX_LINE_NUMBER || endLineNumber > MAX_LINE_NUMBER) {
			return;
		}
		const index = this._length;
		this._startIndexes[index] = startLineNumber;
		this._endIndexes[index] = endLineNumber;
		this._length++;
		if (indent < 1000) {
			this._indentOccurrences[indent] = (this._indentOccurrences[indent] || 0) + 1;
		}
		consoleObservableLogger.debug(`<<< Exiting insertFirst(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},indent=${indent})`);
	}

	public toIndentRanges(model: ITextModel) {
		consoleObservableLogger.debug(`>>> Entering toIndentRanges(model=${model})`);
		const limit = this._foldingRangesLimit.limit;
		if (this._length <= limit) {
			this._foldingRangesLimit.update(this._length, false);

			// reverse and create arrays of the exact length
			const startIndexes = new Uint32Array(this._length);
			const endIndexes = new Uint32Array(this._length);
			for (let i = this._length - 1, k = 0; i >= 0; i--, k++) {
				startIndexes[k] = this._startIndexes[i];
				endIndexes[k] = this._endIndexes[i];
			}
			return new FoldingRegions(startIndexes, endIndexes);
		} else {
			this._foldingRangesLimit.update(this._length, limit);

			let entries = 0;
			let maxIndent = this._indentOccurrences.length;
			consoleObservableLogger.debug(`toIndentRanges(model=${model}): maxIndent → ${maxIndent}`);
			for (let i = 0; i < this._indentOccurrences.length; i++) {
				const n = this._indentOccurrences[i];
				if (n) {
					if (n + entries > limit) {
						maxIndent = i;
						break;
					}
					entries += n;
				}
			}
			const tabSize = model.getOptions().tabSize;
			consoleObservableLogger.debug(`toIndentRanges(model=${model}): tabSize → ${tabSize}`);
			// reverse and create arrays of the exact length
			const startIndexes = new Uint32Array(limit);
			consoleObservableLogger.debug(`toIndentRanges(model=${model}): startIndexes → ${startIndexes}`);
			const endIndexes = new Uint32Array(limit);
			for (let i = this._length - 1, k = 0; i >= 0; i--) {
				const startIndex = this._startIndexes[i];
				const lineContent = model.getLineContent(startIndex);
				consoleObservableLogger.debug(`toIndentRanges(model=${model}): lineContent → ${lineContent}`);
				const indent = computeIndentLevel(lineContent, tabSize);
				if (indent < maxIndent || (indent === maxIndent && entries++ < limit)) {
					startIndexes[k] = startIndex;
					endIndexes[k] = this._endIndexes[i];
					k++;
				}
			}
			consoleObservableLogger.debug(`toIndentRanges(model=${model}): endIndexes → ${endIndexes}`);
			return new FoldingRegions(startIndexes, endIndexes);
		}

	}
}


interface PreviousRegion {
	indent: number; // indent or -2 if a marker
	endAbove: number; // end line number for the region above
	line: number; // start line of the region. Only used for marker regions.
}

const foldingRangesLimitDefault: FoldingLimitReporter = {
	limit: MAX_FOLDING_REGIONS_FOR_INDENT_DEFAULT,
	update: () => { }
};

export function computeRanges(model: ITextModel, offSide: boolean, markers?: FoldingMarkers, foldingRangesLimit: FoldingLimitReporter = foldingRangesLimitDefault): FoldingRegions {
	const tabSize = model.getOptions().tabSize;
	consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): tabSize → ${tabSize}`);
	const result = new RangesCollector(foldingRangesLimit);
	consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): result → ${result}`);

	let pattern: RegExp | undefined = undefined;
	let startPattern: RegExp | undefined = undefined;
	let endPattern: RegExp | undefined = undefined;
	if (markers) {
		consoleObservableLogger.debug(`>>> Entering computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit})`);
		if (markers.start.flags === markers.end.flags) {
			pattern = new RegExp(`(${markers.start.source})|(?:${markers.end.source})`, markers.start.flags);
		} else {
			startPattern = markers.start;
			endPattern = markers.end;
		}
	}

	const previousRegions: PreviousRegion[] = [];
	const line = model.getLineCount() + 1;
	previousRegions.push({ indent: -1, endAbove: line, line }); // sentinel, to make sure there's at least one entry

	for (let line = model.getLineCount(); line > 0; line--) {
		const lineContent = model.getLineContent(line);
		consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): lineContent → ${lineContent}`);
		const indent = computeIndentLevel(lineContent, tabSize);
		consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): indent → ${indent}`);
		let previous = previousRegions[previousRegions.length - 1];
		consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): previous → ${previous}`);
		if (indent === -1) {
			if (offSide) {
				// for offSide languages, empty lines are associated to the previous block
				// note: the next block is already written to the results, so this only
				// impacts the end position of the block before
				previous.endAbove = line;
				consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): previous.endAbove → ${previous.endAbove}`);
			}
			continue; // only whitespace
		}
		let isStartMatch = false;
		let isEndMatch = false;
		let m;
		if (pattern) {
			pattern.lastIndex = 0;
			consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): pattern.lastIndex → ${pattern.lastIndex}`);
			if ((m = pattern.exec(lineContent))) {
				isStartMatch = !!m[1];
				isEndMatch = !isStartMatch;
			}
		} else {
			if (startPattern) {
				startPattern.lastIndex = 0;
				consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): startPattern.lastIndex → ${startPattern.lastIndex}`);
				isStartMatch = startPattern.test(lineContent);
			}
			if (!isStartMatch && endPattern) {
				endPattern.lastIndex = 0;
				consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): endPattern.lastIndex → ${endPattern.lastIndex}`);
				isEndMatch = endPattern.test(lineContent);
			}
		}
		if (isStartMatch || isEndMatch) {
			// folding pattern match
			if (isStartMatch) { // start pattern match
				// discard all regions until the folding pattern
				let i = previousRegions.length - 1;
				while (i > 0 && previousRegions[i].indent !== -2) {
					i--;
				}
				if (i > 0) {
					previousRegions.length = i + 1;
					consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): previousRegions.length → ${previousRegions.length}`);
					previous = previousRegions[i];

					// new folding range from pattern, includes the end line
					result.insertFirst(line, previous.line, indent);
					previous.line = line;
					consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): previous.line → ${previous.line}`);
					previous.indent = indent;
					previous.endAbove = line;
					consoleObservableLogger.debug(`computeRanges(model=${model},offSide=${offSide},markers=${markers},foldingRangesLimit=${foldingRangesLimit}): previous.indent → ${previous.indent}`);
					continue;
				} else {
					// no end marker found, treat line as a regular line
				}
			} else { // end pattern match
				previousRegions.push({ indent: -2, endAbove: line, line });
				continue;
			}
		}
		if (previous.indent > indent) {
			// discard all regions with larger indent
			do {
				previousRegions.pop();
				previous = previousRegions[previousRegions.length - 1];
			} while (previous.indent > indent);

			// new folding range
			const endLineNumber = previous.endAbove - 1;
			if (endLineNumber - line >= 1) { // needs at east size 1
				result.insertFirst(line, endLineNumber, indent);
			}
		}
		if (previous.indent === indent) {
			previous.endAbove = line;
		} else { // previous.indent < indent
			// new region with a bigger indent
			previousRegions.push({ indent, endAbove: line, line });
		}
	}
	return result.toIndentRanges(model);
}
