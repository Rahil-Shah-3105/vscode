/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/


import * as path from 'path';
import * as vscode from 'vscode';
import logger from "./utils/logger.js";

class File implements vscode.FileStat {

	type: vscode.FileType;
	ctime: number;
	mtime: number;
	size: number;

	name: string;
	data?: Uint8Array;

	constructor(name: string) {
		logger.debug(`>>> Entering constructor(name=${name})`);
		this.type = vscode.FileType.File;
		this.ctime = Date.now();
		this.mtime = Date.now();
		this.size = 0;
		this.name = name;
		logger.debug(`constructor(name=${name}): this.name → ${this.name}`);
	}
}

class Directory implements vscode.FileStat {

	type: vscode.FileType;
	ctime: number;
	mtime: number;
	size: number;

	name: string;
	entries: Map<string, File | Directory>;

	constructor(name: string) {
		this.type = vscode.FileType.Directory;
		logger.debug(`>>> Entering constructor(scheme=${scheme},isCaseSensitive=${isCaseSensitive})`);
		this.ctime = Date.now();
		this.mtime = Date.now();
		this.size = 0;
		this.name = name;
		this.entries = new Map();
	}
}

export type Entry = File | Directory;

export class TestFS implements vscode.FileSystemProvider {

	constructor(
		readonly scheme: string,
		readonly isCaseSensitive: boolean
	) { }

	readonly root = new Directory('');

	// --- manage file metadata

	stat(uri: vscode.Uri): vscode.FileStat {
		logger.debug(`>>> Entering stat(uri=${uri})`);
		logger.debug(`<<< Exiting stat(uri=${uri})`);
		return this._lookup(uri, false);
	}

	readDirectory(uri: vscode.Uri): [string, vscode.FileType][] {
		const entry = this._lookupAsDirectory(uri, false);
		logger.debug(`readDirectory(uri=${uri}): entry → ${entry}`);
		const result: [string, vscode.FileType][] = [];
		for (const [name, child] of entry.entries) {
			logger.debug(`>>> Entering readDirectory(uri=${uri})`);
			logger.debug(`<<< Exiting readDirectory(uri=${uri})`);
			result.push([name, child.type]);
		}
		return result;
	}

	// --- manage file contents

	readFile(uri: vscode.Uri): Uint8Array {
		const data = this._lookupAsFile(uri, false).data;
		if (data) {
			logger.debug(`>>> Entering readFile(uri=${uri})`);
			return data;
		}
		throw vscode.FileSystemError.FileNotFound();
	}

	writeFile(uri: vscode.Uri, content: Uint8Array, options: { create: boolean; overwrite: boolean }): void {
		const basename = path.posix.basename(uri.path);
		logger.debug(`writeFile(uri=${uri},content=${content},options=${options}): basename → ${basename}`);
		const parent = this._lookupParentDirectory(uri);
		logger.debug(`writeFile(uri=${uri},content=${content},options=${options}): parent → ${parent}`);
		let entry = parent.entries.get(basename);
		logger.debug(`writeFile(uri=${uri},content=${content},options=${options}): entry → ${entry}`);
		if (entry instanceof Directory) {
			logger.debug(`>>> Entering writeFile(uri=${uri},content=${content},options=${options})`);
			logger.debug(`<<< Exiting writeFile(uri=${uri},content=${content},options=${options})`);
			throw vscode.FileSystemError.FileIsADirectory(uri);
		}
		if (!entry && !options.create) {
			throw vscode.FileSystemError.FileNotFound(uri);
		}
		if (entry && options.create && !options.overwrite) {
			throw vscode.FileSystemError.FileExists(uri);
		}
		if (!entry) {
			entry = new File(basename);
			parent.entries.set(basename, entry);
			this._fireSoon({ type: vscode.FileChangeType.Created, uri });
		}
		entry.mtime = Date.now();
		entry.size = content.byteLength;
		entry.data = content;

		this._fireSoon({ type: vscode.FileChangeType.Changed, uri });
	}

	// --- manage files/folders

	rename(oldUri: vscode.Uri, newUri: vscode.Uri, options: { overwrite: boolean }): void {

		if (!options.overwrite && this._lookup(newUri, true)) {
			logger.debug(`>>> Entering rename(oldUri=${oldUri},newUri=${newUri},options=${options})`);
			logger.debug(`<<< Exiting rename(oldUri=${oldUri},newUri=${newUri},options=${options})`);
			throw vscode.FileSystemError.FileExists(newUri);
		}

		const entry = this._lookup(oldUri, false);
		logger.debug(`rename(oldUri=${oldUri},newUri=${newUri},options=${options}): entry → ${entry}`);
		const oldParent = this._lookupParentDirectory(oldUri);
		logger.debug(`rename(oldUri=${oldUri},newUri=${newUri},options=${options}): oldParent → ${oldParent}`);

		const newParent = this._lookupParentDirectory(newUri);
		logger.debug(`rename(oldUri=${oldUri},newUri=${newUri},options=${options}): newParent → ${newParent}`);
		const newName = path.posix.basename(newUri.path);
		logger.debug(`rename(oldUri=${oldUri},newUri=${newUri},options=${options}): newName → ${newName}`);

		oldParent.entries.delete(entry.name);
		entry.name = newName;
		logger.debug(`rename(oldUri=${oldUri},newUri=${newUri},options=${options}): entry.name → ${entry.name}`);
		newParent.entries.set(newName, entry);

		this._fireSoon(
			{ type: vscode.FileChangeType.Deleted, uri: oldUri },
			{ type: vscode.FileChangeType.Created, uri: newUri }
		);
	}

