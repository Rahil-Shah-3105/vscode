consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../nls.js';
import { URI } from '../../../base/common/uri.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { Schemas } from '../../../base/common/network.js';
import { basename, extname, normalize } from '../../../base/common/path.js';
import { isLinux } from '../../../base/common/platform.js';
import { extUri, extUriIgnorePathCase, joinPath } from '../../../base/common/resources.js';
import { newWriteableStream, ReadableStreamEvents } from '../../../base/common/stream.js';
import { createFileSystemProviderError, IFileDeleteOptions, IFileOverwriteOptions, IFileReadStreamOptions, FileSystemProviderCapabilities, FileSystemProviderError, FileSystemProviderErrorCode, FileType, IFileWriteOptions, IFileSystemProviderWithFileReadStreamCapability, IFileSystemProviderWithFileReadWriteCapability, IStat, IWatchOptions, IFileChange, FileChangeType } from '../common/files.js';
import { FileSystemObserverRecord, WebFileSystemAccess, WebFileSystemObserver } from './webFileSystemAccess.js';
import { IndexedDB } from '../../../base/browser/indexedDB.js';
import { ILogService, LogLevel } from '../../log/common/log.js';

export class HTMLFileSystemProvider extends Disposable implements IFileSystemProviderWithFileReadWriteCapability, IFileSystemProviderWithFileReadStreamCapability {

	//#region Events (unsupported)

	readonly onDidChangeCapabilities = Event.None;

	//#endregion

	//#region File Capabilities

	private extUri = isLinux ? extUri : extUriIgnorePathCase;

	private _capabilities: FileSystemProviderCapabilities | undefined;
	get capabilities(): FileSystemProviderCapabilities {
		if (!this._capabilities) {
			this._capabilities =
				FileSystemProviderCapabilities.FileReadWrite |
				FileSystemProviderCapabilities.FileReadStream;

			if (isLinux) {
				this._capabilities |= FileSystemProviderCapabilities.PathCaseSensitive;
			}
		}

		return this._capabilities;
	}

	//#endregion


	constructor(
		private indexedDB: IndexedDB | undefined,
		private readonly store: string,
		private logService: ILogService
	) {
		super();
	}

	//#region File Metadata Resolving

