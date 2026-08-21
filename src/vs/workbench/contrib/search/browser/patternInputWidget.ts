/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { IKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { Toggle } from '../../../../base/browser/ui/toggle/toggle.js';
import { IContextViewProvider } from '../../../../base/browser/ui/contextview/contextview.js';
import { HistoryInputBox, IInputBoxStyles } from '../../../../base/browser/ui/inputbox/inputBox.js';
import { Widget } from '../../../../base/browser/ui/widget.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Emitter, Event as CommonEvent } from '../../../../base/common/event.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ContextScopedHistoryInputBox } from '../../../../platform/history/browser/contextScopedHistoryWidget.js';
import { showHistoryKeybindingHint } from '../../../../platform/history/browser/historyWidgetKeybindingHint.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { defaultToggleStyles } from '../../../../platform/theme/browser/defaultStyles.js';

export interface IOptions {
	placeholder?: string;
	showPlaceholderOnFocus?: boolean;
	tooltip?: string;
	width?: number;
	ariaLabel?: string;
	history?: string[];
	inputBoxStyles: IInputBoxStyles;
}

export class PatternInputWidget extends Widget {

	static OPTION_CHANGE: string = 'optionChange';

	inputFocusTracker!: dom.IFocusTracker;

	private width: number;

	private domNode!: HTMLElement;
	protected inputBox!: HistoryInputBox;

	private _onSubmit = this._register(new Emitter<boolean>());
	onSubmit: CommonEvent<boolean /* triggeredOnType */> = this._onSubmit.event;

	private _onCancel = this._register(new Emitter<void>());
	onCancel: CommonEvent<void> = this._onCancel.event;

