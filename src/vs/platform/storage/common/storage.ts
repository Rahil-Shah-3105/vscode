consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Promises, RunOnceScheduler, runWhenGlobalIdle } from '../../../base/common/async.js';
import { Emitter, Event, PauseableEmitter } from '../../../base/common/event.js';
import { Disposable, DisposableStore, dispose, MutableDisposable } from '../../../base/common/lifecycle.js';
import { mark } from '../../../base/common/performance.js';
import { isUndefinedOrNull } from '../../../base/common/types.js';
import { InMemoryStorageDatabase, IStorage, IStorageChangeEvent, Storage, StorageHint, StorageValue } from '../../../base/parts/storage/common/storage.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';
import { isUserDataProfile, IUserDataProfile } from '../../userDataProfile/common/userDataProfile.js';
import { IAnyWorkspaceIdentifier } from '../../workspace/common/workspace.js';

export const IS_NEW_KEY = '__$__isNewStorageMarker';
export const TARGET_KEY = '__$__targetStorageMarker';

export const IStorageService = createDecorator<IStorageService>('storageService');

export enum WillSaveStateReason {

	/**
	 * No specific reason to save state.
	 */
	NONE,

	/**
	 * A hint that the workbench is about to shutdown.
	 */
	SHUTDOWN
}

export interface IWillSaveStateEvent {
	readonly reason: WillSaveStateReason;
}

export interface IStorageEntry {
	readonly key: string;
	readonly value: StorageValue;
	readonly scope: StorageScope;
	readonly target: StorageTarget;
}

export interface IWorkspaceStorageValueChangeEvent extends IStorageValueChangeEvent {
	readonly scope: StorageScope.WORKSPACE;
}

export interface IProfileStorageValueChangeEvent extends IStorageValueChangeEvent {
	readonly scope: StorageScope.PROFILE;
}

export interface IApplicationStorageValueChangeEvent extends IStorageValueChangeEvent {
	readonly scope: StorageScope.APPLICATION;
}

export interface IApplicationSharedStorageValueChangeEvent extends IStorageValueChangeEvent {
	readonly scope: StorageScope.APPLICATION_SHARED;
}

export interface IStorageService {

	readonly _serviceBrand: undefined;

