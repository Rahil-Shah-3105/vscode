consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { autorun, derivedOpts, IObservable, ISettableObservable, observableValue } from '../../../../base/common/observable.js';
import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IRange, Range } from '../../../../editor/common/core/range.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IGitHubService } from '../../github/browser/githubService.js';
import { ISessionsManagementService } from '../../../services/sessions/common/sessionsManagement.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
// --- Types -------------------------------------------------------------------

export interface ICodeReviewSuggestion {
	readonly edits: readonly ICodeReviewSuggestionChange[];
}

export interface ICodeReviewSuggestionChange {
	readonly range: IRange;
	readonly newText: string;
	readonly oldText: string;
}

// --- PR Review Types ---------------------------------------------------------

export const enum PRReviewStateKind {
	None = 'none',
	Loading = 'loading',
	Loaded = 'loaded',
	Error = 'error',
}

export type IPRReviewState =
	| { readonly kind: PRReviewStateKind.None }
	| { readonly kind: PRReviewStateKind.Loading }
	| { readonly kind: PRReviewStateKind.Loaded; readonly comments: readonly IPRReviewComment[] }
	| { readonly kind: PRReviewStateKind.Error; readonly reason: string };

export interface IPRReviewComment {
	readonly id: string;
	readonly uri: URI;
	readonly range: IRange;
	readonly body: string;
	readonly author: string;
}

// --- Service Interface -------------------------------------------------------

export const ICodeReviewService = createDecorator<ICodeReviewService>('codeReviewService');

export interface ICodeReviewService {
	readonly _serviceBrand: undefined;

	/**
	 * Get the observable PR review state for a session.
	 * Returns unresolved review comments from the PR associated with the session.
	 */
	getPRReviewState(sessionResource: URI): IObservable<IPRReviewState>;

	/**
	 * Resolve a PR review thread on GitHub and remove it from local state.
	 */
	resolvePRReviewThread(sessionResource: URI, threadId: string): Promise<void>;

	/**
	 * Mark a PR review comment as locally converted to agent feedback.
	 * The comment is hidden from the PR review state until the session is
	 * cleaned up.
	 */
	markPRReviewCommentConverted(sessionResource: URI, commentId: string): void;

	/**
	 * Dismiss a PR review comment so it no longer appears in the review state.
	 * Used when the user deletes the comment's pending agent-feedback mirror
	 * from the `viewUnreviewedComments` confirmation: without suppressing the
	 * source comment the mirror would be seeded again. Like
	 * {@link markPRReviewCommentConverted} this is a local, in-memory filter that
	 * does not touch GitHub and is reset when the session is cleaned up.
	 */
	dismissPRReviewComment(sessionResource: URI, commentId: string): void;
}

// --- Implementation ----------------------------------------------------------

interface IPRSessionReviewData {
	readonly state: ISettableObservable<IPRReviewState>;
}

export class CodeReviewService extends Disposable implements ICodeReviewService {

	declare readonly _serviceBrand: undefined;

	private readonly _prReviewBySession = new Map<string, IPRSessionReviewData>();
	/**
	 * PR review comment IDs that have been locally handled — converted to agent
	 * feedback or dismissed from the `viewUnreviewedComments` confirmation — and
	 * are therefore hidden from the PR review state (per session).
	 */
	private readonly _convertedPRCommentsBySession = new Map<string, Set<string>>();

