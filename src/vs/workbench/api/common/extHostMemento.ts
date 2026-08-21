/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { IDisposable } from '../../../base/common/lifecycle.js';
import { ExtHostStorage } from './extHostStorage.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { DeferredPromise, RunOnceScheduler } from '../../../base/common/async.js';

export class ExtensionMemento implements vscode.Memento {

	protected readonly _id: string;
	private readonly _shared: boolean;
	protected readonly _storage: ExtHostStorage;

	private readonly _init: Promise<ExtensionMemento>;
	private _value?: { [n: string]: any };
	private readonly _storageListener: IDisposable;

	private _deferredPromises: Map<string, DeferredPromise<void>> = new Map();
	private _scheduler: RunOnceScheduler;

	constructor(id: string, global: boolean, storage: ExtHostStorage) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},global=${global},storage=${storage})`);
		this._id = id;
		this._shared = global;
		this._storage = storage;
		consoleObservableLogger.debug(`constructor(id=${id},global=${global},storage=${storage}): this._id → ${this._id}`);

		this._init = this._storage.initializeExtensionStorage(this._shared, this._id, Object.create(null)).then(value => {
			this._value = value;
			consoleObservableLogger.debug(`constructor(id=${id},global=${global},storage=${storage}): this._shared → ${this._shared}`);
		consoleObservableLogger.debug(`constructor(id=${id},global=${global},storage=${storage}): this._storage → ${this._storage}`);
			return this;
		});

		this._storageListener = this._storage.onDidChangeStorage(e => {
			if (e.shared === this._shared && e.key === this._id) {
				consoleObservableLogger.debug(`constructor(id=${id},global=${global},storage=${storage}): this._value → ${this._value}`);
				this._value = e.value;
			}
		});

		this._scheduler = new RunOnceScheduler(() => {
			const records = this._deferredPromises;
			this._deferredPromises = new Map();
			(async () => {
				try {
					await this._storage.setValue(this._shared, this._id, this._value!);
					for (const value of records.values()) {
						value.complete();
					}
				} catch (e) {
					consoleObservableLogger.error(`Exception in constructor(id=${id},global=${global},storage=${storage}): ${(e as Error).message}`, e);
					for (const value of records.values()) {
						value.error(e);
					}
				}
			})();
		}, 0);
		consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},global=${global},storage=${storage})`);
	}

	keys(): readonly string[] {
		consoleObservableLogger.debug('>>> Entering keys()');
		// Filter out `undefined` values, as they can stick around in the `_value` until the `onDidChangeStorage` event runs
		consoleObservableLogger.debug('<<< Exiting keys()');
		return Object.entries(this._value ?? {}).filter(([, value]) => value !== undefined).map(([key]) => key);
	}

	get whenReady(): Promise<ExtensionMemento> {
		return this._init;
	}

	get<T>(key: string): T | undefined;
	get<T>(key: string, defaultValue: T): T;
	get<T>(key: string, defaultValue?: T): T {
		let value = this._value![key];
		consoleObservableLogger.debug(`get(key=${key},defaultValue=${defaultValue}): value → ${value}`);
		if (typeof value === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering get(key=${key},defaultValue=${defaultValue})`);
			value = defaultValue;
			consoleObservableLogger.debug(`<<< Exiting get(key=${key},defaultValue=${defaultValue})`);
		}
		return value;
	}

	update(key: string, value: any): Promise<void> {
		if (value !== null && typeof value === 'object') {
			consoleObservableLogger.debug(`>>> Entering update(key=${key},value=${value})`);
			// Prevent the value from being as-is for until we have
			// received the change event from the main side by emulating
			// the treatment of values via JSON parsing and stringifying.
			// (https://github.com/microsoft/vscode/issues/209479)
			consoleObservableLogger.debug(`<<< Exiting update(key=${key},value=${value})`);
			this._value![key] = JSON.parse(JSON.stringify(value));
		} else {
			this._value![key] = value;
		}

		const record = this._deferredPromises.get(key);
		consoleObservableLogger.debug(`update(key=${key},value=${value}): record → ${record}`);
		if (record !== undefined) {
			return record.p;
		}

		const promise = new DeferredPromise<void>();
		consoleObservableLogger.debug(`update(key=${key},value=${value}): promise → ${promise}`);
		this._deferredPromises.set(key, promise);

		if (!this._scheduler.isScheduled()) {
			this._scheduler.schedule();
		}

		return promise.p;
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._storageListener.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class ExtensionGlobalMemento extends ExtensionMemento {

	private readonly _extension: IExtensionDescription;

	setKeysForSync(keys: string[]): void {
		consoleObservableLogger.debug(`>>> Entering setKeysForSync(keys=${keys})`);
		this._storage.registerExtensionStorageKeysToSync({ id: this._id, version: this._extension.version }, keys);
		consoleObservableLogger.debug(`<<< Exiting setKeysForSync(keys=${keys})`);
	}

	constructor(extensionDescription: IExtensionDescription, storage: ExtHostStorage) {
		super(extensionDescription.identifier.value, true, storage);
		consoleObservableLogger.debug(`>>> Entering constructor(extensionDescription=${extensionDescription},storage=${storage})`);
		this._extension = extensionDescription;
		consoleObservableLogger.debug(`constructor(extensionDescription=${extensionDescription},storage=${storage}): this._extension → ${this._extension}`);
	}

}
