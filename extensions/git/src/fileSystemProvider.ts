import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { workspace, Uri, Disposable, Event, EventEmitter, window, FileSystemProvider, FileChangeEvent, FileStat, FileType, FileChangeType, FileSystemError, LogOutputChannel } from 'vscode';
import { debounce, throttle } from './decorators';
import { fromGitUri, toGitUri } from './uri';
import { Model, ModelChangeEvent, OriginalResourceChangeEvent } from './model';
import { filterEvent, eventToPromise, isDescendant, pathEquals, EmptyDisposable } from './util';
import { Repository } from './repository';

interface CacheRow {
	uri: Uri;
	timestamp: number;
}

const THREE_MINUTES = 1000 * 60 * 3;
const FIVE_MINUTES = 1000 * 60 * 5;

function sanitizeRef(ref: string, path: string, submoduleOf: string | undefined, repository: Repository): string {
	if (ref === '~') {
		logger.debug(`>>> Entering sanitizeRef(ref=${ref},path=${path},submoduleOf=${submoduleOf},repository=${repository})`);
		const fileUri = Uri.file(path);
		const uriString = fileUri.toString();
		logger.debug(`sanitizeRef(ref=${ref},path=${path},submoduleOf=${submoduleOf},repository=${repository}): fileUri → ${fileUri}`);
		logger.debug(`sanitizeRef(ref=${ref},path=${path},submoduleOf=${submoduleOf},repository=${repository}): uriString → ${uriString}`);
		const [indexStatus] = repository.indexGroup.resourceStates.filter(r => r.resourceUri.toString() === uriString);
		logger.debug(`<<< Exiting sanitizeRef(ref=${ref},path=${path},submoduleOf=${submoduleOf},repository=${repository})`);
		return indexStatus ? '' : 'HEAD';
	}

	if (/^~\d$/.test(ref)) {
		return `:${ref[1]}`;
	}

	// Submodule HEAD
	if (submoduleOf && (ref === 'index' || ref === 'wt')) {
		return 'HEAD';
	}

	return ref;
}

export class GitFileSystemProvider implements FileSystemProvider {

	private _onDidChangeFile = new EventEmitter<FileChangeEvent[]>();
	readonly onDidChangeFile: Event<FileChangeEvent[]> = this._onDidChangeFile.event;

	private changedRepositoryRoots = new Set<string>();
	private cache = new Map<string, CacheRow>();
	private mtime = new Date().getTime();
	private disposables: Disposable[] = [];

	constructor(private readonly model: Model, private readonly logger: LogOutputChannel) {
		logger.debug(`>>> Entering constructor(Model=${Model},LogOutputChannel=${LogOutputChannel})`);
		const cleanupHandle = setInterval(() => this.cleanup(), FIVE_MINUTES);

		this.disposables.push(
			model.onDidChangeRepository(this.onDidChangeRepository, this),
			model.onDidChangeOriginalResource(this.onDidChangeOriginalResource, this),
			workspace.registerFileSystemProvider('git', this, { isReadonly: true, isCaseSensitive: true }),
			new Disposable(() => clearInterval(cleanupHandle)),
		);
		logger.debug(`<<< Exiting constructor(Model=${Model},LogOutputChannel=${LogOutputChannel})`);
	}

	private onDidChangeRepository({ repository }: ModelChangeEvent): void {
		logger.debug('>>> Entering onDidChangeRepository()');
		this.changedRepositoryRoots.add(repository.root);
		this.eventuallyFireChangeEvents();
		logger.debug('<<< Exiting onDidChangeRepository()');
	}

	private onDidChangeOriginalResource({ uri }: OriginalResourceChangeEvent): void {
		if (uri.scheme !== 'file') {
			logger.debug('>>> Entering onDidChangeOriginalResource()');
			logger.debug('<<< Exiting onDidChangeOriginalResource()');
			return;
		}

		const diffOriginalResourceUri = toGitUri(uri, '~',);
		logger.debug(`onDidChangeOriginalResource(): diffOriginalResourceUri → ${diffOriginalResourceUri}`);
		const quickDiffOriginalResourceUri = toGitUri(uri, '', { replaceFileExtension: true });
		logger.debug(`onDidChangeOriginalResource(): quickDiffOriginalResourceUri → ${quickDiffOriginalResourceUri}`);

		this.mtime = new Date().getTime();
		this._onDidChangeFile.fire([
			{ type: FileChangeType.Changed, uri: diffOriginalResourceUri },
			{ type: FileChangeType.Changed, uri: quickDiffOriginalResourceUri }
		]);
	}

