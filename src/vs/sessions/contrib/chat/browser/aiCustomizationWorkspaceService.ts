consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { derived, IObservable, observableValue, ISettableObservable } from '../../../../base/common/observable.js';
import { relativePath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IAICustomizationWorkspaceService, AICustomizationManagementSection } from '../../../../workbench/contrib/chat/common/aiCustomizationWorkspaceService.js';
import { IChatPromptSlashCommand, IPromptsService } from '../../../../workbench/contrib/chat/common/promptSyntax/service/promptsService.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { CustomizationCreatorService } from '../../../../workbench/contrib/chat/browser/aiCustomization/customizationCreatorService.js';
import { PromptsType } from '../../../../workbench/contrib/chat/common/promptSyntax/promptTypes.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { localize } from '../../../../nls.js';
import { AGENT_HOST_SCHEME } from '../../../../platform/agentHost/common/agentHostUri.js';

/**
 * Agent Sessions override of IAICustomizationWorkspaceService.
 * Delegates to ISessionsService to provide the active session's
 * worktree/repository as the project root, and supports worktree commit.
 *
 * Customization files are always committed to the main repository so they
 * persist across worktrees. When a worktree is active the file is also
 * copied into the worktree and committed there so the running session
 * picks it up immediately.
 */
export class SessionsAICustomizationWorkspaceService implements IAICustomizationWorkspaceService {
	declare readonly _serviceBrand: undefined;

	readonly activeProjectRoot: IObservable<URI | undefined>;
	readonly hasOverrideProjectRoot: IObservable<boolean>;

	/**
	 * Transient override for the project root. When set, `activeProjectRoot`
	 * returns this value instead of the session-derived root.
	 */
	private readonly _overrideRoot: ISettableObservable<URI | undefined>;

	constructor(
		@ISessionsService private readonly sessionsService: ISessionsService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IPromptsService private readonly promptsService: IPromptsService,
		@ICommandService private readonly commandService: ICommandService,
		@ILogService private readonly logService: ILogService,
		@IFileService private readonly fileService: IFileService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		this._overrideRoot = observableValue(this, undefined);

		this.activeProjectRoot = derived(reader => {
			const override = this._overrideRoot.read(reader);
			if (override) {
				consoleObservableLogger.debug(`constructor(sessionsService=${sessionsService},instantiationService=${instantiationService},promptsService=${promptsService},commandService=${commandService},logService=${logService},fileService=${fileService},notificationService=${notificationService}): override → ${override}`);
				return override;
			}
			const session = this.sessionsService.activeSession.read(reader);
			const folder = session?.workspace.read(reader)?.folders[0];
			const root = folder?.workingDirectory;
			if (root?.scheme === AGENT_HOST_SCHEME) {
				consoleObservableLogger.debug(`constructor(sessionsService=${sessionsService},instantiationService=${instantiationService},promptsService=${promptsService},commandService=${commandService},logService=${logService},fileService=${fileService},notificationService=${notificationService}): folder → ${folder}`);
				consoleObservableLogger.debug(`constructor(sessionsService=${sessionsService},instantiationService=${instantiationService},promptsService=${promptsService},commandService=${commandService},logService=${logService},fileService=${fileService},notificationService=${notificationService}): session → ${session}`);
				return undefined;
			}
			return root;
		});

		this.hasOverrideProjectRoot = derived(reader => {
			return this._overrideRoot.read(reader) !== undefined;
		});
	}

	getActiveProjectRoot(): URI | undefined {
		const override = this._overrideRoot.get();
		consoleObservableLogger.debug(`getActiveProjectRoot(): override → ${override}`);
		consoleObservableLogger.debug('>>> Entering getActiveProjectRoot()');
		if (override) {
			return override;
		}
		const session = this.sessionsService.activeSession.get();
		consoleObservableLogger.debug(`getActiveProjectRoot(): session → ${session}`);
		const folder = session?.workspace.get()?.folders[0];
		consoleObservableLogger.debug(`getActiveProjectRoot(): folder → ${folder}`);
		const root = folder?.workingDirectory;
		if (root?.scheme === AGENT_HOST_SCHEME) {
		consoleObservableLogger.debug('<<< Exiting getActiveProjectRoot()');
			return undefined;
		}
		return root;
	}

	setOverrideProjectRoot(root: URI): void {
		consoleObservableLogger.debug(`>>> Entering setOverrideProjectRoot(root=${root})`);
		this._overrideRoot.set(root, undefined);
		consoleObservableLogger.debug(`<<< Exiting setOverrideProjectRoot(root=${root})`);
	}

	clearOverrideProjectRoot(): void {
		consoleObservableLogger.debug('>>> Entering clearOverrideProjectRoot()');
		this._overrideRoot.set(undefined, undefined);
		consoleObservableLogger.debug('<<< Exiting clearOverrideProjectRoot()');
	}

	readonly managementSections: readonly AICustomizationManagementSection[] = [
		AICustomizationManagementSection.Agents,
		AICustomizationManagementSection.Skills,
		AICustomizationManagementSection.Instructions,
		AICustomizationManagementSection.Hooks,
		AICustomizationManagementSection.Automations,
		AICustomizationManagementSection.McpServers,
		AICustomizationManagementSection.Plugins,
		AICustomizationManagementSection.Tools,
		AICustomizationManagementSection.HarnessSettings,
	];

