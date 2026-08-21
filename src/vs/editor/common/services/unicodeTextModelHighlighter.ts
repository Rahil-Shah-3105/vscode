/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRange, Range } from '../core/range.js';
import { Searcher } from '../model/textModelSearch.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IUnicodeHighlightsResult } from './editorWorker.js';
import { assertNever } from '../../../base/common/assert.js';
import { DEFAULT_WORD_REGEXP, getWordAtText } from '../core/wordHelper.js';

export class UnicodeTextModelHighlighter {
	public static computeUnicodeHighlights(model: IUnicodeCharacterSearcherTarget, options: UnicodeHighlighterOptions, range?: IRange): IUnicodeHighlightsResult {
		const startLine = range ? range.startLineNumber : 1;
		const endLine = range ? range.endLineNumber : model.getLineCount();
		consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): endLine → ${endLine}`);

		const codePointHighlighter = new CodePointHighlighter(options);
		consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): codePointHighlighter → ${codePointHighlighter}`);

		const candidates = codePointHighlighter.getCandidateCodePoints();
		consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): candidates → ${candidates}`);
		let regex: RegExp;
		if (candidates === 'allNonBasicAscii') {
			consoleObservableLogger.debug(`>>> Entering computeUnicodeHighlights(model=${model},options=${options},range=${range})`);
			regex = new RegExp('[^\\t\\n\\r\\x20-\\x7E]', 'g');
		} else {
			regex = new RegExp(`${buildRegExpCharClassExpr(Array.from(candidates))}`, 'g');
		}

		const searcher = new Searcher(null, regex);
		consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): searcher → ${searcher}`);
		const ranges: Range[] = [];
		let hasMore = false;
		consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): hasMore → ${hasMore}`);
		let m: RegExpExecArray | null;

		let ambiguousCharacterCount = 0;
		let invisibleCharacterCount = 0;
		let nonBasicAsciiCharacterCount = 0;

		forLoop:
		for (let lineNumber = startLine, lineCount = endLine; lineNumber <= lineCount; lineNumber++) {
			const lineContent = model.getLineContent(lineNumber);
			consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): lineContent → ${lineContent}`);
			const lineLength = lineContent.length;

			// Reset regex to search from the beginning
			searcher.reset(0);
			do {
				m = searcher.next(lineContent);
				if (m) {
					let startIndex = m.index;
					let endIndex = m.index + m[0].length;

					// Extend range to entire code point
					if (startIndex > 0) {
						const charCodeBefore = lineContent.charCodeAt(startIndex - 1);
						if (strings.isHighSurrogate(charCodeBefore)) {
							startIndex--;
						}
					}
					if (endIndex + 1 < lineLength) {
						const charCodeBefore = lineContent.charCodeAt(endIndex - 1);
						consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): charCodeBefore → ${charCodeBefore}`);
						if (strings.isHighSurrogate(charCodeBefore)) {
							endIndex++;
						}
					}
					const str = lineContent.substring(startIndex, endIndex);
					consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): str → ${str}`);
					let word = getWordAtText(startIndex + 1, DEFAULT_WORD_REGEXP, lineContent, 0);
					consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): word → ${word}`);
					if (word && word.endColumn <= startIndex + 1) {
						// The word does not include the problematic character, ignore the word
						word = null;
					}
					const highlightReason = codePointHighlighter.shouldHighlightNonBasicASCII(str, word ? word.word : null);
					consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): highlightReason → ${highlightReason}`);

					if (highlightReason !== SimpleHighlightReason.None) {
						if (highlightReason === SimpleHighlightReason.Ambiguous) {
							ambiguousCharacterCount++;
						} else if (highlightReason === SimpleHighlightReason.Invisible) {
							invisibleCharacterCount++;
						} else if (highlightReason === SimpleHighlightReason.NonBasicASCII) {
							nonBasicAsciiCharacterCount++;
						} else {
							assertNever(highlightReason);
						}

						const MAX_RESULT_LENGTH = 1000;
						if (ranges.length >= MAX_RESULT_LENGTH) {
							hasMore = true;
							break forLoop;
						}

						ranges.push(new Range(lineNumber, startIndex + 1, lineNumber, endIndex + 1));
					}
				}
			} while (m);
			consoleObservableLogger.debug(`computeUnicodeHighlights(model=${model},options=${options},range=${range}): m → ${m}`);
		}
		return {
			ranges,
			hasMore,
			ambiguousCharacterCount,
			invisibleCharacterCount,
			nonBasicAsciiCharacterCount
		};
	}

	public static computeUnicodeHighlightReason(char: string, options: UnicodeHighlighterOptions): UnicodeHighlighterReason | null {
		const codePointHighlighter = new CodePointHighlighter(options);
		consoleObservableLogger.debug(`computeUnicodeHighlightReason(char=${char},options=${options}): codePointHighlighter → ${codePointHighlighter}`);

		const reason = codePointHighlighter.shouldHighlightNonBasicASCII(char, null);
		switch (reason) {
			case SimpleHighlightReason.None:
				return null;
			case SimpleHighlightReason.Invisible:
				return { kind: UnicodeHighlighterReasonKind.Invisible };

			case SimpleHighlightReason.Ambiguous: {
				const codePoint = char.codePointAt(0)!;
				const primaryConfusable = codePointHighlighter.ambiguousCharacters.getPrimaryConfusable(codePoint)!;
				const notAmbiguousInLocales =
					strings.AmbiguousCharacters.getLocales().filter(
						(l) =>
							!strings.AmbiguousCharacters.getInstance(
								new Set([...options.allowedLocales, l])
							).isAmbiguous(codePoint)
					);
				return { kind: UnicodeHighlighterReasonKind.Ambiguous, confusableWith: String.fromCodePoint(primaryConfusable), notAmbiguousInLocales };
			}
			case SimpleHighlightReason.NonBasicASCII:
				consoleObservableLogger.debug(`<<< Exiting computeUnicodeHighlightReason(char=${char},options=${options})`);
				return { kind: UnicodeHighlighterReasonKind.NonBasicAscii };
		}
	}
}

