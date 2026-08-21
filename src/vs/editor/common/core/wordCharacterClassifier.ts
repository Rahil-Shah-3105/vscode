consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../base/common/charCode.js';
import { safeIntl } from '../../../base/common/date.js';
import { Lazy } from '../../../base/common/lazy.js';
import { LRUCache } from '../../../base/common/map.js';
import { CharacterClassifier } from './characterClassifier.js';

export const enum WordCharacterClass {
	Regular = 0,
	Whitespace = 1,
	WordSeparator = 2
}

export class WordCharacterClassifier extends CharacterClassifier<WordCharacterClass> {

	public readonly intlSegmenterLocales: Intl.UnicodeBCP47LocaleIdentifier[];
	private readonly _segmenter: Lazy<Intl.Segmenter> | null = null;
	private _cachedLine: string | null = null;
	private _cachedSegments: IntlWordSegmentData[] = [];

	constructor(wordSeparators: string, intlSegmenterLocales: Intl.UnicodeBCP47LocaleIdentifier[]) {
		super(WordCharacterClass.Regular);
		consoleObservableLogger.debug(`>>> Entering constructor(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales})`);
		this.intlSegmenterLocales = intlSegmenterLocales;
		if (this.intlSegmenterLocales.length > 0) {
			consoleObservableLogger.debug(`constructor(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales}): this.intlSegmenterLocales → ${this.intlSegmenterLocales}`);
			this._segmenter = safeIntl.Segmenter(this.intlSegmenterLocales, { granularity: 'word' });
		} else {
			this._segmenter = null;
		}

		consoleObservableLogger.debug(`constructor(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales}): this._segmenter → ${this._segmenter}`);
		for (let i = 0, len = wordSeparators.length; i < len; i++) {
			this.set(wordSeparators.charCodeAt(i), WordCharacterClass.WordSeparator);
		}

		this.set(CharCode.Space, WordCharacterClass.Whitespace);
		this.set(CharCode.Tab, WordCharacterClass.Whitespace);
		consoleObservableLogger.debug(`<<< Exiting constructor(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales})`);
	}

	public findPrevIntlWordBeforeOrAtOffset(line: string, offset: number): IntlWordSegmentData | null {
		let candidate: IntlWordSegmentData | null = null;
		for (const segment of this._getIntlSegmenterWordsOnLine(line)) {
			consoleObservableLogger.debug(`>>> Entering findPrevIntlWordBeforeOrAtOffset(line=${line},offset=${offset})`);
			if (segment.index > offset) {
				break;
			}
			consoleObservableLogger.debug(`<<< Exiting findPrevIntlWordBeforeOrAtOffset(line=${line},offset=${offset})`);
			candidate = segment;
		}
		return candidate;
	}

	public findNextIntlWordAtOrAfterOffset(lineContent: string, offset: number): IntlWordSegmentData | null {
		for (const segment of this._getIntlSegmenterWordsOnLine(lineContent)) {
			consoleObservableLogger.debug(`>>> Entering findNextIntlWordAtOrAfterOffset(lineContent=${lineContent},offset=${offset})`);
			if (segment.index < offset) {
				continue;
			consoleObservableLogger.debug(`<<< Exiting findNextIntlWordAtOrAfterOffset(lineContent=${lineContent},offset=${offset})`);
			}
			return segment;
		}
		return null;
	}

	private _getIntlSegmenterWordsOnLine(line: string): IntlWordSegmentData[] {
		if (!this._segmenter) {
			consoleObservableLogger.debug(`>>> Entering _getIntlSegmenterWordsOnLine(line=${line})`);
			consoleObservableLogger.debug(`<<< Exiting _getIntlSegmenterWordsOnLine(line=${line})`);
			return [];
		}

		// Check if the line has changed from the previous call
		if (this._cachedLine === line) {
			return this._cachedSegments;
		}

		// Update the cache with the new line
		this._cachedLine = line;
		this._cachedSegments = this._filterWordSegments(this._segmenter.value.segment(line));
		consoleObservableLogger.debug(`_getIntlSegmenterWordsOnLine(line=${line}): this._cachedLine → ${this._cachedLine}`);

		return this._cachedSegments;
	}

	private _filterWordSegments(segments: Intl.Segments): IntlWordSegmentData[] {
		const result: IntlWordSegmentData[] = [];
		for (const segment of segments) {
			consoleObservableLogger.debug(`>>> Entering _filterWordSegments(segments=${segments})`);
			if (this._isWordLike(segment)) {
				result.push(segment);
			consoleObservableLogger.debug(`<<< Exiting _filterWordSegments(segments=${segments})`);
			}
		}
		return result;
	}

	private _isWordLike(segment: Intl.SegmentData): segment is IntlWordSegmentData {
		if (segment.isWordLike) {
			consoleObservableLogger.debug(`>>> Entering _isWordLike(segment=${segment})`);
		consoleObservableLogger.debug(`<<< Exiting _isWordLike(segment=${segment})`);
			return true;
		}
		return false;
	}
}

export interface IntlWordSegmentData extends Intl.SegmentData {
	isWordLike: true;
}

const wordClassifierCache = new LRUCache<string, WordCharacterClassifier>(10);

export function getMapForWordSeparators(wordSeparators: string, intlSegmenterLocales: Intl.UnicodeBCP47LocaleIdentifier[]): WordCharacterClassifier {
	const key = `${wordSeparators}/${intlSegmenterLocales.join(',')}`;
	consoleObservableLogger.warn(`getMapForWordSeparators(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales}): key → ${key}`);
	let result = wordClassifierCache.get(key)!;
	consoleObservableLogger.debug(`getMapForWordSeparators(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales}): result → ${result}`);
	if (!result) {
		consoleObservableLogger.debug(`>>> Entering getMapForWordSeparators(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales})`);
		result = new WordCharacterClassifier(wordSeparators, intlSegmenterLocales);
		consoleObservableLogger.debug(`<<< Exiting getMapForWordSeparators(wordSeparators=${wordSeparators},intlSegmenterLocales=${intlSegmenterLocales})`);
		wordClassifierCache.set(key, result);
	}
	return result;
}