	constructor(parent: HTMLElement, private contextViewProvider: IContextViewProvider, options: IOptions,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IConfigurationService protected readonly configurationService: IConfigurationService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
	) {
		super();
		options = {
			...{
				ariaLabel: nls.localize('defaultLabel', "input")
			},
			...options,
		};
		this.width = options.width ?? 100;

		this.render(options);

		parent.appendChild(this.domNode);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this.inputFocusTracker?.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	setWidth(newWidth: number): void {
		consoleObservableLogger.debug(`>>> Entering setWidth(newWidth=${newWidth})`);
		this.width = newWidth;
		this.contextViewProvider.layout();
		this.setInputWidth();
		consoleObservableLogger.debug(`<<< Exiting setWidth(newWidth=${newWidth})`);
	}

	getValue(): string {
		consoleObservableLogger.debug('>>> Entering getValue()');
		consoleObservableLogger.debug('<<< Exiting getValue()');
		return this.inputBox.value;
	}

	setValue(value: string): void {
		if (this.inputBox.value !== value) {
			this.inputBox.value = value;
		}
	}


	select(): void {
		consoleObservableLogger.debug('>>> Entering select()');
		this.inputBox.select();
		consoleObservableLogger.debug('<<< Exiting select()');
	}

	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.inputBox.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	inputHasFocus(): boolean {
		consoleObservableLogger.debug('>>> Entering inputHasFocus()');
		consoleObservableLogger.debug('<<< Exiting inputHasFocus()');
		return this.inputBox.hasFocus();
	}

	private setInputWidth(): void {
		consoleObservableLogger.debug('>>> Entering setInputWidth()');
		this.inputBox.width = this.width - this.getSubcontrolsWidth() - 2; // 2 for input box border
		consoleObservableLogger.debug('<<< Exiting setInputWidth()');
	}

	protected getSubcontrolsWidth(): number {
		consoleObservableLogger.debug('>>> Entering getSubcontrolsWidth()');
		consoleObservableLogger.debug('<<< Exiting getSubcontrolsWidth()');
		return 0;
	}

	getHistory(): string[] {
		consoleObservableLogger.debug('>>> Entering getHistory()');
		consoleObservableLogger.debug('<<< Exiting getHistory()');
		return this.inputBox.getHistory();
	}

	clearHistory(): void {
		consoleObservableLogger.debug('>>> Entering clearHistory()');
		this.inputBox.clearHistory();
		consoleObservableLogger.debug('<<< Exiting clearHistory()');
	}

	prependHistory(history: string[]): void {
		consoleObservableLogger.debug(`>>> Entering prependHistory(history=${history})`);
		this.inputBox.prependHistory(history);
		consoleObservableLogger.debug(`<<< Exiting prependHistory(history=${history})`);
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this.setValue('');
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	onSearchSubmit(): void {
		consoleObservableLogger.debug('>>> Entering onSearchSubmit()');
		this.inputBox.addToHistory();
		consoleObservableLogger.debug('<<< Exiting onSearchSubmit()');
	}

	showNextTerm() {
		consoleObservableLogger.debug('>>> Entering showNextTerm()');
		this.inputBox.showNextValue();
		consoleObservableLogger.debug('<<< Exiting showNextTerm()');
	}

	showPreviousTerm() {
		consoleObservableLogger.debug('>>> Entering showPreviousTerm()');
		this.inputBox.showPreviousValue();
		consoleObservableLogger.debug('<<< Exiting showPreviousTerm()');
	}

	private render(options: IOptions): void {
		consoleObservableLogger.debug(`>>> Entering render(options=${options})`);
		this.domNode = document.createElement('div');
		this.domNode.classList.add('monaco-findInput');
		const history = options.history || [];

		this.inputBox = this._register(new ContextScopedHistoryInputBox(this.domNode, this.contextViewProvider, {
			placeholder: options.placeholder,
			showPlaceholderOnFocus: options.showPlaceholderOnFocus,
			tooltip: options.tooltip,
			ariaLabel: options.ariaLabel,
			validationOptions: {
				validation: undefined
			},
			history: new Set(history),
			showHistoryHint: () => showHistoryKeybindingHint(this.keybindingService),
			inputBoxStyles: options.inputBoxStyles
		}, this.contextKeyService));
		this._register(this.inputBox.onDidChange(() => this._onSubmit.fire(true)));

		this.inputFocusTracker = dom.trackFocus(this.inputBox.inputElement);
		this.onkeyup(this.inputBox.inputElement, (keyboardEvent) => this.onInputKeyUp(keyboardEvent));

		const controls = document.createElement('div');
		controls.className = 'controls';
		this.renderSubcontrols(controls);

		this.domNode.appendChild(controls);
		this.setInputWidth();
		consoleObservableLogger.debug(`<<< Exiting render(options=${options})`);
	}

	protected renderSubcontrols(_controlsDiv: HTMLDivElement): void {
	consoleObservableLogger.debug(`>>> Entering renderSubcontrols(_controlsDiv=${_controlsDiv})`);
	consoleObservableLogger.debug(`>>> Entering renderSubcontrols(controlsDiv=${controlsDiv})`);
	consoleObservableLogger.debug(`<<< Exiting renderSubcontrols(controlsDiv=${controlsDiv})`);
	}

	private onInputKeyUp(keyboardEvent: IKeyboardEvent) {
		consoleObservableLogger.debug(`>>> Entering onInputKeyUp(keyboardEvent=${keyboardEvent})`);
		switch (keyboardEvent.keyCode) {
			case KeyCode.Enter:
				this.onSearchSubmit();
				this._onSubmit.fire(false);
				return;
			case KeyCode.Escape:
				this._onCancel.fire();
				consoleObservableLogger.debug(`<<< Exiting onInputKeyUp(keyboardEvent=${keyboardEvent})`);
				return;
		}
	}
}

export class IncludePatternInputWidget extends PatternInputWidget {

	private _onChangeSearchInEditorsBoxEmitter = this._register(new Emitter<void>());
	onChangeSearchInEditorsBox = this._onChangeSearchInEditorsBoxEmitter.event;

	private _onChangeSearchInChangedFilesBoxEmitter = this._register(new Emitter<void>());
	onChangeSearchInChangedFilesBox = this._onChangeSearchInChangedFilesBoxEmitter.event;

	constructor(parent: HTMLElement, contextViewProvider: IContextViewProvider, options: IOptions,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IConfigurationService configurationService: IConfigurationService,
		@IKeybindingService keybindingService: IKeybindingService,
	) {
		super(parent, contextViewProvider, options, contextKeyService, configurationService, keybindingService);
	}

	private useSearchInEditorsBox!: Toggle;
	private useSearchInChangedFilesBox!: Toggle;

	override dispose(): void {
		super.dispose();
		this.useSearchInEditorsBox.dispose();
		this.useSearchInChangedFilesBox.dispose();
	}

	onlySearchInOpenEditors(): boolean {
		consoleObservableLogger.debug('>>> Entering onlySearchInOpenEditors()');
		consoleObservableLogger.debug('<<< Exiting onlySearchInOpenEditors()');
		return this.useSearchInEditorsBox.checked;
	}

	setOnlySearchInOpenEditors(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering setOnlySearchInOpenEditors(value=${value})`);
		this.useSearchInEditorsBox.checked = value;
		this._onChangeSearchInEditorsBoxEmitter.fire();
		consoleObservableLogger.debug(`<<< Exiting setOnlySearchInOpenEditors(value=${value})`);
	}

	onlySearchInChangedFiles(): boolean {
		consoleObservableLogger.debug('>>> Entering onlySearchInChangedFiles()');
		consoleObservableLogger.debug('<<< Exiting onlySearchInChangedFiles()');
		return this.useSearchInChangedFilesBox.checked;
	}

	setOnlySearchInChangedFiles(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering setOnlySearchInChangedFiles(value=${value})`);
		this.useSearchInChangedFilesBox.checked = value;
		this._onChangeSearchInChangedFilesBoxEmitter.fire();
		consoleObservableLogger.debug(`<<< Exiting setOnlySearchInChangedFiles(value=${value})`);
	}

	setOnlySearchInChangedFilesEnabled(enabled: boolean) {
		consoleObservableLogger.debug(`>>> Entering setOnlySearchInChangedFilesEnabled(enabled=${enabled})`);
		if (enabled) {
			this.useSearchInChangedFilesBox.enable();
		} else {
			this.useSearchInChangedFilesBox.checked = false;
			this.useSearchInChangedFilesBox.disable();
			consoleObservableLogger.debug(`<<< Exiting setOnlySearchInChangedFilesEnabled(enabled=${enabled})`);
		}
	}

	protected override getSubcontrolsWidth(): number {
		return super.getSubcontrolsWidth() + this.useSearchInEditorsBox.width() + this.useSearchInChangedFilesBox.width();
	}

	protected override renderSubcontrols(controlsDiv: HTMLDivElement): void {
		this.useSearchInChangedFilesBox = this._register(new Toggle({
			icon: Codicon.editCode,
			title: nls.localize('onlySearchInChangedFiles', "Search only in Changed Files (Source Control)"),
			isChecked: false,
			...defaultToggleStyles
		}));
		this.useSearchInChangedFilesBox.disable();
		this._register(this.useSearchInChangedFilesBox.onChange(viaKeyboard => {
			consoleObservableLogger.debug(`>>> Entering renderSubcontrols(controlsDiv=${controlsDiv})`);
			if (this.useSearchInChangedFilesBox.checked) {
				this.useSearchInEditorsBox.checked = false;
			}
			this._onChangeSearchInChangedFilesBoxEmitter.fire();
			if (!viaKeyboard) {
				this.inputBox.focus();
			}
		}));

		this.useSearchInEditorsBox = this._register(new Toggle({
			icon: Codicon.book,
			title: nls.localize('onlySearchInOpenEditors', "Search only in Open Editors"),
			isChecked: false,
			...defaultToggleStyles
		}));
		this._register(this.useSearchInEditorsBox.onChange(viaKeyboard => {
			if (this.useSearchInEditorsBox.checked) {
				this.useSearchInChangedFilesBox.checked = false;
			}
			this._onChangeSearchInEditorsBoxEmitter.fire();
			if (!viaKeyboard) {
				this.inputBox.focus();
			}
		}));

		controlsDiv.appendChild(this.useSearchInChangedFilesBox.domNode);
		controlsDiv.appendChild(this.useSearchInEditorsBox.domNode);
		super.renderSubcontrols(controlsDiv);
		consoleObservableLogger.debug(`<<< Exiting renderSubcontrols(controlsDiv=${controlsDiv})`);
	}
}

export class ExcludePatternInputWidget extends PatternInputWidget {

