/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { workspace, WorkspaceFoldersChangeEvent, Uri, window, Event, EventEmitter, QuickPickItem, Disposable, SourceControl, SourceControlResourceGroup, TextEditor, Memento, commands, LogOutputChannel, l10n, ProgressLocation, WorkspaceFolder, ThemeIcon, ResourceTrustRequestOptions } from 'vscode';
import TelemetryReporter from '@vscode/extension-telemetry';
import { IRepositoryResolver, Repository, RepositoryState } from './repository';
import { memoize, sequentialize, debounce } from './decorators';
import { dispose, anyEvent, filterEvent, isDescendant, Limiter, pathEquals, toDisposable, eventToPromise } from './util';
import { Git } from './git';
import * as path from 'path';
import * as fs from 'fs';
import { fromGitUri } from './uri';
import type { APIState as State, CredentialsProvider, PushErrorHandler, PublishEvent, RemoteSourcePublisher, PostCommitCommandsProvider, BranchProtectionProvider, SourceControlHistoryItemDetailsProvider } from './api/git';
import logger from "./utils/logger.js";
import { Askpass } from './askpass';
import { IPushErrorHandlerRegistry } from './pushError';
import { ApiRepository } from './api/api1';
import { IRemoteSourcePublisherRegistry } from './remotePublisher';
import { IPostCommitCommandsProviderRegistry } from './postCommitCommands';
import { IBranchProtectionProviderRegistry } from './branchProtection';
import { ISourceControlHistoryItemDetailsProviderRegistry } from './historyItemDetailsProvider';
import { RepositoryCache } from './repositoryCache';

class RepositoryPick implements QuickPickItem {
	@memoize get label(): string {
		return path.basename(this.repository.root);
	}

	@memoize get description(): string {
		return [this.repository.headLabel, this.repository.syncLabel]
			.filter(l => !!l)
			.join(' ');
	}

	@memoize get iconPath(): ThemeIcon {
		switch (this.repository.kind) {
			case 'submodule':
				return new ThemeIcon('archive');
			case 'worktree':
				return new ThemeIcon('list-tree');
			default:
				return new ThemeIcon('repo');
		}
	}

	constructor(public readonly repository: Repository, public readonly index: number) { }
}

export interface ModelChangeEvent {
	repository: Repository;
	uri: Uri;
}

export interface OriginalResourceChangeEvent {
	repository: Repository;
	uri: Uri;
}

interface OpenRepository extends Disposable {
	repository: Repository;
}

class ClosedRepositoriesManager {

	private _repositories: Set<string>;
	get repositories(): string[] {
		return [...this._repositories.values()];
	}

	constructor(private readonly workspaceState: Memento) {
		logger.debug('>>> Entering constructor()');
		this._repositories = new Set<string>(workspaceState.get<string[]>('closedRepositories', []));
		this.onDidChangeRepositories();
		logger.debug('<<< Exiting constructor()');
	}

	addRepository(repository: string): void {
		logger.debug(`>>> Entering addRepository(repository=${repository})`);
		this._repositories.add(repository);
		this.onDidChangeRepositories();
		logger.debug(`<<< Exiting addRepository(repository=${repository})`);
	}

	deleteRepository(repository: string): boolean {
		const result = this._repositories.delete(repository);
		if (result) {
			logger.debug(`>>> Entering deleteRepository(repository=${repository})`);
			logger.debug(`<<< Exiting deleteRepository(repository=${repository})`);
			this.onDidChangeRepositories();
		}

		return result;
	}

	isRepositoryClosed(repository: string): boolean {
		logger.debug(`>>> Entering isRepositoryClosed(repository=${repository})`);
		logger.debug(`<<< Exiting isRepositoryClosed(repository=${repository})`);
		return this._repositories.has(repository);
	}

	private onDidChangeRepositories(): void {
		logger.debug('>>> Entering onDidChangeRepositories()');
		this.workspaceState.update('closedRepositories', [...this._repositories.values()]);
		commands.executeCommand('setContext', 'git.closedRepositoryCount', this._repositories.size);
		logger.debug('<<< Exiting onDidChangeRepositories()');
	}
}

class ParentRepositoriesManager {

	/**
	 * Key   - normalized path used in user interface
	 * Value - value indicating whether the repository should be opened
	 */
	private _repositories = new Set<string>;
	get repositories(): string[] {
		return [...this._repositories.values()];
	}

	constructor(private readonly globalState: Memento) {
		this.onDidChangeRepositories();
	}

	addRepository(repository: string): void {
		this._repositories.add(repository);
		this.onDidChangeRepositories();
		logger.debug(`>>> Entering addRepository(repository=${repository},path=${path})`);
		logger.debug(`<<< Exiting addRepository(repository=${repository},path=${path})`);
	}

	deleteRepository(repository: string): boolean {
		const result = this._repositories.delete(repository);
		if (result) {
			this.onDidChangeRepositories();
		}

		return result;
	}

	hasRepository(repository: string): boolean {
		logger.debug(`>>> Entering hasRepository(repository=${repository})`);
		logger.debug(`<<< Exiting hasRepository(repository=${repository})`);
		return this._repositories.has(repository);
	}

	openRepository(repository: string): void {
		logger.debug(`>>> Entering openRepository(repository=${repository})`);
		this.globalState.update(`parentRepository:${repository}`, true);
		this.deleteRepository(repository);
		logger.debug(`<<< Exiting openRepository(repository=${repository})`);
	}

	private onDidChangeRepositories(): void {
		commands.executeCommand('setContext', 'git.parentRepositoryCount', this._repositories.size);
	}
}

class UnsafeRepositoriesManager {

	/**
	 * Key   - normalized path used in user interface
	 * Value - path extracted from the output of the `git status` command
	 *         used when calling `git config --global --add safe.directory`
	 */
	private _repositories = new Map<string, string>();
	get repositories(): string[] {
		return [...this._repositories.keys()];
	}

	constructor() {
		this.onDidChangeRepositories();
	}

	addRepository(repository: string, path: string): void {
		this._repositories.set(repository, path);
		this.onDidChangeRepositories();
	}

	deleteRepository(repository: string): boolean {
		const result = this._repositories.delete(repository);
		if (result) {
			this.onDidChangeRepositories();
		}

		return result;
	}

	getRepositoryPath(repository: string): string | undefined {
		logger.debug(`>>> Entering getRepositoryPath(repository=${repository})`);
		logger.debug(`<<< Exiting getRepositoryPath(repository=${repository})`);
		return this._repositories.get(repository);
	}

	hasRepository(repository: string): boolean {
		return this._repositories.has(repository);
	}

	private onDidChangeRepositories(): void {
		commands.executeCommand('setContext', 'git.unsafeRepositoryCount', this._repositories.size);
	}
}

export class Model implements IRepositoryResolver, IBranchProtectionProviderRegistry, IRemoteSourcePublisherRegistry, IPostCommitCommandsProviderRegistry, IPushErrorHandlerRegistry, ISourceControlHistoryItemDetailsProviderRegistry {

	private _onDidOpenRepository = new EventEmitter<Repository>();
	readonly onDidOpenRepository: Event<Repository> = this._onDidOpenRepository.event;

	private _onDidCloseRepository = new EventEmitter<Repository>();
	readonly onDidCloseRepository: Event<Repository> = this._onDidCloseRepository.event;

	private _onDidChangeRepository = new EventEmitter<ModelChangeEvent>();
	readonly onDidChangeRepository: Event<ModelChangeEvent> = this._onDidChangeRepository.event;

	private _onDidChangeOriginalResource = new EventEmitter<OriginalResourceChangeEvent>();
	readonly onDidChangeOriginalResource: Event<OriginalResourceChangeEvent> = this._onDidChangeOriginalResource.event;

	private openRepositories: OpenRepository[] = [];
	get repositories(): Repository[] { return this.openRepositories.map(r => r.repository); }

	private possibleGitRepositoryPaths = new Set<string>();

	private _onDidChangeState = new EventEmitter<State>();
	readonly onDidChangeState = this._onDidChangeState.event;

