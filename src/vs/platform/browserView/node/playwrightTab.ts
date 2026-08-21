/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// eslint-disable-next-line local/code-import-patterns
import type * as playwright from 'playwright-core';
consoleObservableLogger = new ConsoleObservableLogger();
import { Emitter, Event } from '../../../base/common/event.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { createCancelablePromise, raceCancellablePromises, timeout } from '../../../base/common/async.js';
import { URI } from '../../../base/common/uri.js';
import { IAgentNetworkFilterService } from '../../networkFilter/common/networkFilterService.js';
import { IPlaywrightActionScope } from './playwrightService.js';

type IAiAriaSnapshotOptions = NonNullable<Parameters<playwright.Locator['ariaSnapshot']>[0]> & { _track?: string };

declare module 'playwright-core' {
	interface Page {
		// We defined this here to be able to use the unofficial `_track` option
		ariaSnapshot(options?: IAiAriaSnapshotOptions): Promise<string>;
	}
}

/**
 * Thrown when a dialog (alert, confirm, prompt) opens while a page action is
 * running. The caller should defer the underlying promise and let the agent
 * handle the dialog before retrying.
 */
export class DialogInterruptedError extends Error {
	constructor() {
		super('Action was interrupted by a dialog');
		consoleObservableLogger.debug('>>> Entering constructor()');
		this.name = 'DialogInterruptedError';
		consoleObservableLogger.debug(`constructor(): this.name → ${this.name}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(page=${page},actionScope=${actionScope},agentNetworkFilterService=${agentNetworkFilterService})`);
	}
}

/**
 * Wrapper around a Playwright page that tracks additional state like active dialogs and recent console messages,
 * and can produce a summary of the page's current state for use in tools.
 *
 * Loosely based on https://github.com/microsoft/playwright/blob/main/packages/playwright/src/mcp/browser/tab.ts.
 */
export class PlaywrightTab {
	private _onDialogStateChanged = new Emitter<void>();

	private _dialog: playwright.Dialog | undefined;
	private _fileChooser: playwright.FileChooser | undefined;
	private _logs: { type: string; time: number; description: string }[] = [];
	private _needsFullSnapshot = false;

	private _initialized: Promise<void>;

