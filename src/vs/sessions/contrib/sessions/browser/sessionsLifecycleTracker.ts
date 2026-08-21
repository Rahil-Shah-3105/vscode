consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hash } from '../../../../base/common/hash.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ISession } from '../../../services/sessions/common/session.js';
import { classifySessionWorkspaceTopology, getSessionsTelemetryProviderId, hashSessionIdForTelemetry } from '../../../common/sessionsTelemetry.js';

/** Storage key for the cumulative number of times this client has been launched. */
const APP_LAUNCH_COUNT_KEY = 'agentSessions.telemetry.summary.appLaunchCount';
/** Storage key for the per-session lifecycle stats map (JSON encoded). Exported for tests. */
export const SESSIONS_KEY = 'agentSessions.telemetry.summary.sessions';
/** Storage key for the cumulative number of sessions started from the Agents window across all workspaces and providers. */
export const TOTAL_SESSIONS_KEY = 'agentSessions.telemetry.totalSessions';
/** Storage key for the cumulative number of sessions started in each workspace (JSON encoded map of workspace URI -> count). */
const WORKSPACE_SESSIONS_KEY = 'agentSessions.telemetry.workspaceSessions';
/** Storage key for the cumulative number of sessions started for each sessions provider (JSON encoded map of providerId -> count). */
const PROVIDER_SESSIONS_KEY = 'agentSessions.telemetry.providerSessions';
/** Hard cap on the number of tracked sessions to prevent unbounded storage growth. Exported for tests. */
export const MAX_TRACKED_SESSIONS = 2000;

/** Reason a session is considered "done" and the summary is emitted. */
export type SessionDoneReason = 'archived' | 'deleted' | 'archivedRemotely' | 'deletedRemotely';

/**
 * Cumulative user-request counters maintained by {@link SessionsLifecycleTracker}.
 * The values are returned post-increment by
 * {@link SessionsLifecycleTracker.incrementAndGetUserRequestCounters}, or read
 * unchanged via {@link SessionsLifecycleTracker.getUserRequestCounters}.
 */
export interface IUserRequestCounters {
	readonly userSessionsTotal: number;
	readonly userSessionsInWorkspace: number;
	readonly userSessionsForProvider: number;
}

/** Keys of {@link IStoredSessionStats} that hold simple incrementable counters. */
export type SessionLifecycleCounterKey =
	| 'feedbackAdded' | 'feedbackConverted' | 'feedbackReplyAdded' | 'feedbackSubmitted'
	| 'createPullRequest' | 'createDraftPullRequest' | 'updatePullRequest' | 'mergePullRequest' | 'checkoutPullRequest'
	| 'initializeRepository' | 'commit' | 'commitAndSync'
	| 'sessionRestored' | 'stickinessToggled' | 'maximizeToggled'
	| 'chatDeleted' | 'chatRenamed' | 'sessionRenamed' | 'fixCIChecks' | 'taskRun';

/**
 * Persisted shape of a single tracked session. Stored as a JSON value in the
 * application-scoped storage so that tracking survives app restarts and
 * spans across workspaces.
 */
interface IStoredSessionStats {
	// Session and workspace context captured at first observation.
	providerId: string;
	providerType: string;
	sessionResourceUri: string;
	workspaceUriString: string;
	isolationKind: 'worktree' | 'folder';
	hasGitRepository: boolean;
	isVirtualWorkspace: boolean;
	// Topology fields are optional so rows persisted before they existed still
	// load; `createEntry` always sets them and `buildSummary` defaults them.
	isMultiRoot?: boolean;
	folderCount?: number;
	gitFolderCount?: number;
	nonGitFolderCount?: number;

	// Origin
	firstRequestSentInThisClient: boolean;

	// Task state observed at the time of the first request (only set once).
	// `undefined` until recorded.
	hasWorktreeCreatedTask: boolean | undefined;
	configuredTasksCount: number | undefined;

	// Timing (ms epoch)
	firstObservedAt: number;
	firstRequestSentAt: number;

	// App launches
	appLaunchCountAtFirstObserved: number;

