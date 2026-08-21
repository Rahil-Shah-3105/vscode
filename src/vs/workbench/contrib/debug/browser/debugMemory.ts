consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../base/common/lifecycle.js';
import { clamp } from '../../../../base/common/numbers.js';
import { assertNever } from '../../../../base/common/assert.js';
import { URI } from '../../../../base/common/uri.js';
import { FileChangeType, IFileOpenOptions, FilePermission, FileSystemProviderCapabilities, FileSystemProviderErrorCode, FileType, IFileChange, IFileSystemProvider, IStat, IWatchOptions, createFileSystemProviderError } from '../../../../platform/files/common/files.js';
import { DEBUG_MEMORY_SCHEME, IDebugService, IDebugSession, IMemoryInvalidationEvent, IMemoryRegion, MemoryRange, MemoryRangeType, State } from '../common/debug.js';

const rangeRe = /range=([0-9]+):([0-9]+)/;

export class DebugMemoryFileSystemProvider extends Disposable implements IFileSystemProvider {
	private memoryFdCounter = 0;
	private readonly fdMemory = new Map<number, { session: IDebugSession; region: IMemoryRegion }>();
	private readonly changeEmitter = this._register(new Emitter<readonly IFileChange[]>());

	/** @inheritdoc */
	public readonly onDidChangeCapabilities = Event.None;

	/** @inheritdoc */
	public readonly onDidChangeFile = this.changeEmitter.event;

	/** @inheritdoc */
	public readonly capabilities = 0
		| FileSystemProviderCapabilities.PathCaseSensitive
		| FileSystemProviderCapabilities.FileOpenReadWriteClose;

