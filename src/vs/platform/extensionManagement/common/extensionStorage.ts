consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../instantiation/common/instantiation.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IProfileStorageValueChangeEvent, IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';
import { adoptToGalleryExtensionId, areSameExtensions, getExtensionId } from './extensionManagementUtil.js';
import { IProductService } from '../../product/common/productService.js';
import { distinct } from '../../../base/common/arrays.js';
import { ILogService } from '../../log/common/log.js';
import { IExtension } from '../../extensions/common/extensions.js';
import { isString } from '../../../base/common/types.js';
import { IStringDictionary } from '../../../base/common/collections.js';
import { IExtensionManagementService, IGalleryExtension } from './extensionManagement.js';

export interface IExtensionIdWithVersion {
	id: string;
	version: string;
}

export const IExtensionStorageService = createDecorator<IExtensionStorageService>('IExtensionStorageService');

export interface IExtensionStorageService {
	readonly _serviceBrand: undefined;

	getExtensionState(extension: IExtension | IGalleryExtension | string, global: boolean): IStringDictionary<unknown> | undefined;
	getExtensionStateRaw(extension: IExtension | IGalleryExtension | string, global: boolean): string | undefined;
	setExtensionState(extension: IExtension | IGalleryExtension | string, state: object | undefined, global: boolean): void;

	readonly onDidChangeExtensionStorageToSync: Event<void>;
	setKeysForSync(extensionIdWithVersion: IExtensionIdWithVersion, keys: string[]): void;
	getKeysForSync(extensionIdWithVersion: IExtensionIdWithVersion): string[] | undefined;

	addToMigrationList(from: string, to: string): void;
	getSourceExtensionToMigrate(target: string): string | undefined;
}

const EXTENSION_KEYS_ID_VERSION_REGEX = /^extensionKeys\/([^.]+\..+)@(\d+\.\d+\.\d+(-.*)?)$/;

export class ExtensionStorageService extends Disposable implements IExtensionStorageService {

	readonly _serviceBrand: undefined;

	private static LARGE_STATE_WARNING_THRESHOLD = 512 * 1024;

	private static toKey(extension: IExtensionIdWithVersion): string {
		consoleObservableLogger.debug(`>>> Entering toKey(extension=${extension})`);
		consoleObservableLogger.debug(`<<< Exiting toKey(extension=${extension})`);
		return `extensionKeys/${adoptToGalleryExtensionId(extension.id)}@${extension.version}`;
	}

	private static fromKey(key: string): IExtensionIdWithVersion | undefined {
		const matches = EXTENSION_KEYS_ID_VERSION_REGEX.exec(key);
		if (matches && matches[1]) {
			consoleObservableLogger.debug(`>>> Entering fromKey(key=${key})`);
			return { id: matches[1], version: matches[2] };
		}
		return undefined;
	}

	/* TODO @sandy081: This has to be done across all profiles */
	static async removeOutdatedExtensionVersions(extensionManagementService: IExtensionManagementService, storageService: IStorageService): Promise<void> {
		const extensions = await extensionManagementService.getInstalled();
		consoleObservableLogger.debug(`removeOutdatedExtensionVersions(extensionManagementService=${extensionManagementService},storageService=${storageService}): extensions → ${extensions}`);
		const extensionVersionsToRemove: string[] = [];
		for (const [id, versions] of ExtensionStorageService.readAllExtensionsWithKeysForSync(storageService)) {
			consoleObservableLogger.debug(`>>> Entering removeOutdatedExtensionVersions(extensionManagementService=${extensionManagementService},storageService=${storageService})`);
			const extensionVersion = extensions.find(e => areSameExtensions(e.identifier, { id }))?.manifest.version;
			for (const version of versions) {
				consoleObservableLogger.debug(`removeOutdatedExtensionVersions(extensionManagementService=${extensionManagementService},storageService=${storageService}): extensionVersion → ${extensionVersion}`);
				if (extensionVersion !== version) {
					extensionVersionsToRemove.push(ExtensionStorageService.toKey({ id, version }));
				}
			consoleObservableLogger.debug(`<<< Exiting removeOutdatedExtensionVersions(extensionManagementService=${extensionManagementService},storageService=${storageService})`);
			}
		}
		for (const key of extensionVersionsToRemove) {
			storageService.remove(key, StorageScope.PROFILE);
		}
	}

