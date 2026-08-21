/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../base/browser/dom.js';
import * as domStylesheetsJs from '../../../base/browser/domStylesheets.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { addMatchMediaChangeListener } from '../../../base/browser/browser.js';
import { Color } from '../../../base/common/color.js';
import { Emitter } from '../../../base/common/event.js';
import { TokenizationRegistry } from '../../common/languages.js';
import { FontStyle, TokenMetadata } from '../../common/encodedTokenAttributes.js';
import { ITokenThemeRule, TokenTheme, generateTokensCSSForColorMap } from '../../common/languages/supports/tokenization.js';
import { BuiltinTheme, IStandaloneTheme, IStandaloneThemeData, IStandaloneThemeService } from '../common/standaloneTheme.js';
import { hc_black, hc_light, vs, vs_dark } from '../common/themes.js';
import { IEnvironmentService } from '../../../platform/environment/common/environment.js';
import { Registry } from '../../../platform/registry/common/platform.js';
import { asCssVariableName, ColorIdentifier, Extensions, IColorRegistry } from '../../../platform/theme/common/colorRegistry.js';
import { Extensions as ThemingExtensions, ICssStyleCollector, IFileIconTheme, IProductIconTheme, IThemingRegistry, ITokenStyle, IFontTokenOptions } from '../../../platform/theme/common/themeService.js';
import { IDisposable, Disposable } from '../../../base/common/lifecycle.js';
import { ColorScheme, isDark, isHighContrast } from '../../../platform/theme/common/theme.js';
import { getIconsStyleSheet, UnthemedProductIconTheme } from '../../../platform/theme/browser/iconsStyleSheet.js';
import { mainWindow } from '../../../base/browser/window.js';

export const VS_LIGHT_THEME_NAME = 'vs';
export const VS_DARK_THEME_NAME = 'vs-dark';
export const HC_BLACK_THEME_NAME = 'hc-black';
export const HC_LIGHT_THEME_NAME = 'hc-light';

const colorRegistry = Registry.as<IColorRegistry>(Extensions.ColorContribution);
const themingRegistry = Registry.as<IThemingRegistry>(ThemingExtensions.ThemingContribution);

class StandaloneTheme implements IStandaloneTheme {

	public readonly id: string;
	public readonly themeName: string;

	private readonly themeData: IStandaloneThemeData;
	private colors: Map<string, Color> | null;
	private readonly defaultColors: { [colorId: string]: Color | undefined };
	private _tokenTheme: TokenTheme | null;

	constructor(name: string, standaloneThemeData: IStandaloneThemeData) {
		consoleObservableLogger.debug(`>>> Entering constructor(name=${name},standaloneThemeData=${standaloneThemeData})`);
		this.themeData = standaloneThemeData;
		const base = standaloneThemeData.base;
		if (name.length > 0) {
			consoleObservableLogger.debug(`constructor(name=${name},standaloneThemeData=${standaloneThemeData}): this.themeData → ${this.themeData}`);
			if (isBuiltinTheme(name)) {
				this.id = name;
			} else {
				this.id = base + ' ' + name;
				consoleObservableLogger.debug(`constructor(name=${name},standaloneThemeData=${standaloneThemeData}): this.id → ${this.id}`);
			}
			this.themeName = name;
		} else {
			this.id = base;
			this.themeName = base;
		}
		this.colors = null;
		consoleObservableLogger.debug(`constructor(name=${name},standaloneThemeData=${standaloneThemeData}): this.themeName → ${this.themeName}`);
		this.defaultColors = Object.create(null);
		this._tokenTheme = null;
		consoleObservableLogger.debug(`constructor(name=${name},standaloneThemeData=${standaloneThemeData}): this._tokenTheme → ${this._tokenTheme}`);
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`constructor(): this._autoDetectHighContrast → ${this._autoDetectHighContrast}`);
		consoleObservableLogger.debug(`constructor(): this._themeCSS → ${this._themeCSS}`);
		consoleObservableLogger.debug(`constructor(): this._allCSS → ${this._allCSS}`);
		consoleObservableLogger.debug(`constructor(): this._globalStyleElement → ${this._globalStyleElement}`);
		consoleObservableLogger.debug(`constructor(): this._styleElements → ${this._styleElements}`);
		consoleObservableLogger.debug(`constructor(): this._colorMapOverride → ${this._colorMapOverride}`);
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public get label(): string {
		return this.themeName;
	}

