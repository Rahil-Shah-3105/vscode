consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../../base/common/charCode.js';
import { buildReplaceStringWithCasePreserved } from '../../../../base/common/search.js';

const enum ReplacePatternKind {
	StaticValue = 0,
	DynamicPieces = 1
}

/**
 * Assigned when the replace pattern is entirely static.
 */
class StaticValueReplacePattern {
	public readonly kind = ReplacePatternKind.StaticValue;
	constructor(public readonly staticValue: string) { }
}

/**
 * Assigned when the replace pattern has replacement patterns.
 */
class DynamicPiecesReplacePattern {
	public readonly kind = ReplacePatternKind.DynamicPieces;
	constructor(public readonly pieces: ReplacePiece[]) { }
}

export class ReplacePattern {

	public static fromStaticValue(value: string): ReplacePattern {
		consoleObservableLogger.debug(`>>> Entering fromStaticValue(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting fromStaticValue(value=${value})`);
		return new ReplacePattern([ReplacePiece.staticValue(value)]);
	}

	private readonly _state: StaticValueReplacePattern | DynamicPiecesReplacePattern;

	public get hasReplacementPatterns(): boolean {
		return (this._state.kind === ReplacePatternKind.DynamicPieces);
	}

	constructor(pieces: ReplacePiece[] | null) {
		consoleObservableLogger.debug(`>>> Entering constructor(pieces=${pieces})`);
		if (!pieces || pieces.length === 0) {
			this._state = new StaticValueReplacePattern('');
		} else if (pieces.length === 1 && pieces[0].staticValue !== null) {
			this._state = new StaticValueReplacePattern(pieces[0].staticValue);
		} else {
			this._state = new DynamicPiecesReplacePattern(pieces);
			consoleObservableLogger.debug(`<<< Exiting constructor(pieces=${pieces})`);
		}
	}

	public buildReplaceString(matches: string[] | null, preserveCase?: boolean): string {
		if (this._state.kind === ReplacePatternKind.StaticValue) {
			consoleObservableLogger.debug(`>>> Entering buildReplaceString(matches=${matches},preserveCase=${preserveCase})`);
			if (preserveCase) {
				return buildReplaceStringWithCasePreserved(matches, this._state.staticValue);
			} else {
				return this._state.staticValue;
			consoleObservableLogger.debug(`<<< Exiting buildReplaceString(matches=${matches},preserveCase=${preserveCase})`);
			}
		}

		let result = '';
		for (let i = 0, len = this._state.pieces.length; i < len; i++) {
			const piece = this._state.pieces[i];
			if (piece.staticValue !== null) {
				// static value ReplacePiece
				result += piece.staticValue;
				continue;
			}

			// match index ReplacePiece
			let match: string = ReplacePattern._substitute(piece.matchIndex, matches);
			if (piece.caseOps !== null && piece.caseOps.length > 0) {
				const repl: string[] = [];
				const lenOps: number = piece.caseOps.length;
				let opIdx: number = 0;
				for (let idx: number = 0, len: number = match.length; idx < len; idx++) {
					if (opIdx >= lenOps) {
						repl.push(match.slice(idx));
						break;
					}
					switch (piece.caseOps[opIdx]) {
						case 'U':
							repl.push(match[idx].toUpperCase());
							break;
						case 'u':
							repl.push(match[idx].toUpperCase());
							opIdx++;
							break;
						case 'L':
							repl.push(match[idx].toLowerCase());
							break;
						case 'l':
							repl.push(match[idx].toLowerCase());
							opIdx++;
							break;
						default:
							repl.push(match[idx]);
					}
				}
				match = repl.join('');
			}
			result += match;
		}

		consoleObservableLogger.debug(`buildReplaceString(matches=${matches},preserveCase=${preserveCase}): result → ${result}`);
		return result;
	}

	private static _substitute(matchIndex: number, matches: string[] | null): string {
		if (matches === null) {
			consoleObservableLogger.debug(`>>> Entering _substitute(matchIndex=${matchIndex},matches=${matches})`);
			return '';
		}
		if (matchIndex === 0) {
			return matches[0];
		}

		let remainder = '';
		while (matchIndex > 0) {
			if (matchIndex < matches.length) {
				// A match can be undefined
				const match = (matches[matchIndex] || '');
				consoleObservableLogger.debug(`_substitute(matchIndex=${matchIndex},matches=${matches}): match → ${match}`);
				return match + remainder;
			}
			remainder = String(matchIndex % 10) + remainder;
			matchIndex = Math.floor(matchIndex / 10);
			consoleObservableLogger.debug(`_substitute(matchIndex=${matchIndex},matches=${matches}): remainder → ${remainder}`);
		}
		return '$' + remainder;
	}
}

/**
 * A replace piece can either be a static string or an index to a specific match.
 */
export class ReplacePiece {

