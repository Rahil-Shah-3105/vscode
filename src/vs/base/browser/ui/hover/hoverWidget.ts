/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../dom.js';
import { StandardKeyboardEvent } from '../../keyboardEvent.js';
import { DomScrollableElement } from '../scrollbar/scrollableElement.js';
import { KeyCode } from '../../../common/keyCodes.js';
import { Disposable } from '../../../common/lifecycle.js';
import './hoverWidget.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';

const $ = dom.$;

export const enum HoverPosition {
	LEFT,
	RIGHT,
	BELOW,
	ABOVE,
}

export class HoverWidget extends Disposable {

	public readonly containerDomNode: HTMLElement;
	public readonly contentsDomNode: HTMLElement;
	public readonly scrollbar: DomScrollableElement;

	constructor(fadeIn: boolean) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(fadeIn=${fadeIn})`);

		this.containerDomNode = document.createElement('div');
		this.containerDomNode.className = 'monaco-hover';
		this.containerDomNode.classList.toggle('fade-in', !!fadeIn);
		this.containerDomNode.tabIndex = 0;
		this.containerDomNode.setAttribute('role', 'tooltip');

		this.contentsDomNode = document.createElement('div');
		this.contentsDomNode.className = 'monaco-hover-content';

		this.scrollbar = this._register(new DomScrollableElement(this.contentsDomNode, {
			consumeMouseWheelIfScrollbarIsNeeded: true
		}));
		this.containerDomNode.appendChild(this.scrollbar.getDomNode());
		consoleObservableLogger.debug(`<<< Exiting constructor(fadeIn=${fadeIn})`);
	}

	public onContentsChanged(): void {
		consoleObservableLogger.debug('>>> Entering onContentsChanged()');
		this.scrollbar.scanDomNode();
		consoleObservableLogger.debug('<<< Exiting onContentsChanged()');
	}
}

export class HoverAction extends Disposable {
	public static render(parent: HTMLElement, actionOptions: { label: string; iconClass?: string; run: (target: HTMLElement) => void; commandId: string }, keybindingLabel: string | null) {
		return new HoverAction(parent, actionOptions, keybindingLabel);
	}

	public readonly actionLabel: string;
	public readonly actionKeybindingLabel: string | null;

	public readonly actionRenderedLabel: string;
	public readonly actionContainer: HTMLElement;

	private readonly action: HTMLElement;

	private constructor(parent: HTMLElement, actionOptions: { label: string; iconClass?: string; run: (target: HTMLElement) => void; commandId: string }, keybindingLabel: string | null) {
		super();

		this.actionLabel = actionOptions.label;
		this.actionKeybindingLabel = keybindingLabel;
		consoleObservableLogger.debug(`constructor(parent=${parent},actionOptions=${actionOptions},keybindingLabel=${keybindingLabel}): this.actionLabel → ${this.actionLabel}`);

		this.actionContainer = dom.append(parent, $('div.action-container'));
		consoleObservableLogger.debug(`constructor(parent=${parent},actionOptions=${actionOptions},keybindingLabel=${keybindingLabel}): this.actionKeybindingLabel → ${this.actionKeybindingLabel}`);
		this.actionContainer.setAttribute('tabindex', '0');

		this.action = dom.append(this.actionContainer, $('a.action'));
		this.action.setAttribute('role', 'button');
		if (actionOptions.iconClass) {
			const iconElement = dom.append(this.action, $(`span.icon`));
			consoleObservableLogger.debug(`constructor(parent=${parent},actionOptions=${actionOptions},keybindingLabel=${keybindingLabel}): iconElement → ${iconElement}`);
			iconElement.classList.add(...actionOptions.iconClass.split(' '));
		}
		this.actionRenderedLabel = keybindingLabel ? `${actionOptions.label} (${keybindingLabel})` : actionOptions.label;
		const label = dom.append(this.action, $('span'));
		label.textContent = this.actionRenderedLabel;
		consoleObservableLogger.debug(`constructor(parent=${parent},actionOptions=${actionOptions},keybindingLabel=${keybindingLabel}): label → ${label}`);
		consoleObservableLogger.debug(`constructor(parent=${parent},actionOptions=${actionOptions},keybindingLabel=${keybindingLabel}): label.textContent → ${label.textContent}`);

		this._store.add(new ClickAction(this.actionContainer, actionOptions.run));
		this._store.add(new KeyDownAction(this.actionContainer, actionOptions.run, [KeyCode.Enter, KeyCode.Space]));
		this.setEnabled(true);
	}

	public setEnabled(enabled: boolean): void {
		if (enabled) {
			consoleObservableLogger.debug(`>>> Entering setEnabled(enabled=${enabled})`);
			this.actionContainer.classList.remove('disabled');
			consoleObservableLogger.debug(`<<< Exiting setEnabled(enabled=${enabled})`);
			this.actionContainer.removeAttribute('aria-disabled');
		} else {
			this.actionContainer.classList.add('disabled');
			this.actionContainer.setAttribute('aria-disabled', 'true');
		}
	}
}

export function getHoverAccessibleViewHint(shouldHaveHint?: boolean, keybinding?: string | null): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getHoverAccessibleViewHint(shouldHaveHint=${shouldHaveHint},keybinding=${keybinding})`);
	consoleObservableLogger.debug(`<<< Exiting getHoverAccessibleViewHint(shouldHaveHint=${shouldHaveHint},keybinding=${keybinding})`);
	return shouldHaveHint && keybinding ? localize('acessibleViewHint', "Inspect this in the accessible view with {0}.", keybinding) : shouldHaveHint ? localize('acessibleViewHintNoKbOpen', "Inspect this in the accessible view via the command Open Accessible View which is currently not triggerable via keybinding.") : '';
}

export class ClickAction extends Disposable {
	constructor(container: HTMLElement, run: (container: HTMLElement) => void) {
		super();
		this._register(dom.addDisposableListener(container, dom.EventType.CLICK, e => {
			e.stopPropagation();
			e.preventDefault();
			run(container);
		}));
	}
}

export class KeyDownAction extends Disposable {
	constructor(container: HTMLElement, run: (container: HTMLElement) => void, keyCodes: KeyCode[]) {
		super();
		this._register(dom.addDisposableListener(container, dom.EventType.KEY_DOWN, e => {
			const event = new StandardKeyboardEvent(e);
			consoleObservableLogger.debug(`constructor(container=${container},run=${run},keyCodes=${keyCodes}): event → ${event}`);
			if (keyCodes.some(keyCode => event.equals(keyCode))) {
				e.stopPropagation();
				e.preventDefault();
				run(container);
			}
		}));
	}
}
