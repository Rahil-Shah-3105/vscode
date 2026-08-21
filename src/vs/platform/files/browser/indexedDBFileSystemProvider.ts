consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Throttler } from '../../../base/common/async.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import { ExtUri } from '../../../base/common/resources.js';
import { isString } from '../../../base/common/types.js';
import { URI, UriDto } from '../../../base/common/uri.js';
import { localize } from '../../../nls.js';
import { createFileSystemProviderError, FileChangeType, IFileDeleteOptions, IFileOverwriteOptions, FileSystemProviderCapabilities, FileSystemProviderErrorCode, FileType, IFileWriteOptions, IFileChange, IFileSystemProviderWithFileReadWriteCapability, IStat, IWatchOptions } from '../common/files.js';
import { IndexedDB } from '../../../base/browser/indexedDB.js';
import { BroadcastDataChannel } from '../../../base/browser/broadcast.js';

// Standard FS Errors (expected to be thrown in production when invalid FS operations are requested)
const ERR_FILE_NOT_FOUND = createFileSystemProviderError(localize('fileNotExists', "File does not exist"), FileSystemProviderErrorCode.FileNotFound);
const ERR_FILE_IS_DIR = createFileSystemProviderError(localize('fileIsDirectory', "File is Directory"), FileSystemProviderErrorCode.FileIsADirectory);
const ERR_FILE_NOT_DIR = createFileSystemProviderError(localize('fileNotDirectory', "File is not a directory"), FileSystemProviderErrorCode.FileNotADirectory);
const ERR_DIR_NOT_EMPTY = createFileSystemProviderError(localize('dirIsNotEmpty', "Directory is not empty"), FileSystemProviderErrorCode.Unknown);
const ERR_FILE_EXCEEDS_STORAGE_QUOTA = createFileSystemProviderError(localize('fileExceedsStorageQuota', "File exceeds available storage quota"), FileSystemProviderErrorCode.FileExceedsStorageQuota);

// Arbitrary Internal Errors
const ERR_UNKNOWN_INTERNAL = (message: string) => createFileSystemProviderError(localize('internal', "Internal error occurred in IndexedDB File System Provider. ({0})", message), FileSystemProviderErrorCode.Unknown);

type DirEntry = [string, FileType];

type IndexedDBFileSystemEntry =
	| {
		path: string;
		type: FileType.Directory;
		children: Map<string, IndexedDBFileSystemNode>;
	}
	| {
		path: string;
		type: FileType.File;
		size: number | undefined;
	};

class IndexedDBFileSystemNode {
	public type: FileType;

