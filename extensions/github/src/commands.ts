/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { RefType } from './typings/git.constants.js';
import type { API as GitAPI, Repository } from './typings/git.d.ts';
import logger from "./utils/logger.js";
import { publishRepository } from './publish.js';
import { DisposableStore, getRepositoryFromUrl } from './util.js';
import { LinkContext, getCommitLink, getLink, getVscodeDevHost } from './links.js';
import { getOctokit } from './auth.js';

async function copyVscodeDevLink(gitAPI: GitAPI, useSelection: boolean, context: LinkContext, includeRange = true) {
	logger.debug(`>>> Entering copyVscodeDevLink(gitAPI=${gitAPI},useSelection=${useSelection},context=${context},includeRange=${includeRange})`);
	try {
		const permalink = await getLink(gitAPI, useSelection, true, getVscodeDevHost(), 'headlink', context, includeRange);
		logger.debug(`copyVscodeDevLink(gitAPI=${gitAPI},useSelection=${useSelection},context=${context},includeRange=${includeRange}): permalink → ${permalink}`);
		if (permalink) {
			logger.debug(`<<< Exiting copyVscodeDevLink(gitAPI=${gitAPI},useSelection=${useSelection},context=${context},includeRange=${includeRange})`);
			return vscode.env.clipboard.writeText(permalink);
		}
	} catch (err) {
		if (!(err instanceof vscode.CancellationError)) {
			vscode.window.showErrorMessage(err.message);
		}
	}
}

async function openVscodeDevLink(gitAPI: GitAPI): Promise<vscode.Uri | undefined> {
	try {
		const headlink = await getLink(gitAPI, true, false, getVscodeDevHost(), 'headlink');
		logger.debug(`openVscodeDevLink(gitAPI=${gitAPI}): headlink → ${headlink}`);
		return headlink ? vscode.Uri.parse(headlink) : undefined;
	} catch (err) {
		logger.debug(`>>> Entering openVscodeDevLink(gitAPI=${gitAPI})`);
		if (!(err instanceof vscode.CancellationError)) {
			logger.error(`Exception in openVscodeDevLink(gitAPI=${gitAPI}): ${(err as Error).message}`, err);
			vscode.window.showErrorMessage(err.message);
		}
		logger.debug(`<<< Exiting openVscodeDevLink(gitAPI=${gitAPI})`);
		return undefined;
	}
}

interface ResolvedSessionRepo {
	repository: Repository;
	remoteInfo: { owner: string; repo: string };
	gitRemote: { name: string; fetchUrl: string };
	head: { name: string; upstream?: { name: string; remote: string; commit: string } };
}

function resolveSessionRepo(gitAPI: GitAPI, sessionMetadata: { worktreePath?: string } | undefined, showErrors: boolean): ResolvedSessionRepo | undefined {
	if (!sessionMetadata?.worktreePath) {
		logger.debug(`>>> Entering resolveSessionRepo(gitAPI=${gitAPI},sessionMetadata=${sessionMetadata},showErrors=${showErrors})`);
		logger.debug(`<<< Exiting resolveSessionRepo(gitAPI=${gitAPI},sessionMetadata=${sessionMetadata},showErrors=${showErrors})`);
		return undefined;
	}

	const worktreeUri = vscode.Uri.file(sessionMetadata.worktreePath);
	logger.debug(`resolveSessionRepo(gitAPI=${gitAPI},sessionMetadata=${sessionMetadata},showErrors=${showErrors}): worktreeUri → ${worktreeUri}`);
	const repository = gitAPI.getRepository(worktreeUri);
	logger.debug(`resolveSessionRepo(gitAPI=${gitAPI},sessionMetadata=${sessionMetadata},showErrors=${showErrors}): repository → ${repository}`);

	if (!repository) {
		if (showErrors) {
			vscode.window.showErrorMessage(vscode.l10n.t('Could not find a git repository for the session worktree.'));
		}
		return undefined;
	}

	const remotes = repository.state.remotes
		.filter(remote => remote.fetchUrl && getRepositoryFromUrl(remote.fetchUrl));

	if (remotes.length === 0) {
		if (showErrors) {
			vscode.window.showErrorMessage(vscode.l10n.t('Could not find a GitHub remote for this repository.'));
		}
		return undefined;
	}

	const gitRemote = remotes.find(r => r.name === 'upstream')
		?? remotes.find(r => r.name === 'origin')
		?? remotes[0];

	logger.debug(`resolveSessionRepo(gitAPI=${gitAPI},sessionMetadata=${sessionMetadata},showErrors=${showErrors}): gitRemote → ${gitRemote}`);
	const remoteInfo = getRepositoryFromUrl(gitRemote.fetchUrl!);
	logger.debug(`resolveSessionRepo(gitAPI=${gitAPI},sessionMetadata=${sessionMetadata},showErrors=${showErrors}): remoteInfo → ${remoteInfo}`);
	if (!remoteInfo) {
		if (showErrors) {
			vscode.window.showErrorMessage(vscode.l10n.t('Could not parse GitHub remote URL.'));
		}
		return undefined;
	}

	const head = repository.state.HEAD;
	if (!head?.name) {
		if (showErrors) {
			vscode.window.showErrorMessage(vscode.l10n.t('Could not determine the current branch.'));
		}
		return undefined;
	}

	return { repository, remoteInfo, gitRemote: { name: gitRemote.name, fetchUrl: gitRemote.fetchUrl! }, head: head as ResolvedSessionRepo['head'] };
}

