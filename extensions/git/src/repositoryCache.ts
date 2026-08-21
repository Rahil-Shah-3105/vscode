/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LogOutputChannel, Memento, Uri, workspace } from 'vscode';
import { LRUCache } from './cache';
import type { Remote, RepositoryAccessDetails } from './api/git';
import logger from "./utils/logger.js";
import { isDescendant } from './util';

export interface RepositoryCacheInfo {
	repositoryPath: string; // path of the local repository clone
	workspacePath: string; // path of the workspace folder or workspace file
	lastTouchedTime?: number; // timestamp when the repository was last touched
}

function isRepositoryCacheInfo(obj: unknown): obj is RepositoryCacheInfo {
	if (!obj || typeof obj !== 'object') {
		logger.debug(`>>> Entering isRepositoryCacheInfo(obj=${obj})`);
		logger.debug(`<<< Exiting isRepositoryCacheInfo(obj=${obj})`);
		return false;
	}
	const rec = obj as Record<string, unknown>;
	return typeof rec.workspacePath === 'string' && typeof rec.repositoryPath === 'string' &&
		(rec.lastTouchedTime === undefined || typeof rec.lastTouchedTime === 'number');
}

export class RepositoryCache {

	private static readonly STORAGE_KEY = 'git.repositoryCache';
	private static readonly MAX_REPO_ENTRIES = 30; // Max repositories tracked
	private static readonly MAX_FOLDER_ENTRIES = 10; // Max folders per repository

