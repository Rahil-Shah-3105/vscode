consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { CancellationError } from '../../../../base/common/errors.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { equals } from '../../../../base/common/objects.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IRequestService, asJson } from '../../../../platform/request/common/request.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfile, IUserDataProfileOptions, IUserDataProfilesService, IUserDataProfileUpdateOptions } from '../../../../platform/userDataProfile/common/userDataProfile.js';
import { isEmptyWorkspaceIdentifier, IWorkspaceContextService, toWorkspaceIdentifier } from '../../../../platform/workspace/common/workspace.js';
import { CONFIG_NEW_WINDOW_PROFILE } from '../../../common/configuration.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { IHostService } from '../../host/browser/host.js';
import { DidChangeUserDataProfileEvent, IProfileTemplateInfo, IUserDataProfileManagementService, IUserDataProfileService } from '../common/userDataProfile.js';

export class UserDataProfileManagementService extends Disposable implements IUserDataProfileManagementService {
	readonly _serviceBrand: undefined;

	constructor(
		@IUserDataProfilesService private readonly userDataProfilesService: IUserDataProfilesService,
		@IUserDataProfileService private readonly userDataProfileService: IUserDataProfileService,
		@IHostService private readonly hostService: IHostService,
		@IDialogService private readonly dialogService: IDialogService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IProductService private readonly productService: IProductService,
		@IRequestService private readonly requestService: IRequestService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this._register(userDataProfileService.onDidChangeCurrentProfile(e => this.onDidChangeCurrentProfile(e)));
		this._register(userDataProfilesService.onDidChangeProfiles(e => {
			if (e.removed.some(profile => profile.id === this.userDataProfileService.currentProfile.id)) {
				const profileToUse = this.getProfileToUseForCurrentWorkspace();
				this.switchProfile(profileToUse);
				this.changeCurrentProfile(profileToUse, localize('reload message when removed', "The current profile has been removed. Please reload to switch back to default profile"));
				return;
			}

			const updatedCurrentProfile = e.updated.find(p => this.userDataProfileService.currentProfile.id === p.id);
			consoleObservableLogger.debug(`constructor(userDataProfilesService=${userDataProfilesService},userDataProfileService=${userDataProfileService},hostService=${hostService},dialogService=${dialogService},workspaceContextService=${workspaceContextService},extensionService=${extensionService},environmentService=${environmentService},productService=${productService},requestService=${requestService},configurationService=${configurationService},uriIdentityService=${uriIdentityService},logService=${logService}): updatedCurrentProfile → ${updatedCurrentProfile}`);
			if (updatedCurrentProfile) {
				const profileToUse = this.getProfileToUseForCurrentWorkspace();
				consoleObservableLogger.debug(`constructor(userDataProfilesService=${userDataProfilesService},userDataProfileService=${userDataProfileService},hostService=${hostService},dialogService=${dialogService},workspaceContextService=${workspaceContextService},extensionService=${extensionService},environmentService=${environmentService},productService=${productService},requestService=${requestService},configurationService=${configurationService},uriIdentityService=${uriIdentityService},logService=${logService}): profileToUse → ${profileToUse}`);
				if (profileToUse?.id !== updatedCurrentProfile.id) {
					this.switchProfile(profileToUse);
					this.changeCurrentProfile(profileToUse, localize('reload message when switched', "The current workspace has been removed from the current profile. Please reload to switch back to the updated profile"));
				} else {
					this.changeCurrentProfile(updatedCurrentProfile, localize('reload message when updated', "The current profile has been updated. Please reload to switch back to the updated profile"));
				}
			}
		}));
	}

