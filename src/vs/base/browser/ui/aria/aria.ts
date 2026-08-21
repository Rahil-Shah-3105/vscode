/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../dom.js';
import './aria.css';
consoleObservableLogger = new ConsoleObservableLogger();

// Use a max length since we are inserting the whole msg in the DOM and that can cause browsers to freeze for long messages #94233
const MAX_MESSAGE_LENGTH = 20000;
let ariaContainer: HTMLElement;
let alertContainer: HTMLElement;
let alertContainer2: HTMLElement;
let statusContainer: HTMLElement;
let statusContainer2: HTMLElement;
export function setARIAContainer(parent: HTMLElement) {
	consoleObservableLogger.debug(`>>> Entering setARIAContainer(parent=${parent})`);
	ariaContainer = document.createElement('div');
	ariaContainer.className = 'monaco-aria-container';

	const createAlertContainer = () => {
		consoleObservableLogger.debug('>>> Entering createAlertContainer()');
		const element = document.createElement('div');
		consoleObservableLogger.debug(`setARIAContainer(parent=${parent}): ariaContainer.className → ${ariaContainer.className}`);
		element.className = 'monaco-alert';
		consoleObservableLogger.debug(`createAlertContainer(): element → ${element}`);
		consoleObservableLogger.debug(`createAlertContainer(): element.className → ${element.className}`);
		element.setAttribute('role', 'alert');
		element.setAttribute('aria-atomic', 'true');
		consoleObservableLogger.debug(`setARIAContainer(parent=${parent}): element.className → ${element.className}`);
		ariaContainer.appendChild(element);
		consoleObservableLogger.debug('<<< Exiting createAlertContainer()');
		return element;
	};
	alertContainer = createAlertContainer();
	alertContainer2 = createAlertContainer();

	const createStatusContainer = () => {
		consoleObservableLogger.debug('>>> Entering createStatusContainer()');
		const element = document.createElement('div');
		element.className = 'monaco-status';
		consoleObservableLogger.debug(`createStatusContainer(): element → ${element}`);
		consoleObservableLogger.debug(`createStatusContainer(): element.className → ${element.className}`);
		element.setAttribute('aria-live', 'polite');
		element.setAttribute('aria-atomic', 'true');
		ariaContainer.appendChild(element);
		consoleObservableLogger.debug('<<< Exiting createStatusContainer()');
		return element;
	};
	statusContainer = createStatusContainer();
	statusContainer2 = createStatusContainer();

	parent.appendChild(ariaContainer);
	consoleObservableLogger.debug(`<<< Exiting setARIAContainer(parent=${parent})`);
}
/**
 * Given the provided message, will make sure that it is read as alert to screen readers.
 */
export function alert(msg: string): void {
	if (!ariaContainer) {
		consoleObservableLogger.debug(`>>> Entering alert(msg=${msg})`);
		consoleObservableLogger.debug(`<<< Exiting alert(msg=${msg})`);
		return;
	}

	// Use alternate containers such that duplicated messages get read out by screen readers #99466
	if (alertContainer.textContent !== msg) {
		dom.clearNode(alertContainer2);
		insertMessage(alertContainer, msg);
	} else {
		dom.clearNode(alertContainer);
		insertMessage(alertContainer2, msg);
	}
}

/**
 * Given the provided message, will make sure that it is read as status to screen readers.
 */
export function status(msg: string): void {
	if (!ariaContainer) {
		consoleObservableLogger.debug(`>>> Entering status(msg=${msg})`);
		consoleObservableLogger.debug(`<<< Exiting status(msg=${msg})`);
		return;
	}

	if (statusContainer.textContent !== msg) {
		dom.clearNode(statusContainer2);
		insertMessage(statusContainer, msg);
	} else {
		dom.clearNode(statusContainer);
		insertMessage(statusContainer2, msg);
	}
}

function insertMessage(target: HTMLElement, msg: string): void {
	dom.clearNode(target);
	if (msg.length > MAX_MESSAGE_LENGTH) {
		consoleObservableLogger.debug(`>>> Entering insertMessage(target=${target},msg=${msg})`);
		consoleObservableLogger.debug(`<<< Exiting insertMessage(target=${target},msg=${msg})`);
		msg = msg.substr(0, MAX_MESSAGE_LENGTH);
	}
	target.textContent = msg;
	consoleObservableLogger.debug(`insertMessage(target=${target},msg=${msg}): msg → ${msg}`);
	consoleObservableLogger.debug(`insertMessage(target=${target},msg=${msg}): target.textContent → ${target.textContent}`);

	// See https://www.paciellogroup.com/blog/2012/06/html5-accessibility-chops-aria-rolealert-browser-support/
	target.style.visibility = 'hidden';
	target.style.visibility = 'visible';
}

// Copied from @types/react which original came from https://www.w3.org/TR/wai-aria-1.1/#role_definitions
export type AriaRole =
	| 'alert'
	| 'alertdialog'
	| 'application'
	| 'article'
	| 'banner'
	| 'button'
	| 'cell'
	| 'checkbox'
	| 'columnheader'
	| 'combobox'
	| 'complementary'
	| 'contentinfo'
	| 'definition'
	| 'dialog'
	| 'directory'
	| 'document'
	| 'feed'
	| 'figure'
	| 'form'
	| 'grid'
	| 'gridcell'
	| 'group'
	| 'heading'
	| 'img'
	| 'link'
	| 'list'
	| 'listbox'
	| 'listitem'
	| 'log'
	| 'main'
	| 'marquee'
	| 'math'
	| 'menu'
	| 'menubar'
	| 'menuitem'
	| 'menuitemcheckbox'
	| 'menuitemradio'
	| 'navigation'
	| 'none'
	| 'note'
	| 'option'
	| 'presentation'
	| 'progressbar'
	| 'radio'
	| 'radiogroup'
	| 'region'
	| 'row'
	| 'rowgroup'
	| 'rowheader'
	| 'scrollbar'
	| 'search'
	| 'searchbox'
	| 'separator'
	| 'slider'
	| 'spinbutton'
	| 'status'
	| 'switch'
	| 'tab'
	| 'table'
	| 'tablist'
	| 'tabpanel'
	| 'term'
	| 'textbox'
	| 'timer'
	| 'toolbar'
	| 'tooltip'
	| 'tree'
	| 'treegrid'
	| 'treeitem'
	| (string & {}) // Prevent type collapsing to `string`
	;
