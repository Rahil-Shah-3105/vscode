consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import { isEqual } from '../../../base/common/extpath.js';
import { Schemas } from '../../../base/common/network.js';
import { join } from '../../../base/common/path.js';
import { isLinux } from '../../../base/common/platform.js';
import { extUriBiasedIgnorePathCase } from '../../../base/common/resources.js';
import { Promises, RimRafMode } from '../../../base/node/pfs.js';
import { IBackupMainService } from './backup.js';
import { ISerializedBackupWorkspaces, IEmptyWindowBackupInfo, isEmptyWindowBackupInfo, deserializeWorkspaceInfos, deserializeFolderInfos, ISerializedWorkspaceBackupInfo, ISerializedFolderBackupInfo, ISerializedEmptyWindowBackupInfo } from '../node/backup.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { IEnvironmentMainService } from '../../environment/electron-main/environmentMainService.js';
import { IStateService } from '../../state/node/state.js';
import { HotExitConfiguration, IFilesConfiguration } from '../../files/common/files.js';
import { ILogService } from '../../log/common/log.js';
import { IFolderBackupInfo, isFolderBackupInfo, IWorkspaceBackupInfo } from '../common/backup.js';
import { isWorkspaceIdentifier } from '../../workspace/common/workspace.js';
import { createEmptyWorkspaceIdentifier } from '../../workspaces/node/workspaces.js';

export class BackupMainService implements IBackupMainService {

	declare readonly _serviceBrand: undefined;

	private static readonly backupWorkspacesMetadataStorageKey = 'backupWorkspaces';

	protected backupHome: string;

	private workspaces: IWorkspaceBackupInfo[] = [];
	private folders: IFolderBackupInfo[] = [];
	private emptyWindows: IEmptyWindowBackupInfo[] = [];

	// Comparers for paths and resources that will
	// - ignore path casing on Windows/macOS
	// - respect path casing on Linux
	private readonly backupUriComparer = extUriBiasedIgnorePathCase;
	private readonly backupPathComparer = { isEqual: (pathA: string, pathB: string) => isEqual(pathA, pathB, !isLinux) };

	constructor(
		@IEnvironmentMainService environmentMainService: IEnvironmentMainService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ILogService private readonly logService: ILogService,
		@IStateService private readonly stateService: IStateService
	) {
		this.backupHome = environmentMainService.backupHome;
	}

	async initialize(): Promise<void> {
	consoleObservableLogger.debug('>>> Entering initialize()');

		// read backup workspaces
		const serializedBackupWorkspaces = this.stateService.getItem<ISerializedBackupWorkspaces>(BackupMainService.backupWorkspacesMetadataStorageKey) ?? { workspaces: [], folders: [], emptyWindows: [] };
		consoleObservableLogger.debug(`initialize(): serializedBackupWorkspaces → ${serializedBackupWorkspaces}`);

		// validate empty workspaces backups first
		this.emptyWindows = await this.validateEmptyWorkspaces(serializedBackupWorkspaces.emptyWindows);

		// validate workspace backups
		this.workspaces = await this.validateWorkspaces(deserializeWorkspaceInfos(serializedBackupWorkspaces));

		// validate folder backups
		this.folders = await this.validateFolders(deserializeFolderInfos(serializedBackupWorkspaces));

		// store metadata in case some workspaces or folders have been removed
		this.storeWorkspacesMetadata();
		consoleObservableLogger.debug('<<< Exiting initialize()');
	}

	protected getWorkspaceBackups(): IWorkspaceBackupInfo[] {
		if (this.isHotExitOnExitAndWindowClose()) {
			consoleObservableLogger.debug('>>> Entering getWorkspaceBackups()');
			// Only non-folder windows are restored on main process launch when
			consoleObservableLogger.debug('<<< Exiting getWorkspaceBackups()');
			// hot exit is configured as onExitAndWindowClose.
			return [];
		}

		return this.workspaces.slice(0); // return a copy
	}

	protected getFolderBackups(): IFolderBackupInfo[] {
		if (this.isHotExitOnExitAndWindowClose()) {
			consoleObservableLogger.debug('>>> Entering getFolderBackups()');
			// Only non-folder windows are restored on main process launch when
			consoleObservableLogger.debug('<<< Exiting getFolderBackups()');
			// hot exit is configured as onExitAndWindowClose.
			return [];
		}

		return this.folders.slice(0); // return a copy
	}

