consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { IDisposable, toDisposable, DisposableStore, DisposableMap } from '../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { IFileWriteOptions, FileSystemProviderCapabilities, IFileChange, IFileService, IStat, IWatchOptions, FileType, IFileOverwriteOptions, IFileDeleteOptions, IFileOpenOptions, FileOperationError, FileOperationResult, FileSystemProviderErrorCode, IFileSystemProviderWithOpenReadWriteCloseCapability, IFileSystemProviderWithFileReadWriteCapability, IFileSystemProviderWithFileFolderCopyCapability, FilePermission, toFileSystemProviderErrorCode, IFileStatWithPartialMetadata, IFileStat } from '../../../platform/files/common/files.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { ExtHostContext, ExtHostFileSystemShape, IFileChangeDto, MainContext, MainThreadFileSystemShape } from '../common/extHost.protocol.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { IMarkdownString } from '../../../base/common/htmlContent.js';

@extHostNamedCustomer(MainContext.MainThreadFileSystem)
export class MainThreadFileSystem implements MainThreadFileSystemShape {

	private readonly _proxy: ExtHostFileSystemShape;
	private readonly _fileProvider = new DisposableMap<number, RemoteFileSystemProvider>();
	private readonly _disposables = new DisposableStore();

	constructor(
		extHostContext: IExtHostContext,
		@IFileService private readonly _fileService: IFileService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(extHostContext=${extHostContext},_fileService=${_fileService})`);
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostFileSystem);

		const infoProxy = extHostContext.getProxy(ExtHostContext.ExtHostFileSystemInfo);
		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_fileService=${_fileService}): infoProxy → ${infoProxy}`);