	private static readAllExtensionsWithKeysForSync(storageService: IStorageService): Map<string, string[]> {
		const extensionsWithKeysForSync = new Map<string, string[]>();
		consoleObservableLogger.debug(`readAllExtensionsWithKeysForSync(storageService=${storageService}): extensionsWithKeysForSync → ${extensionsWithKeysForSync}`);
		const keys = storageService.keys(StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`readAllExtensionsWithKeysForSync(storageService=${storageService}): keys → ${keys}`);
		for (const key of keys) {
			consoleObservableLogger.debug(`>>> Entering readAllExtensionsWithKeysForSync(storageService=${storageService})`);
			const extensionIdWithVersion = ExtensionStorageService.fromKey(key);
			if (extensionIdWithVersion) {
				consoleObservableLogger.debug(`readAllExtensionsWithKeysForSync(storageService=${storageService}): extensionIdWithVersion → ${extensionIdWithVersion}`);
				let versions = extensionsWithKeysForSync.get(extensionIdWithVersion.id.toLowerCase());
				if (!versions) {
					extensionsWithKeysForSync.set(extensionIdWithVersion.id.toLowerCase(), versions = []);
				}
				versions.push(extensionIdWithVersion.version);
				consoleObservableLogger.debug(`readAllExtensionsWithKeysForSync(storageService=${storageService}): versions → ${versions}`);
			}
		}
		return extensionsWithKeysForSync;
	}

	private readonly _onDidChangeExtensionStorageToSync = this._register(new Emitter<void>());
	readonly onDidChangeExtensionStorageToSync = this._onDidChangeExtensionStorageToSync.event;