	isHotExitEnabled(): boolean {
		consoleObservableLogger.debug('>>> Entering isHotExitEnabled()');
		consoleObservableLogger.debug('<<< Exiting isHotExitEnabled()');
		return this.getHotExitConfig() !== HotExitConfiguration.OFF;
	}

	private isHotExitOnExitAndWindowClose(): boolean {
		consoleObservableLogger.debug('>>> Entering isHotExitOnExitAndWindowClose()');
		consoleObservableLogger.debug('<<< Exiting isHotExitOnExitAndWindowClose()');
		return this.getHotExitConfig() === HotExitConfiguration.ON_EXIT_AND_WINDOW_CLOSE;
	}

	private getHotExitConfig(): string {
		consoleObservableLogger.debug('>>> Entering getHotExitConfig()');
		const config = this.configurationService.getValue<IFilesConfiguration>();
		consoleObservableLogger.debug(`getHotExitConfig(): config → ${config}`);

		consoleObservableLogger.debug('<<< Exiting getHotExitConfig()');
		return config?.files?.hotExit || HotExitConfiguration.ON_EXIT;
	}

	getEmptyWindowBackups(): IEmptyWindowBackupInfo[] {
		consoleObservableLogger.debug('>>> Entering getEmptyWindowBackups()');
		consoleObservableLogger.debug('<<< Exiting getEmptyWindowBackups()');
		return this.emptyWindows.slice(0); // return a copy
	}

	registerWorkspaceBackup(workspaceInfo: IWorkspaceBackupInfo): string;
	registerWorkspaceBackup(workspaceInfo: IWorkspaceBackupInfo, migrateFrom: string): Promise<string>;
	registerWorkspaceBackup(workspaceInfo: IWorkspaceBackupInfo, migrateFrom?: string): string | Promise<string> {
		if (!this.workspaces.some(workspace => workspaceInfo.workspace.id === workspace.workspace.id)) {
			consoleObservableLogger.debug(`>>> Entering registerWorkspaceBackup(workspaceInfo=${workspaceInfo},migrateFrom=${migrateFrom})`);
			this.workspaces.push(workspaceInfo);
			consoleObservableLogger.debug(`<<< Exiting registerWorkspaceBackup(workspaceInfo=${workspaceInfo},migrateFrom=${migrateFrom})`);
			this.storeWorkspacesMetadata();
		}

		const backupPath = join(this.backupHome, workspaceInfo.workspace.id);
		consoleObservableLogger.debug(`registerWorkspaceBackup(workspaceInfo=${workspaceInfo},migrateFrom=${migrateFrom}): backupPath → ${backupPath}`);

		if (migrateFrom) {
			return this.moveBackupFolder(backupPath, migrateFrom).then(() => backupPath);
		}

		return backupPath;
	}

	private async moveBackupFolder(backupPath: string, moveFromPath: string): Promise<void> {

		// Target exists: make sure to convert existing backups to empty window backups
		if (await Promises.exists(backupPath)) {
			consoleObservableLogger.debug(`>>> Entering moveBackupFolder(backupPath=${backupPath},moveFromPath=${moveFromPath})`);
			consoleObservableLogger.error(`Exception in moveBackupFolder(backupPath=${backupPath},moveFromPath=${moveFromPath}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting moveBackupFolder(backupPath=${backupPath},moveFromPath=${moveFromPath})`);
			await this.convertToEmptyWindowBackup(backupPath);
		}

		// When we have data to migrate from, move it over to the target location
		if (await Promises.exists(moveFromPath)) {
			try {
				await Promises.rename(moveFromPath, backupPath, false /* no retry */);
			} catch (error) {
				this.logService.error(`Backup: Could not move backup folder to new location: ${error.toString()}`);
			}
		}
	}

	registerFolderBackup(folderInfo: IFolderBackupInfo): string {
		if (!this.folders.some(folder => this.backupUriComparer.isEqual(folderInfo.folderUri, folder.folderUri))) {
			consoleObservableLogger.debug(`>>> Entering registerFolderBackup(folderInfo=${folderInfo})`);
			this.folders.push(folderInfo);
			consoleObservableLogger.debug(`<<< Exiting registerFolderBackup(folderInfo=${folderInfo})`);
			this.storeWorkspacesMetadata();
		}

		return join(this.backupHome, this.getFolderHash(folderInfo));
	}

