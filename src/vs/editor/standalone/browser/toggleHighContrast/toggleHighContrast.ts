consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditorAction, ServicesAccessor, registerEditorAction } from '../../../browser/editorExtensions.js';
import { IStandaloneThemeService } from '../../common/standaloneTheme.js';
import { ToggleHighContrastNLS } from '../../../common/standaloneStrings.js';
import { isDark, isHighContrast } from '../../../../platform/theme/common/theme.js';
import { HC_BLACK_THEME_NAME, HC_LIGHT_THEME_NAME, VS_DARK_THEME_NAME, VS_LIGHT_THEME_NAME } from '../standaloneThemeService.js';

class ToggleHighContrast extends EditorAction {

	private _originalThemeName: string | null;

	constructor() {
		super({
			id: 'editor.action.toggleHighContrast',
			label: ToggleHighContrastNLS.toggleHighContrast,
			alias: 'Toggle High Contrast Theme',
			precondition: undefined
		});
		this._originalThemeName = null;
		consoleObservableLogger.debug(`constructor(): this._originalThemeName → ${this._originalThemeName}`);
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
		const standaloneThemeService = accessor.get(IStandaloneThemeService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): standaloneThemeService → ${standaloneThemeService}`);
		const currentTheme = standaloneThemeService.getColorTheme();
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): currentTheme → ${currentTheme}`);
		if (isHighContrast(currentTheme.type)) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);
			// We must toggle back to the integrator's theme
			standaloneThemeService.setTheme(this._originalThemeName || (isDark(currentTheme.type) ? VS_DARK_THEME_NAME : VS_LIGHT_THEME_NAME));
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			this._originalThemeName = null;
		} else {
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): this._originalThemeName → ${this._originalThemeName}`);
			standaloneThemeService.setTheme(isDark(currentTheme.type) ? HC_BLACK_THEME_NAME : HC_LIGHT_THEME_NAME);
			this._originalThemeName = currentTheme.themeName;
		}
	}
}

registerEditorAction(ToggleHighContrast);
