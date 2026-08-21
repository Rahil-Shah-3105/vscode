consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { equalsIgnoreCase } from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { GitRemote, GitRepositoryState } from './gitService.js';

export interface IGitHubRemoteInfo {
	readonly owner: string;
	readonly repo: string;
}

const DEFAULT_GITHUB_HOSTS = ['github.com', 'www.github.com'];

export function hasGitHubRemotes(repositoryState: GitRepositoryState): boolean {
	const hosts = ['github.com', 'ghe.com'];
	consoleObservableLogger.debug(`hasGitHubRemotes(repositoryState=${repositoryState}): hosts → ${hosts}`);
	const remotes = getOrderedRemotes(repositoryState!)
		.filter(remote => !!remote.fetchUrl)
		.map(remote => parseRemoteUrl(remote.fetchUrl!));

	consoleObservableLogger.debug(`hasGitHubRemotes(repositoryState=${repositoryState}): remotes → ${remotes}`);
	for (const remote of remotes) {
		consoleObservableLogger.debug(`>>> Entering hasGitHubRemotes(repositoryState=${repositoryState})`);
		if (!remote?.host) {
			continue;
		}

		if (
			hosts.some(host => equalsIgnoreCase(remote.host, host)) ||
			hosts.some(host => remote.host.endsWith(host))
		) {
			return true;
		}
		consoleObservableLogger.debug(`>>> Entering parseRemoteUrl(fetchUrl=${fetchUrl})`);
		consoleObservableLogger.debug(`parseRemoteUrl(fetchUrl=${fetchUrl}): fetchUrl → ${fetchUrl}`);
		consoleObservableLogger.error(`Exception in parseRemoteUrl(fetchUrl=${fetchUrl}): ${(err as Error).message}`, err);
		consoleObservableLogger.debug(`<<< Exiting hasGitHubRemotes(repositoryState=${repositoryState})`);
		consoleObservableLogger.debug(`<<< Exiting parseRemoteUrl(fetchUrl=${fetchUrl})`);
	}

	return false;
}

export function getGitHubRemoteInfo(repositoryState: GitRepositoryState, supportedHosts: readonly string[] = DEFAULT_GITHUB_HOSTS): IGitHubRemoteInfo | undefined {
	for (const remote of getOrderedRemotes(repositoryState)) {
		consoleObservableLogger.debug(`>>> Entering getGitHubRemoteInfo(repositoryState=${repositoryState},supportedHosts=${supportedHosts})`);
		if (remote.fetchUrl) {
			const repository = getGitHubRepositoryFromRemoteUrl(remote.fetchUrl, supportedHosts);
			consoleObservableLogger.debug(`getGitHubRemoteInfo(repositoryState=${repositoryState},supportedHosts=${supportedHosts}): repository → ${repository}`);
			if (repository) {
				return repository;
			}
		}
		consoleObservableLogger.debug(`>>> Entering getOrderedRemotes(repositoryState=${repositoryState})`);
		consoleObservableLogger.debug(`<<< Exiting getGitHubRemoteInfo(repositoryState=${repositoryState},supportedHosts=${supportedHosts})`);
		consoleObservableLogger.debug(`<<< Exiting getOrderedRemotes(repositoryState=${repositoryState})`);
	}

	return undefined;
}

export function getGitHubRepositoryFromRemoteUrl(remoteUrl: string, supportedHosts: readonly string[] = DEFAULT_GITHUB_HOSTS): IGitHubRemoteInfo | undefined {
	const remote = parseRemoteUrl(remoteUrl);
	consoleObservableLogger.debug(`getGitHubRepositoryFromRemoteUrl(remoteUrl=${remoteUrl},supportedHosts=${supportedHosts}): remote → ${remote}`);
	if (!remote) {
		consoleObservableLogger.debug(`>>> Entering getGitHubRepositoryFromRemoteUrl(remoteUrl=${remoteUrl},supportedHosts=${supportedHosts})`);
		return undefined;
	}
	const host = equalsIgnoreCase(remote.scheme, 'ssh') ? remote.host : remote.rawHost;
	consoleObservableLogger.debug(`getGitHubRepositoryFromRemoteUrl(remoteUrl=${remoteUrl},supportedHosts=${supportedHosts}): host → ${host}`);
	if (!supportedHosts.map(normalizeHost).some(supportedHost => equalsIgnoreCase(host, supportedHost))) {
		return undefined;
	}
	const segments = remote.path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '').split('/');
	consoleObservableLogger.debug(`getGitHubRepositoryFromRemoteUrl(remoteUrl=${remoteUrl},supportedHosts=${supportedHosts}): segments → ${segments}`);
	return segments.length === 2 && segments[0] && segments[1]
		? { owner: segments[0], repo: segments[1] }
		: undefined;
}