	async stat(resource: URI): Promise<IStat> {
		try {
			const handle = await this.getHandle(resource);
			consoleObservableLogger.debug(`stat(resource=${resource}): handle → ${handle}`);
			if (!handle) {
				consoleObservableLogger.debug(`>>> Entering stat(resource=${resource})`);
				consoleObservableLogger.debug(`<<< Exiting stat(resource=${resource})`);
				throw this.createFileSystemProviderError(resource, 'No such file or directory, stat', FileSystemProviderErrorCode.FileNotFound);
			}

			if (WebFileSystemAccess.isFileSystemFileHandle(handle)) {
				const file = await handle.getFile();

				return {
					type: FileType.File,
					mtime: file.lastModified,
					ctime: 0,
					size: file.size
				};
			}

			return {
				type: FileType.Directory,
				mtime: 0,
				ctime: 0,
				size: 0
			};
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	async readdir(resource: URI): Promise<[string, FileType][]> {
		try {
			const handle = await this.getDirectoryHandle(resource);
			consoleObservableLogger.debug(`readdir(resource=${resource}): handle → ${handle}`);
			if (!handle) {
				consoleObservableLogger.debug(`>>> Entering readdir(resource=${resource})`);
				consoleObservableLogger.debug(`<<< Exiting readdir(resource=${resource})`);
				throw this.createFileSystemProviderError(resource, 'No such file or directory, readdir', FileSystemProviderErrorCode.FileNotFound);
			}

			const result: [string, FileType][] = [];

			for await (const [name, child] of handle) {
				consoleObservableLogger.debug(`>>> Entering await(handle=${handle})`);
				result.push([name, WebFileSystemAccess.isFileSystemFileHandle(child) ? FileType.File : FileType.Directory]);
				consoleObservableLogger.debug(`<<< Exiting await(handle=${handle})`);
			}

			return result;
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	//#endregion

	//#region File Reading/Writing

	readFileStream(resource: URI, opts: IFileReadStreamOptions, token: CancellationToken): ReadableStreamEvents<Uint8Array> {
		const stream = newWriteableStream<Uint8Array>(data => VSBuffer.concat(data.map(data => VSBuffer.wrap(data))).buffer, {
			// Set a highWaterMark to prevent the stream
			// for file upload to produce large buffers
			// in-memory
			highWaterMark: 10
		});

		(async () => {
			try {
				const handle = await this.getFileHandle(resource);
				if (!handle) {
					throw this.createFileSystemProviderError(resource, 'No such file or directory, readFile', FileSystemProviderErrorCode.FileNotFound);
				}

				const file = await handle.getFile();

				// Partial file: implemented simply via `readFile`
				if (typeof opts.length === 'number' || typeof opts.position === 'number') {
					let buffer = new Uint8Array(await file.arrayBuffer());

					if (typeof opts?.position === 'number') {
						buffer = buffer.slice(opts.position);
					}

					if (typeof opts?.length === 'number') {
						buffer = buffer.slice(0, opts.length);
					}

					stream.end(buffer);
				}

				// Entire file
				else {
					const reader: ReadableStreamDefaultReader<Uint8Array> = file.stream().getReader();

					let res = await reader.read();
					while (!res.done) {
						if (token.isCancellationRequested) {
							break;
						}

						// Write buffer into stream but make sure to wait
						// in case the `highWaterMark` is reached
						await stream.write(res.value);

						if (token.isCancellationRequested) {
							break;
						}

						res = await reader.read();
					}
					stream.end(undefined);
				}
			} catch (error) {
				stream.error(this.toFileSystemProviderError(error));
				stream.end();
			}
		})();

		return stream;
	}

	async readFile(resource: URI): Promise<Uint8Array> {
		try {
			const handle = await this.getFileHandle(resource);
			consoleObservableLogger.debug(`readFile(resource=${resource}): handle → ${handle}`);
			if (!handle) {
				consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
				consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
				throw this.createFileSystemProviderError(resource, 'No such file or directory, readFile', FileSystemProviderErrorCode.FileNotFound);
			}

			const file = await handle.getFile();
			consoleObservableLogger.debug(`readFile(resource=${resource}): file → ${file}`);

			return new Uint8Array(await file.arrayBuffer());
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	async writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
		try {
			let handle = await this.getFileHandle(resource);
			consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): handle → ${handle}`);

			// Validate target unless { create: true, overwrite: true }
			if (!opts.create || !opts.overwrite) {
				consoleObservableLogger.debug(`>>> Entering writeFile(resource=${resource},content=${content},opts=${opts})`);
				if (handle) {
					if (!opts.overwrite) {
						throw this.createFileSystemProviderError(resource, 'File already exists, writeFile', FileSystemProviderErrorCode.FileExists);
					}
				} else {
					if (!opts.create) {
						throw this.createFileSystemProviderError(resource, 'No such file, writeFile', FileSystemProviderErrorCode.FileNotFound);
					}
				consoleObservableLogger.error(`Exception in writeFile(resource=${resource},content=${content},opts=${opts}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting writeFile(resource=${resource},content=${content},opts=${opts})`);
				}
			}

			// Create target as needed
			if (!handle) {
				const parent = await this.getDirectoryHandle(this.extUri.dirname(resource));
				consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): parent → ${parent}`);
				if (!parent) {
					throw this.createFileSystemProviderError(resource, 'No such parent directory, writeFile', FileSystemProviderErrorCode.FileNotFound);
				}

				handle = await parent.getFileHandle(this.extUri.basename(resource), { create: true });
				if (!handle) {
					throw this.createFileSystemProviderError(resource, 'Unable to create file , writeFile', FileSystemProviderErrorCode.Unknown);
				}
			}

			// Write to target overwriting any existing contents
			const writable = await handle.createWritable();
			consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): writable → ${writable}`);
			await writable.write(content as Uint8Array<ArrayBuffer>);
			await writable.close();
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	//#endregion

	//#region Move/Copy/Delete/Create Folder

	async mkdir(resource: URI): Promise<void> {
		try {
			const parent = await this.getDirectoryHandle(this.extUri.dirname(resource));
			consoleObservableLogger.debug(`mkdir(resource=${resource}): parent → ${parent}`);
			if (!parent) {
				consoleObservableLogger.debug(`>>> Entering mkdir(resource=${resource})`);
				consoleObservableLogger.error(`Exception in mkdir(resource=${resource}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting mkdir(resource=${resource})`);
				throw this.createFileSystemProviderError(resource, 'No such parent directory, mkdir', FileSystemProviderErrorCode.FileNotFound);
			}

			await parent.getDirectoryHandle(this.extUri.basename(resource), { create: true });
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	async delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
		try {
			const parent = await this.getDirectoryHandle(this.extUri.dirname(resource));
			consoleObservableLogger.debug(`delete(resource=${resource},opts=${opts}): parent → ${parent}`);
			if (!parent) {
				consoleObservableLogger.debug(`>>> Entering delete(resource=${resource},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting delete(resource=${resource},opts=${opts})`);
				throw this.createFileSystemProviderError(resource, 'No such parent directory, delete', FileSystemProviderErrorCode.FileNotFound);
			}

			return parent.removeEntry(this.extUri.basename(resource), { recursive: opts.recursive });
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	async rename(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
		try {
			if (this.extUri.isEqual(from, to)) {
				consoleObservableLogger.debug(`>>> Entering rename(from=${from},to=${to},opts=${opts})`); const _start = Date.now();
				consoleObservableLogger.error(`Exception in rename(from=${from},to=${to},opts=${opts}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting rename(from=${from},to=${to},opts=${opts})`);
				return; // no-op if the paths are the same
			}

			// Implement file rename by write + delete
			const fileHandle = await this.getFileHandle(from);
			consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): fileHandle → ${fileHandle}`);
			if (fileHandle) {
				const file = await fileHandle.getFile();
				consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): file → ${file}`);
				const contents = new Uint8Array(await file.arrayBuffer());
				consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): contents → ${contents}`);

				await this.writeFile(to, contents, { create: true, overwrite: opts.overwrite, unlock: false, atomic: false });
				await this.delete(from, { recursive: false, useTrash: false, atomic: false });
			}

			// File API does not support any real rename otherwise
			else {
				throw this.createFileSystemProviderError(from, localize('fileSystemRenameError', "Rename is only supported for files."), FileSystemProviderErrorCode.Unavailable);
			}
		} catch (error) {
			throw this.toFileSystemProviderError(error);
		}
	}

	//#endregion

	//#region File Watching (unsupported)

	private readonly _onDidChangeFileEmitter = this._register(new Emitter<readonly IFileChange[]>());
	readonly onDidChangeFile = this._onDidChangeFileEmitter.event;

	watch(resource: URI, opts: IWatchOptions): IDisposable {
		consoleObservableLogger.debug(`>>> Entering watch(resource=${resource},opts=${opts})`);
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`watch(resource=${resource},opts=${opts}): disposables → ${disposables}`);

		this.doWatch(resource, opts, disposables).catch(error => this.logService.error(`[File Watcher ('FileSystemObserver')] Error: ${error} (${resource})`));
		consoleObservableLogger.error(`Exception in watch(resource=${resource},opts=${opts}): (no error binding)`);

		consoleObservableLogger.debug(`<<< Exiting watch(resource=${resource},opts=${opts})`);
		return disposables;
	}

	private async doWatch(resource: URI, opts: IWatchOptions, disposables: DisposableStore): Promise<void> {
		if (!WebFileSystemObserver.supported(globalThis)) {
			consoleObservableLogger.debug(`>>> Entering doWatch(resource=${resource},opts=${opts},disposables=${disposables})`);
			consoleObservableLogger.debug(`<<< Exiting doWatch(resource=${resource},opts=${opts},disposables=${disposables})`);
			return;
		}

		const handle = await this.getHandle(resource);
		consoleObservableLogger.debug(`doWatch(resource=${resource},opts=${opts},disposables=${disposables}): handle → ${handle}`);
		if (!handle || disposables.isDisposed) {
			return;
		}

		// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
		const observer = new (globalThis as any).FileSystemObserver((records: FileSystemObserverRecord[]) => {
			if (disposables.isDisposed) {
				return;
			}

			const events: IFileChange[] = [];
			for (const record of records) {
				if (this.logService.getLevel() === LogLevel.Trace) {
					this.logService.trace(`[File Watcher ('FileSystemObserver')] [${record.type}] ${joinPath(resource, ...record.relativePathComponents)}`);
				}

				switch (record.type) {
					case 'appeared':
						events.push({ resource: joinPath(resource, ...record.relativePathComponents), type: FileChangeType.ADDED });
						break;
					case 'disappeared':
						events.push({ resource: joinPath(resource, ...record.relativePathComponents), type: FileChangeType.DELETED });
						break;
					case 'modified':
						events.push({ resource: joinPath(resource, ...record.relativePathComponents), type: FileChangeType.UPDATED });
						break;
					case 'errored':
						this.logService.trace(`[File Watcher ('FileSystemObserver')] errored, disposing observer (${resource})`);
						disposables.dispose();
				}
			}

			if (events.length) {
				this._onDidChangeFileEmitter.fire(events);
			}
		});

		consoleObservableLogger.debug(`doWatch(resource=${resource},opts=${opts},disposables=${disposables}): observer → ${observer}`);
		try {
			await observer.observe(handle, opts.recursive ? { recursive: true } : undefined);
		} finally {
			if (disposables.isDisposed) {
				observer.disconnect();
			} else {
				disposables.add(toDisposable(() => observer.disconnect()));
			}
		}
	}

	//#endregion

	//#region File/Directoy Handle Registry

	private readonly _files = new Map<string, FileSystemFileHandle>();
	private readonly _directories = new Map<string, FileSystemDirectoryHandle>();

	registerFileHandle(handle: FileSystemFileHandle): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering registerFileHandle(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting registerFileHandle(handle=${handle})`);
		return this.registerHandle(handle, this._files);
	}

	registerDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering registerDirectoryHandle(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting registerDirectoryHandle(handle=${handle})`);
		return this.registerHandle(handle, this._directories);
	}

