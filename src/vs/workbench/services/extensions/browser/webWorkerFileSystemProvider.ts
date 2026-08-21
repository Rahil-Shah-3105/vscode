consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileSystemProviderCapabilities, IStat, FileType, IFileDeleteOptions, IFileOverwriteOptions, IFileWriteOptions, FileSystemProviderErrorCode, IFileSystemProviderWithFileReadWriteCapability, createFileSystemProviderError } from '../../../../platform/files/common/files.js';
import { Event } from '../../../../base/common/event.js';
import { IDisposable, Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { NotSupportedError } from '../../../../base/common/errors.js';

export class FetchFileSystemProvider implements IFileSystemProviderWithFileReadWriteCapability {

	readonly capabilities = FileSystemProviderCapabilities.Readonly + FileSystemProviderCapabilities.FileReadWrite + FileSystemProviderCapabilities.PathCaseSensitive;
	readonly onDidChangeCapabilities = Event.None;
	readonly onDidChangeFile = Event.None;

	// working implementations
	async readFile(resource: URI): Promise<Uint8Array> {
		try {
			const res = await fetch(resource.toString(true));
			consoleObservableLogger.debug(`readFile(resource=${resource}): res → ${res}`);
			consoleObservableLogger.info(`readFile(resource=${resource}): API call took ${Date.now() - _start} ms`);
			if (res.status === 200) {
				consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`); const _start = Date.now();
				consoleObservableLogger.error(`Exception in readFile(resource=${resource}): ${(err as Error).message}`, err);
				consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
				return new Uint8Array(await res.arrayBuffer());
			}
			throw createFileSystemProviderError(res.statusText, FileSystemProviderErrorCode.Unknown);
		} catch (err) {
			throw createFileSystemProviderError(err, FileSystemProviderErrorCode.Unknown);
		}
	}

	// fake implementations
	async stat(_resource: URI): Promise<IStat> {
		consoleObservableLogger.debug(`>>> Entering stat(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting stat(_resource=${_resource})`);
		return {
			type: FileType.File,
			size: 0,
			mtime: 0,
			ctime: 0
		};
	}

	watch(): IDisposable {
		consoleObservableLogger.debug('>>> Entering watch()');
		consoleObservableLogger.debug('<<< Exiting watch()');
		return Disposable.None;
	}

	// error implementations
	writeFile(_resource: URI, _content: Uint8Array, _opts: IFileWriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeFile(_resource=${_resource},_content=${_content},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting writeFile(_resource=${_resource},_content=${_content},_opts=${_opts})`);
		throw new NotSupportedError();
	}
	readdir(_resource: URI): Promise<[string, FileType][]> {
		consoleObservableLogger.debug(`>>> Entering readdir(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting readdir(_resource=${_resource})`);
		throw new NotSupportedError();
	}
	mkdir(_resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering mkdir(_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting mkdir(_resource=${_resource})`);
		throw new NotSupportedError();
	}
	delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(_resource=${_resource},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting delete(_resource=${_resource},_opts=${_opts})`);
		throw new NotSupportedError();
	}
	rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering rename(_from=${_from},_to=${_to},_opts=${_opts})`);
		consoleObservableLogger.debug(`<<< Exiting rename(_from=${_from},_to=${_to},_opts=${_opts})`);
		throw new NotSupportedError();
	}
}