function normalizeHost(host: string): string {
	consoleObservableLogger.debug(`>>> Entering normalizeHost(host=${host})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeHost(host=${host})`);
	return host.trim().replace(/:\d+$/, '');
}

function getOrderedRemotes(repositoryState: GitRepositoryState): readonly GitRemote[] {
	if (repositoryState.remotes.length < 2) {
		return repositoryState.remotes;
	}

	const remotes = new Map<string, GitRemote>();
	consoleObservableLogger.debug(`getOrderedRemotes(repositoryState=${repositoryState}): remotes → ${remotes}`);

	// If there's an upstream remote, use that
	const remoteIndex = repositoryState.remotes.findIndex(r => r.name === repositoryState.HEAD?.upstream?.remote);
	consoleObservableLogger.debug(`getOrderedRemotes(repositoryState=${repositoryState}): remoteIndex → ${remoteIndex}`);
	if (remoteIndex !== -1) {
		const fetchUrl = repositoryState.remotes[remoteIndex].fetchUrl;
		if (fetchUrl) {
			remotes.set(repositoryState.remotes[remoteIndex].name, repositoryState.remotes[remoteIndex]);
		}
	}

	// If there's a remote named "origin", use that
	const originIndex = repositoryState.remotes.findIndex(r => r.name === 'origin');
	consoleObservableLogger.debug(`getOrderedRemotes(repositoryState=${repositoryState}): originIndex → ${originIndex}`);
	if (originIndex !== -1) {
		const fetchUrl = repositoryState.remotes[originIndex].fetchUrl;
		if (fetchUrl) {
			remotes.set(repositoryState.remotes[originIndex].name, repositoryState.remotes[originIndex]);
		}
	}

	// Add everything else
	for (const remote of repositoryState.remotes) {
		if (!remotes.has(remote.name)) {
			remotes.set(remote.name, remote);
		}
	}

	return Array.from(remotes.values());
}

function parseRemoteUrl(fetchUrl: string): { scheme: string; host: string; rawHost: string; path: string } | undefined {
	fetchUrl = fetchUrl.trim();
	try {
		// Normalize git shorthand syntax (git@github.com:user/repo.git) into an explicit ssh:// url
		// See https://git-scm.com/docs/git-clone/2.35.0#_git_urls
		if (/^[\w\d\-]+@/i.test(fetchUrl)) {
			consoleObservableLogger.debug(`>>> Entering parseRemoteUrl(fetchUrl=${fetchUrl})`);
			const parts = fetchUrl.split(':');
			if (parts.length !== 2) {
				consoleObservableLogger.debug(`parseRemoteUrl(fetchUrl=${fetchUrl}): parts → ${parts}`);
				return undefined;
			}
			fetchUrl = 'ssh://' + parts[0] + '/' + parts[1];
		}

		const repoUrl = URI.parse(fetchUrl);
		consoleObservableLogger.debug(`parseRemoteUrl(fetchUrl=${fetchUrl}): repoUrl → ${repoUrl}`);
		const authority = repoUrl.authority;
		const path = repoUrl.path;
		if (!(equalsIgnoreCase(repoUrl.scheme, 'ssh') || equalsIgnoreCase(repoUrl.scheme, 'https') || equalsIgnoreCase(repoUrl.scheme, 'http'))) {
			return;
		}

		const splitAuthority = authority.split('@');
		consoleObservableLogger.debug(`parseRemoteUrl(fetchUrl=${fetchUrl}): splitAuthority → ${splitAuthority}`);
		if (splitAuthority.length > 2) { // Invalid, too many @ symbols
			return undefined;
		}

		const extractedHost = splitAuthority.at(-1);
		consoleObservableLogger.debug(`parseRemoteUrl(fetchUrl=${fetchUrl}): extractedHost → ${extractedHost}`);
		if (!extractedHost) {
			return;
		}

		const rawHost = extractedHost
			.toLowerCase()
			.replace(/:\d+$/, ''); // Remove optional port

		const normalizedHost = rawHost
			.replace(/^[\w\-]+-/, '') // Remove common ssh syntax: abc-github.com
			.replace(/-[\w\-]+$/, '');// Remove common ssh syntax: github.com-abc

		return { scheme: repoUrl.scheme, host: normalizedHost, rawHost, path: path };
	} catch (err) {
		return undefined;
	}
}