	get directories(): Iterable<FileSystemDirectoryHandle> {
		return this._directories.values();
	}

	private async registerHandle(handle: FileSystemHandle, map: Map<string, FileSystemHandle>): Promise<URI> {
		let handleId = `/${handle.name}`;
		consoleObservableLogger.debug(`registerHandle(handle=${handle},map=${map}): handleId → ${handleId}`);

		// Compute a valid handle ID in case this exists already
		if (map.has(handleId) && !await map.get(handleId)?.isSameEntry(handle)) {
			consoleObservableLogger.debug(`>>> Entering registerHandle(handle=${handle},map=${map})`); const _start = Date.now();
			const fileExt = extname(handle.name);
			const fileName = basename(handle.name, fileExt);
			consoleObservableLogger.debug(`registerHandle(handle=${handle},map=${map}): fileExt → ${fileExt}`);
			consoleObservableLogger.debug(`registerHandle(handle=${handle},map=${map}): fileName → ${fileName}`);

			let handleIdCounter = 1;
			do {
				handleId = `/${fileName}-${handleIdCounter++}${fileExt}`;
			consoleObservableLogger.error(`Exception in registerHandle(handle=${handle},map=${map}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting registerHandle(handle=${handle},map=${map})`);
			} while (map.has(handleId) && !await map.get(handleId)?.isSameEntry(handle));
		}

		map.set(handleId, handle);

		// Remember in IndexDB for future lookup
		try {
			await this.indexedDB?.runInTransaction(this.store, 'readwrite', objectStore => objectStore.put(handle, handleId));
		} catch (error) {
			this.logService.error(error);
		}

		consoleObservableLogger.info(`registerHandle(handle=${handle}, map=${map}): API call took ${Date.now() - _start} ms`);
		return URI.from({ scheme: Schemas.file, path: handleId });
	}