	public get base(): string {
		return this.themeData.base;
	}

	public notifyBaseUpdated() {
		consoleObservableLogger.debug('>>> Entering notifyBaseUpdated()');
		if (this.themeData.inherit) {
			this.colors = null;
			this._tokenTheme = null;
			consoleObservableLogger.debug(`notifyBaseUpdated(): this._tokenTheme → ${this._tokenTheme}`);
			consoleObservableLogger.debug(`notifyBaseUpdated(): this.colors → ${this.colors}`);
		}
	}

	private getColors(): Map<string, Color> {
		if (!this.colors) {
			consoleObservableLogger.debug('>>> Entering getColors()');
			const colors = new Map<string, Color>();
			for (const id in this.themeData.colors) {
				consoleObservableLogger.debug(`getColors(): colors → ${colors}`);
				colors.set(id, Color.fromHex(this.themeData.colors[id]));
			}
			if (this.themeData.inherit) {
				const baseData = getBuiltinRules(this.themeData.base);
				for (const id in baseData.colors) {
					if (!colors.has(id)) {
						colors.set(id, Color.fromHex(baseData.colors[id]));
					}
				}
			}
			this.colors = colors;
		}
		consoleObservableLogger.debug(`getColors(): this.colors → ${this.colors}`);
		return this.colors;
	}

	public getColor(colorId: ColorIdentifier, useDefault?: boolean): Color | undefined {
		const color = this.getColors().get(colorId);
		consoleObservableLogger.debug(`getColor(colorId=${colorId},useDefault=${useDefault}): color → ${color}`);
		if (color) {
			consoleObservableLogger.debug(`>>> Entering getColor(colorId=${colorId},useDefault=${useDefault})`);
			consoleObservableLogger.debug(`<<< Exiting getColor(colorId=${colorId},useDefault=${useDefault})`);
			return color;
		}
		if (useDefault !== false) {
			return this.getDefault(colorId);
		}
		return undefined;
	}

	private getDefault(colorId: ColorIdentifier): Color | undefined {
		let color = this.defaultColors[colorId];
		if (color) {
			consoleObservableLogger.debug(`>>> Entering getDefault(colorId=${colorId})`);
			consoleObservableLogger.debug(`<<< Exiting getDefault(colorId=${colorId})`);
			return color;
		}
		color = colorRegistry.resolveDefaultColor(colorId, this);
		this.defaultColors[colorId] = color;
		consoleObservableLogger.debug(`getDefault(colorId=${colorId}): color → ${color}`);
		return color;
	}

	public defines(colorId: ColorIdentifier): boolean {
		consoleObservableLogger.debug(`>>> Entering defines(colorId=${colorId})`);
		consoleObservableLogger.debug(`<<< Exiting defines(colorId=${colorId})`);
		return this.getColors().has(colorId);
	}

	public get type(): ColorScheme {
		switch (this.base) {
			case VS_LIGHT_THEME_NAME: return ColorScheme.LIGHT;
			case HC_BLACK_THEME_NAME: return ColorScheme.HIGH_CONTRAST_DARK;
			case HC_LIGHT_THEME_NAME: return ColorScheme.HIGH_CONTRAST_LIGHT;
			default: return ColorScheme.DARK;
		}
	}

