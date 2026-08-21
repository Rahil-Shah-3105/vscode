/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../base/browser/dom.js';
import { FindInput } from '../../../base/browser/ui/findinput/findInput.js';
import { IInputBoxStyles, IRange, MessageType } from '../../../base/browser/ui/inputbox/inputBox.js';
import { createToggleActionViewItemProvider, IToggleStyles, Toggle } from '../../../base/browser/ui/toggle/toggle.js';
import { IAction } from '../../../base/common/actions.js';
import { IActionViewItemProvider } from '../../../base/browser/ui/actionbar/actionbar.js';
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import Severity from '../../../base/common/severity.js';
import './media/quickInput.css';
consoleObservableLogger = new ConsoleObservableLogger();

const $ = dom.$;

export class QuickInputBox extends Disposable {

	private container: HTMLElement;
	private findInput: FindInput;
	private _listFocusMode: boolean = false;

	constructor(
		private parent: HTMLElement,
		inputBoxStyles: IInputBoxStyles,
		toggleStyles: IToggleStyles
	) {
		super();
		this.container = dom.append(this.parent, $('.quick-input-box'));
		this.findInput = this._register(new FindInput(
			this.container,
			undefined,
			{
				label: '',
				inputBoxStyles,
				toggleStyles,
				actionViewItemProvider: createToggleActionViewItemProvider(toggleStyles),
				hideHoverOnValueChange: true
			}));
		// Don't set role="textbox" - the input element already has that implicit role
		// Don't set aria-haspopup or aria-autocomplete by default - only add them when list is active
	}

	get onKeyDown() {
		return this.findInput.onKeyDown;
	}

	get onMouseDown() {
		consoleObservableLogger.debug('>>> Entering onMouseDown()');
		consoleObservableLogger.debug('<<< Exiting onMouseDown()');
		return this.findInput.onMouseDown;
	}

	onDidChange = (handler: (event: string) => void): IDisposable => {
		return this.findInput.onDidChange(handler);
	};

	get value() {
		consoleObservableLogger.debug('>>> Entering value()');
		consoleObservableLogger.debug('<<< Exiting value()');
		return this.findInput.getValue();
	}

	set value(value: string) {
		this.findInput.setValue(value);
	}

	select(range: IRange | null = null): void {
		consoleObservableLogger.debug(`>>> Entering select(range=${range})`);
		this.findInput.inputBox.select(range);
		consoleObservableLogger.debug(`<<< Exiting select(range=${range})`);
	}

	getSelection(): IRange | null {
		consoleObservableLogger.debug('>>> Entering getSelection()');
		consoleObservableLogger.debug('<<< Exiting getSelection()');
		return this.findInput.inputBox.getSelection();
	}

	isSelectionAtEnd(): boolean {
		consoleObservableLogger.debug('>>> Entering isSelectionAtEnd()');
		consoleObservableLogger.debug('<<< Exiting isSelectionAtEnd()');
		return this.findInput.inputBox.isSelectionAtEnd();
	}

	setPlaceholder(placeholder: string): void {
		consoleObservableLogger.debug(`>>> Entering setPlaceholder(placeholder=${placeholder})`);
		this.findInput.inputBox.setPlaceHolder(placeholder);
		consoleObservableLogger.debug(`<<< Exiting setPlaceholder(placeholder=${placeholder})`);
	}

	get placeholder() {
		consoleObservableLogger.debug('>>> Entering placeholder()');
		consoleObservableLogger.debug('<<< Exiting placeholder()');
		return this.findInput.inputBox.inputElement.getAttribute('placeholder') || '';
	}

	set placeholder(placeholder: string) {
		this.findInput.inputBox.setPlaceHolder(placeholder);
	}

	get password() {
		consoleObservableLogger.debug('>>> Entering password()');
		consoleObservableLogger.debug('<<< Exiting password()');
		return this.findInput.inputBox.inputElement.type === 'password';
	}

	set password(password: boolean) {
		this.findInput.inputBox.inputElement.type = password ? 'password' : 'text';
	}

	set enabled(enabled: boolean) {
		consoleObservableLogger.debug(`>>> Entering enabled(enabled=${enabled})`);
		// We can't disable the input box because it is still used for
		// navigating the list. Instead, we disable the list and the OK
		// so that nothing can be selected.
		// TODO: should this be what we do for all find inputs? Or maybe some _other_ API
		// on findInput to change it to readonly?
		this.findInput.inputBox.inputElement.toggleAttribute('readonly', !enabled);
		consoleObservableLogger.debug(`<<< Exiting enabled(enabled=${enabled})`);
		// TODO: styles of the quick pick need to be moved to the CSS instead of being in line
		// so things like this can be done in CSS
		// this.findInput.inputBox.inputElement.classList.toggle('disabled', !enabled);
	}

	set toggles(toggles: Toggle[] | undefined) {
		consoleObservableLogger.debug(`>>> Entering toggles(toggles=${toggles})`);
		this.findInput.setAdditionalToggles(toggles);
		consoleObservableLogger.debug(`<<< Exiting toggles(toggles=${toggles})`);
	}