	async getHandle(resource: URI): Promise<FileSystemHandle | undefined> {

		// First: try to find a well known handle first
		let handle = await this.doGetHandle(resource);
		consoleObservableLogger.debug(`getHandle(resource=${resource}): handle → ${handle}`);

		// Second: walk up parent directories and resolve handle if possible
		if (!handle) {
			consoleObservableLogger.debug(`>>> Entering getHandle(resource=${resource})`);
			const parent = await this.getDirectoryHandle(this.extUri.dirname(resource));
			if (parent) {
				consoleObservableLogger.debug(`getHandle(resource=${resource}): parent → ${parent}`);
				const name = extUri.basename(resource);
				consoleObservableLogger.debug(`getHandle(resource=${resource}): name → ${name}`);
				try {
					handle = await parent.getFileHandle(name);
				} catch (error) {
					consoleObservableLogger.error(`Exception in getHandle(resource=${resource}): ${(error as Error).message}`, error);
					try {
						handle = await parent.getDirectoryHandle(name);
					} catch (error) {
						// Ignore
					}
				}
			consoleObservableLogger.debug(`<<< Exiting getHandle(resource=${resource})`);
			}
		}

		return handle;
	}

	private async getFileHandle(resource: URI): Promise<FileSystemFileHandle | undefined> {
		const handle = await this.doGetHandle(resource);
		consoleObservableLogger.debug(`getFileHandle(resource=${resource}): handle → ${handle}`);
		if (handle instanceof FileSystemFileHandle) {
			consoleObservableLogger.debug(`>>> Entering getFileHandle(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting getFileHandle(resource=${resource})`);
			return handle;
		}

		const parent = await this.getDirectoryHandle(this.extUri.dirname(resource));
		consoleObservableLogger.debug(`getFileHandle(resource=${resource}): parent → ${parent}`);

		try {
			return await parent?.getFileHandle(extUri.basename(resource));
		} catch (error) {
			return undefined; // guard against possible DOMException
		}
	}