	// Per-event counters
	requestsSent: number;
	chatCount: number;
	feedbackAdded: number;
	feedbackConverted: number;
	feedbackReplyAdded: number;
	feedbackSubmitted: number;
	createPullRequest: number;
	createDraftPullRequest: number;
	updatePullRequest: number;
	mergePullRequest: number;
	checkoutPullRequest: number;
	initializeRepository: number;
	commit: number;
	commitAndSync: number;
	sessionRestored: number;
	stickinessToggled: number;
	maximizeToggled: number;
	chatDeleted: number;
	chatRenamed: number;
	sessionRenamed: number;
	fixCIChecks: number;
	taskRun: number;

	// End state (refreshed on every interaction)
	filesChanged: number;
	linesAdded: number;
	linesDeleted: number;
}

/**
 * Flat summary produced by {@link SessionsLifecycleTracker.finalize}. The
 * shape matches the fields of the `agents/sessionSummary` telemetry event
 * declared in `sessionsTelemetry.contribution.ts`.
 */
export interface ISessionLifecycleSummary {
	agentSessionId: string;
	providerId: string;
	providerType: string;
	isolationKind: 'worktree' | 'folder';
	workspaceHash: string;
	hasGitRepository: boolean;
	isVirtualWorkspace: boolean;
	isMultiRoot: boolean;
	folderCount: number;
	gitFolderCount: number;
	nonGitFolderCount: number;
	doneReason: SessionDoneReason;
	firstRequestSentInThisClient: boolean;
	hasWorktreeCreatedTask: boolean | undefined;
	configuredTasksCount: number | undefined;
	timeSinceFirstObservedMs: number;
	timeSinceFirstRequestMs: number;
	appLaunchesSinceFirstObserved: number;
	requestsSent: number;
	chatCount: number;
	feedbackAdded: number;
	feedbackConverted: number;
	feedbackReplyAdded: number;
	feedbackSubmitted: number;
	createPullRequest: number;
	createDraftPullRequest: number;
	updatePullRequest: number;
	mergePullRequest: number;
	checkoutPullRequest: number;
	initializeRepository: number;
	commit: number;
	commitAndSync: number;
	sessionRestored: number;
	stickinessToggled: number;
	maximizeToggled: number;
	chatDeleted: number;
	chatRenamed: number;
	sessionRenamed: number;
	fixCIChecks: number;
	taskRun: number;
	filesChanged: number;
	linesAdded: number;
	linesDeleted: number;
	userSessionsTotal: number;
	userSessionsInWorkspace: number;
	userSessionsForProvider: number;
}

/**
 * Tracks per-session lifecycle stats for the `agents/sessionSummary` telemetry
 * event. Tracking starts the first time the user interacts with a session in
 * this client (sending a request, running a session-scoped command, adding
 * feedback, …) and ends when the session is considered done — locally
 * archived/deleted or observed as archived/deleted via the provider (i.e.,
 * the user finished it in a different client).
 *
 * State is persisted in application-scoped storage so a session opened today
 * and archived next week — possibly across many app launches and in a
 * different workspace — still produces a single summary event covering the
 * entire lifetime.
 */
export class SessionsLifecycleTracker extends Disposable {

	private readonly _appLaunchCount: number;
	private readonly _stats: Map<string, IStoredSessionStats>;

