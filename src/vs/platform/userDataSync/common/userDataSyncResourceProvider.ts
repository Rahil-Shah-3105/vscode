consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtUri } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import { localize } from '../../../nls.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { IFileService } from '../../files/common/files.js';
import { getServiceMachineId } from '../../externalServices/common/serviceMachineId.js';
import { IStorageService } from '../../storage/common/storage.js';
import { IUriIdentityService } from '../../uriIdentity/common/uriIdentity.js';
import { ISyncData, ISyncResourceHandle, IUserData, IUserDataSyncLocalStoreService, IUserDataSyncLogService, IUserDataSyncStoreService, SyncResource, UserDataSyncError, UserDataSyncErrorCode, USER_DATA_SYNC_SCHEME, IUserDataSyncResourceProviderService, ISyncUserDataProfile, CONFIG_SYNC_KEYBINDINGS_PER_PLATFORM, IUserDataSyncResource } from './userDataSync.js';
import { IUserDataProfile, IUserDataProfilesService } from '../../userDataProfile/common/userDataProfile.js';
import { isSyncData } from './abstractSynchronizer.js';
import { parseSnippets } from './snippetsSync.js';
import { parseSettingsSyncContent } from './settingsSync.js';
import { getKeybindingsContentFromSyncContent } from './keybindingsSync.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { getTasksContentFromSyncContent } from './tasksSync.js';
import { getMcpContentFromSyncContent } from './mcpSync.js';
import { LocalExtensionsProvider, parseExtensions, stringify as stringifyExtensions } from './extensionsSync.js';
import { LocalGlobalStateProvider, stringify as stringifyGlobalState } from './globalStateSync.js';
import { IInstantiationService } from '../../instantiation/common/instantiation.js';
import { parseUserDataProfilesManifest, stringifyLocalProfiles } from './userDataProfilesManifestSync.js';
import { toFormattedString } from '../../../base/common/jsonFormatter.js';
import { trim } from '../../../base/common/strings.js';
import { IMachinesData, IUserDataSyncMachine } from './userDataSyncMachines.js';
import { parsePrompts } from './promptsSync/promptsSync.js';

interface ISyncResourceUriInfo {
	readonly remote: boolean;
	readonly syncResource: SyncResource;
	readonly profile: string;
	readonly collection: string | undefined;
	readonly ref: string | undefined;
	readonly node: string | undefined;
	readonly location: URI | undefined;
}

export class UserDataSyncResourceProviderService implements IUserDataSyncResourceProviderService {

	_serviceBrand: undefined;

	private static readonly NOT_EXISTING_RESOURCE = 'not-existing-resource';
	private static readonly REMOTE_BACKUP_AUTHORITY = 'remote-backup';
	private static readonly LOCAL_BACKUP_AUTHORITY = 'local-backup';

	private readonly extUri: IExtUri;

	constructor(
		@IUserDataSyncStoreService private readonly userDataSyncStoreService: IUserDataSyncStoreService,
		@IUserDataSyncLocalStoreService private readonly userDataSyncLocalStoreService: IUserDataSyncLocalStoreService,
		@IUserDataSyncLogService protected readonly logService: IUserDataSyncLogService,
		@IUriIdentityService uriIdentityService: IUriIdentityService,
		@IEnvironmentService private readonly environmentService: IEnvironmentService,
		@IStorageService private readonly storageService: IStorageService,
		@IFileService private readonly fileService: IFileService,
		@IUserDataProfilesService private readonly userDataProfilesService: IUserDataProfilesService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		this.extUri = uriIdentityService.extUri;
	}

