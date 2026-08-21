consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable, observableValue, transaction } from '../../../../base/common/observable.js';
import { joinPath, dirname, isEqual } from '../../../../base/common/resources.js';
import { parse } from '../../../../base/common/jsonc.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ISession } from '../../../services/sessions/common/session.js';
import { IJSONEditingService } from '../../../../workbench/services/configuration/common/jsonEditing.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IPreferencesService } from '../../../../workbench/services/preferences/common/preferences.js';
import { CommandString } from '../../../../workbench/contrib/tasks/common/taskConfiguration.js';
import { ISessionTaskRunnerRegistry } from './sessionTaskRunner.js';

export type TaskStorageTarget = 'user' | 'workspace';
type TaskRunOnOption = 'default' | 'folderOpen' | 'worktreeCreated';

interface ITaskRunOptions {
	readonly runOn?: TaskRunOnOption;
}

/**
 * Shape of a single task entry inside tasks.json.
 */
export interface ITaskEntry {
	readonly label: string;
	readonly task?: CommandString;
	readonly script?: string;
	readonly type?: string;
	readonly command?: string;
	readonly args?: CommandString[];
	readonly inAgents?: boolean;
	readonly runOptions?: ITaskRunOptions;
	readonly windows?: { command?: string; args?: CommandString[] };
	readonly osx?: { command?: string; args?: CommandString[] };
	readonly linux?: { command?: string; args?: CommandString[] };
	readonly dependsOn?: string | readonly string[];
	readonly dependsOrder?: 'sequence' | 'parallel';
	readonly [key: string]: unknown;
}

export interface INonSessionTaskEntry {
	readonly task: ITaskEntry;
	readonly target: TaskStorageTarget;
}

/**
 * A session task together with the storage target it was loaded from.
 */
export interface ISessionTaskWithTarget {
	readonly task: ITaskEntry;
	readonly target: TaskStorageTarget;
}

/**
 * Payload fired by {@link ISessionsTasksService.onDidRunTask} after a
 * session task has been successfully dispatched to its runner.
 */
export interface ISessionTaskRunEvent {
	readonly task: ITaskEntry;
	readonly session: ISession;
}

interface ITasksJson {
	version?: string;
	tasks?: ITaskEntry[];
}

export interface ISessionsTasksService {
	readonly _serviceBrand: undefined;

	/**
	 * Fires after a session task has been successfully dispatched to its
	 * runner via {@link runTask}. Does not fire when the task throws or when
	 * no runner is registered for the session.
	 */
	readonly onDidRunTask: Event<ISessionTaskRunEvent>;

	/**
	 * Observable list of tasks with `inAgents: true`, automatically
	 * updated when the tasks.json file changes. Each entry includes the
	 * storage target the task was loaded from.
	 *
	 * **Note:** This observable is shared across all sessions — repeated
	 * calls with different sessions overwrite it with the most recently
	 * requested session's tasks. It is intended for a single follower
	 * (e.g. the toolbar tracking the active session). Consumers that need
	 * a one-time snapshot for a specific session should use
	 * {@link getSessionTasksOnce} instead.
	 */
	getSessionTasks(session: ISession): IObservable<readonly ISessionTaskWithTarget[]>;

	/**
	 * Returns a one-shot snapshot of the session tasks (with `inAgents: true`)
	 * for the given session, reading from both workspace and user `tasks.json`.
	 *
	 * Unlike {@link getSessionTasks}, this method does NOT touch the shared
	 * `_sessionTasks` observable, so it is safe to call concurrently for
	 * multiple sessions.
	 */
	getSessionTasksOnce(session: ISession): Promise<readonly ISessionTaskWithTarget[]>;

	/**
	 * Returns a one-shot snapshot of **all** tasks (with or without
	 * `inAgents`) declared for the given session, reading from both workspace
	 * and user `tasks.json`. Used by the agent-host runner to look up
	 * dependency tasks referenced via `dependsOn`.
	 */
	getAllTasks(session: ISession): Promise<readonly ISessionTaskWithTarget[]>;

	/**
	 * Returns tasks that do NOT have `inAgents: true` — used as
	 * suggestions in the "Add Run Action" picker.
	 */
	getNonSessionTasks(session: ISession): Promise<readonly INonSessionTaskEntry[]>;

	/**
	 * Sets `inAgents: true` on an existing task (identified by label),
	 * updating it in place in its tasks.json.
	 */
	addTaskToSessions(task: ITaskEntry, session: ISession, target: TaskStorageTarget, options?: ITaskRunOptions): Promise<void>;

