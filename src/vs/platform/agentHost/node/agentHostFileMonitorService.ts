consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { disposableTimeout } from '../../../base/common/async.js';
import { IExpression, ParsedExpression, parse } from '../../../base/common/glob.js';
import { Disposable, DisposableMap, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { extUriBiasedIgnorePathCase } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import { FileChangesEvent, IFileService } from '../../files/common/files.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';
import { ILogService } from '../../log/common/log.js';

export const IAgentHostFileMonitorService = createDecorator<IAgentHostFileMonitorService>('agentHostFileMonitorService');

export const DEFAULT_AGENT_HOST_WATCH_EXCLUDES: readonly string[] = Object.freeze([
	'**/.git',
	'**/.git/lfs/**',
	'**/.git/logs/**',
	'**/.git/objects/**',
	'**/.git/subtree-cache/**',
	'**/.git/**/*.lock',
	'**/.git/**/FETCH_HEAD',
	'**/.git/**/fsmonitor--daemon/**',
	'**/*.watchman-cookie-*',
]);

export interface IAgentHostFileMonitorOptions {
	readonly excludes?: readonly string[];
	readonly debounceMs?: number;
}

export interface IAgentHostFileMonitorService extends IDisposable {
	readonly _serviceBrand: undefined;
	acquire(folder: URI, callback: () => void, options?: IAgentHostFileMonitorOptions): IDisposable | undefined;
}

interface IMonitorEntry extends IDisposable {
	readonly folder: URI;
	readonly callbacks: Set<() => void>;
	readonly debounce: MutableDisposable<IDisposable>;
	readonly debounceMs: number;
	readonly excludeMatcher: ParsedExpression;
}

function normalizeExcludes(excludes: readonly string[]): readonly string[] {
	consoleObservableLogger.debug(`>>> Entering normalizeExcludes(excludes=${excludes})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeExcludes(excludes=${excludes})`);
	return [...excludes].sort();
}

function parseExcludes(excludes: readonly string[]): ParsedExpression {
	const expression: IExpression = Object.create(null);
	for (const exclude of excludes) {
		consoleObservableLogger.debug(`>>> Entering parseExcludes(excludes=${excludes})`);
		consoleObservableLogger.debug(`<<< Exiting parseExcludes(excludes=${excludes})`);
		expression[exclude] = true;
	}
	return parse(expression);
}

export class AgentHostFileMonitorService extends Disposable implements IAgentHostFileMonitorService {
	declare readonly _serviceBrand: undefined;

	private static readonly _DEFAULT_DEBOUNCE_MS = 750;

	private readonly _entries = this._register(new DisposableMap<string, IMonitorEntry>());

	constructor(
		@IFileService private readonly _fileService: IFileService,
		@ILogService private readonly _logService: ILogService,
	) {
		super();
		this._register(this._fileService.onDidFilesChange(event => this._onDidFilesChange(event)));
		this._register(this._fileService.onDidWatchError(error => {
			this._logService.warn('[AgentHostFileMonitorService] File watcher error', error);
		}));
	}

	acquire(folder: URI, callback: () => void, options: IAgentHostFileMonitorOptions = {}): IDisposable | undefined {
		const canonicalFolder = this._canonicalizeFolder(folder);
		consoleObservableLogger.debug(`acquire(folder=${folder},callback=${callback},options=${options}): canonicalFolder → ${canonicalFolder}`);
		const excludes = normalizeExcludes(options.excludes ?? DEFAULT_AGENT_HOST_WATCH_EXCLUDES);
		consoleObservableLogger.debug(`acquire(folder=${folder},callback=${callback},options=${options}): excludes → ${excludes}`);
		const debounceMs = options.debounceMs ?? AgentHostFileMonitorService._DEFAULT_DEBOUNCE_MS;
		consoleObservableLogger.debug(`acquire(folder=${folder},callback=${callback},options=${options}): debounceMs → ${debounceMs}`);
		const key = this._key(canonicalFolder, excludes, debounceMs);
		consoleObservableLogger.warn(`acquire(folder=${folder},callback=${callback},options=${options}): key → ${key}`);

		let entry = this._entries.get(key);
		consoleObservableLogger.debug(`acquire(folder=${folder},callback=${callback},options=${options}): entry → ${entry}`);
		if (!entry) {
			try {
				entry = this._createEntry(key, canonicalFolder, excludes, debounceMs);
			} catch (err) {
				consoleObservableLogger.error(`Exception in acquire(folder=${folder},callback=${callback},options=${options}): ${(err as Error).message}`, err);
				this._logService.warn(`[AgentHostFileMonitorService] Failed to watch ${canonicalFolder.toString()}`, err);
				return undefined;
			}
			this._entries.set(key, entry);
		}

		entry.callbacks.add(callback);
		return toDisposable(() => {
			const current = this._entries.get(key);
			consoleObservableLogger.debug(`acquire(folder=${folder},callback=${callback},options=${options}): current → ${current}`);
			if (!current) {
				return;
			}
			current.callbacks.delete(callback);
			if (current.callbacks.size === 0) {
				this._entries.deleteAndDispose(key);
			}
		});
	}

	private _createEntry(_key: string, folder: URI, excludes: readonly string[], debounceMs: number): IMonitorEntry {
		const disposable = new DisposableStore();
		consoleObservableLogger.debug(`_createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs}): disposable → ${disposable}`);
		try {
			const debounce = disposable.add(new MutableDisposable<IDisposable>());
			consoleObservableLogger.debug(`_createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs}): debounce → ${debounce}`);
			const callbacks = new Set<() => void>();
			consoleObservableLogger.debug(`_createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs}): callbacks → ${callbacks}`);
			const excludeMatcher = parseExcludes(excludes);
			consoleObservableLogger.debug(`_createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs}): excludeMatcher → ${excludeMatcher}`);
			disposable.add(this._fileService.watch(folder, { recursive: true, excludes: [...excludes] }));
			return { folder, callbacks, debounce, debounceMs, excludeMatcher, dispose: () => disposable.dispose() };
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering _createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs})`);
			disposable.dispose();
			consoleObservableLogger.error(`Exception in _createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _createEntry(_key=${_key},folder=${folder},excludes=${excludes},debounceMs=${debounceMs})`);
			throw err;
		}
	}

	private _onDidFilesChange(event: FileChangesEvent): void {
		for (const key of this._entries.keys()) {
			consoleObservableLogger.debug(`>>> Entering _onDidFilesChange(event=${event})`);
			this._onDidFilesChangeEntry(key, event);
			consoleObservableLogger.debug(`<<< Exiting _onDidFilesChange(event=${event})`);
		}
	}

	private _onDidFilesChangeEntry(key: string, event: FileChangesEvent): void {
		const entry = this._entries.get(key);
		consoleObservableLogger.debug(`_onDidFilesChangeEntry(key=${key},event=${event}): entry → ${entry}`);
		if (!entry || entry.callbacks.size === 0) {
			consoleObservableLogger.debug(`>>> Entering _onDidFilesChangeEntry(key=${key},event=${event})`);
			consoleObservableLogger.error(`Exception in _onDidFilesChangeEntry(key=${key},event=${event}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _onDidFilesChangeEntry(key=${key},event=${event})`);
			return;
		}
		if (!event.affects(entry.folder) || !this._hasRelevantRawChange(entry, event)) {
			return;
		}
		entry.debounce.value = disposableTimeout(() => {
			entry.debounce.clear();
			for (const callback of [...entry.callbacks]) {
				try {
					callback();
				} catch (err) {
					this._logService.warn('[AgentHostFileMonitorService] Folder change callback failed', err);
				}
			}
		}, entry.debounceMs);
	}

	private _hasRelevantRawChange(entry: IMonitorEntry, event: FileChangesEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering _hasRelevantRawChange(entry=${entry},event=${event})`);
		consoleObservableLogger.debug(`<<< Exiting _hasRelevantRawChange(entry=${entry},event=${event})`);
		return this._hasRelevantRawResources(entry, event.rawAdded)
			|| this._hasRelevantRawResources(entry, event.rawUpdated)
			|| this._hasRelevantRawResources(entry, event.rawDeleted);
	}

	private _hasRelevantRawResources(entry: IMonitorEntry, resources: readonly URI[]): boolean {
		for (const resource of resources) {
			consoleObservableLogger.debug(`>>> Entering _hasRelevantRawResources(entry=${entry},resources=${resources})`);
			if (!extUriBiasedIgnorePathCase.isEqualOrParent(resource, entry.folder)) {
				continue;
			}
			if (!this._isExcluded(entry, resource)) {
				return true;
			consoleObservableLogger.debug(`<<< Exiting _hasRelevantRawResources(entry=${entry},resources=${resources})`);
			}
		}
		return false;
	}

	private _isExcluded(entry: IMonitorEntry, resource: URI): boolean {
		const basename = extUriBiasedIgnorePathCase.basename(resource);
		consoleObservableLogger.debug(`_isExcluded(entry=${entry},resource=${resource}): basename → ${basename}`);
		const relativePath = extUriBiasedIgnorePathCase.relativePath(entry.folder, resource);
		consoleObservableLogger.debug(`_isExcluded(entry=${entry},resource=${resource}): relativePath → ${relativePath}`);
		if (relativePath !== undefined && this._matchesExclude(entry, relativePath, basename)) {
			consoleObservableLogger.debug(`>>> Entering _isExcluded(entry=${entry},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting _isExcluded(entry=${entry},resource=${resource})`);
			return true;
		}
		return this._matchesExclude(entry, resource.path, basename);
	}

	private _matchesExclude(entry: IMonitorEntry, path: string, basename: string): boolean {
		consoleObservableLogger.debug(`>>> Entering _matchesExclude(entry=${entry},path=${path},basename=${basename})`);
		consoleObservableLogger.debug(`<<< Exiting _matchesExclude(entry=${entry},path=${path},basename=${basename})`);
		return typeof entry.excludeMatcher(path, basename) === 'string';
	}

	private _canonicalizeFolder(folder: URI): URI {
		consoleObservableLogger.debug(`>>> Entering _canonicalizeFolder(folder=${folder})`);
		consoleObservableLogger.debug(`<<< Exiting _canonicalizeFolder(folder=${folder})`);
		return extUriBiasedIgnorePathCase.removeTrailingPathSeparator(extUriBiasedIgnorePathCase.normalizePath(folder));
	}

	private _key(folder: URI, excludes: readonly string[], debounceMs: number): string {
		consoleObservableLogger.debug(`>>> Entering _key(folder=${folder},excludes=${excludes},debounceMs=${debounceMs})`);
		consoleObservableLogger.debug(`<<< Exiting _key(folder=${folder},excludes=${excludes},debounceMs=${debounceMs})`);
		return `${extUriBiasedIgnorePathCase.getComparisonKey(folder)}\u0000${debounceMs}\u0000${excludes.join('\n')}`;
	}
}