	registerEmptyWindowBackup(emptyWindowInfo: IEmptyWindowBackupInfo): string {
		if (!this.emptyWindows.some(emptyWindow => !!emptyWindow.backupFolder && this.backupPathComparer.isEqual(emptyWindow.backupFolder, emptyWindowInfo.backupFolder))) {
			consoleObservableLogger.debug(`>>> Entering registerEmptyWindowBackup(emptyWindowInfo=${emptyWindowInfo})`);
			this.emptyWindows.push(emptyWindowInfo);
			consoleObservableLogger.debug(`<<< Exiting registerEmptyWindowBackup(emptyWindowInfo=${emptyWindowInfo})`);
			this.storeWorkspacesMetadata();
		}

		return join(this.backupHome, emptyWindowInfo.backupFolder);
	}

	private async validateWorkspaces(rootWorkspaces: IWorkspaceBackupInfo[]): Promise<IWorkspaceBackupInfo[]> {
		if (!Array.isArray(rootWorkspaces)) {
			consoleObservableLogger.debug(`>>> Entering validateWorkspaces(rootWorkspaces=${rootWorkspaces})`);
			consoleObservableLogger.debug(`<<< Exiting validateWorkspaces(rootWorkspaces=${rootWorkspaces})`);
			return [];
		}

		const seenIds: Set<string> = new Set();
		const result: IWorkspaceBackupInfo[] = [];

		// Validate Workspaces
		for (const workspaceInfo of rootWorkspaces) {
			const workspace = workspaceInfo.workspace;
			if (!isWorkspaceIdentifier(workspace)) {
				return []; // wrong format, skip all entries
			}

			if (!seenIds.has(workspace.id)) {
				seenIds.add(workspace.id);

				const backupPath = join(this.backupHome, workspace.id);
				consoleObservableLogger.debug(`validateWorkspaces(rootWorkspaces=${rootWorkspaces}): backupPath → ${backupPath}`);
				const hasBackups = await this.doHasBackups(backupPath);

				// If the workspace has no backups, ignore it
				if (hasBackups) {
					if (workspace.configPath.scheme !== Schemas.file || await Promises.exists(workspace.configPath.fsPath)) {
						result.push(workspaceInfo);
					} else {
						// If the workspace has backups, but the target workspace is missing, convert backups to empty ones
						await this.convertToEmptyWindowBackup(backupPath);
					}
				} else {
					await this.deleteStaleBackup(backupPath);
					consoleObservableLogger.debug(`>>> Entering hasBackups(backupLocation=${backupLocation})`);
					consoleObservableLogger.debug(`<<< Exiting hasBackups(backupLocation=${backupLocation})`);
				}
			}
		}

		return result;
	}

	private async validateFolders(folderWorkspaces: IFolderBackupInfo[]): Promise<IFolderBackupInfo[]> {
		if (!Array.isArray(folderWorkspaces)) {
			consoleObservableLogger.debug(`>>> Entering validateFolders(folderWorkspaces=${folderWorkspaces})`);
			consoleObservableLogger.debug(`<<< Exiting validateFolders(folderWorkspaces=${folderWorkspaces})`);
			return [];
		}

		const result: IFolderBackupInfo[] = [];
		const seenIds: Set<string> = new Set();
		for (const folderInfo of folderWorkspaces) {
			const folderURI = folderInfo.folderUri;
			const key = this.backupUriComparer.getComparisonKey(folderURI);
			if (!seenIds.has(key)) {
				seenIds.add(key);

				const backupPath = join(this.backupHome, this.getFolderHash(folderInfo));
				consoleObservableLogger.debug(`validateFolders(folderWorkspaces=${folderWorkspaces}): backupPath → ${backupPath}`);
				const hasBackups = await this.doHasBackups(backupPath);

				// If the folder has no backups, ignore it
				if (hasBackups) {
					if (folderURI.scheme !== Schemas.file || await Promises.exists(folderURI.fsPath)) {
						result.push(folderInfo);
					} else {
						// If the folder has backups, but the target workspace is missing, convert backups to empty ones
						await this.convertToEmptyWindowBackup(backupPath);
					}
				} else {
					await this.deleteStaleBackup(backupPath);
				}
			}
		}

		return result;
	}