	/**
	 * Emitted whenever data is updated or deleted on the given
	 * scope and optional key.
	 *
	 * @param scope the `StorageScope` to listen to changes
	 * @param key the optional key to filter for or all keys of
	 * the scope if `undefined`
	 */
	onDidChangeValue(scope: StorageScope.WORKSPACE, key: string | undefined, disposable: DisposableStore): Event<IWorkspaceStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope.PROFILE, key: string | undefined, disposable: DisposableStore): Event<IProfileStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope.APPLICATION, key: string | undefined, disposable: DisposableStore): Event<IApplicationStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope.APPLICATION_SHARED, key: string | undefined, disposable: DisposableStore): Event<IApplicationSharedStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope, key: string | undefined, disposable: DisposableStore): Event<IStorageValueChangeEvent>;

	/**
	 * Emitted whenever target of a storage entry changes.
	 */
	readonly onDidChangeTarget: Event<IStorageTargetChangeEvent>;

	/**
	 * Emitted when the storage is about to persist. This is the right time
	 * to persist data to ensure it is stored before the application shuts
	 * down.
	 *
	 * The will save state event allows to optionally ask for the reason of
	 * saving the state, e.g. to find out if the state is saved due to a
	 * shutdown.
	 *
	 * Note: this event may be fired many times, not only on shutdown to prevent
	 * loss of state in situations where the shutdown is not sufficient to
	 * persist the data properly.
	 */
	readonly onWillSaveState: Event<IWillSaveStateEvent>;

	/**
	 * Retrieve an element stored with the given key from storage. Use
	 * the provided `defaultValue` if the element is `null` or `undefined`.
	 *
	 * @param scope allows to define the scope of the storage operation
	 * to either the current workspace only, all workspaces or all profiles.
	 */
	get(key: string, scope: StorageScope, fallbackValue: string): string;
	get(key: string, scope: StorageScope, fallbackValue?: string): string | undefined;

	/**
	 * Retrieve an element stored with the given key from storage. Use
	 * the provided `defaultValue` if the element is `null` or `undefined`.
	 * The element will be converted to a `boolean`.
	 *
	 * @param scope allows to define the scope of the storage operation
	 * to either the current workspace only, all workspaces or all profiles.
	 */
	getBoolean(key: string, scope: StorageScope, fallbackValue: boolean): boolean;
	getBoolean(key: string, scope: StorageScope, fallbackValue?: boolean): boolean | undefined;

	/**
	 * Retrieve an element stored with the given key from storage. Use
	 * the provided `defaultValue` if the element is `null` or `undefined`.
	 * The element will be converted to a `number` using `parseInt` with a
	 * base of `10`.
	 *
	 * @param scope allows to define the scope of the storage operation
	 * to either the current workspace only, all workspaces or all profiles.
	 */
	getNumber(key: string, scope: StorageScope, fallbackValue: number): number;
	getNumber(key: string, scope: StorageScope, fallbackValue?: number): number | undefined;

	/**
	 * Retrieve an element stored with the given key from storage. Use
	 * the provided `defaultValue` if the element is `null` or `undefined`.
	 * The element will be converted to a `object` using `JSON.parse`.
	 *
	 * @param scope allows to define the scope of the storage operation
	 * to either the current workspace only, all workspaces or all profiles.
	 */
	getObject<T extends object>(key: string, scope: StorageScope, fallbackValue: T): T;
	getObject<T extends object>(key: string, scope: StorageScope, fallbackValue?: T): T | undefined;

	/**
	 * Store a value under the given key to storage. The value will be
	 * converted to a `string`. Storing either `undefined` or `null` will
	 * remove the entry under the key.
	 *
	 * @param scope allows to define the scope of the storage operation
	 * to either the current workspace only, all workspaces or all profiles.
	 *
	 * @param target allows to define the target of the storage operation
	 * to either the current machine or user.
	 */
	store(key: string, value: StorageValue, scope: StorageScope, target: StorageTarget): void;

	/**
	 * Allows to store multiple values in a bulk operation. Events will only
	 * be emitted when all values have been stored.
	 *
	 * @param external a hint to indicate the source of the operation is external,
	 * such as settings sync or profile changes.
	 */
	storeAll(entries: Array<IStorageEntry>, external: boolean): void;

	/**
	 * Delete an element stored under the provided key from storage.
	 *
	 * The scope argument allows to define the scope of the storage
	 * operation to either the current workspace only, all workspaces
	 * or all profiles.
	 */
	remove(key: string, scope: StorageScope): void;

	/**
	 * Returns all the keys used in the storage for the provided `scope`
	 * and `target`.
	 *
	 * Note: this will NOT return all keys stored in the storage layer.
	 * Some keys may not have an associated `StorageTarget` and thus
	 * will be excluded from the results.
	 *
	 * @param scope allows to define the scope for the keys
	 * to either the current workspace only, all workspaces or all profiles.
	 *
	 * @param target allows to define the target for the keys
	 * to either the current machine or user.
	 */
	keys(scope: StorageScope, target: StorageTarget): string[];

	/**
	 * Log the contents of the storage to the console.
	 */
	log(): void;

	/**
	 * Returns true if the storage service handles the provided scope.
	 */
	hasScope(scope: IAnyWorkspaceIdentifier | IUserDataProfile): boolean;

	/**
	 * Switch storage to another workspace or profile. Optionally preserve the
	 * current data to the new storage.
	 */
	switch(to: IAnyWorkspaceIdentifier | IUserDataProfile, preserveData: boolean): Promise<void>;

	/**
	 * Whether the storage for the given scope was created during this session or
	 * existed before.
	 */
	isNew(scope: StorageScope): boolean;

	/**
	 * Attempts to reduce the DB size via optimization commands if supported.
	 */
	optimize(scope: StorageScope): Promise<void>;

	/**
	 * Allows to flush state, e.g. in cases where a shutdown is
	 * imminent. This will send out the `onWillSaveState` to ask
	 * everyone for latest state.
	 *
	 * @returns a `Promise` that can be awaited on when all updates
	 * to the underlying storage have been flushed.
	 */
	flush(reason?: WillSaveStateReason): Promise<void>;
}

export const enum StorageScope {

	/**
	 * The stored data will be scoped to all workspaces across all profiles
	 * and shared across VS Code and Sessions app.
	 */
	APPLICATION_SHARED = -2,

	/**
	 * The stored data will be scoped to all workspaces across all profiles.
	 */
	APPLICATION = -1,

	/**
	 * The stored data will be scoped to all workspaces of the same profile.
	 */
	PROFILE = 0,

	/**
	 * The stored data will be scoped to the current workspace.
	 */
	WORKSPACE = 1
}

export const enum StorageTarget {

	/**
	 * The stored data is user specific and applies across machines.
	 */
	USER,

	/**
	 * The stored data is machine specific.
	 */
	MACHINE
}

export interface IStorageValueChangeEvent {

	/**
	 * The scope for the storage entry that changed
	 * or was removed.
	 */
	readonly scope: StorageScope;

	/**
	 * The `key` of the storage entry that was changed
	 * or was removed.
	 */
	readonly key: string;

	/**
	 * The `target` can be `undefined` if a key is being
	 * removed.
	 */
	readonly target: StorageTarget | undefined;

	/**
	 * A hint how the storage change event was triggered. If
	 * `true`, the storage change was triggered by an external
	 * source, such as:
	 * - another process (for example another window)
	 * - operations such as settings sync or profiles change
	 */
	readonly external?: boolean;
}

