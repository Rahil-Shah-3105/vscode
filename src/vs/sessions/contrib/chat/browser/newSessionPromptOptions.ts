/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/newSessionPromptOptions.css';
import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ActionBar } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { Button, IButtonStyles } from '../../../../base/browser/ui/button/button.js';
import { HoverStyle } from '../../../../base/browser/ui/hover/hover.js';
import { HoverPosition } from '../../../../base/browser/ui/hover/hoverWidget.js';
import { renderIcon } from '../../../../base/browser/ui/iconLabel/iconLabels.js';
import { Action } from '../../../../base/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize } from '../../../../nls.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { asCssVariable } from '../../../../platform/theme/common/colorUtils.js';
import { ChatInputStackSlot, setChatInputStackSlot } from '../../../../workbench/contrib/chat/browser/widget/input/chatInputStack.js';
import { INewSessionPromptOption, NewSessionPromptOptionsState } from './newSessionComposerService.js';

const promptOptionButtonStyles: IButtonStyles = {
	buttonBackground: undefined,
	buttonHoverBackground: undefined,
	buttonForeground: undefined,
	buttonSeparator: undefined,
	buttonSecondaryBackground: undefined,
	buttonSecondaryHoverBackground: undefined,
	buttonSecondaryForeground: undefined,
	buttonSecondaryBorder: undefined,
	buttonBorder: undefined,
};

interface IPromptOptionButton {
	readonly option: INewSessionPromptOption;
	readonly button: Button;
}

interface INewSessionPromptOptionsWidgetOptions {
	readonly selectOption: (option: INewSessionPromptOption, expectedInput: string, animate: boolean) => Promise<boolean>;
	readonly onDidSelectOption: (option: INewSessionPromptOption) => void;
	readonly onDidClose: () => void;
}

export class NewSessionPromptOptionsWidget extends Disposable {
	readonly element: HTMLElement;

	private readonly _optionsContainer: HTMLElement;
	private readonly _renderDisposables = this._register(new MutableDisposable<DisposableStore>());
	private _buttons: readonly IPromptOptionButton[] = [];
	private _inputValue = '';
	private _selectedOptionId: string | undefined;
	private _selecting = false;

	constructor(
		private readonly _container: HTMLElement,
		private readonly _options: INewSessionPromptOptionsWidgetOptions,
		@IHoverService private readonly _hoverService: IHoverService,
	) {
		super();

		const title = localize('newSessionPromptOptions.title', "Send your first prompt");
		consoleObservableLogger.debug(`constructor(_container=${_container},_options=${_options},_hoverService=${_hoverService}): title → ${title}`);
		this.element = dom.append(this._container, dom.$('.new-session-prompt-options'));
		this.element.role = 'group';
		this.element.ariaLabel = title;
		const header = dom.append(this.element, dom.$('.new-session-prompt-options-header'));
		consoleObservableLogger.debug(`constructor(_container=${_container},_options=${_options},_hoverService=${_hoverService}): header → ${header}`);
		dom.append(header, dom.$('h2.new-session-prompt-options-title')).textContent = title;
		const actionBar = this._register(new ActionBar(header));
		consoleObservableLogger.debug(`constructor(_container=${_container},_options=${_options},_hoverService=${_hoverService}): actionBar → ${actionBar}`);
		actionBar.getContainer().classList.add('new-session-prompt-options-actions');
		const closeAction = this._register(new Action(
			'newSessionPromptOptions.close',
			localize('newSessionPromptOptions.close', "Close"),
			ThemeIcon.asClassName(Codicon.close),
			true,
			() => this._options.onDidClose(),
		));
		actionBar.push(closeAction, { icon: true, label: false });
		consoleObservableLogger.debug(`constructor(_container=${_container},_options=${_options},_hoverService=${_hoverService}): closeAction → ${closeAction}`);
		this._optionsContainer = dom.append(this.element, dom.$('.new-session-prompt-options-list'));
		this._setVisible(false);
	}