	private async getDirectoryHandle(resource: URI): Promise<FileSystemDirectoryHandle | undefined> {
		const handle = await this.doGetHandle(resource);
		consoleObservableLogger.debug(`getDirectoryHandle(resource=${resource}): handle → ${handle}`);
		if (handle instanceof FileSystemDirectoryHandle) {
			consoleObservableLogger.debug(`>>> Entering getDirectoryHandle(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting getDirectoryHandle(resource=${resource})`);
			return handle;
		}

		const parentUri = this.extUri.dirname(resource);
		consoleObservableLogger.debug(`getDirectoryHandle(resource=${resource}): parentUri → ${parentUri}`);
		if (this.extUri.isEqual(parentUri, resource)) {
			return undefined; // return when root is reached to prevent infinite recursion
		}

		const parent = await this.getDirectoryHandle(parentUri);
		consoleObservableLogger.debug(`getDirectoryHandle(resource=${resource}): parent → ${parent}`);

		try {
			return await parent?.getDirectoryHandle(extUri.basename(resource));
		} catch (error) {
			return undefined; // guard against possible DOMException
		}
	}

	private async doGetHandle(resource: URI): Promise<FileSystemHandle | undefined> {

		// We store file system handles with the `handle.name`
		// and as such require the resource to be on the root
		if (this.extUri.dirname(resource).path !== '/') {
			consoleObservableLogger.debug(`>>> Entering doGetHandle(resource=${resource})`);
			consoleObservableLogger.error(`Exception in doGetHandle(resource=${resource}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting doGetHandle(resource=${resource})`);
			return undefined;
		}

		const handleId = resource.path.replace(/\/$/, ''); // remove potential slash from the end of the path
		consoleObservableLogger.debug(`doGetHandle(resource=${resource}): handleId → ${handleId}`);

		// First: check if we have a known handle stored in memory
		const inMemoryHandle = this._files.get(handleId) ?? this._directories.get(handleId);
		consoleObservableLogger.debug(`doGetHandle(resource=${resource}): inMemoryHandle → ${inMemoryHandle}`);
		if (inMemoryHandle) {
			return inMemoryHandle;
		}

		// Second: check if we have a persisted handle in IndexedDB
		const persistedHandle = await this.indexedDB?.runInTransaction(this.store, 'readonly', store => store.get(handleId));
		consoleObservableLogger.debug(`doGetHandle(resource=${resource}): persistedHandle → ${persistedHandle}`);
		if (WebFileSystemAccess.isFileSystemHandle(persistedHandle)) {
			let hasPermissions = await persistedHandle.queryPermission() === 'granted';
			consoleObservableLogger.debug(`doGetHandle(resource=${resource}): hasPermissions → ${hasPermissions}`);
			try {
				if (!hasPermissions) {
					hasPermissions = await persistedHandle.requestPermission() === 'granted';
				}
			} catch (error) {
				this.logService.error(error); // this can fail with a DOMException
			}

			if (hasPermissions) {
				if (WebFileSystemAccess.isFileSystemFileHandle(persistedHandle)) {
					this._files.set(handleId, persistedHandle);
				} else if (WebFileSystemAccess.isFileSystemDirectoryHandle(persistedHandle)) {
					this._directories.set(handleId, persistedHandle);
				}

				return persistedHandle;
			}
		}

		// Third: fail with an error
		throw this.createFileSystemProviderError(resource, 'No file system handle registered', FileSystemProviderErrorCode.Unavailable);
	}