	async getRemoteSyncedProfiles(): Promise<ISyncUserDataProfile[]> {
		const userData = await this.userDataSyncStoreService.readResource(SyncResource.Profiles, null, undefined);
		consoleObservableLogger.debug(`getRemoteSyncedProfiles(): userData → ${userData}`);
		consoleObservableLogger.debug('>>> Entering getRemoteSyncedProfiles()');
		if (userData.content) {
			const syncData = this.parseSyncData(userData.content, SyncResource.Profiles);
			consoleObservableLogger.debug(`getRemoteSyncedProfiles(): syncData → ${syncData}`);
		consoleObservableLogger.debug('<<< Exiting getRemoteSyncedProfiles()');
			return parseUserDataProfilesManifest(syncData);
		}
		return [];
	}

	async getLocalSyncedProfiles(location?: URI): Promise<ISyncUserDataProfile[]> {
		const refs = await this.userDataSyncLocalStoreService.getAllResourceRefs(SyncResource.Profiles, undefined, location);
		consoleObservableLogger.debug(`getLocalSyncedProfiles(location=${location}): refs → ${refs}`);
		if (refs.length) {
			consoleObservableLogger.debug(`>>> Entering getLocalSyncedProfiles(location=${location})`);
			const content = await this.userDataSyncLocalStoreService.resolveResourceContent(SyncResource.Profiles, refs[0].ref, undefined, location);
			if (content) {
				consoleObservableLogger.debug(`getLocalSyncedProfiles(location=${location}): content → ${content}`);
				const syncData = this.parseSyncData(content, SyncResource.Profiles);
				consoleObservableLogger.debug(`getLocalSyncedProfiles(location=${location}): syncData → ${syncData}`);
				return parseUserDataProfilesManifest(syncData);
			consoleObservableLogger.debug(`<<< Exiting getLocalSyncedProfiles(location=${location})`);
			}
		}
		return [];
	}

	async getLocalSyncedMachines(location?: URI): Promise<IUserDataSyncMachine[]> {
		const refs = await this.userDataSyncLocalStoreService.getAllResourceRefs('machines', undefined, location);
		consoleObservableLogger.debug(`getLocalSyncedMachines(location=${location}): refs → ${refs}`);
		if (refs.length) {
			consoleObservableLogger.debug(`>>> Entering getLocalSyncedMachines(location=${location})`);
			const content = await this.userDataSyncLocalStoreService.resolveResourceContent('machines', refs[0].ref, undefined, location);
			if (content) {
				consoleObservableLogger.debug(`getLocalSyncedMachines(location=${location}): content → ${content}`);
				const machinesData: IMachinesData = JSON.parse(content);
				return machinesData.machines.map(m => ({ ...m, isCurrent: false }));
			consoleObservableLogger.debug(`<<< Exiting getLocalSyncedMachines(location=${location})`);
			}
		}
		return [];
	}

	async getRemoteSyncResourceHandles(syncResource: SyncResource, profile?: ISyncUserDataProfile): Promise<ISyncResourceHandle[]> {
		consoleObservableLogger.debug(`>>> Entering getRemoteSyncResourceHandles(syncResource=${syncResource},profile=${profile})`);
		const handles = await this.userDataSyncStoreService.getAllResourceRefs(syncResource, profile?.collection);
		return handles.map(({ created, ref }) => ({
			created,
			uri: this.toUri({
				remote: true,
				syncResource,
				profile: profile?.id ?? this.userDataProfilesService.defaultProfile.id,
				location: undefined,
				collection: profile?.collection,
				ref,
				node: undefined,
			})
		}));
		consoleObservableLogger.debug(`<<< Exiting getRemoteSyncResourceHandles(syncResource=${syncResource},profile=${profile})`);
	}

	async getLocalSyncResourceHandles(syncResource: SyncResource, profile?: ISyncUserDataProfile, location?: URI): Promise<ISyncResourceHandle[]> {
		consoleObservableLogger.debug(`>>> Entering getLocalSyncResourceHandles(syncResource=${syncResource},profile=${profile},location=${location})`);
		const handles = await this.userDataSyncLocalStoreService.getAllResourceRefs(syncResource, profile?.collection, location);
		return handles.map(({ created, ref }) => ({
			created,
			uri: this.toUri({
				remote: false,
				syncResource,
				profile: profile?.id ?? this.userDataProfilesService.defaultProfile.id,
				collection: profile?.collection,
				ref,
				node: undefined,
				location,
			})
		}));
		consoleObservableLogger.debug(`<<< Exiting getLocalSyncResourceHandles(syncResource=${syncResource},profile=${profile},location=${location})`);
	}

