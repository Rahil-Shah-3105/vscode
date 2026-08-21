consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SequencerByKey } from '../../../base/common/async.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { relativePath } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import { ILogService } from '../../log/common/log.js';
import { AgentSession } from '../common/agent.js';
import { ChangesetKind, parseChangesetUri } from '../common/changesetUri.js';
import { EMPTY_TREE_OBJECT, IAgentHostGitService, META_DIFF_BASE_BRANCH, resolveDiffBaseBranchName } from '../common/agentHostGitService.js';
import { buildReviewedRefName, IAgentHostReviewService } from '../common/agentHostReviewService.js';
import { ISessionDataService } from '../common/sessionDataService.js';
import { readSessionGitState, type URI as ProtocolURI } from '../common/state/sessionState.js';
import { AgentHostStateManager, IAgentHostStateManager } from './agentHostStateManager.js';

/**
 * Resolved git context shared by the review operations: the repository root,
 * the Branch Changes baseline tree, and the current reviewed ref/tree.
 */
interface IReviewContext {
	readonly repoRoot: URI;
	/** Tree object of the baseline. */
	readonly baselineTree: string;
	/** Name of the session's reviewed ref. */
	readonly reviewedRef: string;
	/** Current reviewed commit, or `undefined` when the ref does not exist yet. */
	readonly reviewedCommit: string | undefined;
	/** Current reviewed tree; equals `baselineTree` when the ref does not exist. */
	readonly reviewedTree: string;
}

export class AgentHostReviewService extends Disposable implements IAgentHostReviewService {
	declare readonly _serviceBrand: undefined;

	/**
	 * Serializes mark/unmark/read per session so back-to-back mutations don't
	 * race on the reviewed ref rebuild and reads observe a consistent ref.
	 */
	private readonly _sequencer = new SequencerByKey<string>();

	constructor(
		@IAgentHostStateManager private readonly _stateManager: AgentHostStateManager,
		@IAgentHostGitService private readonly _gitService: IAgentHostGitService,
		@ISessionDataService private readonly _sessionDataService: ISessionDataService,
		@ILogService private readonly _logService: ILogService,
	) {
		super();

		// When a session's data directory is about to be deleted, delete the
		// reviewed ref we created for it. The working directory needed to
		// resolve the repository root is supplied by the event (resolved
		// before the session's live state was torn down) so we don't
		// persist our own copy.
		this._register(this._sessionDataService.onWillDeleteSessionData(e => {
			e.waitUntil(this.disposeSessionData(e.session.toString(), e.workingDirectories));
		}));
	}

	async setReviewState(channel: ProtocolURI, resources: readonly ProtocolURI[], reviewed: boolean): Promise<void> {
		const parsed = parseChangesetUri(channel);
		consoleObservableLogger.debug(`setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed}): parsed → ${parsed}`);
		if (!parsed || parsed.kind !== ChangesetKind.Branch) {
			consoleObservableLogger.debug(`>>> Entering setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed})`);
			consoleObservableLogger.debug(`<<< Exiting setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed})`);
			throw new Error(`Not a branch changeset URI: ${channel}`);
		}

		const sessionState = this._stateManager.getSessionState(parsed.sessionUri);
		consoleObservableLogger.debug(`setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed}): sessionState → ${sessionState}`);
		if (!sessionState) {
			throw new Error(`Session not found: ${parsed.sessionUri}`);
		}
		if (!sessionState.workingDirectories?.[0]) {
			throw new Error(`Session has no working directory: ${parsed.sessionUri}`);
		}

		const databaseRef = this._sessionDataService.openDatabase(URI.parse(parsed.sessionUri));
		consoleObservableLogger.debug(`setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed}): databaseRef → ${databaseRef}`);
		let persistedBaseBranch: string | undefined;
		try {
			persistedBaseBranch = await databaseRef.object.getMetadata(META_DIFF_BASE_BRANCH);
		} finally {
			databaseRef.dispose();
		}

		const workingDirectory = URI.parse(sessionState.workingDirectories?.[0]);
		consoleObservableLogger.debug(`setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed}): workingDirectory → ${workingDirectory}`);
		const baseBranch = resolveDiffBaseBranchName(persistedBaseBranch, readSessionGitState(sessionState._meta)?.baseBranchName);
		consoleObservableLogger.debug(`setReviewState(channel=${channel},resources=${resources},reviewed=${reviewed}): baseBranch → ${baseBranch}`);
		await this._sequencer.queue(parsed.sessionUri, async () => {
			for (const resource of resources) {
				await this._setReviewed(parsed.sessionUri, workingDirectory, baseBranch, URI.parse(resource), reviewed);
			}
		});
	}