export interface IStorageTargetChangeEvent {

	/**
	 * The scope for the target that changed. Listeners
	 * should use `keys(scope, target)` to get an updated
	 * list of keys for the given `scope` and `target`.
	 */
	readonly scope: StorageScope;
}

interface IKeyTargets {
	[key: string]: StorageTarget;
}

export interface IStorageServiceOptions {
	readonly flushInterval: number;
}

export function loadKeyTargets(storage: IStorage): IKeyTargets {
	const keysRaw = storage.get(TARGET_KEY);
	consoleObservableLogger.debug(`loadKeyTargets(storage=${storage}): keysRaw → ${keysRaw}`);
	if (keysRaw) {
		consoleObservableLogger.debug(`>>> Entering loadKeyTargets(storage=${storage})`);
		try {
			return JSON.parse(keysRaw);
		} catch (error) {
			consoleObservableLogger.error(`Exception in loadKeyTargets(storage=${storage}): ${(error as Error).message}`, error);
			// Fail gracefully
		consoleObservableLogger.debug(`<<< Exiting loadKeyTargets(storage=${storage})`);
		consoleObservableLogger.debug(`<<< Exiting loadKeyTargets(scope=${scope})`);
		}
	}

	return Object.create(null);
}

export abstract class AbstractStorageService extends Disposable implements IStorageService {

	declare readonly _serviceBrand: undefined;

	private static DEFAULT_FLUSH_INTERVAL = 60 * 1000; // every minute

	private readonly _onDidChangeValue = this._register(new PauseableEmitter<IStorageValueChangeEvent>());

	private readonly _onDidChangeTarget = this._register(new PauseableEmitter<IStorageTargetChangeEvent>());
	readonly onDidChangeTarget = this._onDidChangeTarget.event;

	private readonly _onWillSaveState = this._register(new Emitter<IWillSaveStateEvent>());
	readonly onWillSaveState = this._onWillSaveState.event;

	private initializationPromise: Promise<void> | undefined;

	private readonly flushWhenIdleScheduler: RunOnceScheduler;
	private readonly runFlushWhenIdle = this._register(new MutableDisposable());

