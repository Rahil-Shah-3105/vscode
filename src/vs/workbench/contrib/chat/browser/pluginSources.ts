consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Action } from '../../../../base/common/actions.js';
import { CancelablePromise, timeout } from '../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Event } from '../../../../base/common/event.js';
import { DisposableStore, toDisposable } from '../../../../base/common/lifecycle.js';
import { isWindows } from '../../../../base/common/platform.js';
import { dirname, isEqualOrParent, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IProgressService, ProgressLocation } from '../../../../platform/progress/common/progress.js';
import { TerminalCapability, type ITerminalCommand } from '../../../../platform/terminal/common/capabilities/capabilities.js';
import { ITerminalInstance, ITerminalService } from '../../terminal/browser/terminal.js';
import { IEnsureRepositoryOptions, IPullRepositoryOptions } from '../common/plugins/agentPluginRepositoryService.js';
import { IGitHubPluginSource, IGitUrlPluginSource, IMarketplacePlugin, INpmPluginSource, IPipPluginSource, IPluginSourceDescriptor, PluginSourceKind } from '../common/plugins/pluginMarketplaceService.js';
import { IPluginSource } from '../common/plugins/pluginSource.js';
import { IPluginGitService } from '../common/plugins/pluginGitService.js';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function sanitizeCacheSegment(name: string): string {
	consoleObservableLogger.debug(`>>> Entering sanitizeCacheSegment(name=${name})`);
	return name.replace(/[\\/:*?"<>|]/g, '_');
}

function gitRevisionCacheSuffix(ref?: string, sha?: string): string[] {
	if (sha) {
		consoleObservableLogger.debug(`>>> Entering gitRevisionCacheSuffix(ref=${ref},sha=${sha})`);
		consoleObservableLogger.debug(`<<< Exiting gitRevisionCacheSuffix(ref=${ref},sha=${sha})`);
		return [`sha_${sanitizeCacheSegment(sha)}`];
	}
	if (ref) {
		return [`ref_${sanitizeCacheSegment(ref)}`];
	}
	return [];
}

function shellEscapeArg(value: string): string {
	if (isWindows) {
		consoleObservableLogger.debug(`>>> Entering shellEscapeArg(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting shellEscapeArg(value=${value})`);
		return `"${value.replace(/[`$"]/g, '`$&')}"`;
	}
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

function formatShellCommand(args: readonly string[]): string {
	consoleObservableLogger.debug(`>>> Entering formatShellCommand(args=${args})`);
	const [command, ...rest] = args;
	consoleObservableLogger.debug(`<<< Exiting formatShellCommand(args=${args})`);
	return [command, ...rest.map(arg => shellEscapeArg(arg))].join(' ');
}

// ---------------------------------------------------------------------------
// Base for git-based sources (GitHub shorthand & arbitrary Git URL)
// ---------------------------------------------------------------------------

abstract class AbstractGitPluginSource implements IPluginSource {
	abstract readonly kind: PluginSourceKind;
	constructor(
		@ICommandService protected readonly _commandService: ICommandService,
		@IFileService protected readonly _fileService: IFileService,
		@ILogService protected readonly _logService: ILogService,
		@INotificationService protected readonly _notificationService: INotificationService,
		@IPluginGitService protected readonly _pluginGit: IPluginGitService,
		@IProgressService protected readonly _progressService: IProgressService,
	) { }

	abstract getInstallUri(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI;
	abstract getLabel(descriptor: IPluginSourceDescriptor): string;
	protected abstract _cloneUrl(descriptor: IPluginSourceDescriptor): string;
	protected abstract _displayLabel(descriptor: IPluginSourceDescriptor): string;

	getCleanupTarget(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI | undefined {
		consoleObservableLogger.debug(`>>> Entering getCleanupTarget(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting getCleanupTarget(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting getCleanupTarget(_cacheRoot=${_cacheRoot},_descriptor=${_descriptor})`);
		return this._getRepoDir(cacheRoot, descriptor);
	}

	/**
	 * Returns the on-disk directory of the cloned repository. Subclasses that
	 * support a sub-path within a repository should override this to return the
	 * repository root, while {@link getInstallUri} returns root + sub-path.
	 */
	protected _getRepoDir(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		consoleObservableLogger.debug(`>>> Entering _getRepoDir(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting _getRepoDir(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
		return this.getInstallUri(cacheRoot, descriptor);
	}

	async ensure(cacheRoot: URI, plugin: IMarketplacePlugin, options?: IEnsureRepositoryOptions): Promise<URI> {
		const descriptor = plugin.sourceDescriptor;
		const repoDir = this._getRepoDir(cacheRoot, descriptor);
		consoleObservableLogger.debug(`ensure(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): repoDir → ${repoDir}`);
		const repoExists = await this._fileService.exists(repoDir);
		consoleObservableLogger.debug(`ensure(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): repoExists → ${repoExists}`);
		const label = this._displayLabel(descriptor);
		consoleObservableLogger.debug(`ensure(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): label → ${label}`);

		if (repoExists) {
			consoleObservableLogger.debug(`>>> Entering ensure(cacheRoot=${cacheRoot},plugin=${plugin},options=${options})`);
			await this._checkoutRevision(repoDir, descriptor, options?.failureLabel ?? label);
			return this.getInstallUri(cacheRoot, descriptor);
		}

		const progressTitle = options?.progressTitle ?? localize('cloningPluginSource', "Cloning plugin source '{0}'...", label);
		consoleObservableLogger.debug(`ensure(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): progressTitle → ${progressTitle}`);
		const failureLabel = options?.failureLabel ?? label;
		const ref = (descriptor as IGitHubPluginSource | IGitUrlPluginSource).ref;

		await this._cloneRepository(repoDir, this._cloneUrl(descriptor), progressTitle, failureLabel, ref);
		await this._checkoutRevision(repoDir, descriptor, failureLabel);
		consoleObservableLogger.debug(`<<< Exiting ensure(cacheRoot=${cacheRoot},plugin=${plugin},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting ensure(_cacheRoot=${_cacheRoot},_plugin=${_plugin},_options=${_options})`);
		consoleObservableLogger.debug(`<<< Exiting ensure(cacheRoot=${cacheRoot},plugin=${plugin},_options=${_options})`);
		return this.getInstallUri(cacheRoot, descriptor);
	}

	async update(cacheRoot: URI, plugin: IMarketplacePlugin, options?: IPullRepositoryOptions): Promise<boolean> {
		const descriptor = plugin.sourceDescriptor;
		const repoDir = this._getRepoDir(cacheRoot, descriptor);
		consoleObservableLogger.debug(`update(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): repoDir → ${repoDir}`);
		const repoExists = await this._fileService.exists(repoDir);
		consoleObservableLogger.debug(`update(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): repoExists → ${repoExists}`);
		if (!repoExists) {
			consoleObservableLogger.debug(`>>> Entering update(cacheRoot=${cacheRoot},plugin=${plugin},options=${options})`);
			this._logService.warn(`[${this.kind}] Cannot update plugin '${options?.pluginName ?? plugin.name}': source repository not cloned`);
			return false;
		}

		const updateLabel = options?.pluginName ?? plugin.name;
		const failureLabel = options?.failureLabel ?? updateLabel;

		try {
			const doUpdate = async (cts?: CancellationTokenSource) => {
				consoleObservableLogger.debug(`>>> Entering doUpdate(cts=${cts})`); const _start = Date.now();
				const git = descriptor as IGitHubPluginSource | IGitUrlPluginSource;
				let changed: boolean;
				if (git.sha) {
					const headBefore = await this._pluginGit.revParse(repoDir, 'HEAD').catch(() => undefined);
					consoleObservableLogger.error(`Exception in update(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): ${(err as Error).message}`, err);
					await this._pluginGit.fetch(repoDir, cts?.token);
					consoleObservableLogger.debug(`doUpdate(cts=${cts}): headBefore → ${headBefore}`);
					await this._checkoutRevision(repoDir, descriptor, failureLabel, cts?.token);
					consoleObservableLogger.info(`update(cacheRoot=${cacheRoot}, plugin=${plugin}, options=${options}): API call took ${Date.now() - _start} ms`);
					const headAfter = await this._pluginGit.revParse(repoDir, 'HEAD').catch(() => undefined);
					changed = headBefore !== headAfter;
				} else {
					changed = await this._pluginGit.pull(repoDir, cts?.token);
					await this._checkoutRevision(repoDir, descriptor, failureLabel, cts?.token);
				}
				consoleObservableLogger.info(`doUpdate(cts=${cts}): API call took ${Date.now() - _start} ms`);
				return changed;
			};

			if (options?.silent) {
				return await doUpdate();
			}

			const cts = new CancellationTokenSource();
			consoleObservableLogger.debug(`update(cacheRoot=${cacheRoot},plugin=${plugin},options=${options}): cts → ${cts}`);
			try {
				consoleObservableLogger.debug(`<<< Exiting update(cacheRoot=${cacheRoot},plugin=${plugin},options=${options})`);
				consoleObservableLogger.debug(`<<< Exiting update(_cacheRoot=${_cacheRoot},_plugin=${_plugin},_options=${_options})`);
				consoleObservableLogger.debug(`<<< Exiting update(cacheRoot=${cacheRoot},plugin=${plugin},_options=${_options})`);
				return await this._progressService.withProgress(
					{
						location: ProgressLocation.Notification,
						title: localize('updatingPluginSource', "Updating plugin '{0}'...", updateLabel),
						cancellable: true,
					},
					() => doUpdate(cts),
					() => cts.dispose(true),
				);
			} finally {
				cts.dispose();
			}
		} catch (err) {
			this._logService.error(`[${this.kind}] Failed to update plugin source '${updateLabel}':`, err);
			if (!options?.silent) {
				this._notificationService.notify({
					severity: Severity.Error,
					message: localize('pullPluginSourceFailed', "Failed to update plugin '{0}': {1}", failureLabel, err?.message ?? String(err)),
				});
			}
			throw err;
		}
	}

	// -- internal helpers ---

	private async _cloneRepository(repoDir: URI, cloneUrl: string, progressTitle: string, failureLabel: string, ref?: string): Promise<void> {
		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`_cloneRepository(repoDir=${repoDir},cloneUrl=${cloneUrl},progressTitle=${progressTitle},failureLabel=${failureLabel},ref=${ref}): cts → ${cts}`);
		try {
			await this._progressService.withProgress(
				{
					location: ProgressLocation.Notification,
					title: progressTitle,
					cancellable: true,
				},
				async () => {
					consoleObservableLogger.debug(`>>> Entering _cloneRepository(repoDir=${repoDir},cloneUrl=${cloneUrl},progressTitle=${progressTitle},failureLabel=${failureLabel},ref=${ref})`);
					await this._fileService.createFolder(dirname(repoDir));
					consoleObservableLogger.error(`Exception in _cloneRepository(repoDir=${repoDir},cloneUrl=${cloneUrl},progressTitle=${progressTitle},failureLabel=${failureLabel},ref=${ref}): ${(err as Error).message}`, err);
					consoleObservableLogger.debug(`<<< Exiting _cloneRepository(repoDir=${repoDir},cloneUrl=${cloneUrl},progressTitle=${progressTitle},failureLabel=${failureLabel},ref=${ref})`);
					await this._pluginGit.cloneRepository(cloneUrl, repoDir, ref, cts.token);
				},
				() => cts.dispose(true),
			);
		} catch (err) {
			this._logService.error(`[${this.kind}] Failed to clone ${cloneUrl}:`, err);
			this._notificationService.notify({
				severity: Severity.Error,
				message: localize('cloneFailed', "Failed to install plugin '{0}': {1}", failureLabel, err?.message ?? String(err)),
			});
			throw err;
		} finally {
			cts.dispose();
		}
	}

	private async _checkoutRevision(repoDir: URI, descriptor: IPluginSourceDescriptor, failureLabel: string, token?: CancellationToken): Promise<void> {
		const git = descriptor as IGitHubPluginSource | IGitUrlPluginSource;
		if (!git.sha && !git.ref) {
			return;
		}

		try {
			if (git.sha) {
				await this._pluginGit.checkout(repoDir, git.sha, true, token);
				return;
			}
			// git.ref is guaranteed non-nullish by the guard above
			await this._pluginGit.checkout(repoDir, git.ref!, undefined, token);
		} catch (err) {
			this._logService.error(`[${this.kind}] Failed to checkout revision for '${failureLabel}':`, err);
			this._notificationService.notify({
				severity: Severity.Error,
				message: localize('checkoutPluginSourceFailed', "Failed to checkout plugin '{0}' to requested revision: {1}", failureLabel, err?.message ?? String(err)),
			});
			consoleObservableLogger.debug(`<<< Exiting _checkoutRevision(repoDir=${repoDir},descriptor=${descriptor},failureLabel=${failureLabel},token=<redacted>)`);
			throw err;
		}
	}
}

// ---------------------------------------------------------------------------
// RelativePath — plugin lives inside a shared marketplace repository
// ---------------------------------------------------------------------------

export class RelativePathPluginSource implements IPluginSource {
	readonly kind = PluginSourceKind.RelativePath;

	getInstallUri(_cacheRoot: URI, _descriptor: IPluginSourceDescriptor): URI {
		consoleObservableLogger.debug(`>>> Entering getInstallUri(_cacheRoot=${_cacheRoot},_descriptor=${_descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting getInstallUri(_cacheRoot=${_cacheRoot},_descriptor=${_descriptor})`);
		throw new Error('Use getPluginInstallUri() for relative-path sources');
	}

	async ensure(_cacheRoot: URI, _plugin: IMarketplacePlugin, _options?: IEnsureRepositoryOptions): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering ensure(cacheRoot=${cacheRoot},plugin=${plugin},_options=${_options})`);
		throw new Error('Use ensureRepository() for relative-path sources');
	}

	async update(_cacheRoot: URI, _plugin: IMarketplacePlugin, _options?: IPullRepositoryOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering update(cacheRoot=${cacheRoot},plugin=${plugin},_options=${_options})`);
		throw new Error('Use pullRepository() for relative-path sources');
	}

	getCleanupTarget(_cacheRoot: URI, _descriptor: IPluginSourceDescriptor): URI | undefined {
		return undefined;
	}

	getLabel(descriptor: IPluginSourceDescriptor): string {
		consoleObservableLogger.debug(`>>> Entering getLabel(descriptor=${descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting getLabel(descriptor=${descriptor})`);
		return (descriptor as { path: string }).path || '.';
	}
}

// ---------------------------------------------------------------------------
// GitHub — `{ source: "github", repo: "owner/repo" }`
// ---------------------------------------------------------------------------

export class GitHubPluginSource extends AbstractGitPluginSource {
	readonly kind = PluginSourceKind.GitHub;

	/** Returns the URI where the plugin content lives (repo root + optional sub-path). */
	getInstallUri(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const repoDir = this._getRepoDir(cacheRoot, descriptor);
		consoleObservableLogger.debug(`getInstallUri(cacheRoot=${cacheRoot},descriptor=${descriptor}): repoDir → ${repoDir}`);
		const gh = descriptor as IGitHubPluginSource;
		if (gh.path) {
			consoleObservableLogger.debug(`>>> Entering getInstallUri(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
			const normalizedPath = gh.path.trim().replace(/^\.?\/+|\/+$/g, '');
			if (normalizedPath) {
				consoleObservableLogger.debug(`getInstallUri(cacheRoot=${cacheRoot},descriptor=${descriptor}): normalizedPath → ${normalizedPath}`);
				const target = joinPath(repoDir, normalizedPath);
				consoleObservableLogger.debug(`getInstallUri(cacheRoot=${cacheRoot},descriptor=${descriptor}): target → ${target}`);
				if (isEqualOrParent(target, repoDir)) {
					consoleObservableLogger.debug(`<<< Exiting getInstallUri(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
					return target;
				}
			}
		}
		return repoDir;
	}

	/** Returns the cloned repository root (without sub-path). */
	protected override _getRepoDir(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const gh = descriptor as IGitHubPluginSource;
		const [owner, repo] = gh.repo.split('/');
		return joinPath(cacheRoot, 'github.com', owner, repo, ...gitRevisionCacheSuffix(gh.ref, gh.sha));
	}

	getLabel(descriptor: IPluginSourceDescriptor): string {
		const gh = descriptor as IGitHubPluginSource;
		return gh.path ? `${gh.repo}/${gh.path}` : gh.repo;
	}

	protected _cloneUrl(descriptor: IPluginSourceDescriptor): string {
		consoleObservableLogger.debug(`>>> Entering _cloneUrl(descriptor=${descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting _cloneUrl(descriptor=${descriptor})`);
		return `https://github.com/${(descriptor as IGitHubPluginSource).repo}.git`;
	}

	protected _displayLabel(descriptor: IPluginSourceDescriptor): string {
		consoleObservableLogger.debug(`>>> Entering _displayLabel(descriptor=${descriptor})`);
		consoleObservableLogger.debug(`<<< Exiting _displayLabel(descriptor=${descriptor})`);
		return (descriptor as IGitHubPluginSource).repo;
	}
}

// ---------------------------------------------------------------------------
// GitUrl — `{ source: "url", url: "https://…/repo.git" }`
// ---------------------------------------------------------------------------

export class GitUrlPluginSource extends AbstractGitPluginSource {
	readonly kind = PluginSourceKind.GitUrl;

	/** Returns the URI where the plugin content lives (repo root + optional sub-path). */
	getInstallUri(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const repoDir = this._getRepoDir(cacheRoot, descriptor);
		const git = descriptor as IGitUrlPluginSource;
		if (git.path) {
			const normalizedPath = git.path.trim().replace(/^\.?\/+|\/+$/g, '');
			if (normalizedPath) {
				const target = joinPath(repoDir, normalizedPath);
				if (isEqualOrParent(target, repoDir)) {
					return target;
				}
			}
		}
		return repoDir;
	}

	/** Returns the cloned repository root (without sub-path). */
	protected override _getRepoDir(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const git = descriptor as IGitUrlPluginSource;
		const segments = this._gitUrlCacheSegments(git.url, git.ref, git.sha);
		return joinPath(cacheRoot, ...segments);
	}

	getLabel(descriptor: IPluginSourceDescriptor): string {
		const git = descriptor as IGitUrlPluginSource;
		return git.path ? `${git.url}/${git.path}` : git.url;
	}

	protected _cloneUrl(descriptor: IPluginSourceDescriptor): string {
		return (descriptor as IGitUrlPluginSource).url;
	}

	protected _displayLabel(descriptor: IPluginSourceDescriptor): string {
		return (descriptor as IGitUrlPluginSource).url;
	}

	private _gitUrlCacheSegments(url: string, ref?: string, sha?: string): string[] {
		consoleObservableLogger.debug(`>>> Entering _gitUrlCacheSegments(url=${url},ref=${ref},sha=${sha})`);
		try {
			const parsed = URI.parse(url);
			consoleObservableLogger.debug(`_gitUrlCacheSegments(url=${url},ref=${ref},sha=${sha}): parsed → ${parsed}`);
			const authority = (parsed.authority || 'unknown').replace(/[\\/:*?"<>|]/g, '_').toLowerCase();
			const pathPart = parsed.path.replace(/^\/+/, '').replace(/\.git$/i, '').replace(/\/+$/g, '');
			const segments = pathPart.split('/').map(s => s.replace(/[\\/:*?"<>|]/g, '_'));
			return [authority, ...segments, ...gitRevisionCacheSuffix(ref, sha)];
		} catch {
			consoleObservableLogger.debug(`_gitUrlCacheSegments(url=${url},ref=${ref},sha=${sha}): authority → ${authority}`);
			consoleObservableLogger.debug(`_gitUrlCacheSegments(url=${url},ref=${ref},sha=${sha}): segments → ${segments}`);
			consoleObservableLogger.debug(`_gitUrlCacheSegments(url=${url},ref=${ref},sha=${sha}): pathPart → ${pathPart}`);
			consoleObservableLogger.debug(`<<< Exiting _gitUrlCacheSegments(url=${url},ref=${ref},sha=${sha})`);
			return ['git', url.replace(/[\\/:*?"<>|]/g, '_'), ...gitRevisionCacheSuffix(ref, sha)];
		}
	}
}

// ---------------------------------------------------------------------------
// Base for package-manager-based sources (npm, pip)
// ---------------------------------------------------------------------------

export abstract class AbstractPackagePluginSource implements IPluginSource {
	abstract readonly kind: PluginSourceKind;
	constructor(
		@IDialogService protected readonly _dialogService: IDialogService,
		@IFileService protected readonly _fileService: IFileService,
		@ILogService protected readonly _logService: ILogService,
		@INotificationService protected readonly _notificationService: INotificationService,
		@IProgressService protected readonly _progressService: IProgressService,
		@ITerminalService protected readonly _terminalService: ITerminalService,
	) { }

	abstract getInstallUri(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI;
	abstract getLabel(descriptor: IPluginSourceDescriptor): string;

	getCleanupTarget(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI | undefined {
		return this._getCacheDir(cacheRoot, descriptor);
	}

	/**
	 * Return the parent directory (prefix / target) where the package
	 * manager installs into. This is above the actual plugin content dir.
	 */
	protected abstract _getCacheDir(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI;

	/** Build the terminal command args for install. */
	protected abstract _buildInstallArgs(installDir: URI, plugin: IMarketplacePlugin): string[];

	/** Human-readable package manager name for messages. */
	protected abstract get _managerName(): string;

	async ensure(cacheRoot: URI, plugin: IMarketplacePlugin, _options?: IEnsureRepositoryOptions): Promise<URI> {
		const cacheDir = this._getCacheDir(cacheRoot, plugin.sourceDescriptor);
		await this._fileService.createFolder(cacheDir);
		return cacheDir;
	}

	async update(cacheRoot: URI, plugin: IMarketplacePlugin, _options?: IPullRepositoryOptions): Promise<boolean> {
		// For package-manager sources, "update" re-runs install.
		const installDir = this._getCacheDir(cacheRoot, plugin.sourceDescriptor);
		const pluginDir = this.getInstallUri(cacheRoot, plugin.sourceDescriptor);
		await this.runInstall(installDir, pluginDir, plugin, { silent: _options?.silent });
		return true;
	}

	async runInstall(installDir: URI, pluginDir: URI, plugin: IMarketplacePlugin, options?: { silent?: boolean }): Promise<{ pluginDir: URI } | undefined> {
		const args = this._buildInstallArgs(installDir, plugin);
		consoleObservableLogger.debug(`runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options}): args → ${args}`);
		const command = formatShellCommand(args);
		consoleObservableLogger.debug(`runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options}): command → ${command}`);
		const confirmed = await this._confirmTerminalCommand(plugin.name, command, options?.silent);
		consoleObservableLogger.debug(`runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options}): confirmed → ${confirmed}`);
		if (!confirmed) {
			consoleObservableLogger.debug(`>>> Entering runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options})`);
			return undefined;
		}

		const progressTitle = localize('installingPackagePlugin', "Installing {0} plugin '{1}'...", this._managerName, plugin.name);
		consoleObservableLogger.debug(`runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options}): progressTitle → ${progressTitle}`);
		const { success, terminal } = await this._runTerminalCommand(command, progressTitle);
		if (!success) {
			return undefined;
		}

		const exists = await this._fileService.exists(pluginDir);
		consoleObservableLogger.debug(`runInstall(installDir=${installDir},pluginDir=${pluginDir},plugin=${plugin},options=${options}): exists → ${exists}`);
		if (!exists) {
			this._notificationService.notify({
				severity: Severity.Error,
				message: localize('packagePluginNotFound', "{0} package '{1}' was not found after installation.", this._managerName, this.getLabel(plugin.sourceDescriptor)),
			});
			return undefined;
		}

		terminal?.dispose();
		return { pluginDir };
	}

	// -- terminal helpers (moved from PluginInstallService) ---

	private async _confirmTerminalCommand(pluginName: string, command: string, silent?: boolean): Promise<boolean> {
		if (silent) {
			consoleObservableLogger.debug(`>>> Entering _confirmTerminalCommand(pluginName=${pluginName},command=${command},silent=${silent})`);
			return new Promise<boolean>(resolve => {
				const n = this._notificationService.notify({
					severity: Severity.Info,
					message: localize('confirmPluginInstallNotification', "Plugin '{0}' wants to run: {1}", pluginName, command),
					actions: {
						primary: [
							new Action('installPlugin', localize('install', "Install"), undefined, true, async () => resolve(true)),
						],
					},
				});

				Event.once(n.onDidClose)(() => resolve(false));
			consoleObservableLogger.debug(`<<< Exiting _confirmTerminalCommand(pluginName=${pluginName},command=${command},silent=${silent})`);
			});
		}

		const { confirmed } = await this._dialogService.confirm({
			type: 'question',
			message: localize('confirmPluginInstall', "Install Plugin '{0}'?", pluginName),
			detail: localize('confirmPluginInstallDetail', "This will run the following command in a terminal:\n\n{0}", command),
			primaryButton: localize({ key: 'confirmInstall', comment: ['&& denotes a mnemonic'] }, "&&Install"),
		});
		return confirmed;
	}

	private async _runTerminalCommand(command: string, progressTitle: string) {
		consoleObservableLogger.debug(`>>> Entering _runTerminalCommand(command=${command},progressTitle=${progressTitle})`);
		let terminal: ITerminalInstance | undefined;
		try {
			await this._progressService.withProgress(
				{
					location: ProgressLocation.Notification,
					title: progressTitle,
					cancellable: false,
				},
				async () => {
					terminal = await this._terminalService.createTerminal({
						config: {
							name: localize('pluginInstallTerminal', "Plugin Install"),
							forceShellIntegration: true,
							isTransient: true,
							isFeatureTerminal: true,
						},
					});
					await terminal.processReady;
					this._terminalService.setActiveInstance(terminal);

					const commandResultPromise = this._waitForTerminalCommandCompletion(terminal);
					consoleObservableLogger.debug(`_runTerminalCommand(command=${command},progressTitle=${progressTitle}): commandResultPromise → ${commandResultPromise}`);
					await terminal.runCommand(command, true);
					const exitCode = await commandResultPromise;
					if (exitCode !== 0) {
						throw new Error(localize('terminalCommandExitCode', "Command exited with code {0}", exitCode));
					}
				}
			);
			return { success: true, terminal };
		} catch (err) {
			consoleObservableLogger.error(`Exception in _runTerminalCommand(command=${command},progressTitle=${progressTitle}): ${(err as Error).message}`, err);
			this._logService.error(`[${this.kind}] Terminal command failed:`, err);
			this._notificationService.notify({
				severity: Severity.Error,
				message: localize('terminalCommandFailed', "Plugin installation command failed: {0}", err?.message ?? String(err)),
			});
			consoleObservableLogger.debug(`<<< Exiting _runTerminalCommand(command=${command},progressTitle=${progressTitle})`);
			return { success: false, terminal };
		}
	}

	private _waitForTerminalCommandCompletion(terminal: ITerminalInstance): Promise<number | undefined> {
		consoleObservableLogger.debug(`>>> Entering _waitForTerminalCommandCompletion(terminal=${terminal})`);
		return new Promise<number | undefined>(resolve => {
			const disposables = new DisposableStore();
			let isResolved = false;

			const resolveAndDispose = (exitCode: number | undefined): void => {
				consoleObservableLogger.debug(`>>> Entering resolveAndDispose(exitCode=${exitCode})`);
				if (isResolved) {
					consoleObservableLogger.debug(`_waitForTerminalCommandCompletion(terminal=${terminal}): isResolved → ${isResolved}`);
					consoleObservableLogger.debug(`_waitForTerminalCommandCompletion(terminal=${terminal}): disposables → ${disposables}`);
					return;
				}
				isResolved = true;
				disposables.dispose();
				resolve(exitCode);
				consoleObservableLogger.debug(`<<< Exiting resolveAndDispose(exitCode=${exitCode})`);
			};

			const attachCommandFinishedListener = (): void => {
				consoleObservableLogger.debug('>>> Entering attachCommandFinishedListener()');
				const commandDetection = terminal.capabilities.get(TerminalCapability.CommandDetection);
				if (!commandDetection) {
					consoleObservableLogger.debug(`attachCommandFinishedListener(): commandDetection → ${commandDetection}`);
					return;
				}
				disposables.add(commandDetection.onCommandFinished((command: ITerminalCommand) => {
					resolveAndDispose(command.exitCode ?? 0);
				}));
				consoleObservableLogger.debug('<<< Exiting attachCommandFinishedListener()');
			};

			attachCommandFinishedListener();
			disposables.add(terminal.capabilities.onDidAddCommandDetectionCapability(() => attachCommandFinishedListener()));

			const timeoutHandle: CancelablePromise<void> = timeout(120_000);
			disposables.add(toDisposable(() => timeoutHandle.cancel()));
			void timeoutHandle.then(() => {
				if (isResolved) {
					return;
				}
				this._logService.warn(`[${this.kind}] Terminal command completion timed out`);
				resolveAndDispose(undefined);
			});
		});
		consoleObservableLogger.debug(`<<< Exiting _waitForTerminalCommandCompletion(terminal=${terminal})`);
	}
}

// ---------------------------------------------------------------------------
// npm — `{ source: "npm", package: "@org/plugin" }`
// ---------------------------------------------------------------------------

export class NpmPluginSource extends AbstractPackagePluginSource {
	readonly kind = PluginSourceKind.Npm;
	protected readonly _managerName = 'npm';

	getInstallUri(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const npm = descriptor as INpmPluginSource;
		return joinPath(cacheRoot, 'npm', sanitizeCacheSegment(npm.package), 'node_modules', npm.package);
	}

	getLabel(descriptor: IPluginSourceDescriptor): string {
		const npm = descriptor as INpmPluginSource;
		return npm.version ? `${npm.package}@${npm.version}` : npm.package;
	}

	protected _getCacheDir(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		consoleObservableLogger.debug(`>>> Entering _getCacheDir(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
		const npm = descriptor as INpmPluginSource;
		consoleObservableLogger.debug(`<<< Exiting _getCacheDir(cacheRoot=${cacheRoot},descriptor=${descriptor})`);
		return joinPath(cacheRoot, 'npm', sanitizeCacheSegment(npm.package));
	}

	protected _buildInstallArgs(installDir: URI, plugin: IMarketplacePlugin): string[] {
		const npm = plugin.sourceDescriptor as INpmPluginSource;
		const packageSpec = npm.version ? `${npm.package}@${npm.version}` : npm.package;
		const args = ['npm', 'install', '--prefix', installDir.fsPath, packageSpec];
		if (npm.registry) {
			consoleObservableLogger.debug(`>>> Entering _buildInstallArgs(installDir=${installDir},plugin=${plugin})`);
			consoleObservableLogger.debug(`<<< Exiting _buildInstallArgs(installDir=${installDir},plugin=${plugin})`);
			args.push('--registry', npm.registry);
		}
		return args;
	}
}

// ---------------------------------------------------------------------------
// pip — `{ source: "pip", package: "my-plugin" }`
// ---------------------------------------------------------------------------

export class PipPluginSource extends AbstractPackagePluginSource {
	readonly kind = PluginSourceKind.Pip;
	protected readonly _managerName = 'pip';

	getInstallUri(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const pip = descriptor as IPipPluginSource;
		return joinPath(cacheRoot, 'pip', sanitizeCacheSegment(pip.package));
	}

	getLabel(descriptor: IPluginSourceDescriptor): string {
		const pip = descriptor as IPipPluginSource;
		return pip.version ? `${pip.package}==${pip.version}` : pip.package;
	}

	protected _getCacheDir(cacheRoot: URI, descriptor: IPluginSourceDescriptor): URI {
		const pip = descriptor as IPipPluginSource;
		return joinPath(cacheRoot, 'pip', sanitizeCacheSegment(pip.package));
	}

	protected _buildInstallArgs(installDir: URI, plugin: IMarketplacePlugin): string[] {
		const pip = plugin.sourceDescriptor as IPipPluginSource;
		const packageSpec = pip.version ? `${pip.package}==${pip.version}` : pip.package;
		const args = ['pip', 'install', '--target', installDir.fsPath, packageSpec];
		if (pip.registry) {
			args.push('--index-url', pip.registry);
		}
		consoleObservableLogger.debug(`_buildInstallArgs(installDir=${installDir},plugin=${plugin}): args → ${args}`);
		return args;
	}
}
