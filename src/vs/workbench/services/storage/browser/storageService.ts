consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BroadcastDataChannel } from '../../../../base/browser/broadcast.js';
import { isSafari } from '../../../../base/browser/browser.js';
import { getActiveWindow } from '../../../../base/browser/dom.js';
import { IndexedDB } from '../../../../base/browser/indexedDB.js';
import { DeferredPromise, Promises } from '../../../../base/common/async.js';
import { toErrorMessage } from '../../../../base/common/errorMessage.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { InMemoryStorageDatabase, isStorageItemsChangeEvent, IStorage, IStorageDatabase, IStorageItemsChangeEvent, IUpdateRequest, Storage } from '../../../../base/parts/storage/common/storage.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { AbstractStorageService, isProfileUsingDefaultStorage, IS_NEW_KEY, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { isUserDataProfile, IUserDataProfile } from '../../../../platform/userDataProfile/common/userDataProfile.js';
import { IAnyWorkspaceIdentifier } from '../../../../platform/workspace/common/workspace.js';
import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';

export class BrowserStorageService extends AbstractStorageService {

	private static BROWSER_DEFAULT_FLUSH_INTERVAL = 5 * 1000; // every 5s because async operations are not permitted on shutdown

	private applicationStorage: IStorage | undefined;
	private applicationStorageDatabase: IIndexedDBStorageDatabase | undefined;
	private readonly applicationStoragePromise = new DeferredPromise<{ indexedDb: IIndexedDBStorageDatabase; storage: IStorage }>();

	private applicationSharedStorage: IStorage | undefined;
	private applicationSharedStorageDatabase: IIndexedDBStorageDatabase | undefined;

	private profileStorage: IStorage | undefined;
	private profileStorageDatabase: IIndexedDBStorageDatabase | undefined;
	private profileStorageProfile: IUserDataProfile;
	private readonly profileStorageDisposables = this._register(new DisposableStore());

	private workspaceStorage: IStorage | undefined;
	private workspaceStorageDatabase: IIndexedDBStorageDatabase | undefined;

	get hasPendingUpdate(): boolean {
		return Boolean(
			this.applicationStorageDatabase?.hasPendingUpdate ||
			this.applicationSharedStorageDatabase?.hasPendingUpdate ||
			this.profileStorageDatabase?.hasPendingUpdate ||
			this.workspaceStorageDatabase?.hasPendingUpdate
		);
	}

	async getApplicationStorageValue(key: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getApplicationStorageValue(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting getApplicationStorageValue(key=${key})`);
		return (await this.applicationStoragePromise.p).indexedDb.getValue(key);
	}

	async compareAndSwapApplicationStorage(key: string, expectedValue: string | undefined, newValue: string): Promise<{ readonly swapped: boolean; readonly currentValue: string | undefined }> {
		consoleObservableLogger.debug(`>>> Entering compareAndSwapApplicationStorage(key=${key},expectedValue=${expectedValue},newValue=${newValue})`);
		consoleObservableLogger.debug(`<<< Exiting compareAndSwapApplicationStorage(key=${key},expectedValue=${expectedValue},newValue=${newValue})`);
		return (await this.applicationStoragePromise.p).indexedDb.compareAndSwap(key, expectedValue, newValue);
	}

	constructor(
		private readonly workspace: IAnyWorkspaceIdentifier,
		private readonly userDataProfileService: IUserDataProfileService,
		@ILogService private readonly logService: ILogService,
	) {
		super({ flushInterval: BrowserStorageService.BROWSER_DEFAULT_FLUSH_INTERVAL });
		consoleObservableLogger.debug(`>>> Entering constructor(workspace=${workspace},userDataProfileService=${userDataProfileService},logService=${logService})`);

		this.profileStorageProfile = this.userDataProfileService.currentProfile;

		this.registerListeners();
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},logService=${logService})`);
		consoleObservableLogger.debug(`constructor(workspace=${workspace},userDataProfileService=${userDataProfileService},logService=${logService}): this.profileStorageProfile → ${this.profileStorageProfile}`);
	}

	private registerListeners(): void {
		consoleObservableLogger.debug('>>> Entering registerListeners()');
		this._register(this.userDataProfileService.onDidChangeCurrentProfile(e => e.join(this.switchToProfile(e.profile))));
		consoleObservableLogger.debug('<<< Exiting registerListeners()');
	}

	protected async doInitialize(): Promise<void> {
	consoleObservableLogger.debug('>>> Entering doInitialize()');

		// Init storages
		await Promises.settled([
			this.createApplicationStorage(),
			this.createApplicationSharedStorage(),
			this.createProfileStorage(this.profileStorageProfile),
			this.createWorkspaceStorage()
		]);
		consoleObservableLogger.debug('<<< Exiting doInitialize()');
	}

	private async createApplicationStorage(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering createApplicationStorage()');
		const applicationStorageIndexedDB = await IndexedDBStorageDatabase.createApplicationStorage(this.logService);
		consoleObservableLogger.debug(`createApplicationStorage(): applicationStorageIndexedDB → ${applicationStorageIndexedDB}`);

		this.applicationStorageDatabase = this._register(applicationStorageIndexedDB);
		this.applicationStorage = this._register(new Storage(this.applicationStorageDatabase));

		this._register(this.applicationStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.APPLICATION, e)));

		await this.applicationStorage.init();

		this.updateIsNew(this.applicationStorage);

		this.applicationStoragePromise.complete({ indexedDb: applicationStorageIndexedDB, storage: this.applicationStorage });
		consoleObservableLogger.debug('<<< Exiting createApplicationStorage()');
		consoleObservableLogger.debug(`>>> Entering createApplicationStorage(logService=${logService})`);
		consoleObservableLogger.debug(`<<< Exiting createApplicationStorage(logService=${logService})`);
	}

	private async createApplicationSharedStorage(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering createApplicationSharedStorage()');
		const applicationSharedStorageIndexedDB = await IndexedDBStorageDatabase.createApplicationSharedStorage(this.logService);
		consoleObservableLogger.debug(`createApplicationSharedStorage(): applicationSharedStorageIndexedDB → ${applicationSharedStorageIndexedDB}`);

		this.applicationSharedStorageDatabase = this._register(applicationSharedStorageIndexedDB);
		this.applicationSharedStorage = this._register(new Storage(this.applicationSharedStorageDatabase));

		this._register(this.applicationSharedStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.APPLICATION_SHARED, e)));

		await this.applicationSharedStorage.init();

		this.updateIsNew(this.applicationSharedStorage);
		consoleObservableLogger.debug('<<< Exiting createApplicationSharedStorage()');
		consoleObservableLogger.debug(`>>> Entering createApplicationSharedStorage(logService=${logService})`);
		consoleObservableLogger.debug(`<<< Exiting createApplicationSharedStorage(logService=${logService})`);
	}

	private async createProfileStorage(profile: IUserDataProfile): Promise<void> {

		// First clear any previously associated disposables
		this.profileStorageDisposables.clear();

		// Remember profile associated to profile storage
		this.profileStorageProfile = profile;

		consoleObservableLogger.debug(`createProfileStorage(profile=${profile}): this.profileStorageProfile → ${this.profileStorageProfile}`);
		if (isProfileUsingDefaultStorage(this.profileStorageProfile)) {
		consoleObservableLogger.debug(`>>> Entering createProfileStorage(profile=${profile})`);

			// If we are using default profile storage, the profile storage is
			// actually the same as application storage. As such we
			// avoid creating the storage library a second time on
			// the same DB.

			const { indexedDb: applicationStorageIndexedDB, storage: applicationStorage } = await this.applicationStoragePromise.p;

			this.profileStorageDatabase = applicationStorageIndexedDB;
			this.profileStorage = applicationStorage;

			this.profileStorageDisposables.add(this.profileStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.PROFILE, e)));
		} else {
			const profileStorageIndexedDB = await IndexedDBStorageDatabase.createProfileStorage(this.profileStorageProfile, this.logService);
			consoleObservableLogger.debug(`createProfileStorage(profile=${profile}): profileStorageIndexedDB → ${profileStorageIndexedDB}`);
			consoleObservableLogger.debug(`createProfileStorage(profile=${profile}): this.profileStorage → ${this.profileStorage}`);

			this.profileStorageDatabase = this.profileStorageDisposables.add(profileStorageIndexedDB);
			this.profileStorage = this.profileStorageDisposables.add(new Storage(this.profileStorageDatabase));

			this.profileStorageDisposables.add(this.profileStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.PROFILE, e)));

			await this.profileStorage.init();

			this.updateIsNew(this.profileStorage);
			consoleObservableLogger.debug(`<<< Exiting createProfileStorage(profile=${profile})`);
		}
		consoleObservableLogger.debug(`>>> Entering createProfileStorage(profile=${profile},logService=${logService})`);
		consoleObservableLogger.debug(`<<< Exiting createProfileStorage(profile=${profile},logService=${logService})`);
	}

	private async createWorkspaceStorage(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering createWorkspaceStorage()');
		const workspaceStorageIndexedDB = await IndexedDBStorageDatabase.createWorkspaceStorage(this.workspace.id, this.logService);
		consoleObservableLogger.debug(`createWorkspaceStorage(): workspaceStorageIndexedDB → ${workspaceStorageIndexedDB}`);

		this.workspaceStorageDatabase = this._register(workspaceStorageIndexedDB);
		this.workspaceStorage = this._register(new Storage(this.workspaceStorageDatabase));

		this._register(this.workspaceStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.WORKSPACE, e)));

		await this.workspaceStorage.init();

		this.updateIsNew(this.workspaceStorage);
		consoleObservableLogger.debug('<<< Exiting createWorkspaceStorage()');
		consoleObservableLogger.debug(`>>> Entering createWorkspaceStorage(workspaceId=${workspaceId},logService=${logService})`);
		consoleObservableLogger.debug(`<<< Exiting createWorkspaceStorage(workspaceId=${workspaceId},logService=${logService})`);
	}

	private updateIsNew(storage: IStorage): void {
		const firstOpen = storage.getBoolean(IS_NEW_KEY);
		consoleObservableLogger.debug(`updateIsNew(storage=${storage}): firstOpen → ${firstOpen}`);
		if (firstOpen === undefined) {
			consoleObservableLogger.debug(`>>> Entering updateIsNew(storage=${storage})`);
			consoleObservableLogger.debug(`<<< Exiting updateIsNew(storage=${storage})`);
			storage.set(IS_NEW_KEY, true);
		} else if (firstOpen) {
			storage.set(IS_NEW_KEY, false);
		}
	}

	protected getStorage(scope: StorageScope): IStorage | undefined {
		switch (scope) {
			case StorageScope.APPLICATION_SHARED:
				return this.applicationSharedStorage;
			case StorageScope.APPLICATION:
				return this.applicationStorage;
			case StorageScope.PROFILE:
				return this.profileStorage;
			default:
				consoleObservableLogger.debug(`<<< Exiting getStorage(scope=${scope})`);
				return this.workspaceStorage;
		}
	}

	protected getLogDetails(scope: StorageScope): string | undefined {
		switch (scope) {
			case StorageScope.APPLICATION_SHARED:
				return this.applicationSharedStorageDatabase?.name;
			case StorageScope.APPLICATION:
				return this.applicationStorageDatabase?.name;
			case StorageScope.PROFILE:
				return this.profileStorageDatabase?.name;
			default:
				consoleObservableLogger.debug(`<<< Exiting getLogDetails(scope=${scope})`);
				return this.workspaceStorageDatabase?.name;
		}
	}

	protected async switchToProfile(toProfile: IUserDataProfile): Promise<void> {
		if (!this.canSwitchProfile(this.profileStorageProfile, toProfile)) {
			consoleObservableLogger.debug(`>>> Entering switchToProfile(toProfile=${toProfile})`);
			consoleObservableLogger.debug(`<<< Exiting switchToProfile(toProfile=${toProfile})`);
			return;
		}

		const oldProfileStorage = assertReturnsDefined(this.profileStorage);
		consoleObservableLogger.debug(`switchToProfile(toProfile=${toProfile}): oldProfileStorage → ${oldProfileStorage}`);
		const oldItems = oldProfileStorage.items;

		// Close old profile storage but only if this is
		// different from application storage!
		if (oldProfileStorage !== this.applicationStorage) {
			await oldProfileStorage.close();
		}

		// Create new profile storage & init
		await this.createProfileStorage(toProfile);

		// Handle data switch and eventing
		this.switchData(oldItems, assertReturnsDefined(this.profileStorage), StorageScope.PROFILE);
	}

	protected async switchToWorkspace(toWorkspace: IAnyWorkspaceIdentifier, preserveData: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering switchToWorkspace(toWorkspace=${toWorkspace},preserveData=${preserveData})`);
		consoleObservableLogger.debug(`<<< Exiting switchToWorkspace(toWorkspace=${toWorkspace},preserveData=${preserveData})`);
		throw new Error('Migrating storage is currently unsupported in Web');
	}

	protected override shouldFlushWhenIdle(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldFlushWhenIdle()');
		// this flush() will potentially cause new state to be stored
		// since new state will only be created while the document
		// has focus, one optimization is to not run this when the
		// document has no focus, assuming that state has not changed
		//
		// another optimization is to not collect more state if we
		// have a pending update already running which indicates
		// that the connection is either slow or disconnected and
		// thus unhealthy.
		consoleObservableLogger.debug('<<< Exiting shouldFlushWhenIdle()');
		return getActiveWindow().document.hasFocus() && !this.hasPendingUpdate;
	}

	close(): void {

		// Safari: there is an issue where the page can hang on load when
		// a previous session has kept IndexedDB transactions running.
		// The only fix seems to be to cancel any pending transactions
		// (https://github.com/microsoft/vscode/issues/136295)
		//
		// On all other browsers, we keep the databases opened because
		// we expect data to be written when the unload happens.
		if (isSafari) {
			consoleObservableLogger.debug('>>> Entering close()');
			this.applicationStorage?.close();
			this.applicationSharedStorageDatabase?.close();
			this.profileStorageDatabase?.close();
			consoleObservableLogger.debug('<<< Exiting close()');
			this.workspaceStorageDatabase?.close();
		}

		// Always dispose to ensure that no timeouts or callbacks
		// get triggered in this phase.
		this.dispose();
	}

	async clear(): Promise<void> {

		// Clear key/values
		for (const scope of [StorageScope.APPLICATION, StorageScope.APPLICATION_SHARED, StorageScope.PROFILE, StorageScope.WORKSPACE]) {
			consoleObservableLogger.debug('>>> Entering clear()');
			for (const target of [StorageTarget.USER, StorageTarget.MACHINE]) {
				for (const key of this.keys(scope, target)) {
					this.remove(key, scope);
				}
			}

			consoleObservableLogger.debug('<<< Exiting clear()');
			await this.getStorage(scope)?.whenFlushed();
		}

		// Clear databases
		await Promises.settled([
			this.applicationStorageDatabase?.clear() ?? Promise.resolve(),
			this.applicationSharedStorageDatabase?.clear() ?? Promise.resolve(),
			this.profileStorageDatabase?.clear() ?? Promise.resolve(),
			this.workspaceStorageDatabase?.clear() ?? Promise.resolve()
		]);
	}

	hasScope(scope: IAnyWorkspaceIdentifier | IUserDataProfile): boolean {
		if (isUserDataProfile(scope)) {
			consoleObservableLogger.debug(`>>> Entering hasScope(scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting hasScope(scope=${scope})`);
			return this.profileStorageProfile.id === scope.id;
		}

		return this.workspace.id === scope.id;
	}
}

interface IIndexedDBStorageDatabase extends IStorageDatabase, IDisposable {

	/**
	 * Name of the database.
	 */
	readonly name: string;

	/**
	 * Whether an update in the DB is currently pending
	 * (either update or delete operation).
	 */
	readonly hasPendingUpdate: boolean;

	getValue(key: string): Promise<string | undefined>;
	compareAndSwap(key: string, expectedValue: string | undefined, newValue: string): Promise<{ readonly swapped: boolean; readonly currentValue: string | undefined }>;

	/**
	 * For testing only.
	 */
	clear(): Promise<void>;
}

class InMemoryIndexedDBStorageDatabase extends InMemoryStorageDatabase implements IIndexedDBStorageDatabase {

	readonly hasPendingUpdate = false;
	readonly name = 'in-memory-indexedb-storage';

	async getValue(key: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getValue(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting getValue(key=${key})`);
		return (await this.getItems()).get(key);
	}

	async compareAndSwap(key: string, expectedValue: string | undefined, newValue: string): Promise<{ readonly swapped: boolean; readonly currentValue: string | undefined }> {
		const items = await this.getItems();
		consoleObservableLogger.debug(`compareAndSwap(key=${key},expectedValue=${expectedValue},newValue=${newValue}): items → ${items}`);
		const currentValue = items.get(key);
		consoleObservableLogger.debug(`compareAndSwap(key=${key},expectedValue=${expectedValue},newValue=${newValue}): currentValue → ${currentValue}`);
		if (currentValue !== expectedValue) {
			consoleObservableLogger.debug(`>>> Entering compareAndSwap(key=${key},expectedValue=${expectedValue},newValue=${newValue})`);
			consoleObservableLogger.debug(`<<< Exiting compareAndSwap(key=${key},expectedValue=${expectedValue},newValue=${newValue})`);
			return { swapped: false, currentValue };
		}

		await this.updateItems({ insert: new Map([[key, newValue]]) });
		return { swapped: true, currentValue: newValue };
	}

	async clear(): Promise<void> {
		(await this.getItems()).clear();
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		// No-op
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface IndexedDBStorageDatabaseOptions {
	id: string;
	broadcastChanges?: boolean;
}

export class IndexedDBStorageDatabase extends Disposable implements IIndexedDBStorageDatabase {

	static async createApplicationStorage(logService: ILogService): Promise<IIndexedDBStorageDatabase> {
		return IndexedDBStorageDatabase.create({ id: 'global', broadcastChanges: true }, logService);
	}

	static async createApplicationSharedStorage(logService: ILogService): Promise<IIndexedDBStorageDatabase> {
		return IndexedDBStorageDatabase.create({ id: 'global-shared', broadcastChanges: true }, logService);
	}

	static async createProfileStorage(profile: IUserDataProfile, logService: ILogService): Promise<IIndexedDBStorageDatabase> {
		return IndexedDBStorageDatabase.create({ id: `global-${profile.id}`, broadcastChanges: true }, logService);
	}

	static async createWorkspaceStorage(workspaceId: string, logService: ILogService): Promise<IIndexedDBStorageDatabase> {
		return IndexedDBStorageDatabase.create({ id: workspaceId }, logService);
	}

	static async create(options: IndexedDBStorageDatabaseOptions, logService: ILogService): Promise<IIndexedDBStorageDatabase> {
		try {
			const database = new IndexedDBStorageDatabase(options, logService);
			consoleObservableLogger.debug(`create(options=${options},logService=${logService}): database → ${database}`);
			await database.whenConnected;

			return database;
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering create(options=${options},logService=${logService})`);
			logService.error(`[IndexedDB Storage ${options.id}] create(): ${toErrorMessage(error, true)}`);
			consoleObservableLogger.error(`Exception in create(options=${options},logService=${logService}): ${(error as Error).message}`, error);

			consoleObservableLogger.debug(`<<< Exiting create(options=${options},logService=${logService})`);
			return new InMemoryIndexedDBStorageDatabase();
		}
	}

	private static readonly STORAGE_DATABASE_PREFIX = 'vscode-web-state-db-';
	private static readonly STORAGE_OBJECT_STORE = 'ItemTable';

	private readonly _onDidChangeItemsExternal = this._register(new Emitter<IStorageItemsChangeEvent>());
	readonly onDidChangeItemsExternal = this._onDidChangeItemsExternal.event;

	private broadcastChannel: BroadcastDataChannel<IStorageItemsChangeEvent> | undefined;

	private pendingUpdate: Promise<boolean> | undefined = undefined;
	get hasPendingUpdate(): boolean { return !!this.pendingUpdate; }

	readonly name: string;
	private readonly whenConnected: Promise<IndexedDB>;

	private constructor(
		options: IndexedDBStorageDatabaseOptions,
		private readonly logService: ILogService
	) {
		super();

		this.name = `${IndexedDBStorageDatabase.STORAGE_DATABASE_PREFIX}${options.id}`;
		this.broadcastChannel = options.broadcastChanges ? this._register(new BroadcastDataChannel<IStorageItemsChangeEvent>(this.name)) : undefined;

		this.whenConnected = this.connect();
		consoleObservableLogger.debug(`constructor(options=${options},logService=${logService}): this.name → ${this.name}`);

		this.registerListeners();
	}

	private registerListeners(): void {

		// Check for storage change events from other
		// windows/tabs via `BroadcastChannel` mechanisms.
		if (this.broadcastChannel) {
			this._register(this.broadcastChannel.onDidReceiveData(data => {
				if (isStorageItemsChangeEvent(data)) {
					this._onDidChangeItemsExternal.fire(data);
				}
			}));
		}
	}

	private async connect(): Promise<IndexedDB> {
		try {
			consoleObservableLogger.debug('>>> Entering connect()');
			consoleObservableLogger.debug('<<< Exiting connect()');
			return await IndexedDB.create(this.name, undefined, [IndexedDBStorageDatabase.STORAGE_OBJECT_STORE]);
		} catch (error) {
			this.logService.error(`[IndexedDB Storage ${this.name}] connect() error: ${toErrorMessage(error)}`);

			throw error;
		}
	}

	async getItems(): Promise<Map<string, string>> {
		consoleObservableLogger.debug('>>> Entering getItems()');
		const db = await this.whenConnected;

		function isValid(value: unknown): value is string {
		consoleObservableLogger.debug('<<< Exiting getItems()');
			return typeof value === 'string';
		}

		return db.getKeyValues<string>(IndexedDBStorageDatabase.STORAGE_OBJECT_STORE, isValid);
	}

	async getValue(key: string): Promise<string | undefined> {
		const db = await this.whenConnected;
		const value = await db.runInTransaction(IndexedDBStorageDatabase.STORAGE_OBJECT_STORE, 'readonly', objectStore => objectStore.get(key));
		consoleObservableLogger.debug(`getValue(key=${key}): value → ${value}`);
		return typeof value === 'string' ? value : undefined;
	}

	async updateItems(request: IUpdateRequest): Promise<void> {

		// Run the update
		let didUpdate = false;
		consoleObservableLogger.debug(`updateItems(request=${request}): didUpdate → ${didUpdate}`);
		this.pendingUpdate = this.doUpdateItems(request);
		try {
			didUpdate = await this.pendingUpdate;
		} finally {
			this.pendingUpdate = undefined;
		}

		consoleObservableLogger.debug(`updateItems(request=${request}): this.pendingUpdate → ${this.pendingUpdate}`);
		// Broadcast changes to other windows/tabs if enabled
		// and only if we actually did update storage items.
		if (this.broadcastChannel && didUpdate) {
			consoleObservableLogger.debug(`>>> Entering updateItems(request=${request})`);
			const event: IStorageItemsChangeEvent = {
				changed: request.insert,
				deleted: request.delete
			};

			this.broadcastChannel.postData(event);
			consoleObservableLogger.debug(`<<< Exiting updateItems(request=${request})`);
		}
	}

	async compareAndSwap(key: string, expectedValue: string | undefined, newValue: string): Promise<{ readonly swapped: boolean; readonly currentValue: string | undefined }> {
		const db = await this.whenConnected;
		const result = await db.compareAndSwap(
			IndexedDBStorageDatabase.STORAGE_OBJECT_STORE,
			key,
			expectedValue,
			newValue,
			(value): value is string => typeof value === 'string',
		);
		if (result.swapped) {
			const event = { changed: new Map([[key, newValue]]) };
			this._onDidChangeItemsExternal.fire(event);
			this.broadcastChannel?.postData(event);
		}
		consoleObservableLogger.debug(`compareAndSwap(key=${key},expectedValue=${expectedValue},newValue=${newValue}): result → ${result}`);
		return result;
	}

	private async doUpdateItems(request: IUpdateRequest): Promise<boolean> {

		// Return early if the request is empty
		const toInsert = request.insert;
		const toDelete = request.delete;
		if ((!toInsert && !toDelete) || (toInsert?.size === 0 && toDelete?.size === 0)) {
			consoleObservableLogger.debug(`>>> Entering doUpdateItems(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting doUpdateItems(request=${request})`);
			return false;
		}

		const db = await this.whenConnected;

		// Update `ItemTable` with inserts and/or deletes
		await db.runInTransaction(IndexedDBStorageDatabase.STORAGE_OBJECT_STORE, 'readwrite', objectStore => {
			const requests: IDBRequest[] = [];

			// Inserts
			if (toInsert) {
				for (const [key, value] of toInsert) {
					requests.push(objectStore.put(value, key));
				}
			}

			// Deletes
			if (toDelete) {
				for (const key of toDelete) {
					requests.push(objectStore.delete(key));
				}
			}

			return requests;
		});

		return true;
	}

	async optimize(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering optimize()');
		// not suported in IndexedDB
		consoleObservableLogger.debug('<<< Exiting optimize()');
	}

	async close(): Promise<void> {
		const db = await this.whenConnected;

		// Wait for pending updates to having finished
		await this.pendingUpdate;

		// Finally, close IndexedDB
		return db.close();
	}

	async clear(): Promise<void> {
		const db = await this.whenConnected;

		await db.runInTransaction(IndexedDBStorageDatabase.STORAGE_OBJECT_STORE, 'readwrite', objectStore => objectStore.clear());
	}
}
