/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../base/common/buffer.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import * as resources from '../../../base/common/resources.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ReadableStreamEvents, newWriteableStream } from '../../../base/common/stream.js';
import { URI } from '../../../base/common/uri.js';
import { FileChangeType, IFileDeleteOptions, IFileOverwriteOptions, FileSystemProviderCapabilities, FileSystemProviderErrorCode, FileType, IFileWriteOptions, IFileChange, IFileSystemProviderWithFileReadWriteCapability, IStat, IWatchOptions, createFileSystemProviderError, IFileSystemProviderWithOpenReadWriteCloseCapability, IFileOpenOptions, IFileSystemProviderWithFileAtomicDeleteCapability, IFileSystemProviderWithFileAtomicReadCapability, IFileSystemProviderWithFileAtomicWriteCapability, IFileSystemProviderWithFileReadStreamCapability, isFileOpenForWriteOptions } from './files.js';

class File implements IStat {

	readonly type: FileType.File;
	readonly ctime: number;
	mtime: number;
	size: number;

	name: string;
	data?: Uint8Array;

	constructor(name: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(name=${name})`);
		this.type = FileType.File;
		this.ctime = Date.now();
		this.mtime = Date.now();
		this.size = 0;
		this.name = name;
		consoleObservableLogger.debug(`constructor(name=${name}): this.name → ${this.name}`);
	}
}

class Directory implements IStat {

	readonly type: FileType.Directory;
	readonly ctime: number;
	mtime: number;
	size: number;

	name: string;
	readonly entries: Map<string, File | Directory>;

	constructor(name: string) {
		this.type = FileType.Directory;
		this.ctime = Date.now();
		this.mtime = Date.now();
		this.size = 0;
		this.name = name;
		this.entries = new Map();
	}
}

type Entry = File | Directory;

export class InMemoryFileSystemProvider extends Disposable implements
	IFileSystemProviderWithFileReadWriteCapability,
	IFileSystemProviderWithOpenReadWriteCloseCapability,
	IFileSystemProviderWithFileReadStreamCapability,
	IFileSystemProviderWithFileAtomicReadCapability,
	IFileSystemProviderWithFileAtomicWriteCapability,
	IFileSystemProviderWithFileAtomicDeleteCapability {

	private memoryFdCounter = 0;
	private readonly fdMemory = new Map<number, { file: File; resource: URI; append: boolean; write: boolean }>();
	private _onDidChangeCapabilities = this._register(new Emitter<void>());
	readonly onDidChangeCapabilities = this._onDidChangeCapabilities.event;

	private _capabilities = FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.FileOpenReadWriteClose | FileSystemProviderCapabilities.FileAppend | FileSystemProviderCapabilities.PathCaseSensitive;
	get capabilities(): FileSystemProviderCapabilities { return this._capabilities; }

	setReadOnly(readonly: boolean) {
		consoleObservableLogger.debug(`>>> Entering setReadOnly(readonly=${readonly})`);
		const isReadonly = !!(this._capabilities & FileSystemProviderCapabilities.Readonly);
		if (readonly !== isReadonly) {
			consoleObservableLogger.debug(`setReadOnly(readonly=${readonly}): isReadonly → ${isReadonly}`);
			this._capabilities = FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.FileAppend | FileSystemProviderCapabilities.PathCaseSensitive | (readonly ? FileSystemProviderCapabilities.Readonly : 0);
			this._onDidChangeCapabilities.fire();
		}
	}

	root = new Directory('');

	// --- manage file metadata

	async stat(resource: URI): Promise<IStat> {
		consoleObservableLogger.debug(`>>> Entering stat(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting stat(resource=${resource})`);
		return this._lookup(resource, false);
	}

	async readdir(resource: URI): Promise<[string, FileType][]> {
		consoleObservableLogger.debug(`>>> Entering readdir(resource=${resource})`);
		const entry = this._lookupAsDirectory(resource, false);
		consoleObservableLogger.debug(`readdir(resource=${resource}): entry → ${entry}`);
		const result: [string, FileType][] = [];
		entry.entries.forEach((child, name) => result.push([name, child.type]));
		consoleObservableLogger.debug(`<<< Exiting readdir(resource=${resource})`);
		return result;
	}

	// --- manage file contents

	async readFile(resource: URI): Promise<Uint8Array> {
		const data = this._lookupAsFile(resource, false).data;
		if (data) {
			consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
			return data;
		}
		throw createFileSystemProviderError('file not found', FileSystemProviderErrorCode.FileNotFound);
	}

	readFileStream(resource: URI): ReadableStreamEvents<Uint8Array> {
		consoleObservableLogger.debug(`>>> Entering readFileStream(resource=${resource})`);
		const data = this._lookupAsFile(resource, false).data;
		consoleObservableLogger.debug(`readFileStream(resource=${resource}): data → ${data}`);

		const stream = newWriteableStream<Uint8Array>(data => VSBuffer.concat(data.map(data => VSBuffer.wrap(data))).buffer);
		consoleObservableLogger.debug(`readFileStream(resource=${resource}): stream → ${stream}`);
		stream.end(data);

		consoleObservableLogger.debug(`<<< Exiting readFileStream(resource=${resource})`);
		return stream;
	}

	async writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
		const basename = resources.basename(resource);
		consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): basename → ${basename}`);
		const parent = this._lookupParentDirectory(resource);
		consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): parent → ${parent}`);
		let entry = parent.entries.get(basename);
		consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): entry → ${entry}`);
		if (entry instanceof Directory) {
			consoleObservableLogger.debug(`>>> Entering writeFile(resource=${resource},content=${content},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting writeFile(resource=${resource},content=${content},opts=${opts})`);
			throw createFileSystemProviderError('file is directory', FileSystemProviderErrorCode.FileIsADirectory);
		}
		if (!entry && !opts.create) {
			throw createFileSystemProviderError('file not found', FileSystemProviderErrorCode.FileNotFound);
		}
		if (entry && opts.create && !opts.overwrite) {
			throw createFileSystemProviderError('file exists already', FileSystemProviderErrorCode.FileExists);
		}
		if (!entry) {
			entry = new File(basename);
			parent.entries.set(basename, entry);
			this._fireSoon({ type: FileChangeType.ADDED, resource });
		}
		entry.mtime = Date.now();

		if (opts.append) {
			entry.size += content.byteLength;
			const oldData = entry.data ?? new Uint8Array(0);
			consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): oldData → ${oldData}`);
			const newData = new Uint8Array(oldData.byteLength + content.byteLength);
			consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content},opts=${opts}): newData → ${newData}`);
			newData.set(oldData, 0);
			newData.set(content, oldData.byteLength);
			entry.data = newData;
		} else {
			entry.size = content.byteLength;
			entry.data = content;
		}

		this._fireSoon({ type: FileChangeType.UPDATED, resource });
	}

	// file open/read/write/close
	open(resource: URI, opts: IFileOpenOptions): Promise<number> {
		let file = this._lookup(resource, true);
		consoleObservableLogger.debug(`open(resource=${resource},opts=${opts}): file → ${file}`);
		const write = isFileOpenForWriteOptions(opts);
		const append = write && !!opts.append;

		if (!file) {
			consoleObservableLogger.debug(`>>> Entering open(resource=${resource},opts=${opts})`);
			if (!write) {
				throw createFileSystemProviderError('file not found', FileSystemProviderErrorCode.FileNotFound);
			}
			// Create the file if opening for write
			const basename = resources.basename(resource);
			consoleObservableLogger.debug(`open(resource=${resource},opts=${opts}): basename → ${basename}`);
			const parent = this._lookupParentDirectory(resource);
			consoleObservableLogger.debug(`open(resource=${resource},opts=${opts}): parent → ${parent}`);
			file = new File(basename);
			file.data = new Uint8Array(0);
			parent.entries.set(basename, file);
			consoleObservableLogger.debug(`<<< Exiting open(resource=${resource},opts=${opts})`);
			this._fireSoon({ type: FileChangeType.ADDED, resource });
		} else if (file instanceof Directory) {
			throw createFileSystemProviderError('file is directory', FileSystemProviderErrorCode.FileIsADirectory);
		}

		if (!file.data) {
			file.data = new Uint8Array(0);
		}

		const fd = this.memoryFdCounter++;
		this.fdMemory.set(fd, { file, resource, write, append });
		return Promise.resolve(fd);
	}

	close(fd: number): Promise<void> {
		const fdData = this.fdMemory.get(fd);
		consoleObservableLogger.debug(`close(fd=${fd}): fdData → ${fdData}`);
		if (fdData?.write) {
			consoleObservableLogger.debug(`>>> Entering close(fd=${fd})`);
			// Update file metadata on close
			fdData.file.mtime = Date.now();
			fdData.file.size = fdData.file.data?.byteLength ?? 0;
			consoleObservableLogger.debug(`<<< Exiting close(fd=${fd})`);
			this._fireSoon({ type: FileChangeType.UPDATED, resource: fdData.resource });
		}
		this.fdMemory.delete(fd);
		return Promise.resolve();
	}

	read(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
		const fdData = this.fdMemory.get(fd);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): fdData → ${fdData}`);
		if (!fdData) {
			consoleObservableLogger.debug(`>>> Entering read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
			consoleObservableLogger.debug(`<<< Exiting read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
			throw createFileSystemProviderError(`No file with that descriptor open`, FileSystemProviderErrorCode.Unavailable);
		}

		if (!fdData.file.data) {
			return Promise.resolve(0);
		}

		const toWrite = VSBuffer.wrap(fdData.file.data).slice(pos, pos + length);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): toWrite → ${toWrite}`);
		data.set(toWrite.buffer, offset);
		return Promise.resolve(toWrite.byteLength);
	}

	write(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
		const fdData = this.fdMemory.get(fd);
		consoleObservableLogger.debug(`write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): fdData → ${fdData}`);
		if (!fdData) {
			consoleObservableLogger.debug(`>>> Entering write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
			consoleObservableLogger.debug(`<<< Exiting write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
			throw createFileSystemProviderError(`No file with that descriptor open`, FileSystemProviderErrorCode.Unavailable);
		}

		const toWrite = VSBuffer.wrap(data).slice(offset, offset + length);
		consoleObservableLogger.debug(`write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): toWrite → ${toWrite}`);
		fdData.file.data ??= new Uint8Array(0);

		// In append mode, always write at the end
		const writePos = fdData.append ? fdData.file.data.byteLength : pos;

		// Grow the buffer if needed
		const endPos = writePos + toWrite.byteLength;
		if (endPos > fdData.file.data.byteLength) {
			const newData = new Uint8Array(endPos);
			consoleObservableLogger.debug(`write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): newData → ${newData}`);
			newData.set(fdData.file.data, 0);
			fdData.file.data = newData;
		}

		fdData.file.data.set(toWrite.buffer, writePos);
		return Promise.resolve(toWrite.byteLength);
	}

	// --- manage files/folders

	async rename(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
		if (!opts.overwrite && this._lookup(to, true)) {
			consoleObservableLogger.debug(`>>> Entering rename(from=${from},to=${to},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting rename(from=${from},to=${to},opts=${opts})`);
			throw createFileSystemProviderError('file exists already', FileSystemProviderErrorCode.FileExists);
		}

		const entry = this._lookup(from, false);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): entry → ${entry}`);
		const oldParent = this._lookupParentDirectory(from);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): oldParent → ${oldParent}`);

		const newParent = this._lookupParentDirectory(to);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): newParent → ${newParent}`);
		const newName = resources.basename(to);
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): newName → ${newName}`);

		oldParent.entries.delete(entry.name);
		entry.name = newName;
		consoleObservableLogger.debug(`rename(from=${from},to=${to},opts=${opts}): entry.name → ${entry.name}`);
		newParent.entries.set(newName, entry);

		this._fireSoon(
			{ type: FileChangeType.DELETED, resource: from },
			{ type: FileChangeType.ADDED, resource: to }
		);
	}

	async delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
		const dirname = resources.dirname(resource);
		consoleObservableLogger.debug(`delete(resource=${resource},opts=${opts}): dirname → ${dirname}`);
		const basename = resources.basename(resource);
		consoleObservableLogger.debug(`delete(resource=${resource},opts=${opts}): basename → ${basename}`);
		const parent = this._lookupAsDirectory(dirname, false);
		consoleObservableLogger.debug(`delete(resource=${resource},opts=${opts}): parent → ${parent}`);
		if (parent.entries.delete(basename)) {
			consoleObservableLogger.debug(`>>> Entering delete(resource=${resource},opts=${opts})`);
			parent.mtime = Date.now();
			parent.size -= 1;
			this._fireSoon({ type: FileChangeType.UPDATED, resource: dirname }, { resource, type: FileChangeType.DELETED });
			consoleObservableLogger.debug(`<<< Exiting delete(resource=${resource},opts=${opts})`);
		}
	}

	async mkdir(resource: URI): Promise<void> {
		if (this._lookup(resource, true)) {
			consoleObservableLogger.debug(`>>> Entering mkdir(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting mkdir(resource=${resource})`);
			throw createFileSystemProviderError('file exists already', FileSystemProviderErrorCode.FileExists);
		}

		const basename = resources.basename(resource);
		consoleObservableLogger.debug(`mkdir(resource=${resource}): basename → ${basename}`);
		const dirname = resources.dirname(resource);
		consoleObservableLogger.debug(`mkdir(resource=${resource}): dirname → ${dirname}`);
		const parent = this._lookupAsDirectory(dirname, false);
		consoleObservableLogger.debug(`mkdir(resource=${resource}): parent → ${parent}`);

		const entry = new Directory(basename);
		consoleObservableLogger.debug(`mkdir(resource=${resource}): entry → ${entry}`);
		parent.entries.set(entry.name, entry);
		parent.mtime = Date.now();
		parent.size += 1;
		this._fireSoon({ type: FileChangeType.UPDATED, resource: dirname }, { type: FileChangeType.ADDED, resource });
	}

	// --- lookup

	private _lookup(uri: URI, silent: false): Entry;
	private _lookup(uri: URI, silent: boolean): Entry | undefined;
	private _lookup(uri: URI, silent: boolean): Entry | undefined {
		const parts = uri.path.split('/');
		consoleObservableLogger.debug(`_lookup(uri=${uri},silent=${silent}): parts → ${parts}`);
		let entry: Entry = this.root;
		for (const part of parts) {
			consoleObservableLogger.debug(`>>> Entering _lookup(uri=${uri},silent=${silent})`);
			if (!part) {
				continue;
			}
			let child: Entry | undefined;
			if (entry instanceof Directory) {
				child = entry.entries.get(part);
			}
			if (!child) {
				if (!silent) {
					throw createFileSystemProviderError('file not found', FileSystemProviderErrorCode.FileNotFound);
				} else {
					return undefined;
				}
			}
			entry = child;
			consoleObservableLogger.debug(`_lookup(uri=${uri},silent=${silent}): child → ${child}`);
		}
		return entry;
	}

	private _lookupAsDirectory(uri: URI, silent: boolean): Directory {
		const entry = this._lookup(uri, silent);
		if (entry instanceof Directory) {
			consoleObservableLogger.debug(`>>> Entering _lookupAsDirectory(uri=${uri},silent=${silent})`);
			return entry;
		}
		throw createFileSystemProviderError('file not a directory', FileSystemProviderErrorCode.FileNotADirectory);
	}

	private _lookupAsFile(uri: URI, silent: boolean): File {
		const entry = this._lookup(uri, silent);
		if (entry instanceof File) {
			consoleObservableLogger.debug(`>>> Entering _lookupAsFile(uri=${uri},silent=${silent})`);
			return entry;
		}
		throw createFileSystemProviderError('file is a directory', FileSystemProviderErrorCode.FileIsADirectory);
	}

	private _lookupParentDirectory(uri: URI): Directory {
		consoleObservableLogger.debug(`>>> Entering _lookupParentDirectory(uri=${uri})`);
		const dirname = resources.dirname(uri);
		consoleObservableLogger.debug(`_lookupParentDirectory(uri=${uri}): dirname → ${dirname}`);
		consoleObservableLogger.debug(`<<< Exiting _lookupParentDirectory(uri=${uri})`);
		return this._lookupAsDirectory(dirname, false);
	}

	// --- manage file events

	private readonly _onDidChangeFile = this._register(new Emitter<readonly IFileChange[]>());
	readonly onDidChangeFile: Event<readonly IFileChange[]> = this._onDidChangeFile.event;

	private _bufferedChanges: IFileChange[] = [];
	private _fireSoonHandle?: Timeout;

	watch(resource: URI, opts: IWatchOptions): IDisposable {
		consoleObservableLogger.debug(`>>> Entering watch(resource=${resource},opts=${opts})`);
		// ignore, fires for all changes...
		consoleObservableLogger.debug(`<<< Exiting watch(resource=${resource},opts=${opts})`);
		return Disposable.None;
	}

	private _fireSoon(...changes: IFileChange[]): void {
		this._bufferedChanges.push(...changes);

		if (this._fireSoonHandle) {
			consoleObservableLogger.debug(`>>> Entering _fireSoon(changes=${changes})`);
			consoleObservableLogger.debug(`<<< Exiting _fireSoon(changes=${changes})`);
			clearTimeout(this._fireSoonHandle);
		}

		this._fireSoonHandle = setTimeout(() => {
			this._onDidChangeFile.fire(this._bufferedChanges);
			this._bufferedChanges.length = 0;
		}, 5);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();

		this.fdMemory.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
