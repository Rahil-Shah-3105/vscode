consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { LinkedList } from '../../../../base/common/linkedList.js';
import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { IPath } from '../../../../platform/window/common/window.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IRemoteAuthorityResolverService, ResolverResult } from '../../../../platform/remote/common/remoteAuthorityResolver.js';
import { getRemoteAuthority } from '../../../../platform/remote/common/remoteHosts.js';
import { isVirtualResource } from '../../../../platform/workspace/common/virtualWorkspace.js';
import { AGENT_HOST_SCHEME } from '../../../../platform/agentHost/common/agentHostUri.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ISingleFolderWorkspaceIdentifier, isSavedWorkspace, isSingleFolderWorkspaceIdentifier, isTemporaryWorkspace, IWorkspace, IWorkspaceContextService, IWorkspaceFolder, toWorkspaceIdentifier, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';
import { WorkspaceTrustRequestOptions, IWorkspaceTrustManagementService, IWorkspaceTrustInfo, IWorkspaceTrustUriInfo, IWorkspaceTrustRequestService, IWorkspaceTrustTransitionParticipant, WorkspaceTrustUriResponse, IWorkspaceTrustEnablementService, ResourceTrustRequestOptions } from '../../../../platform/workspace/common/workspaceTrust.js';
import { Memento } from '../../../common/memento.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { isEqualAuthority } from '../../../../base/common/resources.js';
import { isWeb } from '../../../../base/common/platform.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { promiseWithResolvers } from '../../../../base/common/async.js';
import { ResourceMap } from '../../../../base/common/map.js';

export const WORKSPACE_TRUST_ENABLED = 'security.workspace.trust.enabled';
export const WORKSPACE_TRUST_STARTUP_PROMPT = 'security.workspace.trust.startupPrompt';
export const WORKSPACE_TRUST_BANNER = 'security.workspace.trust.banner';
export const WORKSPACE_TRUST_UNTRUSTED_FILES = 'security.workspace.trust.untrustedFiles';
export const WORKSPACE_TRUST_EMPTY_WINDOW = 'security.workspace.trust.emptyWindow';
export const WORKSPACE_TRUST_EXTENSION_SUPPORT = 'extensions.supportUntrustedWorkspaces';
export const WORKSPACE_TRUST_STORAGE_KEY = 'content.trust.model.key';

export class CanonicalWorkspace implements IWorkspace {
	constructor(
		private readonly originalWorkspace: IWorkspace,
		private readonly canonicalFolderUris: URI[],
		private readonly canonicalConfiguration: URI | null | undefined
	) { }


	get folders(): IWorkspaceFolder[] {
		return this.originalWorkspace.folders.map((folder, index) => {
			return {
				index: folder.index,
				name: folder.name,
				toResource: folder.toResource,
				uri: this.canonicalFolderUris[index]
			};
		});
	}

	get transient(): boolean | undefined {
		return this.originalWorkspace.transient;
	}

	get configuration(): URI | null | undefined {
		return this.canonicalConfiguration ?? this.originalWorkspace.configuration;
	}

	get id(): string {
		return this.originalWorkspace.id;
	}
}

export class WorkspaceTrustEnablementService extends Disposable implements IWorkspaceTrustEnablementService {

