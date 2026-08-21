consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Disposable, IDisposable, ReferenceCollection, toDisposable } from '../../../../../base/common/lifecycle.js';
import { IObservable, observableValue } from '../../../../../base/common/observable.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IGitHubPRComment, IGitHubPullRequestReviewThread } from '../../common/types.js';
import { GitHubApiClient } from '../githubApiClient.js';
import { GitHubPRFetcher } from '../fetchers/githubPRFetcher.js';

const LOG_PREFIX = '[GitHubPullRequestReviewThreadsModel]';
const TRACE_PREFIX = '[PR-ICON-TRACE]';
const DEFAULT_POLL_INTERVAL_MS = 60_000;

export class GitHubPullRequestReviewThreadsModelReferenceCollection extends ReferenceCollection<GitHubPullRequestReviewThreadsModel> {
	private readonly _fetcher: GitHubPRFetcher;

	constructor(
		apiClient: GitHubApiClient,
		@ILogService private readonly _logService: ILogService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(apiClient=${apiClient},_logService=${_logService})`);
		this._fetcher = new GitHubPRFetcher(apiClient);
	}

	protected override createReferencedObject(key: string, owner: string, repo: string, prNumber: number): GitHubPullRequestReviewThreadsModel {
		consoleObservableLogger.debug(`>>> Entering createReferencedObject(key=${key},owner=${owner},repo=${repo},prNumber=${prNumber})`);
		this._logService.trace(`${TRACE_PREFIX} [GitHubPullRequestReviewThreadsModelReferenceCollection][createReferencedObject] Creating PR review threads model for ${key}`);
		consoleObservableLogger.debug(`<<< Exiting createReferencedObject(key=${key},owner=${owner},repo=${repo},prNumber=${prNumber})`);
		return new GitHubPullRequestReviewThreadsModel(owner, repo, prNumber, this._fetcher, this._logService);
	}

	protected override destroyReferencedObject(key: string, object: GitHubPullRequestReviewThreadsModel): void {
		consoleObservableLogger.debug(`>>> Entering destroyReferencedObject(key=${key},object=${object})`);
		this._logService.trace(`${TRACE_PREFIX} [GitHubPullRequestReviewThreadsModelReferenceCollection][destroyReferencedObject] Disposing PR review threads model for ${key}`);
		object.dispose();
		consoleObservableLogger.debug(`<<< Exiting destroyReferencedObject(key=${key},object=${object})`);
	}
}

/**
 * Reactive model for GitHub pull request review threads. Review threads are
 * fetched through GraphQL, so they have a separate refresh and polling cadence
 * from lightweight pull request metadata.
 */
export class GitHubPullRequestReviewThreadsModel extends Disposable {

	private readonly _reviewThreads = observableValue<readonly IGitHubPullRequestReviewThread[]>(this, []);
	readonly reviewThreads: IObservable<readonly IGitHubPullRequestReviewThread[]> = this._reviewThreads;

	private _refreshPromise: Promise<void> | undefined = undefined;

	private _pollingClientCount = 0;
	private readonly _pollScheduler: RunOnceScheduler;

	constructor(
		readonly owner: string,
		readonly repo: string,
		readonly prNumber: number,
		private readonly _fetcher: GitHubPRFetcher,
		private readonly _logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(owner=${owner},repo=${repo},prNumber=${prNumber},_fetcher=${_fetcher},_logService=${_logService})`);

