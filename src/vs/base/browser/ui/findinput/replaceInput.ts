/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IKeyboardEvent } from '../../keyboardEvent.js';
import { IMouseEvent } from '../../mouseEvent.js';
import { IToggleStyles, Toggle } from '../toggle/toggle.js';
import { IContextViewProvider } from '../contextview/contextview.js';
import { IFindInputToggleOpts, navigateToggles } from './findInputToggles.js';
import { HistoryInputBox, IInputBoxStyles, IInputValidator, IMessage as InputBoxMessage } from '../inputbox/inputBox.js';
import { Widget } from '../widget.js';
import { Codicon } from '../../../common/codicons.js';
import { Emitter, Event } from '../../../common/event.js';
import './findInput.css';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IHistory } from '../../../common/history.js';
import { type IHoverLifecycleOptions } from '../hover/hover.js';


export interface IReplaceInputOptions {
	readonly placeholder?: string;
	readonly width?: number;
	readonly validation?: IInputValidator;
	readonly label: string;
	readonly flexibleHeight?: boolean;
	readonly flexibleWidth?: boolean;
	readonly flexibleMaxHeight?: number;
	readonly hoverLifecycleOptions?: IHoverLifecycleOptions;

	readonly appendPreserveCaseLabel?: string;
	readonly history?: IHistory<string>;
	readonly showHistoryHint?: () => boolean;
	readonly inputBoxStyles: IInputBoxStyles;
	readonly toggleStyles: IToggleStyles;
}

const NLS_DEFAULT_LABEL = nls.localize('defaultLabel', "input");
const NLS_PRESERVE_CASE_LABEL = nls.localize('label.preserveCaseToggle', "Preserve Case");