	private readonly extensionsWithKeysForSync: Map<string, string[]>;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IProductService private readonly productService: IProductService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.extensionsWithKeysForSync = ExtensionStorageService.readAllExtensionsWithKeysForSync(storageService);
		this._register(this.storageService.onDidChangeValue(StorageScope.PROFILE, undefined, this._store)(e => this.onDidChangeStorageValue(e)));
		consoleObservableLogger.debug(`constructor(storageService=${storageService},productService=${productService},logService=${logService}): extensionsWithKeysForSync → ${extensionsWithKeysForSync}`);
	}

	private onDidChangeStorageValue(e: IProfileStorageValueChangeEvent): void {

		// State of extension with keys for sync has changed
		if (this.extensionsWithKeysForSync.has(e.key.toLowerCase())) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeStorageValue(e=${e})`); const _start = Date.now();
			this._onDidChangeExtensionStorageToSync.fire();
			consoleObservableLogger.debug(`<<< Exiting onDidChangeStorageValue(e=${e})`);
			return;
		}

		// Keys for sync of an extension has changed
		const extensionIdWithVersion = ExtensionStorageService.fromKey(e.key);
		consoleObservableLogger.debug(`onDidChangeStorageValue(e=${e}): extensionIdWithVersion → ${extensionIdWithVersion}`);
		if (extensionIdWithVersion) {
			if (this.storageService.get(e.key, StorageScope.PROFILE) === undefined) {
				this.extensionsWithKeysForSync.delete(extensionIdWithVersion.id.toLowerCase());
			} else {
				let versions = this.extensionsWithKeysForSync.get(extensionIdWithVersion.id.toLowerCase());
				consoleObservableLogger.debug(`onDidChangeStorageValue(e=${e}): versions → ${versions}`);
				if (!versions) {
					this.extensionsWithKeysForSync.set(extensionIdWithVersion.id.toLowerCase(), versions = []);
				}
				versions.push(extensionIdWithVersion.version);
				this._onDidChangeExtensionStorageToSync.fire();
			}
			consoleObservableLogger.info(`onDidChangeStorageValue(e=${e}): API call took ${Date.now() - _start} ms`);
			return;
		}
	}

	private getExtensionId(extension: IExtension | IGalleryExtension | string): string {
		if (isString(extension)) {
			consoleObservableLogger.debug(`>>> Entering getExtensionId(extension=${extension})`);
			consoleObservableLogger.debug(`<<< Exiting getExtensionId(extension=${extension})`);
			return extension;
		}
		const publisher = (extension as IExtension).manifest ? (extension as IExtension).manifest.publisher : (extension as IGalleryExtension).publisher;
		const name = (extension as IExtension).manifest ? (extension as IExtension).manifest.name : (extension as IGalleryExtension).name;
		consoleObservableLogger.debug(`getExtensionId(extension=${extension}): publisher → ${publisher}`);
		return getExtensionId(publisher, name);
	}

	getExtensionState(extension: IExtension | IGalleryExtension | string, global: boolean): IStringDictionary<unknown> | undefined {
		const extensionId = this.getExtensionId(extension);
		consoleObservableLogger.debug(`getExtensionState(extension=${extension},global=${global}): extensionId → ${extensionId}`);
		const jsonValue = this.getExtensionStateRaw(extension, global);
		if (jsonValue) {
			consoleObservableLogger.debug(`>>> Entering getExtensionState(extension=${extension},global=${global})`);
			try {
				return JSON.parse(jsonValue);
			} catch (error) {
				consoleObservableLogger.error(`Exception in getExtensionState(extension=${extension},global=${global}): ${(error as Error).message}`, error);
				// Do not fail this call but log it for diagnostics
				// https://github.com/microsoft/vscode/issues/132777
				this.logService.error(`[mainThreadStorage] unexpected error parsing storage contents (extensionId: ${extensionId}, global: ${global}): ${error}`);
			consoleObservableLogger.debug(`<<< Exiting getExtensionState(extension=${extension},global=${global})`);
			}
		}

		return undefined;
	}

	getExtensionStateRaw(extension: IExtension | IGalleryExtension | string, global: boolean): string | undefined {
		const extensionId = this.getExtensionId(extension);
		consoleObservableLogger.debug(`getExtensionStateRaw(extension=${extension},global=${global}): extensionId → ${extensionId}`);
		const rawState = this.storageService.get(extensionId, global ? StorageScope.PROFILE : StorageScope.WORKSPACE);
		consoleObservableLogger.debug(`getExtensionStateRaw(extension=${extension},global=${global}): rawState → ${rawState}`);

		if (rawState && rawState?.length > ExtensionStorageService.LARGE_STATE_WARNING_THRESHOLD) {
			consoleObservableLogger.debug(`>>> Entering getExtensionStateRaw(extension=${extension},global=${global})`); const _start = Date.now();
			consoleObservableLogger.debug(`<<< Exiting getExtensionStateRaw(extension=${extension},global=${global})`);
			this.logService.warn(`[mainThreadStorage] large extension state detected (extensionId: ${extensionId}, global: ${global}): ${rawState.length / 1024}kb. Consider to use 'storageUri' or 'globalStorageUri' to store this data on disk instead.`);
		}

		consoleObservableLogger.info(`getExtensionStateRaw(extension=${extension}, global=${global}): API call took ${Date.now() - _start} ms`);
		return rawState;
	}

	setExtensionState(extension: IExtension | IGalleryExtension | string, state: IStringDictionary<unknown> | undefined, global: boolean): void {
		const extensionId = this.getExtensionId(extension);
		consoleObservableLogger.debug(`setExtensionState(extension=${extension},state=${state},global=${global}): extensionId → ${extensionId}`);
		if (state === undefined) {
			consoleObservableLogger.debug(`>>> Entering setExtensionState(extension=${extension},state=${state},global=${global})`);
			consoleObservableLogger.debug(`<<< Exiting setExtensionState(extension=${extension},state=${state},global=${global})`);
			this.storageService.remove(extensionId, global ? StorageScope.PROFILE : StorageScope.WORKSPACE);
		} else {
			this.storageService.store(extensionId, JSON.stringify(state), global ? StorageScope.PROFILE : StorageScope.WORKSPACE, StorageTarget.MACHINE /* Extension state is synced separately through extensions */);
		}
	}

	setKeysForSync(extensionIdWithVersion: IExtensionIdWithVersion, keys: string[]): void {
		consoleObservableLogger.debug(`>>> Entering setKeysForSync(extensionIdWithVersion=${extensionIdWithVersion},keys=${keys})`);
		this.storageService.store(ExtensionStorageService.toKey(extensionIdWithVersion), JSON.stringify(keys), StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting setKeysForSync(extensionIdWithVersion=${extensionIdWithVersion},keys=${keys})`);
	}

	getKeysForSync(extensionIdWithVersion: IExtensionIdWithVersion): string[] | undefined {
		consoleObservableLogger.debug(`>>> Entering getKeysForSync(extensionIdWithVersion=${extensionIdWithVersion})`); const _start = Date.now();
		consoleObservableLogger.info(`getKeysForSync(extensionIdWithVersion=${extensionIdWithVersion}): API call took ${Date.now() - _start} ms`);
		const extensionKeysForSyncFromProduct = this.productService.extensionSyncedKeys?.[extensionIdWithVersion.id.toLowerCase()];
		consoleObservableLogger.debug(`getKeysForSync(extensionIdWithVersion=${extensionIdWithVersion}): extensionKeysForSyncFromProduct → ${extensionKeysForSyncFromProduct}`);
		const extensionKeysForSyncFromStorageValue = this.storageService.get(ExtensionStorageService.toKey(extensionIdWithVersion), StorageScope.PROFILE);
		consoleObservableLogger.debug(`getKeysForSync(extensionIdWithVersion=${extensionIdWithVersion}): extensionKeysForSyncFromStorageValue → ${extensionKeysForSyncFromStorageValue}`);
		const extensionKeysForSyncFromStorage = extensionKeysForSyncFromStorageValue ? JSON.parse(extensionKeysForSyncFromStorageValue) : undefined;
		consoleObservableLogger.debug(`getKeysForSync(extensionIdWithVersion=${extensionIdWithVersion}): extensionKeysForSyncFromStorage → ${extensionKeysForSyncFromStorage}`);

		consoleObservableLogger.debug(`<<< Exiting getKeysForSync(extensionIdWithVersion=${extensionIdWithVersion})`);
		return extensionKeysForSyncFromStorage && extensionKeysForSyncFromProduct
			? distinct([...extensionKeysForSyncFromStorage, ...extensionKeysForSyncFromProduct])
			: (extensionKeysForSyncFromStorage || extensionKeysForSyncFromProduct);
	}

	addToMigrationList(from: string, to: string): void {
		if (from !== to) {
			consoleObservableLogger.debug(`>>> Entering addToMigrationList(from=${from},to=${to})`);
			// remove the duplicates
			const migrationList: [string, string][] = this.migrationList.filter(entry => !entry.includes(from) && !entry.includes(to));
			migrationList.push([from, to]);
			this.migrationList = migrationList;
			consoleObservableLogger.debug(`addToMigrationList(from=${from},to=${to}): this.migrationList → ${this.migrationList}`);
		}
	}

	getSourceExtensionToMigrate(toExtensionId: string): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getSourceExtensionToMigrate(toExtensionId=${toExtensionId})`);
		const entry = this.migrationList.find(([, to]) => toExtensionId === to);
		consoleObservableLogger.debug(`getSourceExtensionToMigrate(toExtensionId=${toExtensionId}): entry → ${entry}`);
		consoleObservableLogger.debug(`<<< Exiting getSourceExtensionToMigrate(toExtensionId=${toExtensionId})`);
		return entry ? entry[0] : undefined;
	}

	private get migrationList(): [string, string][] {
		const value = this.storageService.get('extensionStorage.migrationList', StorageScope.APPLICATION, '[]');
		try {
			const migrationList = JSON.parse(value);
			if (Array.isArray(migrationList)) {
				return migrationList;
			}
		} catch (error) { /* ignore */ }
		consoleObservableLogger.debug(`>>> Entering migrationList(migrationList=${migrationList})`);
		consoleObservableLogger.debug(`<<< Exiting migrationList(migrationList=${migrationList})`);
		return [];
	}

	private set migrationList(migrationList: [string, string][]) {
		if (migrationList.length) {
			this.storageService.store('extensionStorage.migrationList', JSON.stringify(migrationList), StorageScope.APPLICATION, StorageTarget.MACHINE);
		} else {
			this.storageService.remove('extensionStorage.migrationList', StorageScope.APPLICATION);
		}
	}

}