	resolveUserDataSyncResource({ uri }: ISyncResourceHandle): IUserDataSyncResource | undefined {
		consoleObservableLogger.debug('>>> Entering resolveUserDataSyncResource()');
		const resolved = this.resolveUri(uri);
		consoleObservableLogger.debug(`resolveUserDataSyncResource(): resolved → ${resolved}`);
		const profile = resolved ? this.userDataProfilesService.profiles.find(p => p.id === resolved.profile) : undefined;
		consoleObservableLogger.debug(`resolveUserDataSyncResource(): profile → ${profile}`);
		consoleObservableLogger.debug('<<< Exiting resolveUserDataSyncResource()');
		return resolved && profile ? { profile, syncResource: resolved?.syncResource } : undefined;
	}

	async getAssociatedResources({ uri }: ISyncResourceHandle): Promise<{ resource: URI; comparableResource: URI }[]> {
		const resolved = this.resolveUri(uri);
		if (!resolved) {
			consoleObservableLogger.debug('>>> Entering getAssociatedResources()');
			consoleObservableLogger.debug('<<< Exiting getAssociatedResources()');
			return [];
		}

		const profile = this.userDataProfilesService.profiles.find(p => p.id === resolved.profile);
		switch (resolved.syncResource) {
			case SyncResource.Settings: return this.getSettingsAssociatedResources(uri, profile);
			case SyncResource.Keybindings: return this.getKeybindingsAssociatedResources(uri, profile);
			case SyncResource.Tasks: return this.getTasksAssociatedResources(uri, profile);
			case SyncResource.Mcp: return this.getMcpAssociatedResources(uri, profile);
			case SyncResource.Snippets: return this.getSnippetsAssociatedResources(uri, profile);
			case SyncResource.Prompts: return this.getPromptsAssociatedResources(uri, profile);
			case SyncResource.GlobalState: return this.getGlobalStateAssociatedResources(uri, profile);
			case SyncResource.Extensions: return this.getExtensionsAssociatedResources(uri, profile);
			case SyncResource.Profiles: return this.getProfilesAssociatedResources(uri, profile);
			case SyncResource.WorkspaceState: return [];
		}
	}

	async getMachineId({ uri }: ISyncResourceHandle): Promise<string | undefined> {
		const resolved = this.resolveUri(uri);
		consoleObservableLogger.debug(`getMachineId(): resolved → ${resolved}`);
		consoleObservableLogger.debug('>>> Entering getMachineId()');
		if (!resolved) {
			return undefined;
		}
		if (resolved.remote) {
			if (resolved.ref) {
				const { content } = await this.getUserData(resolved.syncResource, resolved.ref, resolved.collection);
				if (content) {
					const syncData = this.parseSyncData(content, resolved.syncResource);
					return syncData?.machineId;
				}
			}
			return undefined;
		}

		if (resolved.location) {
			if (resolved.ref) {
				const content = await this.userDataSyncLocalStoreService.resolveResourceContent(resolved.syncResource, resolved.ref, resolved.collection, resolved.location);
				consoleObservableLogger.debug(`getMachineId(): content → ${content}`);
				if (content) {
					const syncData = this.parseSyncData(content, resolved.syncResource);
					consoleObservableLogger.debug(`getMachineId(): syncData → ${syncData}`);
					return syncData?.machineId;
				}
			}
		consoleObservableLogger.debug('<<< Exiting getMachineId()');
			return undefined;
		}

		return getServiceMachineId(this.environmentService, this.fileService, this.storageService);
	}