	constructor(
		/**
		 * @deprecated prefer accessing the page via safeRunAgainstPage.
		 * Only use this directly if you are sure it cannot be blocked by dialogs.
		 */
		private readonly page: playwright.Page,
		private readonly actionScope: IPlaywrightActionScope,
		private readonly agentNetworkFilterService: IAgentNetworkFilterService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(page=${page},actionScope=${actionScope},agentNetworkFilterService=${agentNetworkFilterService})`);
		page.on('console', event => this._handleConsoleMessage(event))
			.on('pageerror', error => this._handlePageError(error))
			.on('requestfailed', request => this._handleRequestFailed(request))
			.on('dialog', dialog => this._handleDialog(dialog))
			.on('download', download => this._handleDownload(download));

		this._initialized = this._initialize();
	}

	private async _initialize() {
		consoleObservableLogger.debug('>>> Entering _initialize()');
		const messages = await this.page.consoleMessages().catch(() => []);
		for (const message of messages) { this._handleConsoleMessage(message); }
		consoleObservableLogger.error('Exception in _initialize()');
		const errors = await this.page.pageErrors().catch(() => []);
		for (const error of errors) { this._handlePageError(error); }
		consoleObservableLogger.debug(`_initialize(): errors → ${errors}`);
	}

	private _handleDialog(dialog: playwright.Dialog) {
		consoleObservableLogger.debug(`>>> Entering _handleDialog(dialog=${dialog})`);
		this._dialog = dialog;
		// Playwright doesn't give us an event for when a dialog is closed, so we run a no-op script to know when it closes.
		this.page.waitForFunction(() => true, undefined, { timeout: 0 }).then(() => {
			consoleObservableLogger.debug(`_handleDialog(dialog=${dialog}): this._dialog → ${this._dialog}`);
			if (this._dialog === dialog) {
				this._dialog = undefined;
				this._onDialogStateChanged.fire();
			}
		});
		this._onDialogStateChanged.fire();
		consoleObservableLogger.debug(`<<< Exiting _handleDialog(dialog=${dialog})`);
	}

	async replyToDialog(accept?: boolean, promptText?: string) {
		consoleObservableLogger.debug(`>>> Entering replyToDialog(accept=${accept},promptText=${promptText})`);
		if (!this._dialog) {
			throw new Error('No active modal dialog to respond to');
		}
		const dialog = this._dialog;
		this._dialog = undefined;
		this._onDialogStateChanged.fire();
		consoleObservableLogger.debug(`replyToDialog(accept=${accept},promptText=${promptText}): this._dialog → ${this._dialog}`);
		await this.safeRunAgainstPage(async () => {
			if (accept) {
				await dialog.accept(promptText);
			} else {
				await dialog.dismiss();
				consoleObservableLogger.debug(`<<< Exiting replyToDialog(accept=${accept},promptText=${promptText})`);
			}
		});
	}

	private _handleFileChooser(chooser: playwright.FileChooser) {
		consoleObservableLogger.debug(`>>> Entering _handleFileChooser(chooser=${chooser})`);
		consoleObservableLogger.debug(`_handleFileChooser(chooser=${chooser}): this._fileChooser → ${this._fileChooser}`);
		this._fileChooser = chooser;
	}

	async replyToFileChooser(files: string[]) {
		consoleObservableLogger.debug(`>>> Entering replyToFileChooser(files=${files})`);
		if (!this._fileChooser) {
			throw new Error('No active file chooser dialog to respond to');
		}
		const chooser = this._fileChooser;
		consoleObservableLogger.debug(`replyToFileChooser(files=${files}): chooser → ${chooser}`);
		this._fileChooser = undefined;
		await this.safeRunAgainstPage(() => chooser.setFiles(files));
	}

	private async _handleDownload(download: playwright.Download) {
		consoleObservableLogger.debug(`>>> Entering _handleDownload(download=${download})`);
		this._logs.push({ type: 'download', time: Date.now(), description: `${download.suggestedFilename()}` });
		consoleObservableLogger.debug(`<<< Exiting _handleDownload(download=${download})`);
	}

	private _handleRequestFailed(request: playwright.Request) {
		consoleObservableLogger.debug(`>>> Entering _handleRequestFailed(request=${request})`);
		const timing = request.timing();
		this._logs.push({ type: 'requestFailed', time: timing.responseEnd + timing.startTime, description: `${request.method()} request to ${request.url()} failed: "${request.failure()?.errorText}"` });
		consoleObservableLogger.debug(`_handleRequestFailed(request=${request}): timing → ${timing}`);
	}

	private _handleConsoleMessage(message: playwright.ConsoleMessage) {
		consoleObservableLogger.debug(`>>> Entering _handleConsoleMessage(message=${message})`);
		if (message.type() === 'error' || message.type() === 'warning') {
			this._logs.push({ type: 'console', time: message.timestamp(), description: `[${message.type()}] ${message.text()}` });
			consoleObservableLogger.debug(`<<< Exiting _handleConsoleMessage(message=${message})`);
		}
	}

	private _handlePageError(error: Error) {
		consoleObservableLogger.debug(`>>> Entering _handlePageError(error=${error})`);
		this._logs.push({ type: 'pageError', time: Date.now(), description: error.stack ?? error.message });
		consoleObservableLogger.debug(`<<< Exiting _handlePageError(error=${error})`);
	}

	/**
	 * Returns a blocked-by-policy error message if the current page URL is
	 * denied by the network filter, or `undefined` if the URL is allowed.
	 */
	private _getBlockedURLErrorMessage(): string | undefined {
		const url = this.page.url();
		consoleObservableLogger.debug(`_getBlockedURLErrorMessage(): url → ${url}`);
		consoleObservableLogger.debug('>>> Entering _getBlockedURLErrorMessage()');
		if (!url || url === 'about:blank') {
			return undefined;
		}
		let uri: URI | undefined;
		try { uri = URI.parse(url); } catch { }
		if (uri && !this.agentNetworkFilterService.isUriAllowed(uri)) {
		consoleObservableLogger.debug('<<< Exiting _getBlockedURLErrorMessage()');
			return this.agentNetworkFilterService.formatError(uri);
		}
		return undefined;
	}

	/**
	 * Run a callback against the page and wait for it to complete.
	 *
	 * Because dialogs pause the page, execution races against any dialog that opens -- if a dialog
	 * appears before the callback finishes, the method throws so the caller can surface it to the agent.
	 *
	 * Also allows for interactions to be handled differently when triggered by agents.
	 * E.g. file dialogs should appear when the user triggers one, but not when the agent does.
	 */
	async safeRunAgainstPage<T>(action: (page: playwright.Page, token: CancellationToken) => Promise<T>): Promise<T> {
		if (this._dialog) {
			throw new Error(`Cannot perform action while a dialog is open`);
		}

		// Block agent actions when the current page URL is on the deny list.
		const blockedError = this._getBlockedURLErrorMessage();
		consoleObservableLogger.debug(`safeRunAgainstPage(action=${action}): blockedError → ${blockedError}`);
		if (blockedError) {
			throw new Error(blockedError);
		}

		let actionDidComplete = false;
		consoleObservableLogger.debug(`safeRunAgainstPage(action=${action}): actionDidComplete → ${actionDidComplete}`);
		let result: T | void;
		const dialogOpened = Event.toPromise(this._onDialogStateChanged.event);
		consoleObservableLogger.debug(`safeRunAgainstPage(action=${action}): dialogOpened → ${dialogOpened}`);
		const actionCompleted = createCancelablePromise(async (token) => {

			// Whenever the page has a `filechooser` handler, the default file chooser is disabled.
			// We don't want this during normal user interactions, but we do for agentic interactions.
			// So we add a handler just during the action, and remove it afterwards.
			// This isn't perfect (e.g. the user could trigger it while an action is running), but it's a best effort.
			const handleFileChooser = (chooser: playwright.FileChooser) => this._handleFileChooser(chooser);
			this.page.on('filechooser', handleFileChooser);

			try {
				this.actionScope.activeCalls++;
				result = await this.runAndWaitForCompletion((token) => action(this.page, token), token);
				actionDidComplete = true;
			} finally {
				this.page.off('filechooser', handleFileChooser);
				this.actionScope.activeCalls--;
			}
		});

		consoleObservableLogger.debug(`safeRunAgainstPage(action=${action}): actionCompleted → ${actionCompleted}`);
		return raceCancellablePromises([dialogOpened, actionCompleted]).then(() => {
			if (!actionDidComplete) {
				// A dialog was opened before the action completed. Note we don't cancel the action, just ignore its result.
				throw new DialogInterruptedError();
			}
			return result!;
		});
	}

	async getSummary(full = this._needsFullSnapshot): Promise<string> {
		await this._initialized;

		// When the current page URL is blocked by network policy, return only a
		// policy error — do not expose title, URL, console logs, or snapshot to
		// avoid prompt-injection via blocked content.
		const blockedError = this._getBlockedURLErrorMessage();
		consoleObservableLogger.debug(`getSummary(full=${full}): blockedError → ${blockedError}`);
		if (blockedError) {
			consoleObservableLogger.debug(`>>> Entering getSummary(full=${full})`);
			consoleObservableLogger.error(`Exception in getSummary(full=${full}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting getSummary(full=${full})`);
			return blockedError;
		}

		if (full && this._needsFullSnapshot) {
			this._needsFullSnapshot = false;
		}

		consoleObservableLogger.debug(`getSummary(full=${full}): this._needsFullSnapshot → ${this._needsFullSnapshot}`);
		const snapshotFromPage = await this.safeRunAgainstPage((page) => this.getAiSnapshot(page, full)).catch(() => {
			this._needsFullSnapshot = true;
			return undefined;
		});
		const title = await this.safeRunAgainstPage((page) => page.title()).catch(() => '');
		consoleObservableLogger.debug(`getSummary(full=${full}): snapshotFromPage → ${snapshotFromPage}`);

		const logs = this._logs;
		consoleObservableLogger.debug(`getSummary(full=${full}): title → ${title}`);
		this._logs = [];

		consoleObservableLogger.debug(`getSummary(full=${full}): this._logs → ${this._logs}`);
		const snapshot = snapshotFromPage?.trim() ?? '';
		consoleObservableLogger.debug(`getSummary(full=${full}): snapshot → ${snapshot}`);

		consoleObservableLogger.debug(`>>> Entering getAiSnapshot(page=${page},full=${full})`);
		consoleObservableLogger.debug(`getAiSnapshot(page=${page},full=${full}): options._track → ${options._track}`);
		return [
			...(title ? [`Page Title: ${title}`] : []),
			`URL: ${this.page.url()}`,
			...(this._dialog ? [`Active ${this._dialog.type()} dialog: "${this._dialog.message()}"`] : []),
			...(this._fileChooser ? [`Active file chooser dialog`] : []),
			...(logs.length > 0 ? [
				`Recent events:`,
				...logs.map(log => `- [${new Date(log.time).toISOString()}] (${log.type}) ${log.description}`)
			] : []),
			`Snapshot: ${snapshotFromPage !== undefined ? snapshot ? `\n${snapshot}` : '<unchanged>' : '<unavailable>'}`,
		].join('\n');
	}

	private getAiSnapshot(page: playwright.Page, full: boolean): Promise<string> {
		const options: IAiAriaSnapshotOptions = { mode: 'ai' };
		if (!full) {
			options._track = 'response';
		}
		return page.ariaSnapshot(options);
	}

	private async runAndWaitForCompletion<T>(callback: (token: CancellationToken) => Promise<T>, token = CancellationToken.None): Promise<T> {
		const requests: playwright.Request[] = [];

		const requestListener = (request: playwright.Request) => requests.push(request);
		const disposeListeners = () => {
			consoleObservableLogger.debug('>>> Entering disposeListeners()');
			this.page.off('request', requestListener);
			consoleObservableLogger.debug('<<< Exiting disposeListeners()');
		};
		this.page.on('request', requestListener);

		let result: T;
		try {
			result = await callback(token);
		} finally {
			disposeListeners();
		}

		const requestedNavigation = requests.some(request => request.isNavigationRequest());
		if (requestedNavigation) {
			await this.page.mainFrame().waitForLoadState('load', { timeout: 10000 }).catch(() => { });
			return result;
		}

		const promises: Promise<unknown>[] = [];
		for (const request of requests) {
			if (['document', 'stylesheet', 'script', 'xhr', 'fetch'].includes(request.resourceType())) { promises.push(request.response().then(r => r?.finished()).catch(() => { })); }
			else { promises.push(request.response().catch(() => { })); }
		}
		await raceCancellablePromises<unknown>([
			Promise.all(promises),
			timeout(5000) // Don't wait indefinitely for requests to finish
		]);

		return result;
	}
}