	constructor(options: IStorageServiceOptions = { flushInterval: AbstractStorageService.DEFAULT_FLUSH_INTERVAL }) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options})`);

		this.flushWhenIdleScheduler = this._register(new RunOnceScheduler(() => this.doFlushWhenIdle(), options.flushInterval));
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options})`);
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	onDidChangeValue(scope: StorageScope.WORKSPACE, key: string | undefined, disposable: DisposableStore): Event<IWorkspaceStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope.PROFILE, key: string | undefined, disposable: DisposableStore): Event<IProfileStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope.APPLICATION, key: string | undefined, disposable: DisposableStore): Event<IApplicationStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope.APPLICATION_SHARED, key: string | undefined, disposable: DisposableStore): Event<IApplicationSharedStorageValueChangeEvent>;
	onDidChangeValue(scope: StorageScope, key: string | undefined, disposable: DisposableStore): Event<IStorageValueChangeEvent> {
		consoleObservableLogger.debug(`>>> Entering onDidChangeValue(scope=${scope},key=${key},disposable=${disposable})`);
		consoleObservableLogger.debug(`<<< Exiting onDidChangeValue(scope=${scope},key=${key},disposable=${disposable})`);
		return Event.filter(this._onDidChangeValue.event, e => e.scope === scope && (key === undefined || e.key === key), disposable);
	}

	private doFlushWhenIdle(): void {
		this.runFlushWhenIdle.value = runWhenGlobalIdle(() => {
			consoleObservableLogger.debug('>>> Entering doFlushWhenIdle()');
			if (this.shouldFlushWhenIdle()) {
				this.flush();
			}
			consoleObservableLogger.info(`doFlushWhenIdle()=: database operation took ${Date.now() - startTime} ms`);

			// repeat
			consoleObservableLogger.debug('<<< Exiting doFlushWhenIdle()');
			this.flushWhenIdleScheduler.schedule();
		});
	}

	protected shouldFlushWhenIdle(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldFlushWhenIdle()');
		consoleObservableLogger.debug('<<< Exiting shouldFlushWhenIdle()');
		return true;
	}

	protected stopFlushWhenIdle(): void {
		consoleObservableLogger.debug('>>> Entering stopFlushWhenIdle()');
		dispose([this.runFlushWhenIdle, this.flushWhenIdleScheduler]);
		consoleObservableLogger.debug('<<< Exiting stopFlushWhenIdle()');
	}

	initialize(): Promise<void> {
		if (!this.initializationPromise) {
			consoleObservableLogger.debug('>>> Entering initialize()');
			this.initializationPromise = (async () => {

				// Init all storage locations
				mark('code/willInitStorage');
				try {
					await this.doInitialize(); // Ask subclasses to initialize storage
				} finally {
					mark('code/didInitStorage');
				}

				// On some OS we do not get enough time to persist state on shutdown (e.g. when
				// Windows restarts after applying updates). In other cases, VSCode might crash,
				// so we periodically save state to reduce the chance of loosing any state.
				// In the browser we do not have support for long running unload sequences. As such,
				// we cannot ask for saving state in that moment, because that would result in a
				// long running operation.
				// Instead, periodically ask customers to save save. The library will be clever enough
				// to only save state that has actually changed.
				this.flushWhenIdleScheduler.schedule();
			consoleObservableLogger.debug('<<< Exiting initialize()');
			})();
		}

		return this.initializationPromise;
	}

	protected emitDidChangeValue(scope: StorageScope, event: IStorageChangeEvent): void {
		const { key, external } = event;

		// Specially handle `TARGET_KEY`
		if (key === TARGET_KEY) {
		consoleObservableLogger.debug(`>>> Entering emitDidChangeValue(scope=${scope},event=${event})`);

			// Clear our cached version which is now out of date
			switch (scope) {
				case StorageScope.APPLICATION_SHARED:
					this._applicationSharedKeyTargets = undefined;
					break;
				case StorageScope.APPLICATION:
					consoleObservableLogger.debug(`emitDidChangeValue(scope=${scope},event=${event}): this._applicationSharedKeyTargets → ${this._applicationSharedKeyTargets}`);
					this._applicationKeyTargets = undefined;
					break;
				case StorageScope.PROFILE:
					consoleObservableLogger.debug(`emitDidChangeValue(scope=${scope},event=${event}): this._applicationKeyTargets → ${this._applicationKeyTargets}`);
					this._profileKeyTargets = undefined;
					break;
				case StorageScope.WORKSPACE:
					consoleObservableLogger.debug(`emitDidChangeValue(scope=${scope},event=${event}): this._profileKeyTargets → ${this._profileKeyTargets}`);
					this._workspaceKeyTargets = undefined;
					consoleObservableLogger.debug(`emitDidChangeValue(scope=${scope},event=${event}): this._workspaceKeyTargets → ${this._workspaceKeyTargets}`);
					break;
			}

			// Emit as `didChangeTarget` event
			this._onDidChangeTarget.fire({ scope });
		}

		// Emit any other key to outside
		else {
			this._onDidChangeValue.fire({ scope, key, target: this.getKeyTargets(scope)[key], external });
			consoleObservableLogger.debug(`<<< Exiting emitDidChangeValue(scope=${scope},event=${event})`);
		}
	}

	protected emitWillSaveState(reason: WillSaveStateReason): void {
		consoleObservableLogger.debug(`>>> Entering emitWillSaveState(reason=${reason})`);
		this._onWillSaveState.fire({ reason });
		consoleObservableLogger.debug(`<<< Exiting emitWillSaveState(reason=${reason})`);
	}

	get(key: string, scope: StorageScope, fallbackValue: string): string;
	get(key: string, scope: StorageScope): string | undefined;
	get(key: string, scope: StorageScope, fallbackValue?: string): string | undefined {
		consoleObservableLogger.debug(`>>> Entering get(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		consoleObservableLogger.debug(`<<< Exiting get(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		return this.getStorage(scope)?.get(key, fallbackValue);
	}

	getBoolean(key: string, scope: StorageScope, fallbackValue: boolean): boolean;
	getBoolean(key: string, scope: StorageScope): boolean | undefined;
	getBoolean(key: string, scope: StorageScope, fallbackValue?: boolean): boolean | undefined {
		consoleObservableLogger.debug(`>>> Entering getBoolean(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		consoleObservableLogger.debug(`<<< Exiting getBoolean(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		return this.getStorage(scope)?.getBoolean(key, fallbackValue);
	}

	getNumber(key: string, scope: StorageScope, fallbackValue: number): number;
	getNumber(key: string, scope: StorageScope): number | undefined;
	getNumber(key: string, scope: StorageScope, fallbackValue?: number): number | undefined {
		consoleObservableLogger.debug(`>>> Entering getNumber(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		consoleObservableLogger.debug(`<<< Exiting getNumber(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		return this.getStorage(scope)?.getNumber(key, fallbackValue);
	}

	getObject(key: string, scope: StorageScope, fallbackValue: object): object;
	getObject(key: string, scope: StorageScope): object | undefined;
	getObject(key: string, scope: StorageScope, fallbackValue?: object): object | undefined {
		consoleObservableLogger.debug(`>>> Entering getObject(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		consoleObservableLogger.debug(`<<< Exiting getObject(key=${key},scope=${scope},fallbackValue=${fallbackValue})`);
		return this.getStorage(scope)?.getObject(key, fallbackValue);
	}

	storeAll(entries: Array<IStorageEntry>, external: boolean): void {
		this.withPausedEmitters(() => {
			consoleObservableLogger.debug(`>>> Entering storeAll(entries=${entries},external=${external})`);
			for (const entry of entries) {
				this.store(entry.key, entry.value, entry.scope, entry.target, external);
				consoleObservableLogger.debug(`<<< Exiting storeAll(entries=${entries},external=${external})`);
			}
		});
	}

	store(key: string, value: StorageValue, scope: StorageScope, target: StorageTarget, external = false): void {

		// We remove the key for undefined/null values
		if (isUndefinedOrNull(value)) {
			consoleObservableLogger.debug(`>>> Entering store(key=${key},value=${value},scope=${scope},target=${target},external=${external})`);
			this.remove(key, scope, external);
			return;
		}

		// Update our datastructures but send events only after
		this.withPausedEmitters(() => {

			// Update key-target map
			this.updateKeyTarget(key, scope, target);

			// Store actual value
			this.getStorage(scope)?.set(key, value, external);
		});
	}

	remove(key: string, scope: StorageScope, external = false): void {

		// Update our datastructures but send events only after
		this.withPausedEmitters(() => {
		consoleObservableLogger.debug(`>>> Entering remove(key=${key},scope=${scope},external=${external})`);

			// Update key-target map
			this.updateKeyTarget(key, scope, undefined);

			// Remove actual key
			this.getStorage(scope)?.delete(key, external);
		});
		consoleObservableLogger.debug(`<<< Exiting remove(key=${key},scope=${scope},external=${external})`);
	}

	private withPausedEmitters(fn: Function): void {
	consoleObservableLogger.debug(`>>> Entering withPausedEmitters(fn=${fn})`);

		// Pause emitters
		this._onDidChangeValue.pause();
		this._onDidChangeTarget.pause();

		try {
			fn();
		} finally {

			// Resume emitters
			this._onDidChangeValue.resume();
			this._onDidChangeTarget.resume();
		}
		consoleObservableLogger.debug(`<<< Exiting withPausedEmitters(fn=${fn})`);
	}

	keys(scope: StorageScope, target: StorageTarget): string[] {
		const keys: string[] = [];

		const keyTargets = this.getKeyTargets(scope);
		consoleObservableLogger.debug(`keys(scope=${scope},target=${target}): keyTargets → ${keyTargets}`);
		for (const key of Object.keys(keyTargets)) {
			consoleObservableLogger.debug(`>>> Entering keys(scope=${scope},target=${target})`);
			const keyTarget = keyTargets[key];
			if (keyTarget === target) {
				keys.push(key);
			consoleObservableLogger.debug(`<<< Exiting keys(scope=${scope},target=${target})`);
			}
		}

		return keys;
	}

	private updateKeyTarget(key: string, scope: StorageScope, target: StorageTarget | undefined, external = false): void {

		// Add
		const keyTargets = this.getKeyTargets(scope);
		consoleObservableLogger.debug(`updateKeyTarget(key=${key},scope=${scope},target=${target},external=${external}): keyTargets → ${keyTargets}`);
		if (typeof target === 'number') {
			consoleObservableLogger.debug(`>>> Entering updateKeyTarget(key=${key},scope=${scope},target=${target},external=${external})`);
			if (keyTargets[key] !== target) {
				keyTargets[key] = target;
				this.getStorage(scope)?.set(TARGET_KEY, JSON.stringify(keyTargets), external);
			consoleObservableLogger.debug(`<<< Exiting updateKeyTarget(key=${key},scope=${scope},target=${target},external=${external})`);
			}
		}

		// Remove
		else {
			if (typeof keyTargets[key] === 'number') {
				delete keyTargets[key];
				this.getStorage(scope)?.set(TARGET_KEY, JSON.stringify(keyTargets), external);
			}
		}
	}

	private _workspaceKeyTargets: IKeyTargets | undefined = undefined;
	private get workspaceKeyTargets(): IKeyTargets {
		if (!this._workspaceKeyTargets) {
			this._workspaceKeyTargets = this.loadKeyTargets(StorageScope.WORKSPACE);
		}

		return this._workspaceKeyTargets;
	}

	private _profileKeyTargets: IKeyTargets | undefined = undefined;
	private get profileKeyTargets(): IKeyTargets {
		if (!this._profileKeyTargets) {
			this._profileKeyTargets = this.loadKeyTargets(StorageScope.PROFILE);
		}

		return this._profileKeyTargets;
	}

	private _applicationKeyTargets: IKeyTargets | undefined = undefined;
	private get applicationKeyTargets(): IKeyTargets {
		if (!this._applicationKeyTargets) {
			this._applicationKeyTargets = this.loadKeyTargets(StorageScope.APPLICATION);
		}

		return this._applicationKeyTargets;
	}

	private _applicationSharedKeyTargets: IKeyTargets | undefined = undefined;
	private get applicationSharedKeyTargets(): IKeyTargets {
		if (!this._applicationSharedKeyTargets) {
			this._applicationSharedKeyTargets = this.loadKeyTargets(StorageScope.APPLICATION_SHARED);
		}

		return this._applicationSharedKeyTargets;
	}

	private getKeyTargets(scope: StorageScope): IKeyTargets {
		switch (scope) {
			case StorageScope.APPLICATION_SHARED:
				return this.applicationSharedKeyTargets;
			case StorageScope.APPLICATION:
				return this.applicationKeyTargets;
			case StorageScope.PROFILE:
				return this.profileKeyTargets;
			default:
				consoleObservableLogger.debug(`<<< Exiting getKeyTargets(scope=${scope})`);
				return this.workspaceKeyTargets;
		}
	}

	private loadKeyTargets(scope: StorageScope): { [key: string]: StorageTarget } {
		const storage = this.getStorage(scope);

		return storage ? loadKeyTargets(storage) : Object.create(null);
	}

	isNew(scope: StorageScope): boolean {
		consoleObservableLogger.debug(`>>> Entering isNew(scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting isNew(scope=${scope})`);
		return this.getBoolean(IS_NEW_KEY, scope) === true;
	}

	async flush(reason = WillSaveStateReason.NONE): Promise<void> {

		// Signal event to collect changes
		this._onWillSaveState.fire({ reason });

		const applicationStorage = this.getStorage(StorageScope.APPLICATION);
		consoleObservableLogger.debug(`flush(reason=${reason}): applicationStorage → ${applicationStorage}`);
		const applicationSharedStorage = this.getStorage(StorageScope.APPLICATION_SHARED);
		consoleObservableLogger.debug(`flush(reason=${reason}): applicationSharedStorage → ${applicationSharedStorage}`);
		const profileStorage = this.getStorage(StorageScope.PROFILE);
		consoleObservableLogger.debug(`flush(reason=${reason}): profileStorage → ${profileStorage}`);
		const workspaceStorage = this.getStorage(StorageScope.WORKSPACE);

		switch (reason) {

			// Unspecific reason: just wait when data is flushed
			case WillSaveStateReason.NONE:
				await Promises.settled([
					applicationStorage?.whenFlushed() ?? Promise.resolve(),
					applicationSharedStorage?.whenFlushed() ?? Promise.resolve(),
					profileStorage?.whenFlushed() ?? Promise.resolve(),
					workspaceStorage?.whenFlushed() ?? Promise.resolve()
				]);
				break;

			// Shutdown: we want to flush as soon as possible
			// and not hit any delays that might be there
			case WillSaveStateReason.SHUTDOWN:
				await Promises.settled([
					applicationStorage?.flush(0) ?? Promise.resolve(),
					applicationSharedStorage?.flush(0) ?? Promise.resolve(),
					profileStorage?.flush(0) ?? Promise.resolve(),
					workspaceStorage?.flush(0) ?? Promise.resolve()
				]);
				consoleObservableLogger.debug(`<<< Exiting flush(reason=${reason})`);
				break;
		}
	}

	async log(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering log()');
		const applicationItems = this.getStorage(StorageScope.APPLICATION)?.items ?? new Map<string, string>();
		const applicationSharedItems = this.getStorage(StorageScope.APPLICATION_SHARED)?.items ?? new Map<string, string>();
		consoleObservableLogger.debug(`log(): applicationItems → ${applicationItems}`);
		consoleObservableLogger.debug(`log(): applicationSharedItems → ${applicationSharedItems}`);
		const profileItems = this.getStorage(StorageScope.PROFILE)?.items ?? new Map<string, string>();
		const workspaceItems = this.getStorage(StorageScope.WORKSPACE)?.items ?? new Map<string, string>();
		consoleObservableLogger.debug(`log(): profileItems → ${profileItems}`);
		consoleObservableLogger.debug(`log(): workspaceItems → ${workspaceItems}`);

		consoleObservableLogger.debug('<<< Exiting log()');
		return logStorage(
			applicationItems,
			applicationSharedItems,
			profileItems,
			workspaceItems,
			this.getLogDetails(StorageScope.APPLICATION) ?? '',
			this.getLogDetails(StorageScope.APPLICATION_SHARED) ?? '',
			this.getLogDetails(StorageScope.PROFILE) ?? '',
			this.getLogDetails(StorageScope.WORKSPACE) ?? ''
		);
	}

	async optimize(scope: StorageScope): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering optimize(scope=${scope})`);

		// Await pending data to be flushed to the DB
		// before attempting to optimize the DB
		const startTime: number = Date.now();
		await this.flush();

		consoleObservableLogger.debug(`<<< Exiting optimize(scope=${scope})`);
		return this.getStorage(scope)?.optimize();
	}

	async switch(to: IAnyWorkspaceIdentifier | IUserDataProfile, preserveData: boolean): Promise<void> {

		// Signal as event so that clients can store data before we switch
		this.emitWillSaveState(WillSaveStateReason.NONE);

		if (isUserDataProfile(to)) {
			consoleObservableLogger.debug(`>>> Entering switch(to=${to},preserveData=${preserveData})`);
			return this.switchToProfile(to, preserveData);
		}

		return this.switchToWorkspace(to, preserveData);
	}

	protected canSwitchProfile(from: IUserDataProfile, to: IUserDataProfile): boolean {
		if (from.id === to.id) {
			consoleObservableLogger.debug(`>>> Entering canSwitchProfile(from=${from},to=${to})`);
			consoleObservableLogger.debug(`<<< Exiting canSwitchProfile(from=${from},to=${to})`);
			return false; // both profiles are same
		}

		if (isProfileUsingDefaultStorage(to) && isProfileUsingDefaultStorage(from)) {
			consoleObservableLogger.debug(`>>> Entering isProfileUsingDefaultStorage(profile=${profile})`);
			consoleObservableLogger.debug(`<<< Exiting isProfileUsingDefaultStorage(profile=${profile})`);
			return false; // both profiles are using default
		}

		return true;
	}

	protected switchData(oldStorage: Map<string, string>, newStorage: IStorage, scope: StorageScope): void {
		this.withPausedEmitters(() => {
			consoleObservableLogger.debug(`>>> Entering switchData(oldStorage=${oldStorage},newStorage=${newStorage},scope=${scope})`);
			// Signal storage keys that have changed
			const handledkeys = new Set<string>();
			consoleObservableLogger.debug(`switchData(oldStorage=${oldStorage},newStorage=${newStorage},scope=${scope}): handledkeys → ${handledkeys}`);
			for (const [key, oldValue] of oldStorage) {
				handledkeys.add(key);

				const newValue = newStorage.get(key);
				consoleObservableLogger.debug(`switchData(oldStorage=${oldStorage},newStorage=${newStorage},scope=${scope}): newValue → ${newValue}`);
				if (newValue !== oldValue) {
					this.emitDidChangeValue(scope, { key, external: true });
				}
			}

			for (const [key] of newStorage.items) {
				if (!handledkeys.has(key)) {
					this.emitDidChangeValue(scope, { key, external: true });
					consoleObservableLogger.debug(`<<< Exiting switchData(oldStorage=${oldStorage},newStorage=${newStorage},scope=${scope})`);
				}
			}
		});
	}

	// --- abstract

	abstract hasScope(scope: IAnyWorkspaceIdentifier | IUserDataProfile): boolean;

	protected abstract doInitialize(): Promise<void>;

	protected abstract getStorage(scope: StorageScope): IStorage | undefined;

	protected abstract getLogDetails(scope: StorageScope): string | undefined;

	protected abstract switchToProfile(toProfile: IUserDataProfile, preserveData: boolean): Promise<void>;
	protected abstract switchToWorkspace(toWorkspace: IAnyWorkspaceIdentifier | IUserDataProfile, preserveData: boolean): Promise<void>;
}

export function isProfileUsingDefaultStorage(profile: IUserDataProfile): boolean {
	consoleObservableLogger.debug(`>>> Entering isProfileUsingDefaultStorage(profile=${profile})`);
	consoleObservableLogger.debug(`<<< Exiting isProfileUsingDefaultStorage(profile=${profile})`);
	return profile.isDefault || !!profile.useDefaultFlags?.globalState;
}

export class InMemoryStorageService extends AbstractStorageService {

	private readonly applicationStorage = this._register(new Storage(new InMemoryStorageDatabase(), { hint: StorageHint.STORAGE_IN_MEMORY }));
	private readonly applicationSharedStorage = this._register(new Storage(new InMemoryStorageDatabase(), { hint: StorageHint.STORAGE_IN_MEMORY }));
	private readonly profileStorage = this._register(new Storage(new InMemoryStorageDatabase(), { hint: StorageHint.STORAGE_IN_MEMORY }));
	private readonly workspaceStorage = this._register(new Storage(new InMemoryStorageDatabase(), { hint: StorageHint.STORAGE_IN_MEMORY }));

	constructor() {
		super();

		this._register(this.workspaceStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.WORKSPACE, e)));
		this._register(this.profileStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.PROFILE, e)));
		this._register(this.applicationStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.APPLICATION, e)));
		this._register(this.applicationSharedStorage.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.APPLICATION_SHARED, e)));
	}

	protected getStorage(scope: StorageScope): IStorage {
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
				return 'inMemory (application-shared)';
			case StorageScope.APPLICATION:
				return 'inMemory (application)';
			case StorageScope.PROFILE:
				return 'inMemory (profile)';
			default:
				consoleObservableLogger.debug(`<<< Exiting getLogDetails(scope=${scope})`);
				return 'inMemory (workspace)';
		}
	}

	protected async doInitialize(): Promise<void> { }

	protected async switchToProfile(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering switchToProfile()');
		// no-op when in-memory
		consoleObservableLogger.debug('<<< Exiting switchToProfile()');
	}

	protected async switchToWorkspace(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering switchToWorkspace()');
		// no-op when in-memory
		consoleObservableLogger.debug('<<< Exiting switchToWorkspace()');
	}

	protected override shouldFlushWhenIdle(): boolean {
		return false;
	}

	hasScope(scope: IAnyWorkspaceIdentifier | IUserDataProfile): boolean {
		consoleObservableLogger.debug(`>>> Entering hasScope(scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting hasScope(scope=${scope})`);
		return false;
	}
}

