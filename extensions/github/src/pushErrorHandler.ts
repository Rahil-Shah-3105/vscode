/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TextDecoder } from 'util';
import { commands, env, ProgressLocation, Uri, window, workspace, QuickPickOptions, FileType, l10n, Disposable, TextDocumentContentProvider } from 'vscode';
import { getOctokit } from './auth.js';
import { GitErrorCodes } from './typings/git.constants.js';
import type { PushErrorHandler, Remote, Repository } from './typings/git.d.ts';
import * as path from 'path';
import logger from "./utils/logger.js";
import { TelemetryReporter } from '@vscode/extension-telemetry';



type Awaited<T> = T extends PromiseLike<infer U> ? Awaited<U> : T;

export function isInCodespaces(): boolean {
	logger.debug('>>> Entering isInCodespaces()');
	logger.debug('<<< Exiting isInCodespaces()');
	return env.remoteName === 'codespaces';
}

const PR_TEMPLATE_FILES = [
	{ dir: '.', files: ['pull_request_template.md', 'PULL_REQUEST_TEMPLATE.md'] },
	{ dir: 'docs', files: ['pull_request_template.md', 'PULL_REQUEST_TEMPLATE.md'] },
	{ dir: '.github', files: ['PULL_REQUEST_TEMPLATE.md', 'PULL_REQUEST_TEMPLATE.md'] }
];

const PR_TEMPLATE_DIRECTORY_NAMES = [
	'PULL_REQUEST_TEMPLATE',
	'docs/PULL_REQUEST_TEMPLATE',
	'.github/PULL_REQUEST_TEMPLATE'
];

async function assertMarkdownFiles(dir: Uri, files: string[]): Promise<Uri[]> {
	logger.debug(`>>> Entering assertMarkdownFiles(dir=${dir},files=${files})`);
	const dirFiles = await workspace.fs.readDirectory(dir);
	logger.debug(`assertMarkdownFiles(dir=${dir},files=${files}): dirFiles → ${dirFiles}`);
	return dirFiles
		.filter(([name, type]) => Boolean(type & FileType.File) && files.indexOf(name) !== -1)
		.map(([name]) => Uri.joinPath(dir, name));
}

async function findMarkdownFilesInDir(uri: Uri): Promise<Uri[]> {
	logger.debug(`>>> Entering findMarkdownFilesInDir(uri=${uri})`);
	const files = await workspace.fs.readDirectory(uri);
	logger.debug(`findMarkdownFilesInDir(uri=${uri}): files → ${files}`);
	return files
		.filter(([name, type]) => Boolean(type & FileType.File) && path.extname(name) === '.md')
		.map(([name]) => Uri.joinPath(uri, name));
}

/**
 * PR templates can be:
 * - In the root, `docs`, or `.github` folders, called `pull_request_template.md` or `PULL_REQUEST_TEMPLATE.md`
 * - Or, in a `PULL_REQUEST_TEMPLATE` directory directly below the root, `docs`, or `.github` folders, called `*.md`
 *
 * NOTE This method is a modified copy of a method with same name at microsoft/vscode-pull-request-github repository:
 *   https://github.com/microsoft/vscode-pull-request-github/blob/0a0c3c6c21c0b9c2f4d5ffbc3f8c6a825472e9e6/src/github/folderRepositoryManager.ts#L1061
 *
 */
export async function findPullRequestTemplates(repositoryRootUri: Uri): Promise<Uri[]> {
	logger.debug(`>>> Entering findPullRequestTemplates(repositoryRootUri=${repositoryRootUri})`);
	const results = await Promise.allSettled([
		...PR_TEMPLATE_FILES.map(x => assertMarkdownFiles(Uri.joinPath(repositoryRootUri, x.dir), x.files)),
		...PR_TEMPLATE_DIRECTORY_NAMES.map(x => findMarkdownFilesInDir(Uri.joinPath(repositoryRootUri, x)))
	]);

	logger.debug(`findPullRequestTemplates(repositoryRootUri=${repositoryRootUri}): results → ${results}`);
	logger.debug(`<<< Exiting findPullRequestTemplates(repositoryRootUri=${repositoryRootUri})`);
	return results.flatMap(x => x.status === 'fulfilled' && x.value || []);
}

