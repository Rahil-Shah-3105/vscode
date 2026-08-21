/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { autorun, derived, IObservable, ISettableObservable, observableSignalFromEvent, observableValue } from '../../../../base/common/observable.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IChatWidgetService } from '../../../../workbench/contrib/chat/browser/chat.js';
import { whenChatWidgetForSession } from '../../chat/browser/chatWidgetUtils.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { SessionStatus } from '../../../services/sessions/common/session.js';
import { IGitHubService } from '../../github/browser/githubService.js';
import { GitHubPullRequestCIModel } from '../../github/browser/models/githubPullRequestCIModel.js';
import { GitHubCheckStatus, OPEN_PULL_REQUEST_ACTION_ID } from '../../github/common/types.js';
import { getFailedChecks, submitFixCIChecks } from '../../changes/browser/checksActions.js';
import { AgentFeedbackKind, AgentFeedbackState, IAgentFeedbackService } from '../../agentFeedback/browser/agentFeedbackService.js';
import type { ISessionChatPillsDebugData } from '../../chat/browser/sessionChatInputToolbarDebug.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ISessionInputBanner, SessionInputBannerWidget } from './sessionInputBannerWidget.js';

/** Persisted set of session ids whose CI banner the user dismissed. */
const STORAGE_KEY_CI_DISMISSED = 'sessions.inputBanners.ci.dismissed';
/** Persisted set of session ids whose comments banner the user dismissed. */
const STORAGE_KEY_COMMENTS_DISMISSED = 'sessions.inputBanners.comments.dismissed';

/**
 * Feedback kinds that originate from a review the user triages (a pull request
 * review or an in-product code review), matching the comments surfaced to the
 * agent via the `viewUnreviewedComments` tool.
 */
const REVIEWABLE_KINDS: ReadonlySet<AgentFeedbackKind> = new Set([AgentFeedbackKind.PRReview, AgentFeedbackKind.AgentReview]);

interface ICIBannerState {
	readonly sessionId: string;
	readonly sessionResource: URI;
	readonly failed: number;
	/** Number of checks that have completed (succeeded or failed). */
	readonly completed: number;
	/** Number of checks still running or queued. */
	readonly pending: number;
	readonly ciModel?: GitHubPullRequestCIModel;
	readonly debug?: true;
}

interface ICommentsBannerState {
	readonly sessionId: string;
	readonly sessionResource: URI;
	readonly count: number;
	/** Whether all counted comments are PR reviews, all are agent reviews, or mixed. */
	readonly kind: 'pr' | 'agent' | 'mixed';
	readonly firstCommentId: string;
	readonly debug?: true;
}

/**
 * Hosts the banners that render directly above the active session's chat input:
 * a CI failures banner and a created-comments banner. Each banner can be
 * permanently dismissed per session.
 *
 * The host is owned by the session's chat view and only shows content while
 * that view is the active session (driven via {@link setActive}); the CI model
 * and feedback are read for the active session.
 */
export class SessionInputBanners extends Disposable {

	readonly domNode: HTMLElement;

	private readonly _ciSlot: HTMLElement;
	private readonly _commentsSlot: HTMLElement;

	private readonly _ciContent = this._register(new MutableDisposable<DisposableStore>());
	private readonly _commentsContent = this._register(new MutableDisposable<DisposableStore>());

	private readonly _active = observableValue<boolean>(this, false);
	private readonly _debugData = observableValue<ISessionChatPillsDebugData | undefined>(this, undefined);

	private readonly _ciDismissed = observableValue<ReadonlySet<string>>(this, new Set());
	private readonly _commentsDismissed = observableValue<ReadonlySet<string>>(this, new Set());

	private _feedbackChanged!: IObservable<void>;

	/**
	 * The session whose banners should be shown, or undefined when inactive or
	 * while the session/chat is still in progress. Banners only surface once the
	 * session has completed so they don't distract from a running agent.
	 */
	private readonly _session = derived(this, reader => {
		if (!this._active.read(reader)) {
			return undefined;
		}
		const session = this.sessionsService.activeSession.read(reader);
		if (!session || session.status.read(reader) !== SessionStatus.Completed) {
			return undefined;
		}
		return session;
	});