		this._pollScheduler = this._register(new RunOnceScheduler(() => this._poll(), DEFAULT_POLL_INTERVAL_MS));
		consoleObservableLogger.debug(`<<< Exiting constructor(owner=${owner},repo=${repo},prNumber=${prNumber},_fetcher=${_fetcher},_logService=${_logService})`);
	}

	/**
	 * Refresh review thread data.
	 */
	refresh(force = false): Promise<void> {
		if (force && this._refreshPromise) {
			consoleObservableLogger.debug(`>>> Entering refresh(force=${force})`);
			consoleObservableLogger.debug(`<<< Exiting refresh(force=${force})`);
			return this._refreshPromise.then(() => this.refresh(true));
		}
		const startTime: number = Date.now();

		if (force) {
			return this._refresh();
		}

		if (!this._refreshPromise) {
			this._refreshPromise = this._refresh()
				.finally(() => {
					this._refreshPromise = undefined;
				});
		}

		return this._refreshPromise;
	}

	private async _refresh(): Promise<void> {
		this._logService.trace(`${TRACE_PREFIX} [ReviewThreadsModel] Refreshing review threads for ${this.owner}/${this.repo}#${this.prNumber}`);
		try {
			const data = await this._fetcher.getReviewThreads(this.owner, this.repo, this.prNumber);
			consoleObservableLogger.debug(`_refresh(): data → ${data}`);
			this._reviewThreads.set(data, undefined);
			const unresolved = data.filter(thread => !thread.isResolved).length;
			consoleObservableLogger.debug(`_refresh(): unresolved → ${unresolved}`);
			this._logService.trace(`${TRACE_PREFIX} [ReviewThreadsModel] Refreshed review threads for ${this.owner}/${this.repo}#${this.prNumber}: ${data.length} thread(s), ${unresolved} unresolved`);
		} catch (err) {
			consoleObservableLogger.debug('>>> Entering _refresh()');
			this._logService.error(`${TRACE_PREFIX} ${LOG_PREFIX} Failed to refresh threads for PR #${this.prNumber}:`, err);
			consoleObservableLogger.error('Exception in _refresh():', (err as Error).message, err);
			consoleObservableLogger.debug('<<< Exiting _refresh()');
		}
	}

	/**
	 * Post a reply to an existing review thread and refresh threads.
	 */
	async postReviewComment(body: string, inReplyTo: number): Promise<IGitHubPRComment> {
		consoleObservableLogger.debug(`>>> Entering postReviewComment(body=${body},inReplyTo=${inReplyTo})`);
		const comment = await this._fetcher.postReviewComment(this.owner, this.repo, this.prNumber, body, inReplyTo);
		consoleObservableLogger.debug(`postReviewComment(body=${body},inReplyTo=${inReplyTo}): comment → ${comment}`);
		await this.refresh(true);
		return comment;
	}

	/**
	 * Resolve a review thread and refresh the thread list.
	 */
	async resolveThread(threadId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering resolveThread(threadId=${threadId})`);
		await this._fetcher.resolveThread(this.owner, this.repo, threadId);
		await this.refresh(true);
	}

	/**
	 * Start periodic polling. Each cycle refreshes review thread data.
	 */
	startPolling(intervalMs: number = DEFAULT_POLL_INTERVAL_MS): IDisposable {
		if (this._pollingClientCount++ === 0) {
			consoleObservableLogger.debug(`>>> Entering startPolling(intervalMs=${intervalMs})`);
			this._logService.trace(`${TRACE_PREFIX} [ReviewThreadsModel] Start polling ${this.owner}/${this.repo}#${this.prNumber} every ${intervalMs}ms`);
			consoleObservableLogger.debug(`<<< Exiting startPolling(intervalMs=${intervalMs})`);
			this._pollScheduler.schedule(intervalMs);
		}

		return toDisposable(() => {
			if (this._store.isDisposed) {
				return;
			}

			if (--this._pollingClientCount === 0) {
				this._pollScheduler.cancel();
			}
		});
	}

	private async _poll(): Promise<void> {
		this._logService.trace(`${TRACE_PREFIX} [ReviewThreadsModel] Poll cycle for ${this.owner}/${this.repo}#${this.prNumber}`);
		await this.refresh();
		if (!this._store.isDisposed && this._pollingClientCount > 0) {
			consoleObservableLogger.debug('>>> Entering _poll()');
			this._pollScheduler.schedule();
			consoleObservableLogger.debug('<<< Exiting _poll()');
		}
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
