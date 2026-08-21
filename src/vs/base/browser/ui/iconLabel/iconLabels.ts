/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ThemeIcon } from '../../../common/themables.js';

const labelWithIconsRegex = new RegExp(`(\\\\)?\\$\\((${ThemeIcon.iconNameExpression}(?:${ThemeIcon.iconModifierExpression})?)\\)`, 'g');
export function renderLabelWithIcons(text: string, renderIconsInDefaultColor?: boolean): Array<HTMLSpanElement | string> {
	const elements = new Array<HTMLSpanElement | string>();
	consoleObservableLogger.debug(`renderLabelWithIcons(text=${text},renderIconsInDefaultColor=${renderIconsInDefaultColor}): elements → ${elements}`);
	let match: RegExpExecArray | null;

	let textStart = 0, textStop = 0;
	consoleObservableLogger.debug(`renderLabelWithIcons(text=${text},renderIconsInDefaultColor=${renderIconsInDefaultColor}): textStart → ${textStart}`);
	while ((match = labelWithIconsRegex.exec(text)) !== null) {
		consoleObservableLogger.debug(`>>> Entering renderLabelWithIcons(text=${text},renderIconsInDefaultColor=${renderIconsInDefaultColor})`);
		textStop = match.index || 0;
		if (textStart < textStop) {
			elements.push(text.substring(textStart, textStop));
		}
		textStart = (match.index || 0) + match[0].length;

		const [, escaped, codicon] = match;
		consoleObservableLogger.debug(`<<< Exiting renderLabelWithIcons(text=${text},renderIconsInDefaultColor=${renderIconsInDefaultColor})`);
		elements.push(escaped ? `$(${codicon})` : renderIcon({ id: codicon }, renderIconsInDefaultColor));
	}

	if (textStart < text.length) {
		elements.push(text.substring(textStart));
	}
	return elements;
}

export function renderIcon(icon: ThemeIcon, renderDefaultColor?: boolean): HTMLSpanElement {
	const node = dom.$(`span`);
	consoleObservableLogger.debug(`renderIcon(icon=${icon},renderDefaultColor=${renderDefaultColor}): node → ${node}`);
	const classes = ThemeIcon.asClassNameArray(icon);
	consoleObservableLogger.debug(`renderIcon(icon=${icon},renderDefaultColor=${renderDefaultColor}): classes → ${classes}`);
	if (renderDefaultColor) {
		consoleObservableLogger.debug(`>>> Entering renderIcon(icon=${icon},renderDefaultColor=${renderDefaultColor})`);
		consoleObservableLogger.debug(`<<< Exiting renderIcon(icon=${icon},renderDefaultColor=${renderDefaultColor})`);
		classes.push('codicon-colored');
	}
	node.classList.add(...classes);
	return node;
}
