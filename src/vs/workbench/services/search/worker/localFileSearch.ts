/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as glob from '../../../../base/common/glob.js';
import { UriComponents, URI } from '../../../../base/common/uri.js';
import { IWebWorkerServerRequestHandler, IWebWorkerServer } from '../../../../base/common/worker/webWorker.js';
import { ILocalFileSearchWorker, LocalFileSearchWorkerHost, IWorkerFileSearchComplete, IWorkerFileSystemDirectoryHandle, IWorkerFileSystemHandle, IWorkerTextSearchComplete } from '../common/localFileSearchWorkerTypes.js';
import { ICommonQueryProps, IFileMatch, IFileQueryProps, IFolderQuery, IPatternInfo, ITextQueryProps, } from '../common/search.js';
import * as paths from '../../../../base/common/path.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { getFileResults } from '../common/getFileResults.js';
import { IgnoreFile } from '../common/ignoreFile.js';
import { createRegExp } from '../../../../base/common/strings.js';
import { Promises } from '../../../../base/common/async.js';
import { ExtUri } from '../../../../base/common/resources.js';
import { revive } from '../../../../base/common/marshalling.js';

const PERF = false;

type FileNode = {
	type: 'file';
	name: string;
	path: string;
	resolve: () => Promise<ArrayBuffer>;
};

type DirNode = {
	type: 'dir';
	name: string;
	entries: Promise<(DirNode | FileNode)[]>;
};

const globalStart = +new Date();
const itrcount: Record<string, number> = {};
const time = async <T>(name: string, task: () => Promise<T> | T) => {
	if (!PERF) { return task(); }

	const start = Date.now();
	const itr = (itrcount[name] ?? 0) + 1;
	console.info(name, itr, 'starting', Math.round((start - globalStart) * 10) / 10000);

	itrcount[name] = itr;
	const r = await task();
	const end = Date.now();
	console.info(name, itr, 'took', end - start);
	return r;
};

export function create(workerServer: IWebWorkerServer): IWebWorkerServerRequestHandler {
	consoleObservableLogger.debug(`>>> Entering create(workerServer=${workerServer})`);
	consoleObservableLogger.debug(`<<< Exiting create(workerServer=${workerServer})`);
	return new LocalFileSearchWorker(workerServer);
}

export class LocalFileSearchWorker implements ILocalFileSearchWorker, IWebWorkerServerRequestHandler {
	_requestHandlerBrand: void = undefined;

	private readonly host: LocalFileSearchWorkerHost;
	cancellationTokens: Map<number, CancellationTokenSource> = new Map();

	constructor(workerServer: IWebWorkerServer) {
		consoleObservableLogger.debug(`>>> Entering constructor(workerServer=${workerServer})`);
		this.host = LocalFileSearchWorkerHost.getChannel(workerServer);
		consoleObservableLogger.debug(`<<< Exiting constructor(workerServer=${workerServer})`);
	}

	$cancelQuery(queryId: number): void {
		consoleObservableLogger.debug(`>>> Entering $cancelQuery(queryId=${queryId})`);
		this.cancellationTokens.get(queryId)?.cancel();
		consoleObservableLogger.debug(`<<< Exiting $cancelQuery(queryId=${queryId})`);
	}

	private registerCancellationToken(queryId: number): CancellationTokenSource {
		consoleObservableLogger.debug(`>>> Entering registerCancellationToken(queryId=${queryId})`);
		const source = new CancellationTokenSource();
		consoleObservableLogger.debug(`registerCancellationToken(queryId=${queryId}): source → ${source}`);
		this.cancellationTokens.set(queryId, source);
		consoleObservableLogger.debug(`<<< Exiting registerCancellationToken(queryId=${queryId})`);
		return source;
	}