	private readonly _ciState: IObservable<ICIBannerState | undefined> = derived(this, reader => {
		const debugData = this._debugData.read(reader);
		if (debugData) {
			return debugData.ciFailed > 0
				? { sessionId: 'debug', sessionResource: URI.from({ scheme: 'session-chat-pills-debug', path: '/ci' }), failed: debugData.ciFailed, completed: debugData.ciFailed, pending: debugData.ciPending, debug: true }
				: undefined;
		}
		const session = this._session.read(reader);
		if (!session || this._ciDismissed.read(reader).has(session.sessionId)) {
			return undefined;
		}
		const ciModel = this.gitHubService.activeSessionPullRequestCIObs.read(reader);
		if (!ciModel) {
			return undefined;
		}
		// Once the user has requested a CI fix for the current PR head commit,
		// hide the entire banner until a new commit lands on the PR.
		if (ciModel.fixRequested.read(reader)) {
			return undefined;
		}
		const checks = ciModel.checks.read(reader);
		const failed = getFailedChecks(checks).length;
		if (failed === 0) {
			return undefined;
		}
		const completed = checks.filter(check => check.status === GitHubCheckStatus.Completed).length;
		const pending = checks.length - completed;
		return { sessionId: session.sessionId, sessionResource: session.resource, failed, completed, pending, ciModel };
	});

	private readonly _commentsState: IObservable<ICommentsBannerState | undefined> = derived(this, reader => {
		const debugData = this._debugData.read(reader);
		if (debugData) {
			const count = debugData.prFeedback + debugData.agentFeedback;
			if (count === 0) {
				return undefined;
			}
			const kind = debugData.prFeedback > 0 && debugData.agentFeedback > 0
				? 'mixed'
				: debugData.prFeedback > 0 ? 'pr' : 'agent';
			return { sessionId: 'debug', sessionResource: URI.from({ scheme: 'session-chat-pills-debug', path: '/feedback' }), count, kind, firstCommentId: 'debug', debug: true };
		}
		const session = this._session.read(reader);
		if (!session || this._commentsDismissed.read(reader).has(session.sessionId)) {
			return undefined;
		}
		this._feedbackChanged.read(reader);
		const created = this.feedbackService.getFeedback(session.resource)
			.filter(item => item.state === AgentFeedbackState.Created && REVIEWABLE_KINDS.has(item.kind));
		if (created.length === 0) {
			return undefined;
		}
		const allPR = created.every(item => item.kind === AgentFeedbackKind.PRReview);
		const allAgent = created.every(item => item.kind === AgentFeedbackKind.AgentReview);
		const kind = allPR ? 'pr' : allAgent ? 'agent' : 'mixed';
		return { sessionId: session.sessionId, sessionResource: session.resource, count: created.length, kind, firstCommentId: created[0].id };
	});

	constructor(
		@ISessionsService private readonly sessionsService: ISessionsService,
		@IGitHubService private readonly gitHubService: IGitHubService,
		@IAgentFeedbackService private readonly feedbackService: IAgentFeedbackService,
		@ICommandService private readonly commandService: ICommandService,
		@IStorageService private readonly storageService: IStorageService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ILogService private readonly logService: ILogService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
	) {
		super();

		this.domNode = dom.$('.session-input-banners');
		this._ciSlot = dom.append(this.domNode, dom.$('.session-input-banner-slot'));
		this._commentsSlot = dom.append(this.domNode, dom.$('.session-input-banner-slot'));

		this._feedbackChanged = observableSignalFromEvent(this, this.feedbackService.onDidChangeFeedback);

		// Load persisted dismissal state and keep it in sync with other windows/profiles.
		this._ciDismissed.set(this._readDismissed(STORAGE_KEY_CI_DISMISSED), undefined);
		this._commentsDismissed.set(this._readDismissed(STORAGE_KEY_COMMENTS_DISMISSED), undefined);
		this._register(this.storageService.onDidChangeValue(StorageScope.PROFILE, STORAGE_KEY_CI_DISMISSED, this._store)(() => {
			this._ciDismissed.set(this._readDismissed(STORAGE_KEY_CI_DISMISSED), undefined);
		}));
		this._register(this.storageService.onDidChangeValue(StorageScope.PROFILE, STORAGE_KEY_COMMENTS_DISMISSED, this._store)(() => {
			this._commentsDismissed.set(this._readDismissed(STORAGE_KEY_COMMENTS_DISMISSED), undefined);
		}));

		this._register(autorun(reader => this._renderCIBanner(this._ciState.read(reader))));
		this._register(autorun(reader => this._renderCommentsBanner(this._commentsState.read(reader))));
	}