	public get tokenTheme(): TokenTheme {
		if (!this._tokenTheme) {
			let rules: ITokenThemeRule[] = [];
			let encodedTokensColors: string[] = [];
			if (this.themeData.inherit) {
				const baseData = getBuiltinRules(this.themeData.base);
				rules = baseData.rules;
				if (baseData.encodedTokensColors) {
					encodedTokensColors = baseData.encodedTokensColors;
				}
			}
			// Pick up default colors from `editor.foreground` and `editor.background` if available
			const editorForeground = this.themeData.colors['editor.foreground'];
			const editorBackground = this.themeData.colors['editor.background'];
			if (editorForeground || editorBackground) {
				const rule: ITokenThemeRule = { token: '' };
				if (editorForeground) {
					rule.foreground = editorForeground;
				}
				if (editorBackground) {
					rule.background = editorBackground;
				}
				rules.push(rule);
			}
			rules = rules.concat(this.themeData.rules);
			if (this.themeData.encodedTokensColors) {
				encodedTokensColors = this.themeData.encodedTokensColors;
			}
			this._tokenTheme = TokenTheme.createFromRawTokenTheme(rules, encodedTokensColors);
		}
		return this._tokenTheme;
	}

	public getTokenStyleMetadata(type: string, modifiers: string[], modelLanguage: string): ITokenStyle | undefined {
		consoleObservableLogger.debug(`>>> Entering getTokenStyleMetadata(type=${type},modifiers=${modifiers},modelLanguage=${modelLanguage})`);
		// use theme rules match
		const style = this.tokenTheme._match([type].concat(modifiers).join('.'));
		consoleObservableLogger.debug(`getTokenStyleMetadata(type=${type},modifiers=${modifiers},modelLanguage=${modelLanguage}): style → ${style}`);
		const metadata = style.metadata;
		consoleObservableLogger.debug(`getTokenStyleMetadata(type=${type},modifiers=${modifiers},modelLanguage=${modelLanguage}): metadata → ${metadata}`);
		const foreground = TokenMetadata.getForeground(metadata);
		consoleObservableLogger.debug(`getTokenStyleMetadata(type=${type},modifiers=${modifiers},modelLanguage=${modelLanguage}): foreground → ${foreground}`);
		const fontStyle = TokenMetadata.getFontStyle(metadata);
		consoleObservableLogger.debug(`<<< Exiting getTokenStyleMetadata(type=${type},modifiers=${modifiers},modelLanguage=${modelLanguage})`);
		return {
			foreground: foreground,
			italic: Boolean(fontStyle & FontStyle.Italic),
			bold: Boolean(fontStyle & FontStyle.Bold),
			underline: Boolean(fontStyle & FontStyle.Underline),
			strikethrough: Boolean(fontStyle & FontStyle.Strikethrough)
		};
	}

	public get tokenColorMap(): string[] {
		return [];
	}

	public get tokenFontMap(): IFontTokenOptions[] {
		return [];
	}

	public readonly semanticHighlighting = false;
}

function isBuiltinTheme(themeName: string): themeName is BuiltinTheme {
	consoleObservableLogger.debug(`>>> Entering isBuiltinTheme(themeName=${themeName})`);
	consoleObservableLogger.debug(`<<< Exiting isBuiltinTheme(themeName=${themeName})`);
	return (
		themeName === VS_LIGHT_THEME_NAME
		|| themeName === VS_DARK_THEME_NAME
		|| themeName === HC_BLACK_THEME_NAME
		|| themeName === HC_LIGHT_THEME_NAME
	);
}

function getBuiltinRules(builtinTheme: BuiltinTheme): IStandaloneThemeData {
	switch (builtinTheme) {
		case VS_LIGHT_THEME_NAME:
			return vs;
		case VS_DARK_THEME_NAME:
			return vs_dark;
		case HC_BLACK_THEME_NAME:
			return hc_black;
		case HC_LIGHT_THEME_NAME:
			consoleObservableLogger.debug(`<<< Exiting getBuiltinRules(builtinTheme=${builtinTheme})`);
			return hc_light;
	}
}

function newBuiltInTheme(builtinTheme: BuiltinTheme): StandaloneTheme {
	consoleObservableLogger.debug(`>>> Entering newBuiltInTheme(builtinTheme=${builtinTheme})`);
	const themeData = getBuiltinRules(builtinTheme);
	consoleObservableLogger.debug(`newBuiltInTheme(builtinTheme=${builtinTheme}): themeData → ${themeData}`);
	return new StandaloneTheme(builtinTheme, themeData);
}