	private _onDidPublish = new EventEmitter<PublishEvent>();
	readonly onDidPublish = this._onDidPublish.event;

	firePublishEvent(repository: Repository, branch?: string) {
		logger.debug('>>> Entering firePublishEvent()');
		this._onDidPublish.fire({ repository: new ApiRepository(repository), branch: branch });
		logger.debug('<<< Exiting firePublishEvent()');
	}

	private _state: State = 'uninitialized';
	get state(): State { return this._state; }

	setState(state: State): void {
		logger.debug(`>>> Entering setState(state=${state})`);
		this._state = state;
		this._onDidChangeState.fire(state);
		commands.executeCommand('setContext', 'git.state', state);
		logger.debug(`setState(state=${state}): this._state → ${this._state}`);
	}

	@memoize
	get isInitialized(): Promise<void> {
		if (this._state === 'initialized') {
			return Promise.resolve();
		}

		return eventToPromise(filterEvent(this.onDidChangeState, s => s === 'initialized') as Event<unknown>) as Promise<void>;
	}

	private remoteSourcePublishers = new Set<RemoteSourcePublisher>();

	private _onDidAddRemoteSourcePublisher = new EventEmitter<RemoteSourcePublisher>();
	readonly onDidAddRemoteSourcePublisher = this._onDidAddRemoteSourcePublisher.event;

	private _onDidRemoveRemoteSourcePublisher = new EventEmitter<RemoteSourcePublisher>();
	readonly onDidRemoveRemoteSourcePublisher = this._onDidRemoveRemoteSourcePublisher.event;

	private postCommitCommandsProviders = new Set<PostCommitCommandsProvider>();

	private _onDidChangePostCommitCommandsProviders = new EventEmitter<void>();
	readonly onDidChangePostCommitCommandsProviders = this._onDidChangePostCommitCommandsProviders.event;

	private branchProtectionProviders = new Map<string, Set<BranchProtectionProvider>>();

	private _onDidChangeBranchProtectionProviders = new EventEmitter<Uri>();
	readonly onDidChangeBranchProtectionProviders = this._onDidChangeBranchProtectionProviders.event;

	private pushErrorHandlers = new Set<PushErrorHandler>();
	private historyItemDetailsProviders = new Set<SourceControlHistoryItemDetailsProvider>();

	private _unsafeRepositoriesManager: UnsafeRepositoriesManager;
	get unsafeRepositories(): string[] {
		return this._unsafeRepositoriesManager.repositories;
	}

	private _parentRepositoriesManager: ParentRepositoriesManager;
	get parentRepositories(): string[] {
		return this._parentRepositoriesManager.repositories;
	}

	private _closedRepositoriesManager: ClosedRepositoriesManager;
	get closedRepositories(): string[] {
		return [...this._closedRepositoriesManager.repositories];
	}

	/**
	 * We maintain a map containing both the path and the canonical path of the
	 * workspace folders. We are doing this as `git.exe` expands the symbolic links
	 * while there are scenarios in which VS Code does not.
	 *
	 * Key   - path of the workspace folder
	 * Value - canonical path of the workspace folder
	 */
	private _workspaceFolders = new Map<string, string>();

	private readonly _repositoryCache: RepositoryCache;
	get repositoryCache(): RepositoryCache {
		return this._repositoryCache;
	}

	// Throttle initial repository.status() across repositories to avoid starving the ext host (#318279).
	private readonly _initialStatusLimiter = new Limiter<void>(5);

	private disposables: Disposable[] = [];

	constructor(readonly git: Git, private readonly askpass: Askpass, private globalState: Memento, readonly workspaceState: Memento, private logger: LogOutputChannel, private readonly telemetryReporter: TelemetryReporter) {
		// Repositories managers
		this._closedRepositoriesManager = new ClosedRepositoriesManager(workspaceState);
		this._parentRepositoriesManager = new ParentRepositoriesManager(globalState);
		this._unsafeRepositoriesManager = new UnsafeRepositoriesManager();

		workspace.onDidChangeWorkspaceFolders(this.onDidChangeWorkspaceFolders, this, this.disposables);
		workspace.onDidChangeWorkspaceTrustedFolders(this.onDidChangeWorkspaceTrustedFolders, this, this.disposables);
		window.onDidChangeVisibleTextEditors(this.onDidChangeVisibleTextEditors, this, this.disposables);
		window.onDidChangeActiveTextEditor(this.onDidChangeActiveTextEditor, this, this.disposables);
		workspace.onDidChangeConfiguration(this.onDidChangeConfiguration, this, this.disposables);

		const fsWatcher = workspace.createFileSystemWatcher('**');
		logger.debug(`constructor(): fsWatcher → ${fsWatcher}`);
		this.disposables.push(fsWatcher);

		const onWorkspaceChange = anyEvent(fsWatcher.onDidChange, fsWatcher.onDidCreate, fsWatcher.onDidDelete);
		logger.debug(`constructor(): onWorkspaceChange → ${onWorkspaceChange}`);
		const onGitRepositoryChange = filterEvent(onWorkspaceChange, uri => /\/\.git/.test(uri.path));
		logger.debug(`constructor(): onGitRepositoryChange → ${onGitRepositoryChange}`);
		const onPossibleGitRepositoryChange = filterEvent(onGitRepositoryChange, uri => !this.getRepository(uri));
		onPossibleGitRepositoryChange(this.onPossibleGitRepositoryChange, this, this.disposables);

		this.setState('uninitialized');
		this.doInitialScan().finally(() => this.setState('initialized'));
		this._repositoryCache = new RepositoryCache(globalState, logger);
	}

	private async doInitialScan(): Promise<void> {
		this.logger.info('[Model][doInitialScan] Initial repository scan started');

		const config = workspace.getConfiguration('git');
		logger.debug(`doInitialScan(): config → ${config}`);
		const autoRepositoryDetection = config.get<boolean | 'subFolders' | 'openEditors'>('autoRepositoryDetection');
		logger.debug(`doInitialScan(): autoRepositoryDetection → ${autoRepositoryDetection}`);
		const parentRepositoryConfig = config.get<'always' | 'never' | 'prompt'>('openRepositoryInParentFolders', 'prompt');
		logger.debug(`doInitialScan(): parentRepositoryConfig → ${parentRepositoryConfig}`);

		this.logger.trace(`[Model][doInitialScan] Settings: autoRepositoryDetection=${autoRepositoryDetection}, openRepositoryInParentFolders=${parentRepositoryConfig}`);

		// Initial repository scan function
		const initialScanFn = () => Promise.all([
			this.onDidChangeWorkspaceFolders({ added: workspace.workspaceFolders || [], removed: [] }),
			this.onDidChangeVisibleTextEditors(window.visibleTextEditors),
			this.scanWorkspaceFolders()
		]);

		if (config.get<boolean>('showProgress', true)) {
			await window.withProgress({ location: ProgressLocation.SourceControl }, initialScanFn);
		} else {
			await initialScanFn();
		}

		if (this.parentRepositories.length !== 0 &&
			parentRepositoryConfig === 'prompt') {
			// Parent repositories notification
			this.showParentRepositoryNotification();
		} else if (this.unsafeRepositories.length !== 0) {
			// Unsafe repositories notification
			this.showUnsafeRepositoryNotification();
		}

		/* __GDPR__
			"git.repositoryInitialScan" : {
				"owner": "lszomoru",
				"autoRepositoryDetection": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "Setting that controls the initial repository scan" },
				"repositoryCount": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true, "comment": "Number of repositories opened during initial repository scan" }
			}
		*/
		this.telemetryReporter.sendTelemetryEvent('git.repositoryInitialScan', { autoRepositoryDetection: String(autoRepositoryDetection) }, { repositoryCount: this.openRepositories.length });
		this.logger.info(`[Model][doInitialScan] Initial repository scan completed - repositories (${this.repositories.length}), closed repositories (${this.closedRepositories.length}), parent repositories (${this.parentRepositories.length}), unsafe repositories (${this.unsafeRepositories.length})`);
	}