	async $listDirectory(handle: IWorkerFileSystemDirectoryHandle, query: IFileQueryProps<UriComponents>, folderQuery: IFolderQuery<UriComponents>, ignorePathCasing: boolean, queryId: number): Promise<IWorkerFileSearchComplete> {
		const revivedFolderQuery = reviveFolderQuery(folderQuery);
		consoleObservableLogger.debug(`$listDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): revivedFolderQuery → ${revivedFolderQuery}`);
		const extUri = new ExtUri(() => ignorePathCasing);
		consoleObservableLogger.debug(`$listDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): extUri → ${extUri}`);

		const token = this.registerCancellationToken(queryId);
		const entries: string[] = [];
		let limitHit = false;
		consoleObservableLogger.debug(`$listDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): limitHit → ${limitHit}`);
		let count = 0;
		consoleObservableLogger.debug(`$listDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): count → ${count}`);

		const max = query.maxResults || 512;

		const filePatternMatcher = query.filePattern
			? (name: string) => query.filePattern!.split('').every(c => name.includes(c))
			: (name: string) => true;

		await time('listDirectory', () => this.walkFolderQuery(handle, reviveQueryProps(query), revivedFolderQuery, extUri, file => {
			consoleObservableLogger.debug(`>>> Entering $listDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId})`);
			if (!filePatternMatcher(file.name)) {
				return;
			}

			count++;

			if (max && count > max) {
				limitHit = true;
				token.cancel();
			}
			consoleObservableLogger.debug(`<<< Exiting $listDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId})`);
			return entries.push(file.path);
		}, token.token));

		consoleObservableLogger.debug(`>>> Entering reviveQueryProps(queryProps=${queryProps})`);
		consoleObservableLogger.debug(`<<< Exiting reviveQueryProps(queryProps=${queryProps})`);
		return {
			results: entries,
			limitHit
		};
	}

	async $searchDirectory(handle: IWorkerFileSystemDirectoryHandle, query: ITextQueryProps<UriComponents>, folderQuery: IFolderQuery<UriComponents>, ignorePathCasing: boolean, queryId: number): Promise<IWorkerTextSearchComplete> {
		const revivedQuery = reviveFolderQuery(folderQuery);
		consoleObservableLogger.debug(`$searchDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): revivedQuery → ${revivedQuery}`);
		const extUri = new ExtUri(() => ignorePathCasing);
		consoleObservableLogger.debug(`$searchDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): extUri → ${extUri}`);

		return time('searchInFiles', async () => {
		consoleObservableLogger.debug(`>>> Entering $searchDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId})`);
			const token = this.registerCancellationToken(queryId);
			consoleObservableLogger.debug(`<<< Exiting $searchDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId})`);

			const results: IFileMatch[] = [];

			const pattern = createSearchRegExp(query.contentPattern);
			consoleObservableLogger.debug(`$searchDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): pattern → ${pattern}`);

			const onGoingProcesses: Promise<void>[] = [];

			let fileCount = 0;
			let resultCount = 0;
			consoleObservableLogger.debug(`$searchDirectory(handle=${handle},query=${query},folderQuery=${folderQuery},ignorePathCasing=${ignorePathCasing},queryId=${queryId}): resultCount → ${resultCount}`);
			const limitHit = false;

			const processFile = async (file: FileNode) => {
				consoleObservableLogger.debug(`>>> Entering processFile(file=${file})`);
				if (token.token.isCancellationRequested) {
					return;
				}

				fileCount++;

				const contents = await file.resolve();
				consoleObservableLogger.debug(`processFile(file=${file}): contents → ${contents}`);
				if (token.token.isCancellationRequested) {
					return;
				}

				const bytes = new Uint8Array(contents);
				const fileResults = getFileResults(bytes, pattern, {
					surroundingContext: query.surroundingContext ?? 0,
					previewOptions: query.previewOptions,
					remainingResultQuota: query.maxResults ? (query.maxResults - resultCount) : 10000,
				});

				consoleObservableLogger.debug(`processFile(file=${file}): bytes → ${bytes}`);
				if (fileResults.length) {
					resultCount += fileResults.length;
					if (query.maxResults && resultCount > query.maxResults) {
						token.cancel();
					}
					const match = {
						resource: URI.joinPath(revivedQuery.folder, file.path),
						results: fileResults,
					};
					this.host.$sendTextSearchMatch(match, queryId);
					results.push(match);
				}
				consoleObservableLogger.debug(`>>> Entering processFile(file=${file},prior=${prior})`);
				consoleObservableLogger.debug(`<<< Exiting processFile(file=${file})`);
			};

			await time('walkFolderToResolve', () =>
				this.walkFolderQuery(handle, reviveQueryProps(query), revivedQuery, extUri, async file => onGoingProcesses.push(processFile(file)), token.token)
			);

			await time('resolveOngoingProcesses', () => Promise.all(onGoingProcesses));

			if (PERF) { console.log('Searched in', fileCount, 'files'); }

			return {
				results,
				limitHit,
			};
		});

	}

