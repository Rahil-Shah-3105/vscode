consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { ConfigurationScope, Extensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../platform/files/common/files.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IProfileResource, IProfileResourceChildTreeItem, IProfileResourceInitializer, IProfileResourceTreeItem, IUserDataProfileService } from '../common/userDataProfile.js';
import { updateIgnoredSettings } from '../../../../platform/userDataSync/common/settingsMerge.js';
import { IUserDataSyncUtilService } from '../../../../platform/userDataSync/common/userDataSync.js';
import { ITreeItemCheckboxState, TreeItemCollapsibleState } from '../../../common/views.js';
import { IUserDataProfile, ProfileResourceType } from '../../../../platform/userDataProfile/common/userDataProfile.js';
import { API_OPEN_EDITOR_COMMAND_ID } from '../../../browser/parts/editor/editorCommands.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { localize } from '../../../../nls.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';

interface ISettingsContent {
	settings: string | null;
}

export class SettingsResourceInitializer implements IProfileResourceInitializer {

	constructor(
		@IUserDataProfileService private readonly userDataProfileService: IUserDataProfileService,
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(userDataProfileService=${userDataProfileService},fileService=${fileService},logService=${logService})`);
	}

	async initialize(content: string): Promise<void> {
		const settingsContent: ISettingsContent = JSON.parse(content);
		if (settingsContent.settings === null) {
			consoleObservableLogger.debug(`>>> Entering initialize(content=${content})`);
			this.logService.info(`Initializing Profile: No settings to apply...`);
			consoleObservableLogger.debug(`<<< Exiting initialize(content=${content})`);
			return;
		}
		await this.fileService.writeFile(this.userDataProfileService.currentProfile.settingsResource, VSBuffer.fromString(settingsContent.settings));
	}
}

export class SettingsResource implements IProfileResource {

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IUserDataSyncUtilService private readonly userDataSyncUtilService: IUserDataSyncUtilService,
		@ILogService private readonly logService: ILogService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(fileService=${fileService},userDataSyncUtilService=${userDataSyncUtilService},logService=${logService})`);
	}

	async getContent(profile: IUserDataProfile): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getContent(profile=${profile})`);
		const settingsContent = await this.getSettingsContent(profile);
		consoleObservableLogger.debug(`getContent(profile=${profile}): settingsContent → ${settingsContent}`);
		consoleObservableLogger.debug(`<<< Exiting getContent(profile=${profile})`);
		consoleObservableLogger.debug('<<< Exiting getContent()');
		return JSON.stringify(settingsContent);
	}

	async getSettingsContent(profile: IUserDataProfile): Promise<ISettingsContent> {
		const localContent = await this.getLocalFileContent(profile);
		consoleObservableLogger.debug(`getSettingsContent(profile=${profile}): localContent → ${localContent}`);
		if (localContent === null) {
			consoleObservableLogger.debug(`>>> Entering getSettingsContent(profile=${profile})`);
			return { settings: null };
		} else {
			const ignoredSettings = this.getIgnoredSettings();
			consoleObservableLogger.debug(`getSettingsContent(profile=${profile}): ignoredSettings → ${ignoredSettings}`);
			const formattingOptions = await this.userDataSyncUtilService.resolveFormattingOptions(profile.settingsResource);
			consoleObservableLogger.debug(`getSettingsContent(profile=${profile}): formattingOptions → ${formattingOptions}`);
			const settings = updateIgnoredSettings(localContent || '{}', '{}', ignoredSettings, formattingOptions);
			consoleObservableLogger.debug(`getSettingsContent(profile=${profile}): settings → ${settings}`);
			return { settings };
		}
	}

	async apply(content: string, profile: IUserDataProfile): Promise<void> {
		const settingsContent: ISettingsContent = JSON.parse(content);
		if (settingsContent.settings === null) {
			consoleObservableLogger.debug(`>>> Entering apply(content=${content},profile=${profile})`);
			this.logService.info(`Importing Profile (${profile.name}): No settings to apply...`);
			return;
		}
		const localSettingsContent = await this.getLocalFileContent(profile);
		consoleObservableLogger.debug(`apply(content=${content},profile=${profile}): localSettingsContent → ${localSettingsContent}`);
		const formattingOptions = await this.userDataSyncUtilService.resolveFormattingOptions(profile.settingsResource);
		consoleObservableLogger.debug(`apply(content=${content},profile=${profile}): formattingOptions → ${formattingOptions}`);
		const contentToUpdate = updateIgnoredSettings(settingsContent.settings, localSettingsContent || '{}', this.getIgnoredSettings(), formattingOptions);
		await this.fileService.writeFile(profile.settingsResource, VSBuffer.fromString(contentToUpdate));
		consoleObservableLogger.debug(`apply(content=${content},profile=${profile}): contentToUpdate → ${contentToUpdate}`);
	}

	private getIgnoredSettings(): string[] {
		consoleObservableLogger.debug('>>> Entering getIgnoredSettings()');
		const allSettings = Registry.as<IConfigurationRegistry>(Extensions.Configuration).getConfigurationProperties();
		consoleObservableLogger.debug(`getIgnoredSettings(): allSettings → ${allSettings}`);
		const ignoredSettings = Object.keys(allSettings).filter(key => allSettings[key]?.scope === ConfigurationScope.MACHINE || allSettings[key]?.scope === ConfigurationScope.APPLICATION_MACHINE || allSettings[key]?.scope === ConfigurationScope.MACHINE_OVERRIDABLE);
		consoleObservableLogger.debug(`getIgnoredSettings(): ignoredSettings → ${ignoredSettings}`);
		return ignoredSettings;
	}

	private async getLocalFileContent(profile: IUserDataProfile): Promise<string | null> {
		try {
			const content = await this.fileService.readFile(profile.settingsResource);
			consoleObservableLogger.debug(`getLocalFileContent(profile=${profile}): content → ${content}`);
			return content.value.toString();
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering getLocalFileContent(profile=${profile})`);
			// File not found
			if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) {
				consoleObservableLogger.error(`Exception in getLocalFileContent(profile=${profile}): ${(error as Error).message}`, error);
				return null;
			} else {
				throw error;
			consoleObservableLogger.debug(`<<< Exiting getLocalFileContent(profile=${profile})`);
			}
		}
	}

}

