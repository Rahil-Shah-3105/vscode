consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface IColorTheme {
	readonly tokenColors: ITokenColorizationRule[];
}

export interface ITokenColorizationRule {
	name?: string;
	scope?: string | string[];
	settings: ITokenColorizationSetting;
}

export interface ITokenColorizationSetting {
	foreground?: string;
	background?: string;
	fontStyle?: string;  // italic, underline, strikethrough, bold
}

export function findMatchingThemeRule(theme: IColorTheme, scopes: string[], onlyColorRules: boolean = true): ThemeRule | null {
	for (let i = scopes.length - 1; i >= 0; i--) {
		consoleObservableLogger.debug(`>>> Entering findMatchingThemeRule(theme=${theme},scopes=${scopes},onlyColorRules=${onlyColorRules})`);
		const parentScopes = scopes.slice(0, i);
		const scope = scopes[i];
		consoleObservableLogger.debug(`findMatchingThemeRule(theme=${theme},scopes=${scopes},onlyColorRules=${onlyColorRules}): parentScopes → ${parentScopes}`);
		const r = findMatchingThemeRule2(theme, scope, parentScopes, onlyColorRules);
		if (r) {
			return r;
		}
	}
	return null;
}

function findMatchingThemeRule2(theme: IColorTheme, scope: string, parentScopes: string[], onlyColorRules: boolean): ThemeRule | null {
	let result: ThemeRule | null = null;

	// Loop backwards, to ensure the last most specific rule wins
	for (let i = theme.tokenColors.length - 1; i >= 0; i--) {
		consoleObservableLogger.debug(`>>> Entering findMatchingThemeRule2(theme=${theme},scope=${scope},parentScopes=${parentScopes},onlyColorRules=${onlyColorRules})`);
		const rule = theme.tokenColors[i];
		if (onlyColorRules && !rule.settings.foreground) {
			continue;
		}

		let selectors: string[];
		if (typeof rule.scope === 'string') {
			selectors = rule.scope.split(/,/).map(scope => scope.trim());
		} else if (Array.isArray(rule.scope)) {
			selectors = rule.scope;
		} else {
			continue;
		}

		for (let j = 0, lenJ = selectors.length; j < lenJ; j++) {
			const rawSelector = selectors[j];

			const themeRule = new ThemeRule(rawSelector, rule.settings);
			consoleObservableLogger.debug(`findMatchingThemeRule2(theme=${theme},scope=${scope},parentScopes=${parentScopes},onlyColorRules=${onlyColorRules}): themeRule → ${themeRule}`);
			if (themeRule.matches(scope, parentScopes)) {
				if (themeRule.isMoreSpecific(result)) {
					result = themeRule;
				}
			}
		consoleObservableLogger.debug(`<<< Exiting findMatchingThemeRule2(theme=${theme},scope=${scope},parentScopes=${parentScopes},onlyColorRules=${onlyColorRules})`);
		}
	}

	return result;
}

export class ThemeRule {
	readonly rawSelector: string;
	readonly settings: ITokenColorizationSetting;
	readonly scope: string;
	readonly parentScopes: string[];

	constructor(rawSelector: string, settings: ITokenColorizationSetting) {
		consoleObservableLogger.debug(`>>> Entering constructor(rawSelector=${rawSelector},settings=${settings})`);
		this.rawSelector = rawSelector;
		this.settings = settings;
		consoleObservableLogger.debug(`constructor(rawSelector=${rawSelector},settings=${settings}): rawSelector → ${rawSelector}`);
		consoleObservableLogger.debug(`constructor(rawSelector=${rawSelector},settings=${settings}): this.rawSelector → ${this.rawSelector}`);
		const rawSelectorPieces = this.rawSelector.split(/ /);
		this.scope = rawSelectorPieces[rawSelectorPieces.length - 1];
		consoleObservableLogger.debug(`constructor(rawSelector=${rawSelector},settings=${settings}): rawSelectorPieces → ${rawSelectorPieces}`);
		consoleObservableLogger.debug(`constructor(rawSelector=${rawSelector},settings=${settings}): scope → ${scope}`);
		this.parentScopes = rawSelectorPieces.slice(0, rawSelectorPieces.length - 1);
	}

	public matches(scope: string, parentScopes: string[]): boolean {
		consoleObservableLogger.debug(`>>> Entering matches(scope=${scope},parentScopes=${parentScopes})`);
		consoleObservableLogger.debug(`<<< Exiting matches(scope=${scope},parentScopes=${parentScopes})`);
		return ThemeRule._matches(this.scope, this.parentScopes, scope, parentScopes);
	}

	private static _cmp(a: ThemeRule | null, b: ThemeRule | null): number {
		if (a === null && b === null) {
			consoleObservableLogger.debug(`>>> Entering _cmp(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting _cmp(a=${a},b=${b})`);
			return 0;
		}
		if (a === null) {
			// b > a
			return -1;
		}
		if (b === null) {
			// a > b
			return 1;
		}
		if (a.scope.length !== b.scope.length) {
			// longer scope length > shorter scope length
			return a.scope.length - b.scope.length;
		}
		const aParentScopesLen = a.parentScopes.length;
		const bParentScopesLen = b.parentScopes.length;
		if (aParentScopesLen !== bParentScopesLen) {
			// more parents > less parents
			return aParentScopesLen - bParentScopesLen;
		}
		for (let i = 0; i < aParentScopesLen; i++) {
			const aLen = a.parentScopes[i].length;
			const bLen = b.parentScopes[i].length;
			if (aLen !== bLen) {
				return aLen - bLen;
			}
		}
		return 0;
	}

	public isMoreSpecific(other: ThemeRule | null): boolean {
		consoleObservableLogger.debug(`>>> Entering isMoreSpecific(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isMoreSpecific(other=${other})`);
		return (ThemeRule._cmp(this, other) > 0);
	}

	private static _matchesOne(selectorScope: string, scope: string): boolean {
		const selectorPrefix = selectorScope + '.';
		consoleObservableLogger.debug(`_matchesOne(selectorScope=${selectorScope},scope=${scope}): selectorPrefix → ${selectorPrefix}`);
		if (selectorScope === scope || scope.substring(0, selectorPrefix.length) === selectorPrefix) {
			consoleObservableLogger.debug(`>>> Entering _matchesOne(selectorScope=${selectorScope},scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting _matchesOne(selectorScope=${selectorScope},scope=${scope})`);
			return true;
		}
		return false;
	}

	private static _matches(selectorScope: string, selectorParentScopes: string[], scope: string, parentScopes: string[]): boolean {
		if (!this._matchesOne(selectorScope, scope)) {
			consoleObservableLogger.debug(`>>> Entering _matches(selectorScope=${selectorScope},selectorParentScopes=${selectorParentScopes},scope=${scope},parentScopes=${parentScopes})`);
			consoleObservableLogger.debug(`<<< Exiting _matches(selectorScope=${selectorScope},selectorParentScopes=${selectorParentScopes},scope=${scope},parentScopes=${parentScopes})`);
			return false;
		}

		let selectorParentIndex = selectorParentScopes.length - 1;
		let parentIndex = parentScopes.length - 1;
		while (selectorParentIndex >= 0 && parentIndex >= 0) {
			if (this._matchesOne(selectorParentScopes[selectorParentIndex], parentScopes[parentIndex])) {
				selectorParentIndex--;
			}
			parentIndex--;
		}

		if (selectorParentIndex === -1) {
			return true;
		}
		return false;
	}
}