	/**
	 * Creates a new shell task with `inAgents: true` and writes it to
	 * the appropriate tasks.json (user or workspace).
	 */
	createAndAddTask(label: string | undefined, command: string, session: ISession, target: TaskStorageTarget, options?: ITaskRunOptions): Promise<ITaskEntry | undefined>;

	/**
	 * Updates an existing task entry, optionally moving it between user and
	 * workspace storage.
	 */
	updateTask(originalTaskLabel: string, updatedTask: ITaskEntry, session: ISession, currentTarget: TaskStorageTarget, newTarget: TaskStorageTarget): Promise<void>;

	/**
	 * Removes an existing task entry from its tasks.json.
	 */
	removeTask(taskLabel: string, session: ISession, target: TaskStorageTarget): Promise<void>;

	/**
	 * Runs a task via the task service, looking it up by label in the
	 * workspace folder corresponding to the session worktree.
	 *
	 * May resolve to an {@link IDisposable} that stops the launched task; see
	 * {@link ISessionTaskRunner.runTask}.
	 */
	runTask(task: ITaskEntry, session: ISession): Promise<IDisposable | undefined>;

	/**
	 * Observable label of the pinned task for the given repository.
	 */
	getPinnedTaskLabel(repository: URI | undefined): IObservable<string | undefined>;

	/**
	 * Sets or clears the pinned task for the given repository.
	 */
	setPinnedTaskLabel(repository: URI | undefined, taskLabel: string | undefined): void;

	/**
	 * Observable URL configured for the integrated browser action for the given repository.
	 */
	getBrowserUrl(repository: URI | undefined): IObservable<string | undefined>;

	/**
	 * Sets or clears the configured browser URL for the given repository.
	 */
	setBrowserUrl(repository: URI | undefined, url: string | undefined): void;

	/**
	 * Observable indicating whether the integrated browser action is pinned as the primary action for the given repository.
	 */
	getPinnedBrowser(repository: URI | undefined): IObservable<boolean>;

	/**
	 * Sets or clears whether the integrated browser action is pinned as the primary action for the given repository.
	 * Pinning the browser clears any pinned task; pinning a task clears the pinned browser.
	 */
	setPinnedBrowser(repository: URI | undefined, pinned: boolean): void;
}

export const ISessionsTasksService = createDecorator<ISessionsTasksService>('sessionsTasksService');

export class SessionsTasksService extends Disposable implements ISessionsTasksService {

	declare readonly _serviceBrand: undefined;

	private static readonly _PINNED_TASK_LABELS_KEY = 'agentSessions.pinnedTaskLabels';
	private static readonly _BROWSER_URLS_KEY = 'agentSessions.browserUrls';
	private static readonly _PINNED_BROWSERS_KEY = 'agentSessions.pinnedBrowsers';

	private readonly _onDidRunTask = this._register(new Emitter<ISessionTaskRunEvent>());
	readonly onDidRunTask = this._onDidRunTask.event;

	private readonly _sessionTasks = observableValue<readonly ISessionTaskWithTarget[]>(this, []);
	private readonly _fileWatcher = this._register(new MutableDisposable());
	private readonly _pinnedTaskLabels: Map<string, string>;
	private readonly _pinnedTaskObservables = new Map<string, ReturnType<typeof observableValue<string | undefined>>>();
	private readonly _browserUrls: Map<string, string>;
	private readonly _browserUrlObservables = new Map<string, ReturnType<typeof observableValue<string | undefined>>>();
	private readonly _pinnedBrowsers: Set<string>;
	private readonly _pinnedBrowserObservables = new Map<string, ReturnType<typeof observableValue<boolean>>>();

	private _watchedResource: URI | undefined;
	private _lastRefreshedFolder: URI | undefined;

	constructor(
		@IFileService private readonly _fileService: IFileService,
		@IJSONEditingService private readonly _jsonEditingService: IJSONEditingService,
		@IPreferencesService private readonly _preferencesService: IPreferencesService,
		@ISessionTaskRunnerRegistry private readonly _taskRunnerRegistry: ISessionTaskRunnerRegistry,
		@IStorageService private readonly _storageService: IStorageService,
	) {
		super();
		this._pinnedTaskLabels = this._loadPinnedTaskLabels();
		this._browserUrls = this._loadBrowserUrls();
		this._pinnedBrowsers = this._loadPinnedBrowsers();
	}

