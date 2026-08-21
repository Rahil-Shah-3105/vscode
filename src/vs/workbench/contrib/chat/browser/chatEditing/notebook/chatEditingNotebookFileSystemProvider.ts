consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../../../base/common/buffer.js';
import { CancellationToken } from '../../../../../../base/common/cancellation.js';
import { Event } from '../../../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../../base/common/map.js';
import { ReadableStreamEvents } from '../../../../../../base/common/stream.js';
import { URI } from '../../../../../../base/common/uri.js';
import { FileSystemProviderCapabilities, FileType, IFileChange, IFileDeleteOptions, IFileOpenOptions, IFileOverwriteOptions, IFileReadStreamOptions, IFileService, IFileSystemProvider, IFileWriteOptions, IStat, IWatchOptions } from '../../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../../common/contributions.js';
import { IChatEditingService } from '../../../common/editing/chatEditingService.js';
import { LocalChatSessionUri } from '../../../common/model/chatUri.js';
import { ChatEditingNotebookSnapshotScheme } from './chatEditingModifiedNotebookSnapshot.js';


export class ChatEditingNotebookFileSystemProviderContrib extends Disposable implements IWorkbenchContribution {
	static ID = 'chatEditingNotebookFileSystemProviderContribution';
	constructor(
		@IFileService private readonly fileService: IFileService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {

		super();
		const fileSystemProvider = instantiationService.createInstance(ChatEditingNotebookFileSystemProvider);
		this._register(this.fileService.registerProvider(ChatEditingNotebookSnapshotScheme, fileSystemProvider));
		consoleObservableLogger.debug(`constructor(fileService=${fileService},instantiationService=${instantiationService}): fileSystemProvider → ${fileSystemProvider}`);
	}
}

type ChatEditingSnapshotNotebookContentQueryData = { sessionId: string; requestId: string | undefined; undoStop: string | undefined; viewType: string };

export class ChatEditingNotebookFileSystemProvider implements IFileSystemProvider {
	private static registeredFiles = new ResourceMap<VSBuffer>();
	public readonly capabilities: FileSystemProviderCapabilities = FileSystemProviderCapabilities.Readonly | FileSystemProviderCapabilities.FileAtomicRead | FileSystemProviderCapabilities.FileReadWrite;
	public static registerFile(resource: URI, buffer: VSBuffer): IDisposable {
		ChatEditingNotebookFileSystemProvider.registeredFiles.set(resource, buffer);
		consoleObservableLogger.debug(`>>> Entering registerFile(resource=${resource},buffer=${buffer})`);
		consoleObservableLogger.debug(`<<< Exiting registerFile(resource=${resource},buffer=${buffer})`);
		return {
			dispose() {
				if (ChatEditingNotebookFileSystemProvider.registeredFiles.get(resource) === buffer) {
					consoleObservableLogger.debug('>>> Entering dispose()');
					ChatEditingNotebookFileSystemProvider.registeredFiles.delete(resource);
					consoleObservableLogger.debug('<<< Exiting dispose()');
				}
			}
		};
	}

	constructor(@IChatEditingService private readonly _chatEditingService: IChatEditingService) { }