function buildRegExpCharClassExpr(codePoints: number[], flags?: string): string {
	consoleObservableLogger.debug(`>>> Entering buildRegExpCharClassExpr(codePoints=${codePoints},flags=${flags})`);
	const src = `[${strings.escapeRegExpCharacters(
		codePoints.map((i) => String.fromCodePoint(i)).join('')
	)}]`;
	consoleObservableLogger.debug(`<<< Exiting buildRegExpCharClassExpr(codePoints=${codePoints},flags=${flags})`);
	return src;
}

export const enum UnicodeHighlighterReasonKind {
	Ambiguous, Invisible, NonBasicAscii
}

export type UnicodeHighlighterReason = {
	kind: UnicodeHighlighterReasonKind.Ambiguous;
	confusableWith: string;
	notAmbiguousInLocales: string[];
} | {
	kind: UnicodeHighlighterReasonKind.Invisible;
} | {
	kind: UnicodeHighlighterReasonKind.NonBasicAscii;
};

class CodePointHighlighter {
	private readonly allowedCodePoints: Set<number>;
	public readonly ambiguousCharacters: strings.AmbiguousCharacters;
	constructor(private readonly options: UnicodeHighlighterOptions) {
		consoleObservableLogger.debug(`>>> Entering constructor(UnicodeHighlighterOptions=${UnicodeHighlighterOptions})`);
		this.allowedCodePoints = new Set(options.allowedCodePoints);
		this.ambiguousCharacters = strings.AmbiguousCharacters.getInstance(new Set(options.allowedLocales));
	}

	public getCandidateCodePoints(): Set<number> | 'allNonBasicAscii' {
		if (this.options.nonBasicASCII) {
			consoleObservableLogger.debug('>>> Entering getCandidateCodePoints()');
			consoleObservableLogger.debug('<<< Exiting getCandidateCodePoints()');
			return 'allNonBasicAscii';
		}

		const set = new Set<number>();
		consoleObservableLogger.debug(`getCandidateCodePoints(): set → ${set}`);

		if (this.options.invisibleCharacters) {
			for (const cp of strings.InvisibleCharacters.codePoints) {
				if (!isAllowedInvisibleCharacter(String.fromCodePoint(cp))) {
					set.add(cp);
				}
			}
		}

		if (this.options.ambiguousCharacters) {
			for (const cp of this.ambiguousCharacters.getConfusableCodePoints()) {
				set.add(cp);
			}
		}

		for (const cp of this.allowedCodePoints) {
			set.delete(cp);
		}

		return set;
	}

