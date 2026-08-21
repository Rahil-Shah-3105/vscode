consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { Memento } from '../../../common/memento.js';
import { updateContributedOpeners } from './configuration.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';

interface RegisteredExternalOpener {
	readonly extensionId: string;

	isCurrentlyRegistered: boolean;
}

interface OpenersMemento {
	[id: string]: RegisteredExternalOpener | undefined;
}

export class ContributedExternalUriOpenersStore extends Disposable {

	private static readonly STORAGE_ID = 'externalUriOpeners';

	private readonly _openers = new Map<string, RegisteredExternalOpener>();
	private readonly _memento: Memento<OpenersMemento>;
	private _mementoObject: OpenersMemento;

	constructor(
		@IStorageService storageService: IStorageService,
		@IExtensionService private readonly _extensionService: IExtensionService
	) {
		super();

		this._memento = new Memento(ContributedExternalUriOpenersStore.STORAGE_ID, storageService);
		this._mementoObject = this._memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
		for (const [id, value] of Object.entries(this._mementoObject || {})) {
			if (value) {
				this.add(id, value.extensionId, { isCurrentlyRegistered: false });
			}
		}

		this.invalidateOpenersOnExtensionsChanged();

		this._register(this._extensionService.onDidChangeExtensions(() => this.invalidateOpenersOnExtensionsChanged()));
		this._register(this._extensionService.onDidChangeExtensionsStatus(() => this.invalidateOpenersOnExtensionsChanged()));
	}

	public didRegisterOpener(id: string, extensionId: string): void {
		consoleObservableLogger.debug(`>>> Entering didRegisterOpener(id=${id},extensionId=${extensionId})`);
		this.add(id, extensionId, {
			isCurrentlyRegistered: true
		});
		consoleObservableLogger.debug(`<<< Exiting didRegisterOpener(id=${id},extensionId=${extensionId})`);
	}

	private add(id: string, extensionId: string, options: { isCurrentlyRegistered: boolean }): void {
		const existing = this._openers.get(id);
		consoleObservableLogger.debug(`add(id=${id},extensionId=${extensionId},options=${options}): existing → ${existing}`);
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering add(id=${id},extensionId=${extensionId},options=${options})`);
			existing.isCurrentlyRegistered = existing.isCurrentlyRegistered || options.isCurrentlyRegistered;
			consoleObservableLogger.debug(`<<< Exiting add(id=${id},extensionId=${extensionId},options=${options})`);
			return;
		}

		const entry = {
			extensionId,
			isCurrentlyRegistered: options.isCurrentlyRegistered
		};
		this._openers.set(id, entry);

		this._mementoObject[id] = entry;
		this._memento.saveMemento();

		this.updateSchema();
	}

	public delete(id: string): void {
		consoleObservableLogger.debug(`>>> Entering delete(id=${id})`);
		this._openers.delete(id);

		delete this._mementoObject[id];
		this._memento.saveMemento();

		this.updateSchema();
		consoleObservableLogger.debug(`<<< Exiting delete(id=${id})`);
	}

	private async invalidateOpenersOnExtensionsChanged() {
		consoleObservableLogger.debug('>>> Entering invalidateOpenersOnExtensionsChanged()');
		await this._extensionService.whenInstalledExtensionsRegistered();
		const registeredExtensions = this._extensionService.extensions;
		consoleObservableLogger.debug(`invalidateOpenersOnExtensionsChanged(): registeredExtensions → ${registeredExtensions}`);

		for (const [id, entry] of this._openers) {
			const extension = registeredExtensions.find(r => r.identifier.value === entry.extensionId);
			consoleObservableLogger.debug(`invalidateOpenersOnExtensionsChanged(): extension → ${extension}`);
			if (extension) {
				if (!this._extensionService.canRemoveExtension(extension)) {
					// The extension is running. We should have registered openers at this point
					if (!entry.isCurrentlyRegistered) {
						this.delete(id);
					}
				}
			} else {
				// The opener came from an extension that is no longer enabled/installed
				this.delete(id);
				consoleObservableLogger.debug('<<< Exiting invalidateOpenersOnExtensionsChanged()');
			}
		}
	}

	private updateSchema() {
		consoleObservableLogger.debug('>>> Entering updateSchema()');
		const ids: string[] = [];
		const descriptions: string[] = [];

		for (const [id, entry] of this._openers) {
			ids.push(id);
			descriptions.push(entry.extensionId);
		}

		updateContributedOpeners(ids, descriptions);
		consoleObservableLogger.debug('<<< Exiting updateSchema()');
	}
}