	async resolveContent(uri: URI): Promise<string | null> {
		const resolved = this.resolveUri(uri);
		consoleObservableLogger.debug(`resolveContent(uri=${uri}): resolved → ${resolved}`);
		if (!resolved) {
			consoleObservableLogger.debug(`>>> Entering resolveContent(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting resolveContent(uri=${uri})`);
			return null;
		}

		if (resolved.node === UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE) {
			return null;
		}

		if (resolved.ref) {
			const content = await this.getContentFromStore(resolved.remote, resolved.syncResource, resolved.collection, resolved.ref, resolved.location);
			consoleObservableLogger.debug(`resolveContent(uri=${uri}): content → ${content}`);
			if (resolved.node && content) {
				return this.resolveNodeContent(resolved.syncResource, content, resolved.node);
			}
			return content;
		}

		if (!resolved.remote && !resolved.node) {
			return this.resolveLatestContent(resolved.syncResource, resolved.profile);
		}

		return null;
	}

	private async getContentFromStore(remote: boolean, syncResource: SyncResource, collection: string | undefined, ref: string, location?: URI): Promise<string | null> {
		if (remote) {
			consoleObservableLogger.debug(`>>> Entering getContentFromStore(remote=${remote},syncResource=${syncResource},collection=${collection},ref=${ref},location=${location})`);
			consoleObservableLogger.debug(`<<< Exiting getContentFromStore(remote=${remote},syncResource=${syncResource},collection=${collection},ref=${ref},location=${location})`);
			const { content } = await this.getUserData(syncResource, ref, collection);
			return content;
		}
		return this.userDataSyncLocalStoreService.resolveResourceContent(syncResource, ref, collection, location);
	}

	private resolveNodeContent(syncResource: SyncResource, content: string, node: string): string | null {
		const syncData = this.parseSyncData(content, syncResource);
		switch (syncResource) {
			case SyncResource.Settings: return this.resolveSettingsNodeContent(syncData, node);
			case SyncResource.Keybindings: return this.resolveKeybindingsNodeContent(syncData, node);
			case SyncResource.Tasks: return this.resolveTasksNodeContent(syncData, node);
			case SyncResource.Mcp: return this.resolveMcpNodeContent(syncData, node);
			case SyncResource.Snippets: return this.resolveSnippetsNodeContent(syncData, node);
			case SyncResource.Prompts: return this.resolvePromptsNodeContent(syncData, node);
			case SyncResource.GlobalState: return this.resolveGlobalStateNodeContent(syncData, node);
			case SyncResource.Extensions: return this.resolveExtensionsNodeContent(syncData, node);
			case SyncResource.Profiles: return this.resolveProfileNodeContent(syncData, node);
			case SyncResource.WorkspaceState: return null;
			consoleObservableLogger.debug(`<<< Exiting resolveNodeContent(syncResource=${syncResource},content=${content},node=${node})`);
		}
	}

	private async resolveLatestContent(syncResource: SyncResource, profileId: string): Promise<string | null> {
		const profile = this.userDataProfilesService.profiles.find(p => p.id === profileId);
		consoleObservableLogger.debug(`resolveLatestContent(syncResource=${syncResource},profileId=${profileId}): profile → ${profile}`);
		if (!profile) {
			consoleObservableLogger.debug(`>>> Entering resolveLatestContent(syncResource=${syncResource},profileId=${profileId})`);
			consoleObservableLogger.debug(`<<< Exiting resolveLatestContent(syncResource=${syncResource},profileId=${profileId})`);
			return null;
		}
		switch (syncResource) {
			case SyncResource.GlobalState: return this.resolveLatestGlobalStateContent(profile);
			case SyncResource.Extensions: return this.resolveLatestExtensionsContent(profile);
			case SyncResource.Profiles: return this.resolveLatestProfilesContent(profile);
			case SyncResource.Settings: return null;
			case SyncResource.Keybindings: return null;
			case SyncResource.Tasks: return null;
			case SyncResource.Mcp: return null;
			case SyncResource.Snippets: return null;
			case SyncResource.Prompts: return null;
			case SyncResource.WorkspaceState: return null;
		}
	}

