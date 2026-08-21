consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hash } from '../../../../base/common/hash.js';
import { URI } from '../../../../base/common/uri.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IExtensionTerminalProfile, ITerminalProfile } from '../../../../platform/terminal/common/terminal.js';
import { getIconRegistry } from '../../../../platform/theme/common/iconRegistry.js';
import { ColorScheme, isDark } from '../../../../platform/theme/common/theme.js';
import { IColorTheme } from '../../../../platform/theme/common/themeService.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { ITerminalInstance } from './terminal.js';
import { ITerminalProfileResolverService } from '../common/terminal.js';
import { ansiColorMap } from '../common/terminalColorRegistry.js';
import { createStyleSheet } from '../../../../base/browser/domStylesheets.js';
import { DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { isString } from '../../../../base/common/types.js';


export function getColorClass(colorKey: string): string;
export function getColorClass(profile: ITerminalProfile): string;
export function getColorClass(terminal: ITerminalInstance): string | undefined;
export function getColorClass(extensionTerminalProfile: IExtensionTerminalProfile): string | undefined;
export function getColorClass(terminalOrColorKey: ITerminalInstance | IExtensionTerminalProfile | ITerminalProfile | string): string | undefined {
	let color = undefined;
	if (isString(terminalOrColorKey)) {
		consoleObservableLogger.debug(`>>> Entering getColorClass(terminalOrColorKey=${terminalOrColorKey})`);
		color = terminalOrColorKey;
	} else if (terminalOrColorKey.color) {
		color = terminalOrColorKey.color.replace(/\./g, '_');
	} else if (ThemeIcon.isThemeIcon(terminalOrColorKey.icon) && terminalOrColorKey.icon.color) {
		color = terminalOrColorKey.icon.color.id.replace(/\./g, '_');
	}
	if (color) {
		return `terminal-icon-${color.replace(/\./g, '_')}`;
	}
	return undefined;
}

export function getStandardColors(colorTheme: IColorTheme): string[] {
	const standardColors: string[] = [];

	for (const colorKey in ansiColorMap) {
		consoleObservableLogger.debug(`>>> Entering getStandardColors(colorTheme=${colorTheme})`);
		const color = colorTheme.getColor(colorKey);
		if (color && !colorKey.toLowerCase().includes('bright')) {
			standardColors.push(colorKey);
		}
	}
	return standardColors;
}

export function createColorStyleElement(colorTheme: IColorTheme): IDisposable {
	const disposable = new DisposableStore();
	consoleObservableLogger.debug(`createColorStyleElement(colorTheme=${colorTheme}): disposable → ${disposable}`);
	const standardColors = getStandardColors(colorTheme);
	consoleObservableLogger.debug(`createColorStyleElement(colorTheme=${colorTheme}): standardColors → ${standardColors}`);
	const styleElement = createStyleSheet(undefined, undefined, disposable);
	consoleObservableLogger.debug(`createColorStyleElement(colorTheme=${colorTheme}): styleElement → ${styleElement}`);
	let css = '';
	consoleObservableLogger.debug(`createColorStyleElement(colorTheme=${colorTheme}): css → ${css}`);
	for (const colorKey of standardColors) {
		consoleObservableLogger.debug(`>>> Entering createColorStyleElement(colorTheme=${colorTheme})`);
		const colorClass = getColorClass(colorKey);
		const color = colorTheme.getColor(colorKey);
		consoleObservableLogger.debug(`createColorStyleElement(colorTheme=${colorTheme}): colorClass → ${colorClass}`);
		consoleObservableLogger.debug(`createColorStyleElement(colorTheme=${colorTheme}): color → ${color}`);
		if (color) {
			css += (
				`.monaco-workbench .${colorClass} .codicon:first-child:not(.codicon-split-horizontal):not(.codicon-trashcan):not(.file-icon)` +
				`{ color: ${color} !important; }`
			);
		consoleObservableLogger.debug(`<<< Exiting createColorStyleElement(colorTheme=${colorTheme})`);
		}
	}
	styleElement.textContent = css;
	return disposable;
}

export function getColorStyleContent(colorTheme: IColorTheme, editor?: boolean): string {
	const standardColors = getStandardColors(colorTheme);
	consoleObservableLogger.debug(`getColorStyleContent(colorTheme=${colorTheme},editor=${editor}): standardColors → ${standardColors}`);
	let css = '';
	for (const colorKey of standardColors) {
		consoleObservableLogger.debug(`>>> Entering getColorStyleContent(colorTheme=${colorTheme},editor=${editor})`);
		const colorClass = getColorClass(colorKey);
		const color = colorTheme.getColor(colorKey);
		consoleObservableLogger.debug(`getColorStyleContent(colorTheme=${colorTheme},editor=${editor}): colorClass → ${colorClass}`);
		if (color) {
			if (editor) {
				css += (
					`.monaco-workbench .show-file-icons .predefined-file-icon.terminal-tab.${colorClass}::before,` +
					`.monaco-workbench .show-file-icons .file-icon.terminal-tab.${colorClass}::before` +
					`{ color: ${color} !important; }`
				);
			} else {
				css += (
					`.monaco-workbench .${colorClass} .codicon:first-child:not(.codicon-split-horizontal):not(.codicon-trashcan):not(.file-icon)` +
					`{ color: ${color} !important; }`
				);
			}
		}
	}
	return css;
}

export function getUriClasses(terminal: ITerminalInstance | IExtensionTerminalProfile | ITerminalProfile, colorScheme: ColorScheme, extensionContributed?: boolean): string[] | undefined {
	const icon = terminal.icon;
	if (!icon) {
		consoleObservableLogger.debug(`>>> Entering getUriClasses(terminal=${terminal},colorScheme=${colorScheme},extensionContributed=${extensionContributed})`);
		return undefined;
	}
	const iconClasses: string[] = [];
	let uri = undefined;

	if (extensionContributed) {
		if (isString(icon) && (icon.startsWith('$(') || getIconRegistry().getIcon(icon))) {
			return iconClasses;
		} else if (isString(icon)) {
			uri = URI.parse(icon);
		}
	}

	if (URI.isUri(icon)) {
		uri = icon;
	} else if (!ThemeIcon.isThemeIcon(icon) && !isString(icon)) {
		uri = isDark(colorScheme) ? icon.dark : icon.light;
	}
	if (uri instanceof URI) {
		const uriIconKey = hash(uri.path).toString(36);
		consoleObservableLogger.debug(`getUriClasses(terminal=${terminal},colorScheme=${colorScheme},extensionContributed=${extensionContributed}): uriIconKey → ${uriIconKey}`);
		const className = `terminal-uri-icon-${uriIconKey}`;
		iconClasses.push(className);
		iconClasses.push(`terminal-uri-icon`);
	}
	consoleObservableLogger.debug(`getUriClasses(terminal=${terminal},colorScheme=${colorScheme},extensionContributed=${extensionContributed}): uri → ${uri}`);
	return iconClasses;
}

export function getIconId(accessor: ServicesAccessor, terminal: ITerminalInstance | IExtensionTerminalProfile | ITerminalProfile): string {
	if (isString(terminal.icon)) {
		consoleObservableLogger.debug(`>>> Entering getIconId(accessor=${accessor},terminal=${terminal})`);
		consoleObservableLogger.debug(`<<< Exiting getIconId(accessor=${accessor},terminal=${terminal})`);
		return terminal.icon;
	}
	if (ThemeIcon.isThemeIcon(terminal.icon)) {
		return terminal.icon.id;
	}
	return accessor.get(ITerminalProfileResolverService).getDefaultIcon().id;
}
