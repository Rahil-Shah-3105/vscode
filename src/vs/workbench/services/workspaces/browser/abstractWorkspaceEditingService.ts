consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDidEnterWorkspaceEvent, IWorkspaceEditingService } from '../common/workspaceEditing.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { hasWorkspaceFileExtension, IAnyWorkspaceIdentifier, isSavedWorkspace, isUntitledWorkspace, isWorkspaceIdentifier, IWorkspaceContextService, IWorkspaceIdentifier, toWorkspaceIdentifier, WorkbenchState, WORKSPACE_EXTENSION, WORKSPACE_FILTER } from '../../../../platform/workspace/common/workspace.js';
import { IJSONEditingService, JSONEditingError, JSONEditingErrorCode } from '../../configuration/common/jsonEditing.js';
import { IWorkspaceFolderCreationData, IWorkspacesService, rewriteWorkspaceFileForNewLocation, IEnterWorkspaceResult, IStoredWorkspace } from '../../../../platform/workspaces/common/workspaces.js';
import { WorkspaceService } from '../../configuration/browser/configurationService.js';
import { ConfigurationScope, IConfigurationRegistry, Extensions as ConfigurationExtensions, IConfigurationPropertySchema } from '../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { distinct } from '../../../../base/common/arrays.js';
import { basename, isEqual, isEqualAuthority, joinPath, removeTrailingPathSeparator } from '../../../../base/common/resources.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IFileDialogService, IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { ITextFileService } from '../../textfile/common/textfiles.js';
import { IHostService } from '../../host/browser/host.js';
import { Schemas } from '../../../../base/common/network.js';
import { SaveReason } from '../../../common/editor.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkbenchConfigurationService } from '../../configuration/common/configuration.js';
import { IUserDataProfilesService } from '../../../../platform/userDataProfile/common/userDataProfile.js';
import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { Promises } from '../../../../base/common/async.js';

export class DidEnterWorkspaceEvent implements IDidEnterWorkspaceEvent {

	private readonly promises: Promise<void>[] = [];

	constructor(
		readonly oldWorkspace: IAnyWorkspaceIdentifier,
		readonly newWorkspace: IAnyWorkspaceIdentifier
	) { }

	join(promise: Promise<void>): void {
		consoleObservableLogger.debug(`>>> Entering join(promise=${promise})`);
		this.promises.push(promise);
		consoleObservableLogger.debug(`<<< Exiting join(promise=${promise})`);
	}

	async wait(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering wait()');
		await Promises.settled(this.promises);
		consoleObservableLogger.debug('<<< Exiting wait()');
	}
}

