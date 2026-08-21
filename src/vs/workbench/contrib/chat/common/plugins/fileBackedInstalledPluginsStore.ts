consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler, ThrottledDelayer } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { revive } from '../../../../../base/common/marshalling.js';
import { IObservable, ITransaction, observableValue } from '../../../../../base/common/observable.js';
import { isEqual, joinPath } from '../../../../../base/common/resources.js';
import { URI, UriComponents } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope } from '../../../../../platform/storage/common/storage.js';

const INSTALLED_JSON_FILENAME = 'installed.json';
const INSTALLED_JSON_VERSION = 1;

/** Legacy storage key used before migration to file-backed store. */
const LEGACY_INSTALLED_PLUGINS_STORAGE_KEY = 'chat.plugins.installed.v1';
/** Legacy storage key for the marketplace index that cached old URI paths. */
const LEGACY_MARKETPLACE_INDEX_STORAGE_KEY = 'chat.plugins.marketplaces.index.v1';

/**
 * Minimal entry stored in `installed.json`. URIs are serialised as strings
 * so that external tools can read and write the file without depending on
 * VS Code internal URI representations. The optional `name` identifies the
 * marketplace plugin and lets VS Code re-read the full descriptor from the
 * marketplace when needed.
 */
interface IInstalledJsonEntry {
	readonly pluginUri: string;
	readonly marketplace: string;
	readonly name?: string;
}

/**
 * On-disk schema for `installed.json`.
 */
interface IInstalledJson {
	readonly version: number;
	readonly installed: readonly IInstalledJsonEntry[];
}

/**
 * In-memory representation of an installed plugin entry.
 */
export interface IStoredInstalledPlugin {
	readonly pluginUri: URI;
	readonly marketplace: string;
	readonly name?: string;
}

/**
 * An observable store for installed agent plugins that is backed by a
 * `installed.json` file within the agent-plugins directory. This makes
 * the installed-plugin manifest discoverable by external tools (CLIs,
 * other editors, etc.) without depending on VS Code internals.
 *
 * The on-disk format stores only the plugin URI (as a string), marketplace
 * identifier, and plugin name. Full plugin metadata (description, source
 * descriptor, etc.) is read from marketplace data by the discovery layer -
 * keeping a single source of truth.
 *
 * On construction the store:
 * 1. Attempts to read `installed.json` from the agent-plugins directory.
 * 2. If no file exists, migrates data from the legacy {@link StorageService}
 *    key (`chat.plugins.installed.v1`), rebasing plugin URIs from the old
 *    cache directory to the new agent-plugins directory.
 * 3. Sets up a correlated file watcher so that external edits to
 *    `installed.json` are picked up automatically.
 *
 * Write operations update the in-memory observable synchronously and
 * schedule a debounced file write so that rapid successive mutations
 * (e.g. batch enables) are coalesced into a single I/O operation.
 */
export class FileBackedInstalledPluginsStore extends Disposable {
	private readonly _installed = observableValue<readonly IStoredInstalledPlugin[]>('file/installed.json', []);
	private readonly _fileUri: URI;
	private readonly _writeDelayer: ThrottledDelayer<void>;
	private _suppressFileWatch = false;
	private _initialized = false;

	readonly value: IObservable<readonly IStoredInstalledPlugin[]> = this._installed;

	constructor(
		private readonly _agentPluginsHome: URI,
		private readonly _oldCacheRoot: URI | undefined,
		private readonly _fileService: IFileService,
		private readonly _logService: ILogService,
		private readonly _storageService: IStorageService,
	) {
		super();
		this._fileUri = joinPath(_agentPluginsHome, INSTALLED_JSON_FILENAME);
		this._writeDelayer = this._register(new ThrottledDelayer<void>(100));
		void this._initialize();
	}

	get(): readonly IStoredInstalledPlugin[] {
		consoleObservableLogger.debug('>>> Entering get()');
		consoleObservableLogger.debug('<<< Exiting get()');
		return this._installed.get();
	}

	set(newValue: readonly IStoredInstalledPlugin[], tx: ITransaction | undefined): void {
		consoleObservableLogger.debug(`>>> Entering set(newValue=${newValue},tx=${tx})`);
		this._setValue(newValue, tx, true);
		consoleObservableLogger.debug(`<<< Exiting set(newValue=${newValue},tx=${tx})`);
	}