export class SettingsResourceTreeItem implements IProfileResourceTreeItem {

	readonly type = ProfileResourceType.Settings;
	readonly handle = ProfileResourceType.Settings;
	readonly label = { label: localize('settings', "Settings") };
	readonly collapsibleState = TreeItemCollapsibleState.Expanded;
	checkbox: ITreeItemCheckboxState | undefined;

	constructor(
		private readonly profile: IUserDataProfile,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) { }

	async getChildren(): Promise<IProfileResourceChildTreeItem[]> {
		consoleObservableLogger.debug('>>> Entering getChildren()');
		consoleObservableLogger.debug('<<< Exiting getChildren()');
		return [{
			handle: this.profile.settingsResource.toString(),
			resourceUri: this.profile.settingsResource,
			collapsibleState: TreeItemCollapsibleState.None,
			parent: this,
			accessibilityInformation: {
				label: this.uriIdentityService.extUri.basename(this.profile.settingsResource)
			},
			command: {
				id: API_OPEN_EDITOR_COMMAND_ID,
				title: '',
				arguments: [this.profile.settingsResource, undefined, undefined]
			}
		}];
	}

	async hasContent(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering hasContent()');
		const settingsContent = await this.instantiationService.createInstance(SettingsResource).getSettingsContent(this.profile);
		consoleObservableLogger.debug(`hasContent(): settingsContent → ${settingsContent}`);
		consoleObservableLogger.debug('<<< Exiting hasContent()');
		return settingsContent.settings !== null;
	}

	async getContent(): Promise<string> {
		return this.instantiationService.createInstance(SettingsResource).getContent(this.profile);
	}

	isFromDefaultProfile(): boolean {
		consoleObservableLogger.debug('>>> Entering isFromDefaultProfile()');
		consoleObservableLogger.debug('<<< Exiting isFromDefaultProfile()');
		return !this.profile.isDefault && !!this.profile.useDefaultFlags?.settings;
	}

}