	public shouldHighlightNonBasicASCII(character: string, wordContext: string | null): SimpleHighlightReason {
		const codePoint = character.codePointAt(0)!;

		if (this.allowedCodePoints.has(codePoint)) {
			consoleObservableLogger.debug(`>>> Entering shouldHighlightNonBasicASCII(character=${character},wordContext=${wordContext})`);
			consoleObservableLogger.debug(`<<< Exiting shouldHighlightNonBasicASCII(character=${character},wordContext=${wordContext})`);
			return SimpleHighlightReason.None;
		}

		if (this.options.nonBasicASCII) {
			return SimpleHighlightReason.NonBasicASCII;
		}

		let hasBasicASCIICharacters = false;
		consoleObservableLogger.debug(`shouldHighlightNonBasicASCII(character=${character},wordContext=${wordContext}): hasBasicASCIICharacters → ${hasBasicASCIICharacters}`);
		let hasNonConfusableNonBasicAsciiCharacter = false;
		consoleObservableLogger.debug(`shouldHighlightNonBasicASCII(character=${character},wordContext=${wordContext}): hasNonConfusableNonBasicAsciiCharacter → ${hasNonConfusableNonBasicAsciiCharacter}`);
		if (wordContext) {
			for (const char of wordContext) {
				const codePoint = char.codePointAt(0)!;
				consoleObservableLogger.debug(`shouldHighlightNonBasicASCII(character=${character},wordContext=${wordContext}): codePoint → ${codePoint}`);
				const isBasicASCII = strings.isBasicASCII(char);
				consoleObservableLogger.debug(`shouldHighlightNonBasicASCII(character=${character},wordContext=${wordContext}): isBasicASCII → ${isBasicASCII}`);
				hasBasicASCIICharacters = hasBasicASCIICharacters || isBasicASCII;

				if (
					!isBasicASCII &&
					!this.ambiguousCharacters.isAmbiguous(codePoint) &&
					!strings.InvisibleCharacters.isInvisibleCharacter(codePoint)
				) {
					hasNonConfusableNonBasicAsciiCharacter = true;
				}
			}
		}

		if (
			/* Don't allow mixing weird looking characters with ASCII */ !hasBasicASCIICharacters &&
			/* Is there an obviously weird looking character? */ hasNonConfusableNonBasicAsciiCharacter
		) {
			return SimpleHighlightReason.None;
		}

		if (this.options.invisibleCharacters) {
			// TODO check for emojis
			if (!isAllowedInvisibleCharacter(character) && strings.InvisibleCharacters.isInvisibleCharacter(codePoint)) {
				return SimpleHighlightReason.Invisible;
			}
		}

		if (this.options.ambiguousCharacters) {
			if (this.ambiguousCharacters.isAmbiguous(codePoint)) {
				return SimpleHighlightReason.Ambiguous;
			}
		}

		return SimpleHighlightReason.None;
	}
}

function isAllowedInvisibleCharacter(character: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isAllowedInvisibleCharacter(character=${character})`);
	consoleObservableLogger.debug(`<<< Exiting isAllowedInvisibleCharacter(character=${character})`);
	return character === ' ' || character === '\n' || character === '\t';
}

const enum SimpleHighlightReason {
	None,
	NonBasicASCII,
	Invisible,
	Ambiguous
}

export interface IUnicodeCharacterSearcherTarget {
	getLineCount(): number;
	getLineContent(lineNumber: number): string;
}

export interface UnicodeHighlighterOptions {
	nonBasicASCII: boolean;
	ambiguousCharacters: boolean;
	invisibleCharacters: boolean;
	includeComments: boolean;
	includeStrings: boolean;
	allowedCodePoints: number[];
	allowedLocales: string[];
}