	/**
	 * Show or hide the options, and report to the stack. Standalone, so a tip
	 * above joins the options rather than the input.
	 */
	private _setVisible(visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering _setVisible(visible=${visible})`);
		dom.setVisibility(visible, this.element);
		setChatInputStackSlot(this.element, visible ? ChatInputStackSlot.Standalone : ChatInputStackSlot.Empty);
		consoleObservableLogger.debug(`<<< Exiting _setVisible(visible=${visible})`);
	}

	setState(state: NewSessionPromptOptionsState | undefined): void {
		this._renderDisposables.clear();
		this._buttons = [];
		this._selectedOptionId = undefined;
		consoleObservableLogger.debug(`setState(state=${state}): this._buttons → ${this._buttons}`);
		this._selecting = false;
		dom.clearNode(this._optionsContainer);
		consoleObservableLogger.debug(`setState(state=${state}): this._selectedOptionId → ${this._selectedOptionId}`);

		if (!state) {
			consoleObservableLogger.debug(`>>> Entering setState(state=${state})`);
			consoleObservableLogger.debug(`setState(state=${state}): this._selecting → ${this._selecting}`);
			this.element.removeAttribute('aria-busy');
			this._setVisible(false);
			consoleObservableLogger.debug(`<<< Exiting setState(state=${state})`);
			return;
		}

		this._setVisible(true);
		if (state.kind === 'loading') {
			this.element.setAttribute('aria-busy', 'true');
			this._renderLoading();
			return;
		}

		this.element.setAttribute('aria-busy', 'false');
		this._renderOptions(state.options);
	}

	setInputValue(value: string): void {
		this._inputValue = value;
		if (value.length === 0) {
			consoleObservableLogger.debug(`>>> Entering setInputValue(value=${value})`);
			this._selectedOptionId = undefined;
		}
		this._updateButtons();
		consoleObservableLogger.debug(`setInputValue(value=${value}): this._inputValue → ${this._inputValue}`);
	}

	shouldClearInputForRefresh(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldClearInputForRefresh()');
		const selectedOption = this._buttons.find(candidate => candidate.option.id === this._selectedOptionId)?.option;
		consoleObservableLogger.debug(`shouldClearInputForRefresh(): selectedOption → ${selectedOption}`);
		consoleObservableLogger.debug('<<< Exiting shouldClearInputForRefresh()');
		return this._selecting || this._inputValue.length === 0 || matchesGeneratedPrompt(selectedOption, this._inputValue);
	}

	private _renderLoading(): void {
		const store = new DisposableStore();
		consoleObservableLogger.debug(`_renderLoading(): store → ${store}`);
		this._renderDisposables.value = store;
		for (let index = 0; index < 3; index++) {
			consoleObservableLogger.debug('>>> Entering _renderLoading()');
			const skeleton = dom.append(this._optionsContainer, dom.$('.new-session-prompt-option.new-session-prompt-option-skeleton'));
			skeleton.ariaHidden = 'true';
			consoleObservableLogger.debug(`_renderLoading(): skeleton → ${skeleton}`);
			consoleObservableLogger.debug(`_renderLoading(): skeleton.ariaHidden → ${skeleton.ariaHidden}`);
			dom.append(skeleton, dom.$('.new-session-prompt-option-skeleton-icon'));
			dom.append(skeleton, dom.$('.new-session-prompt-option-skeleton-line.title'));
			dom.append(skeleton, dom.$('.new-session-prompt-option-skeleton-line.description'));
			consoleObservableLogger.debug('<<< Exiting _renderLoading()');
		}
	}

	private _renderOptions(options: readonly INewSessionPromptOption[]): void {
		const store = new DisposableStore();
		consoleObservableLogger.debug(`_renderOptions(options=${options}): store → ${store}`);
		this._renderDisposables.value = store;
		const buttons: IPromptOptionButton[] = [];
		for (const option of options) {
			consoleObservableLogger.debug(`>>> Entering _renderOptions(options=${options})`);
			const fullTitle = getFullTitle(option);
			const ariaLabel = localize('newSessionPromptOptions.optionAriaLabel', "{0}: {1}", fullTitle, option.description);
			const button = store.add(new Button(this._optionsContainer, {
				...promptOptionButtonStyles,
				ariaLabel,
			}));
			const hoverContent = new MarkdownString()
				.appendMarkdown('**')
				.appendText(fullTitle)
				.appendMarkdown('**\n\n')
				.appendText(option.description);
			store.add(this._hoverService.setupDelayedHover(button.element, {
				content: hoverContent,
				style: HoverStyle.Pointer,
				position: { hoverPosition: HoverPosition.BELOW },
			}));
			button.element.classList.add('new-session-prompt-option');
			consoleObservableLogger.debug(`_renderOptions(options=${options}): fullTitle → ${fullTitle}`);
			consoleObservableLogger.debug(`_renderOptions(options=${options}): ariaLabel → ${ariaLabel}`);
			consoleObservableLogger.debug(`_renderOptions(options=${options}): button → ${button}`);
			consoleObservableLogger.debug(`_renderOptions(options=${options}): hoverContent → ${hoverContent}`);
			consoleObservableLogger.debug(`_renderOptions(options=${options}): button.checked → ${button.checked}`);
			button.checked = false;
			button.element.classList.toggle('has-title-detail', !!option.titleDetail);
			if (option.icon) {
				const icon = dom.append(button.element, renderIcon(option.icon));
				consoleObservableLogger.debug(`_renderOptions(options=${options}): icon → ${icon}`);
				icon.classList.add('new-session-prompt-option-icon');
				icon.ariaHidden = 'true';
				consoleObservableLogger.debug(`_renderOptions(options=${options}): icon.ariaHidden → ${icon.ariaHidden}`);
				if (option.icon.color) {
					icon.style.color = asCssVariable(option.icon.color.id);
				}
			} else {
				button.element.classList.add('no-icon');
			}
			const title = dom.append(button.element, dom.$('.new-session-prompt-option-title'));
			consoleObservableLogger.debug(`_renderOptions(options=${options}): title → ${title}`);
			dom.append(title, dom.$('.new-session-prompt-option-title-label')).textContent = option.title;
			if (option.titleDetail) {
				dom.append(title, dom.$('.new-session-prompt-option-title-detail')).textContent = option.titleDetail;
				const actionIcon = dom.append(title, renderIcon(Codicon.arrowRight));
				consoleObservableLogger.debug(`_renderOptions(options=${options}): actionIcon → ${actionIcon}`);
				actionIcon.classList.add('new-session-prompt-option-action-icon');
				actionIcon.ariaHidden = 'true';
				consoleObservableLogger.debug(`_renderOptions(options=${options}): actionIcon.ariaHidden → ${actionIcon.ariaHidden}`);
			}
			dom.append(button.element, dom.$('.new-session-prompt-option-description')).textContent = option.description;
			store.add(button.onDidClick(() => {
				void this._select(option);
			}));
			buttons.push({ option, button });
		}
		this._buttons = buttons;
		this._updateButtons();
	}

	private async _select(option: INewSessionPromptOption): Promise<void> {
		const selectedOption = this._buttons.find(candidate => candidate.option.id === this._selectedOptionId)?.option;
		consoleObservableLogger.debug(`_select(option=${option}): selectedOption → ${selectedOption}`);
		const canSelect = !this._selecting && (this._inputValue.length === 0 || matchesGeneratedPrompt(selectedOption, this._inputValue));
		consoleObservableLogger.debug(`_select(option=${option}): canSelect → ${canSelect}`);
		if (!canSelect || (selectedOption?.id === option.id && matchesGeneratedPrompt(option, this._inputValue))) {
			consoleObservableLogger.debug(`>>> Entering _select(option=${option})`);
			consoleObservableLogger.debug(`>>> Entering matchesGeneratedPrompt(option=${option},value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting matchesGeneratedPrompt(option=${option},value=${value})`);
			return;
		}

		const previousSelectedOptionId = this._selectedOptionId;
		const expectedInput = this._inputValue;
		const animate = previousSelectedOptionId === undefined;
		this._selectedOptionId = option.id;
		this._selecting = true;
		consoleObservableLogger.debug(`_select(option=${option}): this._selectedOptionId → ${this._selectedOptionId}`);
		this._updateButtons();
		try {
			consoleObservableLogger.debug(`_select(option=${option}): this._selecting → ${this._selecting}`);
			if (!await this._options.selectOption(option, expectedInput, animate)) {
				this._selectedOptionId = previousSelectedOptionId;
			} else {
				this._options.onDidSelectOption(option);
			}
		} finally {
			this._selecting = false;
			this._updateButtons();
		}
	}

	private _updateButtons(): void {
		const selectedOption = this._buttons.find(candidate => candidate.option.id === this._selectedOptionId)?.option;
		consoleObservableLogger.debug(`_updateButtons(): selectedOption → ${selectedOption}`);
		consoleObservableLogger.debug('>>> Entering _updateButtons()');
		const enabled = !this._selecting && (this._inputValue.length === 0 || matchesGeneratedPrompt(selectedOption, this._inputValue));
		consoleObservableLogger.debug(`_updateButtons(): enabled → ${enabled}`);
		for (const { option, button } of this._buttons) {
			button.checked = option.id === this._selectedOptionId;
			button.element.classList.toggle('option-disabled', !enabled);
			button.element.setAttribute('aria-disabled', String(!enabled));
			button.element.tabIndex = 0;
			consoleObservableLogger.debug('<<< Exiting _updateButtons()');
		}
	}
}

function matchesGeneratedPrompt(option: INewSessionPromptOption | undefined, value: string): boolean {
	if (!option) {
		consoleObservableLogger.debug(`>>> Entering matchesGeneratedPrompt(option=${option},value=${value})`);
		return false;
	}
	if (value === option.prompt) {
	consoleObservableLogger.debug(`<<< Exiting matchesGeneratedPrompt(option=${option},value=${value})`);
		return true;
	}
	return !!option.placeholder && option.prompt.includes(option.placeholder) && value === option.prompt.replace(option.placeholder, '');
}

function getFullTitle(option: INewSessionPromptOption): string {
	consoleObservableLogger.debug(`>>> Entering getFullTitle(option=${option})`);
	consoleObservableLogger.debug(`<<< Exiting getFullTitle(option=${option})`);
	return option.titleDetail ? `${option.title} ${option.titleDetail}` : option.title;
}