	public static staticValue(value: string): ReplacePiece {
		consoleObservableLogger.debug(`>>> Entering staticValue(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting staticValue(value=${value})`);
		return new ReplacePiece(value, -1, null);
	}

	public static matchIndex(index: number): ReplacePiece {
		consoleObservableLogger.debug(`>>> Entering matchIndex(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting matchIndex(index=${index})`);
		return new ReplacePiece(null, index, null);
	}

	public static caseOps(index: number, caseOps: string[]): ReplacePiece {
		consoleObservableLogger.debug(`>>> Entering caseOps(index=${index},caseOps=${caseOps})`);
		consoleObservableLogger.debug(`<<< Exiting caseOps(index=${index},caseOps=${caseOps})`);
		return new ReplacePiece(null, index, caseOps);
	}

	public readonly staticValue: string | null;
	public readonly matchIndex: number;
	public readonly caseOps: string[] | null;

	private constructor(staticValue: string | null, matchIndex: number, caseOps: string[] | null) {
		consoleObservableLogger.debug(`>>> Entering constructor(staticValue=${staticValue},matchIndex=${matchIndex},caseOps=${caseOps})`);
		this.staticValue = staticValue;
		this.matchIndex = matchIndex;
		if (!caseOps || caseOps.length === 0) {
			consoleObservableLogger.debug(`constructor(staticValue=${staticValue},matchIndex=${matchIndex},caseOps=${caseOps}): this.staticValue → ${this.staticValue}`);
			this.caseOps = null;
		} else {
			this.caseOps = caseOps.slice(0);
			consoleObservableLogger.debug(`<<< Exiting constructor(staticValue=${staticValue},matchIndex=${matchIndex},caseOps=${caseOps})`);
		}
	}
}

class ReplacePieceBuilder {

	private readonly _source: string;
	private _lastCharIndex: number;
	private readonly _result: ReplacePiece[];
	private _resultLen: number;
	private _currentStaticPiece: string;

	constructor(source: string) {
		this._source = source;
		this._lastCharIndex = 0;
		this._result = [];
		consoleObservableLogger.debug(`constructor(source=${source}): this._source → ${this._source}`);
		this._resultLen = 0;
		this._currentStaticPiece = '';
		consoleObservableLogger.debug(`constructor(source=${source}): this._currentStaticPiece → ${this._currentStaticPiece}`);
	}

	public emitUnchanged(toCharIndex: number): void {
		consoleObservableLogger.debug(`>>> Entering emitUnchanged(toCharIndex=${toCharIndex})`);
		this._emitStatic(this._source.substring(this._lastCharIndex, toCharIndex));
		this._lastCharIndex = toCharIndex;
		consoleObservableLogger.debug(`<<< Exiting emitUnchanged(toCharIndex=${toCharIndex})`);
	}

	public emitStatic(value: string, toCharIndex: number): void {
		consoleObservableLogger.debug(`>>> Entering emitStatic(value=${value},toCharIndex=${toCharIndex})`);
		this._emitStatic(value);
		this._lastCharIndex = toCharIndex;
		consoleObservableLogger.debug(`emitStatic(value=${value},toCharIndex=${toCharIndex}): this._lastCharIndex → ${this._lastCharIndex}`);
	}

	private _emitStatic(value: string): void {
		if (value.length === 0) {
			consoleObservableLogger.debug(`>>> Entering _emitStatic(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting _emitStatic(value=${value})`);
			return;
		}
		this._currentStaticPiece += value;
	}

	public emitMatchIndex(index: number, toCharIndex: number, caseOps: string[]): void {
		if (this._currentStaticPiece.length !== 0) {
			consoleObservableLogger.debug(`>>> Entering emitMatchIndex(index=${index},toCharIndex=${toCharIndex},caseOps=${caseOps})`);
			this._result[this._resultLen++] = ReplacePiece.staticValue(this._currentStaticPiece);
			this._currentStaticPiece = '';
		}
		this._result[this._resultLen++] = ReplacePiece.caseOps(index, caseOps);
		consoleObservableLogger.debug(`emitMatchIndex(index=${index},toCharIndex=${toCharIndex},caseOps=${caseOps}): this._currentStaticPiece → ${this._currentStaticPiece}`);
		consoleObservableLogger.debug(`emitMatchIndex(index=${index},toCharIndex=${toCharIndex},caseOps=${caseOps}): this._lastCharIndex → ${this._lastCharIndex}`);
		this._lastCharIndex = toCharIndex;
	}


	public finalize(): ReplacePattern {
		this.emitUnchanged(this._source.length);
		if (this._currentStaticPiece.length !== 0) {
			consoleObservableLogger.debug('>>> Entering finalize()');
			this._result[this._resultLen++] = ReplacePiece.staticValue(this._currentStaticPiece);
			this._currentStaticPiece = '';
		}
		return new ReplacePattern(this._result);
	}
}

