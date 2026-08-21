/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../dom.js';
import { EventType, Gesture } from '../../touch.js';
import { ISelectBoxDelegate, ISelectBoxOptions, ISelectBoxStyles, ISelectData, ISelectOptionItem } from './selectBox.js';
import * as arrays from '../../../common/arrays.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Emitter, Event } from '../../../common/event.js';
import { KeyCode } from '../../../common/keyCodes.js';
import { Disposable } from '../../../common/lifecycle.js';
import { isMacintosh } from '../../../common/platform.js';

export class SelectBoxNative extends Disposable implements ISelectBoxDelegate {

	private selectElement: HTMLSelectElement;
	private selectBoxOptions: ISelectBoxOptions;
	private options: ISelectOptionItem[];
	private selected = 0;
	private readonly _onDidSelect: Emitter<ISelectData>;
	private styles: ISelectBoxStyles;

	constructor(options: ISelectOptionItem[], selected: number, styles: ISelectBoxStyles, selectBoxOptions?: ISelectBoxOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},selected=${selected},styles=${styles},selectBoxOptions=${selectBoxOptions})`);
		this.selectBoxOptions = selectBoxOptions || Object.create(null);

		this.options = [];
		consoleObservableLogger.debug(`constructor(options=${options},selected=${selected},styles=${styles},selectBoxOptions=${selectBoxOptions}): this.options → ${this.options}`);

		this.selectElement = document.createElement('select');

		this.selectElement.className = 'monaco-select-box';

		if (typeof this.selectBoxOptions.ariaLabel === 'string') {
			this.selectElement.setAttribute('aria-label', this.selectBoxOptions.ariaLabel);
		}

		if (typeof this.selectBoxOptions.ariaDescription === 'string') {
			this.selectElement.setAttribute('aria-description', this.selectBoxOptions.ariaDescription);
		}

		this._onDidSelect = this._register(new Emitter<ISelectData>());

		this.styles = styles;

		consoleObservableLogger.debug(`constructor(options=${options},selected=${selected},styles=${styles},selectBoxOptions=${selectBoxOptions}): this.styles → ${this.styles}`);
		this.registerListeners();
		this.setOptions(options, selected);
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},selected=${selected},styles=${styles},selectBoxOptions=${selectBoxOptions})`);
	}

	private registerListeners() {
		consoleObservableLogger.debug('>>> Entering registerListeners()');
		this._register(Gesture.addTarget(this.selectElement));
		[EventType.Tap].forEach(eventType => {
			this._register(dom.addDisposableListener(this.selectElement, eventType, (e) => {
				this.selectElement.focus();
			}));
		});

		this._register(dom.addStandardDisposableListener(this.selectElement, 'click', (e) => {
			dom.EventHelper.stop(e, true);
		}));

		this._register(dom.addStandardDisposableListener(this.selectElement, 'change', (e) => {
			this.selectElement.title = e.target.value;
			this._onDidSelect.fire({
				index: e.target.selectedIndex,
				selected: e.target.value
			});
		}));

		this._register(dom.addStandardDisposableListener(this.selectElement, 'keydown', (e) => {
			let showSelect = false;
			consoleObservableLogger.debug(`registerListeners(): showSelect → ${showSelect}`);

			if (isMacintosh) {
				if (e.keyCode === KeyCode.DownArrow || e.keyCode === KeyCode.UpArrow || e.keyCode === KeyCode.Space) {
					showSelect = true;
				}
			} else {
				if (e.keyCode === KeyCode.DownArrow && e.altKey || e.keyCode === KeyCode.Space || e.keyCode === KeyCode.Enter) {
					showSelect = true;
				}
			}

			if (showSelect) {
				// Space, Enter, is used to expand select box, do not propagate it (prevent action bar action run)
				e.stopPropagation();
				consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));
	}

	public get onDidSelect(): Event<ISelectData> {
		return this._onDidSelect.event;
	}

	public setOptions(options: ISelectOptionItem[], selected?: number): void {

		if (!this.options || !arrays.equals(this.options, options)) {
			consoleObservableLogger.debug(`>>> Entering setOptions(options=${options},selected=${selected})`);
			this.options = options;
			this.selectElement.options.length = 0;
			consoleObservableLogger.debug(`setOptions(options=${options},selected=${selected}): this.options → ${this.options}`);

			this.options.forEach((option, index) => {
				this.selectElement.add(this.createOption(option.text, index, option.isDisabled, option.isSeparator));
			consoleObservableLogger.debug(`<<< Exiting setOptions(options=${options},selected=${selected})`);
			});

		}

		if (selected !== undefined) {
			this.select(selected);
		}
	}

	public select(index: number): void {
		if (this.options.length === 0) {
			consoleObservableLogger.debug(`>>> Entering select(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting select(index=${index})`);
			this.selected = 0;
		} else if (index >= 0 && index < this.options.length) {
			consoleObservableLogger.debug(`select(index=${index}): this.selected → ${this.selected}`);
			this.selected = index;
		} else if (index > this.options.length - 1) {
			// Adjust index to end of list
			// This could make client out of sync with the select
			this.select(this.options.length - 1);
		} else if (this.selected < 0) {
			this.selected = 0;
		}

		this.selectElement.selectedIndex = this.selected;
		if ((this.selected < this.options.length) && typeof this.options[this.selected].text === 'string') {
			this.selectElement.title = this.options[this.selected].text;
		} else {
			this.selectElement.title = '';
		}
	}

	public setAriaLabel(label: string): void {
		consoleObservableLogger.debug(`>>> Entering setAriaLabel(label=${label})`);
		this.selectBoxOptions.ariaLabel = label;
		this.selectElement.setAttribute('aria-label', label);
		consoleObservableLogger.debug(`<<< Exiting setAriaLabel(label=${label})`);
	}

	public focus(): void {
		if (this.selectElement) {
			consoleObservableLogger.debug('>>> Entering focus()');
			this.selectElement.tabIndex = 0;
			this.selectElement.focus();
			consoleObservableLogger.debug('<<< Exiting focus()');
		}
	}

	public blur(): void {
		if (this.selectElement) {
			consoleObservableLogger.debug('>>> Entering blur()');
			this.selectElement.tabIndex = -1;
			this.selectElement.blur();
			consoleObservableLogger.debug('<<< Exiting blur()');
		}
	}

	public setEnabled(enable: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setEnabled(enable=${enable})`);
		this.selectElement.disabled = !enable;
		consoleObservableLogger.debug(`<<< Exiting setEnabled(enable=${enable})`);
	}

	public setFocusable(focusable: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setFocusable(focusable=${focusable})`);
		this.selectElement.tabIndex = focusable ? 0 : -1;
		consoleObservableLogger.debug(`<<< Exiting setFocusable(focusable=${focusable})`);
	}

	public render(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
		container.classList.add('select-container');
		container.appendChild(this.selectElement);
		this.setOptions(this.options, this.selected);
		this.applyStyles();
		consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
	}

	public style(styles: ISelectBoxStyles): void {
		consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
		this.styles = styles;
		this.applyStyles();
	}

	public applyStyles(): void {

		// Style native select
		if (this.selectElement) {
			consoleObservableLogger.debug('>>> Entering applyStyles()');
			this.selectElement.style.backgroundColor = this.styles.selectBackground ?? '';
			this.selectElement.style.color = this.styles.selectForeground ?? '';
			consoleObservableLogger.debug('<<< Exiting applyStyles()');
			this.selectElement.style.borderColor = this.styles.selectBorder ?? '';
		}

	}

	private createOption(value: string, index: number, disabled?: boolean, isSeparator?: boolean): HTMLOptionElement {
		const option = document.createElement('option');
		consoleObservableLogger.debug(`createOption(value=${value},index=${index},disabled=${disabled},isSeparator=${isSeparator}): option → ${option}`);
		option.value = value;
		option.text = value;
		consoleObservableLogger.debug(`createOption(value=${value},index=${index},disabled=${disabled},isSeparator=${isSeparator}): option.value → ${option.value}`);
		consoleObservableLogger.debug(`createOption(value=${value},index=${index},disabled=${disabled},isSeparator=${isSeparator}): option.text → ${option.text}`);
		consoleObservableLogger.debug(`createOption(value=${value},index=${index},disabled=${disabled},isSeparator=${isSeparator}): option.disabled → ${option.disabled}`);
		option.disabled = !!disabled || !!isSeparator;

		if (isSeparator) {
			consoleObservableLogger.debug(`>>> Entering createOption(value=${value},index=${index},disabled=${disabled},isSeparator=${isSeparator})`);
			consoleObservableLogger.debug(`<<< Exiting createOption(value=${value},index=${index},disabled=${disabled},isSeparator=${isSeparator})`);
			option.setAttribute('role', 'separator');
		}

		return option;
	}
}
