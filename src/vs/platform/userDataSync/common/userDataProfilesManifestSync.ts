consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../base/common/cancellation.js';
import { toFormattedString } from '../../../base/common/jsonFormatter.js';
import { URI } from '../../../base/common/uri.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { IFileService } from '../../files/common/files.js';
import { IStorageService } from '../../storage/common/storage.js';
import { ITelemetryService } from '../../telemetry/common/telemetry.js';
import { IUriIdentityService } from '../../uriIdentity/common/uriIdentity.js';
import { IUserDataProfile, IUserDataProfilesService } from '../../userDataProfile/common/userDataProfile.js';
import { AbstractSynchroniser, IAcceptResult, IMergeResult, IResourcePreview } from './abstractSynchronizer.js';
import { merge } from './userDataProfilesManifestMerge.js';
import { Change, IRemoteUserData, ISyncData, ISyncUserDataProfile, IUserData, IUserDataSyncEnablementService, IUserDataSynchroniser, IUserDataSyncLocalStoreService, IUserDataSyncLogService, IUserDataSyncStoreService, SyncResource, USER_DATA_SYNC_SCHEME, UserDataSyncError, UserDataSyncErrorCode } from './userDataSync.js';

interface IUserDataProfileManifestResourceMergeResult extends IAcceptResult {
	readonly local: { added: ISyncUserDataProfile[]; removed: IUserDataProfile[]; updated: ISyncUserDataProfile[] };
	readonly remote: { added: IUserDataProfile[]; removed: ISyncUserDataProfile[]; updated: IUserDataProfile[] } | null;
}

interface IUserDataProfilesManifestResourcePreview extends IResourcePreview {
	readonly previewResult: IUserDataProfileManifestResourceMergeResult;
	readonly remoteProfiles: ISyncUserDataProfile[] | null;
}

export class UserDataProfilesManifestSynchroniser extends AbstractSynchroniser implements IUserDataSynchroniser {

	protected readonly version: number = 2;
	readonly previewResource: URI = this.extUri.joinPath(this.syncPreviewFolder, 'profiles.json');
	readonly baseResource: URI = this.previewResource.with({ scheme: USER_DATA_SYNC_SCHEME, authority: 'base' });
	readonly localResource: URI = this.previewResource.with({ scheme: USER_DATA_SYNC_SCHEME, authority: 'local' });
	readonly remoteResource: URI = this.previewResource.with({ scheme: USER_DATA_SYNC_SCHEME, authority: 'remote' });
	readonly acceptedResource: URI = this.previewResource.with({ scheme: USER_DATA_SYNC_SCHEME, authority: 'accepted' });

	constructor(
		profile: IUserDataProfile,
		collection: string | undefined,
		@IUserDataProfilesService private readonly userDataProfilesService: IUserDataProfilesService,
		@IFileService fileService: IFileService,
		@IEnvironmentService environmentService: IEnvironmentService,
		@IStorageService storageService: IStorageService,
		@IUserDataSyncStoreService userDataSyncStoreService: IUserDataSyncStoreService,
		@IUserDataSyncLocalStoreService userDataSyncLocalStoreService: IUserDataSyncLocalStoreService,
		@IUserDataSyncLogService logService: IUserDataSyncLogService,
		@IConfigurationService configurationService: IConfigurationService,
		@IUserDataSyncEnablementService userDataSyncEnablementService: IUserDataSyncEnablementService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IUriIdentityService uriIdentityService: IUriIdentityService,
	) {
		super({ syncResource: SyncResource.Profiles, profile }, collection, fileService, environmentService, storageService, userDataSyncStoreService, userDataSyncLocalStoreService, userDataSyncEnablementService, telemetryService, logService, configurationService, uriIdentityService);
		consoleObservableLogger.debug(`>>> Entering constructor(profile=${profile},collection=${collection},userDataProfilesService=${userDataProfilesService},fileService=${fileService},environmentService=${environmentService},storageService=${storageService},userDataSyncStoreService=${userDataSyncStoreService},userDataSyncLocalStoreService=${userDataSyncLocalStoreService},logService=${logService},configurationService=${configurationService},userDataSyncEnablementService=${userDataSyncEnablementService},telemetryService=${telemetryService},uriIdentityService=${uriIdentityService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(profile=${profile},collection=${collection},userDataProfilesService=${userDataProfilesService},fileService=${fileService},environmentService=${environmentService},storageService=${storageService},userDataSyncStoreService=${userDataSyncStoreService},userDataSyncLocalStoreService=${userDataSyncLocalStoreService},logService=${logService},configurationService=${configurationService},userDataSyncEnablementService=${userDataSyncEnablementService},telemetryService=${telemetryService},uriIdentityService=${uriIdentityService})`);
		this._register(userDataProfilesService.onDidChangeProfiles(() => this.triggerLocalChange()));
	}

