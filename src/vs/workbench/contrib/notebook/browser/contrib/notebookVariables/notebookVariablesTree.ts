/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IListVirtualDelegate } from '../../../../../../base/browser/ui/list/list.js';
import { IListAccessibilityProvider } from '../../../../../../base/browser/ui/list/listWidget.js';
import { ITreeNode, ITreeRenderer } from '../../../../../../base/browser/ui/tree/tree.js';
import { FuzzyScore } from '../../../../../../base/common/filters.js';
import { DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { observableValue } from '../../../../../../base/common/observable.js';
import { ILocalizedString, localize, localize2 } from '../../../../../../nls.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { WorkbenchObjectTree } from '../../../../../../platform/list/browser/listService.js';
import { DebugExpressionRenderer } from '../../../../debug/browser/debugExpressionRenderer.js';
import { INotebookVariableElement } from './notebookVariablesDataSource.js';

const $ = dom.$;
const MAX_VALUE_RENDER_LENGTH_IN_VIEWLET = 1024;

export const NOTEBOOK_TITLE: ILocalizedString = localize2('notebook.notebookVariables', "Notebook Variables");
export const REPL_TITLE: ILocalizedString = localize2('notebook.ReplVariables', "REPL Variables");

export class NotebookVariablesTree extends WorkbenchObjectTree<INotebookVariableElement> { }

export class NotebookVariablesDelegate implements IListVirtualDelegate<INotebookVariableElement> {

	getHeight(element: INotebookVariableElement): number {
		consoleObservableLogger.debug(`>>> Entering getHeight(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getHeight(element=${element})`);
		return 22;
	}

	getTemplateId(element: INotebookVariableElement): string {
		consoleObservableLogger.debug(`>>> Entering getTemplateId(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getTemplateId(element=${element})`);
		return NotebookVariableRenderer.ID;
	}
}


export interface IVariableTemplateData {
	expression: HTMLElement;
	name: HTMLSpanElement;
	value: HTMLSpanElement;
	elementDisposables: DisposableStore;
}

export class NotebookVariableRenderer implements ITreeRenderer<INotebookVariableElement, FuzzyScore, IVariableTemplateData> {

	private expressionRenderer: DebugExpressionRenderer;

	static readonly ID = 'variableElement';

	get templateId(): string {
		return NotebookVariableRenderer.ID;
	}

	constructor(@IInstantiationService instantiationService: IInstantiationService) {
		consoleObservableLogger.debug(`>>> Entering constructor(IInstantiationService=${IInstantiationService})`);
		this.expressionRenderer = instantiationService.createInstance(DebugExpressionRenderer);
		consoleObservableLogger.debug(`<<< Exiting constructor(IInstantiationService=${IInstantiationService})`);
	}

	renderTemplate(container: HTMLElement): IVariableTemplateData {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const expression = dom.append(container, $('.expression'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): expression → ${expression}`);
		const name = dom.append(expression, $('span.name'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): name → ${name}`);
		const value = dom.append(expression, $('span.value'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): value → ${value}`);

		const template: IVariableTemplateData = { expression, name, value, elementDisposables: new DisposableStore() };

		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return template;
	}

	renderElement(element: ITreeNode<INotebookVariableElement, FuzzyScore>, _index: number, data: IVariableTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(element=${element},_index=${_index},data=${data})`);
		const text = element.element.value.trim() !== '' ? `${element.element.name}:` : element.element.name;
		consoleObservableLogger.debug(`renderElement(element=${element},_index=${_index},data=${data}): text → ${text}`);
		data.name.textContent = text;
		data.name.title = element.element.type ?? '';

		data.elementDisposables.add(this.expressionRenderer.renderValue(data.value, element.element, {
			colorize: true,
			maxValueLength: MAX_VALUE_RENDER_LENGTH_IN_VIEWLET,
			session: undefined,
		}));
		consoleObservableLogger.debug(`<<< Exiting renderElement(element=${element},_index=${_index},data=${data})`);
	}

	disposeElement(element: ITreeNode<INotebookVariableElement, FuzzyScore>, index: number, templateData: IVariableTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeElement(element=${element},index=${index},templateData=${templateData})`);
		templateData.elementDisposables.clear();
		consoleObservableLogger.debug(`<<< Exiting disposeElement(element=${element},index=${index},templateData=${templateData})`);
	}


	disposeTemplate(templateData: IVariableTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.elementDisposables.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}

export class NotebookVariableAccessibilityProvider implements IListAccessibilityProvider<INotebookVariableElement> {

	private _widgetAriaLabel = observableValue('widgetAriaLabel', NOTEBOOK_TITLE.value);

	getWidgetAriaLabel() {
		consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
		consoleObservableLogger.debug(`>>> Entering getAriaLabel(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getAriaLabel(element=${element})`);
		consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
		return this._widgetAriaLabel;
	}

	updateWidgetAriaLabel(label: string): void {
		consoleObservableLogger.debug(`>>> Entering updateWidgetAriaLabel(label=${label})`);
		this._widgetAriaLabel.set(label, undefined);
		consoleObservableLogger.debug(`<<< Exiting updateWidgetAriaLabel(label=${label})`);
	}

	getAriaLabel(element: INotebookVariableElement): string {
		return localize('notebookVariableAriaLabel', "Variable {0}, value {1}", element.name, element.value);
	}
}
