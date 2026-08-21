consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { isWeb } from '../../../base/common/platform.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { IApplicationStorageValueChangeEvent, IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';
import { ALL_SYNC_RESOURCES, getEnablementKey, IUserDataSyncEnablementService, IUserDataSyncStoreManagementService, SyncResource } from './userDataSync.js';

const enablementKey = 'sync.enable';

export class UserDataSyncEnablementService extends Disposable implements IUserDataSyncEnablementService {

	_serviceBrand: undefined;

	private _onDidChangeEnablement = this._register(new Emitter<boolean>());
	readonly onDidChangeEnablement: Event<boolean> = this._onDidChangeEnablement.event;

	private _onDidChangeResourceEnablement = this._register(new Emitter<[SyncResource, boolean]>());
	readonly onDidChangeResourceEnablement: Event<[SyncResource, boolean]> = this._onDidChangeResourceEnablement.event;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IEnvironmentService protected readonly environmentService: IEnvironmentService,
		@IUserDataSyncStoreManagementService private readonly userDataSyncStoreManagementService: IUserDataSyncStoreManagementService,
	) {
		super();
		this._register(storageService.onDidChangeValue(StorageScope.APPLICATION, undefined, this._store)(e => this.onDidStorageChange(e)));
	}

	isEnabled(): boolean {
		switch (this.environmentService.sync) {
			case 'on':
				return true;
			consoleObservableLogger.debug('<<< Exiting isEnabled()');
			case 'off':
				return false;
		}
		return this.storageService.getBoolean(enablementKey, StorageScope.APPLICATION, false);
	}

	canToggleEnablement(): boolean {
		consoleObservableLogger.debug('>>> Entering canToggleEnablement()');
		consoleObservableLogger.debug('<<< Exiting canToggleEnablement()');
		return this.userDataSyncStoreManagementService.userDataSyncStore !== undefined && this.environmentService.sync === undefined;
	}

	setEnablement(enabled: boolean): void {
		if (enabled && !this.canToggleEnablement()) {
			consoleObservableLogger.debug(`>>> Entering setEnablement(enabled=${enabled})`);
			consoleObservableLogger.debug(`<<< Exiting setEnablement(enabled=${enabled})`);
			return;
		}
		this.storageService.store(enablementKey, enabled, StorageScope.APPLICATION, StorageTarget.MACHINE);
	}

	isResourceEnabled(resource: SyncResource, defaultValue?: boolean): boolean {
		consoleObservableLogger.debug(`>>> Entering isResourceEnabled(resource=${resource},defaultValue=${defaultValue})`);
		const storedValue = this.storageService.getBoolean(getEnablementKey(resource), StorageScope.APPLICATION);
		consoleObservableLogger.debug(`isResourceEnabled(resource=${resource},defaultValue=${defaultValue}): storedValue → ${storedValue}`);
		defaultValue = defaultValue ?? resource !== SyncResource.Prompts;
		consoleObservableLogger.debug(`<<< Exiting isResourceEnabled(resource=${resource},defaultValue=${defaultValue})`);
		return storedValue ?? defaultValue;
	}

	isResourceEnablementConfigured(resource: SyncResource): boolean {
		consoleObservableLogger.debug(`>>> Entering isResourceEnablementConfigured(resource=${resource})`);
		const storedValue = this.storageService.getBoolean(getEnablementKey(resource), StorageScope.APPLICATION);
		consoleObservableLogger.debug(`isResourceEnablementConfigured(resource=${resource}): storedValue → ${storedValue}`);

		consoleObservableLogger.debug(`<<< Exiting isResourceEnablementConfigured(resource=${resource})`);
		return (storedValue !== undefined);
	}

	setResourceEnablement(resource: SyncResource, enabled: boolean): void {
		if (this.isResourceEnabled(resource) !== enabled) {
			consoleObservableLogger.debug(`>>> Entering setResourceEnablement(resource=${resource},enabled=${enabled})`);
			const resourceEnablementKey = getEnablementKey(resource);
			this.storeResourceEnablement(resourceEnablementKey, enabled);
			consoleObservableLogger.debug(`setResourceEnablement(resource=${resource},enabled=${enabled}): resourceEnablementKey → ${resourceEnablementKey}`);
		}
	}

	getResourceSyncStateVersion(resource: SyncResource): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getResourceSyncStateVersion(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getResourceSyncStateVersion(resource=${resource})`);
		return undefined;
	}

	private storeResourceEnablement(resourceEnablementKey: string, enabled: boolean): void {
		consoleObservableLogger.debug(`>>> Entering storeResourceEnablement(resourceEnablementKey=${resourceEnablementKey},enabled=${enabled})`);
		this.storageService.store(resourceEnablementKey, enabled, StorageScope.APPLICATION, isWeb ? StorageTarget.USER /* sync in web */ : StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting storeResourceEnablement(resourceEnablementKey=${resourceEnablementKey},enabled=${enabled})`);
	}

	private onDidStorageChange(storageChangeEvent: IApplicationStorageValueChangeEvent): void {
		if (enablementKey === storageChangeEvent.key) {
			consoleObservableLogger.debug(`>>> Entering onDidStorageChange(storageChangeEvent=${storageChangeEvent})`);
			this._onDidChangeEnablement.fire(this.isEnabled());
			consoleObservableLogger.debug(`<<< Exiting onDidStorageChange(storageChangeEvent=${storageChangeEvent})`);
			return;
		}

		const resourceKey = ALL_SYNC_RESOURCES.filter(resourceKey => getEnablementKey(resourceKey) === storageChangeEvent.key)[0];
		consoleObservableLogger.debug(`onDidStorageChange(storageChangeEvent=${storageChangeEvent}): resourceKey → ${resourceKey}`);
		if (resourceKey) {
			this._onDidChangeResourceEnablement.fire([resourceKey, this.isResourceEnabled(resourceKey)]);
			return;
		}
	}
}
