/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, EventType } from '../../../../../base/browser/dom.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import './media/promptTimeline.css';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * A flat, opaque header pinned to the top of the chat transcript, modelled on the editor's sticky
 * scroll: it names the prompt currently scrolled off the top. Activating the label reveals the
 * prompt it names. Purely presentational — the owner drives its content and visibility.
 */
export class PromptTimelineStickyHeader extends Disposable {

	private readonly _domNode: HTMLElement;
	private readonly _labelButton: HTMLButtonElement;
	private readonly _label: HTMLElement;
	private readonly _count: HTMLElement;

	/** The line element currently naming the pinned prompt (siblings are transient roll animations). */
	private _labelLine: HTMLElement;
	private _currentLabel = '';
	private _lastIndex: number | undefined;
	private _visible = false;
	private _rollInAnim: Animation | undefined;
	private _rollOutAnim: Animation | undefined;
	private _rollOutgoing: HTMLElement | undefined;

	private readonly _onDidActivate = this._register(new Emitter<void>());
	/** Fired when the label is clicked or activated by keyboard. */
	readonly onDidActivate: Event<void> = this._onDidActivate.event;

	get domNode(): HTMLElement { return this._domNode; }

	constructor(
		container: HTMLElement,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
	) {
		super();
		this._domNode = append(container, $('.prompt-timeline-sticky'));
		// Mirror the session header's box model (see promptTimeline.css) so the band lines up with it.
		const content = append(this._domNode, $('.prompt-timeline-sticky-content'));
		const band = append(content, $('.prompt-timeline-sticky-band'));

		consoleObservableLogger.debug(`constructor(container=${container},accessibilityService=${accessibilityService}): content → ${content}`);
		consoleObservableLogger.debug(`constructor(container=${container},accessibilityService=${accessibilityService}): band → ${band}`);
		this._labelButton = append(band, $<HTMLButtonElement>('button.prompt-timeline-sticky-label-button'));
		this._label = append(this._labelButton, $('span.prompt-timeline-sticky-label'));
		this._labelLine = this._createLine('');
		this._label.appendChild(this._labelLine);
		this._count = append(this._labelButton, $('span.prompt-timeline-sticky-count'));
		// A native <button> already activates on click and on Enter/Space, so no manual key handling.
		this._register(addDisposableListener(this._labelButton, EventType.CLICK, () => this._onDidActivate.fire()));

		// Start hidden and out of the tab order until a prompt is pinned (see setVisible).
		this._setVisible(false);
	}

	/** Names the pinned prompt (1-based index within all prompts). */
	update(text: string, index: number, total: number): void {
		const label = text || localize('promptTimeline.emptyPrompt', "(empty prompt)");
		consoleObservableLogger.debug(`update(text=${text},index=${index},total=${total}): label → ${label}`);
		this._count.textContent = localize('promptTimeline.stickyCount', "{0}/{1}", index, total);
		this._labelButton.title = label;
		this._labelButton.setAttribute('aria-label', localize('promptTimeline.stickyLabel', "Go to prompt {0} of {1}: {2}", index, total, label));

		if (label !== this._currentLabel || index !== this._lastIndex) {
			consoleObservableLogger.debug(`>>> Entering update(text=${text},index=${index},total=${total})`);
			// Step direction from the previous prompt drives which way the label rolls.
			const direction = this._lastIndex !== undefined && index !== this._lastIndex ? Math.sign(index - this._lastIndex) : 0;
			consoleObservableLogger.debug(`update(text=${text},index=${index},total=${total}): direction → ${direction}`);
			const newLine = this._createLine(label);
			consoleObservableLogger.debug(`update(text=${text},index=${index},total=${total}): newLine → ${newLine}`);
			this._label.appendChild(newLine);
			const oldLine = this._labelLine;
			this._labelLine = newLine;
			// Only roll between prompts while already visible; a first appearance or a jump just snaps.
			if (this._visible && direction !== 0 && !this.accessibilityService.isMotionReduced()) {
				consoleObservableLogger.debug(`update(text=${text},index=${index},total=${total}): this._labelLine → ${this._labelLine}`);
				this._roll(oldLine, newLine, direction);
			} else {
				this._finalizeRoll();
				oldLine.remove();
			}
			this._currentLabel = label;
		}
		this._lastIndex = index;
		consoleObservableLogger.debug(`update(text=${text},index=${index},total=${total}): this._currentLabel → ${this._currentLabel}`);
	}