	private getSettingsAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getSettingsAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'settings.json');
		consoleObservableLogger.debug(`getSettingsAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		const comparableResource = profile ? profile.settingsResource : this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
		consoleObservableLogger.debug(`getSettingsAssociatedResources(uri=${uri},profile=${profile}): comparableResource → ${comparableResource}`);
		consoleObservableLogger.debug(`<<< Exiting getSettingsAssociatedResources(uri=${uri},profile=${profile})`);
		return [{ resource, comparableResource }];
	}

	private resolveSettingsNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'settings.json':
				return parseSettingsSyncContent(syncData.content).settings;
		}
		return null;
	}

	private getKeybindingsAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getKeybindingsAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'keybindings.json');
		consoleObservableLogger.debug(`getKeybindingsAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		const comparableResource = profile ? profile.keybindingsResource : this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
		consoleObservableLogger.debug(`getKeybindingsAssociatedResources(uri=${uri},profile=${profile}): comparableResource → ${comparableResource}`);
		consoleObservableLogger.debug(`<<< Exiting getKeybindingsAssociatedResources(uri=${uri},profile=${profile})`);
		return [{ resource, comparableResource }];
	}

	private resolveKeybindingsNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'keybindings.json':
				return getKeybindingsContentFromSyncContent(syncData.content, !!this.configurationService.getValue(CONFIG_SYNC_KEYBINDINGS_PER_PLATFORM), this.logService);
		}
		return null;
	}

	private getTasksAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getTasksAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'tasks.json');
		consoleObservableLogger.debug(`getTasksAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		const comparableResource = profile ? profile.tasksResource : this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
		consoleObservableLogger.debug(`getTasksAssociatedResources(uri=${uri},profile=${profile}): comparableResource → ${comparableResource}`);
		consoleObservableLogger.debug(`<<< Exiting getTasksAssociatedResources(uri=${uri},profile=${profile})`);
		return [{ resource, comparableResource }];
	}

	private resolveTasksNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'tasks.json':
				return getTasksContentFromSyncContent(syncData.content, this.logService);
		}
		return null;
	}

	private async getSnippetsAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): Promise<{ resource: URI; comparableResource: URI }[]> {
		const content = await this.resolveContent(uri);
		consoleObservableLogger.debug(`getSnippetsAssociatedResources(uri=${uri},profile=${profile}): content → ${content}`);
		if (content) {
			consoleObservableLogger.debug(`>>> Entering getSnippetsAssociatedResources(uri=${uri},profile=${profile})`);
			const syncData = this.parseSyncData(content, SyncResource.Snippets);
			if (syncData) {
				consoleObservableLogger.debug(`getSnippetsAssociatedResources(uri=${uri},profile=${profile}): syncData → ${syncData}`);
				const snippets = parseSnippets(syncData);
				consoleObservableLogger.debug(`getSnippetsAssociatedResources(uri=${uri},profile=${profile}): snippets → ${snippets}`);
				const result = [];
				consoleObservableLogger.debug(`getSnippetsAssociatedResources(uri=${uri},profile=${profile}): result → ${result}`);
				for (const snippet of Object.keys(snippets)) {
					const resource = this.extUri.joinPath(uri, snippet);
					consoleObservableLogger.debug(`getSnippetsAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
					const comparableResource = profile ? this.extUri.joinPath(profile.snippetsHome, snippet) : this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
					result.push({ resource, comparableResource });
					consoleObservableLogger.debug(`getSnippetsAssociatedResources(uri=${uri},profile=${profile}): comparableResource → ${comparableResource}`);
				}
				return result;
			}
		}
		return [];
	}

	private resolveSnippetsNodeContent(syncData: ISyncData, node: string): string | null {
		consoleObservableLogger.debug(`>>> Entering resolveSnippetsNodeContent(syncData=${syncData},node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting resolveSnippetsNodeContent(syncData=${syncData},node=${node})`);
		return parseSnippets(syncData)[node] || null;
	}

	private async getPromptsAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): Promise<{ resource: URI; comparableResource: URI }[]> {
		const content = await this.resolveContent(uri);
		consoleObservableLogger.debug(`getPromptsAssociatedResources(uri=${uri},profile=${profile}): content → ${content}`);
		if (content) {
			consoleObservableLogger.debug(`>>> Entering getPromptsAssociatedResources(uri=${uri},profile=${profile})`);
			const syncData = this.parseSyncData(content, SyncResource.Prompts);
			if (syncData) {
				consoleObservableLogger.debug(`getPromptsAssociatedResources(uri=${uri},profile=${profile}): syncData → ${syncData}`);
				const prompts = parsePrompts(syncData);
				consoleObservableLogger.debug(`getPromptsAssociatedResources(uri=${uri},profile=${profile}): prompts → ${prompts}`);
				const result = [];
				consoleObservableLogger.debug(`getPromptsAssociatedResources(uri=${uri},profile=${profile}): result → ${result}`);
				for (const prompt of Object.keys(prompts)) {
					const resource = this.extUri.joinPath(uri, prompt);
					consoleObservableLogger.debug(`getPromptsAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
					const comparableResource = (profile)
						? this.extUri.joinPath(profile.promptsHome, prompt)
						: this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
					result.push({ resource, comparableResource });
				}
				return result;
			consoleObservableLogger.debug(`<<< Exiting getPromptsAssociatedResources(uri=${uri},profile=${profile})`);
			}
		}
		return [];
	}

	private resolvePromptsNodeContent(syncData: ISyncData, node: string): string | null {
		consoleObservableLogger.debug(`>>> Entering resolvePromptsNodeContent(syncData=${syncData},node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting resolvePromptsNodeContent(syncData=${syncData},node=${node})`);
		return parsePrompts(syncData)[node] || null;
	}

	private getExtensionsAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getExtensionsAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'extensions.json');
		consoleObservableLogger.debug(`getExtensionsAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		const comparableResource = profile
			? this.toUri({
				remote: false,
				syncResource: SyncResource.Extensions,
				profile: profile.id,
				location: undefined,
				collection: undefined,
				ref: undefined,
				node: undefined,
			})
			: this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
		consoleObservableLogger.debug(`<<< Exiting getExtensionsAssociatedResources(uri=${uri},profile=${profile})`);
		return [{ resource, comparableResource }];
	}

	private resolveExtensionsNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'extensions.json':
				return stringifyExtensions(parseExtensions(syncData), true);
		}
		return null;
	}

	private async resolveLatestExtensionsContent(profile: IUserDataProfile): Promise<string | null> {
		consoleObservableLogger.debug(`>>> Entering resolveLatestExtensionsContent(profile=${profile})`);
		const { localExtensions } = await this.instantiationService.createInstance(LocalExtensionsProvider).getLocalExtensions(profile);
		consoleObservableLogger.debug(`<<< Exiting resolveLatestExtensionsContent(profile=${profile})`);
		return stringifyExtensions(localExtensions, true);
	}

	private getGlobalStateAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getGlobalStateAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'globalState.json');
		consoleObservableLogger.debug(`getGlobalStateAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		const comparableResource = profile
			? this.toUri({
				remote: false,
				syncResource: SyncResource.GlobalState,
				profile: profile.id,
				location: undefined,
				collection: undefined,
				ref: undefined,
				node: undefined,
			})
			: this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
		consoleObservableLogger.debug(`<<< Exiting getGlobalStateAssociatedResources(uri=${uri},profile=${profile})`);
		return [{ resource, comparableResource }];
	}

	private resolveGlobalStateNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'globalState.json':
				return stringifyGlobalState(JSON.parse(syncData.content), true);
		}
		return null;
	}

	private async resolveLatestGlobalStateContent(profile: IUserDataProfile): Promise<string | null> {
		consoleObservableLogger.debug(`>>> Entering resolveLatestGlobalStateContent(profile=${profile})`);
		const localGlobalState = await this.instantiationService.createInstance(LocalGlobalStateProvider).getLocalGlobalState(profile);
		consoleObservableLogger.debug(`resolveLatestGlobalStateContent(profile=${profile}): localGlobalState → ${localGlobalState}`);
		return stringifyGlobalState(localGlobalState, true);
	}

	private getProfilesAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getProfilesAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'profiles.json');
		const comparableResource = this.toUri({
			remote: false,
			syncResource: SyncResource.Profiles,
			profile: this.userDataProfilesService.defaultProfile.id,
			location: undefined,
			collection: undefined,
			ref: undefined,
			node: undefined,
		});
		consoleObservableLogger.debug(`getProfilesAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		return [{ resource, comparableResource }];
	}

	private resolveProfileNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'profiles.json':
				return toFormattedString(JSON.parse(syncData.content), {});
		}
		return null;
	}

	private async resolveLatestProfilesContent(profile: IUserDataProfile): Promise<string | null> {
		consoleObservableLogger.debug(`>>> Entering resolveLatestProfilesContent(profile=${profile})`);
		consoleObservableLogger.debug(`<<< Exiting resolveLatestProfilesContent(profile=${profile})`);
		return stringifyLocalProfiles(this.userDataProfilesService.profiles.filter(p => !p.isDefault && !p.isTransient), true);
	}

	private toUri(syncResourceUriInfo: ISyncResourceUriInfo): URI {
		const authority = syncResourceUriInfo.remote ? UserDataSyncResourceProviderService.REMOTE_BACKUP_AUTHORITY : UserDataSyncResourceProviderService.LOCAL_BACKUP_AUTHORITY;
		consoleObservableLogger.debug(`toUri(syncResourceUriInfo=${syncResourceUriInfo}): authority → ${authority}`);
		const paths = [];
		if (syncResourceUriInfo.location) {
			consoleObservableLogger.debug(`>>> Entering toUri(syncResourceUriInfo=${syncResourceUriInfo})`);
			paths.push(`scheme:${syncResourceUriInfo.location.scheme}`);
			paths.push(`authority:${syncResourceUriInfo.location.authority}`);
			consoleObservableLogger.debug(`<<< Exiting toUri(syncResourceUriInfo=${syncResourceUriInfo})`);
			paths.push(trim(syncResourceUriInfo.location.path, '/'));
		}
		paths.push(`syncResource:${syncResourceUriInfo.syncResource}`);
		paths.push(`profile:${syncResourceUriInfo.profile}`);
		if (syncResourceUriInfo.collection) {
			paths.push(`collection:${syncResourceUriInfo.collection}`);
		}
		if (syncResourceUriInfo.ref) {
			paths.push(`ref:${syncResourceUriInfo.ref}`);
		}
		if (syncResourceUriInfo.node) {
			paths.push(syncResourceUriInfo.node);
		}
		return this.extUri.joinPath(URI.from({ scheme: USER_DATA_SYNC_SCHEME, authority, path: `/`, query: syncResourceUriInfo.location?.query, fragment: syncResourceUriInfo.location?.fragment }), ...paths);
	}

	private resolveUri(uri: URI): ISyncResourceUriInfo | undefined {
		if (uri.scheme !== USER_DATA_SYNC_SCHEME) {
			consoleObservableLogger.debug(`>>> Entering resolveUri(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting resolveUri(uri=${uri})`);
			return undefined;
		}
		const paths: string[] = [];
		while (uri.path !== '/') {
			paths.unshift(this.extUri.basename(uri));
			uri = this.extUri.dirname(uri);
		}
		if (paths.length < 2) {
			return undefined;
		}
		const remote = uri.authority === UserDataSyncResourceProviderService.REMOTE_BACKUP_AUTHORITY;
		consoleObservableLogger.debug(`resolveUri(uri=${uri}): uri → ${uri}`);
		consoleObservableLogger.debug(`resolveUri(uri=${uri}): remote → ${remote}`);
		let scheme: string | undefined;
		let authority: string | undefined;
		const locationPaths: string[] = [];
		let syncResource: SyncResource | undefined;
		let profile: string | undefined;
		let collection: string | undefined;
		let ref: string | undefined;
		let node: string | undefined;
		while (paths.length) {
			const path = paths.shift()!;
			consoleObservableLogger.debug(`resolveUri(uri=${uri}): path → ${path}`);
			if (path.startsWith('scheme:')) {
				scheme = path.substring('scheme:'.length);
			} else if (path.startsWith('authority:')) {
				authority = path.substring('authority:'.length);
			} else if (path.startsWith('syncResource:')) {
				syncResource = path.substring('syncResource:'.length) as SyncResource;
			} else if (path.startsWith('profile:')) {
				profile = path.substring('profile:'.length);
			} else if (path.startsWith('collection:')) {
				collection = path.substring('collection:'.length);
			} else if (path.startsWith('ref:')) {
				ref = path.substring('ref:'.length);
			} else if (!syncResource) {
				locationPaths.push(path);
			} else {
				node = path;
			}
		}
		return {
			remote,
			syncResource: syncResource!,
			profile: profile!,
			collection,
			ref,
			node,
			location: scheme && authority !== undefined ? this.extUri.joinPath(URI.from({ scheme, authority, query: uri.query, fragment: uri.fragment, path: '/' }), ...locationPaths) : undefined
		};
	}

	private parseSyncData(content: string, syncResource: SyncResource): ISyncData {
		try {
			const syncData: ISyncData = JSON.parse(content);
			if (isSyncData(syncData)) {
				consoleObservableLogger.debug(`>>> Entering parseSyncData(content=${content},syncResource=${syncResource})`);
				consoleObservableLogger.error(`Exception in parseSyncData(content=${content},syncResource=${syncResource}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting parseSyncData(content=${content},syncResource=${syncResource})`);
				return syncData;
			}
		} catch (error) {
			this.logService.error(error);
		}
		throw new UserDataSyncError(localize('incompatible sync data', "Cannot parse sync data as it is not compatible with the current version."), UserDataSyncErrorCode.IncompatibleRemoteContent, syncResource);
	}

	private async getUserData(syncResource: SyncResource, ref: string, collection?: string): Promise<IUserData> {
		consoleObservableLogger.debug(`>>> Entering getUserData(syncResource=${syncResource},ref=${ref},collection=${collection})`);
		const content = await this.userDataSyncStoreService.resolveResourceContent(syncResource, ref, collection);
		consoleObservableLogger.debug(`getUserData(syncResource=${syncResource},ref=${ref},collection=${collection}): content → ${content}`);
		return { ref, content };
	}

	private getMcpAssociatedResources(uri: URI, profile: IUserDataProfile | undefined): { resource: URI; comparableResource: URI }[] {
		consoleObservableLogger.debug(`>>> Entering getMcpAssociatedResources(uri=${uri},profile=${profile})`);
		const resource = this.extUri.joinPath(uri, 'mcp.json');
		consoleObservableLogger.debug(`getMcpAssociatedResources(uri=${uri},profile=${profile}): resource → ${resource}`);
		const comparableResource = profile ? profile.mcpResource : this.extUri.joinPath(uri, UserDataSyncResourceProviderService.NOT_EXISTING_RESOURCE);
		consoleObservableLogger.debug(`getMcpAssociatedResources(uri=${uri},profile=${profile}): comparableResource → ${comparableResource}`);
		consoleObservableLogger.debug(`<<< Exiting getMcpAssociatedResources(uri=${uri},profile=${profile})`);
		return [{ resource, comparableResource }];
	}

	private resolveMcpNodeContent(syncData: ISyncData, node: string): string | null {
		switch (node) {
			case 'mcp.json':
				return getMcpContentFromSyncContent(syncData.content, this.logService);
		}
		return null;
	}

}