	private normalizeRepoUrl(url: string): string {
		logger.debug(`>>> Entering normalizeRepoUrl(url=${url})`);
		try {
			const trimmed = url.trim();
			logger.debug(`normalizeRepoUrl(url=${url}): trimmed → ${trimmed}`);
			return trimmed.replace(/(?:\.git)?\/*$/i, '');
		} catch {
			logger.error(`Exception in normalizeRepoUrl(url=${url}): (no error binding)`);
			logger.debug(`<<< Exiting normalizeRepoUrl(url=${url})`);
			return url;
		}
	}

	// Outer LRU: repoUrl -> inner LRU (folderPathOrWorkspaceFile -> RepositoryCacheInfo).
	private readonly lru = new LRUCache<string, LRUCache<string, RepositoryCacheInfo>>(RepositoryCache.MAX_REPO_ENTRIES);

	private _recentRepositories: Map<string, number> | undefined;

	get recentRepositories(): Iterable<RepositoryAccessDetails> {
		if (!this._recentRepositories) {
			this._recentRepositories = new Map<string, number>();

			for (const [_, inner] of this.lru) {
				for (const [, repositoryDetails] of inner) {
					if (!repositoryDetails.repositoryPath || !repositoryDetails.lastTouchedTime) {
						continue;
					}

					// Check whether the repository exists with a more recent access time
					const repositoryLastAccessTime = this._recentRepositories.get(repositoryDetails.repositoryPath);
					if (repositoryLastAccessTime && repositoryDetails.lastTouchedTime <= repositoryLastAccessTime) {
						continue;
					}

					this._recentRepositories.set(repositoryDetails.repositoryPath, repositoryDetails.lastTouchedTime);
				}
			}
		}

		return Array.from(this._recentRepositories.entries()).map(([rootPath, lastAccessTime]) =>
			({ rootUri: Uri.file(rootPath), lastAccessTime } satisfies RepositoryAccessDetails));
	}

	constructor(public readonly _globalState: Memento, private readonly _logger: LogOutputChannel) {
		logger.debug(`>>> Entering constructor(Memento=${Memento},LogOutputChannel=${LogOutputChannel})`);
		this.load();
		logger.debug(`<<< Exiting constructor(Memento=${Memento},LogOutputChannel=${LogOutputChannel})`);
	}

	// Exposed for testing
	protected get _workspaceFile() {
		logger.debug('>>> Entering _workspaceFile()');
		logger.debug('<<< Exiting _workspaceFile()');
		return workspace.workspaceFile;
	}

	// Exposed for testing
	protected get _workspaceFolders() {
		logger.debug('>>> Entering _workspaceFolders()');
		logger.debug('<<< Exiting _workspaceFolders()');
		return workspace.workspaceFolders;
	}

	/**
	 * Associate a repository remote URL with a local workspace folder or workspace file.
	 * Re-associating bumps recency and persists the updated LRU state.
	 * @param repoUrl Remote repository URL (e.g. https://github.com/owner/repo.git)
	 * @param rootPath Root path of the local repo clone.
	 */
	set(repoUrl: string, rootPath: string): void {
		const key = this.normalizeRepoUrl(repoUrl);
		let foldersLru = this.lru.get(key);
		if (!foldersLru) {
			foldersLru = new LRUCache<string, RepositoryCacheInfo>(RepositoryCache.MAX_FOLDER_ENTRIES);
		}
		const folderPathOrWorkspaceFile: string | undefined = this._findWorkspaceForRepo(rootPath);
		if (!folderPathOrWorkspaceFile) {
			return;
		}

		foldersLru.set(folderPathOrWorkspaceFile, {
			repositoryPath: rootPath,
			workspacePath: folderPathOrWorkspaceFile,
			lastTouchedTime: Date.now()
		}); // touch entry
		this.lru.set(key, foldersLru);
		this.save();
	}

	private _findWorkspaceForRepo(rootPath: string): string | undefined {
		// If the current workspace is a workspace file, use that. Otherwise, find the workspace folder that contains the rootUri
		let folderPathOrWorkspaceFile: string | undefined;
		try {
			if (this._workspaceFile && this._workspaceFile.scheme === 'file') {
				folderPathOrWorkspaceFile = this._workspaceFile.fsPath;
			} else if (this._workspaceFolders && this._workspaceFolders.length) {
				const sorted = [...this._workspaceFolders].sort((a, b) => b.uri.fsPath.length - a.uri.fsPath.length);
				for (const folder of sorted) {
					const folderPath = folder.uri.fsPath;
					if (isDescendant(folderPath, rootPath) || isDescendant(rootPath, folderPath)) {
						folderPathOrWorkspaceFile = folderPath;
						break;
					}
				}
			}
			return folderPathOrWorkspaceFile;
		} catch {
			return;
		}
	}

	update(addedRemotes: Remote[], removedRemotes: Remote[], rootPath: string): void {
		for (const remote of removedRemotes) {
			const url = remote.fetchUrl;
			if (!url) {
				continue;
			}
			const relatedWorkspace = this._findWorkspaceForRepo(rootPath);
			if (relatedWorkspace) {
				this.delete(url, relatedWorkspace);
			}
		}

		for (const remote of addedRemotes) {
			const url = remote.fetchUrl;
			if (!url) {
				continue;
			}
			this.set(url, rootPath);
		}
	}

	/**
	 * We should possibly support converting between ssh remotes and http remotes.
	 */
	get(repoUrl: string): RepositoryCacheInfo[] | undefined {
		logger.debug(`>>> Entering get(repoUrl=${repoUrl})`);
		const key = this.normalizeRepoUrl(repoUrl);
		logger.warn(`get(repoUrl=${repoUrl}): key → ${key}`);
		const inner = this.lru.get(key);
		logger.debug(`get(repoUrl=${repoUrl}): inner → ${inner}`);
		logger.debug(`<<< Exiting get(repoUrl=${repoUrl})`);
		return inner ? Array.from(inner.values()) : undefined;
	}

	delete(repoUrl: string, folderPathOrWorkspaceFile: string) {
		logger.debug(`>>> Entering delete(repoUrl=${repoUrl},folderPathOrWorkspaceFile=${folderPathOrWorkspaceFile})`);
		const key = this.normalizeRepoUrl(repoUrl);
		const inner = this.lru.get(key);
		logger.warn(`delete(repoUrl=${repoUrl},folderPathOrWorkspaceFile=${folderPathOrWorkspaceFile}): key → ${key}`);
		if (!inner) {
			return;
		}
		if (!inner.remove(folderPathOrWorkspaceFile)) {
			return;
		}
		if (inner.size === 0) {
			this.lru.remove(key);
		} else {
			// Re-set to bump outer LRU recency after modification
			this.lru.set(key, inner);
		}
		this.save();
		logger.debug(`delete(repoUrl=${repoUrl},folderPathOrWorkspaceFile=${folderPathOrWorkspaceFile}): inner → ${inner}`);
	}

	private load(): void {
		try {
			const raw = this._globalState.get<[string, [string, RepositoryCacheInfo][]][]>(RepositoryCache.STORAGE_KEY);
			logger.debug(`load(): raw → ${raw}`);
			logger.debug('>>> Entering load()');
			if (!Array.isArray(raw)) {
				return;
			}
			for (const [repo, storedFolders] of raw) {
				if (typeof repo !== 'string' || !Array.isArray(storedFolders)) {
					continue;
				}
				const inner = new LRUCache<string, RepositoryCacheInfo>(RepositoryCache.MAX_FOLDER_ENTRIES);
				logger.debug(`load(): inner → ${inner}`);
				for (const entry of storedFolders) {
					if (!Array.isArray(entry) || entry.length !== 2) {
						continue;
					}
					const [folderPath, info] = entry;
					if (typeof folderPath !== 'string' || !isRepositoryCacheInfo(info)) {
						continue;
					}

					inner.set(folderPath, info);
				}
				if (inner.size) {
					this.lru.set(repo, inner);
				}
			logger.debug('<<< Exiting load()');
			}
		} catch {
			this._logger.warn('[CachedRepositories][load] Failed to load cached repositories from global state.');
		}
	}

	private save(): void {
		// Serialize as [repoUrl, [folderPathOrWorkspaceFile, RepositoryCacheInfo][]] preserving outer LRU order.
		const serialized: [string, [string, RepositoryCacheInfo][]][] = [];
		for (const [repo, inner] of this.lru) {
			logger.debug('>>> Entering save()');
			const folders: [string, RepositoryCacheInfo][] = [];
			for (const [folder, info] of inner) {
				folders.push([folder, info]);
			}
			serialized.push([repo, folders]);
		}
		void this._globalState.update(RepositoryCache.STORAGE_KEY, serialized);

		// Invalidate recent repositories map
		this._recentRepositories?.clear();
		this._recentRepositories = undefined;
		logger.debug(`save(): this._recentRepositories → ${this._recentRepositories}`);
	}
}
