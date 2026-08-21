/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { ActionBar } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { HighlightedLabel, IHighlight } from '../../../../base/browser/ui/highlightedlabel/highlightedLabel.js';
import { getDefaultHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { IInputValidationOptions, InputBox } from '../../../../base/browser/ui/inputbox/inputBox.js';
import { IKeyboardNavigationLabelProvider } from '../../../../base/browser/ui/list/list.js';
import { IAsyncDataSource, ITreeNode, ITreeRenderer } from '../../../../base/browser/ui/tree/tree.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { FuzzyScore, createMatches } from '../../../../base/common/filters.js';
import { createSingleCallFunction } from '../../../../base/common/functional.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { DisposableStore, IDisposable, dispose, toDisposable } from '../../../../base/common/lifecycle.js';
import { removeAnsiEscapeCodes } from '../../../../base/common/strings.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IContextViewService } from '../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { defaultInputBoxStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { IDebugService, IExpression, IScope } from '../common/debug.js';
import { Variable } from '../common/debugModel.js';
import { IDebugVisualizerService } from '../common/debugVisualizers.js';
import { LinkDetector } from './linkDetector.js';

const $ = dom.$;

export interface IRenderValueOptions {
	showChanged?: boolean;
	maxValueLength?: number;
	/** If set, a hover will be shown on the element. Requires a disposable store for usage. */
	hover?: false | {
		commands: { id: string; args: unknown[] }[];
		commandService: ICommandService;
	};
	colorize?: boolean;
	linkDetector?: LinkDetector;
}

export interface IVariableTemplateData {
	expression: HTMLElement;
	name: HTMLElement;
	type: HTMLElement;
	value: HTMLElement;
	label: HighlightedLabel;
	lazyButton: HTMLElement;
}

export function renderViewTree(container: HTMLElement): HTMLElement {
	consoleObservableLogger.debug(`>>> Entering renderViewTree(container=${container})`);
	const treeContainer = $('.');
	consoleObservableLogger.debug(`renderViewTree(container=${container}): treeContainer → ${treeContainer}`);
	treeContainer.classList.add('debug-view-content', 'file-icon-themable-tree');
	container.appendChild(treeContainer);
	consoleObservableLogger.debug(`<<< Exiting renderViewTree(container=${container})`);
	return treeContainer;
}

export interface IInputBoxOptions {
	initialValue: string;
	ariaLabel: string;
	placeholder?: string;
	validationOptions?: IInputValidationOptions;
	onFinish: (value: string, success: boolean) => void;
}

export interface IExpressionTemplateData {
	expression: HTMLElement;
	name: HTMLSpanElement;
	type: HTMLSpanElement;
	value: HTMLSpanElement;
	inputBoxContainer: HTMLElement;
	actionBar?: ActionBar;
	elementDisposable: DisposableStore;
	templateDisposable: IDisposable;
	label: HighlightedLabel;
	lazyButton: HTMLElement;
	currentElement: IExpression | undefined;
}

/** Splits highlights based on matching of the {@link expressionAndScopeLabelProvider} */
export const splitExpressionOrScopeHighlights = (e: IExpression | IScope, highlights: IHighlight[]) => {
	consoleObservableLogger.debug(`>>> Entering splitExpressionOrScopeHighlights(e=${e},highlights=${highlights})`);
	const nameEndsAt = e.name.length;
	const labelBeginsAt = e.name.length + 2;
	const name: IHighlight[] = [];
	const value: IHighlight[] = [];
	for (const hl of highlights) {
		if (hl.start < nameEndsAt) {
			name.push({ start: hl.start, end: Math.min(hl.end, nameEndsAt) });
		}
		if (hl.end > labelBeginsAt) {
			value.push({ start: Math.max(hl.start - labelBeginsAt, 0), end: hl.end - labelBeginsAt });
		}
	}

	consoleObservableLogger.debug(`<<< Exiting splitExpressionOrScopeHighlights(e=${e},highlights=${highlights})`);
	return { name, value };
};

/** Keyboard label provider for expression and scope tree elements. */
export const expressionAndScopeLabelProvider: IKeyboardNavigationLabelProvider<IExpression | IScope> = {
	getKeyboardNavigationLabel(e) {
		consoleObservableLogger.debug(`>>> Entering getKeyboardNavigationLabel(e=${e})`);
		const stripAnsi = e.getSession()?.rememberedCapabilities?.supportsANSIStyling;
		consoleObservableLogger.debug(`getKeyboardNavigationLabel(e=${e}): stripAnsi → ${stripAnsi}`);
		return `${e.name}: ${stripAnsi ? removeAnsiEscapeCodes(e.value) : e.value}`;
	},
};

export abstract class AbstractExpressionDataSource<Input, Element extends IExpression> implements IAsyncDataSource<Input, Element> {
	constructor(
		@IDebugService protected debugService: IDebugService,
		@IDebugVisualizerService protected debugVisualizer: IDebugVisualizerService,
	) { }

	public abstract hasChildren(element: Input | Element): boolean;

	public async getChildren(element: Input | Element): Promise<Element[]> {
		const vm = this.debugService.getViewModel();
		consoleObservableLogger.debug(`getChildren(element=${element}): vm → ${vm}`);
		const children = await this.doGetChildren(element);
		consoleObservableLogger.debug(`>>> Entering getChildren(element=${element})`);
		return Promise.all(children.map(async r => {
			const vizOrTree = vm.getVisualizedExpression(r as IExpression);
			if (typeof vizOrTree === 'string') {
				consoleObservableLogger.debug(`getChildren(element=${element}): vizOrTree → ${vizOrTree}`);
				const viz = await this.debugVisualizer.getVisualizedNodeFor(vizOrTree, r);
				consoleObservableLogger.debug(`<<< Exiting getChildren(element=${element})`);
				consoleObservableLogger.debug(`getChildren(element=${element}): viz → ${viz}`);
				if (viz) {
					vm.setVisualizedExpression(r, viz);
					return viz as IExpression as Element;
				}
			} else if (vizOrTree) {
				return vizOrTree as Element;
			}


			return r;
		}));
	}

	protected abstract doGetChildren(element: Input | Element): Promise<Element[]>;
}

export abstract class AbstractExpressionsRenderer<T = IExpression> implements ITreeRenderer<T, FuzzyScore, IExpressionTemplateData> {

	constructor(
		@IDebugService protected debugService: IDebugService,
		@IContextViewService private readonly contextViewService: IContextViewService,
		@IHoverService protected readonly hoverService: IHoverService,
	) { }

	abstract get templateId(): string;

	renderTemplate(container: HTMLElement): IExpressionTemplateData {
		const templateDisposable = new DisposableStore();
		consoleObservableLogger.debug(`renderTemplate(container=${container}): templateDisposable → ${templateDisposable}`);
		const expression = dom.append(container, $('.expression'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): expression → ${expression}`);
		const name = dom.append(expression, $('span.name'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): name → ${name}`);
		const lazyButton = dom.append(expression, $('span.lazy-button'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): lazyButton → ${lazyButton}`);
		lazyButton.classList.add(...ThemeIcon.asClassNameArray(Codicon.eye));

		templateDisposable.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), lazyButton, localize('debug.lazyButton.tooltip', "Click to expand")));
		const type = dom.append(expression, $('span.type'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): type → ${type}`);

		const value = dom.append(expression, $('span.value'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): value → ${value}`);

		const label = templateDisposable.add(new HighlightedLabel(name));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): label → ${label}`);

		const inputBoxContainer = dom.append(expression, $('.inputBoxContainer'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): inputBoxContainer → ${inputBoxContainer}`);

		let actionBar: ActionBar | undefined;
		if (this.renderActionBar) {
			consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
			dom.append(expression, $('.span.actionbar-spacer'));
			consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
			actionBar = templateDisposable.add(new ActionBar(expression));
		}

		const template: IExpressionTemplateData = { expression, name, type, value, label, inputBoxContainer, actionBar, elementDisposable: new DisposableStore(), templateDisposable, lazyButton, currentElement: undefined };

		templateDisposable.add(dom.addDisposableListener(lazyButton, dom.EventType.CLICK, () => {
			if (template.currentElement) {
				this.debugService.getViewModel().evaluateLazyExpression(template.currentElement);
			}
		}));

		return template;
	}

	public abstract renderElement(node: ITreeNode<T, FuzzyScore>, index: number, data: IExpressionTemplateData): void;

	protected renderExpressionElement(element: IExpression, node: ITreeNode<T, FuzzyScore>, data: IExpressionTemplateData): void {
		data.currentElement = element;
		this.renderExpression(node.element, data, createMatches(node.filterData));
		consoleObservableLogger.debug(`renderExpressionElement(element=${element},node=${node},data=${data}): data.currentElement → ${data.currentElement}`);
		if (data.actionBar) {
			consoleObservableLogger.debug(`>>> Entering renderExpressionElement(element=${element},node=${node},data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting renderExpressionElement(element=${element},node=${node},data=${data})`);
			this.renderActionBar!(data.actionBar, element, data);
		}
		const selectedExpression = this.debugService.getViewModel().getSelectedExpression();
		consoleObservableLogger.debug(`renderExpressionElement(element=${element},node=${node},data=${data}): selectedExpression → ${selectedExpression}`);
		if (element === selectedExpression?.expression || (element instanceof Variable && element.errorMessage)) {
			const options = this.getInputBoxOptions(element, !!selectedExpression?.settingWatch);
			consoleObservableLogger.debug(`renderExpressionElement(element=${element},node=${node},data=${data}): options → ${options}`);
			if (options) {
				data.elementDisposable.add(this.renderInputBox(data.name, data.value, data.inputBoxContainer, options));
			}
		}
	}

	renderInputBox(nameElement: HTMLElement, valueElement: HTMLElement, inputBoxContainer: HTMLElement, options: IInputBoxOptions): IDisposable {
		nameElement.style.display = 'none';
		valueElement.style.display = 'none';
		inputBoxContainer.style.display = 'initial';
		dom.clearNode(inputBoxContainer);

		const inputBox = new InputBox(inputBoxContainer, this.contextViewService, { ...options, inputBoxStyles: defaultInputBoxStyles });
		consoleObservableLogger.debug(`renderInputBox(nameElement=${nameElement},valueElement=${valueElement},inputBoxContainer=${inputBoxContainer},options=${options}): inputBox → ${inputBox}`);

		inputBox.value = options.initialValue;
		consoleObservableLogger.debug(`renderInputBox(nameElement=${nameElement},valueElement=${valueElement},inputBoxContainer=${inputBoxContainer},options=${options}): inputBox.value → ${inputBox.value}`);
		inputBox.focus();
		inputBox.select();

		const done = createSingleCallFunction((success: boolean, finishEditing: boolean) => {
			consoleObservableLogger.debug(`>>> Entering renderInputBox(nameElement=${nameElement},valueElement=${valueElement},inputBoxContainer=${inputBoxContainer},options=${options})`);
			nameElement.style.display = '';
			valueElement.style.display = '';
			inputBoxContainer.style.display = 'none';
			const value = inputBox.value;
			dispose(toDispose);

			if (finishEditing) {
				this.debugService.getViewModel().setSelectedExpression(undefined, false);
				options.onFinish(value, success);
			consoleObservableLogger.debug(`<<< Exiting renderInputBox(nameElement=${nameElement},valueElement=${valueElement},inputBoxContainer=${inputBoxContainer},options=${options})`);
			}
		});

		const toDispose = [
			inputBox,
			dom.addStandardDisposableListener(inputBox.inputElement, dom.EventType.KEY_DOWN, (e: IKeyboardEvent) => {
				const isEscape = e.equals(KeyCode.Escape);
				consoleObservableLogger.debug(`renderInputBox(nameElement=${nameElement},valueElement=${valueElement},inputBoxContainer=${inputBoxContainer},options=${options}): isEscape → ${isEscape}`);
				const isEnter = e.equals(KeyCode.Enter);
				consoleObservableLogger.debug(`renderInputBox(nameElement=${nameElement},valueElement=${valueElement},inputBoxContainer=${inputBoxContainer},options=${options}): isEnter → ${isEnter}`);
				if (isEscape || isEnter) {
					e.preventDefault();
					e.stopPropagation();
					done(isEnter, true);
				}
			}),
			dom.addDisposableListener(inputBox.inputElement, dom.EventType.BLUR, () => {
				done(true, true);
			}),
			dom.addDisposableListener(inputBox.inputElement, dom.EventType.CLICK, e => {
				// Do not expand / collapse selected elements
				e.preventDefault();
				e.stopPropagation();
			})
		];

		return toDisposable(() => {
			done(false, false);
		});
	}

	protected abstract renderExpression(expression: T, data: IExpressionTemplateData, highlights: IHighlight[]): void;
	protected abstract getInputBoxOptions(expression: IExpression, settingValue: boolean): IInputBoxOptions | undefined;

	protected renderActionBar?(actionBar: ActionBar, expression: IExpression, data: IExpressionTemplateData): void;

	disposeElement(node: ITreeNode<T, FuzzyScore>, index: number, templateData: IExpressionTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeElement(node=${node},index=${index},templateData=${templateData})`);
		templateData.elementDisposable.clear();
		consoleObservableLogger.debug(`<<< Exiting disposeElement(node=${node},index=${index},templateData=${templateData})`);
	}

	disposeTemplate(templateData: IExpressionTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.elementDisposable.dispose();
		templateData.templateDisposable.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}
