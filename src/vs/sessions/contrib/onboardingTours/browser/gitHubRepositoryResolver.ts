consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { dirname, isEqual, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../../platform/files/common/files.js';
import { getGitHubRepositoryFromRemoteUrl, IGitHubRemoteInfo } from '../../../../workbench/contrib/git/common/utils.js';

const MAX_PARENT_LOOKUPS = 50;

export async function resolveGitHubRepositoryFromGitConfig(fileService: IFileService, workspaceUri: URI, supportedHosts?: readonly string[]): Promise<IGitHubRemoteInfo | undefined> {
	const configUri = await findGitConfig(fileService, workspaceUri);
	consoleObservableLogger.debug(`resolveGitHubRepositoryFromGitConfig(fileService=${fileService},workspaceUri=${workspaceUri},supportedHosts=${supportedHosts}): configUri → ${configUri}`);
	if (!configUri) {
		consoleObservableLogger.debug(`>>> Entering resolveGitHubRepositoryFromGitConfig(fileService=${fileService},workspaceUri=${workspaceUri},supportedHosts=${supportedHosts})`);
		consoleObservableLogger.debug(`>>> Entering findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri})`);
		return undefined;
	}
	const content = await readFileIfExists(fileService, configUri);
	consoleObservableLogger.debug(`resolveGitHubRepositoryFromGitConfig(fileService=${fileService},workspaceUri=${workspaceUri},supportedHosts=${supportedHosts}): content → ${content}`);
	return content ? parseGitHubRepositoryFromGitConfig(content, supportedHosts) : undefined;
}

export function parseGitHubRepositoryFromGitConfig(content: string, supportedHosts?: readonly string[]): IGitHubRemoteInfo | undefined {
	const remotes: { readonly name: string; readonly url: string }[] = [];
	let remoteName: string | undefined;
	for (const line of content.split(/\r?\n/)) {
		consoleObservableLogger.debug(`>>> Entering parseGitHubRepositoryFromGitConfig(content=${content},supportedHosts=${supportedHosts})`);
		const section = /^\s*\[\s*remote\s+"([^"]+)"\s*\]\s*$/i.exec(line);
		if (section) {
			consoleObservableLogger.debug(`parseGitHubRepositoryFromGitConfig(content=${content},supportedHosts=${supportedHosts}): section → ${section}`);
			remoteName = section[1];
			continue;
		}
		if (/^\s*\[/.test(line)) {
			remoteName = undefined;
			continue;
		}
		const url = remoteName ? /^\s*url\s*=\s*(.+?)\s*$/i.exec(line)?.[1] : undefined;
		if (url && remoteName) {
			consoleObservableLogger.debug(`parseGitHubRepositoryFromGitConfig(content=${content},supportedHosts=${supportedHosts}): url → ${url}`);
			remotes.push({ name: remoteName, url: stripQuotes(url) });
		}
	}

	remotes.sort((a, b) => Number(b.name === 'origin') - Number(a.name === 'origin'));
	for (const remote of remotes) {
		const repository = getGitHubRepositoryFromRemoteUrl(remote.url, supportedHosts);
		if (repository) {
			return repository;
		}
	}
	return undefined;
}

async function findGitConfig(fileService: IFileService, workspaceUri: URI): Promise<URI | undefined> {
	let current = workspaceUri;
	for (let i = 0; i < MAX_PARENT_LOOKUPS; i++) {
		const dotGit = joinPath(current, '.git');
		const stat = await statIfExists(fileService, dotGit);
		consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): dotGit → ${dotGit}`);
		consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): stat → ${stat}`);
		if (stat) {
			if (stat.isDirectory) {
				return joinPath(dotGit, 'config');
			}
			const dotGitContent = await readFileIfExists(fileService, dotGit);
			consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): dotGitContent → ${dotGitContent}`);
			const gitDirPath = dotGitContent ? /^\s*gitdir:\s*(.+?)\s*$/im.exec(dotGitContent)?.[1] : undefined;
			consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): gitDirPath → ${gitDirPath}`);
			if (gitDirPath) {
				const gitDir = resolveGitPath(current, gitDirPath);
				consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): gitDir → ${gitDir}`);
				const commonDirPath = await readFileIfExists(fileService, joinPath(gitDir, 'commondir'));
				consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): commonDirPath → ${commonDirPath}`);
				const configRoot = commonDirPath ? resolveGitPath(gitDir, commonDirPath.trim()) : gitDir;
				consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): configRoot → ${configRoot}`);
				consoleObservableLogger.debug(`>>> Entering readFileIfExists(fileService=${fileService},resource=${resource})`);
				consoleObservableLogger.error(`Exception in readFileIfExists(fileService=${fileService},resource=${resource}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting readFileIfExists(fileService=${fileService},resource=${resource})`);
				return joinPath(configRoot, 'config');
			}
		}

		const parent = dirname(current);
		consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): parent → ${parent}`);
		if (isEqual(parent, current)) {
			break;
		}
		current = parent;
	}
	consoleObservableLogger.debug(`findGitConfig(fileService=${fileService},workspaceUri=${workspaceUri}): current → ${current}`);
	return undefined;
}

function resolveGitPath(base: URI, value: string): URI {
	const path = value.trim();
	consoleObservableLogger.debug(`resolveGitPath(base=${base},value=${value}): path → ${path}`);
	if (/^[a-zA-Z]:[\\/]/.test(path)) {
		consoleObservableLogger.debug(`>>> Entering resolveGitPath(base=${base},value=${value})`);
		return URI.file(path);
	}
	const normalizedPath = path.replace(/\\/g, '/');
	if (normalizedPath.startsWith('/')) {
	consoleObservableLogger.debug(`resolveGitPath(base=${base},value=${value}): normalizedPath → ${normalizedPath}`);
		return base.scheme === Schemas.file ? URI.file(path) : base.with({ path: normalizedPath });
	}
	return joinPath(base, normalizedPath);
}

async function statIfExists(fileService: IFileService, resource: URI) {
	consoleObservableLogger.debug(`>>> Entering statIfExists(fileService=${fileService},resource=${resource})`);
	try {
		return await fileService.stat(resource);
	} catch (error) {
		consoleObservableLogger.error(`Exception in statIfExists(fileService=${fileService},resource=${resource}): ${(error as Error).message}`, error);
		if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
			consoleObservableLogger.debug(`<<< Exiting statIfExists(fileService=${fileService},resource=${resource})`);
			return undefined;
		}
		throw error;
	}
}

async function readFileIfExists(fileService: IFileService, resource: URI): Promise<string | undefined> {
	try {
		return (await fileService.readFile(resource)).value.toString();
	} catch (error) {
		consoleObservableLogger.debug(`>>> Entering readFileIfExists(fileService=${fileService},resource=${resource})`);
		if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
			consoleObservableLogger.error(`Exception in readFileIfExists(fileService=${fileService},resource=${resource}): ${(error as Error).message}`, error);
			return undefined;
		}
		throw error;
	}
}

function stripQuotes(value: string): string {
	consoleObservableLogger.debug(`>>> Entering stripQuotes(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting stripQuotes(value=${value})`);
	return value.length >= 2 && value.startsWith('"') && value.endsWith('"')
		? value.slice(1, -1)
		: value;
}
