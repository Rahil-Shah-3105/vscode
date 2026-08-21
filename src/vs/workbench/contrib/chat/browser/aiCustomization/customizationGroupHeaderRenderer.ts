/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { IListRenderer } from '../../../../../base/browser/ui/list/list.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';

const $ = DOM.$;

export const CUSTOMIZATION_GROUP_HEADER_HEIGHT = 36;
export const CUSTOMIZATION_GROUP_HEADER_HEIGHT_WITH_SEPARATOR = 40;

/**
 * Common shape for a collapsible group header entry used in the
 * MCP-server and plugin list widgets.
 */
export interface ICustomizationGroupHeaderEntry {
	readonly type: 'group-header';
	readonly id: string;
	readonly label: string;
	readonly icon: ThemeIcon;
	readonly count: number;
	readonly isFirst: boolean;
	readonly description: string;
	collapsed: boolean;
}

interface ICustomizationGroupHeaderTemplateData {
	readonly container: HTMLElement;
	readonly chevron: HTMLElement;
	readonly icon: HTMLElement;
	readonly label: HTMLElement;
	readonly count: HTMLElement;
	readonly infoIcon: HTMLElement;
	readonly disposables: DisposableStore;
	readonly elementDisposables: DisposableStore;
}

/**
 * Shared renderer for collapsible group headers in the AI Customization
 * list widgets (MCP servers, plugins, etc.).
 */
export class CustomizationGroupHeaderRenderer<T extends ICustomizationGroupHeaderEntry> implements IListRenderer<T, ICustomizationGroupHeaderTemplateData> {

	constructor(
		readonly templateId: string,
		private readonly hoverService: IHoverService,
	) { }

	renderTemplate(container: HTMLElement): ICustomizationGroupHeaderTemplateData {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`renderTemplate(container=${container}): disposables → ${disposables}`);
		const elementDisposables = new DisposableStore();
		consoleObservableLogger.debug(`renderTemplate(container=${container}): elementDisposables → ${elementDisposables}`);
		container.classList.add('ai-customization-group-header');

		const chevron = DOM.append(container, $('.group-chevron'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): chevron → ${chevron}`);
		const icon = DOM.append(container, $('.group-icon'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): icon → ${icon}`);
		const labelGroup = DOM.append(container, $('.group-label-group'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): labelGroup → ${labelGroup}`);
		const label = DOM.append(labelGroup, $('.group-label'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): label → ${label}`);
		const count = DOM.append(container, $('.group-count'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): count → ${count}`);
		const infoIcon = DOM.append(container, $('.group-info'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): infoIcon → ${infoIcon}`);
		infoIcon.classList.add(...ThemeIcon.asClassNameArray(Codicon.info));

		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return { container, chevron, icon, label, count, infoIcon, disposables, elementDisposables };
	}

	renderElement(element: T, _index: number, templateData: ICustomizationGroupHeaderTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(element=${element},_index=${_index},templateData=${templateData})`);
		templateData.elementDisposables.clear();

		templateData.chevron.className = 'group-chevron';
		templateData.chevron.classList.add(...ThemeIcon.asClassNameArray(element.collapsed ? Codicon.chevronRight : Codicon.chevronDown));

		templateData.icon.className = 'group-icon';
		templateData.icon.classList.add(...ThemeIcon.asClassNameArray(element.icon));

		templateData.label.textContent = element.label;
		templateData.count.textContent = `${element.count}`;

		templateData.elementDisposables.add(this.hoverService.setupDelayedHover(templateData.infoIcon, () => ({
			content: element.description,
			appearance: {
				compact: true,
				skipFadeInAnimation: true,
			}
		})));

		templateData.container.classList.toggle('collapsed', element.collapsed);
		templateData.container.classList.toggle('has-previous-group', !element.isFirst);
		consoleObservableLogger.debug(`<<< Exiting renderElement(element=${element},_index=${_index},templateData=${templateData})`);
	}

	disposeTemplate(templateData: ICustomizationGroupHeaderTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.elementDisposables.dispose();
		templateData.disposables.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}
