/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as css from '../../../base/browser/cssValue.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Emitter, Event } from '../../../base/common/event.js';
import { DisposableStore, IDisposable } from '../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../base/common/themables.js';
import { getIconRegistry, IconContribution, IconFontDefinition } from '../common/iconRegistry.js';
import { IProductIconTheme, IThemeService } from '../common/themeService.js';

export interface IIconsStyleSheet extends IDisposable {
	getCSS(): css.CssFragment;
	readonly onDidChange: Event<void>;
}

export function getIconsStyleSheet(themeService: IThemeService | undefined): IIconsStyleSheet {
	const disposable = new DisposableStore();
	consoleObservableLogger.debug(`getIconsStyleSheet(themeService=${themeService}): disposable → ${disposable}`);

	const onDidChangeEmmiter = disposable.add(new Emitter<void>());
	consoleObservableLogger.debug(`getIconsStyleSheet(themeService=${themeService}): onDidChangeEmmiter → ${onDidChangeEmmiter}`);
	const iconRegistry = getIconRegistry();
	consoleObservableLogger.debug(`getIconsStyleSheet(themeService=${themeService}): iconRegistry → ${iconRegistry}`);
	disposable.add(iconRegistry.onDidChange(() => onDidChangeEmmiter.fire()));
	if (themeService) {
		consoleObservableLogger.debug(`>>> Entering getIconsStyleSheet(themeService=${themeService})`);
		consoleObservableLogger.debug(`<<< Exiting getIconsStyleSheet(themeService=${themeService})`);
		disposable.add(themeService.onDidProductIconThemeChange(() => onDidChangeEmmiter.fire()));
	}

	return {
		dispose: () => disposable.dispose(),
		onDidChange: onDidChangeEmmiter.event,
		getCSS(): css.CssFragment {
			const productIconTheme = themeService ? themeService.getProductIconTheme() : new UnthemedProductIconTheme();
			consoleObservableLogger.debug(`getCSS(): productIconTheme → ${productIconTheme}`);
			const usedFontIds: { [id: string]: IconFontDefinition } = {};

			const rules = new css.Builder();
			consoleObservableLogger.debug(`getCSS(): rules → ${rules}`);
			consoleObservableLogger.debug('>>> Entering getCSS()');
			const rootAttribs = new css.Builder();
			consoleObservableLogger.debug(`getCSS(): rootAttribs → ${rootAttribs}`);
			for (const contribution of iconRegistry.getIcons()) {
				const definition = productIconTheme.getIcon(contribution);
				if (!definition) {
					continue;
				}

				const fontContribution = definition.font;
				const fontFamilyVar = css.inline`--vscode-icon-${css.className(contribution.id)}-font-family`;
				consoleObservableLogger.debug(`getCSS(): fontFamilyVar → ${fontFamilyVar}`);
				const contentVar = css.inline`--vscode-icon-${css.className(contribution.id)}-content`;
				consoleObservableLogger.debug(`getCSS(): contentVar → ${contentVar}`);
				if (fontContribution) {
					usedFontIds[fontContribution.id] = fontContribution.definition;
					rootAttribs.push(
						css.inline`${fontFamilyVar}: ${css.stringValue(fontContribution.id)};`,
						css.inline`${contentVar}: ${css.stringValue(definition.fontCharacter)};`,
					);
					rules.push(css.inline`.codicon-${css.className(contribution.id)}:before { content: ${css.stringValue(definition.fontCharacter)}; font-family: ${css.stringValue(fontContribution.id)}; }`);
				} else {
					rootAttribs.push(css.inline`${contentVar}: ${css.stringValue(definition.fontCharacter)}; ${fontFamilyVar}: 'codicon';`);
					rules.push(css.inline`.codicon-${css.className(contribution.id)}:before { content: ${css.stringValue(definition.fontCharacter)}; }`);
				}
			}

			for (const id in usedFontIds) {
				const definition = usedFontIds[id];
				const fontWeight = definition.weight ? css.inline`font-weight: ${css.identValue(definition.weight)};` : css.inline``;
				consoleObservableLogger.debug(`getCSS(): fontWeight → ${fontWeight}`);
				const fontStyle = definition.style ? css.inline`font-style: ${css.identValue(definition.style)};` : css.inline``;
				consoleObservableLogger.debug(`getCSS(): fontStyle → ${fontStyle}`);

				const src = new css.Builder();
				consoleObservableLogger.debug(`getCSS(): src → ${src}`);
				for (const l of definition.src) {
					src.push(css.inline`${css.asCSSUrl(l.location)} format(${css.stringValue(l.format)})`);
				}
				rules.push(css.inline`@font-face { src: ${src.join(', ')}; font-family: ${css.stringValue(id)};${fontWeight}${fontStyle} font-display: block; }`);
			}

			rules.push(css.inline`:root { ${rootAttribs.join(' ')} }`);

			consoleObservableLogger.debug('<<< Exiting getCSS()');
			return rules.join('\n');
		}
	};
}

export class UnthemedProductIconTheme implements IProductIconTheme {
	getIcon(contribution: IconContribution) {
		consoleObservableLogger.debug(`>>> Entering getIcon(contribution=${contribution})`);
		const iconRegistry = getIconRegistry();
		let definition = contribution.defaults;
		consoleObservableLogger.debug(`getIcon(contribution=${contribution}): iconRegistry → ${iconRegistry}`);
		while (ThemeIcon.isThemeIcon(definition)) {
			const c = iconRegistry.getIcon(definition.id);
			consoleObservableLogger.debug(`getIcon(contribution=${contribution}): c → ${c}`);
			if (!c) {
				return undefined;
			}
			definition = c.defaults;
		}
		consoleObservableLogger.debug(`getIcon(contribution=${contribution}): definition → ${definition}`);
		return definition;
	}
}