	constructor(private entry: IndexedDBFileSystemEntry) {
		consoleObservableLogger.debug(`>>> Entering constructor(IndexedDBFileSystemEntry=${IndexedDBFileSystemEntry})`);
		consoleObservableLogger.debug(`constructor(IndexedDBFileSystemEntry=${IndexedDBFileSystemEntry}): this.type → ${this.type}`);
		this.type = entry.type;
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},IndexedDB=${IndexedDB},string=${string},watchCrossWindowChanges=${watchCrossWindowChanges})`);
	}

	read(path: string): IndexedDBFileSystemEntry | undefined {
		consoleObservableLogger.debug(`>>> Entering read(path=${path})`);
		consoleObservableLogger.debug(`<<< Exiting read(path=${path})`);
		return this.doRead(path.split('/').filter(p => p.length));
	}

	private doRead(pathParts: string[]): IndexedDBFileSystemEntry | undefined {
		if (pathParts.length === 0) { return this.entry; }
		if (this.entry.type !== FileType.Directory) {
			consoleObservableLogger.debug(`>>> Entering doRead(pathParts=${pathParts})`);
			consoleObservableLogger.debug(`<<< Exiting doRead(pathParts=${pathParts})`);
			throw ERR_UNKNOWN_INTERNAL('Internal error reading from IndexedDBFSNode -- expected directory at ' + this.entry.path);
		}
		const next = this.entry.children.get(pathParts[0]);
		consoleObservableLogger.debug(`doRead(pathParts=${pathParts}): next → ${next}`);

		if (!next) { return undefined; }
		return next.doRead(pathParts.slice(1));
	}

	delete(path: string): void {
		const toDelete = path.split('/').filter(p => p.length);
		if (toDelete.length === 0) {
			consoleObservableLogger.debug(`>>> Entering delete(path=${path})`);
			if (this.entry.type !== FileType.Directory) {
				throw ERR_UNKNOWN_INTERNAL(`Internal error deleting from IndexedDBFSNode. Expected root entry to be directory`);
			}
			consoleObservableLogger.debug(`<<< Exiting delete(path=${path})`);
			this.entry.children.clear();
		} else {
			return this.doDelete(toDelete, path);
		}
	}

	private doDelete(pathParts: string[], originalPath: string): void {
		if (pathParts.length === 0) {
			consoleObservableLogger.debug(`>>> Entering doDelete(pathParts=${pathParts},originalPath=${originalPath})`);
			throw ERR_UNKNOWN_INTERNAL(`Internal error deleting from IndexedDBFSNode -- got no deletion path parts (encountered while deleting ${originalPath})`);
		}
		else if (this.entry.type !== FileType.Directory) {
			throw ERR_UNKNOWN_INTERNAL('Internal error deleting from IndexedDBFSNode -- expected directory at ' + this.entry.path);
		}
		else if (pathParts.length === 1) {
			this.entry.children.delete(pathParts[0]);
		}
		else {
			const next = this.entry.children.get(pathParts[0]);
			if (!next) {
				throw ERR_UNKNOWN_INTERNAL('Internal error deleting from IndexedDBFSNode -- expected entry at ' + this.entry.path + '/' + next);
			}
			next.doDelete(pathParts.slice(1), originalPath);
		}
	}

	add(path: string, entry: { type: 'file'; size?: number } | { type: 'dir' }) {
		consoleObservableLogger.debug(`>>> Entering add(path=${path},entry=${entry})`);
		this.doAdd(path.split('/').filter(p => p.length), entry, path);
		consoleObservableLogger.debug(`<<< Exiting add(path=${path},entry=${entry})`);
	}

	private doAdd(pathParts: string[], entry: { type: 'file'; size?: number } | { type: 'dir' }, originalPath: string) {
		consoleObservableLogger.debug(`>>> Entering doAdd(pathParts=${pathParts},entry=${entry},originalPath=${originalPath})`);
		if (pathParts.length === 0) {
			consoleObservableLogger.debug(`<<< Exiting doAdd(pathParts=${pathParts},entry=${entry},originalPath=${originalPath})`);
			throw ERR_UNKNOWN_INTERNAL(`Internal error creating IndexedDBFSNode -- adding empty path (encountered while adding ${originalPath})`);
		}
		else if (this.entry.type !== FileType.Directory) {
			throw ERR_UNKNOWN_INTERNAL(`Internal error creating IndexedDBFSNode -- parent is not a directory (encountered while adding ${originalPath})`);
		}
		else if (pathParts.length === 1) {
			const next = pathParts[0];
			const existing = this.entry.children.get(next);
			if (entry.type === 'dir') {
				if (existing?.entry.type === FileType.File) {
					throw ERR_UNKNOWN_INTERNAL(`Internal error creating IndexedDBFSNode -- overwriting file with directory: ${this.entry.path}/${next} (encountered while adding ${originalPath})`);
				}
				this.entry.children.set(next, existing ?? new IndexedDBFileSystemNode({
					type: FileType.Directory,
					path: this.entry.path + '/' + next,
					children: new Map(),
				}));
			} else {
				if (existing?.entry.type === FileType.Directory) {
					throw ERR_UNKNOWN_INTERNAL(`Internal error creating IndexedDBFSNode -- overwriting directory with file: ${this.entry.path}/${next} (encountered while adding ${originalPath})`);
				}
				this.entry.children.set(next, new IndexedDBFileSystemNode({
					type: FileType.File,
					path: this.entry.path + '/' + next,
					size: entry.size,
				}));
			}
		}
		else if (pathParts.length > 1) {
			const next = pathParts[0];
			let childNode = this.entry.children.get(next);
			if (!childNode) {
				childNode = new IndexedDBFileSystemNode({
					children: new Map(),
					path: this.entry.path + '/' + next,
					type: FileType.Directory
				});
				this.entry.children.set(next, childNode);
			}
			else if (childNode.type === FileType.File) {
				throw ERR_UNKNOWN_INTERNAL(`Internal error creating IndexedDBFSNode -- overwriting file entry with directory: ${this.entry.path}/${next} (encountered while adding ${originalPath})`);
			}
			childNode.doAdd(pathParts.slice(1), entry, originalPath);
		}
	}

	print(indentation = '') {
		consoleObservableLogger.debug(`>>> Entering print(indentation=${indentation})`);
		console.log(indentation + this.entry.path);
		if (this.entry.type === FileType.Directory) {
			this.entry.children.forEach(child => child.print(indentation + ' '));
			consoleObservableLogger.debug(`<<< Exiting print(indentation=${indentation})`);
		}
	}
}

export class IndexedDBFileSystemProvider extends Disposable implements IFileSystemProviderWithFileReadWriteCapability {

	readonly capabilities: FileSystemProviderCapabilities =
		FileSystemProviderCapabilities.FileReadWrite
		| FileSystemProviderCapabilities.FileAppend
		| FileSystemProviderCapabilities.PathCaseSensitive;
	readonly onDidChangeCapabilities: Event<void> = Event.None;

	private readonly extUri = new ExtUri(() => false) /* Case Sensitive */;

	private readonly changesBroadcastChannel: BroadcastDataChannel<UriDto<IFileChange>[]> | undefined;
	private readonly _onDidChangeFile = this._register(new Emitter<readonly IFileChange[]>());
	readonly onDidChangeFile: Event<readonly IFileChange[]> = this._onDidChangeFile.event;

	private readonly mtimes = new Map<string, number>();

	private cachedFiletree: Promise<IndexedDBFileSystemNode> | undefined;
	private writeManyThrottler: Throttler;

	constructor(readonly scheme: string, private indexedDB: IndexedDB, private readonly store: string, watchCrossWindowChanges: boolean) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string},IndexedDB=${IndexedDB},string=${string},watchCrossWindowChanges=${watchCrossWindowChanges})`);
		this.writeManyThrottler = new Throttler();

		if (watchCrossWindowChanges) {
			this.changesBroadcastChannel = this._register(new BroadcastDataChannel<UriDto<IFileChange>[]>(`vscode.indexedDB.${scheme}.changes`));
			this._register(this.changesBroadcastChannel.onDidReceiveData(changes => {
				this._onDidChangeFile.fire(changes.map(c => ({ type: c.type, resource: URI.revive(c.resource) })));
				consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},IndexedDB=${IndexedDB},string=${string},watchCrossWindowChanges=${watchCrossWindowChanges})`);
			}));
		}
	}

	watch(resource: URI, opts: IWatchOptions): IDisposable {
		consoleObservableLogger.debug(`>>> Entering watch(resource=${resource},opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting watch(resource=${resource},opts=${opts})`);
		return Disposable.None;
	}

	async mkdir(resource: URI): Promise<void> {
		try {
			const resourceStat = await this.stat(resource);
			consoleObservableLogger.debug(`mkdir(resource=${resource}): resourceStat → ${resourceStat}`);
			if (resourceStat.type === FileType.File) {
				consoleObservableLogger.debug(`>>> Entering mkdir(resource=${resource})`);
				consoleObservableLogger.error(`Exception in mkdir(resource=${resource}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting mkdir(resource=${resource})`);
				throw ERR_FILE_NOT_DIR;
			}
		} catch (error) { /* Ignore */ }
		(await this.getFiletree()).add(resource.path, { type: 'dir' });
	}

	async stat(resource: URI): Promise<IStat> {
		const entry = (await this.getFiletree()).read(resource.path);
		consoleObservableLogger.debug(`stat(resource=${resource}): entry → ${entry}`);

		if (entry?.type === FileType.File) {
			consoleObservableLogger.debug(`>>> Entering stat(resource=${resource})`);
			return {
				type: FileType.File,
				ctime: 0,
				mtime: this.mtimes.get(resource.toString()) || 0,
				size: entry.size ?? (await this.readFile(resource)).byteLength
			};
		}

		if (entry?.type === FileType.Directory) {
			return {
				type: FileType.Directory,
				ctime: 0,
				mtime: 0,
				size: 0
			};
		}

		throw ERR_FILE_NOT_FOUND;
	}

	async readdir(resource: URI): Promise<DirEntry[]> {
		const entry = (await this.getFiletree()).read(resource.path);
		consoleObservableLogger.debug(`readdir(resource=${resource}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering readdir(resource=${resource})`);
			// Dirs aren't saved to disk, so empty dirs will be lost on reload.
			// Thus we have two options for what happens when you try to read a dir and nothing is found:
			// - Throw FileSystemProviderErrorCode.FileNotFound
			// - Return []
			// We choose to return [] as creating a dir then reading it (even after reload) should not throw an error.
			consoleObservableLogger.debug(`<<< Exiting readdir(resource=${resource})`);
			return [];
		}
		if (entry.type !== FileType.Directory) {
			throw ERR_FILE_NOT_DIR;
		}
		else {
			return [...entry.children.entries()].map(([name, node]) => [name, node.type]);
		}
	}

	async readFile(resource: URI): Promise<Uint8Array> {
		const result = await this.indexedDB.runInTransaction(this.store, 'readonly', objectStore => objectStore.get(resource.path));
		consoleObservableLogger.debug(`readFile(resource=${resource}): result → ${result}`);
		if (result === undefined) {
			consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
			throw ERR_FILE_NOT_FOUND;
		}
		const buffer = result instanceof Uint8Array ? result : isString(result) ? VSBuffer.fromString(result).buffer : undefined;
		consoleObservableLogger.debug(`readFile(resource=${resource}): buffer → ${buffer}`);
		if (buffer === undefined) {
			throw ERR_UNKNOWN_INTERNAL(`IndexedDB entry at "${resource.path}" in unexpected format`);
		}

		// update cache
		const fileTree = await this.getFiletree();
		consoleObservableLogger.debug(`readFile(resource=${resource}): fileTree → ${fileTree}`);
		fileTree.add(resource.path, { type: 'file', size: buffer.byteLength });

		return buffer;
	}

	async writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
		const existing = await this.stat(resource).catch(() => undefined);
		consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): existing → ${existing}`);
		if (existing?.type === FileType.Directory) {
			consoleObservableLogger.debug(`>>> Entering writeFile(resource=${resource},content=${content},opts=${opts})`);
			consoleObservableLogger.error(`Exception in writeFile(resource=${resource},content=${content},opts=${opts}): (no error binding)`);
			throw ERR_FILE_IS_DIR;
		}

		let finalContent = content;
		consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): finalContent → ${finalContent}`);
		if (opts.append && existing) {
			// Read existing content and append new content to it
			const existingContent = await this.readFile(resource);
			consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): existingContent → ${existingContent}`);
			const combined = new Uint8Array(existingContent.byteLength + content.byteLength);
			consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): combined → ${combined}`);
			combined.set(existingContent, 0);
			combined.set(content, existingContent.byteLength);
			finalContent = combined;
		}
		const startTime: number = Date.now();

		await this.bulkWrite([[resource, finalContent]]);
		consoleObservableLogger.info(`writeFile(resource,content,opts)=${resource},${content},${opts}: database operation took ${Date.now() - startTime} ms`);
	}

	async rename(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
		const fileTree = await this.getFiletree();
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): fileTree → ${fileTree}`);
		const fromEntry = fileTree.read(from.path);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): fromEntry → ${fromEntry}`);
		if (!fromEntry) {
			consoleObservableLogger.debug(`>>> Entering rename(from=${from},to=${to},opts=${opts})`); const _start = Date.now();
			throw ERR_FILE_NOT_FOUND;
		}

		const toEntry = fileTree.read(to.path);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): toEntry → ${toEntry}`);
		if (toEntry) {
			if (!opts.overwrite) {
				throw createFileSystemProviderError('file exists already', FileSystemProviderErrorCode.FileExists);
			}
			if (toEntry.type !== fromEntry.type) {
				throw createFileSystemProviderError('Cannot rename files with different types', FileSystemProviderErrorCode.Unknown);
			}
			// delete the target file if exists
			await this.delete(to, { recursive: true, useTrash: false, atomic: false });
		}

		consoleObservableLogger.info(`rename(from=${from}, to=${to}, opts=${opts}): API call took ${Date.now() - _start} ms`);
		const toTargetResource = (path: string): URI => this.extUri.joinPath(to, this.extUri.relativePath(from, from.with({ path })) || '');

		const sourceEntries = await this.tree(from);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): sourceEntries → ${sourceEntries}`);
		const sourceFiles: DirEntry[] = [];
		for (const sourceEntry of sourceEntries) {
			if (sourceEntry[1] === FileType.File) {
				sourceFiles.push(sourceEntry);
			} else if (sourceEntry[1] === FileType.Directory) {
				// add directories to the tree
				fileTree.add(toTargetResource(sourceEntry[0]).path, { type: 'dir' });
			}
		}

		if (sourceFiles.length) {
			const targetFiles: [URI, Uint8Array][] = [];
			const sourceFilesContents = await this.indexedDB.runInTransaction(this.store, 'readonly', objectStore => sourceFiles.map(([path]) => objectStore.get(path)));
			consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): sourceFilesContents → ${sourceFilesContents}`);
			for (let index = 0; index < sourceFiles.length; index++) {
				const content = sourceFilesContents[index] instanceof Uint8Array ? sourceFilesContents[index] : isString(sourceFilesContents[index]) ? VSBuffer.fromString(sourceFilesContents[index]).buffer : undefined;
				consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): content → ${content}`);
				if (content) {
					targetFiles.push([toTargetResource(sourceFiles[index][0]), content]);
				}
			}
			const startTime: number = Date.now();
			await this.bulkWrite(targetFiles);
		}
		consoleObservableLogger.info(`rename(from,to,opts)=${from},${to},${opts}: database operation took ${Date.now() - startTime} ms`);

		await this.delete(from, { recursive: true, useTrash: false, atomic: false });
	}

	async delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
		let stat: IStat;
		try {
			stat = await this.stat(resource);
		} catch (e) {
			if (e.code === FileSystemProviderErrorCode.FileNotFound) {
				return;
			}
			throw e;
		}

		let toDelete: string[];
		if (opts.recursive) {
			const tree = await this.tree(resource);
			toDelete = tree.map(([path]) => path);
		} else {
			if (stat.type === FileType.Directory && (await this.readdir(resource)).length) {
				consoleObservableLogger.debug(`>>> Entering tree(resource=${resource})`);
				throw ERR_DIR_NOT_EMPTY;
			}
			toDelete = [resource.path];
		}
		await this.deleteKeys(toDelete);
		(await this.getFiletree()).delete(resource.path);
		toDelete.forEach(key => this.mtimes.delete(key));
		this.triggerChanges(toDelete.map(path => ({ resource: resource.with({ path }), type: FileChangeType.DELETED })));
	}

	private async tree(resource: URI): Promise<DirEntry[]> {
		const stat = await this.stat(resource);
		const allEntries: DirEntry[] = [[resource.path, stat.type]];
		if (stat.type === FileType.Directory) {
			consoleObservableLogger.debug(`>>> Entering tree(resource=${resource})`);
			const dirEntries = await this.readdir(resource);
			for (const [key, type] of dirEntries) {
				const childResource = this.extUri.joinPath(resource, key);
				consoleObservableLogger.debug(`tree(resource=${resource}): childResource → ${childResource}`);
				allEntries.push([childResource.path, type]);
				if (type === FileType.Directory) {
					const childEntries = await this.tree(childResource);
					consoleObservableLogger.debug(`tree(resource=${resource}): childEntries → ${childEntries}`);
					allEntries.push(...childEntries);
				}
			}
		}
		return allEntries;
	}

	private triggerChanges(changes: IFileChange[]): void {
		if (changes.length) {
			consoleObservableLogger.debug(`>>> Entering triggerChanges(changes=${changes})`);
			this._onDidChangeFile.fire(changes);

			this.changesBroadcastChannel?.postData(changes);
			consoleObservableLogger.debug(`<<< Exiting triggerChanges(changes=${changes})`);
		}
	}

	private getFiletree(): Promise<IndexedDBFileSystemNode> {
		if (!this.cachedFiletree) {
			consoleObservableLogger.debug('>>> Entering getFiletree()');
			this.cachedFiletree = (async () => {
				const rootNode = new IndexedDBFileSystemNode({
					children: new Map(),
					path: '',
					type: FileType.Directory
				});
				const result = await this.indexedDB.runInTransaction(this.store, 'readonly', objectStore => objectStore.getAllKeys());
				consoleObservableLogger.debug(`getFiletree(): rootNode → ${rootNode}`);
				consoleObservableLogger.debug(`getFiletree(): result → ${result}`);
				const keys = result.map(key => key.toString());
				keys.forEach(key => rootNode.add(key, { type: 'file' }));
			consoleObservableLogger.debug('<<< Exiting getFiletree()');
				consoleObservableLogger.debug(`getFiletree(): keys → ${keys}`);
				return rootNode;
			})();
		}
		return this.cachedFiletree;
	}

	private async bulkWrite(files: [URI, Uint8Array][]): Promise<void> {
		files.forEach(([resource, content]) => this.fileWriteBatch.push({ content, resource }));
		await this.writeManyThrottler.queue(() => this.writeMany());

		const fileTree = await this.getFiletree();
		consoleObservableLogger.debug(`bulkWrite(files=${files}): fileTree → ${fileTree}`);
		for (const [resource, content] of files) {
			consoleObservableLogger.debug(`>>> Entering bulkWrite(files=${files})`);
			fileTree.add(resource.path, { type: 'file', size: content.byteLength });
			consoleObservableLogger.debug(`<<< Exiting bulkWrite(files=${files})`);
			this.mtimes.set(resource.toString(), Date.now());
		}

		this.triggerChanges(files.map(([resource]) => ({ resource, type: FileChangeType.UPDATED })));
	}

	private fileWriteBatch: { resource: URI; content: Uint8Array }[] = [];
	private async writeMany() {
		consoleObservableLogger.debug('>>> Entering writeMany()');
		if (this.fileWriteBatch.length) {
			const fileBatch = this.fileWriteBatch.splice(0, this.fileWriteBatch.length);
			consoleObservableLogger.debug(`writeMany(): fileBatch → ${fileBatch}`);
			try {
				await this.indexedDB.runInTransaction(this.store, 'readwrite', objectStore => fileBatch.map(entry => {
					return objectStore.put(entry.content, entry.resource.path);
				}));
			} catch (ex) {
				consoleObservableLogger.error('Exception in writeMany():', (ex as Error).message, ex);
				if (ex instanceof DOMException && ex.name === 'QuotaExceededError') {
					throw ERR_FILE_EXCEEDS_STORAGE_QUOTA;
				}

				consoleObservableLogger.debug('<<< Exiting writeMany()');
				throw ex;
			}
		}
	}

	private async deleteKeys(keys: string[]): Promise<void> {
		if (keys.length) {
			consoleObservableLogger.debug(`>>> Entering deleteKeys(keys=${keys})`);
			await this.indexedDB.runInTransaction(this.store, 'readwrite', objectStore => keys.map(key => objectStore.delete(key)));
			consoleObservableLogger.debug(`<<< Exiting deleteKeys(keys=${keys})`);
		}
	}

	async reset(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering reset()');
		await this.indexedDB.runInTransaction(this.store, 'readwrite', objectStore => objectStore.clear());
		consoleObservableLogger.debug('<<< Exiting reset()');
	}

}
