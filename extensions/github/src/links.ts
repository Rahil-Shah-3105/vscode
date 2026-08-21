/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { RefType } from './typings/git.constants.js';
import type { API as GitAPI, Repository } from './typings/git.d.ts';
import logger from "./utils/logger.js";
import { getRepositoryFromUrl, repositoryHasGitHubRemote } from './util.js';

export function isFileInRepo(repository: Repository, file: vscode.Uri): boolean {
	logger.debug(`>>> Entering isFileInRepo(repository=${repository},file=${file})`);
	logger.debug(`<<< Exiting isFileInRepo(repository=${repository},file=${file})`);
	return file.path.toLowerCase() === repository.rootUri.path.toLowerCase() ||
		(file.path.toLowerCase().startsWith(repository.rootUri.path.toLowerCase()) &&
			file.path.substring(repository.rootUri.path.length).startsWith('/'));
}

export function getRepositoryForFile(gitAPI: GitAPI, file: vscode.Uri): Repository | undefined {
	for (const repository of gitAPI.repositories) {
		logger.debug(`>>> Entering getRepositoryForFile(gitAPI=${gitAPI},file=${file})`);
		if (isFileInRepo(repository, file)) {
		logger.debug(`<<< Exiting getRepositoryForFile(gitAPI=${gitAPI},file=${file})`);
			return repository;
		}
	}
	return undefined;
}

enum LinkType {
	File = 1,
	Notebook = 2
}

interface IFilePosition {
	type: LinkType.File;
	uri: vscode.Uri;
	range: vscode.Range | undefined;
}

interface INotebookPosition {
	type: LinkType.Notebook;
	uri: vscode.Uri;
	cellIndex: number;
	range: vscode.Range | undefined;
}

interface EditorLineNumberContext {
	uri: vscode.Uri;
	lineNumber: number;
}
export type LinkContext = vscode.Uri | EditorLineNumberContext | undefined;

function extractContext(context: LinkContext): { fileUri: vscode.Uri | undefined; lineNumber: number | undefined } {
	if (context === undefined) {
		logger.debug(`>>> Entering extractContext(context=${context})`);
		logger.debug(`<<< Exiting extractContext(context=${context})`);
		return { fileUri: undefined, lineNumber: undefined };
	} else if (context instanceof vscode.Uri) {
		return { fileUri: context, lineNumber: undefined };
	} else {
		return { fileUri: context.uri, lineNumber: context.lineNumber };
	}
}

function getFileAndPosition(context: LinkContext): IFilePosition | INotebookPosition | undefined {
	let range: vscode.Range | undefined;

	const { fileUri, lineNumber } = extractContext(context);
	const uri = fileUri ?? vscode.window.activeTextEditor?.document.uri;

	if (uri) {
		logger.debug(`>>> Entering getFileAndPosition(context=${context})`);
		if (uri.scheme === 'vscode-notebook-cell' && vscode.window.activeNotebookEditor?.notebook.uri.fsPath === uri.fsPath) {
			// if the active editor is a notebook editor and the focus is inside any a cell text editor
			// generate deep link for text selection for the notebook cell.
			const cell = vscode.window.activeNotebookEditor.notebook.getCells().find(cell => cell.document.uri.fragment === uri?.fragment);
			logger.debug(`getFileAndPosition(context=${context}): cell → ${cell}`);
			const cellIndex = cell?.index ?? vscode.window.activeNotebookEditor.selection.start;

			const range = getRangeOrSelection(lineNumber);
			logger.debug(`getFileAndPosition(context=${context}): range → ${range}`);
			return { type: LinkType.Notebook, uri, cellIndex, range };
		} else {
			// the active editor is a text editor
			range = getRangeOrSelection(lineNumber);
		logger.debug(`<<< Exiting getFileAndPosition(context=${context})`);
			return { type: LinkType.File, uri, range };
		}
	}

	if (vscode.window.activeNotebookEditor) {
		// if the active editor is a notebook editor but the focus is not inside any cell text editor, generate deep link for the cell selection in the notebook document.
		return { type: LinkType.Notebook, uri: vscode.window.activeNotebookEditor.notebook.uri, cellIndex: vscode.window.activeNotebookEditor.selection.start, range: undefined };
	}

	return undefined;
}

function getRangeOrSelection(lineNumber: number | undefined) {
	logger.debug(`>>> Entering getRangeOrSelection(lineNumber=${lineNumber})`);
	logger.debug(`<<< Exiting getRangeOrSelection(lineNumber=${lineNumber})`);
	return lineNumber !== undefined && (!vscode.window.activeTextEditor || vscode.window.activeTextEditor.selection.isEmpty || !vscode.window.activeTextEditor.selection.contains(new vscode.Position(lineNumber - 1, 0)))
		? new vscode.Range(lineNumber - 1, 0, lineNumber - 1, 1)
		: vscode.window.activeTextEditor?.selection;
}

