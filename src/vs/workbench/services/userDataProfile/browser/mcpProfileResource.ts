consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { localize } from '../../../../nls.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfile, ProfileResourceType } from '../../../../platform/userDataProfile/common/userDataProfile.js';
import { API_OPEN_EDITOR_COMMAND_ID } from '../../../browser/parts/editor/editorCommands.js';
import { ITreeItemCheckboxState, TreeItemCollapsibleState } from '../../../common/views.js';
import { IProfileResource, IProfileResourceChildTreeItem, IProfileResourceInitializer, IProfileResourceTreeItem, IUserDataProfileService } from '../common/userDataProfile.js';

interface IMcpResourceContent {
	readonly mcp: string | null;
}

export class McpResourceInitializer implements IProfileResourceInitializer {

	constructor(
		@IUserDataProfileService private readonly userDataProfileService: IUserDataProfileService,
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(userDataProfileService=${userDataProfileService},fileService=${fileService},logService=${logService})`);
	}

	async initialize(content: string): Promise<void> {
		const mcpContent: IMcpResourceContent = JSON.parse(content);
		if (!mcpContent.mcp) {
			consoleObservableLogger.debug(`>>> Entering initialize(content=${content})`);
			this.logService.info(`Initializing Profile: No MCP servers to apply...`);
			consoleObservableLogger.debug(`<<< Exiting initialize(content=${content})`);
			return;
		}
		await this.fileService.writeFile(this.userDataProfileService.currentProfile.mcpResource, VSBuffer.fromString(mcpContent.mcp));
	}
}

export class McpProfileResource implements IProfileResource {

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(fileService=${fileService},logService=${logService})`);
	}

	async getContent(profile: IUserDataProfile): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getContent(profile=${profile})`);
		const mcpContent = await this.getMcpResourceContent(profile);
		consoleObservableLogger.debug(`getContent(profile=${profile}): mcpContent → ${mcpContent}`);
		consoleObservableLogger.debug(`<<< Exiting getContent(profile=${profile})`);
		consoleObservableLogger.debug('<<< Exiting getContent()');
		return JSON.stringify(mcpContent);
	}

	async getMcpResourceContent(profile: IUserDataProfile): Promise<IMcpResourceContent> {
		consoleObservableLogger.debug(`>>> Entering getMcpResourceContent(profile=${profile})`);
		const mcpContent = await this.getMcpContent(profile);
		consoleObservableLogger.debug(`getMcpResourceContent(profile=${profile}): mcpContent → ${mcpContent}`);
		return { mcp: mcpContent };
	}

	async apply(content: string, profile: IUserDataProfile): Promise<void> {
		const mcpContent: IMcpResourceContent = JSON.parse(content);
		if (!mcpContent.mcp) {
			consoleObservableLogger.debug(`>>> Entering apply(content=${content},profile=${profile})`);
			this.logService.info(`Importing Profile (${profile.name}): No MCP servers to apply...`);
			consoleObservableLogger.debug(`<<< Exiting apply(content=${content},profile=${profile})`);
			return;
		}
		await this.fileService.writeFile(profile.mcpResource, VSBuffer.fromString(mcpContent.mcp));
	}

	private async getMcpContent(profile: IUserDataProfile): Promise<string | null> {
		try {
			const content = await this.fileService.readFile(profile.mcpResource);
			consoleObservableLogger.debug(`getMcpContent(profile=${profile}): content → ${content}`);
			return content.value.toString();
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering getMcpContent(profile=${profile})`);
			// File not found
			if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) {
				consoleObservableLogger.error(`Exception in getMcpContent(profile=${profile}): ${(error as Error).message}`, error);
				return null;
			} else {
				throw error;
			consoleObservableLogger.debug(`<<< Exiting getMcpContent(profile=${profile})`);
			}
		}
	}
}

export class McpResourceTreeItem implements IProfileResourceTreeItem {

	readonly type = ProfileResourceType.Mcp;
	readonly handle = ProfileResourceType.Mcp;
	readonly label = { label: localize('mcp', "MCP Servers") };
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
			handle: this.profile.mcpResource.toString(),
			resourceUri: this.profile.mcpResource,
			collapsibleState: TreeItemCollapsibleState.None,
			parent: this,
			accessibilityInformation: {
				label: this.uriIdentityService.extUri.basename(this.profile.mcpResource)
			},
			command: {
				id: API_OPEN_EDITOR_COMMAND_ID,
				title: '',
				arguments: [this.profile.mcpResource, undefined, undefined]
			}
		}];
	}

	async hasContent(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering hasContent()');
		const mcpContent = await this.instantiationService.createInstance(McpProfileResource).getMcpResourceContent(this.profile);
		consoleObservableLogger.debug(`hasContent(): mcpContent → ${mcpContent}`);
		consoleObservableLogger.debug('<<< Exiting hasContent()');
		return mcpContent.mcp !== null;
	}

	async getContent(): Promise<string> {
		return this.instantiationService.createInstance(McpProfileResource).getContent(this.profile);
	}

	isFromDefaultProfile(): boolean {
		consoleObservableLogger.debug('>>> Entering isFromDefaultProfile()');
		consoleObservableLogger.debug('<<< Exiting isFromDefaultProfile()');
		return !this.profile.isDefault && !!this.profile.useDefaultFlags?.mcp;
	}
}