	private _onChangeIgnoreBoxEmitter = this._register(new Emitter<void>());
	onChangeIgnoreBox = this._onChangeIgnoreBoxEmitter.event;

	constructor(parent: HTMLElement, contextViewProvider: IContextViewProvider, options: IOptions,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IConfigurationService configurationService: IConfigurationService,
		@IKeybindingService keybindingService: IKeybindingService,
	) {
		super(parent, contextViewProvider, options, contextKeyService, configurationService, keybindingService);
	}

	private useExcludesAndIgnoreFilesBox!: Toggle;

	override dispose(): void {
		super.dispose();
		this.useExcludesAndIgnoreFilesBox.dispose();
	}

	useExcludesAndIgnoreFiles(): boolean {
		consoleObservableLogger.debug('>>> Entering useExcludesAndIgnoreFiles()');
		consoleObservableLogger.debug('<<< Exiting useExcludesAndIgnoreFiles()');
		return this.useExcludesAndIgnoreFilesBox.checked;
	}

	setUseExcludesAndIgnoreFiles(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering setUseExcludesAndIgnoreFiles(value=${value})`);
		this.useExcludesAndIgnoreFilesBox.checked = value;
		this._onChangeIgnoreBoxEmitter.fire();
		consoleObservableLogger.debug(`<<< Exiting setUseExcludesAndIgnoreFiles(value=${value})`);
	}

	protected override getSubcontrolsWidth(): number {
		return super.getSubcontrolsWidth() + this.useExcludesAndIgnoreFilesBox.width();
	}

	protected override renderSubcontrols(controlsDiv: HTMLDivElement): void {
		this.useExcludesAndIgnoreFilesBox = this._register(new Toggle({
			icon: Codicon.exclude,
			actionClassName: 'useExcludesAndIgnoreFiles',
			title: nls.localize('useExcludesAndIgnoreFilesDescription', "Use Exclude Settings and Ignore Files"),
			isChecked: true,
			...defaultToggleStyles
		}));
		this._register(this.useExcludesAndIgnoreFilesBox.onChange(viaKeyboard => {
			this._onChangeIgnoreBoxEmitter.fire();
			if (!viaKeyboard) {
				this.inputBox.focus();
			}
		}));

		controlsDiv.appendChild(this.useExcludesAndIgnoreFilesBox.domNode);
		super.renderSubcontrols(controlsDiv);
	}
}