class PreserveCaseToggle extends Toggle {
	constructor(opts: IFindInputToggleOpts) {
		super({
			// TODO: does this need its own icon?
			icon: Codicon.preserveCase,
			title: NLS_PRESERVE_CASE_LABEL + opts.appendTitle,
			isChecked: opts.isChecked,
			hoverLifecycleOptions: opts.hoverLifecycleOptions,
			inputActiveOptionBorder: opts.inputActiveOptionBorder,
			inputActiveOptionForeground: opts.inputActiveOptionForeground,
			inputActiveOptionBackground: opts.inputActiveOptionBackground,
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(opts=${opts})`);
	}
}

export class ReplaceInput extends Widget {

	static readonly OPTION_CHANGE: string = 'optionChange';

	private contextViewProvider: IContextViewProvider | undefined;
	private placeholder: string;
	private validation?: IInputValidator;
	private label: string;
	private fixFocusOnOptionClickEnabled = true;

	private preserveCase: PreserveCaseToggle;
	private cachedOptionsWidth: number = 0;
	public domNode: HTMLElement;
	public inputBox: HistoryInputBox;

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

	private _onPreserveCaseKeyDown = this._register(new Emitter<IKeyboardEvent>());
	public get onPreserveCaseKeyDown(): Event<IKeyboardEvent> { return this._onPreserveCaseKeyDown.event; }

	constructor(parent: HTMLElement | null, contextViewProvider: IContextViewProvider | undefined, private readonly _showOptionButtons: boolean, options: IReplaceInputOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options})`);
		this.contextViewProvider = contextViewProvider;
		this.placeholder = options.placeholder || '';
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): this.contextViewProvider → ${this.contextViewProvider}`);
		this.validation = options.validation;
		this.label = options.label || NLS_DEFAULT_LABEL;

		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): this.placeholder → ${this.placeholder}`);
		const appendPreserveCaseLabel = options.appendPreserveCaseLabel || '';
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): appendPreserveCaseLabel → ${appendPreserveCaseLabel}`);
		const history = options.history || new Set([]);
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): history → ${history}`);
		const flexibleHeight = !!options.flexibleHeight;
		const flexibleWidth = !!options.flexibleWidth;
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): this.validation → ${this.validation}`);
		const flexibleMaxHeight = options.flexibleMaxHeight;

		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): this.label → ${this.label}`);
		this.domNode = document.createElement('div');
		this.domNode.classList.add('monaco-findInput');

		this.inputBox = this._register(new HistoryInputBox(this.domNode, this.contextViewProvider, {
			ariaLabel: this.label || '',
			placeholder: this.placeholder || '',
			validationOptions: {
				validation: this.validation
			},
			history,
			showHistoryHint: options.showHistoryHint,
			flexibleHeight,
			flexibleWidth,
			flexibleMaxHeight,
			inputBoxStyles: options.inputBoxStyles
		}));

		this.preserveCase = this._register(new PreserveCaseToggle({
			appendTitle: appendPreserveCaseLabel,
			isChecked: false,
			hoverLifecycleOptions: options.hoverLifecycleOptions,
			...options.toggleStyles
		}));
		this._register(this.preserveCase.onChange(viaKeyboard => {
			this._onDidOptionChange.fire(viaKeyboard);
			if (!viaKeyboard && this.fixFocusOnOptionClickEnabled) {
				this.inputBox.focus();
			}
			this.validate();
		}));
		this._register(this.preserveCase.onKeyDown(e => {
			this._onPreserveCaseKeyDown.fire(e);
		}));

		if (this._showOptionButtons) {
			this.cachedOptionsWidth = this.preserveCase.width();
		} else {
			this.cachedOptionsWidth = 0;
		}

		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): this.cachedOptionsWidth → ${this.cachedOptionsWidth}`);
		// Arrow-Key support to navigate between options
		const indexes = [this.preserveCase.domNode];
		this.onkeydown(this.domNode, (event: IKeyboardEvent) => {
			navigateToggles(event, this.domNode, () => indexes, () => this.inputBox.focus());
		});


		const controls = document.createElement('div');
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): controls → ${controls}`);
		controls.className = 'controls';
		controls.style.display = this._showOptionButtons ? 'block' : 'none';
		consoleObservableLogger.debug(`constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options}): controls.className → ${controls.className}`);
		controls.appendChild(this.preserveCase.domNode);

		this.domNode.appendChild(controls);

		parent?.appendChild(this.domNode);

		this.onkeydown(this.inputBox.inputElement, (e) => this._onKeyDown.fire(e));
		this.onkeyup(this.inputBox.inputElement, (e) => this._onKeyUp.fire(e));
		this.oninput(this.inputBox.inputElement, (e) => this._onInput.fire());
		this.onmousedown(this.inputBox.inputElement, (e) => this._onMouseDown.fire(e));
		consoleObservableLogger.debug(`<<< Exiting constructor(parent=${parent},contextViewProvider=${contextViewProvider},boolean=${boolean},options=${options})`);
	}

	public enable(): void {
		consoleObservableLogger.debug('>>> Entering enable()');
		this.domNode.classList.remove('disabled');
		this.inputBox.enable();
		this.preserveCase.enable();
		consoleObservableLogger.debug('<<< Exiting enable()');
	}

	public disable(): void {
		consoleObservableLogger.debug('>>> Entering disable()');
		this.domNode.classList.add('disabled');
		this.inputBox.disable();
		this.preserveCase.disable();
		consoleObservableLogger.debug('<<< Exiting disable()');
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

	protected applyStyles(): void {
	consoleObservableLogger.debug('>>> Entering applyStyles()');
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

	public getPreserveCase(): boolean {
		consoleObservableLogger.debug('>>> Entering getPreserveCase()');
		consoleObservableLogger.debug('<<< Exiting getPreserveCase()');
		return this.preserveCase.checked;
	}

	public setPreserveCase(value: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setPreserveCase(value=${value})`);
		this.preserveCase.checked = value;
		consoleObservableLogger.debug(`<<< Exiting setPreserveCase(value=${value})`);
	}

	public focusOnPreserve(): void {
		consoleObservableLogger.debug('>>> Entering focusOnPreserve()');
		this.preserveCase.focus();
		consoleObservableLogger.debug('<<< Exiting focusOnPreserve()');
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
		this.inputBox?.validate();
	}

	public showMessage(message: InputBoxMessage): void {
		consoleObservableLogger.debug(`>>> Entering showMessage(message=${message})`);
		this.inputBox?.showMessage(message);
		consoleObservableLogger.debug(`<<< Exiting showMessage(message=${message})`);
	}

	public clearMessage(): void {
		consoleObservableLogger.debug('>>> Entering clearMessage()');
		this.inputBox?.hideMessage();
		consoleObservableLogger.debug('<<< Exiting clearMessage()');
	}

	private clearValidation(): void {
		consoleObservableLogger.debug('>>> Entering clearValidation()');
		this.inputBox?.hideMessage();
		consoleObservableLogger.debug('<<< Exiting clearValidation()');
	}

	public set width(newWidth: number) {
		consoleObservableLogger.debug(`>>> Entering width(newWidth=${newWidth})`);
		this.inputBox.paddingRight = this.cachedOptionsWidth;
		this.domNode.style.width = newWidth + 'px';
		consoleObservableLogger.debug(`<<< Exiting width(newWidth=${newWidth})`);
	}
}
