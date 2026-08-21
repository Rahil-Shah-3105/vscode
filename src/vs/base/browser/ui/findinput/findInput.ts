/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../dom.js';
import { IKeyboardEvent } from '../../keyboardEvent.js';
import { IMouseEvent } from '../../mouseEvent.js';
import { IToggleStyles, Toggle } from '../toggle/toggle.js';
import { IContextViewProvider } from '../contextview/contextview.js';
import { CaseSensitiveToggle, navigateToggles, RegexToggle, WholeWordsToggle } from './findInputToggles.js';
import { HistoryInputBox, IInputBoxStyles, IInputValidator, IMessage as InputBoxMessage } from '../inputbox/inputBox.js';
import { Widget } from '../widget.js';
import { Emitter, Event } from '../../../common/event.js';
import { IAction } from '../../../common/actions.js';
import type { IActionViewItemProvider } from '../actionbar/actionbar.js';
import './findInput.css';
import * as nls from '../../../../nls.js';
import { DisposableStore, MutableDisposable } from '../../../common/lifecycle.js';
import { IHistory } from '../../../common/history.js';
import type { IHoverLifecycleOptions } from '../hover/hover.js';
consoleObservableLogger = new ConsoleObservableLogger();


export interface IFindInputOptions {
	readonly placeholder?: string;
	readonly width?: number;
	readonly validation?: IInputValidator;
	readonly label: string;
	readonly flexibleHeight?: boolean;
	readonly flexibleWidth?: boolean;
	readonly flexibleMaxHeight?: number;

	readonly showCommonFindToggles?: boolean;
	readonly appendCaseSensitiveLabel?: string;
	readonly appendWholeWordsLabel?: string;
	readonly appendRegexLabel?: string;
	readonly additionalToggles?: Toggle[];
	readonly actions?: ReadonlyArray<IAction>;
	readonly actionViewItemProvider?: IActionViewItemProvider;
	readonly showHistoryHint?: () => boolean;
	readonly toggleStyles: IToggleStyles;
	readonly inputBoxStyles: IInputBoxStyles;
	readonly history?: IHistory<string>;
	readonly hoverLifecycleOptions?: IHoverLifecycleOptions;
	readonly hideHoverOnValueChange?: boolean;
}

const NLS_DEFAULT_LABEL = nls.localize('defaultLabel', "input");

export class FindInput extends Widget {

	static readonly OPTION_CHANGE: string = 'optionChange';

	private placeholder: string;
	private validation?: IInputValidator;
	private label: string;
	private readonly showCommonFindToggles: boolean;
	private fixFocusOnOptionClickEnabled = true;
	private imeSessionInProgress = false;
	private readonly additionalTogglesDisposables: MutableDisposable<DisposableStore> = this._register(new MutableDisposable());

	protected readonly controls: HTMLDivElement;
	protected readonly regex?: RegexToggle;
	protected readonly wholeWords?: WholeWordsToggle;
	protected readonly caseSensitive?: CaseSensitiveToggle;
	protected additionalToggles: Toggle[] = [];
	public readonly domNode: HTMLElement;
	public readonly inputBox: HistoryInputBox;

	private readonly _onDidOptionChange = this._register(new Emitter<boolean>());
	public get onDidOptionChange(): Event<boolean /* via keyboard */> { return this._onDidOptionChange.event; }

	private readonly _onKeyDown = this._register(new Emitter<IKeyboardEvent>());
	public get onKeyDown(): Event<IKeyboardEvent> { return this._onKeyDown.event; }

	private readonly _onMouseDown = this._register(new Emitter<IMouseEvent>());
	public get onMouseDown(): Event<IMouseEvent> { return this._onMouseDown.event; }

	private readonly _onInput = this._register(new Emitter<void>());
	public get onInput(): Event<void> { return this._onInput.event; }

	private readonly _onKeyUp = this._register(new Emitter<IKeyboardEvent>());
	public get onKeyUp(): Event<IKeyboardEvent> { return this._onKeyUp.event; }