	/**
	 * Scans each workspace folder, looking for git repositories. By
	 * default it scans one level deep but that can be changed using
	 * the git.repositoryScanMaxDepth setting.
	 */
	private async scanWorkspaceFolders(): Promise<void> {
		try {
			const config = workspace.getConfiguration('git');
			logger.debug(`scanWorkspaceFolders(): config → ${config}`);
			const autoRepositoryDetection = config.get<boolean | 'subFolders' | 'openEditors'>('autoRepositoryDetection');
			logger.debug(`scanWorkspaceFolders(): autoRepositoryDetection → ${autoRepositoryDetection}`);

			if (autoRepositoryDetection !== true && autoRepositoryDetection !== 'subFolders') {
				logger.debug('>>> Entering scanWorkspaceFolders()');
				logger.debug('<<< Exiting scanWorkspaceFolders()');
				return;
			}

			await Promise.all((workspace.workspaceFolders || []).map(async folder => {
				const root = folder.uri.fsPath;
				this.logger.trace(`[Model][scanWorkspaceFolders] Workspace folder: ${root}`);

				// Workspace folder children
				const repositoryScanMaxDepth = (workspace.isTrusted ? workspace.getConfiguration('git', folder.uri) : config).get<number>('repositoryScanMaxDepth', 1);
				logger.debug(`scanWorkspaceFolders(): repositoryScanMaxDepth → ${repositoryScanMaxDepth}`);
				const repositoryScanIgnoredFolders = (workspace.isTrusted ? workspace.getConfiguration('git', folder.uri) : config).get<string[]>('repositoryScanIgnoredFolders', []);
				logger.debug(`scanWorkspaceFolders(): repositoryScanIgnoredFolders → ${repositoryScanIgnoredFolders}`);

				const subfolders = new Set(await this.traverseWorkspaceFolder(root, repositoryScanMaxDepth, repositoryScanIgnoredFolders));
				logger.debug(`scanWorkspaceFolders(): subfolders → ${subfolders}`);

				// Repository scan folders
				const scanPaths = (workspace.isTrusted ? workspace.getConfiguration('git', folder.uri) : config).get<string[]>('scanRepositories') || [];
				logger.debug(`scanWorkspaceFolders(): scanPaths → ${scanPaths}`);
				this.logger.trace(`[Model][scanWorkspaceFolders] Workspace scan settings: repositoryScanMaxDepth=${repositoryScanMaxDepth}; repositoryScanIgnoredFolders=[${repositoryScanIgnoredFolders.join(', ')}]; scanRepositories=[${scanPaths.join(', ')}]`);

				for (const scanPath of scanPaths) {
					if (scanPath === '.git') {
						this.logger.trace('[Model][scanWorkspaceFolders] \'.git\' not supported in \'git.scanRepositories\' setting.');
						continue;
					}

					if (path.isAbsolute(scanPath)) {
						const notSupportedMessage = l10n.t('Absolute paths not supported in "git.scanRepositories" setting.');
						logger.debug(`scanWorkspaceFolders(): notSupportedMessage → ${notSupportedMessage}`);
						this.logger.warn(`[Model][scanWorkspaceFolders] ${notSupportedMessage}`);
						console.warn(notSupportedMessage);
						continue;
					}

					subfolders.add(path.join(root, scanPath));
				}

				this.logger.trace(`[Model][scanWorkspaceFolders] Workspace scan sub folders: [${[...subfolders].join(', ')}]`);
				await Promise.all([...subfolders].map(f => this.openRepository(f)));
			}));
		}
		catch (err) {
			this.logger.warn(`[Model][scanWorkspaceFolders] Error: ${err}`);
		}
	}

	private async traverseWorkspaceFolder(workspaceFolder: string, maxDepth: number, repositoryScanIgnoredFolders: string[]): Promise<string[]> {
		const result: string[] = [];
		const foldersToTravers = [{ path: workspaceFolder, depth: 0 }];

		while (foldersToTravers.length > 0) {
			logger.debug(`>>> Entering traverseWorkspaceFolder(workspaceFolder=${workspaceFolder},maxDepth=${maxDepth},repositoryScanIgnoredFolders=${repositoryScanIgnoredFolders})`);
			const currentFolder = foldersToTravers.shift()!;

			logger.debug(`traverseWorkspaceFolder(workspaceFolder=${workspaceFolder},maxDepth=${maxDepth},repositoryScanIgnoredFolders=${repositoryScanIgnoredFolders}): currentFolder → ${currentFolder}`);
			const children: fs.Dirent[] = [];
			try {
				children.push(...await fs.promises.readdir(currentFolder.path, { withFileTypes: true }));

				if (currentFolder.depth !== 0) {
					result.push(currentFolder.path);
				}
			}
			catch (err) {
				this.logger.warn(`[Model][traverseWorkspaceFolder] Unable to read workspace folder '${currentFolder.path}': ${err}`);
				continue;
			}

			if (currentFolder.depth < maxDepth || maxDepth === -1) {
				const childrenFolders = children
					.filter(dirent =>
						dirent.isDirectory() && dirent.name !== '.git' &&
						!repositoryScanIgnoredFolders.find(f => pathEquals(dirent.name, f)))
					.map(dirent => path.join(currentFolder.path, dirent.name));

				foldersToTravers.push(...childrenFolders.map(folder => {
					return { path: folder, depth: currentFolder.depth + 1 };
				}));
			logger.debug(`<<< Exiting traverseWorkspaceFolder(workspaceFolder=${workspaceFolder},maxDepth=${maxDepth},repositoryScanIgnoredFolders=${repositoryScanIgnoredFolders})`);
			}
		}

		return result;
	}

	private onPossibleGitRepositoryChange(uri: Uri): void {
		const config = workspace.getConfiguration('git');
		logger.debug(`onPossibleGitRepositoryChange(uri=${uri}): config → ${config}`);
		const autoRepositoryDetection = config.get<boolean | 'subFolders' | 'openEditors'>('autoRepositoryDetection');
		logger.debug(`onPossibleGitRepositoryChange(uri=${uri}): autoRepositoryDetection → ${autoRepositoryDetection}`);

		if (autoRepositoryDetection === false) {
			logger.debug(`>>> Entering onPossibleGitRepositoryChange(uri=${uri})`);
			logger.debug(`<<< Exiting onPossibleGitRepositoryChange(uri=${uri})`);
			return;
		}

		this.eventuallyScanPossibleGitRepository(uri.fsPath.replace(/\.git.*$/, ''));
	}

	private eventuallyScanPossibleGitRepository(path: string) {
		logger.debug('>>> Entering eventuallyScanPossibleGitRepository()');
		this.possibleGitRepositoryPaths.add(path);
		this.eventuallyScanPossibleGitRepositories();
		logger.debug('<<< Exiting eventuallyScanPossibleGitRepository()');
	}

	@debounce(500)
	private eventuallyScanPossibleGitRepositories(): void {
		for (const path of this.possibleGitRepositoryPaths) {
			logger.debug('>>> Entering eventuallyScanPossibleGitRepositories()');
			logger.debug('<<< Exiting eventuallyScanPossibleGitRepositories()');
			this.openRepository(path);
		}

		this.possibleGitRepositoryPaths.clear();
	}

	private async onDidChangeWorkspaceFolders({ added, removed }: WorkspaceFoldersChangeEvent): Promise<void> {
		try {
			const possibleRepositoryFolders = added
				.filter(folder => !this.getOpenRepository(folder.uri));

			const activeRepositoriesList = window.visibleTextEditors
				.map(editor => this.getRepository(editor.document.uri))
				.filter(repository => !!repository) as Repository[];

			const activeRepositories = new Set<Repository>(activeRepositoriesList);
			logger.debug(`onDidChangeWorkspaceFolders(): activeRepositories → ${activeRepositories}`);
			const openRepositoriesToDispose = removed
				.map(folder => this.getOpenRepository(folder.uri))
				.filter(r => !!r)
				.filter(r => !activeRepositories.has(r!.repository))
				.filter(r => !(workspace.workspaceFolders || []).some(f => isDescendant(f.uri.fsPath, r!.repository.root))) as OpenRepository[];

			openRepositoriesToDispose.forEach(r => r.dispose());
			this.logger.trace(`[Model][onDidChangeWorkspaceFolders] Workspace folders: [${possibleRepositoryFolders.map(p => p.uri.fsPath).join(', ')}]`);
			await Promise.all(possibleRepositoryFolders.map(p => this.openRepository(p.uri.fsPath)));
		}
		catch (err) {
			logger.debug('>>> Entering onDidChangeWorkspaceFolders()');
			this.logger.warn(`[Model][onDidChangeWorkspaceFolders] Error: ${err}`);
			logger.debug('<<< Exiting onDidChangeWorkspaceFolders()');
		}
	}