export class StandaloneThemeService extends Disposable implements IStandaloneThemeService {

	declare readonly _serviceBrand: undefined;

	private readonly _onColorThemeChange = this._register(new Emitter<IStandaloneTheme>());
	public readonly onDidColorThemeChange = this._onColorThemeChange.event;

	private readonly _onFileIconThemeChange = this._register(new Emitter<IFileIconTheme>());
	public readonly onDidFileIconThemeChange = this._onFileIconThemeChange.event;

	private readonly _onProductIconThemeChange = this._register(new Emitter<IProductIconTheme>());
	public readonly onDidProductIconThemeChange = this._onProductIconThemeChange.event;

	private readonly _environment: IEnvironmentService = Object.create(null);
	private readonly _knownThemes: Map<string, StandaloneTheme>;
	private _autoDetectHighContrast: boolean;
	private _codiconCSS: string;
	private _themeCSS: string;
	private _allCSS: string;
	private _globalStyleElement: HTMLStyleElement | null;
	private _styleElements: HTMLStyleElement[];
	private _colorMapOverride: Color[] | null;
	private _theme!: IStandaloneTheme;

	private _builtInProductIconTheme = new UnthemedProductIconTheme();

	constructor() {
		super();

		this._autoDetectHighContrast = true;

		this._knownThemes = new Map<string, StandaloneTheme>();
		this._knownThemes.set(VS_LIGHT_THEME_NAME, newBuiltInTheme(VS_LIGHT_THEME_NAME));
		this._knownThemes.set(VS_DARK_THEME_NAME, newBuiltInTheme(VS_DARK_THEME_NAME));
		this._knownThemes.set(HC_BLACK_THEME_NAME, newBuiltInTheme(HC_BLACK_THEME_NAME));
		this._knownThemes.set(HC_LIGHT_THEME_NAME, newBuiltInTheme(HC_LIGHT_THEME_NAME));

		const iconsStyleSheet = this._register(getIconsStyleSheet(this));
		consoleObservableLogger.debug(`constructor(): iconsStyleSheet → ${iconsStyleSheet}`);

		this._codiconCSS = iconsStyleSheet.getCSS();
		this._themeCSS = '';
		this._allCSS = `${this._codiconCSS}\n${this._themeCSS}`;
		this._globalStyleElement = null;
		this._styleElements = [];
		this._colorMapOverride = null;
		this.setTheme(VS_LIGHT_THEME_NAME);
		this._onOSSchemeChanged();

		this._register(iconsStyleSheet.onDidChange(() => {
			this._codiconCSS = iconsStyleSheet.getCSS();
			this._updateCSS();
		}));

		addMatchMediaChangeListener(mainWindow, '(forced-colors: active)', () => {
			// Update theme selection for auto-detecting high contrast
			this._onOSSchemeChanged();
		});
	}

	public registerEditorContainer(domNode: HTMLElement): IDisposable {
		if (dom.isInShadowDOM(domNode)) {
			consoleObservableLogger.debug(`>>> Entering registerEditorContainer(domNode=${domNode})`);
		consoleObservableLogger.debug(`<<< Exiting registerEditorContainer(domNode=${domNode})`);
			return this._registerShadowDomContainer(domNode);
		}
		return this._registerRegularEditorContainer();
	}

	private _registerRegularEditorContainer(): IDisposable {
		if (!this._globalStyleElement) {
			consoleObservableLogger.debug('>>> Entering _registerRegularEditorContainer()');
			this._globalStyleElement = domStylesheetsJs.createStyleSheet(undefined, style => {
				style.className = 'monaco-colors';
				style.textContent = this._allCSS;
			});
			consoleObservableLogger.debug(`_registerRegularEditorContainer(): style.className → ${style.className}`);
			consoleObservableLogger.debug(`_registerRegularEditorContainer(): style.textContent → ${style.textContent}`);
			this._styleElements.push(this._globalStyleElement);
		}
		return Disposable.None;
	}