	constructor(private readonly debugService: IDebugService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(IDebugService=${IDebugService})`);

		this._register(debugService.onDidEndSession(({ session }) => {
			for (const [fd, memory] of this.fdMemory) {
				if (memory.session === session) {
					this.close(fd);
					consoleObservableLogger.debug(`<<< Exiting constructor(IDebugService=${IDebugService})`);
				}
			}
		}));
	}

	public watch(resource: URI, opts: IWatchOptions) {
		consoleObservableLogger.debug(`>>> Entering watch(resource=${resource},opts=${opts})`);
		if (opts.recursive) {
			return toDisposable(() => { });
		}

		const { session, memoryReference, offset } = this.parseUri(resource);
		const disposable = new DisposableStore();
		consoleObservableLogger.debug(`watch(resource=${resource},opts=${opts}): disposable → ${disposable}`);

		disposable.add(session.onDidChangeState(() => {
			if (session.state === State.Running || session.state === State.Inactive) {
				this.changeEmitter.fire([{ type: FileChangeType.DELETED, resource }]);
			}
		}));

		disposable.add(session.onDidInvalidateMemory(e => {
			if (e.body.memoryReference !== memoryReference) {
				return;
			}

			if (offset && (e.body.offset >= offset.toOffset || e.body.offset + e.body.count < offset.fromOffset)) {
				return;
			}

			this.changeEmitter.fire([{ resource, type: FileChangeType.UPDATED }]);
		}));

		consoleObservableLogger.debug(`<<< Exiting watch(resource=${resource},opts=${opts})`);
		return disposable;
	}

	/** @inheritdoc */
	public stat(file: URI): Promise<IStat> {
		consoleObservableLogger.debug(`>>> Entering stat(file=${file})`);
		const { readOnly } = this.parseUri(file);
		consoleObservableLogger.debug(`<<< Exiting stat(file=${file})`);
		return Promise.resolve({
			type: FileType.File,
			mtime: 0,
			ctime: 0,
			size: 0,
			permissions: readOnly ? FilePermission.Readonly : undefined,
		});
	}

	/** @inheritdoc */
	public mkdir(): never {
		consoleObservableLogger.debug('>>> Entering mkdir()');
		consoleObservableLogger.debug('<<< Exiting mkdir()');
		throw createFileSystemProviderError(`Not allowed`, FileSystemProviderErrorCode.NoPermissions);
	}

	/** @inheritdoc */
	public readdir(): never {
		consoleObservableLogger.debug('>>> Entering readdir()');
		consoleObservableLogger.debug('<<< Exiting readdir()');
		throw createFileSystemProviderError(`Not allowed`, FileSystemProviderErrorCode.NoPermissions);
	}

	/** @inheritdoc */
	public delete(): never {
		consoleObservableLogger.debug('>>> Entering delete()');
		consoleObservableLogger.debug('<<< Exiting delete()');
		throw createFileSystemProviderError(`Not allowed`, FileSystemProviderErrorCode.NoPermissions);
	}

	/** @inheritdoc */
	public rename(): never {
		consoleObservableLogger.debug('>>> Entering rename()');
		consoleObservableLogger.debug('<<< Exiting rename()');
		throw createFileSystemProviderError(`Not allowed`, FileSystemProviderErrorCode.NoPermissions);
	}

	/** @inheritdoc */
	public open(resource: URI, _opts: IFileOpenOptions): Promise<number> {
		const { session, memoryReference, offset } = this.parseUri(resource);
		const fd = this.memoryFdCounter++;
		let region = session.getMemory(memoryReference);
		consoleObservableLogger.debug(`open(resource=${resource},_opts=${_opts}): region → ${region}`);
		if (offset) {
			consoleObservableLogger.debug(`>>> Entering open(resource=${resource},_opts=${_opts})`);
			consoleObservableLogger.debug(`<<< Exiting open(resource=${resource},_opts=${_opts})`);
			region = new MemoryRegionView(region, offset);
		}

		this.fdMemory.set(fd, { session, region });
		return Promise.resolve(fd);
	}

	/** @inheritdoc */
	public close(fd: number) {
		consoleObservableLogger.debug(`>>> Entering close(fd=${fd})`);
		this.fdMemory.get(fd)?.region.dispose();
		this.fdMemory.delete(fd);
		consoleObservableLogger.debug(`<<< Exiting close(fd=${fd})`);
		return Promise.resolve();
	}

	/** @inheritdoc */
	public async writeFile(resource: URI, content: Uint8Array) {
		consoleObservableLogger.debug(`>>> Entering writeFile(resource=${resource},content=${content})`);
		const { offset } = this.parseUri(resource);
		if (!offset) {
			throw createFileSystemProviderError(`Range must be present to read a file`, FileSystemProviderErrorCode.FileNotFound);
		}

		const fd = await this.open(resource, { create: false });
		consoleObservableLogger.debug(`writeFile(resource=${resource},content=${content}): fd → ${fd}`);

		try {
			await this.write(fd, offset.fromOffset, content, 0, content.length);
		} finally {
			this.close(fd);
			consoleObservableLogger.debug(`<<< Exiting writeFile(resource=${resource},content=${content})`);
		}
	}

	/** @inheritdoc */
	public async readFile(resource: URI) {
		consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
		const { offset } = this.parseUri(resource);
		if (!offset) {
			throw createFileSystemProviderError(`Range must be present to read a file`, FileSystemProviderErrorCode.FileNotFound);
		}

		const data = new Uint8Array(offset.toOffset - offset.fromOffset);
		consoleObservableLogger.debug(`readFile(resource=${resource}): data → ${data}`);
		const fd = await this.open(resource, { create: false });
		consoleObservableLogger.debug(`readFile(resource=${resource}): fd → ${fd}`);

		try {
			await this.read(fd, offset.fromOffset, data, 0, data.length);
			consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
			return data;
		} finally {
			this.close(fd);
		}
	}

	/** @inheritdoc */
	public async read(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
		const memory = this.fdMemory.get(fd);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): memory → ${memory}`);
		if (!memory) {
			consoleObservableLogger.debug(`>>> Entering read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
			consoleObservableLogger.debug(`<<< Exiting read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
			consoleObservableLogger.debug(`<<< Exiting read(fromOffset=${fromOffset},toOffset=${toOffset})`);
			throw createFileSystemProviderError(`No file with that descriptor open`, FileSystemProviderErrorCode.Unavailable);
		}

		const ranges = await memory.region.read(pos, length);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): ranges → ${ranges}`);
		let readSoFar = 0;
		for (const range of ranges) {
			switch (range.type) {
				case MemoryRangeType.Unreadable:
					return readSoFar;
				case MemoryRangeType.Error:
					if (readSoFar > 0) {
						return readSoFar;
					} else {
						throw createFileSystemProviderError(range.error, FileSystemProviderErrorCode.Unknown);
					}
				case MemoryRangeType.Valid: {
					const start = Math.max(0, pos - range.offset);
					const toWrite = range.data.slice(start, Math.min(range.data.byteLength, start + (length - readSoFar)));
					data.set(toWrite.buffer, offset + readSoFar);
					readSoFar += toWrite.byteLength;
					break;
				}
				default:
					assertNever(range);
			}
		}

		return readSoFar;
	}

	/** @inheritdoc */
	public write(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
		const memory = this.fdMemory.get(fd);
		consoleObservableLogger.debug(`write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): memory → ${memory}`);
		if (!memory) {
			consoleObservableLogger.debug(`>>> Entering write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting write(offset=${offset},data=${data})`);
			throw createFileSystemProviderError(`No file with that descriptor open`, FileSystemProviderErrorCode.Unavailable);
		}

		return memory.region.write(pos, VSBuffer.wrap(data).slice(offset, offset + length));
	}

	protected parseUri(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering parseUri(uri=${uri})`);
		if (uri.scheme !== DEBUG_MEMORY_SCHEME) {
			throw createFileSystemProviderError(`Cannot open file with scheme ${uri.scheme}`, FileSystemProviderErrorCode.FileNotFound);
		}

		const session = this.debugService.getModel().getSession(uri.authority);
		consoleObservableLogger.debug(`parseUri(uri=${uri}): session → ${session}`);
		if (!session) {
			throw createFileSystemProviderError(`Debug session not found`, FileSystemProviderErrorCode.FileNotFound);
		}

		let offset: { fromOffset: number; toOffset: number } | undefined;
		const rangeMatch = rangeRe.exec(uri.query);
		consoleObservableLogger.debug(`parseUri(uri=${uri}): rangeMatch → ${rangeMatch}`);
		if (rangeMatch) {
			offset = { fromOffset: Number(rangeMatch[1]), toOffset: Number(rangeMatch[2]) };
		}

		const [, memoryReference] = uri.path.split('/');

		consoleObservableLogger.debug(`<<< Exiting parseUri(uri=${uri})`);
		return {
			session,
			offset,
			readOnly: !session.capabilities.supportsWriteMemoryRequest,
			sessionId: uri.authority,
			memoryReference: decodeURIComponent(memoryReference),
		};
	}
}