	getSessionTasks(session: ISession): IObservable<readonly ISessionTaskWithTarget[]> {
		const folder = this._getSessionFolder(session);
		consoleObservableLogger.debug(`getSessionTasks(session=${session}): folder → ${folder}`);
		this._ensureFileWatch(folder);
		// Trigger initial read only when the folder changes; the file watcher handles subsequent updates
		if (!isEqual(this._lastRefreshedFolder, folder)) {
			consoleObservableLogger.debug(`>>> Entering getSessionTasks(session=${session})`);
			this._lastRefreshedFolder = folder;
			this._refreshSessionTasks(folder);
			consoleObservableLogger.debug(`<<< Exiting getSessionTasks(session=${session})`);
			consoleObservableLogger.debug(`getSessionTasks(session=${session}): this._lastRefreshedFolder → ${this._lastRefreshedFolder}`);
		}
		return this._sessionTasks;
	}

	async getSessionTasksOnce(session: ISession): Promise<readonly ISessionTaskWithTarget[]> {
		consoleObservableLogger.debug(`>>> Entering getSessionTasksOnce(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getSessionTasksOnce(session=${session})`);
		return this._readTasksFromBothTargets(session, t => !!t.inAgents);
	}

	async getAllTasks(session: ISession): Promise<readonly ISessionTaskWithTarget[]> {
		consoleObservableLogger.debug(`>>> Entering getAllTasks(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getAllTasks(session=${session})`);
		return this._readTasksFromBothTargets(session, () => true);
	}

	async getNonSessionTasks(session: ISession): Promise<readonly INonSessionTaskEntry[]> {
		consoleObservableLogger.debug(`>>> Entering getNonSessionTasks(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getNonSessionTasks(session=${session})`);
		return this._readTasksFromBothTargets(session, t => !t.inAgents);
	}

	/**
	 * Reads tasks from both workspace and user `tasks.json` for a session,
	 * filtering each entry through `predicate` (in addition to the supported-type
	 * check) and tagging it with its storage target.
	 */
	private async _readTasksFromBothTargets(session: ISession, predicate: (task: ITaskEntry) => boolean): Promise<ISessionTaskWithTarget[]> {
		const result: ISessionTaskWithTarget[] = [];
		const targets: TaskStorageTarget[] = ['workspace', 'user'];
		for (const target of targets) {
			const uri = this._getTasksJsonUri(session, target);
			consoleObservableLogger.debug(`_readTasksFromBothTargets(session=${session},predicate=${predicate}): uri → ${uri}`);
			if (!uri) {
				continue;
			}
			const json = await this._readTasksJson(uri);
			consoleObservableLogger.debug(`_readTasksFromBothTargets(session=${session},predicate=${predicate}): json → ${json}`);
			for (const task of json.tasks ?? []) {
				if (predicate(task) && this._isSupportedTask(task)) {
					result.push({ task, target });
				}
			}
		}
		return result;
	}

	async addTaskToSessions(task: ITaskEntry, session: ISession, target: TaskStorageTarget, options?: ITaskRunOptions): Promise<void> {
		const tasksJsonUri = this._getTasksJsonUri(session, target);
		consoleObservableLogger.debug(`addTaskToSessions(task=${task},session=${session},target=${target},options=${options}): tasksJsonUri → ${tasksJsonUri}`);
		if (!tasksJsonUri) {
			consoleObservableLogger.debug(`>>> Entering addTaskToSessions(task=${task},session=${session},target=${target},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting addTaskToSessions(task=${task},session=${session},target=${target},options=${options})`);
			return;
		}

		const tasksJson = await this._readTasksJson(tasksJsonUri);
		consoleObservableLogger.debug(`addTaskToSessions(task=${task},session=${session},target=${target},options=${options}): tasksJson → ${tasksJson}`);
		const tasks = tasksJson.tasks ?? [];
		const index = tasks.findIndex(t => t.label === task.label);
		if (index === -1) {
			return;
		}

		const edits: { path: (string | number)[]; value: unknown }[] = [
			{ path: ['tasks', index, 'inAgents'], value: true },
		];

		if (options) {
			edits.push({
				path: ['tasks', index, 'runOptions'],
				value: options.runOn && options.runOn !== 'default' ? { runOn: options.runOn } : undefined,
			});
		}

		await this._jsonEditingService.write(tasksJsonUri, edits, true);
	}