	private _createLine(text: string): HTMLElement {
		consoleObservableLogger.debug(`>>> Entering _createLine(text=${text})`);
		const line = $('.prompt-timeline-sticky-label-line');
		consoleObservableLogger.debug(`_createLine(text=${text}): line → ${line}`);
		append(line, $('span.prompt-timeline-sticky-label-text')).textContent = text;
		consoleObservableLogger.debug(`<<< Exiting _createLine(text=${text})`);
		return line;
	}

	/** Rolls the outgoing label out and the incoming label in, following the scroll direction. */
	private _roll(oldLine: HTMLElement, newLine: HTMLElement, direction: number): void {
		this._finalizeRoll();
		const timing: KeyframeAnimationOptions = { duration: 140, easing: 'ease' };
		const outTo = direction > 0 ? -100 : 100;
		const inFrom = direction > 0 ? 100 : -100;
		const outAnim = oldLine.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${outTo}%)`, opacity: 0 }], timing);
		consoleObservableLogger.debug(`_roll(oldLine=${oldLine},newLine=${newLine},direction=${direction}): outAnim → ${outAnim}`);
		const inAnim = newLine.animate([{ transform: `translateY(${inFrom}%)`, opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], timing);
		consoleObservableLogger.debug(`_roll(oldLine=${oldLine},newLine=${newLine},direction=${direction}): inAnim → ${inAnim}`);
		this._rollOutgoing = oldLine;
		this._rollOutAnim = outAnim;
		this._rollInAnim = inAnim;
		consoleObservableLogger.debug(`_roll(oldLine=${oldLine},newLine=${newLine},direction=${direction}): this._rollOutgoing → ${this._rollOutgoing}`);
		outAnim.finished.then(() => oldLine.remove(), () => { });
		inAnim.finished.then(() => {
			consoleObservableLogger.debug(`>>> Entering _roll(oldLine=${oldLine},newLine=${newLine},direction=${direction})`);
			consoleObservableLogger.debug(`_roll(oldLine=${oldLine},newLine=${newLine},direction=${direction}): this._rollOutAnim → ${this._rollOutAnim}`);
			consoleObservableLogger.debug(`_roll(oldLine=${oldLine},newLine=${newLine},direction=${direction}): this._rollInAnim → ${this._rollInAnim}`);
			if (this._rollInAnim === inAnim) {
				this._rollInAnim = this._rollOutAnim = this._rollOutgoing = undefined;
			}
		}, () => { });
	}

	/** Commits any in-flight roll immediately so a new one can start from a settled state. */
	private _finalizeRoll(): void {
		consoleObservableLogger.debug('>>> Entering _finalizeRoll()');
		this._rollInAnim?.finish();
		this._rollOutAnim?.finish();
		this._rollOutgoing?.remove();
		this._rollInAnim = this._rollOutAnim = this._rollOutgoing = undefined;
		consoleObservableLogger.debug(`_finalizeRoll(): this._rollInAnim → ${this._rollInAnim}`);
	}

	setVisible(visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
		this._setVisible(visible);
		consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
	}

	private _setVisible(visible: boolean): void {
		this._visible = visible;
		this._domNode.classList.toggle('hidden', !visible);
		// `.hidden` only drops opacity/pointer-events, so also mark it inert to remove invisible tab stops.
		this._domNode.toggleAttribute('inert', !visible);
		consoleObservableLogger.debug(`_setVisible(visible=${visible}): this._visible → ${this._visible}`);
		if (!visible) {
			consoleObservableLogger.debug(`>>> Entering _setVisible(visible=${visible})`);
			this._finalizeRoll();
			consoleObservableLogger.debug(`<<< Exiting _setVisible(visible=${visible})`);
		}
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._rollInAnim?.cancel();
		this._rollOutAnim?.cancel();
		this._domNode.remove();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