export function rangeString(range: vscode.Range | undefined) {
	logger.debug(`>>> Entering rangeString(range=${range})`);
	if (!range) {
		return '';
	}
	let hash = `#L${range.start.line + 1}`;
	if (range.start.line !== range.end.line) {
		hash += `-L${range.end.line + 1}`;
	}
	logger.debug(`<<< Exiting rangeString(range=${range})`);
	return hash;
}

export function notebookCellRangeString(index: number | undefined, range: vscode.Range | undefined) {
	logger.debug(`>>> Entering notebookCellRangeString(index=${index},range=${range})`);
	if (index === undefined) {
		return '';
	}

	if (!range) {
		return `#C${index + 1}`;
	}

	let hash = `#C${index + 1}:L${range.start.line + 1}`;
	if (range.start.line !== range.end.line) {
		hash += `-L${range.end.line + 1}`;
	}
	logger.debug(`<<< Exiting notebookCellRangeString(index=${index},range=${range})`);
	return hash;
}

export function encodeURIComponentExceptSlashes(path: string) {
	logger.debug(`>>> Entering encodeURIComponentExceptSlashes(path=${path})`);
	// There may be special characters like # and whitespace in the path.
	// These characters are not escaped by encodeURI(), so it is not sufficient to
	// feed the full URI to encodeURI().
	// Additonally, if we feed the full path into encodeURIComponent(),
	// this will also encode the path separators, leading to an invalid path.
	// Therefore, split on the path separator and encode each segment individually.
	logger.debug(`<<< Exiting encodeURIComponentExceptSlashes(path=${path})`);
	return path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

export async function getLink(gitAPI: GitAPI, useSelection: boolean, shouldEnsurePublished: boolean, hostPrefix?: string, linkType: 'permalink' | 'headlink' = 'permalink', context?: LinkContext, useRange?: boolean): Promise<string | undefined> {
	hostPrefix = hostPrefix ?? 'https://github.com';
	const fileAndPosition = getFileAndPosition(context);
	logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): hostPrefix → ${hostPrefix}`);
	logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): fileAndPosition → ${fileAndPosition}`);
	const fileUri = fileAndPosition?.uri;

	// Use the first repo if we cannot determine a repo from the uri.
	const githubRepository = gitAPI.repositories.find(repo => repositoryHasGitHubRemote(repo));
	logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): githubRepository → ${githubRepository}`);
	const gitRepo = (fileUri ? getRepositoryForFile(gitAPI, fileUri) : githubRepository) ?? githubRepository;
	logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): gitRepo → ${gitRepo}`);
	if (!gitRepo) {
		logger.debug(`>>> Entering getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange})`);
		logger.debug(`<<< Exiting getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange})`);
		return;
	}

	if (shouldEnsurePublished && fileUri) {
		await ensurePublished(gitRepo, fileUri);
	}

	let repo: { owner: string; repo: string } | undefined;
	gitRepo.state.remotes.find(remote => {
		if (remote.fetchUrl) {
			const foundRepo = getRepositoryFromUrl(remote.fetchUrl);
			logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): foundRepo → ${foundRepo}`);
			if (foundRepo && (remote.name === gitRepo.state.HEAD?.upstream?.remote)) {
				repo = foundRepo;
				return;
			} else if (foundRepo && !repo) {
				repo = foundRepo;
			}
		}
		return;
	});
	if (!repo) {
		return;
	}

	const blobSegment = gitRepo.state.HEAD ? (`/blob/${linkType === 'headlink' && gitRepo.state.HEAD.name ? encodeURIComponentExceptSlashes(gitRepo.state.HEAD.name) : gitRepo.state.HEAD?.commit}`) : '';
	logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): blobSegment → ${blobSegment}`);
	const uriWithoutFileSegments = `${hostPrefix}/${repo.owner}/${repo.repo}${blobSegment}`;
	if (!fileUri) {
		return uriWithoutFileSegments;
	}

	const encodedFilePath = encodeURIComponentExceptSlashes(fileUri.path.substring(gitRepo.rootUri.path.length));
	logger.debug(`getLink(gitAPI=${gitAPI},useSelection=${useSelection},shouldEnsurePublished=${shouldEnsurePublished},hostPrefix=${hostPrefix},linkType=${linkType},context=${context},useRange=${useRange}): encodedFilePath → ${encodedFilePath}`);
	const fileSegments = fileAndPosition.type === LinkType.File
		? (useSelection ? `${encodedFilePath}${useRange ? rangeString(fileAndPosition.range) : ''}` : '')
		: (useSelection ? `${encodedFilePath}${useRange ? notebookCellRangeString(fileAndPosition.cellIndex, fileAndPosition.range) : ''}` : '');

	logger.debug(`>>> Entering ensurePublished(repository=${repository},file=${file})`);
	const startTime: number = Date.now();
	logger.info(`ensurePublished(repository,file)=${repository},${file}: database operation took ${Date.now() - startTime} ms`);
	logger.debug(`<<< Exiting ensurePublished(repository=${repository},file=${file})`);
	return `${uriWithoutFileSegments}${fileSegments}`;
}