	private _registerShadowDomContainer(domNode: HTMLElement): IDisposable {
		consoleObservableLogger.debug(`>>> Entering _registerShadowDomContainer(domNode=${domNode})`);
		const styleElement = domStylesheetsJs.createStyleSheet(domNode, style => {
			style.className = 'monaco-colors';
			style.textContent = this._allCSS;
		});
		consoleObservableLogger.debug(`_registerShadowDomContainer(domNode=${domNode}): style.className → ${style.className}`);
		this._styleElements.push(styleElement);
		return {
			dispose: () => {
				for (let i = 0; i < this._styleElements.length; i++) {
					consoleObservableLogger.debug(`_registerShadowDomContainer(domNode=${domNode}): style.textContent → ${style.textContent}`);
					if (this._styleElements[i] === styleElement) {
						this._styleElements.splice(i, 1);
						return;
					}
				}
			}
		};
		consoleObservableLogger.debug(`<<< Exiting _registerShadowDomContainer(domNode=${domNode})`);
	}

	public defineTheme(themeName: string, themeData: IStandaloneThemeData): void {
		if (!/^[a-z0-9\-]+$/i.test(themeName)) {
			consoleObservableLogger.debug(`>>> Entering defineTheme(themeName=${themeName},themeData=${themeData})`);
			consoleObservableLogger.debug(`<<< Exiting defineTheme(themeName=${themeName},themeData=${themeData})`);
			throw new Error('Illegal theme name!');
		}
		if (!isBuiltinTheme(themeData.base) && !isBuiltinTheme(themeName)) {
			throw new Error('Illegal theme base!');
		}
		// set or replace theme
		this._knownThemes.set(themeName, new StandaloneTheme(themeName, themeData));

		if (isBuiltinTheme(themeName)) {
			this._knownThemes.forEach(theme => {
				if (theme.base === themeName) {
					theme.notifyBaseUpdated();
				}
			});
		}
		if (this._theme.themeName === themeName) {
			this.setTheme(themeName); // refresh theme
		}
	}

	public getColorTheme(): IStandaloneTheme {
		consoleObservableLogger.debug('>>> Entering getColorTheme()');
		consoleObservableLogger.debug('<<< Exiting getColorTheme()');
		return this._theme;
	}

	public setColorMapOverride(colorMapOverride: Color[] | null): void {
		consoleObservableLogger.debug(`>>> Entering setColorMapOverride(colorMapOverride=${colorMapOverride})`);
		this._colorMapOverride = colorMapOverride;
		this._updateThemeOrColorMap();
		consoleObservableLogger.debug(`setColorMapOverride(colorMapOverride=${colorMapOverride}): this._colorMapOverride → ${this._colorMapOverride}`);
	}

	public setTheme(themeName: string): void {
		let theme: StandaloneTheme | undefined;
		if (this._knownThemes.has(themeName)) {
			consoleObservableLogger.debug(`>>> Entering setTheme(themeName=${themeName})`);
			theme = this._knownThemes.get(themeName);
		} else {
			theme = this._knownThemes.get(VS_LIGHT_THEME_NAME);
		}
		this._updateActualTheme(theme);
		consoleObservableLogger.debug(`setTheme(themeName=${themeName}): theme → ${theme}`);
	}

	private _updateActualTheme(desiredTheme: IStandaloneTheme | undefined): void {
		if (!desiredTheme || this._theme === desiredTheme) {
			consoleObservableLogger.debug(`>>> Entering _updateActualTheme(desiredTheme=${desiredTheme})`);
			// Nothing to do
			return;
		}
		this._theme = desiredTheme;
		this._updateThemeOrColorMap();
	}

