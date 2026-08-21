consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { FileSystemProviderCapabilities, FileSystemProviderErrorCode, FileType, IFileDeleteOptions, IFileOverwriteOptions, IFileSystemProviderWithFileReadWriteCapability, IFileWriteOptions, IStat, createFileSystemProviderError, IFileChange } from '../../../../platform/files/common/files.js';
import { IRequestService, asJson } from '../../../../platform/request/common/request.js';
import { IAuthenticationService } from '../../../../workbench/services/authentication/common/authentication.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { GITHUB_REMOTE_FILE_SCHEME } from '../../../services/sessions/common/session.js';

/**
 * Derives a display name from a github-remote-file URI.
 * Returns "repo (branch)" or just "repo" when on HEAD.
 */
export function getGitHubRemoteFileDisplayName(uri: URI): string | undefined {
	if (uri.scheme !== GITHUB_REMOTE_FILE_SCHEME) {
		consoleObservableLogger.debug(`>>> Entering getGitHubRemoteFileDisplayName(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting getGitHubRemoteFileDisplayName(uri=${uri})`);
		return undefined;
	}
	const parts = uri.path.split('/').filter(Boolean);
	consoleObservableLogger.debug(`getGitHubRemoteFileDisplayName(uri=${uri}): parts → ${parts}`);
	// path = /{owner}/{repo}/{ref}/...
	if (parts.length >= 3) {
		const [, repo, ref] = parts;
		const decodedRepo = decodeURIComponent(repo);
		consoleObservableLogger.debug(`getGitHubRemoteFileDisplayName(uri=${uri}): decodedRepo → ${decodedRepo}`);
		const decodedRef = decodeURIComponent(ref);
		consoleObservableLogger.debug(`getGitHubRemoteFileDisplayName(uri=${uri}): decodedRef → ${decodedRef}`);
		if (decodedRef === 'HEAD') {
			return decodedRepo;
		}
		return `${decodedRepo} (${decodedRef})`;
	}
	return undefined;
}

/**
 * GitHub REST API response for the Trees endpoint.
 * GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1
 */
interface IGitHubTreeResponse {
	readonly sha: string;
	readonly url: string;
	readonly truncated: boolean;
	readonly tree: readonly IGitHubTreeEntry[];
}

interface IGitHubTreeEntry {
	readonly path: string;
	readonly mode: string;
	readonly type: 'blob' | 'tree';
	readonly sha: string;
	readonly size?: number;
	readonly url: string;
}

interface ITreeCacheEntry {
	/** Map from path → entry metadata */
	readonly entries: Map<string, { type: FileType; size: number; sha: string }>;
	readonly fetchedAt: number;
}

/**
 * A readonly virtual filesystem provider backed by the GitHub REST API.
 *
 * URI format: github-remote-file://github/{owner}/{repo}/{ref}/{path...}
 *
 * For example: github-remote-file://github/microsoft/vscode/main/src/vs/base/common/uri.ts
 *
 * This provider fetches the full recursive tree from the GitHub Trees API on first
 * access and caches it. Individual file contents are fetched on demand via the
 * Blobs API.
 */
export class GitHubFileSystemProvider extends Disposable implements IFileSystemProviderWithFileReadWriteCapability {

	private readonly _onDidChangeCapabilities = this._register(new Emitter<void>());
	readonly onDidChangeCapabilities: Event<void> = this._onDidChangeCapabilities.event;

	readonly capabilities: FileSystemProviderCapabilities =
		FileSystemProviderCapabilities.Readonly |
		FileSystemProviderCapabilities.FileReadWrite |
		FileSystemProviderCapabilities.PathCaseSensitive;

	private readonly _onDidChangeFile = this._register(new Emitter<readonly IFileChange[]>());
	readonly onDidChangeFile: Event<readonly IFileChange[]> = this._onDidChangeFile.event;

	/** Cache keyed by "owner/repo/ref" */
	private readonly treeCache = new Map<string, ITreeCacheEntry>();

	/** Negative cache for refs that returned 404, keyed by "owner/repo/ref" */
	private readonly notFoundCache = new Map<string, number>();

	/** In-flight fetch promises keyed by "owner/repo/ref" to deduplicate concurrent requests */
	private readonly pendingFetches = new Map<string, Promise<ITreeCacheEntry>>();

	/** Cache TTL - 5 minutes */
	private static readonly CACHE_TTL_MS = 5 * 60 * 1000;

	/** Negative cache TTL - 1 minute */
	private static readonly NOT_FOUND_CACHE_TTL_MS = 60 * 1000;