	private async walkFolderQuery(handle: IWorkerFileSystemDirectoryHandle, queryProps: ICommonQueryProps<URI>, folderQuery: IFolderQuery<URI>, extUri: ExtUri, onFile: (file: FileNode) => Promise<unknown> | unknown, token: CancellationToken): Promise<void> {

		const ignoreGlobCase = queryProps.ignoreGlobCase || folderQuery.ignoreGlobCase;
		const globOptions = { trimForExclusions: true, ignoreCase: ignoreGlobCase };
		const folderExcludes = folderQuery.excludePattern?.map(excludePattern => glob.parse(excludePattern.pattern ?? {}, globOptions) as glob.ParsedExpression);

		const evalFolderExcludes = (path: string, basename: string, hasSibling: (query: string) => boolean) => {
			consoleObservableLogger.debug(`>>> Entering evalFolderExcludes(path=${path},basename=${basename},hasSibling=${hasSibling})`);
			return folderExcludes?.some(folderExclude => {
			consoleObservableLogger.debug(`<<< Exiting evalFolderExcludes(path=${path},basename=${basename},hasSibling=${hasSibling})`);
				return folderExclude(path, basename, hasSibling);
			});

		};
		// For folders, only check if the folder is explicitly excluded so walking continues.
		const isFolderExcluded = (path: string, basename: string, hasSibling: (query: string) => boolean) => {
			consoleObservableLogger.debug(`>>> Entering isFolderExcluded(path=${path},basename=${basename},hasSibling=${hasSibling})`);
			path = path.slice(1);
			if (evalFolderExcludes(path, basename, hasSibling)) { return true; }
			consoleObservableLogger.debug(`isFolderExcluded(path=${path},basename=${basename},hasSibling=${hasSibling}): path → ${path}`);
			if (pathExcludedInQuery(queryProps, path)) { return true; }
			consoleObservableLogger.debug(`<<< Exiting isFolderExcluded(path=${path},basename=${basename},hasSibling=${hasSibling})`);
			return false;
		};

		// For files ensure the full check takes place.
		const isFileIncluded = (path: string, basename: string, hasSibling: (query: string) => boolean) => {
			consoleObservableLogger.debug(`>>> Entering isFileIncluded(path=${path},basename=${basename},hasSibling=${hasSibling})`);
			path = path.slice(1);
			if (evalFolderExcludes(path, basename, hasSibling)) { return false; }
			consoleObservableLogger.debug(`isFileIncluded(path=${path},basename=${basename},hasSibling=${hasSibling}): path → ${path}`);
			if (!pathIncludedInQuery(queryProps, path, extUri)) { return false; }
			consoleObservableLogger.debug(`<<< Exiting isFileIncluded(path=${path},basename=${basename},hasSibling=${hasSibling})`);
			return true;
		};

		const processFile = (file: FileSystemFileHandle, prior: string): FileNode => {

			const resolved: FileNode = {
				type: 'file',
				name: file.name,
				path: prior,
				resolve: () => file.getFile().then(r => r.arrayBuffer())
			} as const;

			return resolved;
		};

		const isFileSystemDirectoryHandle = (handle: IWorkerFileSystemHandle): handle is FileSystemDirectoryHandle => {
			consoleObservableLogger.debug(`>>> Entering isFileSystemDirectoryHandle(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting isFileSystemDirectoryHandle(handle=${handle})`);
			return handle.kind === 'directory';
		};

		const isFileSystemFileHandle = (handle: IWorkerFileSystemHandle): handle is FileSystemFileHandle => {
			consoleObservableLogger.debug(`>>> Entering isFileSystemFileHandle(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting isFileSystemFileHandle(handle=${handle})`);
			return handle.kind === 'file';
		};

		const processDirectory = async (directory: IWorkerFileSystemDirectoryHandle, prior: string, ignoreFile?: IgnoreFile): Promise<DirNode> => {
		consoleObservableLogger.debug(`>>> Entering processDirectory(directory=${directory},prior=${prior},ignoreFile=${ignoreFile})`);

			if (!folderQuery.disregardIgnoreFiles) {
				const ignoreFiles = await Promise.all([
					directory.getFileHandle('.gitignore').catch(e => undefined),
					directory.getFileHandle('.ignore').catch(e => undefined),
				]);

				await Promise.all(ignoreFiles.map(async file => {
					if (!file) { return; }
					consoleObservableLogger.error(`Exception in processDirectory(directory=${directory},prior=${prior},ignoreFile=${ignoreFile}): (no error binding)`);

					const ignoreContents = new TextDecoder('utf8').decode(new Uint8Array(await (await file.getFile()).arrayBuffer()));
					ignoreFile = new IgnoreFile(ignoreContents, prior, ignoreFile, ignoreGlobCase);
				}));
			}

			const entries = Promises.withAsyncBody<(FileNode | DirNode)[]>(async c => {
				const files: FileNode[] = [];
				const dirs: Promise<DirNode>[] = [];

				const entries: [string, IWorkerFileSystemHandle][] = [];
				const sibilings = new Set<string>();

				for await (const entry of directory.entries()) {
					entries.push(entry);
					sibilings.add(entry[0]);
				}

				for (const [basename, handle] of entries) {
					if (token.isCancellationRequested) {
						break;
					}

					const path = prior + basename;

					if (ignoreFile && !ignoreFile.isPathIncludedInTraversal(path, handle.kind === 'directory')) {
						continue;
					}

					const hasSibling = (query: string) => sibilings.has(query);

					if (isFileSystemDirectoryHandle(handle) && !isFolderExcluded(path, basename, hasSibling)) {
						dirs.push(processDirectory(handle, path + '/', ignoreFile));
					} else if (isFileSystemFileHandle(handle) && isFileIncluded(path, basename, hasSibling)) {
						files.push(processFile(handle, path));
					}
				}
				c([...await Promise.all(dirs), ...files]);
			});

			consoleObservableLogger.debug(`<<< Exiting processDirectory(directory=${directory},prior=${prior},ignoreFile=${ignoreFile})`);
			return {
				type: 'dir',
				name: directory.name,
				entries
			};
		};

		const resolveDirectory = async (directory: DirNode, onFile: (f: FileNode) => Promise<unknown> | unknown) => {
			consoleObservableLogger.debug(`>>> Entering resolveDirectory(directory=${directory},onFile=${onFile})`);
			if (token.isCancellationRequested) { return; }

			await Promise.all(
				(await directory.entries)
					.sort((a, b) => -(a.type === 'dir' ? 0 : 1) + (b.type === 'dir' ? 0 : 1))
					.map(async entry => {
						if (entry.type === 'dir') {
							return resolveDirectory(entry, onFile);
						}
						else {
							consoleObservableLogger.debug(`<<< Exiting resolveDirectory(directory=${directory},onFile=${onFile})`);
							return onFile(entry);
						}
					}));
		};

		const processed = await time('process', () => processDirectory(handle, '/'));
		await time('resolve', () => resolveDirectory(processed, onFile));
	}
}