	private _onOSSchemeChanged() {
		consoleObservableLogger.debug('>>> Entering _onOSSchemeChanged()');
		if (this._autoDetectHighContrast) {
			const wantsHighContrast = mainWindow.matchMedia(`(forced-colors: active)`).matches;
			consoleObservableLogger.debug(`_onOSSchemeChanged(): wantsHighContrast → ${wantsHighContrast}`);
			if (wantsHighContrast !== isHighContrast(this._theme.type)) {
				// switch to high contrast or non-high contrast but stick to dark or light
				let newThemeName;
				if (isDark(this._theme.type)) {
					newThemeName = wantsHighContrast ? HC_BLACK_THEME_NAME : VS_DARK_THEME_NAME;
				} else {
					newThemeName = wantsHighContrast ? HC_LIGHT_THEME_NAME : VS_LIGHT_THEME_NAME;
				}
				this._updateActualTheme(this._knownThemes.get(newThemeName));
				consoleObservableLogger.debug(`_onOSSchemeChanged(): newThemeName → ${newThemeName}`);
			}
		}
	}

	public setAutoDetectHighContrast(autoDetectHighContrast: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setAutoDetectHighContrast(autoDetectHighContrast=${autoDetectHighContrast})`);
		this._autoDetectHighContrast = autoDetectHighContrast;
		this._onOSSchemeChanged();
		consoleObservableLogger.debug(`setAutoDetectHighContrast(autoDetectHighContrast=${autoDetectHighContrast}): this._autoDetectHighContrast → ${this._autoDetectHighContrast}`);
	}

	private _updateThemeOrColorMap(): void {
		const cssRules: string[] = [];
		const hasRule: { [rule: string]: boolean } = {};
		const ruleCollector: ICssStyleCollector = {
			addRule: (rule: string) => {
				consoleObservableLogger.debug('>>> Entering _updateThemeOrColorMap()');
				if (!hasRule[rule]) {
					cssRules.push(rule);
					hasRule[rule] = true;
				consoleObservableLogger.debug('<<< Exiting _updateThemeOrColorMap()');
				}
			}
		};
		themingRegistry.getThemingParticipants().forEach(p => p(this._theme, ruleCollector, this._environment));

		const colorVariables: string[] = [];
		for (const item of colorRegistry.getColors()) {
			const color = this._theme.getColor(item.id, true);
			consoleObservableLogger.debug(`_updateThemeOrColorMap(): color → ${color}`);
			if (color) {
				colorVariables.push(`${asCssVariableName(item.id)}: ${color.toString()};`);
			}
		}
		ruleCollector.addRule(`.monaco-editor, .monaco-diff-editor, .monaco-component { ${colorVariables.join('\n')} }`);

		const colorMap = this._colorMapOverride || this._theme.tokenTheme.getColorMap();
		consoleObservableLogger.debug(`_updateThemeOrColorMap(): colorMap → ${colorMap}`);
		ruleCollector.addRule(generateTokensCSSForColorMap(colorMap));

		// If the OS has forced-colors active, disable forced color adjustment for
		// Monaco editor elements so that VS Code's built-in high contrast themes
		// (hc-black / hc-light) are used instead of the OS forcing system colors.
		ruleCollector.addRule(`.monaco-editor, .monaco-diff-editor, .monaco-component { forced-color-adjust: none; }`);

		this._themeCSS = cssRules.join('\n');
		this._updateCSS();

		TokenizationRegistry.setColorMap(colorMap);
		this._onColorThemeChange.fire(this._theme);
	}

	private _updateCSS(): void {
		consoleObservableLogger.debug('>>> Entering _updateCSS()');
		this._allCSS = `${this._codiconCSS}\n${this._themeCSS}`;
		this._styleElements.forEach(styleElement => styleElement.textContent = this._allCSS);
		consoleObservableLogger.debug(`_updateCSS(): this._allCSS → ${this._allCSS}`);
	}

	public getFileIconTheme(): IFileIconTheme {
		consoleObservableLogger.debug('>>> Entering getFileIconTheme()');
		consoleObservableLogger.debug('<<< Exiting getFileIconTheme()');
		return {
			hasFileIcons: false,
			hasFolderIcons: false,
			hidesExplorerArrows: false
		};
	}

	public getProductIconTheme(): IProductIconTheme {
		consoleObservableLogger.debug('>>> Entering getProductIconTheme()');
		consoleObservableLogger.debug('<<< Exiting getProductIconTheme()');
		return this._builtInProductIconTheme;
	}

}