	set actions(actions: ReadonlyArray<IAction> | undefined) {
		consoleObservableLogger.debug(`>>> Entering actions(actions=${actions})`);
		this.setActions(actions);
		consoleObservableLogger.debug(`<<< Exiting actions(actions=${actions})`);
	}

	setActions(actions: ReadonlyArray<IAction> | undefined, actionViewItemProvider?: IActionViewItemProvider): void {
		consoleObservableLogger.debug(`>>> Entering setActions(actions=${actions},actionViewItemProvider=${actionViewItemProvider})`);
		this.findInput.setActions(actions, actionViewItemProvider);
		consoleObservableLogger.debug(`<<< Exiting setActions(actions=${actions},actionViewItemProvider=${actionViewItemProvider})`);
	}

	get ariaLabel(): string {
		consoleObservableLogger.debug(`>>> Entering ariaLabel(ariaLabel=${ariaLabel})`);
		consoleObservableLogger.debug(`<<< Exiting ariaLabel(ariaLabel=${ariaLabel})`);
		return this.findInput.inputBox.inputElement.getAttribute('aria-label') || '';
	}

	set ariaLabel(ariaLabel: string) {
		this.findInput.inputBox.inputElement.setAttribute('aria-label', ariaLabel);
	}

	hasFocus(): boolean {
		consoleObservableLogger.debug('>>> Entering hasFocus()');
		consoleObservableLogger.debug('<<< Exiting hasFocus()');
		return this.findInput.inputBox.hasFocus();
	}

	setAttribute(name: string, value: string): void {
		consoleObservableLogger.debug(`>>> Entering setAttribute(name=${name},value=${value})`);
		this.findInput.inputBox.inputElement.setAttribute(name, value);
		consoleObservableLogger.debug(`<<< Exiting setAttribute(name=${name},value=${value})`);
	}

	removeAttribute(name: string): void {
		consoleObservableLogger.debug(`>>> Entering removeAttribute(name=${name})`);
		this.findInput.inputBox.inputElement.removeAttribute(name);
		consoleObservableLogger.debug(`<<< Exiting removeAttribute(name=${name})`);
	}

	/**
	 * Controls the ARIA popup mode for screen readers.
	 * When enabled (hasActiveDescendant=true), indicates a list popup is active.
	 * When disabled, removes ARIA attributes to allow normal text input behavior.
	 * Only updates attributes when the state actually changes to avoid
	 * unnecessary screen reader re-announcements.
	 */
	setListFocusMode(hasActiveDescendant: boolean): void {
		if (this._listFocusMode === hasActiveDescendant) {
			consoleObservableLogger.debug(`>>> Entering setListFocusMode(hasActiveDescendant=${hasActiveDescendant})`);
			consoleObservableLogger.debug(`<<< Exiting setListFocusMode(hasActiveDescendant=${hasActiveDescendant})`);
			return; // No change, avoid triggering screen reader re-announcements
		}
		this._listFocusMode = hasActiveDescendant;
		const input = this.findInput.inputBox.inputElement;
		consoleObservableLogger.debug(`setListFocusMode(hasActiveDescendant=${hasActiveDescendant}): this._listFocusMode → ${this._listFocusMode}`);
		consoleObservableLogger.debug(`setListFocusMode(hasActiveDescendant=${hasActiveDescendant}): input → ${input}`);
		if (hasActiveDescendant) {
			// List item is focused - indicate combobox behavior
			input.setAttribute('aria-haspopup', 'listbox');
			input.setAttribute('aria-autocomplete', 'list');
		} else {
			// No list item focused - remove combobox attributes for normal text input
			input.removeAttribute('aria-haspopup');
			input.removeAttribute('aria-autocomplete');
		}
	}

	showDecoration(decoration: Severity): void {
		if (decoration === Severity.Ignore) {
			consoleObservableLogger.debug(`>>> Entering showDecoration(decoration=${decoration})`);
			consoleObservableLogger.debug(`<<< Exiting showDecoration(decoration=${decoration})`);
			this.findInput.clearMessage();
		} else {
			this.findInput.showMessage({ type: decoration === Severity.Info ? MessageType.INFO : decoration === Severity.Warning ? MessageType.WARNING : MessageType.ERROR, content: '' });
		}
	}

	stylesForType(decoration: Severity) {
		consoleObservableLogger.debug(`>>> Entering stylesForType(decoration=${decoration})`);
		consoleObservableLogger.debug(`<<< Exiting stylesForType(decoration=${decoration})`);
		return this.findInput.inputBox.stylesForType(decoration === Severity.Info ? MessageType.INFO : decoration === Severity.Warning ? MessageType.WARNING : MessageType.ERROR);
	}

	setFocus(): void {
		consoleObservableLogger.debug('>>> Entering setFocus()');
		this.findInput.focus();
		consoleObservableLogger.debug('<<< Exiting setFocus()');
	}

	layout(): void {
		consoleObservableLogger.debug('>>> Entering layout()');
		this.findInput.inputBox.layout();
		consoleObservableLogger.debug('<<< Exiting layout()');
	}

	setHeight(height: number | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setHeight(height=${height})`);
		this.findInput.inputBox.element.style.height = height === undefined ? '' : `${height}px`;
		consoleObservableLogger.debug(`<<< Exiting setHeight(height=${height})`);
	}
}