export async function logStorage(application: Map<string, string>, applicationShared: Map<string, string>, profile: Map<string, string>, workspace: Map<string, string>, applicationPath: string, applicationSharedPath: string, profilePath: string, workspacePath: string): Promise<void> {
	const safeParse = (value: string) => {
		consoleObservableLogger.debug(`>>> Entering logStorage(application=${application},applicationShared=${applicationShared},profile=${profile},workspace=${workspace},applicationPath=${applicationPath},applicationSharedPath=${applicationSharedPath},profilePath=${profilePath},workspacePath=${workspacePath})`);
		try {
			consoleObservableLogger.debug(`>>> Entering safeParse(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting safeParse(value=${value})`);
			return JSON.parse(value);
		} catch (error) {
			consoleObservableLogger.error(`Exception in logStorage(application=${application},applicationShared=${applicationShared},profile=${profile},workspace=${workspace},applicationPath=${applicationPath},applicationSharedPath=${applicationSharedPath},profilePath=${profilePath},workspacePath=${workspacePath}): ${(error as Error).message}`, error);
			return value;
		consoleObservableLogger.debug(`<<< Exiting logStorage(application=${application},applicationShared=${applicationShared},profile=${profile},workspace=${workspace},applicationPath=${applicationPath},applicationSharedPath=${applicationSharedPath},profilePath=${profilePath},workspacePath=${workspacePath})`);
		}
	};

	const applicationItems = new Map<string, string>();
	const applicationItemsParsed = new Map<string, string>();
	application.forEach((value, key) => {
		applicationItems.set(key, value);
		applicationItemsParsed.set(key, safeParse(value));
	});

	const applicationSharedItems = new Map<string, string>();
	const applicationSharedItemsParsed = new Map<string, string>();
	applicationShared.forEach((value, key) => {
		applicationSharedItems.set(key, value);
		applicationSharedItemsParsed.set(key, safeParse(value));
	});

	const profileItems = new Map<string, string>();
	const profileItemsParsed = new Map<string, string>();
	profile.forEach((value, key) => {
		profileItems.set(key, value);
		profileItemsParsed.set(key, safeParse(value));
	});

	const workspaceItems = new Map<string, string>();
	const workspaceItemsParsed = new Map<string, string>();
	workspace.forEach((value, key) => {
		workspaceItems.set(key, value);
		workspaceItemsParsed.set(key, safeParse(value));
	});

	if (applicationPath !== profilePath) {
		console.group(`Storage: Application (path: ${applicationPath})`);
	} else {
		console.group(`Storage: Application & Profile (path: ${applicationPath}, default profile)`);
	}
	const applicationValues: { key: string; value: string }[] = [];
	applicationItems.forEach((value, key) => {
		applicationValues.push({ key, value });
	});
	console.table(applicationValues);
	console.groupEnd();

	console.log(applicationItemsParsed);

	console.group(`Storage: Application Shared (path: ${applicationSharedPath})`);
	const applicationSharedValues: { key: string; value: string }[] = [];
	applicationSharedItems.forEach((value, key) => {
		applicationSharedValues.push({ key, value });
	});
	console.table(applicationSharedValues);
	console.groupEnd();

	console.log(applicationSharedItemsParsed);

	if (applicationPath !== profilePath) {
		console.group(`Storage: Profile (path: ${profilePath}, profile specific)`);
		const profileValues: { key: string; value: string }[] = [];
		profileItems.forEach((value, key) => {
			profileValues.push({ key, value });
		});
		console.table(profileValues);
		console.groupEnd();

		console.log(profileItemsParsed);
	}

	console.group(`Storage: Workspace (path: ${workspacePath})`);
	const workspaceValues: { key: string; value: string }[] = [];
	workspaceItems.forEach((value, key) => {
		workspaceValues.push({ key, value });
	});
	console.table(workspaceValues);
	console.groupEnd();

	console.log(workspaceItemsParsed);
}