	private async onDidChangeWorkspaceTrustedFolders(): Promise<void> {
		try {
			const openRepositoriesToDispose: OpenRepository[] = [];

			for (const openRepository of this.openRepositories) {
				logger.debug('>>> Entering onDidChangeWorkspaceTrustedFolders()');
				const dotGitPath = openRepository.repository.dotGit.commonPath ?? openRepository.repository.dotGit.path;
				const isTrusted = await workspace.isResourceTrusted(Uri.file(path.dirname(dotGitPath)));
				logger.debug(`onDidChangeWorkspaceTrustedFolders(): dotGitPath → ${dotGitPath}`);
				logger.debug(`onDidChangeWorkspaceTrustedFolders(): isTrusted → ${isTrusted}`);

				if (!isTrusted) {
					openRepositoriesToDispose.push(openRepository);
					this.logger.trace(`[Model][onDidChangeWorkspaceTrustedFolders] Repository is no longer trusted: ${openRepository.repository.root}`);
				logger.debug('<<< Exiting onDidChangeWorkspaceTrustedFolders()');
				}
			}

			openRepositoriesToDispose.forEach(r => r.dispose());
		}
		catch (err) {
			this.logger.warn(`[Model][onDidChangeWorkspaceTrustedFolders] Error: ${err}`);
		}
	}

	private onDidChangeConfiguration(): void {
		logger.debug('>>> Entering onDidChangeConfiguration()');
		const possibleRepositoryFolders = (workspace.workspaceFolders || [])
			.filter(folder => workspace.getConfiguration('git', folder.uri).get<boolean>('enabled') === true)
			.filter(folder => !this.getOpenRepository(folder.uri));

		logger.debug(`onDidChangeConfiguration(): possibleRepositoryFolders → ${possibleRepositoryFolders}`);
		const openRepositoriesToDispose = this.openRepositories
			.map(repository => ({ repository, root: Uri.file(repository.repository.root) }))
			.filter(({ root }) => workspace.getConfiguration('git', root).get<boolean>('enabled') !== true)
			.map(({ repository }) => repository);

		this.logger.trace(`[Model][onDidChangeConfiguration] Workspace folders: [${possibleRepositoryFolders.map(p => p.uri.fsPath).join(', ')}]`);
		possibleRepositoryFolders.forEach(p => this.openRepository(p.uri.fsPath));
		openRepositoriesToDispose.forEach(r => r.dispose());
		logger.debug('<<< Exiting onDidChangeConfiguration()');
	}

	private async onDidChangeVisibleTextEditors(editors: readonly TextEditor[]): Promise<void> {
		try {
			if (!workspace.isTrusted) {
				logger.debug(`>>> Entering onDidChangeVisibleTextEditors(editors=${editors})`);
				this.logger.trace('[Model][onDidChangeVisibleTextEditors] Workspace is not trusted.');
				logger.debug(`<<< Exiting onDidChangeVisibleTextEditors(editors=${editors})`);
				return;
			}

			const config = workspace.getConfiguration('git');
			logger.debug(`onDidChangeVisibleTextEditors(editors=${editors}): config → ${config}`);
			const autoRepositoryDetection = config.get<boolean | 'subFolders' | 'openEditors'>('autoRepositoryDetection');
			logger.debug(`onDidChangeVisibleTextEditors(editors=${editors}): autoRepositoryDetection → ${autoRepositoryDetection}`);

			if (autoRepositoryDetection !== true && autoRepositoryDetection !== 'openEditors') {
				return;
			}

			await Promise.all(editors.map(async editor => {
				const uri = editor.document.uri;

				if (uri.scheme !== 'file') {
					return;
				}

				const repository = this.getRepository(uri);
				logger.debug(`onDidChangeVisibleTextEditors(editors=${editors}): repository → ${repository}`);

				if (repository) {
					this.logger.trace(`[Model][onDidChangeVisibleTextEditors] Repository for editor resource ${uri.fsPath} already exists: ${repository.root}`);
					return;
				}

				this.logger.trace(`[Model][onDidChangeVisibleTextEditors] Open repository for editor resource ${uri.fsPath}`);
				await this.openRepository(path.dirname(uri.fsPath));
			}));
		}
		catch (err) {
			this.logger.warn(`[Model][onDidChangeVisibleTextEditors] Error: ${err}`);
		}
	}

	private onDidChangeActiveTextEditor(): void {
		const textEditor = window.activeTextEditor;

		if (textEditor === undefined) {
			logger.debug('>>> Entering onDidChangeActiveTextEditor()');
			commands.executeCommand('setContext', 'git.activeResourceHasUnstagedChanges', false);
			commands.executeCommand('setContext', 'git.activeResourceHasStagedChanges', false);
			commands.executeCommand('setContext', 'git.activeResourceHasMergeConflicts', false);
			logger.debug('<<< Exiting onDidChangeActiveTextEditor()');
			return;
		}

		const repository = this.getRepository(textEditor.document.uri);
		logger.debug(`onDidChangeActiveTextEditor(): repository → ${repository}`);
		if (!repository) {
			commands.executeCommand('setContext', 'git.activeResourceHasUnstagedChanges', false);
			commands.executeCommand('setContext', 'git.activeResourceHasStagedChanges', false);
			commands.executeCommand('setContext', 'git.activeResourceHasMergeConflicts', false);
			return;
		}

		const indexResource = repository.indexGroup.resourceStates
			.find(resource => pathEquals(resource.resourceUri.fsPath, textEditor.document.uri.fsPath));
		const workingTreeResource = repository.workingTreeGroup.resourceStates
			.find(resource => pathEquals(resource.resourceUri.fsPath, textEditor.document.uri.fsPath));
		const mergeChangesResource = repository.mergeGroup.resourceStates
			.find(resource => pathEquals(resource.resourceUri.fsPath, textEditor.document.uri.fsPath));
		const hasMergeConflicts = mergeChangesResource ? /^(<{7,}|={7,}|>{7,})/m.test(textEditor.document.getText()) : false;
		logger.debug(`onDidChangeActiveTextEditor(): hasMergeConflicts → ${hasMergeConflicts}`);

		commands.executeCommand('setContext', 'git.activeResourceHasStagedChanges', indexResource !== undefined);
		commands.executeCommand('setContext', 'git.activeResourceHasUnstagedChanges', workingTreeResource !== undefined);
		commands.executeCommand('setContext', 'git.activeResourceHasMergeConflicts', hasMergeConflicts);
	}

