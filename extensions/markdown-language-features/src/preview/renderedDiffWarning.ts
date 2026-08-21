/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Disposable } from '../util/dispose';

const suppressedStorageKey = 'markdown.preview.renderedDiffWarning.suppressed';
const notificationShownStorageKey = 'markdown.preview.renderedDiffWarning.notificationShown';

export class RenderedDiffWarningManager extends Disposable {

	readonly #workspaceState: vscode.Memento;

	#statusBarItem: vscode.StatusBarItem | undefined;
	#hasActiveDiffPreview = false;

	readonly #showWarningCommandId = '_markdown.preview.showRenderedDiffWarning';

	constructor(workspaceState: vscode.Memento) {
		super();
		logger.debug(`>>> Entering constructor(workspaceState=${workspaceState})`);

		this.#workspaceState = workspaceState;

		this._register(vscode.commands.registerCommand(this.#showWarningCommandId, () => {
			void this.#showWarningNotification();
			logger.debug(`<<< Exiting constructor(workspaceState=${workspaceState})`);
		}));
	}

	override dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.#statusBarItem?.dispose();
		this.#statusBarItem = undefined;
		super.dispose();
		logger.debug('<<< Exiting dispose()');
	}

	/**
	 * Set whether a diff preview is currently the active editor.
	 *
	 * Drives the visibility of the status bar warning and triggers the one-time
	 * notification the first time the user focuses a diff preview.
	 */
	public setActiveDiffPreview(active: boolean): void {
		if (this.#isSuppressed() || this.#hasActiveDiffPreview === active) {
			logger.debug(`>>> Entering setActiveDiffPreview(active=${active})`);
			logger.debug(`<<< Exiting setActiveDiffPreview(active=${active})`);
			return;
		}

		this.#hasActiveDiffPreview = active;
		this.#updateStatusBar();

		if (active && !this.#workspaceState.get<boolean>(notificationShownStorageKey, false)) {
			void this.#workspaceState.update(notificationShownStorageKey, true);
			void this.#showWarningNotification();
		}
	}

	#updateStatusBar(): void {
		if (this.#isSuppressed() || !this.#hasActiveDiffPreview) {
			logger.debug('>>> Entering updateStatusBar()');
			this.#statusBarItem?.dispose();
			this.#statusBarItem = undefined;
			logger.debug('<<< Exiting updateStatusBar()');
			return;
		}

		if (!this.#statusBarItem) {
			this.#statusBarItem = vscode.window.createStatusBarItem('markdown.renderedDiffWarning', vscode.StatusBarAlignment.Right, 100);
			this.#statusBarItem.name = vscode.l10n.t('Rendered Markdown Diff Warning');
			this.#statusBarItem.text = vscode.l10n.t('{0} Rendered Diff', '$(warning)');
			this.#statusBarItem.tooltip = vscode.l10n.t('Rendered Markdown diffs may hide important changes. Click for details.');
			this.#statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
			this.#statusBarItem.command = this.#showWarningCommandId;
		}
		this.#statusBarItem.show();
	}

	async #showWarningNotification(): Promise<void> {
		const dontShowAgain = vscode.l10n.t("Don't Show Again");
		const selected = await vscode.window.showWarningMessage(
			vscode.l10n.t('Rendered Markdown diffs may hide important changes such as formatting, whitespace, links, or HTML. Switch to the text diff if you need to review them.'),
			dontShowAgain,
		);
		if (selected === dontShowAgain) {
			logger.debug('>>> Entering showWarningNotification()');
			await this.#workspaceState.update(suppressedStorageKey, true);
			this.#hasActiveDiffPreview = false;
			this.#updateStatusBar();
			logger.debug('<<< Exiting showWarningNotification()');
		}
	}

	#isSuppressed(): boolean {
		logger.debug('>>> Entering isSuppressed()');
		logger.debug('<<< Exiting isSuppressed()');
		return this.#workspaceState.get<boolean>(suppressedStorageKey, false);
	}
}