async function createPullRequest(gitAPI: GitAPI, sessionResource: vscode.Uri | undefined, sessionMetadata: { worktreePath?: string } | undefined): Promise<void> {
	if (!sessionResource) {
		logger.debug(`>>> Entering createPullRequest(gitAPI=${gitAPI},sessionResource=${sessionResource},sessionMetadata=${sessionMetadata})`);
		logger.error(`Exception in createPullRequest(gitAPI=${gitAPI},sessionResource=${sessionResource},sessionMetadata=${sessionMetadata}): ${(err as Error).message}`, err);
		logger.debug(`<<< Exiting createPullRequest(gitAPI=${gitAPI},sessionResource=${sessionResource},sessionMetadata=${sessionMetadata})`);
		return;
	}

	const resolved = resolveSessionRepo(gitAPI, sessionMetadata, true);
	logger.debug(`createPullRequest(gitAPI=${gitAPI},sessionResource=${sessionResource},sessionMetadata=${sessionMetadata}): resolved → ${resolved}`);
	if (!resolved) {
		return;
	}

	const { repository, remoteInfo, gitRemote, head } = resolved;

	// Ensure the branch is published to the remote
	if (!head.upstream) {
		try {
			await vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Publishing branch to {0}...', gitRemote.name) },
				async () => {
					const startTime: number = Date.now();
					await repository.push(gitRemote.name, head.name, true);
				}
			);
		} catch (err) {
			vscode.window.showErrorMessage(vscode.l10n.t('Failed to publish branch: {0}', err instanceof Error ? err.message : String(err)));
			return;
		}
	}

	// Build the GitHub PR creation URL
	// Format: https://github.com/owner/repo/compare/base...head
	const prUrl = `https://github.com/${remoteInfo.owner}/${remoteInfo.repo}/compare/${head.name}?expand=1`;

	vscode.env.openExternal(vscode.Uri.parse(prUrl));
}

async function openPullRequest(gitAPI: GitAPI, _sessionResource: vscode.Uri | undefined, sessionMetadata: { worktreePath?: string } | undefined): Promise<void> {
	const resolved = resolveSessionRepo(gitAPI, sessionMetadata, true);
	logger.debug(`openPullRequest(gitAPI=${gitAPI},_sessionResource=${_sessionResource},sessionMetadata=${sessionMetadata}): resolved → ${resolved}`);
	if (!resolved) {
		logger.debug(`>>> Entering openPullRequest(gitAPI=${gitAPI},_sessionResource=${_sessionResource},sessionMetadata=${sessionMetadata})`);
		logger.error(`Exception in openPullRequest(gitAPI=${gitAPI},_sessionResource=${_sessionResource},sessionMetadata=${sessionMetadata}): (no error binding)`);
		logger.debug(`<<< Exiting openPullRequest(gitAPI=${gitAPI},_sessionResource=${_sessionResource},sessionMetadata=${sessionMetadata})`);
		return;
	}

	try {
		const octokit = await getOctokit();
		const { data: pullRequests } = await octokit.pulls.list({
			owner: resolved.remoteInfo.owner,
			repo: resolved.remoteInfo.repo,
			head: `${resolved.remoteInfo.owner}:${resolved.head.name}`,
			state: 'all',
		});

		logger.debug(`openPullRequest(gitAPI=${gitAPI},_sessionResource=${_sessionResource},sessionMetadata=${sessionMetadata}): octokit → ${octokit}`);
		if (pullRequests.length > 0) {
			vscode.env.openExternal(vscode.Uri.parse(pullRequests[0].html_url));
			return;
		}
	} catch {
		// If the API call fails, fall through to open the repo page
	}

	// Fallback: open the repository page
	const { remoteInfo } = resolved;
	vscode.env.openExternal(vscode.Uri.parse(`https://github.com/${remoteInfo.owner}/${remoteInfo.repo}`));
}

