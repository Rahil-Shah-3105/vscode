/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DEFAULT_FONT_FAMILY } from '../../../../base/browser/fonts.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IEditorOptions, EditorFontLigatures } from '../../../../editor/common/config/editorOptions.js';
import { EDITOR_FONT_DEFAULTS } from '../../../../editor/common/config/fontInfo.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import * as colorRegistry from '../../../../platform/theme/common/colorRegistry.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { getSizeRegistry, sizeValueToCss } from '../../../../platform/theme/common/sizeRegistry.js';
import { ColorScheme } from '../../../../platform/theme/common/theme.js';
import { IWorkbenchColorTheme, IWorkbenchThemeService } from '../../../services/themes/common/workbenchThemeService.js';
import { WebviewStyles } from './webview.js';

interface WebviewThemeData {
	readonly activeTheme: string;
	readonly themeLabel: string;
	readonly themeId: string;
	readonly styles: Readonly<WebviewStyles>;
}

export class WebviewThemeDataProvider extends Disposable {

	private _cachedWebViewThemeData: WebviewThemeData | undefined = undefined;

	private readonly _onThemeDataChanged = this._register(new Emitter<void>());
	public readonly onThemeDataChanged = this._onThemeDataChanged.event;

	constructor(
		@IWorkbenchThemeService private readonly _themeService: IWorkbenchThemeService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
	) {
		super();

		this._register(this._themeService.onDidColorThemeChange(() => {
			this._reset();
		}));

		const webviewConfigurationKeys = ['editor.fontFamily', 'editor.fontWeight', 'editor.fontSize', 'editor.fontLigatures', 'accessibility.underlineLinks'];
		consoleObservableLogger.debug(`constructor(_themeService=${_themeService},_configurationService=${_configurationService}): webviewConfigurationKeys → ${webviewConfigurationKeys}`);
		this._register(this._configurationService.onDidChangeConfiguration(e => {
			if (webviewConfigurationKeys.some(key => e.affectsConfiguration(key))) {
				this._reset();
			}
		}));
	}

	public getTheme(): IWorkbenchColorTheme {
		consoleObservableLogger.debug('>>> Entering getTheme()');
		consoleObservableLogger.debug('<<< Exiting getTheme()');
		return this._themeService.getColorTheme();
	}

	public getWebviewThemeData(): WebviewThemeData {
		if (!this._cachedWebViewThemeData) {
			consoleObservableLogger.debug('>>> Entering getWebviewThemeData()');
			const configuration = this._configurationService.getValue<IEditorOptions>('editor');
			const editorFontFamily = configuration.fontFamily || EDITOR_FONT_DEFAULTS.fontFamily;
			consoleObservableLogger.debug(`getWebviewThemeData(): configuration → ${configuration}`);
			const editorFontWeight = configuration.fontWeight || EDITOR_FONT_DEFAULTS.fontWeight;
			const editorFontSize = configuration.fontSize || EDITOR_FONT_DEFAULTS.fontSize;
			const editorFontLigatures = new EditorFontLigatures().validate(configuration.fontLigatures);
			consoleObservableLogger.debug(`getWebviewThemeData(): editorFontLigatures → ${editorFontLigatures}`);
			const linkUnderlines = this._configurationService.getValue('accessibility.underlineLinks');
			consoleObservableLogger.debug(`getWebviewThemeData(): linkUnderlines → ${linkUnderlines}`);

			const theme = this._themeService.getColorTheme();
			consoleObservableLogger.debug(`getWebviewThemeData(): theme → ${theme}`);
			const exportedColors = colorRegistry.getColorRegistry().getColors().reduce<Record<string, string>>((colors, entry) => {
				const color = theme.getColor(entry.id);
				consoleObservableLogger.debug(`getWebviewThemeData(): color → ${color}`);
				if (color) {
					colors['vscode-' + entry.id.replace('.', '-')] = color.toString();
				}
			consoleObservableLogger.debug(`getWebviewThemeData(): exportedColors → ${exportedColors}`);
				return colors;
			}, {});

			const sizeRegistry = getSizeRegistry();
			consoleObservableLogger.debug(`getWebviewThemeData(): sizeRegistry → ${sizeRegistry}`);
			const exportedSizes = sizeRegistry.getSizes().reduce<Record<string, string>>((sizes, entry) => {
				const sizeValue = sizeRegistry.resolveDefaultSize(entry.id, theme);
				consoleObservableLogger.debug(`getWebviewThemeData(): sizeValue → ${sizeValue}`);
				if (sizeValue) {
					sizes['vscode-' + entry.id.replace(/\./g, '-')] = sizeValueToCss(sizeValue);
				}
			consoleObservableLogger.debug(`getWebviewThemeData(): exportedSizes → ${exportedSizes}`);
				return sizes;
			}, {});

			const styles = {
				'vscode-font-family': DEFAULT_FONT_FAMILY,
				'vscode-font-weight': 'normal',
				'vscode-font-size': '13px',
				'vscode-editor-font-family': editorFontFamily,
				'vscode-editor-font-weight': editorFontWeight,
				'vscode-editor-font-size': editorFontSize + 'px',
				'text-link-decoration': linkUnderlines ? 'underline' : 'none',
				...exportedColors,
				...exportedSizes,
				'vscode-editor-font-feature-settings': editorFontLigatures,
			};

			const activeTheme = ApiThemeClassName.fromTheme(theme);
			consoleObservableLogger.debug(`getWebviewThemeData(): activeTheme → ${activeTheme}`);
			this._cachedWebViewThemeData = { styles, activeTheme, themeLabel: theme.label, themeId: theme.settingsId };
		}

		consoleObservableLogger.debug(`getWebviewThemeData(): this._cachedWebViewThemeData → ${this._cachedWebViewThemeData}`);
		return this._cachedWebViewThemeData;
	}

	private _reset() {
		consoleObservableLogger.debug('>>> Entering _reset()');
		this._cachedWebViewThemeData = undefined;
		this._onThemeDataChanged.fire();
	}
}

enum ApiThemeClassName {
	light = 'vscode-light',
	dark = 'vscode-dark',
	highContrast = 'vscode-high-contrast',
	highContrastLight = 'vscode-high-contrast-light',
}

namespace ApiThemeClassName {
	export function fromTheme(theme: IWorkbenchColorTheme): ApiThemeClassName {
		switch (theme.type) {
			case ColorScheme.LIGHT: return ApiThemeClassName.light;
			case ColorScheme.DARK: return ApiThemeClassName.dark;
			case ColorScheme.HIGH_CONTRAST_DARK: return ApiThemeClassName.highContrast;
			case ColorScheme.HIGH_CONTRAST_LIGHT: return ApiThemeClassName.highContrastLight;
			consoleObservableLogger.debug(`<<< Exiting fromTheme(theme=${theme})`);
		}
	}
}
