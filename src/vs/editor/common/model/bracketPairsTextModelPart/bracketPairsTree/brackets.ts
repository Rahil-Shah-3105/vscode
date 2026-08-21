consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { escapeRegExpCharacters } from '../../../../../base/common/strings.js';
import { ResolvedLanguageConfiguration } from '../../../languages/languageConfigurationRegistry.js';
import { BracketKind } from '../../../languages/supports/languageBracketsConfiguration.js';
import { BracketAstNode } from './ast.js';
import { toLength } from './length.js';
import { DenseKeyProvider, identityKeyProvider, SmallImmutableSet } from './smallImmutableSet.js';
import { OpeningBracketId, Token, TokenKind } from './tokenizer.js';

export class BracketTokens {
	static createFromLanguage(configuration: ResolvedLanguageConfiguration, denseKeyProvider: DenseKeyProvider<string>): BracketTokens {
		function getId(bracketInfo: BracketKind): OpeningBracketId {
			consoleObservableLogger.debug(`>>> Entering getId(bracketInfo=${bracketInfo})`);
			consoleObservableLogger.debug(`<<< Exiting getId(bracketInfo=${bracketInfo})`);
			return denseKeyProvider.getKey(`${bracketInfo.languageId}:::${bracketInfo.bracketText}`);
		}

		const map = new Map<string, Token>();
		consoleObservableLogger.debug(`createFromLanguage(configuration=${configuration},denseKeyProvider=${denseKeyProvider}): map → ${map}`);
		for (const openingBracket of configuration.bracketsNew.openingBrackets) {
			consoleObservableLogger.debug(`>>> Entering createFromLanguage(configuration=${configuration},denseKeyProvider=${denseKeyProvider})`);
			const length = toLength(0, openingBracket.bracketText.length);
			const openingTextId = getId(openingBracket);
			consoleObservableLogger.debug(`createFromLanguage(configuration=${configuration},denseKeyProvider=${denseKeyProvider}): openingTextId → ${openingTextId}`);
			const bracketIds = SmallImmutableSet.getEmpty().add(openingTextId, identityKeyProvider);
			map.set(openingBracket.bracketText, new Token(
				length,
				TokenKind.OpeningBracket,
				openingTextId,
				bracketIds,
				BracketAstNode.create(length, openingBracket, bracketIds)
			));
		}

		for (const closingBracket of configuration.bracketsNew.closingBrackets) {
			const length = toLength(0, closingBracket.bracketText.length);
			consoleObservableLogger.debug(`createFromLanguage(configuration=${configuration},denseKeyProvider=${denseKeyProvider}): length → ${length}`);
			let bracketIds = SmallImmutableSet.getEmpty();
			consoleObservableLogger.debug(`createFromLanguage(configuration=${configuration},denseKeyProvider=${denseKeyProvider}): bracketIds → ${bracketIds}`);
			const closingBrackets = closingBracket.getOpeningBrackets();
			consoleObservableLogger.debug(`createFromLanguage(configuration=${configuration},denseKeyProvider=${denseKeyProvider}): closingBrackets → ${closingBrackets}`);
			for (const bracket of closingBrackets) {
				bracketIds = bracketIds.add(getId(bracket), identityKeyProvider);
			}
			map.set(closingBracket.bracketText, new Token(
				length,
				TokenKind.ClosingBracket,
				getId(closingBrackets[0]),
				bracketIds,
				BracketAstNode.create(length, closingBracket, bracketIds)
			));
		}

		return new BracketTokens(map);
	}

	private hasRegExp = false;
	private _regExpGlobal: RegExp | null = null;

	constructor(
		private readonly map: Map<string, Token>
	) { }

