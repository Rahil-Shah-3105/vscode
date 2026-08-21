consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, EventType, reset } from '../../../base/browser/dom.js';
import { BaseActionViewItem, IActionViewItemOptions } from '../../../base/browser/ui/actionbar/actionViewItems.js';
import { Button } from '../../../base/browser/ui/button/button.js';
import { IAction } from '../../../base/common/actions.js';
import { isMacintosh } from '../../../base/common/platform.js';
import { defaultButtonStyles } from '../../../platform/theme/browser/defaultStyles.js';

/**
 * Renders an action contributed into the session header meta row ({@link Menus.SessionHeaderMeta})
 * as a secondary {@link Button} with an inline `icon title` label so every contributed action reads
 * consistently. Used as the default rendering for meta actions that don't register their own
 * action view item.
 *
 * Subclasses can override {@link getLabelText} (e.g. the pull request `#<number>`) or append dynamic
 * content via {@link getAdditionalLabelContent} (e.g. the changes diff stats), calling
 * {@link updateLabel} when it changes.
 */
export class SessionHeaderMetaActionViewItem extends BaseActionViewItem {

	protected button: Button | undefined;

	constructor(context: unknown, action: IAction, options: IActionViewItemOptions) {
		super(context, action, options);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},action=${action},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},action=${action},options=${options})`);
	}

	override render(container: HTMLElement): void {
		this.element = container;
		container.classList.add('chat-composite-bar-meta-item');

		consoleObservableLogger.debug(`render(container=${container}): this.element → ${this.element}`);
		const button = this.button = this._register(new Button(container, { secondary: true, small: true, ...defaultButtonStyles }));
		consoleObservableLogger.debug(`render(container=${container}): button → ${button}`);
		button.element.classList.add('monaco-text-button', 'chat-composite-bar-meta-item-button');
		this._register(addDisposableListener(button.element.ownerDocument.body, EventType.MOUSE_DOWN, event => {
			consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
			if (event.button === 0 && (!isMacintosh || !event.ctrlKey) && this.hasOpenDropdown() && button.element.contains(event.target as Node | null)) {
				event.stopPropagation();
			consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
			}
		}));
		this._register(button.onDidClick(() => {
			if (this._action.enabled) {
				this.onDidClickButton();
			}
		}));

		this.updateLabel();
		this.updateEnabled();
		this.updateTooltip();
	}

	/**
	 * Whether this item currently owns an open dropdown.
	 */
	protected hasOpenDropdown(): boolean {
		consoleObservableLogger.debug('>>> Entering hasOpenDropdown()');
		consoleObservableLogger.debug('<<< Exiting hasOpenDropdown()');
		return false;
	}

	/**
	 * Invoked when the pill is activated. Runs the action by default; subclasses can
	 * override to present their own affordance (e.g. a picker when the pill stands
	 * for several items).
	 */
	protected onDidClickButton(): void {
		consoleObservableLogger.debug('>>> Entering onDidClickButton()');
		this.actionRunner.run(this._action, this._context);
		consoleObservableLogger.debug('<<< Exiting onDidClickButton()');
	}

	override focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.button?.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	override blur(): void {
		if (this.button) {
			consoleObservableLogger.debug('>>> Entering blur()');
			this.button.element.tabIndex = -1;
			this.button.element.blur();
			consoleObservableLogger.debug('<<< Exiting blur()');
		}
	}

	override setFocusable(focusable: boolean): void {
		if (this.button) {
			consoleObservableLogger.debug(`>>> Entering setFocusable(focusable=${focusable})`);
			this.button.element.tabIndex = focusable ? 0 : -1;
			consoleObservableLogger.debug(`<<< Exiting setFocusable(focusable=${focusable})`);
		}
	}

	override isFocused(): boolean {
		consoleObservableLogger.debug('>>> Entering isFocused()');
		consoleObservableLogger.debug('<<< Exiting isFocused()');
		return !!this.button?.hasFocus();
	}

	protected override updateClass(): void {
		consoleObservableLogger.debug('>>> Entering updateClass()');
		this.updateLabel();
		consoleObservableLogger.debug('<<< Exiting updateClass()');
	}

	protected override updateEnabled(): void {
		if (this.button) {
			consoleObservableLogger.debug('>>> Entering updateEnabled()');
			this.button.enabled = this._action.enabled;
			consoleObservableLogger.debug('<<< Exiting updateEnabled()');
		}
	}

	protected override updateLabel(): void {
		if (!this.button) {
			consoleObservableLogger.debug('>>> Entering updateLabel()');
			consoleObservableLogger.debug('<<< Exiting updateLabel()');
			return;
		}
		reset(this.button.element, ...this.getLabelContent());
	}

	protected override updateAriaLabel(): void {
		const ariaLabel = this.getAriaLabel();
		consoleObservableLogger.debug(`updateAriaLabel(): ariaLabel → ${ariaLabel}`);
		consoleObservableLogger.debug('>>> Entering updateAriaLabel()');
		if (ariaLabel) {
			this.button?.element.setAttribute('aria-label', ariaLabel);
		} else {
			this.button?.element.removeAttribute('aria-label');
			consoleObservableLogger.debug('<<< Exiting updateAriaLabel()');
		}
	}

	/**
	 * The button's accessible name. Defaults to {@link getTooltip}. Subclasses that render
	 * meaningful state in the visible label (e.g. the workspace name, or diff counts) should
	 * override this so screen readers announce the same information that is shown visually.
	 */
	protected getAriaLabel(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getAriaLabel()');
		consoleObservableLogger.debug('<<< Exiting getAriaLabel()');
		return this.getTooltip();
	}

	protected override getTooltip(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getTooltip()');
		// `MenuItemAction.tooltip` defaults to '' when not provided, which would
		// leave the pill without a managed hover and an empty aria-label. Fall
		// back to the action label so the pill is always labelled.
		consoleObservableLogger.debug('<<< Exiting getTooltip()');
		return this._action.tooltip || this._action.label || undefined;
	}

	private getLabelContent(): Array<HTMLElement | string> {
		const content: Array<HTMLElement | string> = [];

		const iconElement = this.getIconElement();
		consoleObservableLogger.debug(`getLabelContent(): iconElement → ${iconElement}`);
		consoleObservableLogger.debug('>>> Entering getLabelContent()');
		if (iconElement) {
			content.push(iconElement);
		}

		const labelText = this.getLabelText();
		consoleObservableLogger.debug(`getLabelContent(): labelText → ${labelText}`);
		if (labelText) {
			content.push($('span.chat-composite-bar-meta-item-label', undefined, labelText));
		}

		content.push(...this.getAdditionalLabelContent());
		consoleObservableLogger.debug('<<< Exiting getLabelContent()');
		return content;
	}

	/**
	 * The leading icon element. Defaults to the action's icon (without color).
	 */
	protected getIconElement(): HTMLElement | undefined {
		const iconClasses = this._action.class?.split(' ').filter(cssClass => !!cssClass);
		consoleObservableLogger.debug('>>> Entering getIconElement()');
		if (!iconClasses?.length) {
			consoleObservableLogger.debug('<<< Exiting getIconElement()');
			return undefined;
		}
		return $(`span.chat-composite-bar-meta-item-icon${iconClasses.map(cssClass => `.${cssClass}`).join('')}`);
	}

	/**
	 * The button's title text. Defaults to the action label.
	 */
	protected getLabelText(): string {
		consoleObservableLogger.debug('>>> Entering getLabelText()');
		consoleObservableLogger.debug('<<< Exiting getLabelText()');
		return this._action.label;
	}

	/**
	 * Additional label content rendered after the title. Defaults to none.
	 */
	protected getAdditionalLabelContent(): Array<HTMLElement | string> {
		consoleObservableLogger.debug('>>> Entering getAdditionalLabelContent()');
		consoleObservableLogger.debug('<<< Exiting getAdditionalLabelContent()');
		return [];
	}
}