	readonly isSessionsWindow = true;

	readonly welcomePageFeatures = {
		showGettingStartedBanner: true,
	};

	/**
	 * Commits customization files. Always commits to the main repository
	 * so the change persists across worktrees. When a worktree is active
	 * the file is also committed there so the session sees it immediately.
	 */
	async commitFiles(_projectRoot: URI, fileUris: URI[]): Promise<void> {
		const session = this.sessionsService.activeSession.get();
		consoleObservableLogger.debug(`commitFiles(_projectRoot=${_projectRoot},fileUris=${fileUris}): session → ${session}`);
		const folder = session?.workspace.get()?.folders[0];
		consoleObservableLogger.debug(`commitFiles(_projectRoot=${_projectRoot},fileUris=${fileUris}): folder → ${folder}`);
		if (!folder?.root) {
			consoleObservableLogger.debug(`>>> Entering commitFiles(_projectRoot=${_projectRoot},fileUris=${fileUris})`);
			consoleObservableLogger.debug(`<<< Exiting commitFiles(_projectRoot=${_projectRoot},fileUris=${fileUris})`);
			return;
		}

		for (const fileUri of fileUris) {
			await this.commitFileToRepos(fileUri, folder.root, folder.workingDirectory);
		}
	}

	/**
	 * Commits the deletion of files that have already been removed from disk.
	 * Always stages + commits the removal in the main repository, and also
	 * in the worktree if one is active.
	 */
	async deleteFiles(_projectRoot: URI, fileUris: URI[]): Promise<void> {
		const session = this.sessionsService.activeSession.get();
		consoleObservableLogger.debug(`deleteFiles(_projectRoot=${_projectRoot},fileUris=${fileUris}): session → ${session}`);
		const folder = session?.workspace.get()?.folders[0];
		consoleObservableLogger.debug(`deleteFiles(_projectRoot=${_projectRoot},fileUris=${fileUris}): folder → ${folder}`);
		if (!folder?.root) {
			consoleObservableLogger.debug(`>>> Entering deleteFiles(_projectRoot=${_projectRoot},fileUris=${fileUris})`);
			consoleObservableLogger.debug(`<<< Exiting deleteFiles(_projectRoot=${_projectRoot},fileUris=${fileUris})`);
			return;
		}

		for (const fileUri of fileUris) {
			await this.commitDeletionToRepos(fileUri, folder.root, folder.workingDirectory);
		}
	}

	/**
	 * Computes the repository-relative path for a file. The file may be
	 * located under the worktree or the repository root.
	 */
	private getRelativePath(fileUri: URI, repositoryUri: URI, worktreeUri: URI | undefined): string | undefined {
		// Try worktree first (when active, files are written under it)
		if (worktreeUri) {
			consoleObservableLogger.debug(`>>> Entering getRelativePath(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri})`);
			const rel = relativePath(worktreeUri, fileUri);
			if (rel) {
				consoleObservableLogger.debug(`getRelativePath(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): rel → ${rel}`);
				return rel;
			consoleObservableLogger.debug(`<<< Exiting getRelativePath(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri})`);
			}
		}
		return relativePath(repositoryUri, fileUri);
	}

	/**
	 * Commits a single file to the main repository and optionally the worktree.
	 * Copies the file content between trees when needed.
	 */
	private async commitFileToRepos(fileUri: URI, repositoryUri: URI, worktreeUri: URI | undefined): Promise<void> {
		const relPath = this.getRelativePath(fileUri, repositoryUri, worktreeUri);
		consoleObservableLogger.debug(`commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): relPath → ${relPath}`);
		if (!relPath) {
			consoleObservableLogger.debug(`>>> Entering commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri})`);
			consoleObservableLogger.error(`Exception in commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri})`);
			return;
		}

		const repoFileUri = URI.joinPath(repositoryUri, relPath);
		consoleObservableLogger.debug(`commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): repoFileUri → ${repoFileUri}`);

		// 1. Always commit to main repository
		try {
			if (repoFileUri.toString() !== fileUri.toString()) {
				const content = await this.fileService.readFile(fileUri);
				await this.fileService.writeFile(repoFileUri, content.value);
			}
			await this.commandService.executeCommand(
				'github.copilot.cli.sessions.commitToRepository',
				{ repositoryUri, fileUri: repoFileUri }
			);
		} catch (error) {
			this.logService.error('[SessionsAICustomizationWorkspaceService] Failed to commit to repository:', error);
			if (worktreeUri) {
				this.notificationService.notify({
					severity: Severity.Warning,
					message: localize('commitToRepoFailed', "Your customization was saved to this session's worktree, but we couldn't apply it to the default branch. You may need to apply it manually."),
				});
			}
		}

		// 2. Also commit to the worktree if active
		if (worktreeUri) {
			const worktreeFileUri = URI.joinPath(worktreeUri, relPath);
			consoleObservableLogger.debug(`commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): worktreeFileUri → ${worktreeFileUri}`);
			try {
				if (worktreeFileUri.toString() !== fileUri.toString()) {
					const content = await this.fileService.readFile(fileUri);
					consoleObservableLogger.debug(`commitFileToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): content → ${content}`);
					await this.fileService.writeFile(worktreeFileUri, content.value);
				}
				await this.commandService.executeCommand(
					'github.copilot.cli.sessions.commitToWorktree',
					{ worktreeUri, fileUri: worktreeFileUri }
				);
			} catch (error) {
				this.logService.error('[SessionsAICustomizationWorkspaceService] Failed to commit to worktree:', error);
			}
		}
	}

