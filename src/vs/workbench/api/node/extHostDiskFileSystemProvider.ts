/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { IExtHostConsumerFileSystem } from '../common/extHostFileSystemConsumer.js';
import { Schemas } from '../../../base/common/network.js';
import { ILogService } from '../../../platform/log/common/log.js';
import { DiskFileSystemProvider } from '../../../platform/files/node/diskFileSystemProvider.js';
import { FilePermission } from '../../../platform/files/common/files.js';
import { isLinux } from '../../../base/common/platform.js';

export class ExtHostDiskFileSystemProvider {

	constructor(
		@IExtHostConsumerFileSystem extHostConsumerFileSystem: IExtHostConsumerFileSystem,
		@ILogService logService: ILogService
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(extHostConsumerFileSystem=${extHostConsumerFileSystem},logService=${logService})`);

		// Register disk file system provider so that certain
		// file operations can execute fast within the extension
		// host without roundtripping.
		consoleObservableLogger.debug(`>>> Entering constructor(logService=${logService})`);
		extHostConsumerFileSystem.addFileSystemProvider(Schemas.file, new DiskFileSystemProviderAdapter(logService), { isCaseSensitive: isLinux });
	}
}

class DiskFileSystemProviderAdapter implements vscode.FileSystemProvider {

	private readonly impl: DiskFileSystemProvider;

	constructor(logService: ILogService) {
		this.impl = new DiskFileSystemProvider(logService);
	}

	async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
		consoleObservableLogger.debug(`>>> Entering stat(uri=${uri})`);
		const stat = await this.impl.stat(uri);

		consoleObservableLogger.debug(`<<< Exiting stat(uri=${uri})`);
		return {
			type: stat.type,
			ctime: stat.ctime,
			mtime: stat.mtime,
			size: stat.size,
			permissions: stat.permissions === FilePermission.Readonly ? 1 : undefined
		};
	}

	readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
		consoleObservableLogger.debug(`>>> Entering readDirectory(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting readDirectory(uri=${uri})`);
		return this.impl.readdir(uri);
	}

	createDirectory(uri: vscode.Uri): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering createDirectory(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting createDirectory(uri=${uri})`);
		return this.impl.mkdir(uri);
	}

	readFile(uri: vscode.Uri): Promise<Uint8Array> {
		consoleObservableLogger.debug(`>>> Entering readFile(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting readFile(uri=${uri})`);
		return this.impl.readFile(uri);
	}

	writeFile(uri: vscode.Uri, content: Uint8Array, options: { readonly create: boolean; readonly overwrite: boolean }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeFile(uri=${uri},content=${content},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting writeFile(uri=${uri},content=${content},options=${options})`);
		return this.impl.writeFile(uri, content, { ...options, unlock: false, atomic: false });
	}

	delete(uri: vscode.Uri, options: { readonly recursive: boolean }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(uri=${uri},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting delete(uri=${uri},options=${options})`);
		return this.impl.delete(uri, { ...options, useTrash: false, atomic: false });
	}

	rename(oldUri: vscode.Uri, newUri: vscode.Uri, options: { readonly overwrite: boolean }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering rename(oldUri=${oldUri},newUri=${newUri},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting rename(oldUri=${oldUri},newUri=${newUri},options=${options})`);
		return this.impl.rename(oldUri, newUri, options);
	}

	copy(source: vscode.Uri, destination: vscode.Uri, options: { readonly overwrite: boolean }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copy(source=${source},destination=${destination},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting copy(source=${source},destination=${destination},options=${options})`);
		return this.impl.copy(source, destination, options);
	}

	// --- Not Implemented ---

	get onDidChangeFile(): never { throw new Error('Method not implemented.'); }
	watch(uri: vscode.Uri, options: { readonly recursive: boolean; readonly excludes: readonly string[] }): vscode.Disposable { throw new Error('Method not implemented.'); }
}