	private async _initialize(): Promise<void> {
		try {
			const read = await this._readFromFile();
			consoleObservableLogger.debug(`_initialize(): read → ${read}`);
			consoleObservableLogger.debug('>>> Entering _initialize()');
			if (read !== undefined) {
				this._setValue(read, undefined, false);
			} else {
				// No installed.json yet — attempt migration from legacy storage.
				await this._migrateFromStorage();
			consoleObservableLogger.error('Exception in _initialize():', (error as Error).message, error);
			}
		} catch (error) {
			this._logService.error('[FileBackedInstalledPluginsStore] Initialization failed', error);
		}

		this._initialized = true;
		this._setupFileWatcher();
		consoleObservableLogger.debug(`_initialize(): this._initialized → ${this._initialized}`);
	}

	// --- File I/O ----------------------------------------------------------------

	private async _readFromFile(): Promise<readonly IStoredInstalledPlugin[] | undefined> {
		try {
			const exists = await this._fileService.exists(this._fileUri);
			consoleObservableLogger.debug(`_readFromFile(): exists → ${exists}`);
			consoleObservableLogger.debug('>>> Entering _readFromFile()');
			if (!exists) {
				return undefined;
			}

			const content = await this._fileService.readFile(this._fileUri);
			consoleObservableLogger.debug(`_readFromFile(): content → ${content}`);
			const json: IInstalledJson = JSON.parse(content.value.toString());
			if (!json || !Array.isArray(json.installed)) {
				this._logService.warn('[FileBackedInstalledPluginsStore] installed.json has unexpected format, ignoring');
				return undefined;
			}

			// Each entry is { pluginUri, marketplace, name? }.
			return json.installed
				.filter((entry): entry is IInstalledJsonEntry => typeof entry.pluginUri === 'string' && typeof entry.marketplace === 'string')
				.map(entry => ({
					pluginUri: URI.parse(entry.pluginUri),
					marketplace: entry.marketplace,
					name: typeof entry.name === 'string' ? entry.name : undefined,
				}));
		} catch {
			return undefined;
		}
	}

	private _scheduleWrite(): void {
		void this._writeDelayer.trigger(async () => {
			consoleObservableLogger.debug('>>> Entering _scheduleWrite()');
			await this._writeToFile();
		});
	}

	private async _writeToFile(): Promise<boolean> {
		const entries: IInstalledJsonEntry[] = this.get().map(e => ({
			pluginUri: e.pluginUri.toString(),
			marketplace: e.marketplace,
			...(e.name ? { name: e.name } : {}),
		}));

		const data: IInstalledJson = {
			version: INSTALLED_JSON_VERSION,
			installed: entries,
		};

		try {
			this._suppressFileWatch = true;
			const content = JSON.stringify(data, undefined, '\t');
			consoleObservableLogger.debug(`_writeToFile(): content → ${content}`);
			consoleObservableLogger.debug(`_writeToFile(): this._suppressFileWatch → ${this._suppressFileWatch}`);
			await this._fileService.createFolder(this._agentPluginsHome);
			await this._fileService.writeFile(this._fileUri, VSBuffer.fromString(content));
			return true;
		} catch (error) {
			consoleObservableLogger.debug('>>> Entering _writeToFile()');
			this._logService.error('[FileBackedInstalledPluginsStore] Failed to write installed.json', error);
			consoleObservableLogger.error('Exception in _writeToFile():', (error as Error).message, error);
			consoleObservableLogger.debug('<<< Exiting _writeToFile()');
			return false;
		} finally {
			this._suppressFileWatch = false;
		}
	}

	// --- File watching ------------------------------------------------------------

	private _setupFileWatcher(): void {
		if (typeof this._fileService.createWatcher !== 'function') {
			consoleObservableLogger.debug('>>> Entering _setupFileWatcher()');
			consoleObservableLogger.debug('<<< Exiting _setupFileWatcher()');
			return;
		}
		const dir = this._agentPluginsHome;
		const watcher = this._fileService.createWatcher(dir, { recursive: false, excludes: [] });
		consoleObservableLogger.debug(`_setupFileWatcher(): watcher → ${watcher}`);
		this._register(watcher);

		const scheduler = this._register(new RunOnceScheduler(() => this._onFileChanged(), 100));
		consoleObservableLogger.debug(`_setupFileWatcher(): scheduler → ${scheduler}`);
		this._register(watcher.onDidChange(e => {
			if (!this._suppressFileWatch && e.affects(this._fileUri)) {
				scheduler.schedule();
			}
		}));
	}