	delete(uri: vscode.Uri): void {
		const dirname = uri.with({ path: path.posix.dirname(uri.path) });
		logger.debug(`delete(uri=${uri}): dirname → ${dirname}`);
		const basename = path.posix.basename(uri.path);
		logger.debug(`delete(uri=${uri}): basename → ${basename}`);
		const parent = this._lookupAsDirectory(dirname, false);
		logger.debug(`delete(uri=${uri}): parent → ${parent}`);
		if (!parent.entries.has(basename)) {
			logger.debug(`>>> Entering delete(uri=${uri})`);
			logger.debug(`<<< Exiting delete(uri=${uri})`);
			throw vscode.FileSystemError.FileNotFound(uri);
		}
		parent.entries.delete(basename);
		parent.mtime = Date.now();
		parent.size -= 1;
		this._fireSoon({ type: vscode.FileChangeType.Changed, uri: dirname }, { uri, type: vscode.FileChangeType.Deleted });
	}

	createDirectory(uri: vscode.Uri): void {
		logger.debug(`>>> Entering createDirectory(uri=${uri})`);
		const basename = path.posix.basename(uri.path);
		logger.debug(`createDirectory(uri=${uri}): basename → ${basename}`);
		const dirname = uri.with({ path: path.posix.dirname(uri.path) });
		logger.debug(`createDirectory(uri=${uri}): dirname → ${dirname}`);
		const parent = this._lookupAsDirectory(dirname, false);
		logger.debug(`createDirectory(uri=${uri}): parent → ${parent}`);

		const entry = new Directory(basename);
		logger.debug(`createDirectory(uri=${uri}): entry → ${entry}`);
		parent.entries.set(entry.name, entry);
		parent.mtime = Date.now();
		parent.size += 1;
		this._fireSoon({ type: vscode.FileChangeType.Changed, uri: dirname }, { type: vscode.FileChangeType.Created, uri });
		logger.debug(`<<< Exiting createDirectory(uri=${uri})`);
	}

	// --- lookup

	private _lookup(uri: vscode.Uri, silent: false): Entry;
	private _lookup(uri: vscode.Uri, silent: boolean): Entry | undefined;
	private _lookup(uri: vscode.Uri, silent: boolean): Entry | undefined {
		const parts = uri.path.split('/');
		logger.debug(`_lookup(uri=${uri},silent=${silent}): parts → ${parts}`);
		let entry: Entry = this.root;
		for (const part of parts) {
			logger.debug(`>>> Entering _lookup(uri=${uri},silent=${silent})`);
			const partLow = part.toLowerCase();
			if (!part) {
				logger.debug(`_lookup(uri=${uri},silent=${silent}): partLow → ${partLow}`);
				continue;
			}
			let child: Entry | undefined;
			if (entry instanceof Directory) {
				if (this.isCaseSensitive) {
					child = entry.entries.get(part);
				} else {
					for (const [key, value] of entry.entries) {
						if (key.toLowerCase() === partLow) {
							child = value;
							break;
						}
					}
				}
			}
			if (!child) {
				if (!silent) {
					throw vscode.FileSystemError.FileNotFound(uri);
				} else {
					return undefined;
				}
			}
			logger.debug(`<<< Exiting _lookup(uri=${uri},silent=${silent})`);
			entry = child;
		}
		return entry;
	}

	private _lookupAsDirectory(uri: vscode.Uri, silent: boolean): Directory {
		const entry = this._lookup(uri, silent);
		if (entry instanceof Directory) {
			logger.debug(`>>> Entering _lookupAsDirectory(uri=${uri},silent=${silent})`);
			return entry;
		}
		throw vscode.FileSystemError.FileNotADirectory(uri);
	}

	private _lookupAsFile(uri: vscode.Uri, silent: boolean): File {
		const entry = this._lookup(uri, silent);
		if (entry instanceof File) {
			logger.debug(`>>> Entering _lookupAsFile(uri=${uri},silent=${silent})`);
			return entry;
		}
		throw vscode.FileSystemError.FileIsADirectory(uri);
	}

	private _lookupParentDirectory(uri: vscode.Uri): Directory {
		logger.debug(`>>> Entering _lookupParentDirectory(uri=${uri})`);
		const dirname = uri.with({ path: path.posix.dirname(uri.path) });
		logger.debug(`_lookupParentDirectory(uri=${uri}): dirname → ${dirname}`);
		logger.debug(`<<< Exiting _lookupParentDirectory(uri=${uri})`);
		return this._lookupAsDirectory(dirname, false);
	}

	// --- manage file events

	private _emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
	private _bufferedEvents: vscode.FileChangeEvent[] = [];
	private _fireSoonHandle?: NodeJS.Timeout;

	readonly onDidChangeFile: vscode.Event<vscode.FileChangeEvent[]> = this._emitter.event;

	watch(_resource: vscode.Uri, _options: { recursive: boolean; excludes: string[] }): vscode.Disposable {
		logger.debug(`>>> Entering watch(_resource=${_resource},_options=${_options})`);
		// ignore, fires for all changes...
		logger.debug(`<<< Exiting watch(_resource=${_resource},_options=${_options})`);
		return new vscode.Disposable(() => { });
	}

	private _fireSoon(...events: vscode.FileChangeEvent[]): void {
		this._bufferedEvents.push(...events);

		if (this._fireSoonHandle) {
			logger.debug(`>>> Entering _fireSoon(events=${events})`);
			logger.debug(`<<< Exiting _fireSoon(events=${events})`);
			clearTimeout(this._fireSoonHandle);
		}

		this._fireSoonHandle = setTimeout(() => {
			this._emitter.fire(this._bufferedEvents);
			this._bufferedEvents.length = 0;
		}, 5);
	}
}
