/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../../base/common/event.js';
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { localize } from '../../../../../../nls.js';
import { ChatInputStackSlot, setChatInputStackSlot } from './chatInputStack.js';
import './media/chatGoalBannerWidget.css';
consoleObservableLogger = new ConsoleObservableLogger();

const $ = dom.$;

/**
 * Slim banner that surfaces the current autopilot goal above the chat input.
 * Shows a target icon, a short "Goal: <text>" summary, and a dismiss button.
 *
 * The widget is purely presentational — owners drive its content with
 * {@link setLoading}, {@link setGoal}, and {@link clear}, and observe dismissals via
 * {@link onDismiss}.
 */
export class ChatGoalBannerWidget extends Disposable {

	readonly domNode: HTMLElement;

	private readonly _bannerEl: HTMLElement;
	private readonly _textEl: HTMLElement;
	private readonly _onDismissEmitter = this._register(new Emitter<void>());
	readonly onDismiss = this._onDismissEmitter.event;
	private _slot: HTMLElement | undefined;
	private _visible = false;

	/** Add the banner to its slot in the chat input stack. */
	attachTo(slot: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering attachTo(slot=${slot})`);
		this._slot = slot;
		slot.appendChild(this.domNode);
		setChatInputStackSlot(slot, this._visible ? ChatInputStackSlot.Docked : ChatInputStackSlot.Empty);
		consoleObservableLogger.debug(`attachTo(slot=${slot}): this._slot → ${this._slot}`);
	}

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');

		this.domNode = $('.chat-goal-banner-widget');

		this._bannerEl = dom.append(this.domNode, $('.chat-goal-banner'));

		const iconEl = dom.append(this._bannerEl, $('.chat-goal-banner-icon'));
		consoleObservableLogger.debug(`constructor(): iconEl → ${iconEl}`);
		iconEl.appendChild($(ThemeIcon.asCSSSelector(Codicon.target)));

		const labelEl = dom.append(this._bannerEl, $('.chat-goal-banner-label'));
		consoleObservableLogger.debug(`constructor(): labelEl → ${labelEl}`);
		labelEl.textContent = localize('chat.goalBanner.label', "Goal");

		this._textEl = dom.append(this._bannerEl, $('.chat-goal-banner-text'));

		const dismissBtn = dom.append(this._bannerEl, $('button.chat-goal-banner-dismiss'));
		consoleObservableLogger.debug(`constructor(): dismissBtn → ${dismissBtn}`);
		dismissBtn.title = localize('chat.goalBanner.dismiss', "Dismiss");
		dismissBtn.setAttribute('aria-label', localize('chat.goalBanner.dismiss', "Dismiss"));
		dismissBtn.appendChild($(ThemeIcon.asCSSSelector(Codicon.closeSmall)));
		this._register(dom.addDisposableListener(dismissBtn, dom.EventType.CLICK, () => {
			this.clear();
			this._onDismissEmitter.fire();
		}));

		this.clear();
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	setLoading(): void {
		consoleObservableLogger.debug('>>> Entering setLoading()');
		this._textEl.textContent = localize('chat.goalBanner.loading', "Determining goal…");
		this._textEl.classList.add('loading');
		this._show();
		consoleObservableLogger.debug('<<< Exiting setLoading()');
	}

	setGoal(summary: string): void {
		const trimmed = summary.trim();
		consoleObservableLogger.debug(`setGoal(summary=${summary}): trimmed → ${trimmed}`);
		if (!trimmed) {
			consoleObservableLogger.debug(`>>> Entering setGoal(summary=${summary})`);
			this.clear();
			consoleObservableLogger.debug(`<<< Exiting setGoal(summary=${summary})`);
			return;
		}
		this._textEl.textContent = trimmed;
		this._textEl.classList.remove('loading');
		this._bannerEl.title = trimmed;
		this._show();
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._textEl.textContent = '';
		this._textEl.classList.remove('loading');
		this._bannerEl.removeAttribute('title');
		this._setVisible(false);
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	private _show(): void {
		consoleObservableLogger.debug('>>> Entering _show()');
		this._setVisible(true);
		consoleObservableLogger.debug('<<< Exiting _show()');
	}

	private _setVisible(visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering _setVisible(visible=${visible})`);
		this._visible = visible;
		this.domNode.style.display = visible ? '' : 'none';
		setChatInputStackSlot(this._slot, visible ? ChatInputStackSlot.Docked : ChatInputStackSlot.Empty);
		consoleObservableLogger.debug(`<<< Exiting _setVisible(visible=${visible})`);
	}
}