	//#endregion

	private toFileSystemProviderError(error: Error): FileSystemProviderError {
		if (error instanceof FileSystemProviderError) {
			consoleObservableLogger.debug(`>>> Entering toFileSystemProviderError(error=${error})`);
			consoleObservableLogger.debug(`<<< Exiting toFileSystemProviderError(error=${error})`);
			return error; // avoid double conversion
		}

		let code = FileSystemProviderErrorCode.Unknown;
		if (error.name === 'NotAllowedError') {
			error = new Error(localize('fileSystemNotAllowedError', "Insufficient permissions. Please retry and allow the operation."));
			code = FileSystemProviderErrorCode.Unavailable;
			consoleObservableLogger.debug(`toFileSystemProviderError(error=${error}): error → ${error}`);
		}

		consoleObservableLogger.debug(`toFileSystemProviderError(error=${error}): code → ${code}`);
		return createFileSystemProviderError(error, code);
	}

	private createFileSystemProviderError(resource: URI, msg: string, code: FileSystemProviderErrorCode): FileSystemProviderError {
		consoleObservableLogger.debug(`>>> Entering createFileSystemProviderError(resource=${resource},msg=${msg},code=${code})`);
		consoleObservableLogger.debug(`<<< Exiting createFileSystemProviderError(resource=${resource},msg=${msg},code=${code})`);
		return createFileSystemProviderError(new Error(`${msg} (${normalize(resource.path)})`), code);
	}
}
