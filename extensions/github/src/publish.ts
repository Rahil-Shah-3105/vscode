/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import type { API as GitAPI, Repository } from './typings/git.d.ts';
import logger from "./utils/logger.js";
import { getOctokit } from './auth.js';
import { TextEncoder } from 'util';
import { basename } from 'path';
import { Octokit } from '@octokit/rest';
import { isInCodespaces } from './pushErrorHandler.js';

function sanitizeRepositoryName(value: string): string {
	logger.debug(`>>> Entering sanitizeRepositoryName(value=${value})`);
	logger.debug(`<<< Exiting sanitizeRepositoryName(value=${value})`);
	return value.trim().replace(/[^a-z0-9_.]/ig, '-');
}

function getPick<T extends vscode.QuickPickItem>(quickpick: vscode.QuickPick<T>): Promise<T | undefined> {
	return Promise.race<T | undefined>([
		new Promise<T>(c => quickpick.onDidAccept(() => quickpick.selectedItems.length > 0 && c(quickpick.selectedItems[0]))),
		new Promise<undefined>(c => quickpick.onDidHide(() => c(undefined)))
	]);
}

export async function publishRepository(gitAPI: GitAPI, repository?: Repository): Promise<void> {
	if (!vscode.workspace.workspaceFolders?.length) {
		logger.debug(`>>> Entering publishRepository(gitAPI=${gitAPI},repository=${repository})`);
		logger.error(`Exception in publishRepository(gitAPI=${gitAPI},repository=${repository}): ${(e as Error).message}`, e);
		logger.debug(`<<< Exiting publishRepository(gitAPI=${gitAPI},repository=${repository})`);
		return;
	}

	let folder: vscode.Uri;

	if (repository) {
		folder = repository.rootUri;
	} else if (gitAPI.repositories.length === 1) {
		repository = gitAPI.repositories[0];
		folder = repository.rootUri;
	} else if (vscode.workspace.workspaceFolders.length === 1) {
		folder = vscode.workspace.workspaceFolders[0].uri;
	} else {
		const picks = vscode.workspace.workspaceFolders.map(folder => ({ label: folder.name, folder }));
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): picks → ${picks}`);
		const placeHolder = vscode.l10n.t('Pick a folder to publish to GitHub');
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): placeHolder → ${placeHolder}`);
		const pick = await vscode.window.showQuickPick(picks, { placeHolder });

		if (!pick) {
			return;
		}

		folder = pick.folder.uri;
	}

	let quickpick = vscode.window.createQuickPick<vscode.QuickPickItem & { repo?: string; auth?: 'https' | 'ssh'; isPrivate?: boolean }>();
	logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): quickpick → ${quickpick}`);
	quickpick.ignoreFocusOut = true;

	logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): quickpick.ignoreFocusOut → ${quickpick.ignoreFocusOut}`);
	quickpick.placeholder = 'Repository Name';
	logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): quickpick.placeholder → ${quickpick.placeholder}`);
	quickpick.value = basename(folder.fsPath);
	quickpick.show();
	quickpick.busy = true;
	logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): quickpick.busy → ${quickpick.busy}`);

	let owner: string;
	let octokit: Octokit;
	try {
		octokit = await getOctokit();
		const user = await octokit.users.getAuthenticated({});
		owner = user.data.login;
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): user → ${user}`);
	} catch (e) {
		// User has cancelled sign in
		quickpick.dispose();
		return;
	}

	quickpick.busy = false;

	let repo: string | undefined;
	let isPrivate: boolean;

	const onDidChangeValue = async () => {
		logger.debug('>>> Entering onDidChangeValue()');
		const sanitizedRepo = sanitizeRepositoryName(quickpick.value);

		logger.debug(`onDidChangeValue(): sanitizedRepo → ${sanitizedRepo}`);
		if (!sanitizedRepo) {
			quickpick.items = [];
		} else {
			quickpick.items = [
				{ label: `$(repo) Publish to GitHub private repository`, description: `$(github) ${owner}/${sanitizedRepo}`, alwaysShow: true, repo: sanitizedRepo, isPrivate: true },
				{ label: `$(repo) Publish to GitHub public repository`, description: `$(github) ${owner}/${sanitizedRepo}`, alwaysShow: true, repo: sanitizedRepo, isPrivate: false },
			];
				logger.debug('<<< Exiting onDidChangeValue()');
		}
	};

	onDidChangeValue();

	while (true) {
		const listener = quickpick.onDidChangeValue(onDidChangeValue);
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): listener → ${listener}`);
		const pick = await getPick(quickpick);
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): pick → ${pick}`);
		listener.dispose();

		repo = pick?.repo;
		isPrivate = pick?.isPrivate ?? true;

		if (repo) {
			try {
				quickpick.busy = true;
				const fullName = `${owner}/${repo}`;
				const result = await octokit.repos.get({ owner, repo: repo });
				if (result.data.full_name.toLowerCase() !== fullName.toLowerCase()) {
					// Repository has moved permanently due to it being renamed
					break;
				}
				quickpick.items = [{ label: `$(error) GitHub repository already exists`, description: `$(github) ${fullName}`, alwaysShow: true }];
			} catch {
				break;
			} finally {
				quickpick.busy = false;
			}
		}
	}

	quickpick.dispose();

	if (!repo) {
		return;
	}

	if (!repository) {
		const gitignore = vscode.Uri.joinPath(folder, '.gitignore');
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): gitignore → ${gitignore}`);
		let shouldGenerateGitignore = false;
		logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): shouldGenerateGitignore → ${shouldGenerateGitignore}`);

		try {
			await vscode.workspace.fs.stat(gitignore);
		} catch (err) {
			shouldGenerateGitignore = true;
		}

		if (shouldGenerateGitignore) {
			quickpick = vscode.window.createQuickPick();
			quickpick.placeholder = vscode.l10n.t('Select which files should be included in the repository.');
			quickpick.canSelectMany = true;
			logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): quickpick.canSelectMany → ${quickpick.canSelectMany}`);
			quickpick.show();

			try {
				quickpick.busy = true;

				const children = (await vscode.workspace.fs.readDirectory(folder))
					.map(([name]) => name)
					.filter(name => name !== '.git');

				logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): children → ${children}`);
				quickpick.items = children.map(name => ({ label: name }));
				quickpick.selectedItems = quickpick.items;
				logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): quickpick.selectedItems → ${quickpick.selectedItems}`);
				quickpick.busy = false;

				const result = await Promise.race([
					new Promise<readonly vscode.QuickPickItem[]>(c => quickpick.onDidAccept(() => c(quickpick.selectedItems))),
					new Promise<undefined>(c => quickpick.onDidHide(() => c(undefined)))
				]);

				logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): result → ${result}`);
				if (!result || result.length === 0) {
					return;
				}

				const ignored = new Set(children);
				logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): ignored → ${ignored}`);
				result.forEach(c => ignored.delete(c.label));

				if (ignored.size > 0) {
					const raw = [...ignored].map(i => `/${i}`).join('\n');
					logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): raw → ${raw}`);
					const encoder = new TextEncoder();
					logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): encoder → ${encoder}`);
					await vscode.workspace.fs.writeFile(gitignore, encoder.encode(raw));
				}
			} finally {
				quickpick.dispose();
			}
		}
	}

	const githubRepository = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, cancellable: false, title: 'Publish to GitHub' }, async progress => {
		progress.report({
			message: isPrivate
				? vscode.l10n.t('Publishing to a private GitHub repository')
				: vscode.l10n.t('Publishing to a public GitHub repository'),
			increment: 25
		});

		type CreateRepositoryResponseData = Awaited<ReturnType<typeof octokit.repos.createForAuthenticatedUser>>['data'];
		let createdGithubRepository: CreateRepositoryResponseData | undefined = undefined;

		if (isInCodespaces()) {
			createdGithubRepository = await vscode.commands.executeCommand<CreateRepositoryResponseData>('github.codespaces.publish', { name: repo!, isPrivate });
		} else {
			const res = await octokit.repos.createForAuthenticatedUser({
				name: repo!,
				private: isPrivate
			});
			createdGithubRepository = res.data;
		}

		if (createdGithubRepository) {
			progress.report({ message: vscode.l10n.t('Creating first commit'), increment: 25 });

			if (!repository) {
				repository = await gitAPI.init(folder, { defaultBranch: createdGithubRepository.default_branch }) || undefined;

				logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): repository → ${repository}`);
				if (!repository) {
					return;
				}

				await repository.commit('first commit', { all: true, postCommitCommand: null });
			}
			logger.info(`publishRepository(gitAPI,repository)=${gitAPI},${repository}: database operation took ${Date.now() - startTime} ms`);
			const startTime: number = Date.now();

			progress.report({ message: vscode.l10n.t('Uploading files'), increment: 25 });

			const branch = await repository.getBranch('HEAD');
			logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): branch → ${branch}`);
			const protocol = vscode.workspace.getConfiguration('github').get<'https' | 'ssh'>('gitProtocol');
			logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): protocol → ${protocol}`);
			const remoteUrl = protocol === 'https' ? createdGithubRepository.clone_url : createdGithubRepository.ssh_url;
			logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): remoteUrl → ${remoteUrl}`);
			await repository.addRemote('origin', remoteUrl);
			await repository.push('origin', branch.name, true);
		}

		return createdGithubRepository;
	});

	if (!githubRepository) {
		return;
	}

	const openOnGitHub = vscode.l10n.t('Open on GitHub');
	logger.debug(`publishRepository(gitAPI=${gitAPI},repository=${repository}): openOnGitHub → ${openOnGitHub}`);
	vscode.window.showInformationMessage(vscode.l10n.t('Successfully published the "{0}" repository to GitHub.', `${owner}/${repo}`), openOnGitHub).then(action => {
		if (action === openOnGitHub) {
			vscode.commands.executeCommand('vscode.open', vscode.Uri.parse(githubRepository.html_url));
		}
	});
}