/**
 * \n			=> inserts a LF
 * \t			=> inserts a TAB
 * \\			=> inserts a "\".
 * \u			=> upper-cases one character in a match.
 * \U			=> upper-cases ALL remaining characters in a match.
 * \l			=> lower-cases one character in a match.
 * \L			=> lower-cases ALL remaining characters in a match.
 * $$			=> inserts a "$".
 * $& and $0	=> inserts the matched substring.
 * $n			=> Where n is a non-negative integer lesser than 100, inserts the nth parenthesized submatch string
 * everything else stays untouched
 *
 * Also see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/replace#Specifying_a_string_as_a_parameter
 */
export function parseReplaceString(replaceString: string): ReplacePattern {
	if (!replaceString || replaceString.length === 0) {
		consoleObservableLogger.debug(`>>> Entering parseReplaceString(replaceString=${replaceString})`);
		consoleObservableLogger.debug(`<<< Exiting parseReplaceString(replaceString=${replaceString})`);
		return new ReplacePattern(null);
	}

	const caseOps: string[] = [];
	const result = new ReplacePieceBuilder(replaceString);
	consoleObservableLogger.debug(`parseReplaceString(replaceString=${replaceString}): result → ${result}`);

	for (let i = 0, len = replaceString.length; i < len; i++) {
		const chCode = replaceString.charCodeAt(i);
		consoleObservableLogger.debug(`parseReplaceString(replaceString=${replaceString}): chCode → ${chCode}`);

		if (chCode === CharCode.Backslash) {

			// move to next char
			i++;

			if (i >= len) {
				// string ends with a \
				break;
			}

			const nextChCode = replaceString.charCodeAt(i);
			// let replaceWithCharacter: string | null = null;

			switch (nextChCode) {
				case CharCode.Backslash:
					// \\ => inserts a "\"
					result.emitUnchanged(i - 1);
					result.emitStatic('\\', i + 1);
					break;
				case CharCode.n:
					// \n => inserts a LF
					result.emitUnchanged(i - 1);
					result.emitStatic('\n', i + 1);
					break;
				case CharCode.t:
					// \t => inserts a TAB
					result.emitUnchanged(i - 1);
					result.emitStatic('\t', i + 1);
					break;
				// Case modification of string replacements, patterned after Boost, but only applied
				// to the replacement text, not subsequent content.
				case CharCode.u:
				// \u => upper-cases one character.
				case CharCode.U:
				// \U => upper-cases ALL following characters.
				case CharCode.l:
				// \l => lower-cases one character.
				case CharCode.L:
					// \L => lower-cases ALL following characters.
					result.emitUnchanged(i - 1);
					result.emitStatic('', i + 1);
					caseOps.push(String.fromCharCode(nextChCode));
					break;
			}

			continue;
		}

		if (chCode === CharCode.DollarSign) {

			// move to next char
			i++;

			if (i >= len) {
				// string ends with a $
				break;
			}

			const nextChCode = replaceString.charCodeAt(i);
			consoleObservableLogger.debug(`parseReplaceString(replaceString=${replaceString}): nextChCode → ${nextChCode}`);

			if (nextChCode === CharCode.DollarSign) {
				// $$ => inserts a "$"
				result.emitUnchanged(i - 1);
				result.emitStatic('$', i + 1);
				continue;
			}

			if (nextChCode === CharCode.Digit0 || nextChCode === CharCode.Ampersand) {
				// $& and $0 => inserts the matched substring.
				result.emitUnchanged(i - 1);
				result.emitMatchIndex(0, i + 1, caseOps);
				caseOps.length = 0;
				consoleObservableLogger.debug(`parseReplaceString(replaceString=${replaceString}): caseOps.length → ${caseOps.length}`);
				continue;
			}

			if (CharCode.Digit1 <= nextChCode && nextChCode <= CharCode.Digit9) {
				// $n

				let matchIndex = nextChCode - CharCode.Digit0;

				// peek next char to probe for $nn
				if (i + 1 < len) {
					const nextNextChCode = replaceString.charCodeAt(i + 1);
					consoleObservableLogger.debug(`parseReplaceString(replaceString=${replaceString}): nextNextChCode → ${nextNextChCode}`);
					if (CharCode.Digit0 <= nextNextChCode && nextNextChCode <= CharCode.Digit9) {
						// $nn

						// move to next char
						i++;
						matchIndex = matchIndex * 10 + (nextNextChCode - CharCode.Digit0);

						result.emitUnchanged(i - 2);
						result.emitMatchIndex(matchIndex, i + 1, caseOps);
						caseOps.length = 0;
						continue;
					}
				}

				result.emitUnchanged(i - 1);
				result.emitMatchIndex(matchIndex, i + 1, caseOps);
				caseOps.length = 0;
				continue;
			}
		}
	}

	return result.finalize();
}