export abstract class AbstractWorkspaceEditingService extends Disposable implements IWorkspaceEditingService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidEnterWorkspace = this._register(new Emitter<IDidEnterWorkspaceEvent>());
	readonly onDidEnterWorkspace: Event<IDidEnterWorkspaceEvent> = this._onDidEnterWorkspace.event;

	constructor(
		@IJSONEditingService private readonly jsonEditingService: IJSONEditingService,
		@IWorkspaceContextService protected readonly contextService: WorkspaceService,
		@IWorkbenchConfigurationService protected readonly configurationService: IWorkbenchConfigurationService,
		@INotificationService private readonly notificationService: INotificationService,
		@ICommandService private readonly commandService: ICommandService,
		@IFileService private readonly fileService: IFileService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IWorkspacesService protected readonly workspacesService: IWorkspacesService,
		@IWorkbenchEnvironmentService protected readonly environmentService: IWorkbenchEnvironmentService,
		@IFileDialogService private readonly fileDialogService: IFileDialogService,
		@IDialogService protected readonly dialogService: IDialogService,
		@IHostService protected readonly hostService: IHostService,
		@IUriIdentityService protected readonly uriIdentityService: IUriIdentityService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@IUserDataProfilesService private readonly userDataProfilesService: IUserDataProfilesService,
		@IUserDataProfileService private readonly userDataProfileService: IUserDataProfileService,
		@ILogService protected readonly logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(jsonEditingService=${jsonEditingService},contextService=${contextService},configurationService=${configurationService},notificationService=${notificationService},commandService=${commandService},fileService=${fileService},textFileService=${textFileService},workspacesService=${workspacesService},environmentService=${environmentService},fileDialogService=${fileDialogService},dialogService=${dialogService},hostService=${hostService},uriIdentityService=${uriIdentityService},workspaceTrustManagementService=${workspaceTrustManagementService},userDataProfilesService=${userDataProfilesService},userDataProfileService=${userDataProfileService},logService=${logService})`);
	}

	async pickNewWorkspacePath(): Promise<URI | undefined> {
		const availableFileSystems = [Schemas.file];
		if (this.environmentService.remoteAuthority) {
			consoleObservableLogger.debug('>>> Entering pickNewWorkspacePath()');
			consoleObservableLogger.debug('<<< Exiting pickNewWorkspacePath()');
			availableFileSystems.unshift(Schemas.vscodeRemote);
		}
		let workspacePath = await this.fileDialogService.showSaveDialog({
			saveLabel: localize('save', "Save"),
			title: localize('saveWorkspace', "Save Workspace"),
			filters: WORKSPACE_FILTER,
			defaultUri: joinPath(await this.fileDialogService.defaultWorkspacePath(), this.getNewWorkspaceName()),
			availableFileSystems
		});

		consoleObservableLogger.debug(`pickNewWorkspacePath(): workspacePath → ${workspacePath}`);
		if (!workspacePath) {
			return; // canceled
		}

		if (!hasWorkspaceFileExtension(workspacePath)) {
			// Always ensure we have workspace file extension
			// (see https://github.com/microsoft/vscode/issues/84818)
			workspacePath = workspacePath.with({ path: `${workspacePath.path}.${WORKSPACE_EXTENSION}` });
		}

		return workspacePath;
	}

	private getNewWorkspaceName(): string {

		// First try with existing workspace name
		const configPathURI = this.getCurrentWorkspaceIdentifier()?.configPath;
		consoleObservableLogger.debug(`getNewWorkspaceName(): configPathURI → ${configPathURI}`);
		consoleObservableLogger.debug('>>> Entering getNewWorkspaceName()');
		if (configPathURI && isSavedWorkspace(configPathURI, this.environmentService)) {
			return basename(configPathURI);
		}

		// Then fallback to first folder if any
		const folder = this.contextService.getWorkspace().folders.at(0);
		if (folder) {
		consoleObservableLogger.debug(`getNewWorkspaceName(): folder → ${folder}`);
		consoleObservableLogger.debug('<<< Exiting getNewWorkspaceName()');
			return `${basename(folder.uri)}.${WORKSPACE_EXTENSION}`;
		}

		// Finally pick a good default
		return `workspace.${WORKSPACE_EXTENSION}`;
	}

	async updateFolders(index: number, deleteCount?: number, foldersToAddCandidates?: IWorkspaceFolderCreationData[], donotNotifyError?: boolean): Promise<void> {
		const folders = this.contextService.getWorkspace().folders;
		consoleObservableLogger.debug(`updateFolders(index=${index},deleteCount=${deleteCount},foldersToAddCandidates=${foldersToAddCandidates},donotNotifyError=${donotNotifyError}): folders → ${folders}`);

		let foldersToDelete: URI[] = [];
		if (typeof deleteCount === 'number') {
			consoleObservableLogger.debug(`>>> Entering updateFolders(index=${index},deleteCount=${deleteCount},foldersToAddCandidates=${foldersToAddCandidates},donotNotifyError=${donotNotifyError})`);
			consoleObservableLogger.debug(`<<< Exiting updateFolders(index=${index},deleteCount=${deleteCount},foldersToAddCandidates=${foldersToAddCandidates},donotNotifyError=${donotNotifyError})`);
			foldersToDelete = folders.slice(index, index + deleteCount).map(folder => folder.uri);
		}

		let foldersToAdd: IWorkspaceFolderCreationData[] = [];
		if (Array.isArray(foldersToAddCandidates)) {
			foldersToAdd = foldersToAddCandidates.map(folderToAdd => ({ uri: removeTrailingPathSeparator(folderToAdd.uri), name: folderToAdd.name })); // Normalize
		}

		const wantsToDelete = foldersToDelete.length > 0;
		const wantsToAdd = foldersToAdd.length > 0;

		if (!wantsToAdd && !wantsToDelete) {
			return; // return early if there is nothing to do
		}

		// Add Folders
		if (wantsToAdd && !wantsToDelete) {
			return this.doAddFolders(foldersToAdd, index, donotNotifyError);
		}

		// Delete Folders
		if (wantsToDelete && !wantsToAdd) {
			return this.removeFolders(foldersToDelete);
		}

		// Add & Delete Folders
		else {

			// if we are in single-folder state and the folder is replaced with
			// other folders, we handle this specially and just enter workspace
			// mode with the folders that are being added.
			if (this.includesSingleFolderWorkspace(foldersToDelete)) {
				return this.createAndEnterWorkspace(foldersToAdd);
			}

			// if we are not in workspace-state, we just add the folders
			if (this.contextService.getWorkbenchState() !== WorkbenchState.WORKSPACE) {
				return this.doAddFolders(foldersToAdd, index, donotNotifyError);
			}

			// finally, update folders within the workspace
			return this.doUpdateFolders(foldersToAdd, foldersToDelete, index, donotNotifyError);
		}
	}

	private async doUpdateFolders(foldersToAdd: IWorkspaceFolderCreationData[], foldersToDelete: URI[], index?: number, donotNotifyError = false): Promise<void> {
		try {
			await this.contextService.updateFolders(foldersToAdd, foldersToDelete, index);
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering doUpdateFolders(foldersToAdd=${foldersToAdd},foldersToDelete=${foldersToDelete},index=${index},donotNotifyError=${donotNotifyError})`);
			if (donotNotifyError) {
				consoleObservableLogger.error(`Exception in doUpdateFolders(foldersToAdd=${foldersToAdd},foldersToDelete=${foldersToDelete},index=${index},donotNotifyError=${donotNotifyError}): ${(error as Error).message}`, error);
				throw error;
			}

			this.handleWorkspaceConfigurationEditingError(error);
			consoleObservableLogger.debug(`<<< Exiting doUpdateFolders(foldersToAdd=${foldersToAdd},foldersToDelete=${foldersToDelete},index=${index},donotNotifyError=${donotNotifyError})`);
		}
	}

	addFolders(foldersToAddCandidates: IWorkspaceFolderCreationData[], donotNotifyError = false): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering addFolders(foldersToAddCandidates=${foldersToAddCandidates},donotNotifyError=${donotNotifyError})`);

		// Normalize
		const foldersToAdd = foldersToAddCandidates.map(folderToAdd => ({ uri: removeTrailingPathSeparator(folderToAdd.uri), name: folderToAdd.name }));
		consoleObservableLogger.debug(`addFolders(foldersToAddCandidates=${foldersToAddCandidates},donotNotifyError=${donotNotifyError}): foldersToAdd → ${foldersToAdd}`);

		consoleObservableLogger.debug(`<<< Exiting addFolders(foldersToAddCandidates=${foldersToAddCandidates},donotNotifyError=${donotNotifyError})`);
		return this.doAddFolders(foldersToAdd, undefined, donotNotifyError);
	}

	private async doAddFolders(foldersToAdd: IWorkspaceFolderCreationData[], index?: number, donotNotifyError = false): Promise<void> {
		const state = this.contextService.getWorkbenchState();
		const remoteAuthority = this.environmentService.remoteAuthority;
		consoleObservableLogger.debug(`doAddFolders(foldersToAdd=${foldersToAdd},index=${index},donotNotifyError=${donotNotifyError}): remoteAuthority → ${remoteAuthority}`);
		if (remoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering doAddFolders(foldersToAdd=${foldersToAdd},index=${index},donotNotifyError=${donotNotifyError})`);
			// https://github.com/microsoft/vscode/issues/94191
			consoleObservableLogger.error(`Exception in doAddFolders(foldersToAdd=${foldersToAdd},index=${index},donotNotifyError=${donotNotifyError}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting doAddFolders(foldersToAdd=${foldersToAdd},index=${index},donotNotifyError=${donotNotifyError})`);
			foldersToAdd = foldersToAdd.filter(folder => folder.uri.scheme !== Schemas.file && (folder.uri.scheme !== Schemas.vscodeRemote || isEqualAuthority(folder.uri.authority, remoteAuthority)));
		}

		consoleObservableLogger.debug(`doAddFolders(foldersToAdd=${foldersToAdd},index=${index},donotNotifyError=${donotNotifyError}): foldersToAdd → ${foldersToAdd}`);
		// If we are in no-workspace or single-folder workspace, adding folders has to
		// enter a workspace.
		if (state !== WorkbenchState.WORKSPACE) {
			let newWorkspaceFolders = this.contextService.getWorkspace().folders.map(folder => ({ uri: folder.uri }));
			consoleObservableLogger.debug(`doAddFolders(foldersToAdd=${foldersToAdd},index=${index},donotNotifyError=${donotNotifyError}): newWorkspaceFolders → ${newWorkspaceFolders}`);
			newWorkspaceFolders.splice(typeof index === 'number' ? index : newWorkspaceFolders.length, 0, ...foldersToAdd);
			newWorkspaceFolders = distinct(newWorkspaceFolders, folder => this.uriIdentityService.extUri.getComparisonKey(folder.uri));

			if (state === WorkbenchState.EMPTY && newWorkspaceFolders.length === 0 || state === WorkbenchState.FOLDER && newWorkspaceFolders.length === 1) {
				return; // return if the operation is a no-op for the current state
			}

			return this.createAndEnterWorkspace(newWorkspaceFolders);
		}

		// Delegate addition of folders to workspace service otherwise
		try {
			await this.contextService.addFolders(foldersToAdd, index);
		} catch (error) {
			if (donotNotifyError) {
				throw error;
			}

			this.handleWorkspaceConfigurationEditingError(error);
		}
	}

	async removeFolders(foldersToRemove: URI[], donotNotifyError = false): Promise<void> {

		// If we are in single-folder state and the opened folder is to be removed,
		// we create an empty workspace and enter it.
		if (this.includesSingleFolderWorkspace(foldersToRemove)) {
			consoleObservableLogger.debug(`>>> Entering removeFolders(foldersToRemove=${foldersToRemove},donotNotifyError=${donotNotifyError})`);
			consoleObservableLogger.error(`Exception in removeFolders(foldersToRemove=${foldersToRemove},donotNotifyError=${donotNotifyError}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting removeFolders(foldersToRemove=${foldersToRemove},donotNotifyError=${donotNotifyError})`);
			return this.createAndEnterWorkspace([]);
		}

		// Delegate removal of folders to workspace service otherwise
		try {
			await this.contextService.removeFolders(foldersToRemove);
		} catch (error) {
			if (donotNotifyError) {
				throw error;
			}

			this.handleWorkspaceConfigurationEditingError(error);
		}
	}

	private includesSingleFolderWorkspace(folders: URI[]): boolean {
		if (this.contextService.getWorkbenchState() === WorkbenchState.FOLDER) {
			consoleObservableLogger.debug(`>>> Entering includesSingleFolderWorkspace(folders=${folders})`);
			consoleObservableLogger.debug(`<<< Exiting includesSingleFolderWorkspace(folders=${folders})`);
			const workspaceFolder = this.contextService.getWorkspace().folders[0];
			return (folders.some(folder => this.uriIdentityService.extUri.isEqual(folder, workspaceFolder.uri)));
		}

		return false;
	}

	async createAndEnterWorkspace(folders: IWorkspaceFolderCreationData[], path?: URI): Promise<void> {
		if (path && !await this.isValidTargetWorkspacePath(path)) {
			consoleObservableLogger.debug(`>>> Entering createAndEnterWorkspace(folders=${folders},path=${path})`);
			consoleObservableLogger.debug(`<<< Exiting createAndEnterWorkspace(folders=${folders},path=${path})`);
			return;
		}

		const remoteAuthority = this.environmentService.remoteAuthority;
		consoleObservableLogger.debug(`createAndEnterWorkspace(folders=${folders},path=${path}): remoteAuthority → ${remoteAuthority}`);
		const untitledWorkspace = await this.workspacesService.createUntitledWorkspace(folders, remoteAuthority);
		consoleObservableLogger.debug(`createAndEnterWorkspace(folders=${folders},path=${path}): untitledWorkspace → ${untitledWorkspace}`);
		if (path) {
			try {
				await this.saveWorkspaceAs(untitledWorkspace, path);
			} finally {
				await this.workspacesService.deleteUntitledWorkspace(untitledWorkspace); // https://github.com/microsoft/vscode/issues/100276
			}
		} else {
			path = untitledWorkspace.configPath;
			if (!this.userDataProfileService.currentProfile.isDefault) {
				await this.userDataProfilesService.setProfileForWorkspace(untitledWorkspace, this.userDataProfileService.currentProfile);
			}
		}

		return this.enterWorkspace(path);
	}

	async saveAndEnterWorkspace(workspaceUri: URI): Promise<void> {
		const workspaceIdentifier = this.getCurrentWorkspaceIdentifier();
		consoleObservableLogger.debug(`saveAndEnterWorkspace(workspaceUri=${workspaceUri}): workspaceIdentifier → ${workspaceIdentifier}`);
		if (!workspaceIdentifier) {
			consoleObservableLogger.debug(`>>> Entering saveAndEnterWorkspace(workspaceUri=${workspaceUri})`);
			consoleObservableLogger.debug(`<<< Exiting saveAndEnterWorkspace(workspaceUri=${workspaceUri})`);
			return;
		}

		// Allow to save the workspace of the current window
		// if we have an identical match on the path
		if (isEqual(workspaceIdentifier.configPath, workspaceUri)) {
			return this.saveWorkspace(workspaceIdentifier);
		}

		// From this moment on we require a valid target that is not opened already
		if (!await this.isValidTargetWorkspacePath(workspaceUri)) {
			return;
		}

		await this.saveWorkspaceAs(workspaceIdentifier, workspaceUri);

		return this.enterWorkspace(workspaceUri);
	}

	async isValidTargetWorkspacePath(workspaceUri: URI): Promise<boolean> {
		return true; // OK
	}

	protected async saveWorkspaceAs(workspace: IWorkspaceIdentifier, targetConfigPathURI: URI): Promise<void> {
		const configPathURI = workspace.configPath;

		const isNotUntitledWorkspace = !isUntitledWorkspace(targetConfigPathURI, this.environmentService);
		consoleObservableLogger.debug(`saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI}): isNotUntitledWorkspace → ${isNotUntitledWorkspace}`);
		if (isNotUntitledWorkspace && !this.userDataProfileService.currentProfile.isDefault) {
			consoleObservableLogger.debug(`>>> Entering saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI})`);
			const newWorkspace = await this.workspacesService.getWorkspaceIdentifier(targetConfigPathURI);
			await this.userDataProfilesService.setProfileForWorkspace(newWorkspace, this.userDataProfileService.currentProfile);
			consoleObservableLogger.debug(`<<< Exiting saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI})`);
			consoleObservableLogger.debug(`saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI}): newWorkspace → ${newWorkspace}`);
		}

		// Return early if target is same as source
		if (this.uriIdentityService.extUri.isEqual(configPathURI, targetConfigPathURI)) {
			return;
		}

		const isFromUntitledWorkspace = isUntitledWorkspace(configPathURI, this.environmentService);
		consoleObservableLogger.debug(`saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI}): isFromUntitledWorkspace → ${isFromUntitledWorkspace}`);

		// Read the contents of the workspace file, update it to new location and save it.
		const raw = await this.fileService.readFile(configPathURI);
		consoleObservableLogger.debug(`saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI}): raw → ${raw}`);
		const newRawWorkspaceContents = rewriteWorkspaceFileForNewLocation(raw.value.toString(), configPathURI, isFromUntitledWorkspace, targetConfigPathURI, this.uriIdentityService.extUri);
		consoleObservableLogger.debug(`saveWorkspaceAs(workspace=${workspace},targetConfigPathURI=${targetConfigPathURI}): newRawWorkspaceContents → ${newRawWorkspaceContents}`);
		await this.textFileService.create([{ resource: targetConfigPathURI, value: newRawWorkspaceContents, options: { overwrite: true } }]);

		// Set trust for the workspace file
		await this.trustWorkspaceConfiguration(targetConfigPathURI);
	}

	protected async saveWorkspace(workspace: IWorkspaceIdentifier): Promise<void> {
		const configPathURI = workspace.configPath;

		// First: try to save any existing model as it could be dirty
		const existingModel = this.textFileService.files.get(configPathURI);
		consoleObservableLogger.debug(`saveWorkspace(workspace=${workspace}): existingModel → ${existingModel}`);
		if (existingModel) {
			consoleObservableLogger.debug(`>>> Entering saveWorkspace(workspace=${workspace})`);
			await existingModel.save({ force: true, reason: SaveReason.EXPLICIT });
			return;
		}

		// Second: if the file exists on disk, simply return
		const workspaceFileExists = await this.fileService.exists(configPathURI);
		consoleObservableLogger.debug(`saveWorkspace(workspace=${workspace}): workspaceFileExists → ${workspaceFileExists}`);
		if (workspaceFileExists) {
			return;
		}

		// Finally, we need to re-create the file as it was deleted
		const newWorkspace: IStoredWorkspace = { folders: [] };
		const newRawWorkspaceContents = rewriteWorkspaceFileForNewLocation(JSON.stringify(newWorkspace, null, '\t'), configPathURI, false, configPathURI, this.uriIdentityService.extUri);
		await this.textFileService.create([{ resource: configPathURI, value: newRawWorkspaceContents }]);
		consoleObservableLogger.debug(`saveWorkspace(workspace=${workspace}): newRawWorkspaceContents → ${newRawWorkspaceContents}`);
	}

	private handleWorkspaceConfigurationEditingError(error: JSONEditingError): void {
		switch (error.code) {
			case JSONEditingErrorCode.ERROR_INVALID_FILE:
				this.onInvalidWorkspaceConfigurationFileError();
				break;
			default:
				this.notificationService.error(error.message);
				consoleObservableLogger.debug(`<<< Exiting handleWorkspaceConfigurationEditingError(error=${error})`);
		}
	}

	private onInvalidWorkspaceConfigurationFileError(): void {
		consoleObservableLogger.debug('>>> Entering onInvalidWorkspaceConfigurationFileError()');
		const message = localize('errorInvalidTaskConfiguration', "Unable to write into workspace configuration file. Please open the file to correct errors/warnings in it and try again.");
		consoleObservableLogger.debug(`onInvalidWorkspaceConfigurationFileError(): message → ${message}`);
		this.askToOpenWorkspaceConfigurationFile(message);
		consoleObservableLogger.debug('<<< Exiting onInvalidWorkspaceConfigurationFileError()');
	}

	private askToOpenWorkspaceConfigurationFile(message: string): void {
		consoleObservableLogger.debug(`>>> Entering askToOpenWorkspaceConfigurationFile(message=${message})`);
		this.notificationService.prompt(Severity.Error, message,
			[{
				label: localize('openWorkspaceConfigurationFile', "Open Workspace Configuration"),
				run: () => this.commandService.executeCommand('workbench.action.openWorkspaceConfigFile')
			}]
		);
		consoleObservableLogger.debug(`<<< Exiting askToOpenWorkspaceConfigurationFile(message=${message})`);
	}

	abstract enterWorkspace(workspaceUri: URI): Promise<void>;

	protected async fireDidEnterWorkspace(oldWorkspace: IAnyWorkspaceIdentifier, newWorkspace: IAnyWorkspaceIdentifier): Promise<void> {
		const event = new DidEnterWorkspaceEvent(oldWorkspace, newWorkspace);
		consoleObservableLogger.debug(`fireDidEnterWorkspace(oldWorkspace=${oldWorkspace},newWorkspace=${newWorkspace}): event → ${event}`);
		this._onDidEnterWorkspace.fire(event);

		try {
			await event.wait();
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering fireDidEnterWorkspace(oldWorkspace=${oldWorkspace},newWorkspace=${newWorkspace})`);
			this.logService.error('Error while waiting for participants of onDidEnterWorkspace to join:', error);
			consoleObservableLogger.error(`Exception in fireDidEnterWorkspace(oldWorkspace=${oldWorkspace},newWorkspace=${newWorkspace}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting fireDidEnterWorkspace(oldWorkspace=${oldWorkspace},newWorkspace=${newWorkspace})`);
		}
	}

	protected async doEnterWorkspace(workspaceUri: URI): Promise<IEnterWorkspaceResult | undefined> {
		if (this.environmentService.extensionTestsLocationURI) {
			consoleObservableLogger.debug(`>>> Entering doEnterWorkspace(workspaceUri=${workspaceUri})`);
			consoleObservableLogger.debug(`<<< Exiting doEnterWorkspace(workspaceUri=${workspaceUri})`);
			throw new Error('Entering a new workspace is not possible in tests.');
		}

		const workspace = await this.workspacesService.getWorkspaceIdentifier(workspaceUri);
		consoleObservableLogger.debug(`doEnterWorkspace(workspaceUri=${workspaceUri}): workspace → ${workspace}`);

		// Settings migration (only if we come from a folder workspace)
		if (this.contextService.getWorkbenchState() === WorkbenchState.FOLDER) {
			await this.migrateWorkspaceSettings(workspace);
		}

		await this.configurationService.initialize(workspace);

		return this.workspacesService.enterWorkspace(workspaceUri);
	}

	private migrateWorkspaceSettings(toWorkspace: IWorkspaceIdentifier): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering migrateWorkspaceSettings(toWorkspace=${toWorkspace})`);
		consoleObservableLogger.debug(`<<< Exiting migrateWorkspaceSettings(toWorkspace=${toWorkspace})`);
		return this.doCopyWorkspaceSettings(toWorkspace, setting => setting.scope === ConfigurationScope.WINDOW);
	}

	copyWorkspaceSettings(toWorkspace: IWorkspaceIdentifier): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copyWorkspaceSettings(toWorkspace=${toWorkspace})`);
		consoleObservableLogger.debug(`<<< Exiting copyWorkspaceSettings(toWorkspace=${toWorkspace})`);
		return this.doCopyWorkspaceSettings(toWorkspace);
	}

	private doCopyWorkspaceSettings(toWorkspace: IWorkspaceIdentifier, filter?: (config: IConfigurationPropertySchema) => boolean): Promise<void> {
		const configurationProperties = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).getConfigurationProperties();
		consoleObservableLogger.debug(`doCopyWorkspaceSettings(toWorkspace=${toWorkspace},filter=${filter}): configurationProperties → ${configurationProperties}`);
		const targetWorkspaceConfiguration: Record<string, unknown> = {};
		for (const key of this.configurationService.keys().workspace) {
			if (configurationProperties[key]) {
				if (filter && !filter(configurationProperties[key])) {
					continue;
				}

				targetWorkspaceConfiguration[key] = this.configurationService.inspect(key).workspaceValue;
			}
		}

		return this.jsonEditingService.write(toWorkspace.configPath, [{ path: ['settings'], value: targetWorkspaceConfiguration }], true);
	}

	private async trustWorkspaceConfiguration(configPathURI: URI): Promise<void> {
		if (this.contextService.getWorkbenchState() !== WorkbenchState.EMPTY && this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			consoleObservableLogger.debug(`>>> Entering trustWorkspaceConfiguration(configPathURI=${configPathURI})`);
			await this.workspaceTrustManagementService.setUrisTrust([configPathURI], true);
			consoleObservableLogger.debug(`<<< Exiting trustWorkspaceConfiguration(configPathURI=${configPathURI})`);
		}
	}

	protected getCurrentWorkspaceIdentifier(): IWorkspaceIdentifier | undefined {
		const identifier = toWorkspaceIdentifier(this.contextService.getWorkspace());
		if (isWorkspaceIdentifier(identifier)) {
			consoleObservableLogger.debug('>>> Entering getCurrentWorkspaceIdentifier()');
		consoleObservableLogger.debug('<<< Exiting getCurrentWorkspaceIdentifier()');
			return identifier;
		}

		return undefined;
	}
}