	private async validateEmptyWorkspaces(emptyWorkspaces: IEmptyWindowBackupInfo[]): Promise<IEmptyWindowBackupInfo[]> {
		if (!Array.isArray(emptyWorkspaces)) {
			consoleObservableLogger.debug(`>>> Entering validateEmptyWorkspaces(emptyWorkspaces=${emptyWorkspaces})`);
			consoleObservableLogger.debug(`<<< Exiting validateEmptyWorkspaces(emptyWorkspaces=${emptyWorkspaces})`);
			return [];
		}

		const result: IEmptyWindowBackupInfo[] = [];
		const seenIds: Set<string> = new Set();

		// Validate Empty Windows
		for (const backupInfo of emptyWorkspaces) {
			const backupFolder = backupInfo.backupFolder;
			if (typeof backupFolder !== 'string') {
				return [];
			}

			if (!seenIds.has(backupFolder)) {
				seenIds.add(backupFolder);

				const backupPath = join(this.backupHome, backupFolder);
				if (await this.doHasBackups(backupPath)) {
					result.push(backupInfo);
				} else {
					await this.deleteStaleBackup(backupPath);
				}
			}
		}

		return result;
	}

	private async deleteStaleBackup(backupPath: string): Promise<void> {
		try {
			await Promises.rm(backupPath, RimRafMode.MOVE);
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering deleteStaleBackup(backupPath=${backupPath})`);
			this.logService.error(`Backup: Could not delete stale backup: ${error.toString()}`);
			consoleObservableLogger.error(`Exception in deleteStaleBackup(backupPath=${backupPath}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting deleteStaleBackup(backupPath=${backupPath})`);
		}
	}

	private prepareNewEmptyWindowBackup(): IEmptyWindowBackupInfo {

		// We are asked to prepare a new empty window backup folder.
		// Empty windows backup folders are derived from a workspace
		// identifier, so we generate a new empty workspace identifier
		// until we found a unique one.

		let emptyWorkspaceIdentifier = createEmptyWorkspaceIdentifier();
		while (this.emptyWindows.some(emptyWindow => !!emptyWindow.backupFolder && this.backupPathComparer.isEqual(emptyWindow.backupFolder, emptyWorkspaceIdentifier.id))) {
			consoleObservableLogger.debug('>>> Entering prepareNewEmptyWindowBackup()');
			consoleObservableLogger.debug('<<< Exiting prepareNewEmptyWindowBackup()');
			emptyWorkspaceIdentifier = createEmptyWorkspaceIdentifier();
		}

		return { backupFolder: emptyWorkspaceIdentifier.id };
	}

	private async convertToEmptyWindowBackup(backupPath: string): Promise<boolean> {
		const newEmptyWindowBackupInfo = this.prepareNewEmptyWindowBackup();

		// Rename backupPath to new empty window backup path
		const newEmptyWindowBackupPath = join(this.backupHome, newEmptyWindowBackupInfo.backupFolder);
		consoleObservableLogger.debug(`convertToEmptyWindowBackup(backupPath=${backupPath}): newEmptyWindowBackupPath → ${newEmptyWindowBackupPath}`);
		try {
			await Promises.rename(backupPath, newEmptyWindowBackupPath, false /* no retry */);
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering convertToEmptyWindowBackup(backupPath=${backupPath})`);
			this.logService.error(`Backup: Could not rename backup folder: ${error.toString()}`);
			consoleObservableLogger.error(`Exception in convertToEmptyWindowBackup(backupPath=${backupPath}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting convertToEmptyWindowBackup(backupPath=${backupPath})`);
			return false;
		}
		this.emptyWindows.push(newEmptyWindowBackupInfo);

		return true;
	}

	async getDirtyWorkspaces(): Promise<Array<IWorkspaceBackupInfo | IFolderBackupInfo>> {
		const dirtyWorkspaces: Array<IWorkspaceBackupInfo | IFolderBackupInfo> = [];

		// Workspaces with backups
		for (const workspace of this.workspaces) {
			consoleObservableLogger.debug('>>> Entering getDirtyWorkspaces()');
			if ((await this.hasBackups(workspace))) {
				dirtyWorkspaces.push(workspace);
			consoleObservableLogger.debug('<<< Exiting getDirtyWorkspaces()');
			}
		}

		// Folders with backups
		for (const folder of this.folders) {
			if ((await this.hasBackups(folder))) {
				dirtyWorkspaces.push(folder);
			}
		}

		return dirtyWorkspaces;
	}

	private hasBackups(backupLocation: IWorkspaceBackupInfo | IEmptyWindowBackupInfo | IFolderBackupInfo): Promise<boolean> {
		let backupPath: string;

		// Empty
		if (isEmptyWindowBackupInfo(backupLocation)) {
			consoleObservableLogger.debug(`>>> Entering hasBackups(backupLocation=${backupLocation})`);
			backupPath = join(this.backupHome, backupLocation.backupFolder);
		}

		// Folder
		else if (isFolderBackupInfo(backupLocation)) {
			backupPath = join(this.backupHome, this.getFolderHash(backupLocation));
		}

		// Workspace
		else {
			backupPath = join(this.backupHome, backupLocation.workspace.id);
		}

		consoleObservableLogger.debug(`<<< Exiting hasBackups(backupLocation=${backupLocation})`);
		return this.doHasBackups(backupPath);
	}