	constructor(
		@ILogService private readonly _logService: ILogService,
		@IGitHubService private readonly _gitHubService: IGitHubService,
		@ISessionsManagementService private readonly _sessionsManagementService: ISessionsManagementService,
		@ISessionsService private readonly _sessionsService: ISessionsService,
	) {
		super();
		this._registerSessionListeners();

		const activeSessionResourceObs = derivedOpts({ equalsFn: isEqual }, reader => {
			return this._sessionsService.activeSession.read(reader)?.resource;
		});

		// Subscribe to the active session's PR review threads model and project
		// review threads into per-session PR review state. The model lifetime is
		// owned by `IGitHubService.activeSessionPullRequestReviewThreadsObs`; we
		// only consume it here.
		this._register(autorun(reader => {
			const activeSessionResource = activeSessionResourceObs.read(reader);
			consoleObservableLogger.debug(`constructor(_logService=${_logService},_gitHubService=${_gitHubService},_sessionsManagementService=${_sessionsManagementService},_sessionsService=${_sessionsService}): activeSessionResource → ${activeSessionResource}`);
			if (!activeSessionResource) {
				return;
			}

			const reviewThreadsModel = this._gitHubService.activeSessionPullRequestReviewThreadsObs.read(reader);
			consoleObservableLogger.debug(`constructor(_logService=${_logService},_gitHubService=${_gitHubService},_sessionsManagementService=${_sessionsManagementService},_sessionsService=${_sessionsService}): reviewThreadsModel → ${reviewThreadsModel}`);
			if (!reviewThreadsModel) {
				return;
			}

			const data = this._getOrCreatePRReviewData(activeSessionResource);
			consoleObservableLogger.debug(`constructor(_logService=${_logService},_gitHubService=${_gitHubService},_sessionsManagementService=${_sessionsManagementService},_sessionsService=${_sessionsService}): data → ${data}`);
			if (data.state.read(undefined).kind === PRReviewStateKind.None) {
				data.state.set({ kind: PRReviewStateKind.Loading }, undefined);
			}

			const session = this._sessionsManagementService.getSession(activeSessionResource);
			consoleObservableLogger.debug(`constructor(_logService=${_logService},_gitHubService=${_gitHubService},_sessionsManagementService=${_sessionsManagementService},_sessionsService=${_sessionsService}): session → ${session}`);
			const workspace = session?.workspace.read(undefined);
			consoleObservableLogger.debug(`constructor(_logService=${_logService},_gitHubService=${_gitHubService},_sessionsManagementService=${_sessionsManagementService},_sessionsService=${_sessionsService}): workspace → ${workspace}`);

			// Map review threads -> local state.
			reader.store.add(autorun(innerReader => {
				const threads = reviewThreadsModel.reviewThreads.read(innerReader);
				const converted = this._convertedPRCommentsBySession.get(activeSessionResource.toString());
				const comments: IPRReviewComment[] = [];

				for (const thread of threads) {
					if (thread.isResolved) {
						continue;
					}
					const threadId = String(thread.id);
					if (converted?.has(threadId)) {
						continue;
					}
					const baseUri = workspace?.folders[0]?.workingDirectory;
					if (!baseUri) {
						continue;
					}
					const fileUri = URI.joinPath(baseUri, thread.path);
					const line = thread.line ?? 1;
					const firstComment = thread.comments[0];
					comments.push({
						id: String(thread.id),
						uri: fileUri,
						range: new Range(line, 1, line, 1),
						body: firstComment?.body ?? '',
						author: firstComment?.author.login ?? '',
					});
				}

				data.state.set({ kind: PRReviewStateKind.Loaded, comments }, undefined);
			}));
		}));
	}

	private _registerSessionListeners(): void {
		this._register(this._sessionsManagementService.onDidChangeSessions(e => {
			consoleObservableLogger.debug('>>> Entering _registerSessionListeners()');
			// Dispose PR review state for removed or archived sessions.
			for (const session of [...e.removed, ...e.changed.filter(s => s.isArchived.get())]) {
				this._disposePRReview(session.resource);
				consoleObservableLogger.debug('<<< Exiting _registerSessionListeners()');
			}
		}));
	}

	getPRReviewState(sessionResource: URI): IObservable<IPRReviewState> {
		consoleObservableLogger.debug(`>>> Entering getPRReviewState(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getPRReviewState(sessionResource=${sessionResource})`);
		return this._getOrCreatePRReviewData(sessionResource).state;
	}

	async resolvePRReviewThread(sessionResource: URI, threadId: string): Promise<void> {
		const session = this._sessionsManagementService.getSession(sessionResource);
		consoleObservableLogger.debug(`resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): session → ${session}`);
		const gitHubInfo = session?.workspace.get()?.folders[0]?.gitRepository?.gitHubInfo.get();
		consoleObservableLogger.debug(`resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): gitHubInfo → ${gitHubInfo}`);
		if (gitHubInfo?.pullRequest) {
			consoleObservableLogger.debug(`>>> Entering resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId})`);
			const modelRef = this._gitHubService.createPullRequestReviewThreadsModelReference(gitHubInfo.owner, gitHubInfo.repo, gitHubInfo.pullRequest.number);
			try {
				consoleObservableLogger.debug(`resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): modelRef → ${modelRef}`);
				await modelRef.object.resolveThread(threadId);
			} catch (err) {
				consoleObservableLogger.error(`Exception in resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): ${(err as Error).message}`, err);
				this._logService.warn('[CodeReviewService] Failed to resolve PR thread on GitHub:', err);
			} finally {
				modelRef.dispose();
			}
		}

		// Remove from local state regardless of GitHub success
		const data = this._prReviewBySession.get(sessionResource.toString());
		consoleObservableLogger.debug(`resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): data → ${data}`);
		if (data) {
			const currentState = data.state.get();
			consoleObservableLogger.debug(`resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): currentState → ${currentState}`);
			if (currentState.kind === PRReviewStateKind.Loaded) {
				const filtered = currentState.comments.filter(c => c.id !== threadId);
				data.state.set({ kind: PRReviewStateKind.Loaded, comments: filtered }, undefined);
				consoleObservableLogger.debug(`resolvePRReviewThread(sessionResource=${sessionResource},threadId=${threadId}): filtered → ${filtered}`);
			}
		}
	}

