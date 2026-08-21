consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { distinct } from '../../../../base/common/arrays.js';
import { ScopedLineTokens, ignoreBracketsInToken } from '../supports.js';
import { BracketsUtils, RichEditBrackets } from './richEditBrackets.js';

/**
 * Interface used to support electric characters
 * @internal
 */
export interface IElectricAction {
	// The line will be indented at the same level of the line
	// which contains the matching given bracket type.
	matchOpenBracket: string;
}

export class BracketElectricCharacterSupport {

	private readonly _richEditBrackets: RichEditBrackets | null;

	constructor(richEditBrackets: RichEditBrackets | null) {
		consoleObservableLogger.debug(`>>> Entering constructor(richEditBrackets=${richEditBrackets})`);
		consoleObservableLogger.debug(`constructor(richEditBrackets=${richEditBrackets}): this._richEditBrackets → ${this._richEditBrackets}`);
		this._richEditBrackets = richEditBrackets;
	}

	public getElectricCharacters(): string[] {
		const result: string[] = [];

		if (this._richEditBrackets) {
			consoleObservableLogger.debug('>>> Entering getElectricCharacters()');
			for (const bracket of this._richEditBrackets.brackets) {
				for (const close of bracket.close) {
					const lastChar = close.charAt(close.length - 1);
					consoleObservableLogger.debug(`getElectricCharacters(): lastChar → ${lastChar}`);
					result.push(lastChar);
				}
			consoleObservableLogger.debug('<<< Exiting getElectricCharacters()');
			}
		}

		return distinct(result);
	}

	public onElectricCharacter(character: string, context: ScopedLineTokens, column: number): IElectricAction | null {
		if (!this._richEditBrackets || this._richEditBrackets.brackets.length === 0) {
			consoleObservableLogger.debug(`>>> Entering onElectricCharacter(character=${character},context=${context},column=${column})`);
			consoleObservableLogger.debug(`<<< Exiting onElectricCharacter(character=${character},context=${context},column=${column})`);
			return null;
		}

		const tokenIndex = context.findTokenIndexAtOffset(column - 1);
		if (ignoreBracketsInToken(context.getStandardTokenType(tokenIndex))) {
			return null;
		}

		const reversedBracketRegex = this._richEditBrackets.reversedRegex;
		const text = context.getLineContent().substring(0, column - 1) + character;
		consoleObservableLogger.debug(`onElectricCharacter(character=${character},context=${context},column=${column}): text → ${text}`);

		const r = BracketsUtils.findPrevBracketInRange(reversedBracketRegex, 1, text, 0, text.length);
		consoleObservableLogger.debug(`onElectricCharacter(character=${character},context=${context},column=${column}): r → ${r}`);
		if (!r) {
			return null;
		}

		const bracketText = text.substring(r.startColumn - 1, r.endColumn - 1).toLowerCase();
		consoleObservableLogger.debug(`onElectricCharacter(character=${character},context=${context},column=${column}): bracketText → ${bracketText}`);

		const isOpen = this._richEditBrackets.textIsOpenBracket[bracketText];
		if (isOpen) {
			return null;
		}

		const textBeforeBracket = context.getActualLineContentBefore(r.startColumn - 1);
		consoleObservableLogger.debug(`onElectricCharacter(character=${character},context=${context},column=${column}): textBeforeBracket → ${textBeforeBracket}`);
		if (!/^\s*$/.test(textBeforeBracket)) {
			// There is other text on the line before the bracket
			return null;
		}

		return {
			matchOpenBracket: bracketText
		};
	}
}
