consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AddFirstParameterToFunctions } from '../../../base/common/types.js';
import { URI } from '../../../base/common/uri.js';
import { IBackupMainService } from '../../backup/electron-main/backup.js';
import { IWindowsMainService } from '../../windows/electron-main/windows.js';
import { IEnterWorkspaceResult, IRecent, IRecentlyOpened, IWorkspaceFolderCreationData, IWorkspacesService } from '../common/workspaces.js';
import { IWorkspaceIdentifier } from '../../workspace/common/workspace.js';
import { IWorkspacesHistoryMainService } from './workspacesHistoryMainService.js';
import { IWorkspacesManagementMainService } from './workspacesManagementMainService.js';
import { IWorkspaceBackupInfo, IFolderBackupInfo } from '../../backup/common/backup.js';
import { Event } from '../../../base/common/event.js';

export class WorkspacesMainService implements AddFirstParameterToFunctions<IWorkspacesService, Promise<unknown> /* only methods, not events */, number /* window ID */> {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IWorkspacesManagementMainService private readonly workspacesManagementMainService: IWorkspacesManagementMainService,
		@IWindowsMainService private readonly windowsMainService: IWindowsMainService,
		@IWorkspacesHistoryMainService private readonly workspacesHistoryMainService: IWorkspacesHistoryMainService,
		@IBackupMainService private readonly backupMainService: IBackupMainService
	) {
		this.onDidChangeRecentlyOpened = this.workspacesHistoryMainService.onDidChangeRecentlyOpened;
	}

	//#region Workspace Management

	async enterWorkspace(windowId: number, path: URI): Promise<IEnterWorkspaceResult | undefined> {
		const window = this.windowsMainService.getWindowById(windowId);
		consoleObservableLogger.debug(`enterWorkspace(windowId=${windowId},path=${path}): window → ${window}`);
		if (window) {
			consoleObservableLogger.debug(`>>> Entering enterWorkspace(windowId=${windowId},path=${path})`);
		consoleObservableLogger.debug(`<<< Exiting enterWorkspace(windowId=${windowId},path=${path})`);
			return this.workspacesManagementMainService.enterWorkspace(window, this.windowsMainService.getWindows(), path);
		}

		return undefined;
	}

	createUntitledWorkspace(windowId: number, folders?: IWorkspaceFolderCreationData[], remoteAuthority?: string): Promise<IWorkspaceIdentifier> {
		consoleObservableLogger.debug(`>>> Entering createUntitledWorkspace(windowId=${windowId},folders=${folders},remoteAuthority=${remoteAuthority})`);
		consoleObservableLogger.debug(`<<< Exiting createUntitledWorkspace(windowId=${windowId},folders=${folders},remoteAuthority=${remoteAuthority})`);
		return this.workspacesManagementMainService.createUntitledWorkspace(folders, remoteAuthority);
	}

	deleteUntitledWorkspace(windowId: number, workspace: IWorkspaceIdentifier): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering deleteUntitledWorkspace(windowId=${windowId},workspace=${workspace})`);
		consoleObservableLogger.debug(`<<< Exiting deleteUntitledWorkspace(windowId=${windowId},workspace=${workspace})`);
		return this.workspacesManagementMainService.deleteUntitledWorkspace(workspace);
	}

	getWorkspaceIdentifier(windowId: number, workspacePath: URI): Promise<IWorkspaceIdentifier> {
		consoleObservableLogger.debug(`>>> Entering getWorkspaceIdentifier(windowId=${windowId},workspacePath=${workspacePath})`);
		consoleObservableLogger.debug(`<<< Exiting getWorkspaceIdentifier(windowId=${windowId},workspacePath=${workspacePath})`);
		return this.workspacesManagementMainService.getWorkspaceIdentifier(workspacePath);
	}

	//#endregion

	//#region Workspaces History

	readonly onDidChangeRecentlyOpened: Event<void>;

	getRecentlyOpened(windowId: number): Promise<IRecentlyOpened> {
		consoleObservableLogger.debug(`>>> Entering getRecentlyOpened(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting getRecentlyOpened(windowId=${windowId})`);
		return this.workspacesHistoryMainService.getRecentlyOpened();
	}

	addRecentlyOpened(windowId: number, recents: IRecent[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering addRecentlyOpened(windowId=${windowId},recents=${recents})`);
		consoleObservableLogger.debug(`<<< Exiting addRecentlyOpened(windowId=${windowId},recents=${recents})`);
		return this.workspacesHistoryMainService.addRecentlyOpened(recents);
	}

	removeRecentlyOpened(windowId: number, paths: URI[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering removeRecentlyOpened(windowId=${windowId},paths=${paths})`);
		consoleObservableLogger.debug(`<<< Exiting removeRecentlyOpened(windowId=${windowId},paths=${paths})`);
		return this.workspacesHistoryMainService.removeRecentlyOpened(paths);
	}

	clearRecentlyOpened(windowId: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering clearRecentlyOpened(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting clearRecentlyOpened(windowId=${windowId})`);
		return this.workspacesHistoryMainService.clearRecentlyOpened();
	}

	//#endregion


	//#region Dirty Workspaces

	async getDirtyWorkspaces(): Promise<Array<IWorkspaceBackupInfo | IFolderBackupInfo>> {
		consoleObservableLogger.debug('>>> Entering getDirtyWorkspaces()');
		consoleObservableLogger.debug('<<< Exiting getDirtyWorkspaces()');
		return this.backupMainService.getDirtyWorkspaces();
	}

	//#endregion
}