	/**
	 * Commits the deletion of a file to the main repository and optionally
	 * the worktree. The file is already deleted from disk before this is called;
	 * `git add` on a deleted path stages the removal.
	 */
	private async commitDeletionToRepos(fileUri: URI, repositoryUri: URI, worktreeUri: URI | undefined): Promise<void> {
		const relPath = this.getRelativePath(fileUri, repositoryUri, worktreeUri);
		consoleObservableLogger.debug(`commitDeletionToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): relPath → ${relPath}`);
		if (!relPath) {
			consoleObservableLogger.debug(`>>> Entering commitDeletionToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri})`);
			consoleObservableLogger.error(`Exception in commitDeletionToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting commitDeletionToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri})`);
			return;
		}

		const repoFileUri = URI.joinPath(repositoryUri, relPath);
		consoleObservableLogger.debug(`commitDeletionToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): repoFileUri → ${repoFileUri}`);

		// 1. Delete from main repository if it exists there, then commit
		try {
			if (await this.fileService.exists(repoFileUri)) {
				await this.fileService.del(repoFileUri, { useTrash: true, recursive: true });
			}
			await this.commandService.executeCommand(
				'github.copilot.cli.sessions.commitToRepository',
				{ repositoryUri, fileUri: repoFileUri }
			);
		} catch (error) {
			this.logService.error('[SessionsAICustomizationWorkspaceService] Failed to commit deletion to repository:', error);
			if (worktreeUri) {
				this.notificationService.notify({
					severity: Severity.Warning,
					message: localize('deleteFromRepoFailed', "Your customization was removed from this session's worktree, but we couldn't apply the change to the default branch. You may need to remove it manually."),
				});
			}
		}

		// 2. Also commit the deletion in the worktree if active
		if (worktreeUri) {
			const worktreeFileUri = URI.joinPath(worktreeUri, relPath);
			consoleObservableLogger.debug(`commitDeletionToRepos(fileUri=${fileUri},repositoryUri=${repositoryUri},worktreeUri=${worktreeUri}): worktreeFileUri → ${worktreeFileUri}`);
			try {
				// The file may already be deleted from the worktree by the caller
				await this.commandService.executeCommand(
					'github.copilot.cli.sessions.commitToWorktree',
					{ worktreeUri, fileUri: worktreeFileUri }
				);
			} catch (error) {
				this.logService.error('[SessionsAICustomizationWorkspaceService] Failed to commit deletion to worktree:', error);
			}
		}
	}

	async generateCustomization(type: PromptsType): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering generateCustomization(type=${type})`);
		const creator = this.instantiationService.createInstance(CustomizationCreatorService);
		consoleObservableLogger.debug(`generateCustomization(type=${type}): creator → ${creator}`);
		await creator.createWithAI(type);
		consoleObservableLogger.debug(`<<< Exiting generateCustomization(type=${type})`);
	}

	async getFilteredPromptSlashCommands(token: CancellationToken): Promise<readonly IChatPromptSlashCommand[]> {
		return await this.promptsService.getPromptSlashCommands(token);
	}

	private static readonly _skillUIIntegrations: ReadonlyMap<string, string> = new Map([
		['act-on-feedback', localize('skillUI.actOnFeedback', "Used by the Submit Feedback button in the Changes toolbar")],
		['fix-ci', localize('skillUI.fixCi', "Used by the Fix Checks button in the Changes toolbar")],
		['code-review', localize('skillUI.codeReview', "Used by the Run Code Review button in the Changes view")],
		['generate-run-commands', localize('skillUI.generateRunCommands', "Used by the Run button in the title bar")],
		['create-pr', localize('skillUI.createPr', "Used by the Create PR button in the Changes toolbar")],
		['create-draft-pr', localize('skillUI.createDraftPr', "Used by the Create Draft PR button in the Changes toolbar")],
		['update-pr', localize('skillUI.updatePr', "Used by the Update Pull Request button in the Changes toolbar")],
		['merge-changes', localize('skillUI.mergeChanges', "Used by the Merge button in the Changes toolbar")],
		['commit', localize('skillUI.commit', "Used by the Commit button in the Changes toolbar")],
	]);

	getSkillUIIntegrations(): ReadonlyMap<string, string> {
		consoleObservableLogger.debug('>>> Entering getSkillUIIntegrations()');
		consoleObservableLogger.debug('<<< Exiting getSkillUIIntegrations()');
		return SessionsAICustomizationWorkspaceService._skillUIIntegrations;
	}
}