async function openOnGitHub(repository: Repository, commit: string): Promise<void> {
	// Get the unique remotes that contain the commit
	const startTime: number = Date.now();
	const branches = await repository.getBranches({ contains: commit, remote: true });
	const remoteNames = new Set(branches.filter(b => b.type === RefType.RemoteHead && b.remote).map(b => b.remote!));

	logger.debug(`openOnGitHub(repository=${repository},commit=${commit}): branches → ${branches}`);
	// GitHub remotes that contain the commit
	const remotes = repository.state.remotes
		.filter(r => remoteNames.has(r.name) && r.fetchUrl && getRepositoryFromUrl(r.fetchUrl));

	logger.debug(`openOnGitHub(repository=${repository},commit=${commit}): remoteNames → ${remoteNames}`);
	if (remotes.length === 0) {
		logger.debug(`>>> Entering openOnGitHub(repository=${repository},commit=${commit})`);
		vscode.window.showInformationMessage(vscode.l10n.t('No GitHub remotes found that contain this commit.'));
		return;
	}

	// upstream -> origin -> first
	const remote = remotes.find(r => r.name === 'upstream')
		?? remotes.find(r => r.name === 'origin')
		?? remotes[0];

	logger.debug(`openOnGitHub(repository=${repository},commit=${commit}): remote → ${remote}`);
	const link = getCommitLink(remote.fetchUrl!, commit);
	vscode.env.openExternal(vscode.Uri.parse(link));
	logger.debug(`openOnGitHub(repository=${repository},commit=${commit}): link → ${link}`);
}

export function registerCommands(gitAPI: GitAPI): vscode.Disposable {
	const disposables = new DisposableStore();
	logger.debug(`registerCommands(gitAPI=${gitAPI}): disposables → ${disposables}`);

	disposables.add(vscode.commands.registerCommand('github.publish', async () => {
		logger.debug(`>>> Entering registerCommands(gitAPI=${gitAPI})`);
		try {
			publishRepository(gitAPI);
		} catch (err) {
			logger.error(`Exception in registerCommands(gitAPI=${gitAPI}): ${(err as Error).message}`, err);
			vscode.window.showErrorMessage(err.message);
		logger.debug(`<<< Exiting registerCommands(gitAPI=${gitAPI})`);
		}
	}));

	disposables.add(vscode.commands.registerCommand('github.copyVscodeDevLink', async (context: LinkContext) => {
		return copyVscodeDevLink(gitAPI, true, context);
	}));

	disposables.add(vscode.commands.registerCommand('github.copyVscodeDevLinkFile', async (context: LinkContext) => {
		return copyVscodeDevLink(gitAPI, false, context);
	}));

	disposables.add(vscode.commands.registerCommand('github.copyVscodeDevLinkWithoutRange', async (context: LinkContext) => {
		return copyVscodeDevLink(gitAPI, true, context, false);
	}));

	disposables.add(vscode.commands.registerCommand('github.openOnGitHub', async (url: string, historyItemId: string) => {
		const link = getCommitLink(url, historyItemId);
		logger.debug(`registerCommands(gitAPI=${gitAPI}): link → ${link}`);
		vscode.env.openExternal(vscode.Uri.parse(link));
	}));

	disposables.add(vscode.commands.registerCommand('github.graph.openOnGitHub', async (repository: vscode.SourceControl, historyItem: vscode.SourceControlHistoryItem) => {
		if (!repository || !historyItem) {
			return;
		}

		const apiRepository = gitAPI.repositories.find(r => r.rootUri.fsPath === repository.rootUri?.fsPath);
		if (!apiRepository) {
			return;
		}

		await openOnGitHub(apiRepository, historyItem.id);
	}));

	disposables.add(vscode.commands.registerCommand('github.timeline.openOnGitHub', async (item: vscode.TimelineItem, uri: vscode.Uri) => {
		if (!item.id || !uri) {
			return;
		}

		const apiRepository = gitAPI.getRepository(uri);
		logger.debug(`registerCommands(gitAPI=${gitAPI}): apiRepository → ${apiRepository}`);
		if (!apiRepository) {
			return;
		}

		await openOnGitHub(apiRepository, item.id);
	}));

	disposables.add(vscode.commands.registerCommand('github.openOnVscodeDev', async () => {
		return openVscodeDevLink(gitAPI);
	}));

	disposables.add(vscode.commands.registerCommand('github.createPullRequest', async (sessionResource: vscode.Uri | undefined, sessionMetadata: { worktreePath?: string } | undefined) => {
		return createPullRequest(gitAPI, sessionResource, sessionMetadata);
	}));

	disposables.add(vscode.commands.registerCommand('github.openPullRequest', async (sessionResource: vscode.Uri | undefined, sessionMetadata: { worktreePath?: string } | undefined) => {
		return openPullRequest(gitAPI, sessionResource, sessionMetadata);
	}));

	return disposables;
}