	markFileReviewed(session: ProtocolURI, workingDirectory: URI, baseBranch: string | undefined, resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering markFileReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting markFileReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource})`);
		return this._sequencer.queue(session, () => this._setReviewed(session, workingDirectory, baseBranch, resource, true));
	}

	markFileUnreviewed(session: ProtocolURI, workingDirectory: URI, baseBranch: string | undefined, resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering markFileUnreviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting markFileUnreviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource})`);
		return this._sequencer.queue(session, () => this._setReviewed(session, workingDirectory, baseBranch, resource, false));
	}

	getReviewedPaths(session: ProtocolURI, workingDirectory: URI, baseBranch: string | undefined): Promise<ReadonlySet<string>> {
		consoleObservableLogger.debug(`>>> Entering getReviewedPaths(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch})`);
		consoleObservableLogger.debug(`<<< Exiting getReviewedPaths(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch})`);
		return this._sequencer.queue(session, () => this._getReviewedPaths(session, workingDirectory, baseBranch));
	}

	copyReviewedRef(sourceSession: ProtocolURI, targetSession: ProtocolURI, workingDirectory: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory})`);
		return this._sequencer.queue(targetSession, () => this._copyReviewedRef(sourceSession, targetSession, workingDirectory));
	}

	private async _copyReviewedRef(sourceSession: ProtocolURI, targetSession: ProtocolURI, workingDirectory: URI): Promise<void> {
		const repoRoot = await this._gitService.getRepositoryRoot(workingDirectory);
		consoleObservableLogger.debug(`_copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory}): repoRoot → ${repoRoot}`);
		if (!repoRoot) {
			consoleObservableLogger.debug(`>>> Entering _copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory})`);
			consoleObservableLogger.debug(`<<< Exiting _copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory})`);
			return;
		}

		const sourceRef = buildReviewedRefName(this._sanitizedSessionId(sourceSession));
		consoleObservableLogger.debug(`_copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory}): sourceRef → ${sourceRef}`);
		const sourceCommit = await this._gitService.revParse(repoRoot, sourceRef);
		consoleObservableLogger.debug(`_copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory}): sourceCommit → ${sourceCommit}`);
		if (!sourceCommit) {
			return;
		}

		const targetRef = buildReviewedRefName(this._sanitizedSessionId(targetSession));
		consoleObservableLogger.debug(`_copyReviewedRef(sourceSession=${sourceSession},targetSession=${targetSession},workingDirectory=${workingDirectory}): targetRef → ${targetRef}`);
		await this._gitService.updateRef(repoRoot, targetRef, sourceCommit);
		this._logService.trace(`[AgentHostReview][_copyReviewedRef] Copied reviewed ref ${sourceRef} -> ${targetRef} for fork`);
	}

	private async _setReviewed(session: ProtocolURI, workingDirectory: URI, baseBranch: string | undefined, resource: URI, reviewed: boolean): Promise<void> {
		const context = await this._resolveContext(session, workingDirectory, baseBranch);
		consoleObservableLogger.debug(`_setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed}): context → ${context}`);
		if (!context) {
			consoleObservableLogger.debug(`>>> Entering _setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed})`);
			consoleObservableLogger.debug(`<<< Exiting _setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed})`);
			return;
		}

		const path = relativePath(context.repoRoot, resource);
		consoleObservableLogger.debug(`_setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed}): path → ${path}`);
		if (!path) {
			this._logService.warn(`[AgentHostReview][_setReviewed] '${resource.toString()}' is not under the repository root '${context.repoRoot.toString()}'; skipping`);
			return;
		}

		// To mark a file reviewed, overlay its current working-tree content into
		// the reviewed tree; to unmark, reset it to the baseline content.
		let source: string | undefined;
		if (reviewed) {
			source = await this._gitService.captureWorkingTreeAsTree(workingDirectory);
		} else {
			source = context.baselineTree;
		}
		if (!source) {
			return;
		}

		const newTree = await this._gitService.overlayPathIntoTree(context.repoRoot, context.reviewedTree, path, source);
		consoleObservableLogger.debug(`_setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed}): newTree → ${newTree}`);
		if (!newTree) {
			return;
		}
		if (newTree === context.reviewedTree) {
			// No change (already reviewed / already unreviewed).
			// Don't grow the reviewed ref chain with a no-op
			// commit.
			return;
		}

		// The reviewed ref is a session-private chain disconnected from the
		// real git history (mirroring the checkpoint baseline): the first
		// commit is a parentless root, and subsequent commits chain onto the
		// prior reviewed commit.
		const message = `review: ${reviewed ? 'mark' : 'unmark'} ${path}`;
		consoleObservableLogger.debug(`_setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed}): message → ${message}`);
		const commit = await this._gitService.commitTree(context.repoRoot, newTree, context.reviewedCommit, message);
		consoleObservableLogger.debug(`_setReviewed(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch},resource=${resource},reviewed=${reviewed}): commit → ${commit}`);
		if (!commit) {
			return;
		}

		await this._gitService.updateRef(context.repoRoot, context.reviewedRef, commit);

		this._logService.trace(`[AgentHostReview][_setReviewed] ${message} for ${session.toString()} -> ${context.reviewedRef}@${commit}`);
	}

	private async _getReviewedPaths(session: ProtocolURI, workingDirectory: URI, baseBranch: string | undefined): Promise<ReadonlySet<string>> {
		const context = await this._resolveContext(session, workingDirectory, baseBranch);
		consoleObservableLogger.debug(`_getReviewedPaths(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): context → ${context}`);
		if (!context?.reviewedCommit) {
			consoleObservableLogger.debug(`>>> Entering _getReviewedPaths(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch})`);
			// No reviewed ref yet means
			// nothing has been reviewed.
			return new Set();
		}

		const workingTree = await this._gitService.captureWorkingTreeAsTree(workingDirectory);
		consoleObservableLogger.debug(`_getReviewedPaths(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): workingTree → ${workingTree}`);
		if (!workingTree) {
			return new Set();
		}

		// Changed = files that differ between the baseline and the working tree
		// (the Branch Changes universe). Unreviewed = files that still differ
		// between the reviewed tree and the working tree. Reviewed is the
		// difference: changed files whose reviewed content already matches the
		// working tree.
		const [changed, unreviewed] = await Promise.all([
			this._gitService.diffTreePaths(context.repoRoot, context.baselineTree, workingTree),
			this._gitService.diffTreePaths(context.repoRoot, context.reviewedTree, workingTree),
		]);
		if (!changed) {
			return new Set();
		}

		const unreviewedSet = new Set(unreviewed ?? []);
		consoleObservableLogger.debug(`_getReviewedPaths(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): unreviewedSet → ${unreviewedSet}`);
		return new Set(changed.filter(path => !unreviewedSet.has(path)));
	}

	private async _resolveContext(session: ProtocolURI, workingDirectory: URI, baseBranch: string | undefined): Promise<IReviewContext | undefined> {
		const repoRoot = await this._gitService.getRepositoryRoot(workingDirectory);
		consoleObservableLogger.debug(`_resolveContext(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): repoRoot → ${repoRoot}`);
		if (!repoRoot) {
			consoleObservableLogger.debug(`>>> Entering _resolveContext(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch})`);
			consoleObservableLogger.debug(`<<< Exiting _resolveContext(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch})`);
			return undefined;
		}

		const baselineCommit = await this._gitService.resolveBranchBaselineCommit(workingDirectory, baseBranch);
		consoleObservableLogger.debug(`_resolveContext(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): baselineCommit → ${baselineCommit}`);
		if (!baselineCommit) {
			return undefined;
		}

		const baselineTree = baselineCommit !== EMPTY_TREE_OBJECT
			? await this._gitService.revParse(repoRoot, `${baselineCommit}^{tree}`)
			: EMPTY_TREE_OBJECT;
		if (!baselineTree) {
			return undefined;
		}

		const reviewedRef = buildReviewedRefName(this._sanitizedSessionId(session));
		consoleObservableLogger.debug(`_resolveContext(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): reviewedRef → ${reviewedRef}`);
		const reviewedCommit = await this._gitService.revParse(repoRoot, reviewedRef);
		consoleObservableLogger.debug(`_resolveContext(session=${session},workingDirectory=${workingDirectory},baseBranch=${baseBranch}): reviewedCommit → ${reviewedCommit}`);
		const reviewedTree = reviewedCommit
			? await this._gitService.revParse(repoRoot, `${reviewedCommit}^{tree}`) ?? baselineTree
			: baselineTree;

		return { repoRoot, baselineTree, reviewedRef, reviewedCommit, reviewedTree };
	}

	async disposeSessionData(session: ProtocolURI, workingDirectories?: readonly string[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering disposeSessionData(session=${session},workingDirectories=${workingDirectories})`);
		await this._sequencer.queue(session, () => this._disposeSessionData(session, workingDirectories));
		consoleObservableLogger.debug(`<<< Exiting disposeSessionData(session=${session},workingDirectories=${workingDirectories})`);
	}

	private async _disposeSessionData(session: ProtocolURI, workingDirectories?: readonly string[]): Promise<void> {
		if (!workingDirectories || workingDirectories.length === 0) {
			consoleObservableLogger.debug(`>>> Entering _disposeSessionData(session=${session},workingDirectories=${workingDirectories})`);
			consoleObservableLogger.error(`Exception in _disposeSessionData(session=${session},workingDirectories=${workingDirectories}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _disposeSessionData(session=${session},workingDirectories=${workingDirectories})`);
			return;
		}

		const sanitizedSessionId = this._sanitizedSessionId(session);
		const reviewedRef = buildReviewedRefName(sanitizedSessionId);
		consoleObservableLogger.debug(`_disposeSessionData(session=${session},workingDirectories=${workingDirectories}): reviewedRef → ${reviewedRef}`);

		for (const workingDirectory of workingDirectories) {
			try {
				const workingDirectoryUri = URI.parse(workingDirectory);
				consoleObservableLogger.debug(`_disposeSessionData(session=${session},workingDirectories=${workingDirectories}): workingDirectoryUri → ${workingDirectoryUri}`);
				const repositoryRootUri = await this._gitService.getRepositoryRoot(workingDirectoryUri);
				consoleObservableLogger.debug(`_disposeSessionData(session=${session},workingDirectories=${workingDirectories}): repositoryRootUri → ${repositoryRootUri}`);
				if (!repositoryRootUri) {
					continue;
				}

				await this._gitService.deleteRefs(repositoryRootUri, [reviewedRef]);
				this._logService.trace(`[AgentHostReview][_disposeSessionData] Deleted reviewed ref for ${session} in working directory ${workingDirectory}`);
			} catch (err) {
				this._logService.warn(`[AgentHostReview][_disposeSessionData] Failed to dispose reviewed ref for ${session} in working directory ${workingDirectory}`, err);
			}
		}
	}

	private _sanitizedSessionId(session: ProtocolURI): string {
		consoleObservableLogger.debug(`>>> Entering _sanitizedSessionId(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting _sanitizedSessionId(session=${session})`);
		return AgentSession.id(session).replace(/[^a-zA-Z0-9_.-]/g, '-');
	}
}
