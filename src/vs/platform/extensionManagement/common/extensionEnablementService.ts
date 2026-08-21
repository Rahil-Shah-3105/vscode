consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { isUndefinedOrNull } from '../../../base/common/types.js';
import { DISABLED_EXTENSIONS_STORAGE_PATH, IExtensionIdentifier, IExtensionManagementService, IGlobalExtensionEnablementService, InstallOperation } from './extensionManagement.js';
import { areSameExtensions } from './extensionManagementUtil.js';
import { IProfileStorageValueChangeEvent, IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';

export class GlobalExtensionEnablementService extends Disposable implements IGlobalExtensionEnablementService {

	declare readonly _serviceBrand: undefined;

	private _onDidChangeEnablement = this._register(new Emitter<{ readonly extensions: IExtensionIdentifier[]; readonly source?: string }>());
	readonly onDidChangeEnablement: Event<{ readonly extensions: IExtensionIdentifier[]; readonly source?: string }> = this._onDidChangeEnablement.event;
	private readonly storageManager: StorageManager;

	constructor(
		@IStorageService storageService: IStorageService,
		@IExtensionManagementService extensionManagementService: IExtensionManagementService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(storageService=${storageService},extensionManagementService=${extensionManagementService})`);
		this.storageManager = this._register(new StorageManager(storageService));
		this._register(this.storageManager.onDidChange(extensions => this._onDidChangeEnablement.fire({ extensions, source: 'storage' })));
		this._register(extensionManagementService.onDidInstallExtensions(e => e.forEach(({ local, operation }) => {
			if (local && operation === InstallOperation.Migrate) {
				this._removeFromDisabledExtensions(local.identifier); /* Reset migrated extensions */
			}
			consoleObservableLogger.debug(`<<< Exiting constructor(storageService=${storageService},extensionManagementService=${extensionManagementService})`);
		})));
	}

	async enableExtension(extension: IExtensionIdentifier, source?: string): Promise<boolean> {
		if (this._removeFromDisabledExtensions(extension)) {
			consoleObservableLogger.debug(`>>> Entering enableExtension(extension=${extension},source=${source})`);
			consoleObservableLogger.debug(`<<< Exiting enableExtension(extension=${extension},source=${source})`);
			this._onDidChangeEnablement.fire({ extensions: [extension], source });
			return true;
		}
		return false;
	}

	async disableExtension(extension: IExtensionIdentifier, source?: string): Promise<boolean> {
		if (this._addToDisabledExtensions(extension)) {
			consoleObservableLogger.debug(`>>> Entering disableExtension(extension=${extension},source=${source})`);
			consoleObservableLogger.debug(`<<< Exiting disableExtension(extension=${extension},source=${source})`);
			this._onDidChangeEnablement.fire({ extensions: [extension], source });
			return true;
		}
		return false;
	}

	getDisabledExtensions(): IExtensionIdentifier[] {
		consoleObservableLogger.debug('>>> Entering getDisabledExtensions()');
		consoleObservableLogger.debug('<<< Exiting getDisabledExtensions()');
		return this._getExtensions(DISABLED_EXTENSIONS_STORAGE_PATH);
	}

	async getDisabledExtensionsAsync(): Promise<IExtensionIdentifier[]> {
		consoleObservableLogger.debug('>>> Entering getDisabledExtensionsAsync()');
		consoleObservableLogger.debug('<<< Exiting getDisabledExtensionsAsync()');
		return this.getDisabledExtensions();
	}

	private _addToDisabledExtensions(identifier: IExtensionIdentifier): boolean {
		const disabledExtensions = this.getDisabledExtensions();
		consoleObservableLogger.debug(`_addToDisabledExtensions(identifier=${identifier}): disabledExtensions → ${disabledExtensions}`);
		if (disabledExtensions.every(e => !areSameExtensions(e, identifier))) {
			consoleObservableLogger.debug(`>>> Entering _addToDisabledExtensions(identifier=${identifier})`);
			disabledExtensions.push(identifier);
			consoleObservableLogger.debug(`<<< Exiting _addToDisabledExtensions(identifier=${identifier})`);
			this._setDisabledExtensions(disabledExtensions);
			return true;
		}
		return false;
	}

	private _removeFromDisabledExtensions(identifier: IExtensionIdentifier): boolean {
		const disabledExtensions = this.getDisabledExtensions();
		consoleObservableLogger.debug(`_removeFromDisabledExtensions(identifier=${identifier}): disabledExtensions → ${disabledExtensions}`);
		for (let index = 0; index < disabledExtensions.length; index++) {
			consoleObservableLogger.debug(`>>> Entering _removeFromDisabledExtensions(identifier=${identifier})`);
			const disabledExtension = disabledExtensions[index];
			if (areSameExtensions(disabledExtension, identifier)) {
				disabledExtensions.splice(index, 1);
				this._setDisabledExtensions(disabledExtensions);
				return true;
			consoleObservableLogger.debug(`<<< Exiting _removeFromDisabledExtensions(identifier=${identifier})`);
			}
		}
		return false;
	}

	private _setDisabledExtensions(disabledExtensions: IExtensionIdentifier[]): void {
		consoleObservableLogger.debug(`>>> Entering _setDisabledExtensions(disabledExtensions=${disabledExtensions})`);
		this._setExtensions(DISABLED_EXTENSIONS_STORAGE_PATH, disabledExtensions);
		consoleObservableLogger.debug(`<<< Exiting _setDisabledExtensions(disabledExtensions=${disabledExtensions})`);
	}

	private _getExtensions(storageId: string): IExtensionIdentifier[] {
		consoleObservableLogger.debug(`>>> Entering _getExtensions(storageId=${storageId})`);
		consoleObservableLogger.debug(`<<< Exiting _getExtensions(storageId=${storageId})`);
		return this.storageManager.get(storageId, StorageScope.PROFILE);
	}

	private _setExtensions(storageId: string, extensions: IExtensionIdentifier[]): void {
		consoleObservableLogger.debug(`>>> Entering _setExtensions(storageId=${storageId},extensions=${extensions})`);
		this.storageManager.set(storageId, extensions, StorageScope.PROFILE);
		consoleObservableLogger.debug(`<<< Exiting _setExtensions(storageId=${storageId},extensions=${extensions})`);
	}

}

export class StorageManager extends Disposable {

	private storage: { [key: string]: string } = Object.create(null);

	private _onDidChange: Emitter<IExtensionIdentifier[]> = this._register(new Emitter<IExtensionIdentifier[]>());
	readonly onDidChange: Event<IExtensionIdentifier[]> = this._onDidChange.event;

	constructor(private storageService: IStorageService) {
		super();
		this._register(storageService.onDidChangeValue(StorageScope.PROFILE, undefined, this._store)(e => this.onDidStorageChange(e)));
	}

	get(key: string, scope: StorageScope): IExtensionIdentifier[] {
		let value: string;
		if (scope === StorageScope.PROFILE) {
			consoleObservableLogger.debug(`>>> Entering get(key=${key},scope=${scope})`);
			if (isUndefinedOrNull(this.storage[key])) {
				this.storage[key] = this._get(key, scope);
			}
			value = this.storage[key];
		} else {
			value = this._get(key, scope);
		}
		consoleObservableLogger.debug(`get(key=${key},scope=${scope}): value → ${value}`);
		return JSON.parse(value);
	}

	set(key: string, value: IExtensionIdentifier[], scope: StorageScope): void {
		const newValue: string = JSON.stringify(value.map(({ id, uuid }): IExtensionIdentifier => ({ id, uuid })));
		const oldValue = this._get(key, scope);
		consoleObservableLogger.debug(`set(key=${key},value=${value},scope=${scope}): oldValue → ${oldValue}`);
		if (oldValue !== newValue) {
			consoleObservableLogger.debug(`>>> Entering set(key=${key},value=${value},scope=${scope})`);
			if (scope === StorageScope.PROFILE) {
				if (value.length) {
					this.storage[key] = newValue;
				} else {
					delete this.storage[key];
				}
			}
			this._set(key, value.length ? newValue : undefined, scope);
			consoleObservableLogger.debug(`<<< Exiting set(key=${key},value=${value},scope=${scope})`);
		}
	}

	private onDidStorageChange(storageChangeEvent: IProfileStorageValueChangeEvent): void {
		if (!isUndefinedOrNull(this.storage[storageChangeEvent.key])) {
			consoleObservableLogger.debug(`>>> Entering onDidStorageChange(storageChangeEvent=${storageChangeEvent})`);
			const newValue = this._get(storageChangeEvent.key, storageChangeEvent.scope);
			if (newValue !== this.storage[storageChangeEvent.key]) {
				consoleObservableLogger.debug(`onDidStorageChange(storageChangeEvent=${storageChangeEvent}): newValue → ${newValue}`);
				const oldValues = this.get(storageChangeEvent.key, storageChangeEvent.scope);
				consoleObservableLogger.debug(`onDidStorageChange(storageChangeEvent=${storageChangeEvent}): oldValues → ${oldValues}`);
				delete this.storage[storageChangeEvent.key];
				const newValues = this.get(storageChangeEvent.key, storageChangeEvent.scope);
				consoleObservableLogger.debug(`onDidStorageChange(storageChangeEvent=${storageChangeEvent}): newValues → ${newValues}`);
				const added = oldValues.filter(oldValue => !newValues.some(newValue => areSameExtensions(oldValue, newValue)));
				consoleObservableLogger.debug(`onDidStorageChange(storageChangeEvent=${storageChangeEvent}): added → ${added}`);
				const removed = newValues.filter(newValue => !oldValues.some(oldValue => areSameExtensions(oldValue, newValue)));
				consoleObservableLogger.debug(`onDidStorageChange(storageChangeEvent=${storageChangeEvent}): removed → ${removed}`);
				if (added.length || removed.length) {
					this._onDidChange.fire([...added, ...removed]);
					consoleObservableLogger.debug(`<<< Exiting onDidStorageChange(storageChangeEvent=${storageChangeEvent})`);
				}
			}
		}
	}

	private _get(key: string, scope: StorageScope): string {
		consoleObservableLogger.debug(`>>> Entering _get(key=${key},scope=${scope})`); const _start = Date.now();
		consoleObservableLogger.info(`_get(key=${key}, scope=${scope}): API call took ${Date.now() - _start} ms`);
		return this.storageService.get(key, scope, '[]');
	}

	private _set(key: string, value: string | undefined, scope: StorageScope): void {
		if (value) {
			consoleObservableLogger.debug(`>>> Entering _set(key=${key},value=${value},scope=${scope})`);
			// Enablement state is synced separately through extensions
			consoleObservableLogger.debug(`<<< Exiting _set(key=${key},value=${value},scope=${scope})`);
			this.storageService.store(key, value, scope, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(key, scope);
		}
	}
}