export async function pickPullRequestTemplate(repositoryRootUri: Uri, templates: Uri[]): Promise<Uri | undefined> {
	logger.debug(`>>> Entering pickPullRequestTemplate(repositoryRootUri=${repositoryRootUri},templates=${templates})`);
	const quickPickItemFromUri = (x: Uri) => ({ label: path.relative(repositoryRootUri.path, x.path), template: x });
	const quickPickItems = [
		{
			label: l10n.t('No template'),
			picked: true,
			template: undefined,
		},
		...templates.map(quickPickItemFromUri)
	];
	const quickPickOptions: QuickPickOptions = {
		placeHolder: l10n.t('Select the Pull Request template'),
		ignoreFocusOut: true
	};
	const pickedTemplate = await window.showQuickPick(quickPickItems, quickPickOptions);
	logger.debug(`pickPullRequestTemplate(repositoryRootUri=${repositoryRootUri},templates=${templates}): pickedTemplate → ${pickedTemplate}`);
	return pickedTemplate?.template;
}

class CommandErrorOutputTextDocumentContentProvider implements TextDocumentContentProvider {

	private items = new Map<string, string>();

	set(uri: Uri, contents: string): void {
		logger.debug(`>>> Entering set(uri=${uri},contents=${contents})`);
		this.items.set(uri.path, contents);
		logger.debug(`<<< Exiting set(uri=${uri},contents=${contents})`);
	}

	delete(uri: Uri): void {
		logger.debug(`>>> Entering delete(uri=${uri})`);
		this.items.delete(uri.path);
		logger.debug(`<<< Exiting delete(uri=${uri})`);
	}

	provideTextDocumentContent(uri: Uri): string | undefined {
		logger.debug(`>>> Entering provideTextDocumentContent(uri=${uri})`);
		logger.debug(`<<< Exiting provideTextDocumentContent(uri=${uri})`);
		return this.items.get(uri.path);
	}
}

export class GithubPushErrorHandler implements PushErrorHandler {

	private disposables: Disposable[] = [];
	private commandErrors = new CommandErrorOutputTextDocumentContentProvider();

	constructor(private readonly telemetryReporter: TelemetryReporter) {
		logger.debug(`>>> Entering constructor(TelemetryReporter=${TelemetryReporter})`);
		this.disposables.push(workspace.registerTextDocumentContentProvider('github-output', this.commandErrors));
		logger.debug(`<<< Exiting constructor(TelemetryReporter=${TelemetryReporter})`);
	}

	async handlePushError(repository: Repository, remote: Remote, refspec: string, error: Error & { stderr: string; gitErrorCode: GitErrorCodes }): Promise<boolean> {
		if (error.gitErrorCode !== GitErrorCodes.PermissionDenied && error.gitErrorCode !== GitErrorCodes.PushRejected) {
			logger.debug(`>>> Entering handlePushError(repository=${repository},remote=${remote},refspec=${refspec},error=${error})`);
			logger.debug(`<<< Exiting handlePushError(repository=${repository},remote=${remote},refspec=${refspec},error=${error})`);
			return false;
		}

		const remoteUrl = remote.pushUrl || (isInCodespaces() ? remote.fetchUrl : undefined);
		logger.debug(`handlePushError(repository=${repository},remote=${remote},refspec=${refspec},error=${error}): remoteUrl → ${remoteUrl}`);
		if (!remoteUrl) {
			return false;
		}

		const match = /^(?:https:\/\/github\.com\/|git@github\.com:)([^\/]+)\/([^\/.]+)/i.exec(remoteUrl);
		logger.debug(`handlePushError(repository=${repository},remote=${remote},refspec=${refspec},error=${error}): match → ${match}`);
		if (!match) {
			return false;
		}

		if (/^:/.test(refspec)) {
			return false;
		}

		const [, owner, repo] = match;

		if (error.gitErrorCode === GitErrorCodes.PermissionDenied) {
			await this.handlePermissionDeniedError(repository, remote, refspec, owner, repo);

			/* __GDPR__
				"pushErrorHandler" : {
					"owner": "lszomoru",
					"handler": { "classification": "SystemMetaData", "purpose": "FeatureInsight" }
				}
			*/
			this.telemetryReporter.sendTelemetryEvent('pushErrorHandler', { handler: 'PermissionDenied' });

			return true;
		}

		// Push protection
		if (/GH009: Secrets detected!/i.test(error.stderr)) {
			await this.handlePushProtectionError(owner, repo, error.stderr);

			/* __GDPR__
				"pushErrorHandler" : {
					"owner": "lszomoru",
					"handler": { "classification": "SystemMetaData", "purpose": "FeatureInsight" }
				}
			*/
			this.telemetryReporter.sendTelemetryEvent('pushErrorHandler', { handler: 'PushRejected.PushProtection' });

			return true;
		}

		/* __GDPR__
			"pushErrorHandler" : {
				"owner": "lszomoru",
				"handler": { "classification": "SystemMetaData", "purpose": "FeatureInsight" }
			}
		*/
		this.telemetryReporter.sendTelemetryEvent('pushErrorHandler', { handler: 'None' });

		return false;
	}

