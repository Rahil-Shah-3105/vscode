/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Codicon } from '../../../../../base/common/codicons.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';

/**
 * Wire up a collapsible toggle on a chevron+header+content triple.
 * Handles icon switching and display toggling.
 */
export function setupCollapsibleToggle(chevron: HTMLElement, header: HTMLElement, contentEl: HTMLElement, disposables: DisposableStore, initiallyCollapsed: boolean = false, scrollable?: { scanDomNode(): void }): void {
	let collapsed = initiallyCollapsed;
	consoleObservableLogger.debug(`setupCollapsibleToggle(chevron=${chevron},header=${header},contentEl=${contentEl},disposables=${disposables},initiallyCollapsed=${initiallyCollapsed},scrollable=${scrollable}): collapsed → ${collapsed}`);

	// Accessibility: make header keyboard-focusable and expose toggle semantics
	header.tabIndex = 0;
	consoleObservableLogger.debug(`setupCollapsibleToggle(chevron=${chevron},header=${header},contentEl=${contentEl},disposables=${disposables},initiallyCollapsed=${initiallyCollapsed},scrollable=${scrollable}): header.tabIndex → ${header.tabIndex}`);
	consoleObservableLogger.debug(`setupCollapsibleToggle(chevron=${chevron},header=${header},contentEl=${contentEl},disposables=${disposables},initiallyCollapsed=${initiallyCollapsed},scrollable=${scrollable}): header.role → ${header.role}`);
	header.role = 'button';
	chevron.setAttribute('aria-hidden', 'true');

	const updateState = () => {
		consoleObservableLogger.debug(`>>> Entering setupCollapsibleToggle(chevron=${chevron},header=${header},contentEl=${contentEl},disposables=${disposables},initiallyCollapsed=${initiallyCollapsed},scrollable=${scrollable})`);
		DOM.clearNode(chevron);
		const icon = collapsed ? Codicon.chevronRight : Codicon.chevronDown;
		chevron.classList.add(...ThemeIcon.asClassName(icon).split(' '));
		contentEl.style.display = collapsed ? 'none' : 'block';
		header.style.borderRadius = collapsed ? '' : '3px 3px 0 0';
		consoleObservableLogger.debug(`<<< Exiting setupCollapsibleToggle(chevron=${chevron},header=${header},contentEl=${contentEl},disposables=${disposables},initiallyCollapsed=${initiallyCollapsed},scrollable=${scrollable})`);
		header.setAttribute('aria-expanded', String(!collapsed));
	};

	updateState();

	disposables.add(DOM.addDisposableListener(header, DOM.EventType.CLICK, () => {
		collapsed = !collapsed;
		chevron.className = 'chat-debug-message-section-chevron';
		updateState();
		consoleObservableLogger.debug(`setupCollapsibleToggle(chevron=${chevron},header=${header},contentEl=${contentEl},disposables=${disposables},initiallyCollapsed=${initiallyCollapsed},scrollable=${scrollable}): chevron.className → ${chevron.className}`);
		scrollable?.scanDomNode();
	}));

	disposables.add(DOM.addDisposableListener(header, DOM.EventType.KEY_DOWN, (e: KeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			header.click();
		}
	}));
}
