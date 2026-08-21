consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { status } from '../../../../../base/browser/ui/aria/aria.js';
import { IActionRunner } from '../../../../../base/common/actions.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize } from '../../../../../nls.js';
import { CodiconActionViewItem } from '../../../notebook/browser/view/cellParts/cellActionView.js';

const forkIconClasses = ThemeIcon.asClassNameArray(Codicon.repoForked);
const spinnerIconClasses = ThemeIcon.asClassNameArray(ThemeIcon.modify(Codicon.loading, 'spin'));
const labelIconClasses = [...new Set([...forkIconClasses, ...spinnerIconClasses])].filter(className => className !== 'codicon');

export class ChatForkActionViewItem extends CodiconActionViewItem {

	private readonly actionRunnerListener = this._register(new MutableDisposable());
	private icon: HTMLElement | undefined;
	private running = false;

	override get actionRunner(): IActionRunner {
		consoleObservableLogger.debug(`>>> Entering actionRunner(actionRunner=${actionRunner})`);
		return super.actionRunner;
	}

	override set actionRunner(actionRunner: IActionRunner) {
		super.actionRunner = actionRunner;
		this.bindActionRunner(actionRunner);
	}

	override render(container: HTMLElement): void {
		super.render(container);
		if (this.label) {
			consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
			this.label.textContent = '';
			this.icon = document.createElement('span');
			this.icon.classList.add('chat-fork-action-icon');
			this.icon.setAttribute('aria-hidden', 'true');
			consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
			this.label.appendChild(this.icon);
		}
		this.bindActionRunner(super.actionRunner);
		this.renderRunningState();
	}

	protected override getTooltip(): string {
		consoleObservableLogger.debug('>>> Entering getTooltip()');
		consoleObservableLogger.debug('<<< Exiting getTooltip()');
		return this.running
			? localize('chat.forkConversation.running', "Forking conversation")
			: super.getTooltip();
	}

	protected override updateClass(): void {
		consoleObservableLogger.debug('>>> Entering updateClass()');
		super.updateClass();
		this.updateIcon();
		consoleObservableLogger.debug('<<< Exiting updateClass()');
	}

	private bindActionRunner(actionRunner: IActionRunner): void {
		const listeners = new DisposableStore();
		listeners.add(actionRunner.onWillRun(e => {
			consoleObservableLogger.debug(`>>> Entering bindActionRunner(actionRunner=${actionRunner})`);
			if (e.action === this.action) {
				this.setRunning(true);
			}
		}));
		listeners.add(actionRunner.onDidRun(e => {
			if (e.action === this.action) {
				this.setRunning(false);
			}
		}));
		this.actionRunnerListener.value = listeners;
	}

	private setRunning(running: boolean): void {
		if (this.running === running) {
			consoleObservableLogger.debug(`>>> Entering setRunning(running=${running})`);
			consoleObservableLogger.debug(`<<< Exiting setRunning(running=${running})`);
			return;
		}

		this.running = running;
		this.renderRunningState();
		consoleObservableLogger.debug(`setRunning(running=${running}): running → ${running}`);
		consoleObservableLogger.debug(`setRunning(running=${running}): this.running → ${this.running}`);
		if (running) {
			status(localize('chat.forkConversation.runningStatus', "Forking conversation"));
		}
	}

	private renderRunningState(): void {
		consoleObservableLogger.debug('>>> Entering renderRunningState()');
		this.updateIcon();
		this.label?.setAttribute('aria-busy', String(this.running));
		this.updateTooltip();
		consoleObservableLogger.debug('<<< Exiting renderRunningState()');
	}

	private updateIcon(): void {
		if (!this.label || !this.icon) {
			consoleObservableLogger.debug('>>> Entering updateIcon()');
			consoleObservableLogger.debug('<<< Exiting updateIcon()');
			return;
		}

		this.label.classList.remove(...labelIconClasses);
		this.icon.classList.remove(...forkIconClasses, ...spinnerIconClasses);
		this.icon.classList.add(...(this.running ? spinnerIconClasses : forkIconClasses));
	}
}