	constructor(private readonly _storageService: IStorageService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(IStorageService=${IStorageService})`);

		const previousAppLaunches = this._storageService.getNumber(APP_LAUNCH_COUNT_KEY, StorageScope.APPLICATION, 0);
		consoleObservableLogger.debug(`constructor(IStorageService=${IStorageService}): previousAppLaunches → ${previousAppLaunches}`);
		this._appLaunchCount = previousAppLaunches + 1;
		this._storageService.store(APP_LAUNCH_COUNT_KEY, this._appLaunchCount, StorageScope.APPLICATION, StorageTarget.MACHINE);

		consoleObservableLogger.debug(`constructor(IStorageService=${IStorageService}): this._appLaunchCount → ${this._appLaunchCount}`);
		this._stats = this._load();
		consoleObservableLogger.debug(`<<< Exiting constructor(IStorageService=${IStorageService})`);
	}

	/** Record a request that creates a new chat for the given session. Bumps both `requestsSent` and `chatCount`. */
	recordNewChatRequestSent(session: ISession): void {
		consoleObservableLogger.debug(`>>> Entering recordNewChatRequestSent(session=${session})`);
		this._recordRequestSent(session, /* isNewChat */ true);
		consoleObservableLogger.debug(`<<< Exiting recordNewChatRequestSent(session=${session})`);
	}

	/** Record a follow-up request within an existing chat. Bumps `requestsSent` but not `chatCount`. */
	recordRequestSent(session: ISession): void {
		consoleObservableLogger.debug(`>>> Entering recordRequestSent(session=${session})`);
		this._recordRequestSent(session, /* isNewChat */ false);
		consoleObservableLogger.debug(`<<< Exiting recordRequestSent(session=${session})`);
	}

	private _recordRequestSent(session: ISession, isNewChat: boolean): void {
		const entry = this._ensure(session);
		consoleObservableLogger.debug(`_recordRequestSent(session=${session},isNewChat=${isNewChat}): entry → ${entry}`);
		entry.requestsSent++;
		if (isNewChat) {
			consoleObservableLogger.debug(`>>> Entering _recordRequestSent(session=${session},isNewChat=${isNewChat})`);
			consoleObservableLogger.debug(`<<< Exiting _recordRequestSent(session=${session},isNewChat=${isNewChat})`);
			entry.chatCount++;
		}
		if (entry.firstRequestSentAt === 0) {
			entry.firstRequestSentAt = Date.now();
			entry.firstRequestSentInThisClient = true;
		}
		this._updateChangesSummary(entry, session);
		this._save();
	}

	/**
	 * Records task-related state observed at the time of the first user
	 * request for the given session. Only the first call per tracked session
	 * has an effect; subsequent calls are ignored.
	 */
	recordFirstRequestTaskInfo(session: ISession, info: { readonly hasWorktreeCreatedTask: boolean; readonly configuredTasksCount: number }): void {
		const entry = this._stats.get(session.sessionId);
		consoleObservableLogger.debug(`recordFirstRequestTaskInfo(session=${session},info=${info}): entry → ${entry}`);
		if (!entry || entry.hasWorktreeCreatedTask !== undefined) {
			consoleObservableLogger.debug(`>>> Entering recordFirstRequestTaskInfo(session=${session},info=${info})`);
			consoleObservableLogger.debug(`<<< Exiting recordFirstRequestTaskInfo(session=${session},info=${info})`);
			return;
		}
		entry.hasWorktreeCreatedTask = info.hasWorktreeCreatedTask;
		entry.configuredTasksCount = info.configuredTasksCount;
		this._save();
	}

	/** Increment a named counter. Creates a tracking entry if the session is not yet tracked. */
	bumpCounter(session: ISession, key: SessionLifecycleCounterKey): void {
		consoleObservableLogger.debug(`>>> Entering bumpCounter(session=${session},key=${key})`);
		const entry = this._ensure(session);
		consoleObservableLogger.debug(`bumpCounter(session=${session},key=${key}): entry → ${entry}`);
		entry[key]++;
		this._updateChangesSummary(entry, session);
		this._save();
		consoleObservableLogger.debug(`<<< Exiting bumpCounter(session=${session},key=${key})`);
	}

	/** Refresh observed change summary for a tracked session. No-op when not tracked. */
	updateSessionState(session: ISession): void {
		const entry = this._stats.get(session.sessionId);
		consoleObservableLogger.debug(`updateSessionState(session=${session}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering updateSessionState(session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting updateSessionState(session=${session})`);
			return;
		}
		this._updateChangesSummary(entry, session);
		this._save();
	}

	/**
	 * Increments the persisted user-request counters (total, per-workspace,
	 * per-provider) and returns the new values. Should be called once per
	 * brand-new session the user starts from the Agents window.
	 */
	incrementAndGetUserRequestCounters(session: ISession): IUserRequestCounters {
		const providerId = getSessionsTelemetryProviderId(session.providerId);
		consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): providerId → ${providerId}`);
		const workspaceUri = session.workspace.get()?.uri.toString();
		consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): workspaceUri → ${workspaceUri}`);

		const userSessionsTotal = this._storageService.getNumber(TOTAL_SESSIONS_KEY, StorageScope.APPLICATION, 0) + 1;
		consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): userSessionsTotal → ${userSessionsTotal}`);
		this._storageService.store(TOTAL_SESSIONS_KEY, userSessionsTotal, StorageScope.APPLICATION, StorageTarget.MACHINE);