	async createAndAddTask(label: string | undefined, command: string, session: ISession, target: TaskStorageTarget, options?: ITaskRunOptions): Promise<ITaskEntry | undefined> {
		const tasksJsonUri = this._getTasksJsonUri(session, target);
		consoleObservableLogger.debug(`createAndAddTask(label=${label},command=${command},session=${session},target=${target},options=${options}): tasksJsonUri → ${tasksJsonUri}`);
		if (!tasksJsonUri) {
			consoleObservableLogger.debug(`>>> Entering createAndAddTask(label=${label},command=${command},session=${session},target=${target},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting createAndAddTask(label=${label},command=${command},session=${session},target=${target},options=${options})`);
			return undefined;
		}

		const tasksJson = await this._readTasksJson(tasksJsonUri);
		consoleObservableLogger.debug(`createAndAddTask(label=${label},command=${command},session=${session},target=${target},options=${options}): tasksJson → ${tasksJson}`);
		const tasks = tasksJson.tasks ?? [];
		const resolvedLabel = label?.trim() || command;
		consoleObservableLogger.debug(`createAndAddTask(label=${label},command=${command},session=${session},target=${target},options=${options}): resolvedLabel → ${resolvedLabel}`);
		const newTask: ITaskEntry = {
			label: resolvedLabel,
			type: 'shell',
			command,
			inAgents: true,
			...(options?.runOn && options.runOn !== 'default' ? { runOptions: { runOn: options.runOn } } : {}),
		};

		await this._jsonEditingService.write(tasksJsonUri, [
			{ path: ['version'], value: tasksJson.version ?? '2.0.0' },
			{ path: ['tasks'], value: [...tasks, newTask] }
		], true);

		return newTask;
	}