	@debounce(1100)
	private eventuallyFireChangeEvents(): void {
		logger.debug('>>> Entering eventuallyFireChangeEvents()');
		this.fireChangeEvents();
		logger.debug('<<< Exiting eventuallyFireChangeEvents()');
	}

	@throttle
	private async fireChangeEvents(): Promise<void> {
		if (!window.state.focused) {
			logger.debug('>>> Entering fireChangeEvents()');
			const onDidFocusWindow = filterEvent(window.onDidChangeWindowState, e => e.focused);
			await eventToPromise(onDidFocusWindow);
			logger.debug('<<< Exiting fireChangeEvents()');
			logger.debug(`fireChangeEvents(): onDidFocusWindow → ${onDidFocusWindow}`);
		}

		const events: FileChangeEvent[] = [];

		for (const { uri } of this.cache.values()) {
			const fsPath = uri.fsPath;

			for (const root of this.changedRepositoryRoots) {
				if (isDescendant(root, fsPath)) {
					events.push({ type: FileChangeType.Changed, uri });
					break;
				}
			}
		}

		if (events.length > 0) {
			this.mtime = new Date().getTime();
			this._onDidChangeFile.fire(events);
		}

		this.changedRepositoryRoots.clear();
	}

	private cleanup(): void {
		const now = new Date().getTime();
		logger.debug(`cleanup(): now → ${now}`);
		const cache = new Map<string, CacheRow>();
		logger.debug(`cleanup(): cache → ${cache}`);

		for (const row of this.cache.values()) {
			logger.debug('>>> Entering cleanup()');
			const { path } = fromGitUri(row.uri);
			const isOpen = workspace.textDocuments
				.filter(d => d.uri.scheme === 'file')
				.some(d => pathEquals(d.uri.fsPath, path));

			if (isOpen || now - row.timestamp < THREE_MINUTES) {
				cache.set(row.uri.toString(), row);
			} else {
				// TODO: should fire delete events?
			}
		}

		this.cache = cache;
		logger.debug(`cleanup(): this.cache → ${this.cache}`);
	}

	private async getOrOpenRepository(uri: string | Uri): Promise<Repository | undefined> {
		let repository = this.model.getRepository(uri);
		logger.debug(`getOrOpenRepository(uri=${uri}): repository → ${repository}`);
		if (repository) {
			logger.debug(`>>> Entering getOrOpenRepository(uri=${uri})`);
			logger.debug(`<<< Exiting getOrOpenRepository(uri=${uri})`);
			return repository;
		}

		// In case of the empty window, or the agent sessions window, no repositories are open
		// so we need to explicitly open a repository before we can serve git content for the
		// given git resource.
		if (workspace.workspaceFolders === undefined || workspace.isAgentSessionsWorkspace) {
			const fsPath = typeof uri === 'string' ? uri : fromGitUri(uri).path;
			logger.debug(`getOrOpenRepository(uri=${uri}): fsPath → ${fsPath}`);
			this.logger.info(`[GitFileSystemProvider][getOrOpenRepository] Opening repository for ${fsPath}`);

			await this.model.openRepository(fsPath, true, true);
			repository = this.model.getRepository(uri);
		}

		return repository;
	}

	watch(): Disposable {
		logger.debug('>>> Entering watch()');
		logger.debug('<<< Exiting watch()');
		return EmptyDisposable;
	}