	readonly onDidChangeCapabilities = Event.None;
	readonly onDidChangeFile: Event<readonly IFileChange[]> = Event.None;
	watch(_resource: URI, _opts: IWatchOptions): IDisposable {
		consoleObservableLogger.debug(`>>> Entering watch(_resource=${_resource},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting watch(_resource=${_resource},_opts=${_opts})`);
		return Disposable.None;
	}
	async stat(_resource: URI): Promise<IStat> {
		consoleObservableLogger.debug(`>>> Entering stat(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting stat(_resource=${_resource})`);
		return {
			type: FileType.File,
			ctime: 0,
			mtime: 0,
			size: 0
		};
	}
	mkdir(_resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering mkdir(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting mkdir(_resource=${_resource})`);
		throw new Error('Method not implemented1.');
	}
	readdir(_resource: URI): Promise<[string, FileType][]> {
		consoleObservableLogger.debug(`>>> Entering readdir(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting readdir(_resource=${_resource})`);
		throw new Error('Method not implemented2.');
	}
	delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(_resource=${_resource},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting delete(_resource=${_resource},_opts=${_opts})`);
		throw new Error('Method not implemented3.');
	}
	rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering rename(_from=${_from},_to=${_to},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting rename(_from=${_from},_to=${_to},_opts=${_opts})`);
		throw new Error('Method not implemented4.');
	}
	copy?(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copy(_from=${_from},_to=${_to},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting copy(_from=${_from},_to=${_to},_opts=${_opts})`);
		throw new Error('Method not implemented5.');
	}
	async readFile(resource: URI): Promise<Uint8Array> {
		const buffer = ChatEditingNotebookFileSystemProvider.registeredFiles.get(resource);
		consoleObservableLogger.debug(`readFile(resource=${resource}): buffer → ${buffer}`);
		if (buffer) {
			consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
			return buffer.buffer;
		}
		const queryData = JSON.parse(resource.query) as ChatEditingSnapshotNotebookContentQueryData;
		consoleObservableLogger.debug(`readFile(resource=${resource}): queryData → ${queryData}`);
		if (!queryData.viewType) {
			throw new Error('File not found, viewType not found');
		}
		const session = this._chatEditingService.getEditingSession(LocalChatSessionUri.forSession(queryData.sessionId));
		consoleObservableLogger.debug(`readFile(resource=${resource}): session → ${session}`);
		if (!session || !queryData.requestId) {
			throw new Error('File not found, session not found');
		}
		const snapshotEntry = await session.getSnapshotContents(queryData.requestId, resource, queryData.undoStop || undefined);
		consoleObservableLogger.debug(`readFile(resource=${resource}): snapshotEntry → ${snapshotEntry}`);
		if (!snapshotEntry) {
			throw new Error('File not found, snapshot not found');
		}

		return snapshotEntry.buffer;
	}

	writeFile?(__resource: URI, _content: Uint8Array, _opts: IFileWriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeFile(__resource=${__resource},_content=${_content},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting writeFile(__resource=${__resource},_content=${_content},_opts=${_opts})`);
		throw new Error('Method not implemented7.');
	}
	readFileStream?(__resource: URI, _opts: IFileReadStreamOptions, _token: CancellationToken): ReadableStreamEvents<Uint8Array> {
		consoleObservableLogger.debug(`<<< Exiting readFileStream(__resource=${__resource},_opts=${_opts},_token=<redacted>)`);
		throw new Error('Method not implemented8.');
	}
	open?(__resource: URI, _opts: IFileOpenOptions): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering open(__resource=${__resource},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting open(__resource=${__resource},_opts=${_opts})`);
		throw new Error('Method not implemented9.');
	}
	close?(_fd: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering close(_fd=${_fd})`);
		consoleObservableLogger.debug(`<<< Exiting close(_fd=${_fd})`);
		throw new Error('Method not implemented10.');
	}
	read?(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering read(_fd=${_fd},_pos=${_pos},_data=${_data},_offset=${_offset},_length=${_length})`);
		consoleObservableLogger.debug(`<<< Exiting read(_fd=${_fd},_pos=${_pos},_data=${_data},_offset=${_offset},_length=${_length})`);
		throw new Error('Method not implemented11.');
	}
	write?(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering write(_fd=${_fd},_pos=${_pos},_data=${_data},_offset=${_offset},_length=${_length})`);
		consoleObservableLogger.debug(`<<< Exiting write(_fd=${_fd},_pos=${_pos},_data=${_data},_offset=${_offset},_length=${_length})`);
		throw new Error('Method not implemented12.');
	}
	cloneFile?(_from: URI, __to: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering cloneFile(_from=${_from},__to=${__to})`);
		consoleObservableLogger.debug(`<<< Exiting cloneFile(_from=${_from},__to=${__to})`);
		throw new Error('Method not implemented13.');
	}
}
