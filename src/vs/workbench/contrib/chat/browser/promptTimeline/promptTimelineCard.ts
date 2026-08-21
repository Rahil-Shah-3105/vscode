consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, EventType } from '../../../../../base/browser/dom.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IPromptReviewFileEvent } from './promptTimelineRail.js';
import { PromptFileDiff, PromptTick } from './promptTimelineModel.js';

/**
 * The interactive preview shown when a prompt mark is hovered or focused, shared
 * by every rail style. Renders the prompt text, its diff summary (a shortcut to
 * review the whole prompt) and per-file rows, and stays open while hovered.
 */
export class PromptTimelineCard extends Disposable {

	private readonly _element: HTMLElement;
	private readonly _contentDisposables = this._register(new DisposableStore());
	private _hovered = false;
	private _hideTimer: ReturnType<typeof setTimeout> | undefined;
	private _filesProvider: (tick: PromptTick) => readonly PromptFileDiff[] = () => [];

	private readonly _onDidReview = this._register(new Emitter<PromptTick>());
	readonly onDidReview: Event<PromptTick> = this._onDidReview.event;

	private readonly _onDidReviewFile = this._register(new Emitter<IPromptReviewFileEvent>());
	readonly onDidReviewFile: Event<IPromptReviewFileEvent> = this._onDidReviewFile.event;

	constructor(private readonly _container: HTMLElement) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(HTMLElement=${HTMLElement})`);
		this._element = append(this._container, $('.prompt-timeline-card'));
		this._element.classList.add('hidden');
		this._register(addDisposableListener(this._element, EventType.MOUSE_ENTER, () => { this._hovered = true; }));
		this._register(addDisposableListener(this._element, EventType.MOUSE_LEAVE, () => { this._hovered = false; this.scheduleHide(); }));
		consoleObservableLogger.debug(`<<< Exiting constructor(HTMLElement=${HTMLElement})`);
	}

	setFilesProvider(provider: (tick: PromptTick) => readonly PromptFileDiff[]): void {
		this._filesProvider = provider;
		consoleObservableLogger.debug(`setFilesProvider(provider=${provider}): this._filesProvider → ${this._filesProvider}`);
	}

	/** Builds the card for a tick and positions it centered on `anchorCenterY` (relative to the container). */
	show(tick: PromptTick, anchorCenterY: number): void {
		if (this._hideTimer !== undefined) {
			consoleObservableLogger.debug(`>>> Entering show(tick=${tick},anchorCenterY=${anchorCenterY})`);
			clearTimeout(this._hideTimer);
			this._hideTimer = undefined;
		}
		this._contentDisposables.clear();
		consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): this._hideTimer → ${this._hideTimer}`);
		clearNode(this._element);

		const head = append(this._element, $('.prompt-timeline-card-head'));
		consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): head → ${head}`);
		append(head, $('.prompt-timeline-card-text')).textContent = tick.text;
		// Grouped ticks show how many prompts they cover. No absolute time: agent-host
		// sessions don't record per-turn timestamps, so it would be misleading.
		if (tick.count > 1) {
			append(head, $('.prompt-timeline-card-meta')).textContent = localize('promptTimeline.groupedCount', "{0} prompts", tick.count);
		}

		const files = tick.stat ? this._filesProvider(tick) : [];
		consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): files → ${files}`);
		if (tick.stat) {
			const diffAction = append(head, $<HTMLButtonElement>('button.prompt-timeline-card-diff-action'));
			diffAction.setAttribute('aria-label', localize(
				'promptTimeline.reviewChangesForPrompt',
				"Review Changes for Prompt: {0}",
				tick.text,
			));
			this._renderStat(append(diffAction, $('span.prompt-timeline-card-stat')), tick.stat.added, tick.stat.removed);
			consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): diffAction → ${diffAction}`);
			append(diffAction, $('span')).textContent = tick.stat.fileCount === 1
				? localize('promptTimeline.oneFile', "1 file")
				: localize('promptTimeline.nFiles', "{0} files", tick.stat.fileCount);
			append(diffAction, $('span.prompt-timeline-card-diff-action-chevron')).textContent = '\u203A';
			this._contentDisposables.add(addDisposableListener(diffAction, EventType.CLICK, () => {
				this._onDidReview.fire(tick);
				this.hide();
			}));
		} else {
			append(head, $('div.prompt-timeline-card-no-edits')).textContent = localize('promptTimeline.noEdits', "no edits");
		}

		if (files.length > 0) {
			const list = append(this._element, $('.prompt-timeline-card-files'));
			consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): list → ${list}`);
			for (const file of files) {
				const row = append(list, $<HTMLButtonElement>('button.prompt-timeline-card-file'));
				consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): row → ${row}`);
				row.title = file.name;
				append(row, $('.prompt-timeline-card-fname')).textContent = file.name;
				consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): row.title → ${row.title}`);
				this._renderStat(append(row, $('.prompt-timeline-card-fstat')), file.added, file.removed);
				this._contentDisposables.add(addDisposableListener(row, EventType.CLICK, () => {
					this._onDidReviewFile.fire({ tick, file: file.modifiedURI });
					this.hide();
				}));
			}
		}

		this._element.classList.remove('hidden');
		const top = anchorCenterY - this._element.offsetHeight / 2;
		const clampedTop = Math.max(4, Math.min(top, this._container.clientHeight - this._element.offsetHeight - 4));
		this._element.style.top = `${clampedTop}px`;
		consoleObservableLogger.debug(`show(tick=${tick},anchorCenterY=${anchorCenterY}): clampedTop → ${clampedTop}`);
	}

	private _renderStat(container: HTMLElement, added: number, removed: number): void {
		consoleObservableLogger.debug(`>>> Entering _renderStat(container=${container},added=${added},removed=${removed})`);
		append(container, $('span.added')).textContent = `+${added}`;
		append(container, $('span.removed')).textContent = `\u2212${removed}`;
		consoleObservableLogger.debug(`<<< Exiting _renderStat(container=${container},added=${added},removed=${removed})`);
	}

	/** Hides the card shortly, unless it (or a mark) is re-hovered first. */
	scheduleHide(): void {
		if (this._hideTimer !== undefined) {
			consoleObservableLogger.debug('>>> Entering scheduleHide()');
			clearTimeout(this._hideTimer);
		}
		this._hideTimer = setTimeout(() => {
			this._hideTimer = undefined;
			if (!this._hovered) {
				consoleObservableLogger.debug(`scheduleHide(): this._hideTimer → ${this._hideTimer}`);
				this.hide();
			}
		}, 200);
	}

	hide(): void {
		consoleObservableLogger.debug('>>> Entering hide()');
		this._hovered = false;
		this._contentDisposables.clear();
		this._element.classList.add('hidden');
		consoleObservableLogger.debug(`hide(): this._hovered → ${this._hovered}`);
	}

	override dispose(): void {
		if (this._hideTimer !== undefined) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			clearTimeout(this._hideTimer);
		}
		super.dispose();
	}
}