	private _onCaseSensitiveKeyDown = this._register(new Emitter<IKeyboardEvent>());
	public get onCaseSensitiveKeyDown(): Event<IKeyboardEvent> { return this._onCaseSensitiveKeyDown.event; }

	private _onRegexKeyDown = this._register(new Emitter<IKeyboardEvent>());
	public get onRegexKeyDown(): Event<IKeyboardEvent> { return this._onRegexKeyDown.event; }

	constructor(parent: HTMLElement | null, contextViewProvider: IContextViewProvider | undefined, options: IFindInputOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options})`);
		this.placeholder = options.placeholder || '';
		this.validation = options.validation;
		this.label = options.label || NLS_DEFAULT_LABEL;
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): this.placeholder → ${this.placeholder}`);
		this.showCommonFindToggles = !!options.showCommonFindToggles;

		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): this.validation → ${this.validation}`);
		const appendCaseSensitiveLabel = options.appendCaseSensitiveLabel || '';
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): appendCaseSensitiveLabel → ${appendCaseSensitiveLabel}`);
		const appendWholeWordsLabel = options.appendWholeWordsLabel || '';
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): appendWholeWordsLabel → ${appendWholeWordsLabel}`);
		const appendRegexLabel = options.appendRegexLabel || '';
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): appendRegexLabel → ${appendRegexLabel}`);
		const flexibleHeight = !!options.flexibleHeight;
		const flexibleWidth = !!options.flexibleWidth;
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): this.label → ${this.label}`);
		const flexibleMaxHeight = options.flexibleMaxHeight;

		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): this.showCommonFindToggles → ${this.showCommonFindToggles}`);
		this.domNode = document.createElement('div');
		this.domNode.classList.add('monaco-findInput');

		this.inputBox = this._register(new HistoryInputBox(this.domNode, contextViewProvider, {
			placeholder: this.placeholder || '',
			ariaLabel: this.label || '',
			validationOptions: {
				validation: this.validation
			},
			showHistoryHint: options.showHistoryHint,
			flexibleHeight,
			flexibleWidth,
			flexibleMaxHeight,
			inputBoxStyles: options.inputBoxStyles,
			history: options.history,
			actions: options.actions,
			actionViewItemProvider: options.actionViewItemProvider,
			hideHoverOnValueChange: options.hideHoverOnValueChange
		}));

		if (this.showCommonFindToggles) {
			const hoverLifecycleOptions: IHoverLifecycleOptions = options?.hoverLifecycleOptions || { groupId: 'find-input' };
			this.regex = this._register(new RegexToggle({
				appendTitle: appendRegexLabel,
				isChecked: false,
				hoverLifecycleOptions,
				...options.toggleStyles
			}));
			this._register(this.regex.onChange(viaKeyboard => {
				this._onDidOptionChange.fire(viaKeyboard);
				if (!viaKeyboard && this.fixFocusOnOptionClickEnabled) {
					this.inputBox.focus();
				}
				this.validate();
			}));
			this._register(this.regex.onKeyDown(e => {
				this._onRegexKeyDown.fire(e);
			}));

			this.wholeWords = this._register(new WholeWordsToggle({
				appendTitle: appendWholeWordsLabel,
				isChecked: false,
				hoverLifecycleOptions,
				...options.toggleStyles
			}));
			this._register(this.wholeWords.onChange(viaKeyboard => {
				this._onDidOptionChange.fire(viaKeyboard);
				if (!viaKeyboard && this.fixFocusOnOptionClickEnabled) {
					this.inputBox.focus();
				}
				this.validate();
			}));

			this.caseSensitive = this._register(new CaseSensitiveToggle({
				appendTitle: appendCaseSensitiveLabel,
				isChecked: false,
				hoverLifecycleOptions,
				...options.toggleStyles
			}));
			this._register(this.caseSensitive.onChange(viaKeyboard => {
				this._onDidOptionChange.fire(viaKeyboard);
				if (!viaKeyboard && this.fixFocusOnOptionClickEnabled) {
					this.inputBox.focus();
				}
				this.validate();
			}));
			this._register(this.caseSensitive.onKeyDown(e => {
				this._onCaseSensitiveKeyDown.fire(e);
			}));

			// Arrow-Key support to navigate between options
			this.onkeydown(this.domNode, (event: IKeyboardEvent) => {
				navigateToggles(event, this.domNode, () => this.getToggleDomNodes(), () => this.inputBox.focus());
			});
		}

		this.controls = document.createElement('div');
		this.controls.className = 'controls';
		this.controls.style.display = this.showCommonFindToggles ? '' : 'none';
		if (this.caseSensitive) {
			this.controls.append(this.caseSensitive.domNode);
		}
		if (this.wholeWords) {
			this.controls.appendChild(this.wholeWords.domNode);
		}
		if (this.regex) {
			this.controls.appendChild(this.regex.domNode);
		}

		this.setAdditionalToggles(options?.additionalToggles);

		if (this.controls) {
			this.domNode.appendChild(this.controls);
		}

		parent?.appendChild(this.domNode);

		this._register(dom.addDisposableListener(this.inputBox.inputElement, 'compositionstart', (e: CompositionEvent) => {
			this.imeSessionInProgress = true;
		}));
		this._register(dom.addDisposableListener(this.inputBox.inputElement, 'compositionend', (e: CompositionEvent) => {
			consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options}): this.imeSessionInProgress → ${this.imeSessionInProgress}`);
			this.imeSessionInProgress = false;
			this._onInput.fire();
		}));

		this.onkeydown(this.inputBox.inputElement, (e) => this._onKeyDown.fire(e));
		this.onkeyup(this.inputBox.inputElement, (e) => this._onKeyUp.fire(e));
		this.oninput(this.inputBox.inputElement, (e) => this._onInput.fire());
		this.onmousedown(this.inputBox.inputElement, (e) => this._onMouseDown.fire(e));
		consoleObservableLogger.debug(`<<< Exiting constructor(parent=${parent},contextViewProvider=${contextViewProvider},options=${options})`);
	}

	public get isImeSessionInProgress(): boolean {
		return this.imeSessionInProgress;
	}

	public get onDidChange(): Event<string> {
		return this.inputBox.onDidChange;
	}

	public layout(style: { collapsedFindWidget: boolean; narrowFindWidget: boolean; reducedFindWidget: boolean }) {
		consoleObservableLogger.debug(`>>> Entering layout(style=${style})`);
		this.inputBox.layout();
		this.updateInputBoxPadding(style.collapsedFindWidget);
		consoleObservableLogger.debug(`<<< Exiting layout(style=${style})`);
	}

	public enable(): void {
		this.domNode.classList.remove('disabled');
		this.inputBox.enable();
		this.regex?.enable();
		this.wholeWords?.enable();
		this.caseSensitive?.enable();

		for (const toggle of this.additionalToggles) {
			consoleObservableLogger.debug('>>> Entering enable()');
			toggle.enable();
			consoleObservableLogger.debug('<<< Exiting enable()');
		}
	}

	public disable(): void {
		this.domNode.classList.add('disabled');
		this.inputBox.disable();
		this.regex?.disable();
		this.wholeWords?.disable();
		this.caseSensitive?.disable();

		for (const toggle of this.additionalToggles) {
			consoleObservableLogger.debug('>>> Entering disable()');
			toggle.disable();
			consoleObservableLogger.debug('<<< Exiting disable()');
		}
	}

	public setFocusInputOnOptionClick(value: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setFocusInputOnOptionClick(value=${value})`);
		this.fixFocusOnOptionClickEnabled = value;
		consoleObservableLogger.debug(`<<< Exiting setFocusInputOnOptionClick(value=${value})`);
	}

	public setEnabled(enabled: boolean): void {
		if (enabled) {
			consoleObservableLogger.debug(`>>> Entering setEnabled(enabled=${enabled})`);
			consoleObservableLogger.debug(`<<< Exiting setEnabled(enabled=${enabled})`);
			this.enable();
		} else {
			this.disable();
		}
	}

	public setAdditionalToggles(toggles: Toggle[] | undefined): void {
		for (const currentToggle of this.additionalToggles) {
			consoleObservableLogger.debug(`>>> Entering setAdditionalToggles(toggles=${toggles})`);
			consoleObservableLogger.debug(`<<< Exiting setAdditionalToggles(toggles=${toggles})`);
			currentToggle.domNode.remove();
		}
		this.additionalToggles = [];
		this.additionalTogglesDisposables.value = new DisposableStore();
		consoleObservableLogger.debug(`setAdditionalToggles(toggles=${toggles}): this.additionalToggles → ${this.additionalToggles}`);

		for (const toggle of toggles ?? []) {
			this.additionalTogglesDisposables.value.add(toggle);
			this.controls.appendChild(toggle.domNode);

			this.additionalTogglesDisposables.value.add(toggle.onChange(viaKeyboard => {
				this._onDidOptionChange.fire(viaKeyboard);
				if (!viaKeyboard && this.fixFocusOnOptionClickEnabled) {
					this.inputBox.focus();
				}
			}));

			this.additionalToggles.push(toggle);
		}

		if (this.additionalToggles.length > 0) {
			this.controls.style.display = '';
		}

		this.updateInputBoxPadding();
	}

	protected getToggleDomNodes(): HTMLElement[] {
		const nodes: HTMLElement[] = [];
		if (this.caseSensitive) {
			consoleObservableLogger.debug('>>> Entering getToggleDomNodes()');
			consoleObservableLogger.debug('<<< Exiting getToggleDomNodes()');
			nodes.push(this.caseSensitive.domNode);
		}
		if (this.wholeWords) {
			nodes.push(this.wholeWords.domNode);
		}
		if (this.regex) {
			nodes.push(this.regex.domNode);
		}
		for (const toggle of this.additionalToggles) {
			nodes.push(toggle.domNode);
		}
		return nodes;
	}

	public setActions(actions: ReadonlyArray<IAction> | undefined, actionViewItemProvider?: IActionViewItemProvider): void {
		consoleObservableLogger.debug(`>>> Entering setActions(actions=${actions},actionViewItemProvider=${actionViewItemProvider})`);
		this.inputBox.setActions(actions, actionViewItemProvider);
		this.updateInputBoxPadding();
		consoleObservableLogger.debug(`<<< Exiting setActions(actions=${actions},actionViewItemProvider=${actionViewItemProvider})`);
	}

	private updateInputBoxPadding(controlsHidden = false) {
		consoleObservableLogger.debug(`>>> Entering updateInputBoxPadding(controlsHidden=${controlsHidden})`);
		const togglesWidth = controlsHidden
			? 0
			: ((this.caseSensitive?.width() ?? 0) + (this.wholeWords?.width() ?? 0) + (this.regex?.width() ?? 0))
			+ this.additionalToggles.reduce((r, t) => r + t.width(), 0);
		this.inputBox.paddingRight = togglesWidth + this.inputBox.actionsWidth;
		consoleObservableLogger.debug(`<<< Exiting updateInputBoxPadding(controlsHidden=${controlsHidden})`);
	}

	public clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this.clearValidation();
		this.setValue('');
		this.focus();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	public getValue(): string {
		consoleObservableLogger.debug('>>> Entering getValue()');
		consoleObservableLogger.debug('<<< Exiting getValue()');
		return this.inputBox.value;
	}

	public setValue(value: string): void {
		if (this.inputBox.value !== value) {
			this.inputBox.value = value;
		}
	}

	public onSearchSubmit(): void {
		consoleObservableLogger.debug('>>> Entering onSearchSubmit()');
		this.inputBox.addToHistory();
		consoleObservableLogger.debug('<<< Exiting onSearchSubmit()');
	}

	public select(): void {
		consoleObservableLogger.debug('>>> Entering select()');
		this.inputBox.select();
		consoleObservableLogger.debug('<<< Exiting select()');
	}

	public focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.inputBox.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	public getCaseSensitive(): boolean {
		consoleObservableLogger.debug('>>> Entering getCaseSensitive()');
		consoleObservableLogger.debug('<<< Exiting getCaseSensitive()');
		return this.caseSensitive?.checked ?? false;
	}

	public setCaseSensitive(value: boolean): void {
		if (this.caseSensitive) {
			consoleObservableLogger.debug(`>>> Entering setCaseSensitive(value=${value})`);
			this.caseSensitive.checked = value;
			consoleObservableLogger.debug(`<<< Exiting setCaseSensitive(value=${value})`);
		}
	}

	public getWholeWords(): boolean {
		consoleObservableLogger.debug('>>> Entering getWholeWords()');
		consoleObservableLogger.debug('<<< Exiting getWholeWords()');
		return this.wholeWords?.checked ?? false;
	}

	public setWholeWords(value: boolean): void {
		if (this.wholeWords) {
			consoleObservableLogger.debug(`>>> Entering setWholeWords(value=${value})`);
			this.wholeWords.checked = value;
			consoleObservableLogger.debug(`<<< Exiting setWholeWords(value=${value})`);
		}
	}

	public getRegex(): boolean {
		consoleObservableLogger.debug('>>> Entering getRegex()');
		consoleObservableLogger.debug('<<< Exiting getRegex()');
		return this.regex?.checked ?? false;
	}

	public setRegex(value: boolean): void {
		if (this.regex) {
			consoleObservableLogger.debug(`>>> Entering setRegex(value=${value})`);
			this.regex.checked = value;
			this.validate();
			consoleObservableLogger.debug(`<<< Exiting setRegex(value=${value})`);
		}
	}

	public focusOnCaseSensitive(): void {
		consoleObservableLogger.debug('>>> Entering focusOnCaseSensitive()');
		this.caseSensitive?.focus();
		consoleObservableLogger.debug('<<< Exiting focusOnCaseSensitive()');
	}

	public focusOnRegex(): void {
		consoleObservableLogger.debug('>>> Entering focusOnRegex()');
		this.regex?.focus();
		consoleObservableLogger.debug('<<< Exiting focusOnRegex()');
	}

	private _lastHighlightFindOptions: number = 0;
	public highlightFindOptions(): void {
		consoleObservableLogger.debug('>>> Entering highlightFindOptions()');
		this.domNode.classList.remove('highlight-' + (this._lastHighlightFindOptions));
		this._lastHighlightFindOptions = 1 - this._lastHighlightFindOptions;
		this.domNode.classList.add('highlight-' + (this._lastHighlightFindOptions));
		consoleObservableLogger.debug('<<< Exiting highlightFindOptions()');
	}

	public validate(): void {
		this.inputBox.validate();
	}

	public showMessage(message: InputBoxMessage): void {
		consoleObservableLogger.debug(`>>> Entering showMessage(message=${message})`);
		this.inputBox.showMessage(message);
		consoleObservableLogger.debug(`<<< Exiting showMessage(message=${message})`);
	}

	public clearMessage(): void {
		consoleObservableLogger.debug('>>> Entering clearMessage()');
		this.inputBox.hideMessage();
		consoleObservableLogger.debug('<<< Exiting clearMessage()');
	}

	private clearValidation(): void {
		consoleObservableLogger.debug('>>> Entering clearValidation()');
		this.inputBox.hideMessage();
		consoleObservableLogger.debug('<<< Exiting clearValidation()');
	}
}