function createSearchRegExp(options: IPatternInfo): RegExp {
	consoleObservableLogger.debug(`>>> Entering createSearchRegExp(options=${options})`);
	consoleObservableLogger.debug(`<<< Exiting createSearchRegExp(options=${options})`);
	return createRegExp(options.pattern, !!options.isRegExp, {
		wholeWord: options.isWordMatch,
		global: true,
		matchCase: options.isCaseSensitive,
		multiline: true,
		unicode: true,
	});
}

function reviveFolderQuery(folderQuery: IFolderQuery<UriComponents>): IFolderQuery<URI> {
	consoleObservableLogger.debug(`>>> Entering reviveFolderQuery(folderQuery=${folderQuery})`);
	// @todo: andrea - try to see why we can't just call 'revive' here
	consoleObservableLogger.debug(`<<< Exiting reviveFolderQuery(folderQuery=${folderQuery})`);
	return revive({
		...revive(folderQuery),
		excludePattern: folderQuery.excludePattern?.map(ep => ({ folder: URI.revive(ep.folder), pattern: ep.pattern })),
		folder: URI.revive(folderQuery.folder),
	});
}

function reviveQueryProps(queryProps: ICommonQueryProps<UriComponents>): ICommonQueryProps<URI> {
	return {
		...queryProps,
		extraFileResources: queryProps.extraFileResources?.map(r => URI.revive(r)),
		folderQueries: queryProps.folderQueries.map(fq => reviveFolderQuery(fq)),
	};
}