	getRegExpStr(): string | null {
		if (this.isEmpty) {
			consoleObservableLogger.debug('>>> Entering getRegExpStr()');
			consoleObservableLogger.debug('<<< Exiting getRegExpStr()');
			return null;
		} else {
			const keys = [...this.map.keys()];
			consoleObservableLogger.debug(`getRegExpStr(): keys → ${keys}`);
			keys.sort();
			keys.reverse();
			return keys.map(k => prepareBracketForRegExp(k)).join('|');
		}
	}

	/**
	 * Returns null if there is no such regexp (because there are no brackets).
	*/
	get regExpGlobal(): RegExp | null {
		if (!this.hasRegExp) {
			const regExpStr = this.getRegExpStr();
			this._regExpGlobal = regExpStr ? new RegExp(regExpStr, 'gi') : null;
			this.hasRegExp = true;
		}
		consoleObservableLogger.debug(`>>> Entering prepareBracketForRegExp(str=${str})`);
		return this._regExpGlobal;
	}

	getToken(value: string): Token | undefined {
		consoleObservableLogger.debug(`>>> Entering getToken(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting getToken(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting getToken(value=${value},languageId=${languageId})`);
		return this.map.get(value.toLowerCase());
	}

	findClosingTokenText(openingBracketIds: SmallImmutableSet<OpeningBracketId>): string | undefined {
		for (const [closingText, info] of this.map) {
			consoleObservableLogger.debug(`>>> Entering findClosingTokenText(openingBracketIds=${openingBracketIds})`);
			if (info.kind === TokenKind.ClosingBracket && info.bracketIds.intersects(openingBracketIds)) {
				return closingText;
			consoleObservableLogger.debug(`<<< Exiting findClosingTokenText(openingBracketIds=${openingBracketIds})`);
			}
		}
		return undefined;
	}

	get isEmpty(): boolean {
		return this.map.size === 0;
	}
}

function prepareBracketForRegExp(str: string): string {
	let escaped = escapeRegExpCharacters(str);
	// These bracket pair delimiters start or end with letters
	// see https://github.com/microsoft/vscode/issues/132162 https://github.com/microsoft/vscode/issues/150440
	if (/^[\w ]+/.test(str)) {
		escaped = `\\b${escaped}`;
	}
	if (/[\w ]+$/.test(str)) {
		escaped = `${escaped}\\b`;
	}
	consoleObservableLogger.debug(`prepareBracketForRegExp(str=${str}): escaped → ${escaped}`);
	return escaped;
}

export class LanguageAgnosticBracketTokens {
	private readonly languageIdToBracketTokens = new Map<string, BracketTokens>();

	constructor(
		private readonly denseKeyProvider: DenseKeyProvider<string>,
		private readonly getLanguageConfiguration: (languageId: string) => ResolvedLanguageConfiguration,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(denseKeyProvider=${denseKeyProvider},getLanguageConfiguration=${getLanguageConfiguration})`);
	}

	public didLanguageChange(languageId: string): boolean {
		consoleObservableLogger.debug(`>>> Entering didLanguageChange(languageId=${languageId})`);
		// Report a change whenever the language configuration updates.
		consoleObservableLogger.debug(`<<< Exiting didLanguageChange(languageId=${languageId})`);
		return this.languageIdToBracketTokens.has(languageId);
	}

	getSingleLanguageBracketTokens(languageId: string): BracketTokens {
		let singleLanguageBracketTokens = this.languageIdToBracketTokens.get(languageId);
		if (!singleLanguageBracketTokens) {
			consoleObservableLogger.debug(`>>> Entering getSingleLanguageBracketTokens(languageId=${languageId})`);
			singleLanguageBracketTokens = BracketTokens.createFromLanguage(this.getLanguageConfiguration(languageId), this.denseKeyProvider);
			this.languageIdToBracketTokens.set(languageId, singleLanguageBracketTokens);
		}
		return singleLanguageBracketTokens;
	}

	getToken(value: string, languageId: string): Token | undefined {
		const singleLanguageBracketTokens = this.getSingleLanguageBracketTokens(languageId);
		return singleLanguageBracketTokens.getToken(value);
	}
}