	async updateTask(originalTaskLabel: string, updatedTask: ITaskEntry, session: ISession, currentTarget: TaskStorageTarget, newTarget: TaskStorageTarget): Promise<void> {
		const currentTasksJsonUri = this._getTasksJsonUri(session, currentTarget);
		consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): currentTasksJsonUri → ${currentTasksJsonUri}`);
		const newTasksJsonUri = this._getTasksJsonUri(session, newTarget);
		consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): newTasksJsonUri → ${newTasksJsonUri}`);
		if (!currentTasksJsonUri || !newTasksJsonUri) {
			consoleObservableLogger.debug(`>>> Entering updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget})`);
			consoleObservableLogger.debug(`<<< Exiting updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget})`);
			return;
		}

		const currentTasksJson = await this._readTasksJson(currentTasksJsonUri);
		consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): currentTasksJson → ${currentTasksJson}`);
		const currentTasks = currentTasksJson.tasks ?? [];
		const currentIndex = currentTasks.findIndex(task => task.label === originalTaskLabel);
		consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): currentIndex → ${currentIndex}`);
		if (currentIndex === -1) {
			return;
		}

		if (currentTasksJsonUri.toString() === newTasksJsonUri.toString()) {
			const updatedTasks = currentTasks.map((task, i) => i === currentIndex ? updatedTask : task);
			consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): updatedTasks → ${updatedTasks}`);
			await this._jsonEditingService.write(currentTasksJsonUri, [
				{ path: ['tasks'], value: updatedTasks },
			], true);
		} else {
			const newTasksJson = await this._readTasksJson(newTasksJsonUri);
			consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): newTasksJson → ${newTasksJson}`);
			const newTasks = newTasksJson.tasks ?? [];

			await this._jsonEditingService.write(currentTasksJsonUri, [
				{ path: ['tasks'], value: currentTasks.filter((_, taskIndex) => taskIndex !== currentIndex) },
			], true);

			await this._jsonEditingService.write(newTasksJsonUri, [
				{ path: ['version'], value: newTasksJson.version ?? '2.0.0' },
				{ path: ['tasks'], value: [...newTasks, updatedTask] },
			], true);
		}

		const repoUri = this._getSessionRepo(session)?.root;
		consoleObservableLogger.debug(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): repoUri → ${repoUri}`);
		if (repoUri) {
			const key = repoUri.toString();
			consoleObservableLogger.warn(`updateTask(originalTaskLabel=${originalTaskLabel},updatedTask=${updatedTask},session=${session},currentTarget=${currentTarget},newTarget=${newTarget}): key → ${key}`);
			if (this._pinnedTaskLabels.get(key) === originalTaskLabel) {
				this._setPinnedTaskLabelForKey(key, updatedTask.label);
			}
		}
	}

	async removeTask(taskLabel: string, session: ISession, target: TaskStorageTarget): Promise<void> {
		const tasksJsonUri = this._getTasksJsonUri(session, target);
		consoleObservableLogger.debug(`removeTask(taskLabel=${taskLabel},session=${session},target=${target}): tasksJsonUri → ${tasksJsonUri}`);
		if (!tasksJsonUri) {
			consoleObservableLogger.debug(`>>> Entering removeTask(taskLabel=${taskLabel},session=${session},target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting removeTask(taskLabel=${taskLabel},session=${session},target=${target})`);
			return;
		}

		const tasksJson = await this._readTasksJson(tasksJsonUri);
		consoleObservableLogger.debug(`removeTask(taskLabel=${taskLabel},session=${session},target=${target}): tasksJson → ${tasksJson}`);
		const tasks = tasksJson.tasks ?? [];
		const index = tasks.findIndex(t => t.label === taskLabel);
		if (index === -1) {
			return;
		}

		await this._jsonEditingService.write(tasksJsonUri, [
			{ path: ['tasks'], value: tasks.filter((_, taskIndex) => taskIndex !== index) },
		], true);

		const repoUri = this._getSessionRepo(session)?.root;
		consoleObservableLogger.debug(`removeTask(taskLabel=${taskLabel},session=${session},target=${target}): repoUri → ${repoUri}`);
		if (repoUri) {
			const key = repoUri.toString();
			consoleObservableLogger.warn(`removeTask(taskLabel=${taskLabel},session=${session},target=${target}): key → ${key}`);
			if (this._pinnedTaskLabels.get(key) === taskLabel) {
				this._setPinnedTaskLabelForKey(key, undefined);
			}
		}
	}

	async runTask(task: ITaskEntry, session: ISession): Promise<IDisposable | undefined> {
		const runner = this._taskRunnerRegistry.getRunner(session);
		consoleObservableLogger.debug(`runTask(task=${task},session=${session}): runner → ${runner}`);
		if (!runner) {
			consoleObservableLogger.debug(`>>> Entering runTask(task=${task},session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting runTask(task=${task},session=${session})`);
			return undefined;
		}
		const handle = await runner.runTask(task, session);
		consoleObservableLogger.debug(`runTask(task=${task},session=${session}): handle → ${handle}`);
		this._onDidRunTask.fire({ task, session });
		return handle;
	}

	getPinnedTaskLabel(repository: URI | undefined): IObservable<string | undefined> {
		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering getPinnedTaskLabel(repository=${repository})`);
			return observableValue('pinnedTaskLabel', undefined);
		}
		const startTime: number = Date.now();

		const key = repository.toString();
		consoleObservableLogger.warn(`getPinnedTaskLabel(repository=${repository}): key → ${key}`);
		let obs = this._pinnedTaskObservables.get(key);
		if (!obs) {
			obs = observableValue('pinnedTaskLabel', this._pinnedTaskLabels.get(key));
			this._pinnedTaskObservables.set(key, obs);
			consoleObservableLogger.debug(`getPinnedTaskLabel(repository=${repository}): obs → ${obs}`);
		}
		return obs;
	}

	setPinnedTaskLabel(repository: URI | undefined, taskLabel: string | undefined): void {
		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering setPinnedTaskLabel(repository=${repository},taskLabel=${taskLabel})`);
			consoleObservableLogger.debug(`<<< Exiting setPinnedTaskLabel(repository=${repository},taskLabel=${taskLabel})`);
			return;
		}

		const key = repository.toString();
		consoleObservableLogger.warn(`setPinnedTaskLabel(repository=${repository},taskLabel=${taskLabel}): key → ${key}`);
		this._setPinnedTaskLabelForKey(key, taskLabel);
		if (taskLabel !== undefined) {
			this._setPinnedBrowserForKey(key, false);
		}
	}

	getBrowserUrl(repository: URI | undefined): IObservable<string | undefined> {
		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering getBrowserUrl(repository=${repository})`);
			return observableValue('browserUrl', undefined);
		}

		const key = repository.toString();
		consoleObservableLogger.warn(`getBrowserUrl(repository=${repository}): key → ${key}`);
		let obs = this._browserUrlObservables.get(key);
		if (!obs) {
			obs = observableValue('browserUrl', this._browserUrls.get(key));
			this._browserUrlObservables.set(key, obs);
			consoleObservableLogger.debug(`getBrowserUrl(repository=${repository}): obs → ${obs}`);
		}
		return obs;
	}

	setBrowserUrl(repository: URI | undefined, url: string | undefined): void {
		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering setBrowserUrl(repository=${repository},url=${url})`);
			consoleObservableLogger.debug(`<<< Exiting setBrowserUrl(repository=${repository},url=${url})`);
			return;
		}

		const key = repository.toString();
		consoleObservableLogger.warn(`setBrowserUrl(repository=${repository},url=${url}): key → ${key}`);
		const trimmed = url?.trim();
		if (!trimmed) {
			consoleObservableLogger.debug(`setBrowserUrl(repository=${repository},url=${url}): trimmed → ${trimmed}`);
			this._browserUrls.delete(key);
		} else {
			this._browserUrls.set(key, trimmed);
		}

		this._saveBrowserUrls();

		const obs = this._browserUrlObservables.get(key);
		consoleObservableLogger.debug(`setBrowserUrl(repository=${repository},url=${url}): obs → ${obs}`);
		if (obs) {
			transaction(tx => obs.set(trimmed || undefined, tx));
		}
	}

	getPinnedBrowser(repository: URI | undefined): IObservable<boolean> {
		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering getPinnedBrowser(repository=${repository})`);
			return observableValue('pinnedBrowser', false);
		}

		const key = repository.toString();
		consoleObservableLogger.warn(`getPinnedBrowser(repository=${repository}): key → ${key}`);
		let obs = this._pinnedBrowserObservables.get(key);
		if (!obs) {
			obs = observableValue('pinnedBrowser', this._pinnedBrowsers.has(key));
			this._pinnedBrowserObservables.set(key, obs);
			consoleObservableLogger.debug(`getPinnedBrowser(repository=${repository}): obs → ${obs}`);
		}
		return obs;
	}

	setPinnedBrowser(repository: URI | undefined, pinned: boolean): void {
		if (!repository) {
			return;
		}

		const key = repository.toString();
		this._setPinnedBrowserForKey(key, pinned);
		if (pinned) {
			this._setPinnedTaskLabelForKey(key, undefined);
		}
	}

	// --- private helpers ---

	private _getSessionRepo(session: ISession) {
		consoleObservableLogger.debug(`>>> Entering _getSessionRepo(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting _getSessionRepo(session=${session})`);
		return session.workspace.get()?.folders[0];
	}

	private _getSessionFolder(session: ISession): URI | undefined {
		consoleObservableLogger.debug(`>>> Entering _getSessionFolder(session=${session})`);
		const repo = this._getSessionRepo(session);
		consoleObservableLogger.debug(`_getSessionFolder(session=${session}): repo → ${repo}`);
		consoleObservableLogger.debug(`<<< Exiting _getSessionFolder(session=${session})`);
		return repo?.workingDirectory ?? repo?.root;
	}

	private _getTasksJsonUri(session: ISession, target: TaskStorageTarget): URI | undefined {
		if (target === 'workspace') {
			consoleObservableLogger.debug(`>>> Entering _getTasksJsonUri(session=${session},target=${target})`);
		consoleObservableLogger.debug(`<<< Exiting _getTasksJsonUri(session=${session},target=${target})`);
			return this._getWorkspaceTasksJsonUri(this._getSessionFolder(session));
		}
		return this._getUserTasksJsonUri();
	}

	private _getWorkspaceTasksJsonUri(folder: URI | undefined): URI | undefined {
		consoleObservableLogger.debug(`>>> Entering _getWorkspaceTasksJsonUri(folder=${folder})`);
		consoleObservableLogger.debug(`<<< Exiting _getWorkspaceTasksJsonUri(folder=${folder})`);
		return folder?.path ? joinPath(folder, '.vscode', 'tasks.json') : undefined;
	}

	private _getUserTasksJsonUri(): URI | undefined {
		const userSettingsResource = this._preferencesService.userSettingsResource;
		consoleObservableLogger.debug(`_getUserTasksJsonUri(): userSettingsResource → ${userSettingsResource}`);
		consoleObservableLogger.debug('>>> Entering _getUserTasksJsonUri()');
		if (!userSettingsResource.path) {
			return undefined;
		}

		const userSettingsFolder = dirname(userSettingsResource);
		consoleObservableLogger.debug(`_getUserTasksJsonUri(): userSettingsFolder → ${userSettingsFolder}`);
		consoleObservableLogger.debug('<<< Exiting _getUserTasksJsonUri()');
		return userSettingsFolder.path ? joinPath(userSettingsFolder, 'tasks.json') : undefined;
	}

	private async _readTasksJson(uri: URI): Promise<ITasksJson> {
		consoleObservableLogger.debug(`>>> Entering _readTasksJson(uri=${uri})`);
		try {
			const content = await this._fileService.readFile(uri);
			consoleObservableLogger.debug(`_readTasksJson(uri=${uri}): content → ${content}`);
			return parse<ITasksJson>(content.value.toString());
		} catch {
			consoleObservableLogger.debug(`<<< Exiting _readTasksJson(uri=${uri})`);
			return {};
		}
	}

	private _isSupportedTask(task: ITaskEntry): boolean {
		consoleObservableLogger.debug(`>>> Entering _isSupportedTask(task=${task})`);
		consoleObservableLogger.debug(`<<< Exiting _isSupportedTask(task=${task})`);
		return !!task.label;
	}

	private _ensureFileWatch(folder: URI | undefined): void {
		const tasksUri = this._getWorkspaceTasksJsonUri(folder);
		consoleObservableLogger.debug(`_ensureFileWatch(folder=${folder}): tasksUri → ${tasksUri}`);
		if (!tasksUri) {
			consoleObservableLogger.debug(`>>> Entering _ensureFileWatch(folder=${folder})`);
			this._watchedResource = undefined;
			this._fileWatcher.clear();
			consoleObservableLogger.debug(`_ensureFileWatch(folder=${folder}): this._watchedResource → ${this._watchedResource}`);
			consoleObservableLogger.debug(`<<< Exiting _ensureFileWatch(folder=${folder})`);
			return;
		}

		if (this._watchedResource && this._watchedResource.toString() === tasksUri.toString()) {
			return;
		}
		this._watchedResource = tasksUri;

		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_ensureFileWatch(folder=${folder}): disposables → ${disposables}`);

		// Watch workspace tasks.json
		disposables.add(this._fileService.watch(tasksUri));

		// Also watch user-level tasks.json so that user session tasks changes refresh the observable
		const userUri = this._getUserTasksJsonUri();
		consoleObservableLogger.debug(`_ensureFileWatch(folder=${folder}): userUri → ${userUri}`);
		if (userUri) {
			disposables.add(this._fileService.watch(userUri));
		}

		disposables.add(this._fileService.onDidFilesChange(e => {
			if (e.affects(tasksUri) || (userUri && e.affects(userUri))) {
				this._refreshSessionTasks(folder);
			}
		}));

		this._fileWatcher.value = disposables;
	}

	private async _refreshSessionTasks(folder: URI | undefined): Promise<void> {
		if (!folder) {
			consoleObservableLogger.debug(`>>> Entering _refreshSessionTasks(folder=${folder})`);
			transaction(tx => this._sessionTasks.set([], tx));
			consoleObservableLogger.debug(`<<< Exiting _refreshSessionTasks(folder=${folder})`);
			return;
		}

		const tasksUri = this._getWorkspaceTasksJsonUri(folder);
		consoleObservableLogger.debug(`_refreshSessionTasks(folder=${folder}): tasksUri → ${tasksUri}`);
		const tasksJson = tasksUri ? await this._readTasksJson(tasksUri) : {};
		consoleObservableLogger.debug(`_refreshSessionTasks(folder=${folder}): tasksJson → ${tasksJson}`);
		const sessionTasks: ISessionTaskWithTarget[] = (tasksJson.tasks ?? [])
			.filter(t => t.inAgents && this._isSupportedTask(t))
			.map(t => ({ task: t, target: 'workspace' as TaskStorageTarget }));

		// Also include user-level session tasks
		const userUri = this._getUserTasksJsonUri();
		consoleObservableLogger.debug(`_refreshSessionTasks(folder=${folder}): userUri → ${userUri}`);
		const userJson = userUri ? await this._readTasksJson(userUri) : {};
		consoleObservableLogger.debug(`_refreshSessionTasks(folder=${folder}): userJson → ${userJson}`);
		const userSessionTasks: ISessionTaskWithTarget[] = (userJson.tasks ?? [])
			.filter(t => t.inAgents && this._isSupportedTask(t))
			.map(t => ({ task: t, target: 'user' as TaskStorageTarget }));

		transaction(tx => this._sessionTasks.set([...sessionTasks, ...userSessionTasks], tx));
	}

	private _loadPinnedTaskLabels(): Map<string, string> {
		const raw = this._storageService.get(SessionsTasksService._PINNED_TASK_LABELS_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_loadPinnedTaskLabels(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _loadPinnedTaskLabels()'); const _start = Date.now();
		if (raw) {
			try {
				return new Map(Object.entries(JSON.parse(raw)));
			} catch {
				// ignore corrupt data
			}
		}
		consoleObservableLogger.info(`_loadPinnedTaskLabels(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug('<<< Exiting _loadPinnedTaskLabels()');
		return new Map();
	}

	private _savePinnedTaskLabels(): void {
		consoleObservableLogger.debug('>>> Entering _savePinnedTaskLabels()');
		this._storageService.store(
			SessionsTasksService._PINNED_TASK_LABELS_KEY,
			JSON.stringify(Object.fromEntries(this._pinnedTaskLabels)),
			StorageScope.APPLICATION,
			StorageTarget.USER
		);
		consoleObservableLogger.debug('<<< Exiting _savePinnedTaskLabels()');
	}

	private _setPinnedTaskLabelForKey(key: string, taskLabel: string | undefined): void {
		if (taskLabel === undefined) {
			consoleObservableLogger.debug(`>>> Entering _setPinnedTaskLabelForKey(key=${key},taskLabel=${taskLabel})`);
			consoleObservableLogger.debug(`<<< Exiting _setPinnedTaskLabelForKey(key=${key},taskLabel=${taskLabel})`);
			this._pinnedTaskLabels.delete(key);
		} else {
			this._pinnedTaskLabels.set(key, taskLabel);
		}

		this._savePinnedTaskLabels();

		const obs = this._pinnedTaskObservables.get(key);
		consoleObservableLogger.debug(`_setPinnedTaskLabelForKey(key=${key},taskLabel=${taskLabel}): obs → ${obs}`);
		if (obs) {
			transaction(tx => obs.set(taskLabel, tx));
		}
	}

	private _loadBrowserUrls(): Map<string, string> {
		const raw = this._storageService.get(SessionsTasksService._BROWSER_URLS_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_loadBrowserUrls(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _loadBrowserUrls()'); const _start = Date.now();
		if (raw) {
			try {
				return new Map(Object.entries(JSON.parse(raw)));
			} catch {
				// ignore corrupt data
			}
		}
		consoleObservableLogger.info(`_loadBrowserUrls(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug('<<< Exiting _loadBrowserUrls()');
		return new Map();
	}

	private _saveBrowserUrls(): void {
		consoleObservableLogger.debug('>>> Entering _saveBrowserUrls()');
		this._storageService.store(
			SessionsTasksService._BROWSER_URLS_KEY,
			JSON.stringify(Object.fromEntries(this._browserUrls)),
			StorageScope.APPLICATION,
			StorageTarget.USER
		);
		consoleObservableLogger.debug('<<< Exiting _saveBrowserUrls()');
	}

	private _loadPinnedBrowsers(): Set<string> {
		const raw = this._storageService.get(SessionsTasksService._PINNED_BROWSERS_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_loadPinnedBrowsers(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _loadPinnedBrowsers()'); const _start = Date.now();
		if (raw) {
			try {
				const arr = JSON.parse(raw);
				if (Array.isArray(arr)) {
					return new Set(arr);
				}
			} catch {
				consoleObservableLogger.debug(`_loadPinnedBrowsers(): arr → ${arr}`);
				// ignore corrupt data
			}
		}
		consoleObservableLogger.info(`_loadPinnedBrowsers(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug('<<< Exiting _loadPinnedBrowsers()');
		return new Set();
	}

	private _savePinnedBrowsers(): void {
		consoleObservableLogger.debug('>>> Entering _savePinnedBrowsers()');
		this._storageService.store(
			SessionsTasksService._PINNED_BROWSERS_KEY,
			JSON.stringify([...this._pinnedBrowsers]),
			StorageScope.APPLICATION,
			StorageTarget.USER
		);
		consoleObservableLogger.debug('<<< Exiting _savePinnedBrowsers()');
	}

	private _setPinnedBrowserForKey(key: string, pinned: boolean): void {
		if (pinned) {
			this._pinnedBrowsers.add(key);
		} else {
			this._pinnedBrowsers.delete(key);
		}

		this._savePinnedBrowsers();

		const obs = this._pinnedBrowserObservables.get(key);
		if (obs) {
			transaction(tx => obs.set(pinned, tx));
		}
	}
}