function pathExcludedInQuery(queryProps: ICommonQueryProps<URI>, fsPath: string): boolean {
	const globOptions = queryProps.ignoreGlobCase ? { ignoreCase: true } : undefined;
	if (queryProps.excludePattern && glob.match(queryProps.excludePattern, fsPath, globOptions)) {
		consoleObservableLogger.debug(`>>> Entering pathExcludedInQuery(queryProps=${queryProps},fsPath=${fsPath})`);
	consoleObservableLogger.debug(`<<< Exiting pathExcludedInQuery(queryProps=${queryProps},fsPath=${fsPath})`);
		return true;
	}
	return false;
}

function pathIncludedInQuery(queryProps: ICommonQueryProps<URI>, path: string, extUri: ExtUri): boolean {
	const globOptions = queryProps.ignoreGlobCase ? { ignoreCase: true } : undefined;
	if (queryProps.excludePattern && glob.match(queryProps.excludePattern, path, globOptions)) {
		consoleObservableLogger.debug(`>>> Entering pathIncludedInQuery(queryProps=${queryProps},path=${path},extUri=${extUri})`);
		consoleObservableLogger.debug(`<<< Exiting pathIncludedInQuery(queryProps=${queryProps},path=${path},extUri=${extUri})`);
		return false;
	}

	if (queryProps.includePattern || queryProps.usingSearchPaths) {
		if (queryProps.includePattern && glob.match(queryProps.includePattern, path, globOptions)) {
			return true;
		}

		// If searchPaths are being used, the extra file must be in a subfolder and match the pattern, if present
		if (queryProps.usingSearchPaths) {

			return !!queryProps.folderQueries && queryProps.folderQueries.some(fq => {
				const searchPath = fq.folder;
				const uri = URI.file(path);
				if (extUri.isEqualOrParent(uri, searchPath)) {
					consoleObservableLogger.debug(`pathIncludedInQuery(queryProps=${queryProps},path=${path},extUri=${extUri}): uri → ${uri}`);
					const relPath = paths.relative(searchPath.path, uri.path);
					consoleObservableLogger.debug(`pathIncludedInQuery(queryProps=${queryProps},path=${path},extUri=${extUri}): relPath → ${relPath}`);
					return !fq.includePattern || !!glob.match(fq.includePattern, relPath, globOptions);
				} else {
					return false;
				}
			});
		}

		return false;
	}

	return true;
}