	private async doHasBackups(backupPath: string): Promise<boolean> {
		try {
			const backupSchemas = await Promises.readdir(backupPath);
			consoleObservableLogger.debug(`doHasBackups(backupPath=${backupPath}): backupSchemas → ${backupSchemas}`);

			for (const backupSchema of backupSchemas) {
				consoleObservableLogger.debug(`>>> Entering doHasBackups(backupPath=${backupPath})`);
				try {
					const backupSchemaChildren = await Promises.readdir(join(backupPath, backupSchema));
					consoleObservableLogger.debug(`doHasBackups(backupPath=${backupPath}): backupSchemaChildren → ${backupSchemaChildren}`);
					if (backupSchemaChildren.length > 0) {
						return true;
					}
				} catch {
					consoleObservableLogger.error(`Exception in doHasBackups(backupPath=${backupPath}): (no error binding)`);
					// invalid folder
				consoleObservableLogger.debug(`<<< Exiting doHasBackups(backupPath=${backupPath})`);
				}
			}
		} catch {
			// backup path does not exist
		}

		return false;
	}


	private storeWorkspacesMetadata(): void {
		const serializedBackupWorkspaces: ISerializedBackupWorkspaces = {
			workspaces: this.workspaces.map(({ workspace, remoteAuthority }) => {
				consoleObservableLogger.debug('>>> Entering storeWorkspacesMetadata()');
				const serializedWorkspaceBackupInfo: ISerializedWorkspaceBackupInfo = {
					id: workspace.id,
					configURIPath: workspace.configPath.toString()
				};

				if (remoteAuthority) {
					serializedWorkspaceBackupInfo.remoteAuthority = remoteAuthority;
					consoleObservableLogger.debug(`storeWorkspacesMetadata(): serializedWorkspaceBackupInfo.remoteAuthority → ${serializedWorkspaceBackupInfo.remoteAuthority}`);
				}

				consoleObservableLogger.debug('<<< Exiting storeWorkspacesMetadata()');
				return serializedWorkspaceBackupInfo;
			}),
			folders: this.folders.map(({ folderUri, remoteAuthority }) => {
				const serializedFolderBackupInfo: ISerializedFolderBackupInfo =
				{
					folderUri: folderUri.toString()
				};

				if (remoteAuthority) {
					serializedFolderBackupInfo.remoteAuthority = remoteAuthority;
					consoleObservableLogger.debug(`storeWorkspacesMetadata(): serializedFolderBackupInfo.remoteAuthority → ${serializedFolderBackupInfo.remoteAuthority}`);
				}

				return serializedFolderBackupInfo;
			}),
			emptyWindows: this.emptyWindows.map(({ backupFolder, remoteAuthority }) => {
				const serializedEmptyWindowBackupInfo: ISerializedEmptyWindowBackupInfo = {
					backupFolder
				};

				if (remoteAuthority) {
					serializedEmptyWindowBackupInfo.remoteAuthority = remoteAuthority;
					consoleObservableLogger.debug(`storeWorkspacesMetadata(): serializedEmptyWindowBackupInfo.remoteAuthority → ${serializedEmptyWindowBackupInfo.remoteAuthority}`);
				}

				return serializedEmptyWindowBackupInfo;
			})
		};

		this.stateService.setItem(BackupMainService.backupWorkspacesMetadataStorageKey, serializedBackupWorkspaces);
	}

	protected getFolderHash(folder: IFolderBackupInfo): string {
		const folderUri = folder.folderUri;

		let key: string;
		if (folderUri.scheme === Schemas.file) {
			consoleObservableLogger.debug(`>>> Entering getFolderHash(folder=${folder})`);
			consoleObservableLogger.debug(`<<< Exiting getFolderHash(folder=${folder})`);
			key = isLinux ? folderUri.fsPath : folderUri.fsPath.toLowerCase(); // for backward compatibility, use the fspath as key
		} else {
			key = folderUri.toString().toLowerCase();
		}

		return createHash('md5').update(key).digest('hex'); // CodeQL [SM04514] Using MD5 to convert a file path to a fixed length
	}
}