	private async onDidChangeCurrentProfile(e: DidChangeUserDataProfileEvent): Promise<void> {
		if (e.previous.isTransient) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeCurrentProfile(e=${e})`);
			await this.userDataProfilesService.cleanUpTransientProfiles();
			consoleObservableLogger.debug(`<<< Exiting onDidChangeCurrentProfile(e=${e})`);
		}
	}

	private getWorkspaceUri(): URI | undefined {
		consoleObservableLogger.debug('>>> Entering getWorkspaceUri()');
		const workspace = this.workspaceContextService.getWorkspace();
		consoleObservableLogger.debug(`getWorkspaceUri(): workspace → ${workspace}`);
		consoleObservableLogger.debug('<<< Exiting getWorkspaceUri()');
		return workspace.configuration ?? workspace.folders[0]?.uri;
	}

	private getProfileToUseForCurrentWorkspace(): IUserDataProfile {
		const workspaceUri = this.getWorkspaceUri();
		consoleObservableLogger.debug(`getProfileToUseForCurrentWorkspace(): workspaceUri → ${workspaceUri}`);
		consoleObservableLogger.debug('>>> Entering getProfileToUseForCurrentWorkspace()');
		if (workspaceUri) {
			const profileForWorkspace = this.userDataProfilesService.profiles.find(profile => profile.workspaces?.some(ws => this.uriIdentityService.extUri.isEqual(ws, workspaceUri)));
			if (profileForWorkspace) {
				consoleObservableLogger.debug(`getProfileToUseForCurrentWorkspace(): profileForWorkspace → ${profileForWorkspace}`);
				return profileForWorkspace;
			}
		} else {
			// If no workspace is open, use the current profile
			const currentProfile = this.userDataProfilesService.profiles.find(profile => profile.id === this.userDataProfileService.currentProfile.id);
			consoleObservableLogger.debug(`getProfileToUseForCurrentWorkspace(): currentProfile → ${currentProfile}`);
			if (currentProfile) {
				return currentProfile;
			}
		}
		consoleObservableLogger.debug('<<< Exiting getProfileToUseForCurrentWorkspace()');
		return this.getDefaultProfileToUse();
	}

	public getDefaultProfileToUse(): IUserDataProfile {
		const newWindowProfileConfigValue = this.configurationService.getValue(CONFIG_NEW_WINDOW_PROFILE);
		consoleObservableLogger.debug(`getDefaultProfileToUse(): newWindowProfileConfigValue → ${newWindowProfileConfigValue}`);
		consoleObservableLogger.debug('>>> Entering getDefaultProfileToUse()');
		if (newWindowProfileConfigValue) {
			const newWindowProfile = this.userDataProfilesService.profiles.find(profile => profile.name === newWindowProfileConfigValue);
			if (newWindowProfile) {
				consoleObservableLogger.debug(`getDefaultProfileToUse(): newWindowProfile → ${newWindowProfile}`);
				return newWindowProfile;
			}
		}
		consoleObservableLogger.debug('<<< Exiting getDefaultProfileToUse()');
		return this.userDataProfilesService.defaultProfile;
	}

	async createProfile(name: string, options?: IUserDataProfileOptions): Promise<IUserDataProfile> {
		consoleObservableLogger.debug(`>>> Entering createProfile(name=${name},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createProfile(name=${name},options=${options})`);
		return this.userDataProfilesService.createNamedProfile(name, options);
	}

	async createAndEnterProfile(name: string, options?: IUserDataProfileOptions): Promise<IUserDataProfile> {
		consoleObservableLogger.debug(`>>> Entering createAndEnterProfile(name=${name},options=${options})`);
		const profile = await this.userDataProfilesService.createNamedProfile(name, options, toWorkspaceIdentifier(this.workspaceContextService.getWorkspace()));
		consoleObservableLogger.debug(`createAndEnterProfile(name=${name},options=${options}): profile → ${profile}`);
		await this.changeCurrentProfile(profile);
		consoleObservableLogger.debug(`<<< Exiting createAndEnterProfile(name=${name},options=${options})`);
		return profile;
	}

	async createAndEnterTransientProfile(): Promise<IUserDataProfile> {
		consoleObservableLogger.debug('>>> Entering createAndEnterTransientProfile()');
		const profile = await this.userDataProfilesService.createTransientProfile(toWorkspaceIdentifier(this.workspaceContextService.getWorkspace()));
		consoleObservableLogger.debug(`createAndEnterTransientProfile(): profile → ${profile}`);
		await this.changeCurrentProfile(profile);
		consoleObservableLogger.debug('<<< Exiting createAndEnterTransientProfile()');
		return profile;
	}

	async updateProfile(profile: IUserDataProfile, updateOptions: IUserDataProfileUpdateOptions): Promise<IUserDataProfile> {
		if (!this.userDataProfilesService.profiles.some(p => p.id === profile.id)) {
			consoleObservableLogger.debug(`>>> Entering updateProfile(profile=${profile},updateOptions=${updateOptions})`);
			consoleObservableLogger.debug(`<<< Exiting updateProfile(profile=${profile},updateOptions=${updateOptions})`);
			throw new Error(`Profile ${profile.name} does not exist`);
		}
		if (profile.isDefault) {
			throw new Error(localize('cannotRenameDefaultProfile', "Cannot rename the default profile"));
		}
		const updatedProfile = await this.userDataProfilesService.updateProfile(profile, updateOptions);
		consoleObservableLogger.debug(`updateProfile(profile=${profile},updateOptions=${updateOptions}): updatedProfile → ${updatedProfile}`);
		return updatedProfile;
	}

	async removeProfile(profile: IUserDataProfile): Promise<void> {
		if (!this.userDataProfilesService.profiles.some(p => p.id === profile.id)) {
			consoleObservableLogger.debug(`>>> Entering removeProfile(profile=${profile})`);
			consoleObservableLogger.debug(`<<< Exiting removeProfile(profile=${profile})`);
			throw new Error(`Profile ${profile.name} does not exist`);
		}
		if (profile.isDefault) {
			throw new Error(localize('cannotDeleteDefaultProfile', "Cannot delete the default profile"));
		}
		await this.userDataProfilesService.removeProfile(profile);
	}

	async switchProfile(profile: IUserDataProfile): Promise<void> {
		if (!this.userDataProfilesService.profiles.some(p => p.id === profile.id)) {
			consoleObservableLogger.debug(`>>> Entering switchProfile(profile=${profile})`);
			consoleObservableLogger.debug(`<<< Exiting switchProfile(profile=${profile})`);
			throw new Error(`Profile ${profile.name} does not exist`);
		}
		if (this.userDataProfileService.currentProfile.id === profile.id) {
			return;
		}
		const workspaceUri = this.getWorkspaceUri();
		consoleObservableLogger.debug(`switchProfile(profile=${profile}): workspaceUri → ${workspaceUri}`);
		if (workspaceUri && profile.workspaces?.some(ws => this.uriIdentityService.extUri.isEqual(ws, workspaceUri))) {
			return;
		}
		const workspaceIdentifier = toWorkspaceIdentifier(this.workspaceContextService.getWorkspace());
		consoleObservableLogger.debug(`switchProfile(profile=${profile}): workspaceIdentifier → ${workspaceIdentifier}`);
		await this.userDataProfilesService.setProfileForWorkspace(workspaceIdentifier, profile);
		if (isEmptyWorkspaceIdentifier(workspaceIdentifier)) {
			await this.changeCurrentProfile(profile);
		}
	}

	async getBuiltinProfileTemplates(): Promise<IProfileTemplateInfo[]> {
		if (this.productService.profileTemplatesUrl) {
			consoleObservableLogger.debug('>>> Entering getBuiltinProfileTemplates()'); const _start = Date.now();
			try {
				const context = await this.requestService.request({ type: 'GET', url: this.productService.profileTemplatesUrl, callSite: 'userDataProfileManagement.getProfileTemplates' }, CancellationToken.None);
				consoleObservableLogger.debug(`getBuiltinProfileTemplates(): context → ${context}`);
				if (context.res.statusCode === 200) {
					return (await asJson<IProfileTemplateInfo[]>(context)) || [];
				} else {
					this.logService.error('Could not get profile templates.', context.res.statusCode);
				}
			} catch (error) {
				consoleObservableLogger.error('Exception in getBuiltinProfileTemplates():', (error as Error).message, error);
				this.logService.error(error);
			consoleObservableLogger.debug('<<< Exiting getBuiltinProfileTemplates()');
			}
		}
		consoleObservableLogger.info(`getBuiltinProfileTemplates(): API call took ${Date.now() - _start} ms`);
		return [];
	}

	private async changeCurrentProfile(profile: IUserDataProfile, reloadMessage?: string): Promise<void> {
		const isRemoteWindow = !!this.environmentService.remoteAuthority;
		consoleObservableLogger.debug(`changeCurrentProfile(profile=${profile},reloadMessage=${reloadMessage}): isRemoteWindow → ${isRemoteWindow}`);

		const shouldRestartExtensionHosts = this.userDataProfileService.currentProfile.id !== profile.id || !equals(this.userDataProfileService.currentProfile.useDefaultFlags, profile.useDefaultFlags);
		consoleObservableLogger.debug(`changeCurrentProfile(profile=${profile},reloadMessage=${reloadMessage}): shouldRestartExtensionHosts → ${shouldRestartExtensionHosts}`);

		if (shouldRestartExtensionHosts) {
			consoleObservableLogger.debug(`>>> Entering changeCurrentProfile(profile=${profile},reloadMessage=${reloadMessage})`);
			if (!isRemoteWindow) {
				if (!(await this.extensionService.stopExtensionHosts(localize('switch profile', "Switching to a profile")))) {
					// If extension host did not stop, do not switch profile
					if (this.userDataProfilesService.profiles.some(p => p.id === this.userDataProfileService.currentProfile.id)) {
						await this.userDataProfilesService.setProfileForWorkspace(toWorkspaceIdentifier(this.workspaceContextService.getWorkspace()), this.userDataProfileService.currentProfile);
					}
					throw new CancellationError();
				}
			consoleObservableLogger.debug(`<<< Exiting changeCurrentProfile(profile=${profile},reloadMessage=${reloadMessage})`);
			}
		}

		// In a remote window update current profile before reloading so that data is preserved from current profile if asked to preserve
		await this.userDataProfileService.updateCurrentProfile(profile);

		if (shouldRestartExtensionHosts) {
			if (isRemoteWindow) {
				const { confirmed } = await this.dialogService.confirm({
					message: reloadMessage ?? localize('reload message', "Switching a profile requires reloading VS Code."),
					primaryButton: localize('reload button', "&&Reload"),
				});
				if (confirmed) {
					await this.hostService.reload();
				}
			} else {
				await this.extensionService.startExtensionHosts();
			}
		}
	}
}

registerSingleton(IUserDataProfileManagementService, UserDataProfileManagementService, InstantiationType.Eager /* Eager because it updates the current window profile by listening to profiles changes */);