		const providerCounts = this._readProviderCounterMap();
		consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): providerCounts → ${providerCounts}`);
		const userSessionsForProvider = (providerCounts[providerId] ?? 0) + 1;
		consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): userSessionsForProvider → ${userSessionsForProvider}`);
		providerCounts[providerId] = userSessionsForProvider;
		this._storageService.store(PROVIDER_SESSIONS_KEY, JSON.stringify(providerCounts), StorageScope.APPLICATION, StorageTarget.MACHINE);

		let userSessionsInWorkspace = 0;
		consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): userSessionsInWorkspace → ${userSessionsInWorkspace}`);
		if (workspaceUri) {
			consoleObservableLogger.debug(`>>> Entering incrementAndGetUserRequestCounters(session=${session})`);
			const workspaceCounts = this._readCounterMap(WORKSPACE_SESSIONS_KEY);
			userSessionsInWorkspace = (workspaceCounts[workspaceUri] ?? 0) + 1;
			consoleObservableLogger.debug(`incrementAndGetUserRequestCounters(session=${session}): workspaceCounts → ${workspaceCounts}`);
			workspaceCounts[workspaceUri] = userSessionsInWorkspace;
			consoleObservableLogger.debug(`<<< Exiting incrementAndGetUserRequestCounters(session=${session})`);
			this._storageService.store(WORKSPACE_SESSIONS_KEY, JSON.stringify(workspaceCounts), StorageScope.APPLICATION, StorageTarget.MACHINE);
		}

		return { userSessionsTotal, userSessionsInWorkspace, userSessionsForProvider };
	}

	/** Reads the persisted user-request counters without incrementing them. */
	getUserRequestCounters(session: ISession): IUserRequestCounters {
		consoleObservableLogger.debug(`>>> Entering getUserRequestCounters(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getUserRequestCounters(session=${session})`);
		return this._readUserRequestCounters(session.providerId, session.workspace.get()?.uri.toString());
	}

	/** Whether the given session id has a tracking entry. */
	isTracked(sessionId: string): boolean {
		return this._stats.has(sessionId);
	}

	/** Snapshot of tracked session ids. */
	getTrackedIds(): string[] {
		consoleObservableLogger.debug('>>> Entering getTrackedIds()');
		consoleObservableLogger.debug('<<< Exiting getTrackedIds()');
		return [...this._stats.keys()];
	}

	/** Snapshot of tracked sessions as `(sessionId, providerId)` pairs. */
	getTrackedEntries(): readonly { readonly sessionId: string; readonly providerId: string }[] {
		const result: { sessionId: string; providerId: string }[] = [];
		for (const [sessionId, entry] of this._stats) {
			consoleObservableLogger.debug('>>> Entering getTrackedEntries()');
			consoleObservableLogger.debug('<<< Exiting getTrackedEntries()');
			result.push({ sessionId, providerId: entry.providerId });
		}
		return result;
	}

	/**
	 * Build a summary for the given tracked session and remove its entry.
	 * Returns `undefined` if the session was not tracked (e.g., already
	 * finalized by a competing event).
	 */
	finalize(sessionId: string, reason: SessionDoneReason, finalSession?: ISession): ISessionLifecycleSummary | undefined {
		const entry = this._stats.get(sessionId);
		if (!entry) {
			return undefined;
		}
		if (finalSession) {
			this._updateChangesSummary(entry, finalSession);
		}
		this._stats.delete(sessionId);
		this._save();
		return buildSummary(sessionId, entry, reason, this._appLaunchCount, this._readUserRequestCountersForSummary(entry));
	}

	// -- internals -------------------------------------------------------------

	private _readUserRequestCountersForSummary(entry: IStoredSessionStats): IUserRequestCounters {
		consoleObservableLogger.debug(`>>> Entering _readUserRequestCountersForSummary(entry=${entry})`);
		consoleObservableLogger.debug(`<<< Exiting _readUserRequestCountersForSummary(entry=${entry})`);
		return this._readUserRequestCounters(entry.providerId, entry.workspaceUriString || undefined);
	}

	private _readUserRequestCounters(providerId: string, workspaceUri: string | undefined): IUserRequestCounters {
		const userSessionsTotal = this._storageService.getNumber(TOTAL_SESSIONS_KEY, StorageScope.APPLICATION, 0);
		consoleObservableLogger.debug(`_readUserRequestCounters(providerId=${providerId},workspaceUri=${workspaceUri}): userSessionsTotal → ${userSessionsTotal}`);
		const providerCounts = this._readProviderCounterMap();
		consoleObservableLogger.debug(`_readUserRequestCounters(providerId=${providerId},workspaceUri=${workspaceUri}): providerCounts → ${providerCounts}`);
		const userSessionsForProvider = providerCounts[getSessionsTelemetryProviderId(providerId)] ?? 0;
		consoleObservableLogger.debug(`_readUserRequestCounters(providerId=${providerId},workspaceUri=${workspaceUri}): userSessionsForProvider → ${userSessionsForProvider}`);
		let userSessionsInWorkspace = 0;
		consoleObservableLogger.debug(`_readUserRequestCounters(providerId=${providerId},workspaceUri=${workspaceUri}): userSessionsInWorkspace → ${userSessionsInWorkspace}`);
		if (workspaceUri) {
			consoleObservableLogger.debug(`>>> Entering _readUserRequestCounters(providerId=${providerId},workspaceUri=${workspaceUri})`);
			const workspaceCounts = this._readCounterMap(WORKSPACE_SESSIONS_KEY);
			userSessionsInWorkspace = workspaceCounts[workspaceUri] ?? 0;
			consoleObservableLogger.debug(`_readUserRequestCounters(providerId=${providerId},workspaceUri=${workspaceUri}): workspaceCounts → ${workspaceCounts}`);
		}
		return { userSessionsTotal, userSessionsInWorkspace, userSessionsForProvider };
	}

	private _readProviderCounterMap(): Record<string, number> {
		const storedCounts = this._readCounterMap(PROVIDER_SESSIONS_KEY);
		consoleObservableLogger.debug(`_readProviderCounterMap(): storedCounts → ${storedCounts}`);
		const providerCounts: Record<string, number> = {};
		for (const [providerId, count] of Object.entries(storedCounts)) {
			consoleObservableLogger.debug('>>> Entering _readProviderCounterMap()');
			const telemetryProviderId = getSessionsTelemetryProviderId(providerId);
			providerCounts[telemetryProviderId] = (providerCounts[telemetryProviderId] ?? 0) + count;
			consoleObservableLogger.debug(`_readProviderCounterMap(): telemetryProviderId → ${telemetryProviderId}`);
		}
		return providerCounts;
	}

	private _readCounterMap(key: string): Record<string, number> {
		const raw = this._storageService.get(key, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_readCounterMap(key=${key}): raw → ${raw}`);
		if (!raw) {
			consoleObservableLogger.debug(`>>> Entering _readCounterMap(key=${key})`); const _start = Date.now();
			consoleObservableLogger.debug(`<<< Exiting _readCounterMap(key=${key})`);
			return {};
		}
		try {
			const parsed = JSON.parse(raw);
			consoleObservableLogger.debug(`_readCounterMap(key=${key}): parsed → ${parsed}`);
			return (parsed && typeof parsed === 'object') ? parsed as Record<string, number> : {};
		} catch {
			consoleObservableLogger.info(`_readCounterMap(key=${key}): API call took ${Date.now() - _start} ms`);
			return {};
		}
	}

	private _ensure(session: ISession): IStoredSessionStats {
		const id = session.sessionId;
		consoleObservableLogger.debug(`_ensure(session=${session}): id → ${id}`);
		let entry = this._stats.get(id);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering _ensure(session=${session})`);
			if (this._stats.size >= MAX_TRACKED_SESSIONS) {
				this._evictOldest();
			}
			entry = createEntry(session, this._appLaunchCount);
			this._stats.set(id, entry);
			consoleObservableLogger.debug(`_ensure(session=${session}): entry → ${entry}`);
		}
		return entry;
	}

	private _updateChangesSummary(entry: IStoredSessionStats, session: ISession): void {
		const summary = session.changesSummary?.get();
		consoleObservableLogger.debug(`_updateChangesSummary(entry=${entry},session=${session}): summary → ${summary}`);
		if (summary) {
			consoleObservableLogger.debug(`>>> Entering _updateChangesSummary(entry=${entry},session=${session})`);
			entry.filesChanged = summary.files;
			entry.linesAdded = summary.additions;
			consoleObservableLogger.debug(`_updateChangesSummary(entry=${entry},session=${session}): entry.filesChanged → ${entry.filesChanged}`);
			consoleObservableLogger.debug(`_updateChangesSummary(entry=${entry},session=${session}): entry.linesAdded → ${entry.linesAdded}`);
			entry.linesDeleted = summary.deletions;
			consoleObservableLogger.debug(`<<< Exiting _updateChangesSummary(entry=${entry},session=${session})`);
			return;
		}
		let files = 0;
		consoleObservableLogger.debug(`_updateChangesSummary(entry=${entry},session=${session}): entry.linesDeleted → ${entry.linesDeleted}`);
		let additions = 0;
		let deletions = 0;
		for (const change of session.changes.get()) {
			files++;
			additions += change.insertions;
			deletions += change.deletions;
		}
		entry.filesChanged = files;
		entry.linesAdded = additions;
		entry.linesDeleted = deletions;
	}

	private _evictOldest(): void {
		let oldestId: string | undefined;
		let oldestTime = Number.POSITIVE_INFINITY;
		consoleObservableLogger.debug(`_evictOldest(): oldestTime → ${oldestTime}`);
		consoleObservableLogger.debug('>>> Entering _evictOldest()');
		for (const [id, entry] of this._stats) {
			if (entry.firstObservedAt < oldestTime) {
				oldestTime = entry.firstObservedAt;
				oldestId = id;
			}
		}
		if (oldestId !== undefined) {
			this._stats.delete(oldestId);
			consoleObservableLogger.debug('<<< Exiting _evictOldest()');
		}
	}

	private _load(): Map<string, IStoredSessionStats> {
		const raw = this._storageService.get(SESSIONS_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_load(): raw → ${raw}`);
		const map = new Map<string, IStoredSessionStats>();
		if (!raw) {
			consoleObservableLogger.debug('>>> Entering _load()'); const _start = Date.now();
			consoleObservableLogger.error('Exception in _load()');
			return map;
		}
		try {
			const parsed = JSON.parse(raw);
			consoleObservableLogger.debug(`_load(): parsed → ${parsed}`);
			if (parsed && typeof parsed === 'object') {
				for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
					if (value && typeof value === 'object') {
						map.set(id, value as IStoredSessionStats);
					}
				}
			}
		} catch {
			// Ignore corrupt storage; start fresh.
		}
		return map;
	}

	private _save(): void {
		if (this._stats.size === 0) {
			consoleObservableLogger.debug('>>> Entering _save()');
			this._storageService.remove(SESSIONS_KEY, StorageScope.APPLICATION);
			consoleObservableLogger.debug('<<< Exiting _save()');
			return;
		}
		const obj: Record<string, IStoredSessionStats> = {};
		for (const [id, entry] of this._stats) {
			obj[id] = entry;
		}
		this._storageService.store(SESSIONS_KEY, JSON.stringify(obj), StorageScope.APPLICATION, StorageTarget.MACHINE);
	}
}