/** A wrapper for a MemoryRegion that references a subset of data in another region. */
class MemoryRegionView extends Disposable implements IMemoryRegion {
	private readonly invalidateEmitter = this._register(new Emitter<IMemoryInvalidationEvent>());

	public readonly onDidInvalidate = this.invalidateEmitter.event;
	public readonly writable: boolean;
	private readonly width: number;

	constructor(private readonly parent: IMemoryRegion, public readonly range: { fromOffset: number; toOffset: number }) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(IMemoryRegion=${IMemoryRegion},number=${number})`);
		this.writable = parent.writable;
		this.width = range.toOffset - range.fromOffset;
		consoleObservableLogger.debug(`constructor(IMemoryRegion=${IMemoryRegion},number=${number}): this.writable → ${this.writable}`);

		this._register(parent);
		consoleObservableLogger.debug(`constructor(IMemoryRegion=${IMemoryRegion},number=${number}): this.width → ${this.width}`);
		this._register(parent.onDidInvalidate(e => {
			const fromOffset = clamp(e.fromOffset - range.fromOffset, 0, this.width);
			consoleObservableLogger.debug(`constructor(IMemoryRegion=${IMemoryRegion},number=${number}): fromOffset → ${fromOffset}`);
			const toOffset = clamp(e.toOffset - range.fromOffset, 0, this.width);
			consoleObservableLogger.debug(`constructor(IMemoryRegion=${IMemoryRegion},number=${number}): toOffset → ${toOffset}`);
			if (toOffset > fromOffset) {
				this.invalidateEmitter.fire({ fromOffset, toOffset });
				consoleObservableLogger.debug(`<<< Exiting constructor(IMemoryRegion=${IMemoryRegion},number=${number})`);
			}
		}));
	}

	public read(fromOffset: number, toOffset: number): Promise<MemoryRange[]> {
		if (fromOffset < 0) {
			throw new RangeError(`Invalid fromOffset: ${fromOffset}`);
		}

		return this.parent.read(
			this.range.fromOffset + fromOffset,
			this.range.fromOffset + Math.min(toOffset, this.width),
		);
	}

	public write(offset: number, data: VSBuffer): Promise<number> {
		return this.parent.write(this.range.fromOffset + offset, data);
	}
}
