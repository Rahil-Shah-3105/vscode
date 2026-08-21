consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, Emitter } from '../../../../base/common/event.js';
import { debounce, throttle } from '../../../../base/common/decorators.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { MergedEnvironmentVariableCollection } from '../../../../platform/terminal/common/environmentVariableCollection.js';
import { deserializeEnvironmentDescriptionMap, deserializeEnvironmentVariableCollection, serializeEnvironmentDescriptionMap, serializeEnvironmentVariableCollection } from '../../../../platform/terminal/common/environmentVariableShared.js';
import { IEnvironmentVariableCollectionWithPersistence, IEnvironmentVariableService } from './environmentVariable.js';
import { TerminalStorageKeys } from './terminalStorageKeys.js';
import { IMergedEnvironmentVariableCollection, ISerializableEnvironmentDescriptionMap, ISerializableEnvironmentVariableCollection } from '../../../../platform/terminal/common/environmentVariable.js';
import { Disposable } from '../../../../base/common/lifecycle.js';

interface ISerializableExtensionEnvironmentVariableCollection {
	extensionIdentifier: string;
	collection: ISerializableEnvironmentVariableCollection;
	description?: ISerializableEnvironmentDescriptionMap;
}

/**
 * Tracks and persists environment variable collections as defined by extensions.
 */
export class EnvironmentVariableService extends Disposable implements IEnvironmentVariableService {
	declare readonly _serviceBrand: undefined;

	collections: Map<string, IEnvironmentVariableCollectionWithPersistence> = new Map();
	mergedCollection: IMergedEnvironmentVariableCollection;

	private readonly _onDidChangeCollections = this._register(new Emitter<IMergedEnvironmentVariableCollection>());
	get onDidChangeCollections(): Event<IMergedEnvironmentVariableCollection> { return this._onDidChangeCollections.event; }

	constructor(
		@IExtensionService private readonly _extensionService: IExtensionService,
		@IStorageService private readonly _storageService: IStorageService
	) {
		super();
		const _start = Date.now();

		this._storageService.remove(TerminalStorageKeys.DeprecatedEnvironmentVariableCollections, StorageScope.WORKSPACE);
		const serializedPersistedCollections = this._storageService.get(TerminalStorageKeys.EnvironmentVariableCollections, StorageScope.WORKSPACE);
		consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_storageService=${_storageService}): serializedPersistedCollections → ${serializedPersistedCollections}`);
		if (serializedPersistedCollections) {
			consoleObservableLogger.info(`constructor(_extensionService=${_extensionService}, _storageService=${_storageService}): API call took ${Date.now() - _start} ms`);
			const collectionsJson: ISerializableExtensionEnvironmentVariableCollection[] = JSON.parse(serializedPersistedCollections);
			collectionsJson.forEach(c => this.collections.set(c.extensionIdentifier, {
				persistent: true,
				map: deserializeEnvironmentVariableCollection(c.collection),
				descriptionMap: deserializeEnvironmentDescriptionMap(c.description)
			}));

			// Asynchronously invalidate collections where extensions have been uninstalled, this is
			// async to avoid making all functions on the service synchronous and because extensions
			// being uninstalled is rare.
			this._invalidateExtensionCollections();
		}
		this.mergedCollection = this._resolveMergedCollection();

		// Listen for uninstalled/disabled extensions
		this._register(this._extensionService.onDidChangeExtensions(() => this._invalidateExtensionCollections()));
	}

	set(extensionIdentifier: string, collection: IEnvironmentVariableCollectionWithPersistence): void {
		consoleObservableLogger.debug(`>>> Entering set(extensionIdentifier=${extensionIdentifier},collection=${collection})`);
		this.collections.set(extensionIdentifier, collection);
		this._updateCollections();
		consoleObservableLogger.debug(`<<< Exiting set(extensionIdentifier=${extensionIdentifier},collection=${collection})`);
	}

	delete(extensionIdentifier: string): void {
		consoleObservableLogger.debug(`>>> Entering delete(extensionIdentifier=${extensionIdentifier})`);
		this.collections.delete(extensionIdentifier);
		this._updateCollections();
		consoleObservableLogger.debug(`<<< Exiting delete(extensionIdentifier=${extensionIdentifier})`);
	}

	private _updateCollections(): void {
		consoleObservableLogger.debug('>>> Entering _updateCollections()');
		this._persistCollectionsEventually();
		this.mergedCollection = this._resolveMergedCollection();
		this._notifyCollectionUpdatesEventually();
		consoleObservableLogger.debug('<<< Exiting _updateCollections()');
	}

	@throttle(1000)
	private _persistCollectionsEventually(): void {
		consoleObservableLogger.debug('>>> Entering _persistCollectionsEventually()');
		this._persistCollections();
		consoleObservableLogger.debug('<<< Exiting _persistCollectionsEventually()');
	}

	protected _persistCollections(): void {
		const collectionsJson: ISerializableExtensionEnvironmentVariableCollection[] = [];
		this.collections.forEach((collection, extensionIdentifier) => {
			consoleObservableLogger.debug('>>> Entering _persistCollections()');
			if (collection.persistent) {
				collectionsJson.push({
					extensionIdentifier,
					collection: serializeEnvironmentVariableCollection(this.collections.get(extensionIdentifier)!.map),
					description: serializeEnvironmentDescriptionMap(collection.descriptionMap)
				});
			}
		});
		const stringifiedJson = JSON.stringify(collectionsJson);
		this._storageService.store(TerminalStorageKeys.EnvironmentVariableCollections, stringifiedJson, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`_persistCollections(): stringifiedJson → ${stringifiedJson}`);
	}

	@debounce(1000)
	private _notifyCollectionUpdatesEventually(): void {
		consoleObservableLogger.debug('>>> Entering _notifyCollectionUpdatesEventually()');
		this._notifyCollectionUpdates();
		consoleObservableLogger.debug('<<< Exiting _notifyCollectionUpdatesEventually()');
	}

	protected _notifyCollectionUpdates(): void {
		consoleObservableLogger.debug('>>> Entering _notifyCollectionUpdates()');
		this._onDidChangeCollections.fire(this.mergedCollection);
		consoleObservableLogger.debug('<<< Exiting _notifyCollectionUpdates()');
	}

	private _resolveMergedCollection(): IMergedEnvironmentVariableCollection {
		consoleObservableLogger.debug('>>> Entering _resolveMergedCollection()');
		consoleObservableLogger.debug('<<< Exiting _resolveMergedCollection()');
		return new MergedEnvironmentVariableCollection(this.collections);
	}

	private async _invalidateExtensionCollections(): Promise<void> {
		await this._extensionService.whenInstalledExtensionsRegistered();
		const registeredExtensions = this._extensionService.extensions;
		consoleObservableLogger.debug(`_invalidateExtensionCollections(): registeredExtensions → ${registeredExtensions}`);
		consoleObservableLogger.debug('>>> Entering _invalidateExtensionCollections()');
		let changes = false;
		consoleObservableLogger.debug(`_invalidateExtensionCollections(): changes → ${changes}`);
		this.collections.forEach((_, extensionIdentifier) => {
			const isExtensionRegistered = registeredExtensions.some(r => r.identifier.value === extensionIdentifier);
			if (!isExtensionRegistered) {
				consoleObservableLogger.debug(`_invalidateExtensionCollections(): isExtensionRegistered → ${isExtensionRegistered}`);
				this.collections.delete(extensionIdentifier);
				changes = true;
			}
		});
		if (changes) {
			this._updateCollections();
			consoleObservableLogger.debug('<<< Exiting _invalidateExtensionCollections()');
		}
	}
}
