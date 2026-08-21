/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Utils } from 'vscode-uri';
import { disposeAll, IDisposable } from '../util/dispose';
import { ResourceMap } from '../util/resourceMap';
import { Schemes } from '../util/schemes';

type DirWatcherEntry = {
	readonly uri: vscode.Uri;
	readonly disposables: readonly IDisposable[];
};


export class FileWatcherManager {

	readonly #fileWatchers = new Map<number, {
		readonly watcher: vscode.FileSystemWatcher;
		readonly dirWatchers: DirWatcherEntry[];
	}>();

	readonly #dirWatchers = new ResourceMap<{
		readonly watcher: vscode.FileSystemWatcher;
		refCount: number;
	}>();

	create(id: number, uri: vscode.Uri, watchParentDirs: boolean, listeners: { create?: () => void; change?: () => void; delete?: () => void }): void {
		// Non-writable file systems do not support file watching
		if (!vscode.workspace.fs.isWritableFileSystem(uri.scheme)) {
			return;
		}

		const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(uri, '*'), !listeners.create, !listeners.change, !listeners.delete);
		logger.debug(`create(id=${id},uri=${uri},watchParentDirs=${watchParentDirs},listeners=${listeners}): watcher → ${watcher}`);
		const parentDirWatchers: DirWatcherEntry[] = [];
		this.#fileWatchers.set(id, { watcher, dirWatchers: parentDirWatchers });

		if (listeners.create) { watcher.onDidCreate(listeners.create); }
		if (listeners.change) { watcher.onDidChange(listeners.change); }
		if (listeners.delete) { watcher.onDidDelete(listeners.delete); }

		if (watchParentDirs && uri.scheme !== Schemes.untitled) {
			// We need to watch the parent directories too for when these are deleted / created
			for (let dirUri = Utils.dirname(uri); dirUri.path.length > 1; dirUri = Utils.dirname(dirUri)) {
				const disposables: IDisposable[] = [];

				let parentDirWatcher = this.#dirWatchers.get(dirUri);
				logger.debug(`create(id=${id},uri=${uri},watchParentDirs=${watchParentDirs},listeners=${listeners}): parentDirWatcher → ${parentDirWatcher}`);
				if (!parentDirWatcher) {
					const glob = new vscode.RelativePattern(Utils.dirname(dirUri), Utils.basename(dirUri));
					logger.debug(`create(id=${id},uri=${uri},watchParentDirs=${watchParentDirs},listeners=${listeners}): glob → ${glob}`);
					const parentWatcher = vscode.workspace.createFileSystemWatcher(glob, !listeners.create, true, !listeners.delete);
					logger.debug(`create(id=${id},uri=${uri},watchParentDirs=${watchParentDirs},listeners=${listeners}): parentWatcher → ${parentWatcher}`);
					parentDirWatcher = { refCount: 0, watcher: parentWatcher };
					this.#dirWatchers.set(dirUri, parentDirWatcher);
				}
				parentDirWatcher.refCount++;

				if (listeners.create) {
					disposables.push(parentDirWatcher.watcher.onDidCreate(async () => {
						// Just because the parent dir was created doesn't mean our file was created
						try {
							const stat = await vscode.workspace.fs.stat(uri);
							logger.debug(`create(id=${id},uri=${uri},watchParentDirs=${watchParentDirs},listeners=${listeners}): stat → ${stat}`);
							if (stat.type === vscode.FileType.File) {
								listeners.create!();
							}
						} catch {
							logger.error(`Exception in create(id=${id},uri=${uri},watchParentDirs=${watchParentDirs},listeners=${listeners}): (no error binding)`);
							// Noop
						}
					}));
				}

				if (listeners.delete) {
					// When the parent dir is deleted, consider our file deleted too
					// TODO: this fires if the file previously did not exist and then the parent is deleted
					disposables.push(parentDirWatcher.watcher.onDidDelete(listeners.delete));
				}

				parentDirWatchers.push({ uri: dirUri, disposables });
			}
		}
	}

	delete(id: number): void {
		const entry = this.#fileWatchers.get(id);
		logger.debug(`delete(id=${id}): entry → ${entry}`);
		if (entry) {
			logger.debug(`>>> Entering delete(id=${id})`);
			for (const dirWatcher of entry.dirWatchers) {
				disposeAll(dirWatcher.disposables);

				const dirWatcherEntry = this.#dirWatchers.get(dirWatcher.uri);
				logger.debug(`delete(id=${id}): dirWatcherEntry → ${dirWatcherEntry}`);
				if (dirWatcherEntry) {
					if (--dirWatcherEntry.refCount <= 0) {
						dirWatcherEntry.watcher.dispose();
						this.#dirWatchers.delete(dirWatcher.uri);
					}
				}
			}

			logger.debug(`<<< Exiting delete(id=${id})`);
			entry.watcher.dispose();
		}

		this.#fileWatchers.delete(id);
	}
}