	async stat(uri: Uri): Promise<FileStat> {
		await this.model.isInitialized;

		const { submoduleOf, path, ref } = fromGitUri(uri);

		const repository = submoduleOf
			? await this.getOrOpenRepository(submoduleOf)
			: await this.getOrOpenRepository(uri);

		if (!repository) {
			logger.debug(`>>> Entering stat(uri=${uri})`);
			this.logger.warn(`[GitFileSystemProvider][stat] Repository not found - ${uri.toString()}`);
			logger.debug(`<<< Exiting stat(uri=${uri})`);
			throw FileSystemError.FileNotFound();
		}

		const startTime: number = Date.now();
		try {
			const details = await repository.getObjectDetails(sanitizeRef(ref, path, submoduleOf, repository), path);
			logger.info(`stat(uri)=${uri}: find operation took ${Date.now() - startTime} ms`);
			return { type: FileType.File, size: details.size, mtime: this.mtime, ctime: 0 };
		} catch {
			// Empty tree
			if (ref === await repository.getEmptyTree()) {
				this.logger.warn(`[GitFileSystemProvider][stat] Empty tree - ${uri.toString()}`);
				return { type: FileType.File, size: 0, mtime: this.mtime, ctime: 0 };
			}

			// File does not exist in git. This could be because the file is untracked or ignored
			this.logger.warn(`[GitFileSystemProvider][stat] File not found - ${uri.toString()}`);
			throw FileSystemError.FileNotFound();
		}
	}

	readDirectory(): Thenable<[string, FileType][]> {
		logger.debug('>>> Entering readDirectory()');
		logger.debug('<<< Exiting readDirectory()');
		throw new Error('Method not implemented.');
	}

	createDirectory(): void {
		logger.debug('>>> Entering createDirectory()');
		logger.debug('<<< Exiting createDirectory()');
		throw new Error('Method not implemented.');
	}

	async readFile(uri: Uri): Promise<Uint8Array> {
		await this.model.isInitialized;

		const { path, ref, submoduleOf } = fromGitUri(uri);

		if (submoduleOf) {
			logger.debug(`>>> Entering readFile(uri=${uri})`);
			const repository = await this.getOrOpenRepository(submoduleOf);

			if (!repository) {
				throw FileSystemError.FileNotFound();
			}

			const encoder = new TextEncoder();

			const startTime: number = Date.now();
			if (ref === 'index') {
				logger.info(`readFile(uri)=${uri}: database operation took ${Date.now() - startTime} ms`);
				return encoder.encode(await repository.diffIndexWithHEAD(path));
			} else {
			logger.debug(`<<< Exiting readFile(uri=${uri})`);
				return encoder.encode(await repository.diffWithHEAD(path));
			}
		}

		const repository = await this.getOrOpenRepository(uri);

		if (!repository) {
			this.logger.warn(`[GitFileSystemProvider][readFile] Repository not found - ${uri.toString()}`);
			throw FileSystemError.FileNotFound();
		}

		const timestamp = new Date().getTime();
		const cacheValue: CacheRow = { uri, timestamp };

		this.cache.set(uri.toString(), cacheValue);

		try {
			return await repository.buffer(sanitizeRef(ref, path, submoduleOf, repository), path);
		} catch {
			// Empty tree
			if (ref === await repository.getEmptyTree()) {
				this.logger.warn(`[GitFileSystemProvider][readFile] Empty tree - ${uri.toString()}`);
				return new Uint8Array(0);
			}

			// File does not exist in git. This could be because the file is untracked or ignored
			this.logger.warn(`[GitFileSystemProvider][readFile] File not found - ${uri.toString()}`);
			throw FileSystemError.FileNotFound();
		}
	}

	writeFile(): void {
		logger.debug('>>> Entering writeFile()');
		logger.debug('<<< Exiting writeFile()');
		throw new Error('Method not implemented.');
	}

	delete(): void {
		logger.debug('>>> Entering delete()');
		logger.debug('<<< Exiting delete()');
		throw new Error('Method not implemented.');
	}

	rename(): void {
		logger.debug('>>> Entering rename()');
		logger.debug('<<< Exiting rename()');
		throw new Error('Method not implemented.');
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.disposables.forEach(d => d.dispose());
		logger.debug('<<< Exiting dispose()');
	}
}
