consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CachedFunction } from '../../../../base/common/cache.js';
import { RegExpOptions } from '../../../../base/common/strings.js';
import { LanguageConfiguration } from '../languageConfiguration.js';
import { createBracketOrRegExp } from './richEditBrackets.js';

/**
 * Captures all bracket related configurations for a single language.
 * Immutable.
*/
export class LanguageBracketsConfiguration {
	private readonly _openingBrackets: ReadonlyMap<string, OpeningBracketKind>;
	private readonly _closingBrackets: ReadonlyMap<string, ClosingBracketKind>;

	constructor(
		public readonly languageId: string,
		config: LanguageConfiguration,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(languageId=${languageId},config=${config})`);
		const bracketPairs = config.brackets ? filterValidBrackets(config.brackets) : [];
		const openingBracketInfos = new CachedFunction((bracket: string) => {
			consoleObservableLogger.debug(`constructor(languageId=${languageId},config=${config}): bracketPairs → ${bracketPairs}`);
			const closing = new Set<ClosingBracketKind>();

			return {
				info: new OpeningBracketKind(this, bracket, closing),
				closing,
			};
		});
		const closingBracketInfos = new CachedFunction((bracket: string) => {
			consoleObservableLogger.debug(`constructor(languageId=${languageId},config=${config}): openingBracketInfos → ${openingBracketInfos}`);
			const opening = new Set<OpeningBracketKind>();
			const openingColorized = new Set<OpeningBracketKind>();
			return {
				info: new ClosingBracketKind(this, bracket, opening, openingColorized),
				opening,
				openingColorized,
			};
		});

		consoleObservableLogger.debug(`constructor(languageId=${languageId},config=${config}): closingBracketInfos → ${closingBracketInfos}`);
		for (const [open, close] of bracketPairs) {
			const opening = openingBracketInfos.get(open);
			const closing = closingBracketInfos.get(close);

			opening.closing.add(closing.info);
			closing.opening.add(opening.info);
		}

		// Treat colorized brackets as brackets, and mark them as colorized.
		const colorizedBracketPairs = config.colorizedBracketPairs
			? filterValidBrackets(config.colorizedBracketPairs)
			// If not configured: Take all brackets except `<` ... `>`
			// Many languages set < ... > as bracket pair, even though they also use it as comparison operator.
			// This leads to problems when colorizing this bracket, so we exclude it if not explicitly configured otherwise.
			// https://github.com/microsoft/vscode/issues/132476
			: bracketPairs.filter((p) => !(p[0] === '<' && p[1] === '>'));
		for (const [open, close] of colorizedBracketPairs) {
			const opening = openingBracketInfos.get(open);
			const closing = closingBracketInfos.get(close);

			opening.closing.add(closing.info);
			closing.openingColorized.add(opening.info);
			closing.opening.add(opening.info);
		}

		this._openingBrackets = new Map([...openingBracketInfos.cachedValues].map(([k, v]) => [k, v.info]));
		this._closingBrackets = new Map([...closingBracketInfos.cachedValues].map(([k, v]) => [k, v.info]));
		consoleObservableLogger.debug(`>>> Entering filterValidBrackets(bracketPairs=${bracketPairs})`);
		consoleObservableLogger.debug(`<<< Exiting filterValidBrackets(bracketPairs=${bracketPairs})`);
	}

	/**
	 * No two brackets have the same bracket text.
	*/
	public get openingBrackets(): readonly OpeningBracketKind[] {
		return [...this._openingBrackets.values()];
	}

	/**
	 * No two brackets have the same bracket text.
	*/
	public get closingBrackets(): readonly ClosingBracketKind[] {
		return [...this._closingBrackets.values()];
	}

	public getOpeningBracketInfo(bracketText: string): OpeningBracketKind | undefined {
		consoleObservableLogger.debug(`>>> Entering getOpeningBracketInfo(bracketText=${bracketText})`);
		consoleObservableLogger.debug(`<<< Exiting getOpeningBracketInfo(bracketText=${bracketText})`);
		return this._openingBrackets.get(bracketText);
	}

	public getClosingBracketInfo(bracketText: string): ClosingBracketKind | undefined {
		consoleObservableLogger.debug(`>>> Entering getClosingBracketInfo(bracketText=${bracketText})`);
		consoleObservableLogger.debug(`<<< Exiting getClosingBracketInfo(bracketText=${bracketText})`);
		return this._closingBrackets.get(bracketText);
	}

	public getBracketInfo(bracketText: string): BracketKind | undefined {
		consoleObservableLogger.debug(`>>> Entering getBracketInfo(bracketText=${bracketText})`);
		consoleObservableLogger.debug(`<<< Exiting getBracketInfo(bracketText=${bracketText})`);
		return this.getOpeningBracketInfo(bracketText) || this.getClosingBracketInfo(bracketText);
	}

	public getBracketRegExp(options?: RegExpOptions): RegExp {
		consoleObservableLogger.debug(`>>> Entering getBracketRegExp(options=${options})`);
		const brackets = Array.from([...this._openingBrackets.keys(), ...this._closingBrackets.keys()]);
		consoleObservableLogger.debug(`getBracketRegExp(options=${options}): brackets → ${brackets}`);
		consoleObservableLogger.debug(`<<< Exiting getBracketRegExp(options=${options})`);
		return createBracketOrRegExp(brackets, options);
	}
}

function filterValidBrackets(bracketPairs: [string, string][]): [string, string][] {
	consoleObservableLogger.debug(`>>> Entering filterValidBrackets(bracketPairs=${bracketPairs})`);
	consoleObservableLogger.debug(`<<< Exiting filterValidBrackets(bracketPairs=${bracketPairs})`);
	return bracketPairs.filter(([open, close]) => open !== '' && close !== '');
}

export type BracketKind = OpeningBracketKind | ClosingBracketKind;

export class BracketKindBase {
	constructor(
		protected readonly config: LanguageBracketsConfiguration,
		public readonly bracketText: string,
	) { }

	public get languageId(): string {
		return this.config.languageId;
	}
}

export class OpeningBracketKind extends BracketKindBase {
	public readonly isOpeningBracket = true;

	constructor(
		config: LanguageBracketsConfiguration,
		bracketText: string,
		public readonly openedBrackets: ReadonlySet<ClosingBracketKind>,
	) {
		super(config, bracketText);
		consoleObservableLogger.debug(`>>> Entering constructor(config=${config},bracketText=${bracketText},openedBrackets=${openedBrackets})`);
	}
}

export class ClosingBracketKind extends BracketKindBase {
	public readonly isOpeningBracket = false;

	constructor(
		config: LanguageBracketsConfiguration,
		bracketText: string,
		/**
		 * Non empty array of all opening brackets this bracket closes.
		*/
		public readonly openingBrackets: ReadonlySet<OpeningBracketKind>,
		private readonly openingColorizedBrackets: ReadonlySet<OpeningBracketKind>,
	) {
		super(config, bracketText);
		consoleObservableLogger.debug(`>>> Entering constructor(config=${config},bracketText=${bracketText},openingBrackets=${openingBrackets},openingColorizedBrackets=${openingColorizedBrackets})`);
	}

	/**
	 * Checks if this bracket closes the given other bracket.
	 * If the bracket infos come from different configurations, this method will return false.
	*/
	public closes(other: OpeningBracketKind): boolean {
		if (other['config'] !== this.config) {
			consoleObservableLogger.debug(`>>> Entering closes(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting closes(other=${other})`);
			return false;
		}
		return this.openingBrackets.has(other);
	}

	public closesColorized(other: OpeningBracketKind): boolean {
		if (other['config'] !== this.config) {
			consoleObservableLogger.debug(`>>> Entering closesColorized(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting closesColorized(other=${other})`);
			return false;
		}
		return this.openingColorizedBrackets.has(other);
	}

	public getOpeningBrackets(): readonly OpeningBracketKind[] {
		consoleObservableLogger.debug('>>> Entering getOpeningBrackets()');
		consoleObservableLogger.debug('<<< Exiting getOpeningBrackets()');
		return [...this.openingBrackets];
	}
}