	_serviceBrand: undefined;

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(configurationService=${configurationService},environmentService=${environmentService})`);
	}

	isWorkspaceTrustEnabled(): boolean {
		if (this.environmentService.disableWorkspaceTrust) {
			consoleObservableLogger.debug('>>> Entering isWorkspaceTrustEnabled()');
		consoleObservableLogger.debug('<<< Exiting isWorkspaceTrustEnabled()');
			return false;
		}

		return !!this.configurationService.getValue(WORKSPACE_TRUST_ENABLED);
	}
}

export class WorkspaceTrustManagementService extends Disposable implements IWorkspaceTrustManagementService {

	_serviceBrand: undefined;

	private readonly storageKey = WORKSPACE_TRUST_STORAGE_KEY;

	private readonly _workspaceResolvedPromise: Promise<void>;
	private readonly _workspaceResolvedPromiseResolve: () => void;
	private readonly _workspaceTrustInitializedPromise: Promise<void>;
	private readonly _workspaceTrustInitializedPromiseResolve: () => void;

	private readonly _onDidChangeTrust = this._register(new Emitter<boolean>());
	readonly onDidChangeTrust = this._onDidChangeTrust.event;

	private readonly _onDidChangeTrustedFolders = this._register(new Emitter<void>());
	readonly onDidChangeTrustedFolders = this._onDidChangeTrustedFolders.event;

	private _canonicalStartupFiles: URI[] = [];
	private _canonicalWorkspace: IWorkspace;
	private _canonicalUrisResolved: boolean;

	private _isTrusted: boolean;
	private _trustStateInfo: IWorkspaceTrustInfo;
	private _remoteAuthority: ResolverResult | undefined;

	private readonly _storedTrustState: WorkspaceTrustMemento;
	private readonly _trustTransitionManager: WorkspaceTrustTransitionManager;

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IRemoteAuthorityResolverService private readonly remoteAuthorityResolverService: IRemoteAuthorityResolverService,
		@IStorageService private readonly storageService: IStorageService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IWorkspaceTrustEnablementService private readonly workspaceTrustEnablementService: IWorkspaceTrustEnablementService,
		@IFileService private readonly fileService: IFileService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(configurationService=${configurationService},remoteAuthorityResolverService=${remoteAuthorityResolverService},storageService=${storageService},uriIdentityService=${uriIdentityService},environmentService=${environmentService},workspaceService=${workspaceService},workspaceTrustEnablementService=${workspaceTrustEnablementService},fileService=${fileService})`);

		this._canonicalUrisResolved = false;
		this._canonicalWorkspace = this.workspaceService.getWorkspace();
		consoleObservableLogger.debug(`constructor(configurationService=${configurationService},remoteAuthorityResolverService=${remoteAuthorityResolverService},storageService=${storageService},uriIdentityService=${uriIdentityService},environmentService=${environmentService},workspaceService=${workspaceService},workspaceTrustEnablementService=${workspaceTrustEnablementService},fileService=${fileService}): this._canonicalUrisResolved → ${this._canonicalUrisResolved}`);

		({ promise: this._workspaceResolvedPromise, resolve: this._workspaceResolvedPromiseResolve } = promiseWithResolvers());
		({ promise: this._workspaceTrustInitializedPromise, resolve: this._workspaceTrustInitializedPromiseResolve } = promiseWithResolvers());

		this._storedTrustState = new WorkspaceTrustMemento(isWeb && this.isEmptyWorkspace() ? undefined : this.storageService);
		this._trustTransitionManager = this._register(new WorkspaceTrustTransitionManager());

		this._trustStateInfo = this.loadTrustInfo();
		this._isTrusted = this.calculateWorkspaceTrust();

		this.initializeWorkspaceTrust();
		this.registerListeners();
		consoleObservableLogger.debug(`<<< Exiting constructor(configurationService=${configurationService},remoteAuthorityResolverService=${remoteAuthorityResolverService},storageService=${storageService},uriIdentityService=${uriIdentityService},environmentService=${environmentService},workspaceService=${workspaceService},workspaceTrustEnablementService=${workspaceTrustEnablementService},fileService=${fileService})`);
	}

	//#region initialize

	private initializeWorkspaceTrust(): void {
		// Resolve canonical Uris
		this.resolveCanonicalUris()
			.then(async () => {
				consoleObservableLogger.debug('>>> Entering initializeWorkspaceTrust()');
				this._canonicalUrisResolved = true;
				consoleObservableLogger.debug('<<< Exiting initializeWorkspaceTrust()');
				await this.updateWorkspaceTrust();
			})
			.finally(() => {
				this._workspaceResolvedPromiseResolve();

				if (!this.environmentService.remoteAuthority) {
					this._workspaceTrustInitializedPromiseResolve();
				}
			});

		// Remote - resolve remote authority
		if (this.environmentService.remoteAuthority) {
			this.remoteAuthorityResolverService.resolveAuthority(this.environmentService.remoteAuthority)
				.then(async result => {
					this._remoteAuthority = result;
					await this.fileService.activateProvider(Schemas.vscodeRemote);
					consoleObservableLogger.debug(`initializeWorkspaceTrust(): this._remoteAuthority → ${this._remoteAuthority}`);
					await this.updateWorkspaceTrust();
				})
				.finally(() => {
					this._workspaceTrustInitializedPromiseResolve();
				});
		}

		// Empty workspace - save initial state to memento
		if (this.isEmptyWorkspace()) {
			this._workspaceTrustInitializedPromise.then(() => {
				if (this._storedTrustState.isEmptyWorkspaceTrusted === undefined) {
					this._storedTrustState.isEmptyWorkspaceTrusted = this.isWorkspaceTrusted();
				}
			});
		}
	}

	//#endregion

	//#region private interface

	private registerListeners(): void {
		this._register(this.workspaceService.onDidChangeWorkspaceFolders(async () => await this.updateWorkspaceTrust()));
		this._register(this.storageService.onDidChangeValue(StorageScope.APPLICATION_SHARED, this.storageKey, this._store)(async () => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			/* This will only execute if storage was changed by a user action in a separate window */
			if (JSON.stringify(this._trustStateInfo) !== JSON.stringify(this.loadTrustInfo())) {
				this._trustStateInfo = this.loadTrustInfo();
				this._onDidChangeTrustedFolders.fire();

				await this.updateWorkspaceTrust();
				consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));
	}

	private async getCanonicalUri(uri: URI): Promise<URI> {
		let canonicalUri = uri;
		consoleObservableLogger.debug(`getCanonicalUri(uri=${uri}): canonicalUri → ${canonicalUri}`);
		if (this.environmentService.remoteAuthority && uri.scheme === Schemas.vscodeRemote) {
			consoleObservableLogger.debug(`>>> Entering getCanonicalUri(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting getCanonicalUri(uri=${uri})`);
			canonicalUri = await this.remoteAuthorityResolverService.getCanonicalURI(uri);
		} else if (uri.scheme === 'vscode-vfs') {
			const index = uri.authority.indexOf('+');
			if (index !== -1) {
				canonicalUri = uri.with({ authority: uri.authority.substr(0, index) });
			}
		}

		// ignore query and fragent section of uris always
		return canonicalUri.with({ query: null, fragment: null });
	}

	private async resolveCanonicalUris(): Promise<void> {
		// Open editors
		const filesToOpen: IPath[] = [];
		if (this.environmentService.filesToOpenOrCreate) {
			consoleObservableLogger.debug('>>> Entering resolveCanonicalUris()');
			consoleObservableLogger.debug('<<< Exiting resolveCanonicalUris()');
			filesToOpen.push(...this.environmentService.filesToOpenOrCreate);
		}

		if (this.environmentService.filesToDiff) {
			filesToOpen.push(...this.environmentService.filesToDiff);
		}

		if (this.environmentService.filesToMerge) {
			filesToOpen.push(...this.environmentService.filesToMerge);
		}

		if (filesToOpen.length) {
			const filesToOpenOrCreateUris = filesToOpen.filter(f => !!f.fileUri).map(f => f.fileUri!);
			consoleObservableLogger.debug(`resolveCanonicalUris(): filesToOpenOrCreateUris → ${filesToOpenOrCreateUris}`);
			const canonicalFilesToOpen = await Promise.all(filesToOpenOrCreateUris.map(uri => this.getCanonicalUri(uri)));
			consoleObservableLogger.debug(`resolveCanonicalUris(): canonicalFilesToOpen → ${canonicalFilesToOpen}`);

			this._canonicalStartupFiles.push(...canonicalFilesToOpen.filter(uri => this._canonicalStartupFiles.every(u => !this.uriIdentityService.extUri.isEqual(uri, u))));
		}

		// Workspace
		const workspaceUris = this.workspaceService.getWorkspace().folders.map(f => f.uri);
		consoleObservableLogger.debug(`resolveCanonicalUris(): workspaceUris → ${workspaceUris}`);
		const canonicalWorkspaceFolders = await Promise.all(workspaceUris.map(uri => this.getCanonicalUri(uri)));
		consoleObservableLogger.debug(`resolveCanonicalUris(): canonicalWorkspaceFolders → ${canonicalWorkspaceFolders}`);

		let canonicalWorkspaceConfiguration = this.workspaceService.getWorkspace().configuration;
		consoleObservableLogger.debug(`resolveCanonicalUris(): canonicalWorkspaceConfiguration → ${canonicalWorkspaceConfiguration}`);
		if (canonicalWorkspaceConfiguration && isSavedWorkspace(canonicalWorkspaceConfiguration, this.environmentService)) {
			canonicalWorkspaceConfiguration = await this.getCanonicalUri(canonicalWorkspaceConfiguration);
		}

		this._canonicalWorkspace = new CanonicalWorkspace(this.workspaceService.getWorkspace(), canonicalWorkspaceFolders, canonicalWorkspaceConfiguration);
	}

	private loadTrustInfo(): IWorkspaceTrustInfo {
		const infoAsString = this.storageService.get(this.storageKey, StorageScope.APPLICATION_SHARED);
		consoleObservableLogger.debug(`loadTrustInfo(): infoAsString → ${infoAsString}`);

		let result: IWorkspaceTrustInfo | undefined;
		try {
			if (infoAsString) {
				consoleObservableLogger.debug('>>> Entering loadTrustInfo()'); const _start = Date.now();
				consoleObservableLogger.error('Exception in loadTrustInfo()');
				consoleObservableLogger.debug('<<< Exiting loadTrustInfo()');
				result = JSON.parse(infoAsString);
			}
		} catch { }

		if (!result) {
			result = {
				uriTrustInfo: []
			};
		}

		consoleObservableLogger.debug(`loadTrustInfo(): result → ${result}`);
		if (!result.uriTrustInfo) {
			result.uriTrustInfo = [];
			consoleObservableLogger.debug(`loadTrustInfo(): result.uriTrustInfo → ${result.uriTrustInfo}`);
		}

		result.uriTrustInfo = result.uriTrustInfo.map(info => { return { uri: URI.revive(info.uri), trusted: info.trusted }; });
		result.uriTrustInfo = result.uriTrustInfo.filter(info => info.trusted);

		consoleObservableLogger.info(`loadTrustInfo(): API call took ${Date.now() - _start} ms`);
		return result;
	}

	private async saveTrustInfo(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering saveTrustInfo()');
		this.storageService.store(this.storageKey, JSON.stringify(this._trustStateInfo), StorageScope.APPLICATION_SHARED, StorageTarget.MACHINE);
		this._onDidChangeTrustedFolders.fire();

		await this.updateWorkspaceTrust();
		consoleObservableLogger.debug('<<< Exiting saveTrustInfo()');
	}

	private getWorkspaceUris(): URI[] {
		const workspaceUris = this._canonicalWorkspace.folders.map(f => f.uri);
		consoleObservableLogger.debug(`getWorkspaceUris(): workspaceUris → ${workspaceUris}`);
		const workspaceConfiguration = this._canonicalWorkspace.configuration;
		if (workspaceConfiguration && isSavedWorkspace(workspaceConfiguration, this.environmentService)) {
			consoleObservableLogger.debug('>>> Entering getWorkspaceUris()');
			consoleObservableLogger.debug('<<< Exiting getWorkspaceUris()');
			workspaceUris.push(workspaceConfiguration);
		}

		return workspaceUris;
	}

	private calculateWorkspaceTrust(): boolean {
		// Feature is disabled
		if (!this.workspaceTrustEnablementService.isWorkspaceTrustEnabled()) {
			consoleObservableLogger.debug('>>> Entering calculateWorkspaceTrust()');
			consoleObservableLogger.debug('<<< Exiting calculateWorkspaceTrust()');
			return true;
		}

		// Canonical Uris not yet resolved
		if (!this._canonicalUrisResolved) {
			return false;
		}

		// Remote - resolver explicitly sets workspace trust to TRUE
		if (this.environmentService.remoteAuthority && this._remoteAuthority?.options?.isTrusted) {
			return this._remoteAuthority.options.isTrusted;
		}

		// Empty workspace - use memento, open ediors, or user setting
		if (this.isEmptyWorkspace()) {
			// Use memento if present
			if (this._storedTrustState.isEmptyWorkspaceTrusted !== undefined) {
				return this._storedTrustState.isEmptyWorkspaceTrusted;
			}

			// Startup files
			if (this._canonicalStartupFiles.length) {
				return this.getUrisTrust(this._canonicalStartupFiles);
			}

			// User setting
			return !!this.configurationService.getValue(WORKSPACE_TRUST_EMPTY_WINDOW);
		}

		return this.getUrisTrust(this.getWorkspaceUris());
	}

	private async updateWorkspaceTrust(trusted?: boolean): Promise<void> {
		if (!this.workspaceTrustEnablementService.isWorkspaceTrustEnabled()) {
			consoleObservableLogger.debug(`>>> Entering updateWorkspaceTrust(trusted=${trusted})`);
			consoleObservableLogger.debug(`<<< Exiting updateWorkspaceTrust(trusted=${trusted})`);
			return;
		}

		if (trusted === undefined) {
			await this.resolveCanonicalUris();
			trusted = this.calculateWorkspaceTrust();
		}

		consoleObservableLogger.debug(`updateWorkspaceTrust(trusted=${trusted}): trusted → ${trusted}`);
		if (this.isWorkspaceTrusted() === trusted) { return; }

		// Update workspace trust
		this.isTrusted = trusted;

		consoleObservableLogger.debug(`updateWorkspaceTrust(trusted=${trusted}): this.isTrusted → ${this.isTrusted}`);
		// Run workspace trust transition participants
		await this._trustTransitionManager.participate(trusted);

		// Fire workspace trust change event
		this._onDidChangeTrust.fire(trusted);
	}

	private getUrisTrust(uris: URI[]): boolean {
		let state = true;
		for (const uri of uris) {
			consoleObservableLogger.debug(`>>> Entering getUrisTrust(uris=${uris})`);
			const { trusted } = this.doGetUriTrustInfo(uri);

			if (!trusted) {
				state = trusted;
				return state;
			consoleObservableLogger.debug(`<<< Exiting getUrisTrust(uris=${uris})`);
			}
		}

		return state;
	}

	private doGetUriTrustInfo(uri: URI): IWorkspaceTrustUriInfo {
		// Return trusted when workspace trust is disabled
		if (!this.workspaceTrustEnablementService.isWorkspaceTrustEnabled()) {
			consoleObservableLogger.debug(`>>> Entering doGetUriTrustInfo(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting doGetUriTrustInfo(uri=${uri})`);
			return { trusted: true, uri };
		}

		// Agent sessions workspace file is always trusted
		if (this.uriIdentityService.extUri.isEqual(uri, this.environmentService.agentSessionsWorkspace)) {
			return { trusted: true, uri };
		}

		if (this.isTrustedVirtualResource(uri)) {
			return { trusted: true, uri };
		}

		if (this.isTrustedByRemote(uri)) {
			return { trusted: true, uri };
		}

		let resultState = false;
		consoleObservableLogger.debug(`doGetUriTrustInfo(uri=${uri}): resultState → ${resultState}`);
		let maxLength = -1;
		consoleObservableLogger.debug(`doGetUriTrustInfo(uri=${uri}): maxLength → ${maxLength}`);

		let resultUri = uri;

		for (const trustInfo of this._trustStateInfo.uriTrustInfo) {
			if (this.uriIdentityService.extUri.isEqualOrParent(uri, trustInfo.uri)) {
				const fsPath = trustInfo.uri.fsPath;
				if (fsPath.length > maxLength) {
					maxLength = fsPath.length;
					resultState = trustInfo.trusted;
					resultUri = trustInfo.uri;
				}
			}
		}

		consoleObservableLogger.debug(`doGetUriTrustInfo(uri=${uri}): resultUri → ${resultUri}`);
		return { trusted: resultState, uri: resultUri };
	}

	private async doSetUrisTrust(uris: URI[], trusted: boolean): Promise<void> {
		let changed = false;
		consoleObservableLogger.debug(`doSetUrisTrust(uris=${uris},trusted=${trusted}): changed → ${changed}`);

		for (const uri of uris) {
			consoleObservableLogger.debug(`>>> Entering doSetUrisTrust(uris=${uris},trusted=${trusted})`);
			if (trusted) {
				if (this.isTrustedVirtualResource(uri)) {
					continue;
				}

				if (this.isTrustedByRemote(uri)) {
					continue;
				}

				const foundItem = this._trustStateInfo.uriTrustInfo.find(trustInfo => this.uriIdentityService.extUri.isEqual(trustInfo.uri, uri));
				consoleObservableLogger.debug(`doSetUrisTrust(uris=${uris},trusted=${trusted}): foundItem → ${foundItem}`);
				if (!foundItem) {
					this._trustStateInfo.uriTrustInfo.push({ uri, trusted: true });
					changed = true;
				}
			} else {
				const previousLength = this._trustStateInfo.uriTrustInfo.length;
				this._trustStateInfo.uriTrustInfo = this._trustStateInfo.uriTrustInfo.filter(trustInfo => !this.uriIdentityService.extUri.isEqual(trustInfo.uri, uri));
				if (previousLength !== this._trustStateInfo.uriTrustInfo.length) {
					changed = true;
				}
			consoleObservableLogger.debug(`<<< Exiting doSetUrisTrust(uris=${uris},trusted=${trusted})`);
			}
		}

		if (changed) {
			await this.saveTrustInfo();
		}
	}

	private isEmptyWorkspace(): boolean {
		if (this.workspaceService.getWorkbenchState() === WorkbenchState.EMPTY) {
			consoleObservableLogger.debug('>>> Entering isEmptyWorkspace()');
			consoleObservableLogger.debug('<<< Exiting isEmptyWorkspace()');
			return true;
		}

		const workspace = this.workspaceService.getWorkspace();
		if (workspace) {
		consoleObservableLogger.debug(`isEmptyWorkspace(): workspace → ${workspace}`);
			return isTemporaryWorkspace(this.workspaceService.getWorkspace()) && workspace.folders.length === 0;
		}

		return false;
	}

	private isTrustedVirtualResource(uri: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering isTrustedVirtualResource(uri=${uri})`);
		// `vscode-vfs` (e.g. GitHub Repositories) and `vscode-agent-host`
		// (remote agent host folders) represent real, writable resources where
		// code can run or files can change, so they must go through normal
		// workspace trust rather than being auto-trusted as virtual resources.
		consoleObservableLogger.debug(`<<< Exiting isTrustedVirtualResource(uri=${uri})`);
		return isVirtualResource(uri) && uri.scheme !== 'vscode-vfs' && uri.scheme !== AGENT_HOST_SCHEME;
	}

	private isTrustedByRemote(uri: URI): boolean {
		if (!this.environmentService.remoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering isTrustedByRemote(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting isTrustedByRemote(uri=${uri})`);
			return false;
		}

		if (!this._remoteAuthority) {
			return false;
		}

		return (isEqualAuthority(getRemoteAuthority(uri), this._remoteAuthority.authority.authority)) && !!this._remoteAuthority.options?.isTrusted;
	}

	private set isTrusted(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering isTrusted(value=${value})`);
		this._isTrusted = value;

		// Reset acceptsOutOfWorkspaceFiles
		if (!value) {
			consoleObservableLogger.debug(`isTrusted(value=${value}): this._isTrusted → ${this._isTrusted}`);
			this._storedTrustState.acceptsOutOfWorkspaceFiles = false;
		}

		// Empty workspace - save memento
		if (this.isEmptyWorkspace()) {
			this._storedTrustState.isEmptyWorkspaceTrusted = value;
			consoleObservableLogger.debug(`<<< Exiting isTrusted(value=${value})`);
		}
	}

	//#endregion

	//#region public interface

	get workspaceResolved(): Promise<void> {
		return this._workspaceResolvedPromise;
	}

	get workspaceTrustInitialized(): Promise<void> {
		return this._workspaceTrustInitializedPromise;
	}

	get acceptsOutOfWorkspaceFiles(): boolean {
		consoleObservableLogger.debug(`>>> Entering acceptsOutOfWorkspaceFiles(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting acceptsOutOfWorkspaceFiles(value=${value})`);
		return this._storedTrustState.acceptsOutOfWorkspaceFiles;
	}

	set acceptsOutOfWorkspaceFiles(value: boolean) {
		this._storedTrustState.acceptsOutOfWorkspaceFiles = value;
	}

	isWorkspaceTrusted(): boolean {
		consoleObservableLogger.debug('>>> Entering isWorkspaceTrusted()');
		consoleObservableLogger.debug('<<< Exiting isWorkspaceTrusted()');
		return this._isTrusted;
	}

	isWorkspaceTrustForced(): boolean {
		// Remote - remote authority explicitly sets workspace trust
		if (this.environmentService.remoteAuthority && this._remoteAuthority?.options?.isTrusted !== undefined) {
			consoleObservableLogger.debug('>>> Entering isWorkspaceTrustForced()');
			consoleObservableLogger.debug('<<< Exiting isWorkspaceTrustForced()');
			return true;
		}

		// All workspace uris are trusted automatically
		const workspaceUris = this.getWorkspaceUris().filter(uri => !this.isTrustedVirtualResource(uri));
		if (workspaceUris.length === 0) {
		consoleObservableLogger.debug(`isWorkspaceTrustForced(): workspaceUris → ${workspaceUris}`);
			return true;
		}

		return false;
	}

	canSetParentFolderTrust(): boolean {
		const workspaceIdentifier = toWorkspaceIdentifier(this._canonicalWorkspace);
		consoleObservableLogger.debug(`canSetParentFolderTrust(): workspaceIdentifier → ${workspaceIdentifier}`);

		if (!isSingleFolderWorkspaceIdentifier(workspaceIdentifier)) {
			consoleObservableLogger.debug('>>> Entering canSetParentFolderTrust()');
			consoleObservableLogger.debug('<<< Exiting canSetParentFolderTrust()');
			return false;
		}

		if (workspaceIdentifier.uri.scheme !== Schemas.file && workspaceIdentifier.uri.scheme !== Schemas.vscodeRemote) {
			return false;
		}

		const parentFolder = this.uriIdentityService.extUri.dirname(workspaceIdentifier.uri);
		if (this.uriIdentityService.extUri.isEqual(workspaceIdentifier.uri, parentFolder)) {
		consoleObservableLogger.debug(`canSetParentFolderTrust(): parentFolder → ${parentFolder}`);
			return false;
		}

		return true;
	}

	async setParentFolderTrust(trusted: boolean): Promise<void> {
		if (this.canSetParentFolderTrust()) {
			consoleObservableLogger.debug(`>>> Entering setParentFolderTrust(trusted=${trusted})`);
			const workspaceUri = (toWorkspaceIdentifier(this._canonicalWorkspace) as ISingleFolderWorkspaceIdentifier).uri;
			const parentFolder = this.uriIdentityService.extUri.dirname(workspaceUri);
			consoleObservableLogger.debug(`setParentFolderTrust(trusted=${trusted}): workspaceUri → ${workspaceUri}`);
			consoleObservableLogger.debug(`setParentFolderTrust(trusted=${trusted}): parentFolder → ${parentFolder}`);

			await this.setUrisTrust([parentFolder], trusted);
			consoleObservableLogger.debug(`<<< Exiting setParentFolderTrust(trusted=${trusted})`);
		}
	}

	canSetWorkspaceTrust(): boolean {
		// Remote - remote authority not yet resolved, or remote authority explicitly sets workspace trust
		if (this.environmentService.remoteAuthority && (!this._remoteAuthority || this._remoteAuthority.options?.isTrusted !== undefined)) {
			consoleObservableLogger.debug('>>> Entering canSetWorkspaceTrust()');
			consoleObservableLogger.debug('<<< Exiting canSetWorkspaceTrust()');
			return false;
		}

		// Empty workspace
		if (this.isEmptyWorkspace()) {
			return true;
		}

		// All workspace uris are trusted automatically
		const workspaceUris = this.getWorkspaceUris().filter(uri => !this.isTrustedVirtualResource(uri));
		consoleObservableLogger.debug(`canSetWorkspaceTrust(): workspaceUris → ${workspaceUris}`);
		if (workspaceUris.length === 0) {
			return false;
		}

		// Untrusted workspace
		if (!this.isWorkspaceTrusted()) {
			return true;
		}

		// Trusted workspaces
		// Can only untrusted in the single folder scenario
		const workspaceIdentifier = toWorkspaceIdentifier(this._canonicalWorkspace);
		consoleObservableLogger.debug(`canSetWorkspaceTrust(): workspaceIdentifier → ${workspaceIdentifier}`);
		if (!isSingleFolderWorkspaceIdentifier(workspaceIdentifier)) {
			return false;
		}

		// Can only be untrusted in certain schemes
		if (workspaceIdentifier.uri.scheme !== Schemas.file && workspaceIdentifier.uri.scheme !== 'vscode-vfs') {
			return false;
		}

		// If the current folder isn't trusted directly, return false
		const trustInfo = this.doGetUriTrustInfo(workspaceIdentifier.uri);
		consoleObservableLogger.debug(`canSetWorkspaceTrust(): trustInfo → ${trustInfo}`);
		if (!trustInfo.trusted || !this.uriIdentityService.extUri.isEqual(workspaceIdentifier.uri, trustInfo.uri)) {
			return false;
		}

		// Check if the parent is also trusted
		if (this.canSetParentFolderTrust()) {
			const parentFolder = this.uriIdentityService.extUri.dirname(workspaceIdentifier.uri);
			consoleObservableLogger.debug(`canSetWorkspaceTrust(): parentFolder → ${parentFolder}`);
			const parentPathTrustInfo = this.doGetUriTrustInfo(parentFolder);
			if (parentPathTrustInfo.trusted) {
				return false;
			}
		}

		return true;
	}

	async setWorkspaceTrust(trusted: boolean): Promise<void> {
		// Empty workspace
		if (this.isEmptyWorkspace()) {
			consoleObservableLogger.debug(`>>> Entering setWorkspaceTrust(trusted=${trusted})`);
			await this.updateWorkspaceTrust(trusted);
			return;
		}

		const workspaceFolders = this.getWorkspaceUris();
		await this.setUrisTrust(workspaceFolders, trusted);
		consoleObservableLogger.debug(`setWorkspaceTrust(trusted=${trusted}): workspaceFolders → ${workspaceFolders}`);
	}

	async getUriTrustInfo(uri: URI): Promise<IWorkspaceTrustUriInfo> {
		// Return trusted when workspace trust is disabled
		if (!this.workspaceTrustEnablementService.isWorkspaceTrustEnabled()) {
			consoleObservableLogger.debug(`>>> Entering getUriTrustInfo(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting getUriTrustInfo(uri=${uri})`);
			return { trusted: true, uri };
		}

		// Uri is trusted automatically by the remote
		if (this.isTrustedByRemote(uri)) {
			return { trusted: true, uri };
		}

		return this.doGetUriTrustInfo(await this.getCanonicalUri(uri));
	}

	async setUrisTrust(uris: URI[], trusted: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUrisTrust(uris=${uris},trusted=${trusted})`);
		this.doSetUrisTrust(await Promise.all(uris.map(uri => this.getCanonicalUri(uri))), trusted);
		consoleObservableLogger.debug(`<<< Exiting setUrisTrust(uris=${uris},trusted=${trusted})`);
	}

	getTrustedUris(): URI[] {
		consoleObservableLogger.debug('>>> Entering getTrustedUris()');
		consoleObservableLogger.debug('<<< Exiting getTrustedUris()');
		return this._trustStateInfo.uriTrustInfo.map(info => info.uri);
	}

	async setTrustedUris(uris: URI[]): Promise<void> {
		this._trustStateInfo.uriTrustInfo = [];
		for (const uri of uris) {
			consoleObservableLogger.debug(`>>> Entering setTrustedUris(uris=${uris})`);
			const canonicalUri = await this.getCanonicalUri(uri);
			const cleanUri = this.uriIdentityService.extUri.removeTrailingPathSeparator(canonicalUri);
			consoleObservableLogger.debug(`setTrustedUris(uris=${uris}): canonicalUri → ${canonicalUri}`);
			consoleObservableLogger.debug(`setTrustedUris(uris=${uris}): cleanUri → ${cleanUri}`);
			let added = false;
			for (const addedUri of this._trustStateInfo.uriTrustInfo) {
				consoleObservableLogger.debug(`setTrustedUris(uris=${uris}): added → ${added}`);
				if (this.uriIdentityService.extUri.isEqual(addedUri.uri, cleanUri)) {
					added = true;
					break;
				}
			}

			if (added) {
				continue;
			}

			this._trustStateInfo.uriTrustInfo.push({
				trusted: true,
				uri: cleanUri
			});
		}

		await this.saveTrustInfo();
	}

	addWorkspaceTrustTransitionParticipant(participant: IWorkspaceTrustTransitionParticipant): IDisposable {
		consoleObservableLogger.debug(`>>> Entering addWorkspaceTrustTransitionParticipant(participant=${participant})`);
		consoleObservableLogger.debug(`<<< Exiting addWorkspaceTrustTransitionParticipant(participant=${participant})`);
		return this._trustTransitionManager.addWorkspaceTrustTransitionParticipant(participant);
	}

	//#endregion
}