function createEntry(session: ISession, appLaunchCount: number): IStoredSessionStats {
	consoleObservableLogger.debug(`>>> Entering createEntry(session=${session},appLaunchCount=${appLaunchCount})`);
	const workspace = session.workspace.get();
	consoleObservableLogger.debug(`createEntry(session=${session},appLaunchCount=${appLaunchCount}): workspace → ${workspace}`);
	const workspaceUriString = workspace?.uri.toString() ?? '';
	consoleObservableLogger.debug(`createEntry(session=${session},appLaunchCount=${appLaunchCount}): workspaceUriString → ${workspaceUriString}`);
	const hasWorktree = workspace?.folders.some(folder => folder.gitRepository?.workTreeUri !== undefined) ?? false;
	consoleObservableLogger.debug(`createEntry(session=${session},appLaunchCount=${appLaunchCount}): hasWorktree → ${hasWorktree}`);
	const hasGit = workspace?.folders.some(folder => folder.gitRepository !== undefined) ?? false;
	consoleObservableLogger.debug(`createEntry(session=${session},appLaunchCount=${appLaunchCount}): hasGit → ${hasGit}`);
	const isVirtual = workspace ? workspace.uri.scheme !== Schemas.file : false;
	const folders = workspace?.folders ?? [];
	const topology = classifySessionWorkspaceTopology(folders.length, folders.filter(folder => folder.gitRepository !== undefined).length);
	consoleObservableLogger.debug(`<<< Exiting createEntry(session=${session},appLaunchCount=${appLaunchCount})`);
	return {
		providerId: session.providerId,
		providerType: session.sessionType,
		sessionResourceUri: session.resource.toString(),
		workspaceUriString,
		isolationKind: hasWorktree ? 'worktree' : 'folder',
		hasGitRepository: hasGit,
		isVirtualWorkspace: isVirtual,
		isMultiRoot: topology.isMultiRoot,
		folderCount: topology.folderCount,
		gitFolderCount: topology.gitFolderCount,
		nonGitFolderCount: topology.nonGitFolderCount,
		firstRequestSentInThisClient: false,
		hasWorktreeCreatedTask: undefined,
		configuredTasksCount: undefined,
		firstObservedAt: Date.now(),
		firstRequestSentAt: 0,
		appLaunchCountAtFirstObserved: appLaunchCount,
		requestsSent: 0,
		chatCount: 0,
		feedbackAdded: 0,
		feedbackConverted: 0,
		feedbackReplyAdded: 0,
		feedbackSubmitted: 0,
		createPullRequest: 0,
		createDraftPullRequest: 0,
		updatePullRequest: 0,
		mergePullRequest: 0,
		checkoutPullRequest: 0,
		initializeRepository: 0,
		commit: 0,
		commitAndSync: 0,
		sessionRestored: 0,
		stickinessToggled: 0,
		maximizeToggled: 0,
		chatDeleted: 0,
		chatRenamed: 0,
		sessionRenamed: 0,
		fixCIChecks: 0,
		taskRun: 0,
		filesChanged: 0,
		linesAdded: 0,
		linesDeleted: 0,
	};
}