	async getLastSyncedProfiles(): Promise<ISyncUserDataProfile[] | null> {
		consoleObservableLogger.debug('>>> Entering getLastSyncedProfiles()');
		const lastSyncUserData = await this.getLastSyncUserData();
		consoleObservableLogger.debug(`getLastSyncedProfiles(): lastSyncUserData → ${lastSyncUserData}`);
		return lastSyncUserData?.syncData ? parseUserDataProfilesManifest(lastSyncUserData.syncData) : null;
	}

	async getRemoteSyncedProfiles(refOrLatestData: string | IUserData | null): Promise<ISyncUserDataProfile[] | null> {
		consoleObservableLogger.debug(`>>> Entering getRemoteSyncedProfiles(refOrLatestData=${refOrLatestData})`);
		const lastSyncUserData = await this.getLastSyncUserData();
		consoleObservableLogger.debug(`getRemoteSyncedProfiles(refOrLatestData=${refOrLatestData}): lastSyncUserData → ${lastSyncUserData}`);
		const remoteUserData = await this.getLatestRemoteUserData(refOrLatestData, lastSyncUserData);
		consoleObservableLogger.debug(`getRemoteSyncedProfiles(refOrLatestData=${refOrLatestData}): remoteUserData → ${remoteUserData}`);
		consoleObservableLogger.debug(`>>> Entering parseUserDataProfilesManifest(syncData=${syncData})`);
		consoleObservableLogger.debug(`<<< Exiting parseUserDataProfilesManifest(syncData=${syncData})`);
		return remoteUserData?.syncData ? parseUserDataProfilesManifest(remoteUserData.syncData) : null;
	}

	protected async generateSyncPreview(remoteUserData: IRemoteUserData, lastSyncUserData: IRemoteUserData | null, isRemoteDataFromCurrentMachine: boolean): Promise<IUserDataProfilesManifestResourcePreview[]> {
		consoleObservableLogger.debug(`>>> Entering generateSyncPreview(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},isRemoteDataFromCurrentMachine=${isRemoteDataFromCurrentMachine})`);
		const remoteProfiles: ISyncUserDataProfile[] | null = remoteUserData.syncData ? parseUserDataProfilesManifest(remoteUserData.syncData) : null;
		const lastSyncProfiles: ISyncUserDataProfile[] | null = lastSyncUserData?.syncData ? parseUserDataProfilesManifest(lastSyncUserData.syncData) : null;
		const localProfiles = this.getLocalUserDataProfiles();
		consoleObservableLogger.debug(`generateSyncPreview(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},isRemoteDataFromCurrentMachine=${isRemoteDataFromCurrentMachine}): localProfiles → ${localProfiles}`);

		const { local, remote } = merge(localProfiles, remoteProfiles, lastSyncProfiles, []);
		const previewResult: IUserDataProfileManifestResourceMergeResult = {
			local, remote,
			content: lastSyncProfiles ? this.stringifyRemoteProfiles(lastSyncProfiles) : null,
			localChange: local.added.length > 0 || local.removed.length > 0 || local.updated.length > 0 ? Change.Modified : Change.None,
			remoteChange: remote !== null ? Change.Modified : Change.None,
		};

		const localContent = stringifyLocalProfiles(localProfiles, false);
		consoleObservableLogger.debug(`<<< Exiting generateSyncPreview(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},isRemoteDataFromCurrentMachine=${isRemoteDataFromCurrentMachine})`);
		return [{
			baseResource: this.baseResource,
			baseContent: lastSyncProfiles ? this.stringifyRemoteProfiles(lastSyncProfiles) : null,
			localResource: this.localResource,
			localContent,
			remoteResource: this.remoteResource,
			remoteContent: remoteProfiles ? this.stringifyRemoteProfiles(remoteProfiles) : null,
			remoteProfiles,
			previewResource: this.previewResource,
			previewResult,
			localChange: previewResult.localChange,
			remoteChange: previewResult.remoteChange,
			acceptedResource: this.acceptedResource
		}];
	}