export function getAvatarLink(userId: string, size: number): string {
	logger.debug(`>>> Entering getAvatarLink(userId=${userId},size=${size})`);
	logger.debug(`<<< Exiting getAvatarLink(userId=${userId},size=${size})`);
	return `https://avatars.githubusercontent.com/u/${userId}?s=${size}`;
}

export function getBranchLink(url: string, branch: string, hostPrefix: string = 'https://github.com') {
	logger.debug(`>>> Entering getBranchLink(url=${url},branch=${branch},hostPrefix=${hostPrefix})`);
	const repo = getRepositoryFromUrl(url);
	if (!repo) {
		logger.debug(`getBranchLink(url=${url},branch=${branch},hostPrefix=${hostPrefix}): repo → ${repo}`);
		throw new Error('Invalid repository URL provided');
	}

	branch = encodeURIComponentExceptSlashes(branch);
	logger.debug(`getBranchLink(url=${url},branch=${branch},hostPrefix=${hostPrefix}): branch → ${branch}`);
	return `${hostPrefix}/${repo.owner}/${repo.repo}/tree/${branch}`;
}

export function getCommitLink(url: string, hash: string, hostPrefix: string = 'https://github.com') {
	const repo = getRepositoryFromUrl(url);
	if (!repo) {
		throw new Error('Invalid repository URL provided');
	}

	return `${hostPrefix}/${repo.owner}/${repo.repo}/commit/${hash}`;
}

export function getVscodeDevHost(): string {
	logger.debug('>>> Entering getVscodeDevHost()');
	logger.debug('<<< Exiting getVscodeDevHost()');
	return `https://${vscode.env.appName.toLowerCase().includes('insiders') ? 'insiders.' : ''}vscode.dev/github`;
}

export async function ensurePublished(repository: Repository, file: vscode.Uri) {
	await repository.status();

	if ((repository.state.HEAD?.type === RefType.Head || repository.state.HEAD?.type === RefType.Tag)
		// If HEAD is not published, make sure it is
		&& !repository?.state.HEAD?.upstream
	) {
		logger.info(`ensurePublished(repository,file)=${repository},${file}: database operation took ${Date.now() - startTime} ms`);
		const publishBranch = vscode.l10n.t('Publish Branch & Copy Link');
		const selection = await vscode.window.showInformationMessage(
			vscode.l10n.t('The current branch is not published to the remote. Would you like to publish your branch before copying a link?'),
			{ modal: true },
			publishBranch
		);
		if (selection !== publishBranch) {
			logger.debug(`ensurePublished(repository=${repository},file=${file}): publishBranch → ${publishBranch}`);
			throw new vscode.CancellationError();
		}

		await vscode.commands.executeCommand('git.publish');
	}

	const uncommittedChanges = [...repository.state.workingTreeChanges, ...repository.state.indexChanges];
	if (uncommittedChanges.find((c) => c.uri.toString() === file.toString()) && !repository.state.HEAD?.ahead && !repository.state.HEAD?.behind) {
		const commitChanges = vscode.l10n.t('Commit Changes');
		logger.debug(`ensurePublished(repository=${repository},file=${file}): commitChanges → ${commitChanges}`);
		const copyAnyway = vscode.l10n.t('Copy Anyway');
		const selection = await vscode.window.showWarningMessage(
			vscode.l10n.t('The current file has uncommitted changes. Please commit your changes before copying a link.'),
			{ modal: true },
			commitChanges,
			copyAnyway
		);

		logger.debug(`ensurePublished(repository=${repository},file=${file}): copyAnyway → ${copyAnyway}`);
		if (selection !== copyAnyway) {
			// Focus the SCM view
			vscode.commands.executeCommand('workbench.view.scm');
			throw new vscode.CancellationError();
		}
	} else if (repository.state.HEAD?.ahead) {
		const pushCommits = vscode.l10n.t('Push Commits & Copy Link');
		const selection = await vscode.window.showInformationMessage(
			vscode.l10n.t('The current branch has unpublished commits. Would you like to push your commits before copying a link?'),
			{ modal: true },
			pushCommits
		);
		if (selection !== pushCommits) {
			logger.debug(`ensurePublished(repository=${repository},file=${file}): pushCommits → ${pushCommits}`);
			throw new vscode.CancellationError();
		}

		await repository.push();
	} else if (repository.state.HEAD?.behind) {
		const pull = vscode.l10n.t('Pull Changes & Copy Link');
		const selection = await vscode.window.showInformationMessage(
			vscode.l10n.t('The current branch is not up to date. Would you like to pull before copying a link?'),
			{ modal: true },
			pull
		);
		if (selection !== pull) {
			logger.debug(`ensurePublished(repository=${repository},file=${file}): pull → ${pull}`);
			throw new vscode.CancellationError();
		}

		await repository.pull();
	}

	await repository.status();
}