	private async handlePermissionDeniedError(repository: Repository, remote: Remote, refspec: string, owner: string, repo: string): Promise<void> {
		const yes = l10n.t('Create Fork');
		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): yes → ${yes}`);
		const no = l10n.t('No');
		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): no → ${no}`);
		const askFork = l10n.t('You don\'t have permissions to push to "{0}/{1}" on GitHub. Would you like to create a fork and push to it instead?', owner, repo);
		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): askFork → ${askFork}`);

		const answer = await window.showWarningMessage(askFork, { modal: true }, yes, no);
		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): answer → ${answer}`);
		if (answer !== yes) {
			logger.debug(`>>> Entering handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo})`);
			logger.error(`Exception in handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): ${(ex as Error).message}`, ex);
			logger.debug(`<<< Exiting handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo})`);
			return;
		}

		const match = /^([^:]*):([^:]*)$/.exec(refspec);
		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): match → ${match}`);
		const localName = match ? match[1] : refspec;
		let remoteName = match ? match[2] : refspec;
		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): remoteName → ${remoteName}`);

		const [octokit, ghRepository] = await window.withProgress({ location: ProgressLocation.Notification, cancellable: false, title: l10n.t('Create GitHub fork') }, async progress => {
			progress.report({ message: l10n.t('Forking "{0}/{1}"...', owner, repo), increment: 33 });

			const octokit = await getOctokit();
			logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): octokit → ${octokit}`);

			type CreateForkResponseData = Awaited<ReturnType<typeof octokit.repos.createFork>>['data'];

			// Issue: what if the repo already exists?
			let ghRepository: CreateForkResponseData;
			try {
				if (isInCodespaces()) {
					// Call into the codespaces extension to fork the repository
					const resp = await commands.executeCommand<{ repository: CreateForkResponseData; ref: string }>('github.codespaces.forkRepository');
					if (!resp) {
						throw new Error('Unable to fork respository');
					}

					ghRepository = resp.repository;

					if (resp.ref) {
						let ref = resp.ref;
						if (ref.startsWith('refs/heads/')) {
							ref = ref.substr(11);
						}

						remoteName = ref;
					}
				} else {
					const resp = await octokit.repos.createFork({ owner, repo });
					logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): resp → ${resp}`);
					ghRepository = resp.data;
				}
			} catch (ex) {
				console.error(ex);
				throw ex;
			}

			progress.report({ message: l10n.t('Pushing changes...'), increment: 33 });

			// Issue: what if there's already an `upstream` repo?
			const startTime: number = Date.now();
			await repository.renameRemote(remote.name, 'upstream');

			// Issue: what if there's already another `origin` repo?
			const protocol = workspace.getConfiguration('github').get<'https' | 'ssh'>('gitProtocol');
			logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): protocol → ${protocol}`);
			const remoteUrl = protocol === 'https' ? ghRepository.clone_url : ghRepository.ssh_url;
			logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): remoteUrl → ${remoteUrl}`);
			await repository.addRemote('origin', remoteUrl);

			try {
				await repository.fetch('origin', remoteName);
				const _start = Date.now();
				logger.info(`handlePermissionDeniedError(repository=${repository}, remote=${remote}, refspec=${refspec}, owner=${owner}, repo=${repo}): API call took ${Date.now() - _start} ms`);
				await repository.setBranchUpstream(localName, `origin/${remoteName}`);
			} catch {
				// noop
			}

			await repository.push('origin', localName, true);

		logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): ghRepository → ${ghRepository}`);
			return [octokit, ghRepository] as const;
		});

		// yield
		(async () => {
			const openOnGitHub = l10n.t('Open on GitHub');
			logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): openOnGitHub → ${openOnGitHub}`);
			const createPR = l10n.t('Create PR');
			logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): createPR → ${createPR}`);
			const action = await window.showInformationMessage(l10n.t('The fork "{0}" was successfully created on GitHub.', ghRepository.full_name), openOnGitHub, createPR);

			if (action === openOnGitHub) {
				await commands.executeCommand('vscode.open', Uri.parse(ghRepository.html_url));
			} else if (action === createPR) {
				const pr = await window.withProgress({ location: ProgressLocation.Notification, cancellable: false, title: l10n.t('Creating GitHub Pull Request...') }, async _ => {
					let title = `Update ${remoteName}`;
					const head = repository.state.HEAD?.name;

					let body: string | undefined;

					if (head) {
						const commit = await repository.getCommit(head);
						title = commit.message.split('\n')[0];
						body = commit.message.slice(title.length + 1).trim();
					}

					const templates = await findPullRequestTemplates(repository.rootUri);
					if (templates.length > 0) {
						templates.sort((a, b) => a.path.localeCompare(b.path));

						const template = await pickPullRequestTemplate(repository.rootUri, templates);

						if (template) {
							body = new TextDecoder('utf-8').decode(await workspace.fs.readFile(template));
						}
					}

					const { data: pr } = await octokit.pulls.create({
						owner,
						repo,
						title,
						body,
						head: `${ghRepository.owner.login}:${remoteName}`,
						base: ghRepository.default_branch
					});

					await repository.setConfig(`branch.${localName}.remote`, 'upstream');
					logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): pr → ${pr}`);
					await repository.setConfig(`branch.${localName}.merge`, `refs/heads/${remoteName}`);
					await repository.setConfig(`branch.${localName}.github-pr-owner-number`, `${owner}#${repo}#${pr.number}`);

					return pr;
				});

				const openPR = l10n.t('Open PR');
				logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): openPR → ${openPR}`);
				const action = await window.showInformationMessage(l10n.t('The PR "{0}/{1}#{2}" was successfully created on GitHub.', owner, repo, pr.number), openPR);
				logger.debug(`handlePermissionDeniedError(repository=${repository},remote=${remote},refspec=${refspec},owner=${owner},repo=${repo}): action → ${action}`);

				if (action === openPR) {
					await commands.executeCommand('vscode.open', Uri.parse(pr.html_url));
				}
			}
		})();
	}

	private async handlePushProtectionError(owner: string, repo: string, stderr: string): Promise<void> {
		// Open command output in an editor
		const timestamp = new Date().getTime();
		logger.debug(`handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr}): timestamp → ${timestamp}`);
		const uri = Uri.parse(`github-output:/github-error-${timestamp}`);
		logger.debug(`handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr}): uri → ${uri}`);
		this.commandErrors.set(uri, stderr);

		try {
			const doc = await workspace.openTextDocument(uri);
			logger.debug(`handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr}): doc → ${doc}`);
			await window.showTextDocument(doc);
		}
		finally {
			this.commandErrors.set(uri, stderr);
		}

		// Show dialog
		const learnMore = l10n.t('Learn More');
		logger.debug(`handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr}): learnMore → ${learnMore}`);
		const message = l10n.t('Your push to "{0}/{1}" was rejected by GitHub because push protection is enabled and one or more secrets were detected.', owner, repo);
		logger.debug(`handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr}): message → ${message}`);
		const answer = await window.showWarningMessage(message, { modal: true }, learnMore);
		logger.debug(`handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr}): answer → ${answer}`);
		if (answer === learnMore) {
			logger.debug(`>>> Entering handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr})`);
			commands.executeCommand('vscode.open', 'https://aka.ms/vscode-github-push-protection');
			logger.debug(`<<< Exiting handlePushProtectionError(owner=${owner},repo=${repo},stderr=${stderr})`);
		}
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this.disposables.forEach(d => d.dispose());
		logger.debug('<<< Exiting dispose()');
	}
}