export class WorkspaceTrustRequestService extends Disposable implements IWorkspaceTrustRequestService {
	_serviceBrand: undefined;

	private _openFilesTrustRequestPromise?: Promise<WorkspaceTrustUriResponse>;
	private _openFilesTrustRequestResolver?: (response: WorkspaceTrustUriResponse) => void;

	private readonly _resourcesTrustRequestPromises = new ResourceMap<Promise<boolean | undefined>>();
	private readonly _resourcesTrustRequestResolvers = new ResourceMap<(trusted: boolean | undefined) => void>();

	private _workspaceTrustRequestPromise?: Promise<boolean | undefined>;
	private _workspaceTrustRequestResolver?: (trusted: boolean | undefined) => void;

	private readonly _onDidInitiateOpenFilesTrustRequest = this._register(new Emitter<void>());
	readonly onDidInitiateOpenFilesTrustRequest = this._onDidInitiateOpenFilesTrustRequest.event;

	private readonly _onDidInitiateResourcesTrustRequest = this._register(new Emitter<ResourceTrustRequestOptions>());
	readonly onDidInitiateResourcesTrustRequest = this._onDidInitiateResourcesTrustRequest.event;

	private readonly _onDidInitiateWorkspaceTrustRequest = this._register(new Emitter<WorkspaceTrustRequestOptions | undefined>());
	readonly onDidInitiateWorkspaceTrustRequest = this._onDidInitiateWorkspaceTrustRequest.event;