	/** Marks whether the owning chat view is the active session. */
	setActive(active: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setActive(active=${active})`);
		this._active.set(active, undefined);
		consoleObservableLogger.debug(`<<< Exiting setActive(active=${active})`);
	}

	setDebugData(data: ISessionChatPillsDebugData | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setDebugData(data=${data})`);
		this._debugData.set(data, undefined);
		consoleObservableLogger.debug(`<<< Exiting setDebugData(data=${data})`);
	}

	private _renderCIBanner(state: ICIBannerState | undefined): void {
		const store = this._ciContent.value = new DisposableStore();
		consoleObservableLogger.debug(`_renderCIBanner(state=${state}): store → ${store}`);
		dom.clearNode(this._ciSlot);
		if (!state) {
			consoleObservableLogger.debug(`>>> Entering _renderCIBanner(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting _renderCIBanner(state=${state})`);
			return;
		}

		const failedText = state.completed === 1
			? localize('ci.oneCheckFailed', "1 check failed")
			: localize('ci.checksFailed', "{0} out of {1} checks failed", state.failed, state.completed);
		const text = state.pending > 0
			? localize('ci.checksFailedPending', "{0}, {1} pending", failedText, state.pending)
			: failedText;

		this._renderBanner(this._ciSlot, store, {
			icon: Codicon.warning,
			accent: true,
			text,
			ariaLabel: text,
			dismissTooltip: localize('ci.dismiss', "Hide for this session"),
			actions: [
				{
					label: localize('ci.fixChecks', "Fix Checks"),
					primary: true,
					waitUntilReady: () => state.debug ? Promise.resolve(true) : this._waitForChatModel(state.sessionResource),
					run: () => state.debug ? undefined : this._fixChecks(state),
				},
				{
					label: localize('ci.revealChecks', "Reveal"),
					run: () => { if (!state.debug) { void this._executeCommand(OPEN_PULL_REQUEST_ACTION_ID); } },
				},
			],
			dismiss: () => { if (!state.debug) { this._dismiss(STORAGE_KEY_CI_DISMISSED, this._ciDismissed, state.sessionId); } },
		});
	}

	private _renderCommentsBanner(state: ICommentsBannerState | undefined): void {
		const store = this._commentsContent.value = new DisposableStore();
		consoleObservableLogger.debug(`_renderCommentsBanner(state=${state}): store → ${store}`);
		dom.clearNode(this._commentsSlot);
		if (!state) {
			consoleObservableLogger.debug(`>>> Entering _renderCommentsBanner(state=${state})`);
			consoleObservableLogger.error(`Exception in _renderCommentsBanner(state=${state}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _renderCommentsBanner(state=${state})`);
			return;
		}

		const text = this._commentsBannerText(state.kind, state.count);

		this._renderBanner(this._commentsSlot, store, {
			icon: Codicon.commentDiscussion,
			accent: false,
			text,
			ariaLabel: text,
			dismissTooltip: localize('comments.dismiss', "Hide for this session"),
			actions: [
				{
					label: localize('comments.address', "Address Comments"),
					primary: true,
					waitUntilReady: () => state.debug ? Promise.resolve(true) : this._waitForChatModel(state.sessionResource),
					run: () => state.debug ? undefined : this._addressComments(state.sessionResource).catch(err => this.logService.error('[SessionInputBanners] Failed to address comments', err)),
				},
				{
					label: localize('comments.reveal', "Reveal"),
					run: () => { if (!state.debug) { this._revealComment(state.sessionResource, state.firstCommentId); } },
				},
			],
			dismiss: () => { if (!state.debug) { this._dismiss(STORAGE_KEY_COMMENTS_DISMISSED, this._commentsDismissed, state.sessionId); } },
		});
	}

	private _renderBanner(container: HTMLElement, store: DisposableStore, banner: ISessionInputBanner): void {
		consoleObservableLogger.debug(`>>> Entering _renderBanner(container=${container},store=${store},banner=${banner})`);
		const widget = store.add(this.instantiationService.createInstance(SessionInputBannerWidget, banner));
		consoleObservableLogger.debug(`_renderBanner(container=${container},store=${store},banner=${banner}): widget → ${widget}`);
		container.appendChild(widget.domNode);
		consoleObservableLogger.debug(`<<< Exiting _renderBanner(container=${container},store=${store},banner=${banner})`);
	}

	private _commentsBannerText(kind: 'pr' | 'agent' | 'mixed', count: number): string {
		switch (kind) {
			case 'pr':
				return count === 1
					? localize('comments.pr.one', "1 PR comment")
					: localize('comments.pr.many', "{0} PR comments", count);
			case 'agent':
				return count === 1
					? localize('comments.agent.one', "1 agent comment")
					: localize('comments.agent.many', "{0} agent comments", count);
			case 'mixed':
				consoleObservableLogger.debug(`<<< Exiting _commentsBannerText(kind=${kind},count=${count})`);
				return count === 1
					? localize('comments.one', "1 comment")
					: localize('comments.many', "{0} comments", count);
		}
	}

	private async _executeCommand(commandId: string): Promise<void> {
		try {
			await this.commandService.executeCommand(commandId);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering _executeCommand(commandId=${commandId})`);
			this.logService.error('[SessionInputBanners] command failed', commandId, err);
			consoleObservableLogger.error(`Exception in _executeCommand(commandId=${commandId}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _executeCommand(commandId=${commandId})`);
		}
	}

	private async _fixChecks(state: ICIBannerState): Promise<void> {
		const widget = this.chatWidgetService.getWidgetBySessionResource(state.sessionResource);
		consoleObservableLogger.debug(`_fixChecks(state=${state}): widget → ${widget}`);
		if (!widget || !state.ciModel) {
			consoleObservableLogger.debug(`>>> Entering _fixChecks(state=${state})`);
			this.logService.error('[SessionInputBanners] Cannot fix CI checks: chat model is not loaded for session', state.sessionResource.toString());
			consoleObservableLogger.debug(`<<< Exiting _fixChecks(state=${state})`);
			return;
		}

		await submitFixCIChecks(state.ciModel, widget);
	}

	private async _waitForChatModel(sessionResource: URI): Promise<boolean> {
		const widget = await whenChatWidgetForSession(this.chatWidgetService, sessionResource);
		consoleObservableLogger.debug(`_waitForChatModel(sessionResource=${sessionResource}): widget → ${widget}`);
		if (widget) {
			consoleObservableLogger.debug(`>>> Entering _waitForChatModel(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _waitForChatModel(sessionResource=${sessionResource})`);
			return true;
		}

		this.logService.error('[SessionInputBanners] Chat model did not load for session', sessionResource.toString());
		return false;
	}

	private async _addressComments(sessionResource: URI): Promise<void> {
		// Accept the reviewable comments surfaced in the banner so they become
		// attachable feedback, then submit them to the agent. This mirrors the
		// agent feedback editor overlay's Submit button: rather than sending a
		// bare `/act-on-feedback` command, the accepted feedback items are
		// attached to the request so the agent receives the comments.
		const created = this.feedbackService.getFeedback(sessionResource)
			.filter(item => item.state === AgentFeedbackState.Created && REVIEWABLE_KINDS.has(item.kind));
		for (const item of created) {
			consoleObservableLogger.debug(`>>> Entering _addressComments(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _addressComments(sessionResource=${sessionResource})`);
			this.feedbackService.acceptFeedback(sessionResource, item.id);
		}

		const submitted = await this.feedbackService.submitFeedback(sessionResource);
		consoleObservableLogger.debug(`_addressComments(sessionResource=${sessionResource}): submitted → ${submitted}`);
		if (!submitted) {
			this.logService.error('[SessionInputBanners] Failed to submit feedback for session', sessionResource.toString());
		}
	}

	private _revealComment(sessionResource: URI, commentId: string): void {
		consoleObservableLogger.debug(`>>> Entering _revealComment(sessionResource=${sessionResource},commentId=${commentId})`);
		this.feedbackService.revealFeedback(sessionResource, commentId).catch(err => this.logService.error('[SessionInputBanners] Failed to reveal comment', err));
		consoleObservableLogger.error(`Exception in _revealComment(sessionResource=${sessionResource},commentId=${commentId}): (no error binding)`);
	}

	private _dismiss(storageKey: string, observable: ISettableObservable<ReadonlySet<string>>, sessionId: string): void {
		const next = new Set(observable.get());
		next.add(sessionId);
		this.storageService.store(storageKey, JSON.stringify([...next]), StorageScope.PROFILE, StorageTarget.USER);
		observable.set(next, undefined);
	}

	private _readDismissed(storageKey: string): ReadonlySet<string> {
		const raw = this.storageService.get(storageKey, StorageScope.PROFILE);
		consoleObservableLogger.debug(`_readDismissed(storageKey=${storageKey}): raw → ${raw}`);
		if (!raw) {
			consoleObservableLogger.debug(`>>> Entering _readDismissed(storageKey=${storageKey})`); const _start = Date.now();
			consoleObservableLogger.debug(`<<< Exiting _readDismissed(storageKey=${storageKey})`);
			return new Set();
		}
		try {
			const parsed = JSON.parse(raw);
			consoleObservableLogger.debug(`_readDismissed(storageKey=${storageKey}): parsed → ${parsed}`);
			return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : new Set();
		} catch {
			consoleObservableLogger.info(`_readDismissed(storageKey=${storageKey}): API call took ${Date.now() - _start} ms`);
			return new Set();
		}
	}
}