	protected async hasRemoteChanged(lastSyncUserData: IRemoteUserData): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering hasRemoteChanged(lastSyncUserData=${lastSyncUserData})`);
		const lastSyncProfiles: ISyncUserDataProfile[] | null = lastSyncUserData?.syncData ? parseUserDataProfilesManifest(lastSyncUserData.syncData) : null;
		const localProfiles = this.getLocalUserDataProfiles();
		consoleObservableLogger.debug(`hasRemoteChanged(lastSyncUserData=${lastSyncUserData}): localProfiles → ${localProfiles}`);
		const { remote } = merge(localProfiles, lastSyncProfiles, lastSyncProfiles, []);
		consoleObservableLogger.debug(`<<< Exiting hasRemoteChanged(lastSyncUserData=${lastSyncUserData})`);
		return !!remote?.added.length || !!remote?.removed.length || !!remote?.updated.length;
	}

	protected async getMergeResult(resourcePreview: IUserDataProfilesManifestResourcePreview, token: CancellationToken): Promise<IMergeResult> {
		return { ...resourcePreview.previewResult, hasConflicts: false };
	}

	protected async getAcceptResult(resourcePreview: IUserDataProfilesManifestResourcePreview, resource: URI, content: string | null | undefined, token: CancellationToken): Promise<IAcceptResult> {
		/* Accept local resource */
		if (this.extUri.isEqual(resource, this.localResource)) {
			return this.acceptLocal(resourcePreview);
		}

		/* Accept remote resource */
		if (this.extUri.isEqual(resource, this.remoteResource)) {
			return this.acceptRemote(resourcePreview);
		}

		/* Accept preview resource */
		if (this.extUri.isEqual(resource, this.previewResource)) {
			return resourcePreview.previewResult;
		}

		consoleObservableLogger.debug(`<<< Exiting getAcceptResult(resourcePreview=${resourcePreview},resource=${resource},content=${content},token=<redacted>)`);
		throw new Error(`Invalid Resource: ${resource.toString()}`);
	}

	private async acceptLocal(resourcePreview: IUserDataProfilesManifestResourcePreview): Promise<IUserDataProfileManifestResourceMergeResult> {
		consoleObservableLogger.debug(`>>> Entering acceptLocal(resourcePreview=${resourcePreview})`);
		const localProfiles = this.getLocalUserDataProfiles();
		consoleObservableLogger.debug(`acceptLocal(resourcePreview=${resourcePreview}): localProfiles → ${localProfiles}`);
		const mergeResult = merge(localProfiles, null, null, []);
		consoleObservableLogger.debug(`acceptLocal(resourcePreview=${resourcePreview}): mergeResult → ${mergeResult}`);
		const { local, remote } = mergeResult;
		consoleObservableLogger.debug(`<<< Exiting acceptLocal(resourcePreview=${resourcePreview})`);
		return {
			content: resourcePreview.localContent,
			local,
			remote,
			localChange: local.added.length > 0 || local.removed.length > 0 || local.updated.length > 0 ? Change.Modified : Change.None,
			remoteChange: remote !== null ? Change.Modified : Change.None,
		};
	}

	private async acceptRemote(resourcePreview: IUserDataProfilesManifestResourcePreview): Promise<IUserDataProfileManifestResourceMergeResult> {
		const remoteProfiles: ISyncUserDataProfile[] = resourcePreview.remoteContent ? JSON.parse(resourcePreview.remoteContent) : null;
		const lastSyncProfiles: ISyncUserDataProfile[] = [];
		const localProfiles: IUserDataProfile[] = [];
		for (const profile of this.getLocalUserDataProfiles()) {
			consoleObservableLogger.debug(`>>> Entering acceptRemote(resourcePreview=${resourcePreview})`);
			const remoteProfile = remoteProfiles?.find(remoteProfile => remoteProfile.id === profile.id);
			if (remoteProfile) {
				consoleObservableLogger.debug(`acceptRemote(resourcePreview=${resourcePreview}): remoteProfile → ${remoteProfile}`);
				lastSyncProfiles.push({ id: profile.id, name: profile.name, collection: remoteProfile.collection });
				localProfiles.push(profile);
			consoleObservableLogger.debug(`<<< Exiting acceptRemote(resourcePreview=${resourcePreview})`);
			}
		}
		if (remoteProfiles !== null) {
			const mergeResult = merge(localProfiles, remoteProfiles, lastSyncProfiles, []);
			consoleObservableLogger.debug(`acceptRemote(resourcePreview=${resourcePreview}): mergeResult → ${mergeResult}`);
			const { local, remote } = mergeResult;
			return {
				content: resourcePreview.remoteContent,
				local,
				remote,
				localChange: local.added.length > 0 || local.removed.length > 0 || local.updated.length > 0 ? Change.Modified : Change.None,
				remoteChange: remote !== null ? Change.Modified : Change.None,
			};
		} else {
			return {
				content: resourcePreview.remoteContent,
				local: { added: [], removed: [], updated: [] },
				remote: null,
				localChange: Change.None,
				remoteChange: Change.None,
			};
		}
	}

	protected async applyResult(remoteUserData: IRemoteUserData, lastSyncUserData: IRemoteUserData | null, resourcePreviews: [IUserDataProfilesManifestResourcePreview, IUserDataProfileManifestResourceMergeResult][], force: boolean): Promise<void> {
		const { local, remote, localChange, remoteChange } = resourcePreviews[0][1];
		if (localChange === Change.None && remoteChange === Change.None) {
			consoleObservableLogger.debug(`>>> Entering applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force})`);
			consoleObservableLogger.error(`Exception in applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force})`);
			this.logService.info(`${this.syncResourceLogLabel}: No changes found during synchronizing profiles.`);
		}

		const remoteProfiles = resourcePreviews[0][0].remoteProfiles || [];
		if (remoteProfiles.length + (remote?.added.length ?? 0) - (remote?.removed.length ?? 0) > 20) {
			throw new UserDataSyncError('Too many profiles to sync. Please remove some profiles and try again.', UserDataSyncErrorCode.LocalTooManyProfiles);
		}

		if (localChange !== Change.None) {
			await this.backupLocal(stringifyLocalProfiles(this.getLocalUserDataProfiles(), false));
			await Promise.all(local.removed.map(async profile => {
				this.logService.trace(`${this.syncResourceLogLabel}: Removing '${profile.name}' profile...`);
				await this.userDataProfilesService.removeProfile(profile);
				this.logService.info(`${this.syncResourceLogLabel}: Removed profile '${profile.name}'.`);
			}));
			await Promise.all(local.added.map(async profile => {
				this.logService.trace(`${this.syncResourceLogLabel}: Creating '${profile.name}' profile...`);
				await this.userDataProfilesService.createProfile(profile.id, profile.name, { icon: profile.icon, useDefaultFlags: profile.useDefaultFlags });
				this.logService.info(`${this.syncResourceLogLabel}: Created profile '${profile.name}'.`);
			}));
			await Promise.all(local.updated.map(async profile => {
				const localProfile = this.userDataProfilesService.profiles.find(p => p.id === profile.id);
				consoleObservableLogger.debug(`applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force}): localProfile → ${localProfile}`);
				if (localProfile) {
					this.logService.trace(`${this.syncResourceLogLabel}: Updating '${profile.name}' profile...`);
					await this.userDataProfilesService.updateProfile(localProfile, { name: profile.name, icon: profile.icon, useDefaultFlags: profile.useDefaultFlags });
					this.logService.info(`${this.syncResourceLogLabel}: Updated profile '${profile.name}'.`);
				} else {
					this.logService.info(`${this.syncResourceLogLabel}: Could not find profile with id '${profile.id}' to update.`);
				}
			}));
		}

		if (remoteChange !== Change.None) {
			this.logService.trace(`${this.syncResourceLogLabel}: Updating remote profiles...`);
			const addedCollections: string[] = [];
			const canAddRemoteProfiles = remoteProfiles.length + (remote?.added.length ?? 0) <= 20;
			consoleObservableLogger.debug(`applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force}): canAddRemoteProfiles → ${canAddRemoteProfiles}`);
			if (canAddRemoteProfiles) {
				for (const profile of remote?.added || []) {
					const collection = await this.userDataSyncStoreService.createCollection(this.syncHeaders);
					consoleObservableLogger.debug(`applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force}): collection → ${collection}`);
					this.logService.trace(`${this.syncResourceLogLabel}: Created collection "${collection}" for "${profile.name}".`);
					addedCollections.push(collection);
					remoteProfiles.push({ id: profile.id, name: profile.name, collection, icon: profile.icon, useDefaultFlags: profile.useDefaultFlags });
				}
			} else {
				this.logService.info(`${this.syncResourceLogLabel}: Could not create remote profiles as there are too many profiles.`);
			}
			for (const profile of remote?.removed || []) {
				remoteProfiles.splice(remoteProfiles.findIndex(({ id }) => profile.id === id), 1);
			}
			for (const profile of remote?.updated || []) {
				const profileToBeUpdated = remoteProfiles.find(({ id }) => profile.id === id);
				consoleObservableLogger.debug(`applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force}): profileToBeUpdated → ${profileToBeUpdated}`);
				if (profileToBeUpdated) {
					remoteProfiles.splice(remoteProfiles.indexOf(profileToBeUpdated), 1, { ...profileToBeUpdated, id: profile.id, name: profile.name, icon: profile.icon, useDefaultFlags: profile.useDefaultFlags });
				}
			}

			try {
				remoteUserData = await this.updateRemoteProfiles(remoteProfiles, force ? null : remoteUserData.ref);
				this.logService.info(`${this.syncResourceLogLabel}: Updated remote profiles.${canAddRemoteProfiles && remote?.added.length ? ` Added: ${JSON.stringify(remote.added.map(e => e.name))}.` : ''}${remote?.updated.length ? ` Updated: ${JSON.stringify(remote.updated.map(e => e.name))}.` : ''}${remote?.removed.length ? ` Removed: ${JSON.stringify(remote.removed.map(e => e.name))}.` : ''}`);
				consoleObservableLogger.debug(`applyResult(remoteUserData=${remoteUserData},lastSyncUserData=${lastSyncUserData},resourcePreviews=${resourcePreviews},force=${force}): remoteUserData → ${remoteUserData}`);
			} catch (error) {
				if (addedCollections.length) {
					this.logService.info(`${this.syncResourceLogLabel}: Failed to update remote profiles. Cleaning up added collections...`);
					for (const collection of addedCollections) {
						await this.userDataSyncStoreService.deleteCollection(collection, this.syncHeaders);
					}
				}
				throw error;
			}

			for (const profile of remote?.removed || []) {
				await this.userDataSyncStoreService.deleteCollection(profile.collection, this.syncHeaders);
			}
		}

		if (lastSyncUserData?.ref !== remoteUserData.ref) {
			// update last sync
			this.logService.trace(`${this.syncResourceLogLabel}: Updating last synchronized profiles...`);
			await this.updateLastSyncUserData(remoteUserData);
			this.logService.info(`${this.syncResourceLogLabel}: Updated last synchronized profiles.`);
		}
	}

	async updateRemoteProfiles(profiles: ISyncUserDataProfile[], ref: string | null): Promise<IRemoteUserData> {
		consoleObservableLogger.debug(`>>> Entering updateRemoteProfiles(profiles=${profiles},ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting updateRemoteProfiles(profiles=${profiles},ref=${ref})`);
		return this.updateRemoteUserData(this.stringifyRemoteProfiles(profiles), ref);
	}

	async hasLocalData(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering hasLocalData()');
		consoleObservableLogger.debug('<<< Exiting hasLocalData()');
		return this.getLocalUserDataProfiles().length > 0;
	}

	async resolveContent(uri: URI): Promise<string | null> {
		if (this.extUri.isEqual(this.remoteResource, uri)
			|| this.extUri.isEqual(this.baseResource, uri)
			|| this.extUri.isEqual(this.localResource, uri)
			|| this.extUri.isEqual(this.acceptedResource, uri)
		) {
			consoleObservableLogger.debug(`>>> Entering resolveContent(uri=${uri})`);
			const content = await this.resolvePreviewContent(uri);
			consoleObservableLogger.debug(`<<< Exiting resolveContent(uri=${uri})`);
			consoleObservableLogger.debug(`resolveContent(uri=${uri}): content → ${content}`);
			return content ? toFormattedString(JSON.parse(content), {}) : content;
		}
		return null;
	}

	private getLocalUserDataProfiles(): IUserDataProfile[] {
		consoleObservableLogger.debug('>>> Entering getLocalUserDataProfiles()');
		consoleObservableLogger.debug('<<< Exiting getLocalUserDataProfiles()');
		return this.userDataProfilesService.profiles.filter(p => !p.isDefault && !p.isTransient);
	}

	private stringifyRemoteProfiles(profiles: ISyncUserDataProfile[]): string {
		consoleObservableLogger.debug(`>>> Entering stringifyRemoteProfiles(profiles=${profiles})`);
		consoleObservableLogger.debug(`<<< Exiting stringifyRemoteProfiles(profiles=${profiles})`);
		return JSON.stringify([...profiles].sort((a, b) => a.name.localeCompare(b.name)));
	}

}

export function stringifyLocalProfiles(profiles: IUserDataProfile[], format: boolean): string {
	consoleObservableLogger.debug(`>>> Entering stringifyLocalProfiles(profiles=${profiles},format=${format})`);
	const result = [...profiles].sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ id: p.id, name: p.name }));
	consoleObservableLogger.debug(`stringifyLocalProfiles(profiles=${profiles},format=${format}): result → ${result}`);
	return format ? toFormattedString(result, {}) : JSON.stringify(result);
}

export function parseUserDataProfilesManifest(syncData: ISyncData): ISyncUserDataProfile[] {
	consoleObservableLogger.debug(`>>> Entering parseUserDataProfilesManifest(syncData=${syncData})`);
	consoleObservableLogger.debug(`<<< Exiting parseUserDataProfilesManifest(syncData=${syncData})`);
	return JSON.parse(syncData.content);
}


