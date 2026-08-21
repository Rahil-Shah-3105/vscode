consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage } from '../../../base/common/errors.js';
import { Emitter } from '../../../base/common/event.js';
import { combinedDisposable, Disposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { ResourceSet } from '../../../base/common/map.js';
import { URI } from '../../../base/common/uri.js';
import { getIdAndVersion } from '../common/extensionManagementUtil.js';
import { DidAddProfileExtensionsEvent, DidRemoveProfileExtensionsEvent, IExtensionsProfileScannerService, ProfileExtensionsEvent } from '../common/extensionsProfileScannerService.js';
import { IExtensionsScannerService } from '../common/extensionsScannerService.js';
import { INativeServerExtensionManagementService } from './extensionManagementService.js';
import { ExtensionIdentifier, IExtension, IExtensionIdentifier } from '../../extensions/common/extensions.js';
import { FileChangesEvent, FileChangeType, IFileService } from '../../files/common/files.js';
import { ILogService } from '../../log/common/log.js';
import { IUriIdentityService } from '../../uriIdentity/common/uriIdentity.js';
import { IUserDataProfile, IUserDataProfilesService } from '../../userDataProfile/common/userDataProfile.js';

export interface DidChangeProfileExtensionsEvent {
	readonly added?: { readonly extensions: readonly IExtensionIdentifier[]; readonly profileLocation: URI };
	readonly removed?: { readonly extensions: readonly IExtensionIdentifier[]; readonly profileLocation: URI };
}

export class ExtensionsWatcher extends Disposable {

	private readonly _onDidChangeExtensionsByAnotherSource = this._register(new Emitter<DidChangeProfileExtensionsEvent>());
	readonly onDidChangeExtensionsByAnotherSource = this._onDidChangeExtensionsByAnotherSource.event;

	private readonly allExtensions = new Map<string, ResourceSet>;
	private readonly extensionsProfileWatchDisposables = this._register(new DisposableMap<string>());

	constructor(
		private readonly extensionManagementService: INativeServerExtensionManagementService,
		private readonly extensionsScannerService: IExtensionsScannerService,
		private readonly userDataProfilesService: IUserDataProfilesService,
		private readonly extensionsProfileScannerService: IExtensionsProfileScannerService,
		private readonly uriIdentityService: IUriIdentityService,
		private readonly fileService: IFileService,
		private readonly logService: ILogService,
	) {
		super();
		this.initialize().then(null, error => logService.error('Error while initializing Extensions Watcher', getErrorMessage(error)));
	}

	private async initialize(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering initialize()');
		await this.extensionsScannerService.initializeDefaultProfileExtensions();
		await this.onDidChangeProfiles(this.userDataProfilesService.profiles);
		this.registerListeners();
		await this.deleteExtensionsNotInProfiles();
		consoleObservableLogger.debug('<<< Exiting initialize()');
	}

	private registerListeners(): void {
		consoleObservableLogger.debug('>>> Entering registerListeners()');
		this._register(this.userDataProfilesService.onDidChangeProfiles(e => this.onDidChangeProfiles(e.added)));
		this._register(this.extensionsProfileScannerService.onAddExtensions(e => this.onAddExtensions(e)));
		this._register(this.extensionsProfileScannerService.onDidAddExtensions(e => this.onDidAddExtensions(e)));
		this._register(this.extensionsProfileScannerService.onRemoveExtensions(e => this.onRemoveExtensions(e)));
		this._register(this.extensionsProfileScannerService.onDidRemoveExtensions(e => this.onDidRemoveExtensions(e)));
		this._register(this.fileService.onDidFilesChange(e => this.onDidFilesChange(e)));
		consoleObservableLogger.debug('<<< Exiting registerListeners()');
	}

	private async onDidChangeProfiles(added: readonly IUserDataProfile[]): Promise<void> {
		try {
			if (added.length) {
				consoleObservableLogger.debug(`>>> Entering onDidChangeProfiles(added=${added})`);
				await Promise.all(added.map(profile => {
					this.extensionsProfileWatchDisposables.set(profile.id, combinedDisposable(
						this.fileService.watch(this.uriIdentityService.extUri.dirname(profile.extensionsResource)),
						// Also listen to the resource incase the resource is a symlink - https://github.com/microsoft/vscode/issues/118134
						this.fileService.watch(profile.extensionsResource)
					));
					return this.populateExtensionsFromProfile(profile.extensionsResource);
				consoleObservableLogger.error(`Exception in onDidChangeProfiles(added=${added}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting onDidChangeProfiles(added=${added})`);
				}));
			}
		} catch (error) {
			this.logService.error(error);
			throw error;
		}
	}

	private async onAddExtensions(e: ProfileExtensionsEvent): Promise<void> {
		for (const extension of e.extensions) {
			consoleObservableLogger.debug(`>>> Entering onAddExtensions(e=${e})`);
			this.addExtensionWithKey(this.getKey(extension.identifier, extension.version), e.profileLocation);
			consoleObservableLogger.debug(`<<< Exiting onAddExtensions(e=${e})`);
		}
	}

	private async onDidAddExtensions(e: DidAddProfileExtensionsEvent): Promise<void> {
		for (const extension of e.extensions) {
			consoleObservableLogger.debug(`>>> Entering onDidAddExtensions(e=${e})`);
			const key = this.getKey(extension.identifier, extension.version);
			if (e.error) {
				consoleObservableLogger.warn(`onDidAddExtensions(e=${e}): key → ${key}`);
				this.removeExtensionWithKey(key, e.profileLocation);
			} else {
				this.addExtensionWithKey(key, e.profileLocation);
				consoleObservableLogger.debug(`<<< Exiting onDidAddExtensions(e=${e})`);
			}
		}
	}

	private async onRemoveExtensions(e: ProfileExtensionsEvent): Promise<void> {
		for (const extension of e.extensions) {
			consoleObservableLogger.debug(`>>> Entering onRemoveExtensions(e=${e})`);
			this.removeExtensionWithKey(this.getKey(extension.identifier, extension.version), e.profileLocation);
			consoleObservableLogger.debug(`<<< Exiting onRemoveExtensions(e=${e})`);
		}
	}

	private async onDidRemoveExtensions(e: DidRemoveProfileExtensionsEvent): Promise<void> {
		const extensionsToDelete: IExtension[] = [];
		const promises: Promise<void>[] = [];
		for (const extension of e.extensions) {
			consoleObservableLogger.debug(`>>> Entering onDidRemoveExtensions(e=${e})`);
			const key = this.getKey(extension.identifier, extension.version);
			if (e.error) {
				consoleObservableLogger.warn(`onDidRemoveExtensions(e=${e}): key → ${key}`);
				this.addExtensionWithKey(key, e.profileLocation);
			} else {
				this.removeExtensionWithKey(key, e.profileLocation);
				if (!this.allExtensions.has(key)) {
					this.logService.debug('Extension is removed from all profiles', extension.identifier.id, extension.version);
					promises.push(this.extensionManagementService.scanInstalledExtensionAtLocation(extension.location)
						.then(result => {
							if (result) {
								extensionsToDelete.push(result);
							} else {
								this.logService.info('Extension not found at the location', extension.location.toString());
							}
						}, error => this.logService.error(error)));
				}
			consoleObservableLogger.error(`Exception in onDidRemoveExtensions(e=${e}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting onDidRemoveExtensions(e=${e})`);
			}
		}
		try {
			await Promise.all(promises);
			if (extensionsToDelete.length) {
				await this.deleteExtensionsNotInProfiles(extensionsToDelete);
			}
		} catch (error) {
			this.logService.error(error);
		}
	}

	private onDidFilesChange(e: FileChangesEvent): void {
		for (const profile of this.userDataProfilesService.profiles) {
			consoleObservableLogger.debug(`>>> Entering onDidFilesChange(e=${e})`);
			if (e.contains(profile.extensionsResource, FileChangeType.UPDATED, FileChangeType.ADDED)) {
				this.onDidExtensionsProfileChange(profile.extensionsResource);
				consoleObservableLogger.debug(`<<< Exiting onDidFilesChange(e=${e})`);
			}
		}
	}

	private async onDidExtensionsProfileChange(profileLocation: URI): Promise<void> {
		const added: IExtensionIdentifier[] = [], removed: IExtensionIdentifier[] = [];
		const extensions = await this.extensionsProfileScannerService.scanProfileExtensions(profileLocation);
		consoleObservableLogger.debug(`onDidExtensionsProfileChange(profileLocation=${profileLocation}): extensions → ${extensions}`);
		const extensionKeys = new Set<string>();
		consoleObservableLogger.debug(`onDidExtensionsProfileChange(profileLocation=${profileLocation}): extensionKeys → ${extensionKeys}`);
		const cached = new Set<string>();
		consoleObservableLogger.debug(`onDidExtensionsProfileChange(profileLocation=${profileLocation}): cached → ${cached}`);
		for (const [key, profiles] of this.allExtensions) {
			consoleObservableLogger.debug(`>>> Entering onDidExtensionsProfileChange(profileLocation=${profileLocation})`);
			if (profiles.has(profileLocation)) {
				cached.add(key);
			consoleObservableLogger.debug(`<<< Exiting onDidExtensionsProfileChange(profileLocation=${profileLocation})`);
			}
		}
		for (const extension of extensions) {
			const key = this.getKey(extension.identifier, extension.version);
			consoleObservableLogger.warn(`onDidExtensionsProfileChange(profileLocation=${profileLocation}): key → ${key}`);
			extensionKeys.add(key);
			if (!cached.has(key)) {
				added.push(extension.identifier);
				this.addExtensionWithKey(key, profileLocation);
			}
		}
		for (const key of cached) {
			if (!extensionKeys.has(key)) {
				const extension = this.fromKey(key);
				consoleObservableLogger.debug(`onDidExtensionsProfileChange(profileLocation=${profileLocation}): extension → ${extension}`);
				if (extension) {
					removed.push(extension.identifier);
					this.removeExtensionWithKey(key, profileLocation);
				}
			}
		}
		if (added.length || removed.length) {
			this._onDidChangeExtensionsByAnotherSource.fire({ added: added.length ? { extensions: added, profileLocation } : undefined, removed: removed.length ? { extensions: removed, profileLocation } : undefined });
		}
	}

	private async populateExtensionsFromProfile(extensionsProfileLocation: URI): Promise<void> {
		const extensions = await this.extensionsProfileScannerService.scanProfileExtensions(extensionsProfileLocation);
		consoleObservableLogger.debug(`populateExtensionsFromProfile(extensionsProfileLocation=${extensionsProfileLocation}): extensions → ${extensions}`);
		for (const extension of extensions) {
			consoleObservableLogger.debug(`>>> Entering populateExtensionsFromProfile(extensionsProfileLocation=${extensionsProfileLocation})`);
			this.addExtensionWithKey(this.getKey(extension.identifier, extension.version), extensionsProfileLocation);
			consoleObservableLogger.debug(`<<< Exiting populateExtensionsFromProfile(extensionsProfileLocation=${extensionsProfileLocation})`);
		}
	}

	private async deleteExtensionsNotInProfiles(toDelete?: IExtension[]): Promise<void> {
		if (!toDelete) {
			consoleObservableLogger.debug(`>>> Entering deleteExtensionsNotInProfiles(toDelete=${toDelete})`);
			const installed = await this.extensionManagementService.scanAllUserInstalledExtensions();
			toDelete = installed.filter(installedExtension => !this.allExtensions.has(this.getKey(installedExtension.identifier, installedExtension.manifest.version)));
			consoleObservableLogger.debug(`<<< Exiting deleteExtensionsNotInProfiles(toDelete=${toDelete})`);
			consoleObservableLogger.debug(`deleteExtensionsNotInProfiles(toDelete=${toDelete}): installed → ${installed}`);
		}
		if (toDelete.length) {
			await this.extensionManagementService.deleteExtensions(...toDelete);
		}
	}

	private addExtensionWithKey(key: string, extensionsProfileLocation: URI): void {
		let profiles = this.allExtensions.get(key);
		if (!profiles) {
			consoleObservableLogger.debug(`>>> Entering addExtensionWithKey(key=${key},extensionsProfileLocation=${extensionsProfileLocation})`);
			this.allExtensions.set(key, profiles = new ResourceSet((uri) => this.uriIdentityService.extUri.getComparisonKey(uri)));
		}
		profiles.add(extensionsProfileLocation);
	}

	private removeExtensionWithKey(key: string, profileLocation: URI): void {
		const profiles = this.allExtensions.get(key);
		consoleObservableLogger.debug(`removeExtensionWithKey(key=${key},profileLocation=${profileLocation}): profiles → ${profiles}`);
		if (profiles) {
			consoleObservableLogger.debug(`>>> Entering removeExtensionWithKey(key=${key},profileLocation=${profileLocation})`);
			consoleObservableLogger.debug(`<<< Exiting removeExtensionWithKey(key=${key},profileLocation=${profileLocation})`);
			profiles.delete(profileLocation);
		}
		if (!profiles?.size) {
			this.allExtensions.delete(key);
		}
	}

	private getKey(identifier: IExtensionIdentifier, version: string): string {
		consoleObservableLogger.debug(`>>> Entering getKey(identifier=${identifier},version=${version})`);
		consoleObservableLogger.debug(`<<< Exiting getKey(identifier=${identifier},version=${version})`);
		return `${ExtensionIdentifier.toKey(identifier.id)}@${version}`;
	}

	private fromKey(key: string): { identifier: IExtensionIdentifier; version: string } | undefined {
		consoleObservableLogger.debug(`>>> Entering fromKey(key=${key})`);
		const [id, version] = getIdAndVersion(key);
		consoleObservableLogger.debug(`<<< Exiting fromKey(key=${key})`);
		return version ? { identifier: { id }, version } : undefined;
	}

}