		for (const entry of _fileService.listCapabilities()) {
			infoProxy.$acceptProviderInfos(URI.from({ scheme: entry.scheme, path: '/dummy' }), entry.capabilities);
		}
		this._disposables.add(_fileService.onDidChangeFileSystemProviderRegistrations(e => infoProxy.$acceptProviderInfos(URI.from({ scheme: e.scheme, path: '/dummy' }), e.provider?.capabilities ?? null)));
		this._disposables.add(_fileService.onDidChangeFileSystemProviderCapabilities(e => infoProxy.$acceptProviderInfos(URI.from({ scheme: e.scheme, path: '/dummy' }), e.provider.capabilities)));
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		this._fileProvider.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	async $registerFileSystemProvider(handle: number, scheme: string, capabilities: FileSystemProviderCapabilities, readonlyMessage?: IMarkdownString): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $registerFileSystemProvider(handle=${handle},scheme=${scheme},capabilities=${capabilities},readonlyMessage=${readonlyMessage})`);
		this._fileProvider.set(handle, new RemoteFileSystemProvider(this._fileService, scheme, capabilities, readonlyMessage, handle, this._proxy));
		consoleObservableLogger.debug(`<<< Exiting $registerFileSystemProvider(handle=${handle},scheme=${scheme},capabilities=${capabilities},readonlyMessage=${readonlyMessage})`);
	}

	$unregisterProvider(handle: number): void {
		consoleObservableLogger.debug(`>>> Entering $unregisterProvider(handle=${handle})`);
		this._fileProvider.deleteAndDispose(handle);
		consoleObservableLogger.debug(`<<< Exiting $unregisterProvider(handle=${handle})`);
	}

	$onFileSystemChange(handle: number, changes: IFileChangeDto[]): void {
		const fileProvider = this._fileProvider.get(handle);
		consoleObservableLogger.debug(`$onFileSystemChange(handle=${handle},changes=${changes}): fileProvider → ${fileProvider}`);
		if (!fileProvider) {
			consoleObservableLogger.debug(`>>> Entering $onFileSystemChange(handle=${handle},changes=${changes})`);
			throw new Error('Unknown file provider');
		}
		fileProvider.$onFileSystemChange(changes);
		consoleObservableLogger.debug(`<<< Exiting $onFileSystemChange(handle=${handle},changes=${changes})`);
		consoleObservableLogger.debug(`>>> Entering $onFileSystemChange(changes=${changes})`);
		consoleObservableLogger.debug(`<<< Exiting $onFileSystemChange(changes=${changes})`);
	}


	// --- consumer fs, vscode.workspace.fs

	async $stat(uri: UriComponents): Promise<IStat> {
		try {
			const stat = await this._fileService.stat(URI.revive(uri));
			return {
				ctime: stat.ctime,
				mtime: stat.mtime,
				size: stat.size,
				permissions: stat.readonly ? FilePermission.Readonly : undefined,
				type: MainThreadFileSystem._asFileType(stat)
			};
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $stat(uri=${uri})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	async $readdir(uri: UriComponents): Promise<[string, FileType][]> {
		try {
			const stat = await this._fileService.resolve(URI.revive(uri), { resolveMetadata: false });
			if (!stat.isDirectory) {
				consoleObservableLogger.debug(`>>> Entering $readdir(uri=${uri})`);
				const err = new Error(stat.name);
				err.name = FileSystemProviderErrorCode.FileNotADirectory;
				consoleObservableLogger.debug(`$readdir(uri=${uri}): err → ${err}`);
				consoleObservableLogger.debug(`$readdir(uri=${uri}): err.name → ${err.name}`);
				consoleObservableLogger.debug(`<<< Exiting $readdir(uri=${uri})`);
				throw err;
			}
			return !stat.children ? [] : stat.children.map(child => [child.name, MainThreadFileSystem._asFileType(child)] as [string, FileType]);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering readdir(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting readdir(resource=${resource})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	private static _asFileType(stat: IFileStat | IFileStatWithPartialMetadata): FileType {
		let res = 0;
		if (stat.isFile) {
			consoleObservableLogger.debug(`>>> Entering _asFileType(stat=${stat})`);
			consoleObservableLogger.debug(`<<< Exiting _asFileType(stat=${stat})`);
			res += FileType.File;

		} else if (stat.isDirectory) {
			res += FileType.Directory;
		}
		if (stat.isSymbolicLink) {
			res += FileType.SymbolicLink;
		}
		return res;
	}

	async $readFile(uri: UriComponents): Promise<VSBuffer> {
		try {
			const file = await this._fileService.readFile(URI.revive(uri));
			consoleObservableLogger.debug(`$readFile(uri=${uri}): file → ${file}`);
			return file.value;
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $readFile(uri=${uri})`);
			consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting $readFile(uri=${uri})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	async $writeFile(uri: UriComponents, content: VSBuffer): Promise<void> {
		try {
			await this._fileService.writeFile(URI.revive(uri), content);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $writeFile(uri=${uri},content=${content})`);
			consoleObservableLogger.debug(`>>> Entering writeFile(resource=${resource},content=${content},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting writeFile(resource=${resource},content=${content},opts=${opts})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	async $rename(source: UriComponents, target: UriComponents, opts: IFileOverwriteOptions): Promise<void> {
		try {
			await this._fileService.move(URI.revive(source), URI.revive(target), opts.overwrite);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $rename(source=${source},target=${target},opts=${opts})`);
			consoleObservableLogger.debug(`>>> Entering rename(resource=${resource},target=${target},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting rename(resource=${resource},target=${target},opts=${opts})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	async $copy(source: UriComponents, target: UriComponents, opts: IFileOverwriteOptions): Promise<void> {
		try {
			await this._fileService.copy(URI.revive(source), URI.revive(target), opts.overwrite);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $copy(source=${source},target=${target},opts=${opts})`);
			consoleObservableLogger.debug(`>>> Entering copy(resource=${resource},target=${target},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting copy(resource=${resource},target=${target},opts=${opts})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	async $mkdir(uri: UriComponents): Promise<void> {
		try {
			await this._fileService.createFolder(URI.revive(uri));
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $mkdir(uri=${uri})`);
			consoleObservableLogger.debug(`>>> Entering mkdir(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting mkdir(resource=${resource})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	async $delete(uri: UriComponents, opts: IFileDeleteOptions): Promise<void> {
		try {
			return await this._fileService.del(URI.revive(uri), opts);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering $delete(uri=${uri},opts=${opts})`);
			consoleObservableLogger.debug(`>>> Entering delete(resource=${resource},opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting delete(resource=${resource},opts=${opts})`);
			return MainThreadFileSystem._handleError(err);
		}
	}

	private static _handleError(err: unknown): never {
		if (err instanceof FileOperationError) {
			consoleObservableLogger.debug(`>>> Entering _handleError(err=${err})`);
			switch (err.fileOperationResult) {
				case FileOperationResult.FILE_NOT_FOUND:
					err.name = FileSystemProviderErrorCode.FileNotFound;
					consoleObservableLogger.debug(`_handleError(err=${err}): err.name → ${err.name}`);
					break;
				case FileOperationResult.FILE_IS_DIRECTORY:
					err.name = FileSystemProviderErrorCode.FileIsADirectory;
					break;
				case FileOperationResult.FILE_PERMISSION_DENIED:
					err.name = FileSystemProviderErrorCode.NoPermissions;
					break;
				case FileOperationResult.FILE_MOVE_CONFLICT:
					err.name = FileSystemProviderErrorCode.FileExists;
					break;
			consoleObservableLogger.debug(`<<< Exiting _handleError(err=${err})`);
			}
		} else if (err instanceof Error) {
			const code = toFileSystemProviderErrorCode(err);
			consoleObservableLogger.debug(`_handleError(err=${err}): code → ${code}`);
			if (code !== FileSystemProviderErrorCode.Unknown) {
				err.name = code;
			}
		}

		throw err;
	}

	$ensureActivation(scheme: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $ensureActivation(scheme=${scheme})`);
		consoleObservableLogger.debug(`<<< Exiting $ensureActivation(scheme=${scheme})`);
		return this._fileService.activateProvider(scheme);
	}
}

class RemoteFileSystemProvider implements IFileSystemProviderWithFileReadWriteCapability, IFileSystemProviderWithOpenReadWriteCloseCapability, IFileSystemProviderWithFileFolderCopyCapability {

	private readonly _onDidChange = new Emitter<readonly IFileChange[]>();
	private readonly _registration: IDisposable;

	readonly onDidChangeFile: Event<readonly IFileChange[]> = this._onDidChange.event;

	readonly capabilities: FileSystemProviderCapabilities;
	readonly onDidChangeCapabilities: Event<void> = Event.None;

	constructor(
		fileService: IFileService,
		scheme: string,
		capabilities: FileSystemProviderCapabilities,
		public readonly readOnlyMessage: IMarkdownString | undefined,
		private readonly _handle: number,
		private readonly _proxy: ExtHostFileSystemShape
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(fileService=${fileService},scheme=${scheme},capabilities=${capabilities},readOnlyMessage=${readOnlyMessage},_handle=${_handle},_proxy=${_proxy})`);
		this.capabilities = capabilities;
		this._registration = fileService.registerProvider(scheme, this);
	}

	dispose(): void {
		this._registration.dispose();
		this._onDidChange.dispose();
	}

	watch(resource: URI, opts: IWatchOptions) {
		consoleObservableLogger.debug(`>>> Entering watch(resource=${resource},opts=${opts})`);
		const session = Math.random();
		this._proxy.$watch(this._handle, session, resource, opts);
		consoleObservableLogger.debug(`watch(resource=${resource},opts=${opts}): session → ${session}`);
		consoleObservableLogger.debug(`<<< Exiting watch(resource=${resource},opts=${opts})`);
		return toDisposable(() => {
			this._proxy.$unwatch(this._handle, session);
		});
	}

	$onFileSystemChange(changes: IFileChangeDto[]): void {
		this._onDidChange.fire(changes.map(RemoteFileSystemProvider._createFileChange));
	}

	private static _createFileChange(dto: IFileChangeDto): IFileChange {
		consoleObservableLogger.debug(`>>> Entering _createFileChange(dto=${dto})`);
		consoleObservableLogger.debug(`<<< Exiting _createFileChange(dto=${dto})`);
		return { resource: URI.revive(dto.resource), type: dto.type };
	}

	// --- forwarding calls

	async stat(resource: URI): Promise<IStat> {
		try {
			consoleObservableLogger.debug(`>>> Entering stat(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting stat(resource=${resource})`);
			return await this._proxy.$stat(this._handle, resource);
		} catch (err) {
			throw err;
		}
	}

	async readFile(resource: URI): Promise<Uint8Array> {
		const buffer = await this._proxy.$readFile(this._handle, resource);
		return buffer.buffer;
	}

	writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
		return this._proxy.$writeFile(this._handle, resource, VSBuffer.wrap(content), opts);
	}

	delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
		return this._proxy.$delete(this._handle, resource, opts);
	}

	mkdir(resource: URI): Promise<void> {
		return this._proxy.$mkdir(this._handle, resource);
	}

	readdir(resource: URI): Promise<[string, FileType][]> {
		return this._proxy.$readdir(this._handle, resource);
	}

	rename(resource: URI, target: URI, opts: IFileOverwriteOptions): Promise<void> {
		return this._proxy.$rename(this._handle, resource, target, opts);
	}

	copy(resource: URI, target: URI, opts: IFileOverwriteOptions): Promise<void> {
		return this._proxy.$copy(this._handle, resource, target, opts);
	}

	open(resource: URI, opts: IFileOpenOptions): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering open(resource=${resource},opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting open(resource=${resource},opts=${opts})`);
		return this._proxy.$open(this._handle, resource, opts);
	}

	close(fd: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering close(fd=${fd})`);
		consoleObservableLogger.debug(`<<< Exiting close(fd=${fd})`);
		return this._proxy.$close(this._handle, fd);
	}

	async read(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		const readData = await this._proxy.$read(this._handle, fd, pos, length);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length}): readData → ${readData}`);
		data.set(readData.buffer, offset);
		consoleObservableLogger.debug(`<<< Exiting read(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		return readData.byteLength;
	}

	write(fd: number, pos: number, data: Uint8Array, offset: number, length: number): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		return this._proxy.$write(this._handle, fd, pos, VSBuffer.wrap(data).slice(offset, offset + length));
	}
}