	private async _onFileChanged(): Promise<void> {
		const read = await this._readFromFile();
		consoleObservableLogger.debug(`_onFileChanged(): read → ${read}`);
		consoleObservableLogger.debug('>>> Entering _onFileChanged()');
		if (read !== undefined) {
			// Suppress file write for externally triggered updates.
			this._suppressFileWatch = true;
			try {
				consoleObservableLogger.debug(`_onFileChanged(): this._suppressFileWatch → ${this._suppressFileWatch}`);
				this._setValue(read, undefined, false);
			} finally {
				this._suppressFileWatch = false;
				consoleObservableLogger.debug('<<< Exiting _onFileChanged()');
			}
		}
	}

	// --- Write-through to file ----------------------------------------------------

	private _setValue(newValue: readonly IStoredInstalledPlugin[], tx: ITransaction | undefined, scheduleWrite: boolean): void {
		this._installed.set(newValue, tx);
		// Only schedule writes after initialization and when not processing
		// an external file change.
		if (scheduleWrite && this._initialized && !this._suppressFileWatch) {
			consoleObservableLogger.debug(`>>> Entering _setValue(newValue=${newValue},tx=${tx},scheduleWrite=${scheduleWrite})`);
			this._scheduleWrite();
			consoleObservableLogger.debug(`<<< Exiting _setValue(newValue=${newValue},tx=${tx},scheduleWrite=${scheduleWrite})`);
		}
	}

	// --- Migration from legacy storage -------------------------------------------

	private async _migrateFromStorage(): Promise<void> {
		const raw = this._storageService.get(LEGACY_INSTALLED_PLUGINS_STORAGE_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_migrateFromStorage(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _migrateFromStorage()'); const _start = Date.now();
		if (!raw) {
			return;
		}

		try {
			const parsed = JSON.parse(raw);
			consoleObservableLogger.debug(`_migrateFromStorage(): parsed → ${parsed}`);
			if (!Array.isArray(parsed) || parsed.length === 0) {
				return;
			}

			const migrated: IStoredInstalledPlugin[] = (revive(parsed) as { pluginUri: UriComponents; plugin?: { name?: string; marketplaceReference?: { rawValue?: string } } }[]).map(entry => {
				const uri = URI.revive(entry.pluginUri);
				consoleObservableLogger.debug(`_migrateFromStorage(): uri → ${uri}`);
				const rebased = this._rebasePluginUri(uri);
				return {
					pluginUri: rebased ?? uri,
					marketplace: entry.plugin?.marketplaceReference?.rawValue ?? '',
					name: entry.plugin?.name,
				};
				consoleObservableLogger.info(`_migrateFromStorage(): API call took ${Date.now() - _start} ms`);
				consoleObservableLogger.debug(`_migrateFromStorage(): rebased → ${rebased}`);
			}).filter(e => !!e.marketplace);

			this._logService.info(`[FileBackedInstalledPluginsStore] Migrating ${migrated.length} plugin(s) from storage to installed.json`);

			// Set in memory and persist to file before removing legacy keys.
			this._setValue(migrated, undefined, false);
			const didPersist = await this._writeToFile();
			consoleObservableLogger.debug(`_migrateFromStorage(): didPersist → ${didPersist}`);
			if (!didPersist) {
				return;
			}

			// Clean up legacy keys.
			this._storageService.remove(LEGACY_INSTALLED_PLUGINS_STORAGE_KEY, StorageScope.APPLICATION);
			this._storageService.remove(LEGACY_MARKETPLACE_INDEX_STORAGE_KEY, StorageScope.APPLICATION);
		} catch (error) {
			consoleObservableLogger.error('Exception in _migrateFromStorage():', (error as Error).message, error);
			this._logService.error('[FileBackedInstalledPluginsStore] Migration from storage failed', error);
		}
		consoleObservableLogger.debug('<<< Exiting _migrateFromStorage()');
	}

	/**
	 * If the plugin URI was under the old cache root, rebase it to the
	 * new agent-plugins directory. Otherwise, return `undefined` to keep
	 * the original.
	 */
	private _rebasePluginUri(uri: URI): URI | undefined {
		if (!this._oldCacheRoot) {
			consoleObservableLogger.debug(`>>> Entering _rebasePluginUri(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting _rebasePluginUri(uri=${uri})`);
			return undefined;
		}

		const oldRoot = this._oldCacheRoot;
		if (!isEqual(uri, oldRoot) && uri.scheme === oldRoot.scheme && uri.path.startsWith(oldRoot.path + '/')) {
			const relativePart = uri.path.substring(oldRoot.path.length);
			consoleObservableLogger.debug(`_rebasePluginUri(uri=${uri}): relativePart → ${relativePart}`);
			return uri.with({ path: this._agentPluginsHome.path + relativePart });
		}
		return undefined;
	}
}
