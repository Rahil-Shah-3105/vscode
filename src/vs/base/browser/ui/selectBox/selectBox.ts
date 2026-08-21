/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../common/event.js';
import { IDisposable } from '../../../common/lifecycle.js';
import { isMacintosh } from '../../../common/platform.js';
import { MarkdownActionHandler } from '../../markdownRenderer.js';
import { IContextViewProvider } from '../contextview/contextview.js';
import { IListStyles, unthemedListStyles } from '../list/listWidget.js';
import { Widget } from '../widget.js';
import './selectBox.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { SelectBoxList } from './selectBoxCustom.js';
import { SelectBoxNative } from './selectBoxNative.js';



// Public SelectBox interface - Calls routed to appropriate select implementation class

export interface ISelectBoxDelegate extends IDisposable {

	// Public SelectBox Interface
	readonly onDidSelect: Event<ISelectData>;
	setOptions(options: ISelectOptionItem[], selected?: number): void;
	select(index: number): void;
	setAriaLabel(label: string): void;
	focus(): void;
	blur(): void;
	setFocusable(focus: boolean): void;
	setEnabled(enabled: boolean): void;

	// Delegated Widget interface
	render(container: HTMLElement): void;
}

export interface ISelectBoxOptions {
	useCustomDrawn?: boolean;
	ariaLabel?: string;
	ariaDescription?: string;
	minBottomMargin?: number;
	optionsAsChildren?: boolean;
}

// Utilize optionItem interface to capture all option parameters
export interface ISelectOptionItem {
	text: string;
	detail?: string;
	decoratorRight?: string;
	description?: string;
	descriptionIsMarkdown?: boolean;
	readonly descriptionMarkdownActionHandler?: MarkdownActionHandler;
	isDisabled?: boolean;
	isSeparator?: boolean;
}

export const SeparatorSelectOption: Readonly<ISelectOptionItem> = Object.freeze({
	text: '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
	isDisabled: true,
	isSeparator: true,
});

export interface ISelectBoxStyles extends IListStyles {
	readonly selectBackground: string | undefined;
	readonly selectListBackground: string | undefined;
	readonly selectForeground: string | undefined;
	readonly decoratorRightForeground: string | undefined;
	readonly selectBorder: string | undefined;
	readonly selectListBorder: string | undefined;
	readonly focusBorder: string | undefined;
}

export const unthemedSelectBoxStyles: ISelectBoxStyles = {
	...unthemedListStyles,
	selectBackground: '#3C3C3C',
	selectForeground: '#F0F0F0',
	selectBorder: '#3C3C3C',
	decoratorRightForeground: undefined,
	selectListBackground: undefined,
	selectListBorder: undefined,
	focusBorder: undefined,
};

export interface ISelectData {
	selected: string;
	index: number;
}

export class SelectBox extends Widget implements ISelectBoxDelegate {
	private selectBoxDelegate: ISelectBoxDelegate;

	constructor(options: ISelectOptionItem[], selected: number, contextViewProvider: IContextViewProvider, styles: ISelectBoxStyles, selectBoxOptions?: ISelectBoxOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},selected=${selected},contextViewProvider=${contextViewProvider},styles=${styles},selectBoxOptions=${selectBoxOptions})`);

		// Default to native SelectBox for OSX unless overridden
		if (isMacintosh && !selectBoxOptions?.useCustomDrawn) {
			this.selectBoxDelegate = new SelectBoxNative(options, selected, styles, selectBoxOptions);
		} else {
			this.selectBoxDelegate = new SelectBoxList(options, selected, contextViewProvider, styles, selectBoxOptions);
		}

		this._register(this.selectBoxDelegate);
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},selected=${selected},contextViewProvider=${contextViewProvider},styles=${styles},selectBoxOptions=${selectBoxOptions})`);
	}

	// Public SelectBox Methods - routed through delegate interface

	get onDidSelect(): Event<ISelectData> {
		return this.selectBoxDelegate.onDidSelect;
	}

	setOptions(options: ISelectOptionItem[], selected?: number): void {
		consoleObservableLogger.debug(`>>> Entering setOptions(options=${options},selected=${selected})`);
		this.selectBoxDelegate.setOptions(options, selected);
		consoleObservableLogger.debug(`<<< Exiting setOptions(options=${options},selected=${selected})`);
	}

	select(index: number): void {
		consoleObservableLogger.debug(`>>> Entering select(index=${index})`);
		this.selectBoxDelegate.select(index);
		consoleObservableLogger.debug(`<<< Exiting select(index=${index})`);
	}

	setAriaLabel(label: string): void {
		consoleObservableLogger.debug(`>>> Entering setAriaLabel(label=${label})`);
		this.selectBoxDelegate.setAriaLabel(label);
		consoleObservableLogger.debug(`<<< Exiting setAriaLabel(label=${label})`);
	}

	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.selectBoxDelegate.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	blur(): void {
		consoleObservableLogger.debug('>>> Entering blur()');
		this.selectBoxDelegate.blur();
		consoleObservableLogger.debug('<<< Exiting blur()');
	}

	setFocusable(focusable: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setFocusable(focusable=${focusable})`);
		this.selectBoxDelegate.setFocusable(focusable);
		consoleObservableLogger.debug(`<<< Exiting setFocusable(focusable=${focusable})`);
	}

	setEnabled(enabled: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setEnabled(enabled=${enabled})`);
		this.selectBoxDelegate.setEnabled(enabled);
		consoleObservableLogger.debug(`<<< Exiting setEnabled(enabled=${enabled})`);
	}

	render(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
		this.selectBoxDelegate.render(container);
		consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
	}
}