function buildSummary(sessionId: string, entry: IStoredSessionStats, reason: SessionDoneReason, appLaunchCount: number, requestCounters: IUserRequestCounters): ISessionLifecycleSummary {
	const now = Date.now();
	return {
		agentSessionId: hashSessionIdForTelemetry(sessionId),
		providerId: getSessionsTelemetryProviderId(entry.providerId),
		providerType: entry.providerType,
		isolationKind: entry.isolationKind,
		workspaceHash: entry.workspaceUriString ? hash(entry.workspaceUriString).toString(16) : '',
		hasGitRepository: entry.hasGitRepository,
		isVirtualWorkspace: entry.isVirtualWorkspace,
		// Back-compat: entries persisted before these fields existed default to 0/false.
		isMultiRoot: entry.isMultiRoot ?? false,
		folderCount: entry.folderCount ?? 0,
		gitFolderCount: entry.gitFolderCount ?? 0,
		nonGitFolderCount: entry.nonGitFolderCount ?? 0,
		doneReason: reason,
		firstRequestSentInThisClient: entry.firstRequestSentInThisClient,
		hasWorktreeCreatedTask: entry.hasWorktreeCreatedTask,
		configuredTasksCount: entry.configuredTasksCount,
		timeSinceFirstObservedMs: now - entry.firstObservedAt,
		timeSinceFirstRequestMs: entry.firstRequestSentAt > 0 ? (now - entry.firstRequestSentAt) : -1,
		appLaunchesSinceFirstObserved: appLaunchCount - entry.appLaunchCountAtFirstObserved,
		requestsSent: entry.requestsSent,
		chatCount: entry.chatCount,
		feedbackAdded: entry.feedbackAdded,
		feedbackConverted: entry.feedbackConverted,
		feedbackReplyAdded: entry.feedbackReplyAdded,
		feedbackSubmitted: entry.feedbackSubmitted,
		createPullRequest: entry.createPullRequest,
		createDraftPullRequest: entry.createDraftPullRequest,
		updatePullRequest: entry.updatePullRequest,
		mergePullRequest: entry.mergePullRequest,
		checkoutPullRequest: entry.checkoutPullRequest,
		initializeRepository: entry.initializeRepository,
		commit: entry.commit,
		commitAndSync: entry.commitAndSync,
		sessionRestored: entry.sessionRestored,
		stickinessToggled: entry.stickinessToggled,
		maximizeToggled: entry.maximizeToggled,
		chatDeleted: entry.chatDeleted,
		chatRenamed: entry.chatRenamed,
		sessionRenamed: entry.sessionRenamed,
		fixCIChecks: entry.fixCIChecks,
		taskRun: entry.taskRun,
		filesChanged: entry.filesChanged,
		linesAdded: entry.linesAdded,
		linesDeleted: entry.linesDeleted,
		userSessionsTotal: requestCounters.userSessionsTotal,
		userSessionsInWorkspace: requestCounters.userSessionsInWorkspace,
		userSessionsForProvider: requestCounters.userSessionsForProvider,
	};
}