	constructor(
		@IRequestService private readonly requestService: IRequestService,
		@IAuthenticationService private readonly authenticationService: IAuthenticationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	// --- URI parsing

	/**
	 * Parse a github-remote-file URI into its components.
	 * Format: github-remote-file://github/{owner}/{repo}/{ref}/{path...}
	 */
	private parseUri(resource: URI): { owner: string; repo: string; ref: string; path: string } {
		// authority = "github"
		// path = /{owner}/{repo}/{ref}/{rest...}
		const parts = resource.path.split('/').filter(Boolean);
		consoleObservableLogger.debug(`parseUri(resource=${resource}): parts → ${parts}`);
		if (parts.length < 3) {
			consoleObservableLogger.debug(`>>> Entering parseUri(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting parseUri(resource=${resource})`);
			throw createFileSystemProviderError('Invalid github-remote-file URI: expected /{owner}/{repo}/{ref}/...', FileSystemProviderErrorCode.FileNotFound);
		}

		const owner = decodeURIComponent(parts[0]);
		consoleObservableLogger.debug(`parseUri(resource=${resource}): owner → ${owner}`);
		const repo = decodeURIComponent(parts[1]);
		consoleObservableLogger.debug(`parseUri(resource=${resource}): repo → ${repo}`);
		const ref = decodeURIComponent(parts[2]);
		const path = parts.slice(3).map(decodeURIComponent).join('/');

		consoleObservableLogger.debug(`parseUri(resource=${resource}): path → ${path}`);
		return { owner, repo, ref, path };
	}

	private getCacheKey(owner: string, repo: string, ref: string): string {
		consoleObservableLogger.debug(`>>> Entering getCacheKey(owner=${owner},repo=${repo},ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting getCacheKey(owner=${owner},repo=${repo},ref=${ref})`);
		return `${owner}/${repo}/${ref}`;
	}

	// --- GitHub API

	private async getAuthToken(): Promise<string> {
		let sessions = await this.authenticationService.getSessions('github', [], { silent: true });
		if (!sessions || sessions.length === 0) {
			consoleObservableLogger.debug('>>> Entering getAuthToken()');
			sessions = await this.authenticationService.getSessions('github', [], { createIfNone: true });
		}
		if (!sessions || sessions.length === 0) {
			throw createFileSystemProviderError('No GitHub authentication sessions available', FileSystemProviderErrorCode.Unavailable);
		}
		return sessions[0].accessToken ?? '';
	}

	private fetchTree(owner: string, repo: string, ref: string): Promise<ITreeCacheEntry> {
		const cacheKey = this.getCacheKey(owner, repo, ref);
		consoleObservableLogger.debug(`fetchTree(owner=${owner},repo=${repo},ref=${ref}): cacheKey → ${cacheKey}`);

		// Check positive cache
		const cached = this.treeCache.get(cacheKey);
		consoleObservableLogger.debug(`fetchTree(owner=${owner},repo=${repo},ref=${ref}): cached → ${cached}`);
		if (cached && (Date.now() - cached.fetchedAt) < GitHubFileSystemProvider.CACHE_TTL_MS) {
			consoleObservableLogger.debug(`>>> Entering fetchTree(owner=${owner},repo=${repo},ref=${ref})`);
			consoleObservableLogger.debug(`<<< Exiting fetchTree(owner=${owner},repo=${repo},ref=${ref})`);
			return Promise.resolve(cached);
		}

		// Check negative cache (recently returned 404)
		const notFoundAt = this.notFoundCache.get(cacheKey);
		consoleObservableLogger.debug(`fetchTree(owner=${owner},repo=${repo},ref=${ref}): notFoundAt → ${notFoundAt}`);
		if (notFoundAt !== undefined && (Date.now() - notFoundAt) < GitHubFileSystemProvider.NOT_FOUND_CACHE_TTL_MS) {
			return Promise.reject(createFileSystemProviderError(`Tree not found for ${owner}/${repo}@${ref}`, FileSystemProviderErrorCode.FileNotFound));
		}

		// Deduplicate concurrent requests for the same tree
		const pending = this.pendingFetches.get(cacheKey);
		consoleObservableLogger.debug(`fetchTree(owner=${owner},repo=${repo},ref=${ref}): pending → ${pending}`);
		if (pending) {
			return pending;
		}

		const promise = this.doFetchTree(owner, repo, ref, cacheKey).finally(() => {
			this.pendingFetches.delete(cacheKey);
		});
		this.pendingFetches.set(cacheKey, promise);
		consoleObservableLogger.debug(`fetchTree(owner=${owner},repo=${repo},ref=${ref}): promise → ${promise}`);
		consoleObservableLogger.debug(`>>> Entering doFetchTree(owner=${owner},repo=${repo},ref=${ref},cacheKey=${cacheKey})`); const _start = Date.now();
		consoleObservableLogger.info(`doFetchTree(owner=${owner}, repo=${repo}, ref=${ref}, cacheKey=${cacheKey}): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug(`<<< Exiting doFetchTree(owner=${owner},repo=${repo},ref=${ref},cacheKey=${cacheKey})`);
		return promise;
	}

	private async doFetchTree(owner: string, repo: string, ref: string, cacheKey: string): Promise<ITreeCacheEntry> {
		this.logService.info(`[SessionRepoFS] Fetching tree for ${owner}/${repo}@${ref}`);
		const token = await this.getAuthToken();

		const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`;
		const response = await this.requestService.request({
			type: 'GET',
			url,
			headers: {
				'Authorization': `token ${token}`,
				'Accept': 'application/vnd.github.v3+json',
				'User-Agent': 'VSCode-SessionRepoFS',
			},
			callSite: 'githubFileSystemProvider.fetchTree'
		}, CancellationToken.None);

		// Cache 404s so we don't keep re-fetching missing trees
		if (response.res.statusCode === 404) {
			this.notFoundCache.set(cacheKey, Date.now());
			throw createFileSystemProviderError(`Tree not found for ${owner}/${repo}@${ref}`, FileSystemProviderErrorCode.FileNotFound);
		}

		const data = await asJson<IGitHubTreeResponse>(response);

		if (!data) {
			throw createFileSystemProviderError(`Failed to fetch tree for ${owner}/${repo}@${ref}`, FileSystemProviderErrorCode.Unavailable);
		}

		const entries = new Map<string, { type: FileType; size: number; sha: string }>();

		// Add root directory entry
		entries.set('', { type: FileType.Directory, size: 0, sha: data.sha });

		// Track directories implicitly from paths
		const dirs = new Set<string>();

		for (const entry of data.tree) {
			const fileType = entry.type === 'tree' ? FileType.Directory : FileType.File;
			entries.set(entry.path, { type: fileType, size: entry.size ?? 0, sha: entry.sha });

			if (fileType === FileType.Directory) {
				dirs.add(entry.path);
			}

			// Ensure parent directories are tracked
			const pathParts = entry.path.split('/');
			for (let i = 1; i < pathParts.length; i++) {
				const parentPath = pathParts.slice(0, i).join('/');
				if (!dirs.has(parentPath)) {
					dirs.add(parentPath);
					if (!entries.has(parentPath)) {
						entries.set(parentPath, { type: FileType.Directory, size: 0, sha: '' });
					}
				}
			}
		}

		const cacheEntry: ITreeCacheEntry = { entries, fetchedAt: Date.now() };
		this.treeCache.set(cacheKey, cacheEntry);
		return cacheEntry;
	}

	// --- IFileSystemProvider

	async stat(resource: URI): Promise<IStat> {
		const { owner, repo, ref, path } = this.parseUri(resource);
		const tree = await this.fetchTree(owner, repo, ref);
		consoleObservableLogger.debug(`stat(resource=${resource}): tree → ${tree}`);
		const entry = tree.entries.get(path);
		consoleObservableLogger.debug(`stat(resource=${resource}): entry → ${entry}`);

		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering stat(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting stat(resource=${resource})`);
			throw createFileSystemProviderError('File not found', FileSystemProviderErrorCode.FileNotFound);
		}

		return {
			type: entry.type,
			ctime: 0,
			mtime: 0,
			size: entry.size,
		};
	}

	async readdir(resource: URI): Promise<[string, FileType][]> {
		const { owner, repo, ref, path } = this.parseUri(resource);
		const tree = await this.fetchTree(owner, repo, ref);
		consoleObservableLogger.debug(`readdir(resource=${resource}): tree → ${tree}`);

		const prefix = path ? path + '/' : '';
		consoleObservableLogger.debug(`readdir(resource=${resource}): prefix → ${prefix}`);
		const result: [string, FileType][] = [];

		for (const [entryPath, entry] of tree.entries) {
			consoleObservableLogger.debug(`>>> Entering readdir(resource=${resource})`);
			if (!entryPath.startsWith(prefix)) {
				continue;
			}

			const relativePath = entryPath.slice(prefix.length);
			consoleObservableLogger.debug(`readdir(resource=${resource}): relativePath → ${relativePath}`);
			// Only include direct children (no nested paths)
			if (relativePath && !relativePath.includes('/')) {
				result.push([relativePath, entry.type]);
			consoleObservableLogger.debug(`<<< Exiting readdir(resource=${resource})`);
			}
		}

		return result;
	}

	async readFile(resource: URI): Promise<Uint8Array> {
		const { owner, repo, ref, path } = this.parseUri(resource);
		const tree = await this.fetchTree(owner, repo, ref);
		consoleObservableLogger.debug(`readFile(resource=${resource}): tree → ${tree}`);
		const entry = tree.entries.get(path);
		consoleObservableLogger.debug(`readFile(resource=${resource}): entry → ${entry}`);

		if (!entry || entry.type === FileType.Directory) {
			consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`); const _start = Date.now();
			consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
			throw createFileSystemProviderError('File not found', FileSystemProviderErrorCode.FileNotFound);
		}

		const token = await this.getAuthToken();

		// Fetch file content via the Blobs API
		const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(entry.sha)}`;
		const response = await this.requestService.request({
			type: 'GET',
			url,
			headers: {
				'Authorization': `token ${token}`,
				'Accept': 'application/vnd.github.v3+json',
				'User-Agent': 'VSCode-SessionRepoFS',
			},
			callSite: 'githubFileSystemProvider.readFile'
		}, CancellationToken.None);

		const data = await asJson<{ content: string; encoding: string }>(response);
		if (!data) {
			consoleObservableLogger.debug(`readFile(resource=${resource}): url → ${url}`);
		consoleObservableLogger.debug(`readFile(resource=${resource}): response → ${response}`);
		consoleObservableLogger.debug(`readFile(resource=${resource}): data → ${data}`);
			throw createFileSystemProviderError(`Failed to read file ${path}`, FileSystemProviderErrorCode.Unavailable);
		}

		if (data.encoding === 'base64') {
			const binaryString = atob(data.content.replace(/\n/g, ''));
			consoleObservableLogger.debug(`readFile(resource=${resource}): binaryString → ${binaryString}`);
			const bytes = new Uint8Array(binaryString.length);
			consoleObservableLogger.debug(`readFile(resource=${resource}): bytes → ${bytes}`);
			for (let i = 0; i < binaryString.length; i++) {
				bytes[i] = binaryString.charCodeAt(i);
			}
			return bytes;
		}

		consoleObservableLogger.info(`readFile(resource=${resource}): API call took ${Date.now() - _start} ms`);
		return new TextEncoder().encode(data.content);
	}

	// --- Readonly stubs

	watch(): IDisposable {
		consoleObservableLogger.debug('>>> Entering watch()');
		consoleObservableLogger.debug('<<< Exiting watch()');
		return Disposable.None;
	}

	async writeFile(_resource: URI, _content: Uint8Array, _opts: IFileWriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeFile(_resource=${_resource},_content=${_content},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting writeFile(_resource=${_resource},_content=${_content},_opts=${_opts})`);
		throw createFileSystemProviderError('Operation not supported', FileSystemProviderErrorCode.NoPermissions);
	}

	async mkdir(_resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering mkdir(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting mkdir(_resource=${_resource})`);
		throw createFileSystemProviderError('Operation not supported', FileSystemProviderErrorCode.NoPermissions);
	}

	async delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(_resource=${_resource},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting delete(_resource=${_resource},_opts=${_opts})`);
		throw createFileSystemProviderError('Operation not supported', FileSystemProviderErrorCode.NoPermissions);
	}

	async rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering rename(_from=${_from},_to=${_to},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting rename(_from=${_from},_to=${_to},_opts=${_opts})`);
		throw createFileSystemProviderError('Operation not supported', FileSystemProviderErrorCode.NoPermissions);
	}

	// --- Cache management

	invalidateCache(owner: string, repo: string, ref: string): void {
		consoleObservableLogger.debug(`>>> Entering invalidateCache(owner=${owner},repo=${repo},ref=${ref})`);
		const cacheKey = this.getCacheKey(owner, repo, ref);
		consoleObservableLogger.debug(`invalidateCache(owner=${owner},repo=${repo},ref=${ref}): cacheKey → ${cacheKey}`);
		this.treeCache.delete(cacheKey);
		this.notFoundCache.delete(cacheKey);
		consoleObservableLogger.debug(`<<< Exiting invalidateCache(owner=${owner},repo=${repo},ref=${ref})`);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.treeCache.clear();
		this.notFoundCache.clear();
		this.pendingFetches.clear();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
