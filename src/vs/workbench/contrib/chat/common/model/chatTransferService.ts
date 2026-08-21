consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IWorkspaceTrustManagementService } from '../../../../../platform/workspace/common/workspaceTrust.js';
import { areWorkspaceFoldersEmpty } from '../../../../services/workspaces/common/workspaceUtils.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { URI } from '../../../../../base/common/uri.js';

export const IChatTransferService = createDecorator<IChatTransferService>('chatTransferService');
const transferredWorkspacesKey = 'chat.transferedWorkspaces';

export interface IChatTransferService {
	readonly _serviceBrand: undefined;

	checkAndSetTransferredWorkspaceTrust(): Promise<void>;
	addWorkspaceToTransferred(workspace: URI): void;
}

export class ChatTransferService implements IChatTransferService {
	_serviceBrand: undefined;

	constructor(
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IStorageService private readonly storageService: IStorageService,
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService
	) { }

	private deleteWorkspaceFromTransferredList(workspace: URI): void {
		consoleObservableLogger.debug(`>>> Entering deleteWorkspaceFromTransferredList(workspace=${workspace})`);
		const transferredWorkspaces = this.storageService.getObject<string[]>(transferredWorkspacesKey, StorageScope.PROFILE, []);
		consoleObservableLogger.debug(`deleteWorkspaceFromTransferredList(workspace=${workspace}): transferredWorkspaces → ${transferredWorkspaces}`);
		const updatedWorkspaces = transferredWorkspaces.filter(uri => uri !== workspace.toString());
		consoleObservableLogger.debug(`deleteWorkspaceFromTransferredList(workspace=${workspace}): updatedWorkspaces → ${updatedWorkspaces}`);
		this.storageService.store(transferredWorkspacesKey, updatedWorkspaces, StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting deleteWorkspaceFromTransferredList(workspace=${workspace})`);
	}

	addWorkspaceToTransferred(workspace: URI): void {
		consoleObservableLogger.debug(`>>> Entering addWorkspaceToTransferred(workspace=${workspace})`);
		const transferredWorkspaces = this.storageService.getObject<string[]>(transferredWorkspacesKey, StorageScope.PROFILE, []);
		consoleObservableLogger.debug(`addWorkspaceToTransferred(workspace=${workspace}): transferredWorkspaces → ${transferredWorkspaces}`);
		transferredWorkspaces.push(workspace.toString());
		this.storageService.store(transferredWorkspacesKey, transferredWorkspaces, StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting addWorkspaceToTransferred(workspace=${workspace})`);
	}

	async checkAndSetTransferredWorkspaceTrust(): Promise<void> {
		const workspace = this.workspaceService.getWorkspace();
		consoleObservableLogger.debug(`checkAndSetTransferredWorkspaceTrust(): workspace → ${workspace}`);
		const currentWorkspaceUri = workspace.folders[0]?.uri;
		if (!currentWorkspaceUri) {
			consoleObservableLogger.debug('>>> Entering checkAndSetTransferredWorkspaceTrust()');
			consoleObservableLogger.debug('<<< Exiting checkAndSetTransferredWorkspaceTrust()');
			return;
		}
		if (this.isChatTransferredWorkspace(currentWorkspaceUri, this.storageService) && await areWorkspaceFoldersEmpty(workspace, this.fileService)) {
			await this.workspaceTrustManagementService.setWorkspaceTrust(true);
			this.deleteWorkspaceFromTransferredList(currentWorkspaceUri);
		}
	}

	private isChatTransferredWorkspace(workspace: URI, storageService: IStorageService): boolean {
		if (!workspace) {
			consoleObservableLogger.debug(`>>> Entering isChatTransferredWorkspace(workspace=${workspace},storageService=${storageService})`);
			consoleObservableLogger.debug(`<<< Exiting isChatTransferredWorkspace(workspace=${workspace},storageService=${storageService})`);
			return false;
		}
		const chatWorkspaceTransfer: URI[] = storageService.getObject(transferredWorkspacesKey, StorageScope.PROFILE, []);
		return chatWorkspaceTransfer.some(item => item.toString() === workspace.toString());
	}
}