	markPRReviewCommentConverted(sessionResource: URI, commentId: string): void {
		consoleObservableLogger.debug(`>>> Entering markPRReviewCommentConverted(sessionResource=${sessionResource},commentId=${commentId})`);
		this._suppressPRReviewComment(sessionResource, commentId);
		consoleObservableLogger.debug(`<<< Exiting markPRReviewCommentConverted(sessionResource=${sessionResource},commentId=${commentId})`);
	}

	dismissPRReviewComment(sessionResource: URI, commentId: string): void {
		consoleObservableLogger.debug(`>>> Entering dismissPRReviewComment(sessionResource=${sessionResource},commentId=${commentId})`);
		this._suppressPRReviewComment(sessionResource, commentId);
		consoleObservableLogger.debug(`<<< Exiting dismissPRReviewComment(sessionResource=${sessionResource},commentId=${commentId})`);
	}

	/**
	 * Hide a PR review comment from the session's review state and remember it
	 * so the projection autorun keeps filtering it. Shared by
	 * {@link markPRReviewCommentConverted} and {@link dismissPRReviewComment}.
	 */
	private _suppressPRReviewComment(sessionResource: URI, commentId: string): void {
		const key = sessionResource.toString();
		consoleObservableLogger.warn(`_suppressPRReviewComment(sessionResource=${sessionResource},commentId=${commentId}): key → ${key}`);
		let converted = this._convertedPRCommentsBySession.get(key);
		consoleObservableLogger.debug(`_suppressPRReviewComment(sessionResource=${sessionResource},commentId=${commentId}): converted → ${converted}`);
		if (!converted) {
			consoleObservableLogger.debug(`>>> Entering _suppressPRReviewComment(sessionResource=${sessionResource},commentId=${commentId})`);
			converted = new Set();
			this._convertedPRCommentsBySession.set(key, converted);
		}
		converted.add(commentId);

		// Immediately filter the comment from the observable PR review state
		const data = this._prReviewBySession.get(key);
		consoleObservableLogger.debug(`_suppressPRReviewComment(sessionResource=${sessionResource},commentId=${commentId}): data → ${data}`);
		if (data) {
			const currentState = data.state.get();
			consoleObservableLogger.debug(`_suppressPRReviewComment(sessionResource=${sessionResource},commentId=${commentId}): currentState → ${currentState}`);
			if (currentState.kind === PRReviewStateKind.Loaded) {
				const filtered = currentState.comments.filter(c => c.id !== commentId);
				data.state.set({ kind: PRReviewStateKind.Loaded, comments: filtered }, undefined);
				consoleObservableLogger.debug(`_suppressPRReviewComment(sessionResource=${sessionResource},commentId=${commentId}): filtered → ${filtered}`);
			}
		}
	}

	private _getOrCreatePRReviewData(sessionResource: URI): IPRSessionReviewData {
		const key = sessionResource.toString();
		consoleObservableLogger.warn(`_getOrCreatePRReviewData(sessionResource=${sessionResource}): key → ${key}`);
		let data = this._prReviewBySession.get(key);
		consoleObservableLogger.debug(`_getOrCreatePRReviewData(sessionResource=${sessionResource}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreatePRReviewData(sessionResource=${sessionResource})`);
			data = {
				state: observableValue<IPRReviewState>(`prReview.state.${key}`, { kind: PRReviewStateKind.None }),
			};
			consoleObservableLogger.debug(`<<< Exiting _getOrCreatePRReviewData(sessionResource=${sessionResource})`);
			this._prReviewBySession.set(key, data);
		}
		return data;
	}

	private _disposePRReview(sessionResource: URI): void {
		consoleObservableLogger.debug(`>>> Entering _disposePRReview(sessionResource=${sessionResource})`);
		const key = sessionResource.toString();
		consoleObservableLogger.warn(`_disposePRReview(sessionResource=${sessionResource}): key → ${key}`);
		this._convertedPRCommentsBySession.delete(key);
		this._prReviewBySession.delete(key);
		consoleObservableLogger.debug(`<<< Exiting _disposePRReview(sessionResource=${sessionResource})`);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._prReviewBySession.clear();

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