	private readonly _onDidInitiateWorkspaceTrustRequestOnStartup = this._register(new Emitter<void>());
	readonly onDidInitiateWorkspaceTrustRequestOnStartup = this._onDidInitiateWorkspaceTrustRequestOnStartup.event;

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(configurationService=${configurationService},workspaceTrustManagementService=${workspaceTrustManagementService})`);
	}

	//#region Open file(s) trust request

	private get untrustedFilesSetting(): 'prompt' | 'open' | 'newWindow' {
		consoleObservableLogger.debug(`>>> Entering untrustedFilesSetting(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting untrustedFilesSetting(value=${value})`);
		return this.configurationService.getValue(WORKSPACE_TRUST_UNTRUSTED_FILES);
	}

	private set untrustedFilesSetting(value: 'prompt' | 'open' | 'newWindow') {
		this.configurationService.updateValue(WORKSPACE_TRUST_UNTRUSTED_FILES, value);
	}

	async completeOpenFilesTrustRequest(result: WorkspaceTrustUriResponse, saveResponse?: boolean): Promise<void> {
		if (!this._openFilesTrustRequestResolver) {
			consoleObservableLogger.debug(`>>> Entering completeOpenFilesTrustRequest(result=${result},saveResponse=${saveResponse})`);
			return;
		}

		// Set acceptsOutOfWorkspaceFiles
		if (result === WorkspaceTrustUriResponse.Open) {
			this.workspaceTrustManagementService.acceptsOutOfWorkspaceFiles = true;
		}

		// Save response
		if (saveResponse) {
			if (result === WorkspaceTrustUriResponse.Open) {
				this.untrustedFilesSetting = 'open';
			}

			consoleObservableLogger.debug(`completeOpenFilesTrustRequest(result=${result},saveResponse=${saveResponse}): this.untrustedFilesSetting → ${this.untrustedFilesSetting}`);
			if (result === WorkspaceTrustUriResponse.OpenInNewWindow) {
				this.untrustedFilesSetting = 'newWindow';
			}
		}

		// Resolve promise
		this._openFilesTrustRequestResolver(result);

		this._openFilesTrustRequestResolver = undefined;
		this._openFilesTrustRequestPromise = undefined;
		consoleObservableLogger.debug(`completeOpenFilesTrustRequest(result=${result},saveResponse=${saveResponse}): this._openFilesTrustRequestPromise → ${this._openFilesTrustRequestPromise}`);
	}

	async requestOpenFilesTrust(uris: URI[]): Promise<WorkspaceTrustUriResponse> {
		// If workspace is untrusted, there is no conflict
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			consoleObservableLogger.debug(`>>> Entering requestOpenFilesTrust(uris=${uris})`);
			consoleObservableLogger.debug(`<<< Exiting requestOpenFilesTrust(uris=${uris})`);
			return WorkspaceTrustUriResponse.Open;
		}

		const openFilesTrustInfo = await Promise.all(uris.map(uri => this.workspaceTrustManagementService.getUriTrustInfo(uri)));
		consoleObservableLogger.debug(`requestOpenFilesTrust(uris=${uris}): openFilesTrustInfo → ${openFilesTrustInfo}`);

		// If all uris are trusted, there is no conflict
		if (openFilesTrustInfo.map(info => info.trusted).every(trusted => trusted)) {
			return WorkspaceTrustUriResponse.Open;
		}

		// If user has setting, don't need to ask
		if (this.untrustedFilesSetting !== 'prompt') {
			if (this.untrustedFilesSetting === 'newWindow') {
				return WorkspaceTrustUriResponse.OpenInNewWindow;
			}

			if (this.untrustedFilesSetting === 'open') {
				return WorkspaceTrustUriResponse.Open;
			}
		}

		// If we already asked the user, don't need to ask again
		if (this.workspaceTrustManagementService.acceptsOutOfWorkspaceFiles) {
			return WorkspaceTrustUriResponse.Open;
		}

		// Create/return a promise
		if (!this._openFilesTrustRequestPromise) {
			this._openFilesTrustRequestPromise = new Promise<WorkspaceTrustUriResponse>(resolve => {
				this._openFilesTrustRequestResolver = resolve;
			});
		} else {
			consoleObservableLogger.debug(`requestOpenFilesTrust(uris=${uris}): this._openFilesTrustRequestResolver → ${this._openFilesTrustRequestResolver}`);
			return this._openFilesTrustRequestPromise;
		}

		this._onDidInitiateOpenFilesTrustRequest.fire();
		return this._openFilesTrustRequestPromise;
	}

	//#endregion

	//#region Resource(s) trust request

	async completeResourcesTrustRequest(uri: URI, result: WorkspaceTrustUriResponse): Promise<void> {
		const resolver = this._resourcesTrustRequestResolvers.get(uri);
		consoleObservableLogger.debug(`completeResourcesTrustRequest(uri=${uri},result=${result}): resolver → ${resolver}`);
		if (!resolver) {
			consoleObservableLogger.debug(`>>> Entering completeResourcesTrustRequest(uri=${uri},result=${result})`);
			consoleObservableLogger.debug(`<<< Exiting completeResourcesTrustRequest(uri=${uri},result=${result})`);
			return;
		}

		const trusted = result === WorkspaceTrustUriResponse.Open;
		await this.workspaceTrustManagementService.setUrisTrust([uri], trusted);

		resolver(trusted);

		this._resourcesTrustRequestResolvers.delete(uri);
		this._resourcesTrustRequestPromises.delete(uri);
	}

	async requestResourcesTrust(options: ResourceTrustRequestOptions): Promise<boolean | undefined> {
		// Check if all resources are already trusted
		const resourcesTrustInfo = await this.workspaceTrustManagementService.getUriTrustInfo(options.uri);
		consoleObservableLogger.debug(`requestResourcesTrust(options=${options}): resourcesTrustInfo → ${resourcesTrustInfo}`);
		if (resourcesTrustInfo.trusted) {
			consoleObservableLogger.debug(`>>> Entering requestResourcesTrust(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting requestResourcesTrust(options=${options})`);
			return true;
		}

		// Return existing promise for this URI
		const existingPromise = this._resourcesTrustRequestPromises.get(options.uri);
		consoleObservableLogger.debug(`requestResourcesTrust(options=${options}): existingPromise → ${existingPromise}`);
		if (existingPromise) {
			return existingPromise;
		}

		// Create a new promise for this URI
		const promise = new Promise<boolean | undefined>(resolve => {
			this._resourcesTrustRequestResolvers.set(options.uri, resolve);
		});
		this._resourcesTrustRequestPromises.set(options.uri, promise);
		consoleObservableLogger.debug(`requestResourcesTrust(options=${options}): promise → ${promise}`);
		this._onDidInitiateResourcesTrustRequest.fire(options);

		return promise;
	}

	//#endregion

	//#region Workspace trust request

	private resolveWorkspaceTrustRequest(trusted?: boolean): void {
		if (this._workspaceTrustRequestResolver) {
			consoleObservableLogger.debug(`>>> Entering resolveWorkspaceTrustRequest(trusted=${trusted})`);
			this._workspaceTrustRequestResolver(trusted ?? this.workspaceTrustManagementService.isWorkspaceTrusted());

			this._workspaceTrustRequestResolver = undefined;
			this._workspaceTrustRequestPromise = undefined;
			consoleObservableLogger.debug(`resolveWorkspaceTrustRequest(trusted=${trusted}): this._workspaceTrustRequestPromise → ${this._workspaceTrustRequestPromise}`);
			consoleObservableLogger.debug(`resolveWorkspaceTrustRequest(trusted=${trusted}): this._workspaceTrustRequestResolver → ${this._workspaceTrustRequestResolver}`);
		}
	}

	cancelWorkspaceTrustRequest(): void {
		if (this._workspaceTrustRequestResolver) {
			consoleObservableLogger.debug('>>> Entering cancelWorkspaceTrustRequest()');
			this._workspaceTrustRequestResolver(undefined);

			this._workspaceTrustRequestResolver = undefined;
			this._workspaceTrustRequestPromise = undefined;
			consoleObservableLogger.debug(`cancelWorkspaceTrustRequest(): this._workspaceTrustRequestResolver → ${this._workspaceTrustRequestResolver}`);
		}
	}

	async completeWorkspaceTrustRequest(trusted?: boolean): Promise<void> {
		if (trusted === undefined || trusted === this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			consoleObservableLogger.debug(`>>> Entering completeWorkspaceTrustRequest(trusted=${trusted})`);
			this.resolveWorkspaceTrustRequest(trusted);
			consoleObservableLogger.debug(`<<< Exiting completeWorkspaceTrustRequest(trusted=${trusted})`);
			return;
		}

		// Register one-time event handler to resolve the promise when workspace trust changed
		Event.once(this.workspaceTrustManagementService.onDidChangeTrust)(trusted => this.resolveWorkspaceTrustRequest(trusted));

		// Update storage, transition workspace state
		await this.workspaceTrustManagementService.setWorkspaceTrust(trusted);
	}

	async requestWorkspaceTrust(options?: WorkspaceTrustRequestOptions): Promise<boolean | undefined> {
		// Trusted workspace
		if (this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			consoleObservableLogger.debug(`>>> Entering requestWorkspaceTrust(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting requestWorkspaceTrust(options=${options})`);
			return this.workspaceTrustManagementService.isWorkspaceTrusted();
		}

		// Modal request
		if (!this._workspaceTrustRequestPromise) {
			// Create promise
			this._workspaceTrustRequestPromise = new Promise(resolve => {
				this._workspaceTrustRequestResolver = resolve;
			});
		} else {
			consoleObservableLogger.debug(`requestWorkspaceTrust(options=${options}): this._workspaceTrustRequestResolver → ${this._workspaceTrustRequestResolver}`);
			// Return existing promise
			return this._workspaceTrustRequestPromise;
		}

		this._onDidInitiateWorkspaceTrustRequest.fire(options);
		return this._workspaceTrustRequestPromise;
	}

	requestWorkspaceTrustOnStartup(): void {
		if (!this._workspaceTrustRequestPromise) {
			consoleObservableLogger.debug('>>> Entering requestWorkspaceTrustOnStartup()');
			// Create promise
			this._workspaceTrustRequestPromise = new Promise(resolve => {
				this._workspaceTrustRequestResolver = resolve;
			consoleObservableLogger.debug('<<< Exiting requestWorkspaceTrustOnStartup()');
			});
		}

		consoleObservableLogger.debug(`requestWorkspaceTrustOnStartup(): this._workspaceTrustRequestResolver → ${this._workspaceTrustRequestResolver}`);
		this._onDidInitiateWorkspaceTrustRequestOnStartup.fire();
	}

	//#endregion
}

class WorkspaceTrustTransitionManager extends Disposable {

	private readonly participants = new LinkedList<IWorkspaceTrustTransitionParticipant>();

	addWorkspaceTrustTransitionParticipant(participant: IWorkspaceTrustTransitionParticipant): IDisposable {
		const remove = this.participants.push(participant);
		return toDisposable(() => remove());
	}

	async participate(trusted: boolean): Promise<void> {
		for (const participant of this.participants) {
			consoleObservableLogger.debug(`>>> Entering participate(trusted=${trusted})`);
			await participant.participate(trusted);
			consoleObservableLogger.debug(`<<< Exiting participate(trusted=${trusted})`);
		}
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.participants.clear();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface WorkspaceTrustMementoData {
	acceptsOutOfWorkspaceFiles?: boolean;
	isEmptyWorkspaceTrusted?: boolean | undefined;
}

class WorkspaceTrustMemento {

	private readonly _memento?: Memento<WorkspaceTrustMementoData>;
	private readonly _mementoObject: WorkspaceTrustMementoData;

	private readonly _acceptsOutOfWorkspaceFilesKey = 'acceptsOutOfWorkspaceFiles';
	private readonly _isEmptyWorkspaceTrustedKey = 'isEmptyWorkspaceTrusted';

	constructor(storageService?: IStorageService) {
		consoleObservableLogger.debug(`>>> Entering constructor(storageService=${storageService})`);
		if (storageService) {
			this._memento = new Memento('workspaceTrust', storageService);
			this._mementoObject = this._memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this._mementoObject = {};
			consoleObservableLogger.debug(`constructor(storageService=${storageService}): this._mementoObject → ${this._mementoObject}`);
		}
	}

	get acceptsOutOfWorkspaceFiles(): boolean {
		return this._mementoObject[this._acceptsOutOfWorkspaceFilesKey] ?? false;
	}

	set acceptsOutOfWorkspaceFiles(value: boolean) {
		this._mementoObject[this._acceptsOutOfWorkspaceFilesKey] = value;

		this._memento?.saveMemento();
	}

	get isEmptyWorkspaceTrusted(): boolean | undefined {
		consoleObservableLogger.debug(`>>> Entering isEmptyWorkspaceTrusted(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting isEmptyWorkspaceTrusted(value=${value})`);
		return this._mementoObject[this._isEmptyWorkspaceTrustedKey];
	}

	set isEmptyWorkspaceTrusted(value: boolean | undefined) {
		this._mementoObject[this._isEmptyWorkspaceTrustedKey] = value;

		this._memento?.saveMemento();
	}
}

registerSingleton(IWorkspaceTrustRequestService, WorkspaceTrustRequestService, InstantiationType.Delayed);