	@sequentialize
	async openRepository(repoPath: string, openIfClosed = false, openIfParent = false): Promise<void> {
		this.logger.trace(`[Model][openRepository] Repository: ${repoPath}`);
		const existingRepository = await this.getRepositoryExact(repoPath);
		if (existingRepository) {
			logger.debug(`>>> Entering openRepository(repoPath=${repoPath},openIfClosed=${openIfClosed},openIfParent=${openIfParent})`);
			this.logger.trace(`[Model][openRepository] Repository for path ${repoPath} already exists: ${existingRepository.root}`);
			return;
		}

		const config = workspace.getConfiguration('git', Uri.file(repoPath));
		const enabled = config.get<boolean>('enabled') === true;

		if (!enabled) {
			this.logger.trace('[Model][openRepository] Git is not enabled');
			return;
		}

		try {
			const { repositoryRoot, unsafeRepositoryMatch } = await this.getRepositoryRoot(repoPath);
			this.logger.trace(`[Model][openRepository] Repository root for path ${repoPath} is: ${repositoryRoot}`);

			const existingRepository = await this.getRepositoryExact(repositoryRoot);
			if (existingRepository) {
				this.logger.trace(`[Model][openRepository] Repository for path ${repositoryRoot} already exists: ${existingRepository.root}`);
				return;
			}

			if (this.shouldRepositoryBeIgnored(repositoryRoot)) {
				this.logger.trace(`[Model][openRepository] Repository for path ${repositoryRoot} is ignored`);
				return;
			}

			// Handle git repositories that are in parent folders
			const parentRepositoryConfig = config.get<'always' | 'never' | 'prompt'>('openRepositoryInParentFolders', 'prompt');
			if (parentRepositoryConfig !== 'always' && this.globalState.get<boolean>(`parentRepository:${repositoryRoot}`) !== true) {
				const isRepositoryOutsideWorkspace = await this.isRepositoryOutsideWorkspace(repositoryRoot);
				if (!openIfParent && isRepositoryOutsideWorkspace) {
					this.logger.trace(`[Model][openRepository] Repository in parent folder: ${repositoryRoot}`);

					if (!this._parentRepositoriesManager.hasRepository(repositoryRoot)) {
						// Show a notification if the parent repository is opened after the initial scan
						if (this.state === 'initialized' && parentRepositoryConfig === 'prompt') {
							this.showParentRepositoryNotification();
						}

						this._parentRepositoriesManager.addRepository(repositoryRoot);
					}

					logger.debug(`>>> Entering isRepositoryOutsideWorkspace(repositoryPath=${repositoryPath})`);
					logger.debug(`<<< Exiting isRepositoryOutsideWorkspace(repositoryPath=${repositoryPath})`);
					return;
				}
			}

			// Handle unsafe repositories
			if (unsafeRepositoryMatch && unsafeRepositoryMatch.length === 3) {
				this.logger.trace(`[Model][openRepository] Unsafe repository: ${repositoryRoot}`);

				// Show a notification if the unsafe repository is opened after the initial scan
				if (this._state === 'initialized' && !this._unsafeRepositoriesManager.hasRepository(repositoryRoot)) {
					this.showUnsafeRepositoryNotification();
				}

				this._unsafeRepositoriesManager.addRepository(repositoryRoot, unsafeRepositoryMatch[2]);

				return;
			}

			// Handle repositories that were closed by the user
			if (!openIfClosed && this._closedRepositoriesManager.isRepositoryClosed(repositoryRoot)) {
				this.logger.trace(`[Model][openRepository] Repository for path ${repositoryRoot} is closed`);
				return;
			}

			// Get .git path and real path
			const [dotGit, repositoryRootRealPath] = await Promise.all([this.git.getRepositoryDotGit(repositoryRoot), this.getRepositoryRootRealPath(repositoryRoot)]);

			// Check that the folder containing the .git folder is trusted
			const dotGitPath = dotGit.commonPath ?? dotGit.path;
			const result = await workspace.requestResourceTrust({
				message: l10n.t('You are opening a repository from a location that is not trusted. Do you trust the authors of the files in the repository you are opening?'),
				uri: Uri.file(path.dirname(dotGitPath)),
			} satisfies ResourceTrustRequestOptions);

			if (!result) {
				this.logger.trace(`[Model][openRepository] Repository folder is not trusted: ${path.dirname(dotGitPath)}`);
				return;
			}

			// Open repository
			const gitRepository = this.git.open(repositoryRoot, repositoryRootRealPath, dotGit, this.logger);
			const repository = new Repository(gitRepository, this, this, this, this, this, this, this.globalState, this.logger, this.telemetryReporter, this._repositoryCache);

			this.open(repository);
			this._closedRepositoriesManager.deleteRepository(repository.root);

			this.logger.info(`[Model][openRepository] Opened repository (path): ${repository.root}`);
			this.logger.info(`[Model][openRepository] Opened repository (real path): ${repository.rootRealPath ?? repository.root}`);
			this.logger.info(`[Model][openRepository] Opened repository (kind): ${gitRepository.kind}`);

			// Do not await this, we want SCM to know about the repo asap.
			const startTime: number = Date.now();
			this._initialStatusLimiter.queue(() => repository.status()).then(() => {
				this._repositoryCache.update(repository.remotes, [], repository.root);
			});
		} catch (err) {
			// noop
			this.logger.trace(`[Model][openRepository] Opening repository for path='${repoPath}' failed. Error:${err}`);
			logger.debug(`<<< Exiting openRepository(repoPath=${repoPath},openIfClosed=${openIfClosed},openIfParent=${openIfParent})`);
		}
	}

	async openParentRepository(repoPath: string): Promise<void> {
		logger.debug(`>>> Entering openParentRepository(repoPath=${repoPath})`);
		this._parentRepositoriesManager.openRepository(repoPath);
		await this.openRepository(repoPath);
		logger.debug(`<<< Exiting openParentRepository(repoPath=${repoPath})`);
	}

	private async getRepositoryRoot(repoPath: string): Promise<{ repositoryRoot: string; unsafeRepositoryMatch: RegExpMatchArray | null }> {
		try {
			const rawRoot = await this.git.getRepositoryRoot(repoPath);
			logger.debug(`getRepositoryRoot(repoPath=${repoPath}): rawRoot → ${rawRoot}`);

			// This can happen whenever `path` has the wrong case sensitivity in case
			// insensitive file systems https://github.com/microsoft/vscode/issues/33498
			return { repositoryRoot: Uri.file(rawRoot).fsPath, unsafeRepositoryMatch: null };
		} catch (err) {
			logger.debug(`>>> Entering getRepositoryRoot(repoPath=${repoPath})`);
			// Handle unsafe repository
			logger.error(`Exception in getRepositoryRoot(repoPath=${repoPath}): ${(err as Error).message}`, err);
			const unsafeRepositoryMatch = /^fatal: detected dubious ownership in repository at \'([^']+)\'[\s\S]*git config --global --add safe\.directory '?([^'\n]+)'?$/m.exec(err.stderr);
			if (unsafeRepositoryMatch && unsafeRepositoryMatch.length === 3) {
				logger.debug(`getRepositoryRoot(repoPath=${repoPath}): unsafeRepositoryMatch → ${unsafeRepositoryMatch}`);
				return { repositoryRoot: path.normalize(unsafeRepositoryMatch[1]), unsafeRepositoryMatch };
			}

			throw err;
		}
	}

	private async getRepositoryRootRealPath(repositoryRoot: string): Promise<string | undefined> {
		try {
			const repositoryRootRealPath = await fs.promises.realpath(repositoryRoot);
			return !pathEquals(repositoryRoot, repositoryRootRealPath) ? repositoryRootRealPath : undefined;
		} catch (err) {
			logger.debug(`>>> Entering getRepositoryRootRealPath(repositoryRoot=${repositoryRoot})`);
			this.logger.warn(`[Model][getRepositoryRootRealPath] Failed to get repository realpath for "${repositoryRoot}": ${err}`);
			logger.debug(`<<< Exiting getRepositoryRootRealPath(repositoryRoot=${repositoryRoot})`);
			return undefined;
		}
	}

	private shouldRepositoryBeIgnored(repositoryRoot: string): boolean {
		const config = workspace.getConfiguration('git');
		logger.debug(`shouldRepositoryBeIgnored(repositoryRoot=${repositoryRoot}): config → ${config}`);
		const ignoredRepos = config.get<string[]>('ignoredRepositories') || [];
		logger.debug(`shouldRepositoryBeIgnored(repositoryRoot=${repositoryRoot}): ignoredRepos → ${ignoredRepos}`);

		for (const ignoredRepo of ignoredRepos) {
			logger.debug(`>>> Entering shouldRepositoryBeIgnored(repositoryRoot=${repositoryRoot})`);
			if (path.isAbsolute(ignoredRepo)) {
				if (pathEquals(ignoredRepo, repositoryRoot)) {
					return true;
				}
			} else {
				for (const folder of workspace.workspaceFolders || []) {
					if (pathEquals(path.join(folder.uri.fsPath, ignoredRepo), repositoryRoot)) {
						return true;
					}
				}
			logger.debug(`<<< Exiting shouldRepositoryBeIgnored(repositoryRoot=${repositoryRoot})`);
			}
		}

		return false;
	}

	private open(repository: Repository): void {
		this.logger.trace(`[Model][open] Repository: ${repository.root}`);

		const onDidDisappearRepository = filterEvent(repository.onDidChangeState, state => state === RepositoryState.Disposed);
		const disappearListener = onDidDisappearRepository(() => dispose());
		const startTime: number = Date.now();
		const disposeParentListener = repository.sourceControl.onDidDisposeParent(() => dispose());
		const changeListener = repository.onDidChangeRepository(uri => this._onDidChangeRepository.fire({ repository, uri }));
		logger.info(`open(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
		const originalResourceChangeListener = repository.onDidChangeOriginalResource(uri => this._onDidChangeOriginalResource.fire({ repository, uri }));

		const shouldDetectSubmodules = workspace
			.getConfiguration('git', Uri.file(repository.root))
			.get<boolean>('detectSubmodules') as boolean;

		const submodulesLimit = workspace
			.getConfiguration('git', Uri.file(repository.root))
			.get<number>('detectSubmodulesLimit') as number;

		const shouldDetectWorktrees = workspace
			.getConfiguration('git', Uri.file(repository.root))
			.get<boolean>('detectWorktrees') as boolean;

		const worktreesLimit = workspace
			.getConfiguration('git', Uri.file(repository.root))
			.get<number>('detectWorktreesLimit') as number;

		const checkForSubmodules = () => {
			logger.debug(`>>> Entering open(repository=${repository})`);
			if (!shouldDetectSubmodules) {
				logger.debug('>>> Entering checkForSubmodules()');
				this.logger.trace('[Model][open] Automatic detection of git submodules is not enabled.');
				logger.debug('<<< Exiting checkForSubmodules()');
				return;
			}

			if (repository.submodules.length > submodulesLimit) {
				window.showWarningMessage(l10n.t('The "{0}" repository has {1} submodules which won\'t be opened automatically. You can still open each one individually by opening a file within.', path.basename(repository.root), repository.submodules.length));
				statusListener.dispose();
			}

			repository.submodules
				.slice(0, submodulesLimit)
				.map(r => path.join(repository.root, r.path))
				.forEach(p => {
					this.logger.trace(`[Model][open] Opening submodule: '${p}'`);
					this.eventuallyScanPossibleGitRepository(p);
			logger.debug(`<<< Exiting open(repository=${repository})`);
				});
		};

		const checkForWorktrees = () => {
			logger.debug('>>> Entering checkForWorktrees()');
			if (!shouldDetectWorktrees) {
				this.logger.trace('[Model][open] Automatic detection of git worktrees is not enabled.');
				return;
			}

			if (repository.kind === 'worktree') {
				this.logger.trace('[Model][open] Automatic detection of git worktrees is not skipped.');
				logger.debug('<<< Exiting checkForWorktrees()');
				return;
			}

			if (repository.worktrees.length > worktreesLimit) {
				window.showWarningMessage(l10n.t('The "{0}" repository has {1} worktrees which won\'t be opened automatically. You can still open each one individually by opening a file within.', path.basename(repository.root), repository.worktrees.length));
				statusListener.dispose();
			}

			repository.worktrees
				.slice(0, worktreesLimit)
				.forEach(w => {
					this.logger.trace(`[Model][open] Opening worktree: '${w.path}'`);
					this.eventuallyScanPossibleGitRepository(w.path);
				});
		};

		const updateMergeChanges = () => {
			logger.debug('>>> Entering updateMergeChanges()');
			// set mergeChanges context
			const mergeChanges: Uri[] = [];
			for (const { repository } of this.openRepositories.values()) {
				for (const state of repository.mergeGroup.resourceStates) {
					mergeChanges.push(state.resourceUri);
					logger.debug('<<< Exiting updateMergeChanges()');
				}
			}
			commands.executeCommand('setContext', 'git.mergeChanges', mergeChanges);
		};

		const statusListener = repository.onDidRunGitStatus(() => {
			checkForSubmodules();
			checkForWorktrees();
			updateMergeChanges();
			this.onDidChangeActiveTextEditor();
		});
		checkForSubmodules();
		checkForWorktrees();
		this.onDidChangeActiveTextEditor();

		const updateOperationInProgressContext = () => {
			logger.debug('>>> Entering updateOperationInProgressContext()');
			let operationInProgress = false;
			for (const { repository } of this.openRepositories.values()) {
				if (repository.operations.shouldDisableCommands()) {
					operationInProgress = true;
				}
			}

			logger.debug(`updateOperationInProgressContext(): operationInProgress → ${operationInProgress}`);
			commands.executeCommand('setContext', 'operationInProgress', operationInProgress);
			logger.debug('<<< Exiting updateOperationInProgressContext()');
		};

		const operationEvent = anyEvent(repository.onDidRunOperation as Event<unknown>, repository.onRunOperation as Event<unknown>);
		const operationListener = operationEvent(() => updateOperationInProgressContext());
		updateOperationInProgressContext();

		const dispose = () => {
			logger.debug('>>> Entering dispose()');
			disappearListener.dispose();
			disposeParentListener.dispose();
			changeListener.dispose();
			originalResourceChangeListener.dispose();
			statusListener.dispose();
			operationListener.dispose();
			repository.dispose();
			logger.info(`dispose()=: database operation took ${Date.now() - startTime} ms`);

			this.openRepositories = this.openRepositories.filter(e => e !== openRepository);
			logger.debug('<<< Exiting dispose()');
			this._onDidCloseRepository.fire(repository);
		};

		const openRepository = { repository, dispose };
		this.openRepositories.push(openRepository);
		updateMergeChanges();
		this._onDidOpenRepository.fire(repository);
		logger.debug(`dispose(): this.openRepositories → ${this.openRepositories}`);
	}

	close(repository: Repository): void {
		const openRepository = this.getOpenRepository(repository);

		if (!openRepository) {
			logger.debug(`>>> Entering close(repository=${repository})`);
			return;
		}

		this.logger.info(`[Model][close] Repository: ${repository.root}`);
		this._closedRepositoriesManager.addRepository(openRepository.repository.root);
		this._repositoryCache.update(repository.remotes, [], repository.root);
		openRepository.dispose();
		logger.info(`close(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	async pickRepository(repositoryFilter?: ('repository' | 'submodule' | 'worktree')[]): Promise<Repository | undefined> {
		if (this.openRepositories.length === 0) {
			logger.debug(`>>> Entering pickRepository(repositoryFilter=${repositoryFilter})`);
			logger.debug(`<<< Exiting pickRepository(repositoryFilter=${repositoryFilter})`);
			throw new Error(l10n.t('There are no available repositories'));
		}

		const repositories = this.openRepositories
			.filter(r => !r.repository.isHidden &&
				(!repositoryFilter || repositoryFilter.includes(r.repository.kind)));

		if (repositories.length === 0) {
			throw new Error(l10n.t('There are no available repositories matching the filter'));
		} else if (repositories.length === 1) {
			return repositories[0].repository;
		}

		const active = window.activeTextEditor;
		const picks = repositories.map((e, index) => new RepositoryPick(e.repository, index));
		logger.debug(`pickRepository(repositoryFilter=${repositoryFilter}): picks → ${picks}`);
		const repository = active && this.getRepository(active.document.fileName);
		logger.debug(`pickRepository(repositoryFilter=${repositoryFilter}): repository → ${repository}`);
		const index = picks.findIndex(pick => pick.repository === repository);

		// Move repository pick containing the active text editor to appear first
		if (index > -1) {
			picks.unshift(...picks.splice(index, 1));
		}

		const placeHolder = l10n.t('Choose a repository');
		logger.debug(`pickRepository(repositoryFilter=${repositoryFilter}): placeHolder → ${placeHolder}`);
		const pick = await window.showQuickPick(picks, { placeHolder });

		logger.debug(`pickRepository(repositoryFilter=${repositoryFilter}): pick → ${pick}`);
		return pick && pick.repository;
	}

	getRepository(hint: SourceControl | SourceControlResourceGroup | Uri | string): Repository | undefined {
		logger.debug(`>>> Entering getRepository(hint=${hint})`);
		const liveRepository = this.getOpenRepository(hint);
		logger.debug(`getRepository(hint=${hint}): liveRepository → ${liveRepository}`);
		logger.debug(`<<< Exiting getRepository(hint=${hint})`);
		return liveRepository && liveRepository.repository;
	}

	private async getRepositoryExact(repoPath: string): Promise<Repository | undefined> {
		// Use the repository path
		const openRepository = this.openRepositories
			.find(r => pathEquals(r.repository.root, repoPath));

		if (openRepository) {
			logger.debug(`>>> Entering getRepositoryExact(repoPath=${repoPath})`);
			logger.debug(`<<< Exiting getRepositoryExact(repoPath=${repoPath})`);
			return openRepository.repository;
		}

		try {
			// Use the repository real path
			const repoPathRealPath = await fs.promises.realpath(repoPath, { encoding: 'utf8' });
			const openRepositoryRealPath = this.openRepositories
				.find(r => pathEquals(r.repository.rootRealPath ?? r.repository.root, repoPathRealPath));

			return openRepositoryRealPath?.repository;
		} catch (err) {
			this.logger.warn(`[Model][getRepositoryExact] Failed to get repository realpath for: "${repoPath}". Error:${err}`);
			return undefined;
		}
	}

	private getOpenRepository(hint: SourceControl | SourceControlResourceGroup | Repository | Uri | string): OpenRepository | undefined {
		if (!hint) {
			logger.debug(`>>> Entering getOpenRepository(hint=${hint})`);
			logger.debug(`<<< Exiting getOpenRepository(hint=${hint})`);
			return undefined;
		}

		if (hint instanceof Repository) {
			return this.openRepositories.filter(r => r.repository === hint)[0];
		}

		if (hint instanceof ApiRepository) {
			hint = hint.rootUri;
		}

		if (typeof hint === 'string') {
			hint = Uri.file(hint);
		}

		logger.debug(`getOpenRepository(hint=${hint}): hint → ${hint}`);
		if (hint instanceof Uri) {
			let resourcePath: string;

			if (hint.scheme === 'git') {
				resourcePath = fromGitUri(hint).path;
			} else {
				resourcePath = hint.fsPath;
			}

			outer:
			for (const liveRepository of this.openRepositories.sort((a, b) => b.repository.root.length - a.repository.root.length)) {
				if (!isDescendant(liveRepository.repository.root, resourcePath)) {
					continue;
				}

				for (const submodule of liveRepository.repository.submodules) {
					const submoduleRoot = path.join(liveRepository.repository.root, submodule.path);
					logger.debug(`getOpenRepository(hint=${hint}): submoduleRoot → ${submoduleRoot}`);

					if (isDescendant(submoduleRoot, resourcePath)) {
						continue outer;
					}
				}

				return liveRepository;
			}

			return undefined;
		}

		for (const liveRepository of this.openRepositories) {
			const repository = liveRepository.repository;
			logger.debug(`getOpenRepository(hint=${hint}): repository → ${repository}`);

			if (hint === repository.sourceControl) {
				return liveRepository;
			}

			if (hint === repository.mergeGroup || hint === repository.indexGroup || hint === repository.workingTreeGroup || hint === repository.untrackedGroup) {
				return liveRepository;
			}
		}

		return undefined;
	}

	getRepositoryForSubmodule(submoduleUri: Uri): Repository | undefined {
		for (const repository of this.repositories) {
			logger.debug(`>>> Entering getRepositoryForSubmodule(submoduleUri=${submoduleUri})`);
			for (const submodule of repository.submodules) {
				const submodulePath = path.join(repository.root, submodule.path);
				logger.debug(`getRepositoryForSubmodule(submoduleUri=${submoduleUri}): submodulePath → ${submodulePath}`);

				if (submodulePath === submoduleUri.fsPath) {
					return repository;
				}
			logger.debug(`<<< Exiting getRepositoryForSubmodule(submoduleUri=${submoduleUri})`);
			}
		}

		return undefined;
	}

	registerRemoteSourcePublisher(publisher: RemoteSourcePublisher): Disposable {
		this.remoteSourcePublishers.add(publisher);
		this._onDidAddRemoteSourcePublisher.fire(publisher);

		return toDisposable(() => {
		logger.debug(`>>> Entering registerRemoteSourcePublisher(publisher=${publisher})`);
			this.remoteSourcePublishers.delete(publisher);
			this._onDidRemoveRemoteSourcePublisher.fire(publisher);
		});
		logger.debug(`<<< Exiting registerRemoteSourcePublisher(publisher=${publisher})`);
	}

	getRemoteSourcePublishers(): RemoteSourcePublisher[] {
		logger.debug('>>> Entering getRemoteSourcePublishers()');
		logger.debug('<<< Exiting getRemoteSourcePublishers()');
		return [...this.remoteSourcePublishers.values()];
	}

	registerBranchProtectionProvider(root: Uri, provider: BranchProtectionProvider): Disposable {
		const providerDisposables: Disposable[] = [];

		this.branchProtectionProviders.set(root.toString(), (this.branchProtectionProviders.get(root.toString()) ?? new Set()).add(provider));
		providerDisposables.push(provider.onDidChangeBranchProtection(uri => this._onDidChangeBranchProtectionProviders.fire(uri)));

		this._onDidChangeBranchProtectionProviders.fire(root);

		return toDisposable(() => {
		logger.debug(`>>> Entering registerBranchProtectionProvider(root=${root},provider=${provider})`);
			const providers = this.branchProtectionProviders.get(root.toString());

			logger.debug(`registerBranchProtectionProvider(root=${root},provider=${provider}): providers → ${providers}`);
			if (providers && providers.has(provider)) {
				providers.delete(provider);
				this.branchProtectionProviders.set(root.toString(), providers);
				this._onDidChangeBranchProtectionProviders.fire(root);
			}

			dispose(providerDisposables);
		});
		logger.debug(`<<< Exiting registerBranchProtectionProvider(root=${root},provider=${provider})`);
	}

	getBranchProtectionProviders(root: Uri): BranchProtectionProvider[] {
		logger.debug(`>>> Entering getBranchProtectionProviders(root=${root})`);
		logger.debug(`<<< Exiting getBranchProtectionProviders(root=${root})`);
		return [...(this.branchProtectionProviders.get(root.toString()) ?? new Set()).values()];
	}

	registerPostCommitCommandsProvider(provider: PostCommitCommandsProvider): Disposable {
		this.postCommitCommandsProviders.add(provider);
		this._onDidChangePostCommitCommandsProviders.fire();

		return toDisposable(() => {
		logger.debug(`>>> Entering registerPostCommitCommandsProvider(provider=${provider})`);
			this.postCommitCommandsProviders.delete(provider);
			this._onDidChangePostCommitCommandsProviders.fire();
		});
		logger.debug(`<<< Exiting registerPostCommitCommandsProvider(provider=${provider})`);
	}

	getPostCommitCommandsProviders(): PostCommitCommandsProvider[] {
		logger.debug('>>> Entering getPostCommitCommandsProviders()');
		logger.debug('<<< Exiting getPostCommitCommandsProviders()');
		return [...this.postCommitCommandsProviders.values()];
	}

	registerCredentialsProvider(provider: CredentialsProvider): Disposable {
		logger.debug(`>>> Entering registerCredentialsProvider(provider=${provider})`);
		logger.debug(`<<< Exiting registerCredentialsProvider(provider=${provider})`);
		return this.askpass.registerCredentialsProvider(provider);
	}

	registerPushErrorHandler(handler: PushErrorHandler): Disposable {
		logger.debug(`>>> Entering registerPushErrorHandler(handler=${handler})`);
		this.pushErrorHandlers.add(handler);
		logger.debug(`<<< Exiting registerPushErrorHandler(handler=${handler})`);
		return toDisposable(() => this.pushErrorHandlers.delete(handler));
	}

	getPushErrorHandlers(): PushErrorHandler[] {
		logger.debug('>>> Entering getPushErrorHandlers()');
		logger.debug('<<< Exiting getPushErrorHandlers()');
		return [...this.pushErrorHandlers];
	}

	registerSourceControlHistoryItemDetailsProvider(provider: SourceControlHistoryItemDetailsProvider): Disposable {
		logger.debug(`>>> Entering registerSourceControlHistoryItemDetailsProvider(provider=${provider})`);
		this.historyItemDetailsProviders.add(provider);
		logger.debug(`<<< Exiting registerSourceControlHistoryItemDetailsProvider(provider=${provider})`);
		return toDisposable(() => this.historyItemDetailsProviders.delete(provider));
	}

	getSourceControlHistoryItemDetailsProviders(): SourceControlHistoryItemDetailsProvider[] {
		logger.debug('>>> Entering getSourceControlHistoryItemDetailsProviders()');
		logger.debug('<<< Exiting getSourceControlHistoryItemDetailsProviders()');
		return [...this.historyItemDetailsProviders];
	}

	getUnsafeRepositoryPath(repository: string): string | undefined {
		logger.debug(`>>> Entering getUnsafeRepositoryPath(repository=${repository})`);
		logger.debug(`<<< Exiting getUnsafeRepositoryPath(repository=${repository})`);
		return this._unsafeRepositoriesManager.getRepositoryPath(repository);
	}

	deleteUnsafeRepository(repository: string): boolean {
		logger.debug(`>>> Entering deleteUnsafeRepository(repository=${repository})`);
		logger.debug(`<<< Exiting deleteUnsafeRepository(repository=${repository})`);
		return this._unsafeRepositoriesManager.deleteRepository(repository);
	}

	private async isRepositoryOutsideWorkspace(repositoryPath: string): Promise<boolean> {
		// Allow opening repositories in the empty workspace
		if (workspace.workspaceFolders === undefined) {
			logger.debug(`>>> Entering isRepositoryOutsideWorkspace(repositoryPath=${repositoryPath})`);
			return false;
		}

		// Allow opening repositories in the agent session workspace
		if (workspace.isAgentSessionsWorkspace) {
			return false;
		}

		const workspaceFolders = workspace.workspaceFolders
			.filter(folder => folder.uri.scheme === 'file');

		if (workspaceFolders.length === 0) {
			return true;
		}

		// The repository path may be a worktree (usually stored outside the workspace) so we have
		// to check the repository path against all the worktree paths of the repositories that have
		// already been opened.
		const worktreePaths = this.repositories.map(r => r.worktrees.map(w => w.path)).flat();
		logger.debug(`isRepositoryOutsideWorkspace(repositoryPath=${repositoryPath}): worktreePaths → ${worktreePaths}`);
		if (worktreePaths.some(p => pathEquals(p, repositoryPath))) {
			return false;
		}

		// The repository path may be a canonical path or it may contain a symbolic link so we have
		// to match it against the workspace folders and the canonical paths of the workspace folders
		const workspaceFolderPaths = new Set<string | undefined>([
			...workspaceFolders.map(folder => folder.uri.fsPath),
			...await Promise.all(workspaceFolders.map(folder => this.getWorkspaceFolderRealPath(folder)))
		]);

		logger.debug(`isRepositoryOutsideWorkspace(repositoryPath=${repositoryPath}): workspaceFolderPaths → ${workspaceFolderPaths}`);
		logger.debug(`<<< Exiting isRepositoryOutsideWorkspace(repositoryPath=${repositoryPath})`);
		return !Array.from(workspaceFolderPaths).some(folder => folder && (pathEquals(folder, repositoryPath) || isDescendant(folder, repositoryPath)));
	}

	private async getWorkspaceFolderRealPath(workspaceFolder: WorkspaceFolder): Promise<string | undefined> {
		let result = this._workspaceFolders.get(workspaceFolder.uri.fsPath);

		if (!result) {
			logger.debug(`>>> Entering getWorkspaceFolderRealPath(workspaceFolder=${workspaceFolder})`);
			try {
				result = await fs.promises.realpath(workspaceFolder.uri.fsPath, { encoding: 'utf8' });
				this._workspaceFolders.set(workspaceFolder.uri.fsPath, result);
			} catch (err) {
				// noop - Workspace folder does not exist
				this.logger.trace(`[Model][getWorkspaceFolderRealPath] Failed to resolve workspace folder "${workspaceFolder.uri.fsPath}". Error:${err}`);
			logger.debug(`<<< Exiting getWorkspaceFolderRealPath(workspaceFolder=${workspaceFolder})`);
			}
		}

		return result;
	}

	private async showParentRepositoryNotification(): Promise<void> {
		const message = this.parentRepositories.length === 1 ?
			l10n.t('A git repository was found in the parent folders of the workspace or the open file(s). Would you like to open the repository?') :
			l10n.t('Git repositories were found in the parent folders of the workspace or the open file(s). Would you like to open the repositories?');

		const yes = l10n.t('Yes');
		logger.debug(`showParentRepositoryNotification(): yes → ${yes}`);
		const always = l10n.t('Always');
		logger.debug(`showParentRepositoryNotification(): always → ${always}`);
		const never = l10n.t('Never');
		logger.debug(`showParentRepositoryNotification(): never → ${never}`);

		const choice = await window.showInformationMessage(message, yes, always, never);
		logger.debug(`showParentRepositoryNotification(): choice → ${choice}`);
		logger.debug('>>> Entering showParentRepositoryNotification()');
		if (choice === yes) {
			// Open Parent Repositories
			commands.executeCommand('git.openRepositoriesInParentFolders');
		} else if (choice === always || choice === never) {
			// Update setting
			const config = workspace.getConfiguration('git');
			logger.debug(`showParentRepositoryNotification(): config → ${config}`);
			await config.update('openRepositoryInParentFolders', choice === always ? 'always' : 'never', true);

			if (choice === always) {
				for (const parentRepository of this.parentRepositories) {
					await this.openParentRepository(parentRepository);
					logger.debug('<<< Exiting showParentRepositoryNotification()');
				}
			}
		}
	}

	private async showUnsafeRepositoryNotification(): Promise<void> {
		// If no repositories are open, we will use a welcome view to inform the user
		// that a potentially unsafe repository was found so we do not have to show
		// the notification
		if (this.repositories.length === 0) {
			logger.debug('>>> Entering showUnsafeRepositoryNotification()');
			logger.debug('<<< Exiting showUnsafeRepositoryNotification()');
			return;
		}

		const message = this.unsafeRepositories.length === 1 ?
			l10n.t('The git repository in the current folder is potentially unsafe as the folder is owned by someone other than the current user.') :
			l10n.t('The git repositories in the current folder are potentially unsafe as the folders are owned by someone other than the current user.');

		const manageUnsafeRepositories = l10n.t('Manage Unsafe Repositories');
		logger.debug(`showUnsafeRepositoryNotification(): manageUnsafeRepositories → ${manageUnsafeRepositories}`);
		const learnMore = l10n.t('Learn More');
		logger.debug(`showUnsafeRepositoryNotification(): learnMore → ${learnMore}`);

		const choice = await window.showErrorMessage(message, manageUnsafeRepositories, learnMore);
		logger.debug(`showUnsafeRepositoryNotification(): choice → ${choice}`);
		if (choice === manageUnsafeRepositories) {
			// Manage Unsafe Repositories
			commands.executeCommand('git.manageUnsafeRepositories');
		} else if (choice === learnMore) {
			// Learn More
			commands.executeCommand('vscode.open', Uri.parse('https://aka.ms/vscode-git-unsafe-repository'));
		}
	}

	dispose(): void {
		const openRepositories = [...this.openRepositories];
		logger.debug(`dispose(): openRepositories → ${openRepositories}`);
		openRepositories.forEach(r => r.dispose());
		this.openRepositories = [];

		this.possibleGitRepositoryPaths.clear();
		this.disposables = dispose(this.disposables);
	}
}
