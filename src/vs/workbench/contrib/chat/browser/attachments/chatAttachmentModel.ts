consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { Emitter } from '../../../../../base/common/event.js';
import { basename } from '../../../../../base/common/resources.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { combinedDisposable, Disposable, DisposableMap, IDisposable } from '../../../../../base/common/lifecycle.js';
import { IChatRequestFileEntry, IChatRequestVariableEntry, isPromptFileVariableEntry } from '../../common/attachments/chatVariableEntries.js';
import { FileChangeType, IFileService } from '../../../../../platform/files/common/files.js';
import { ISharedWebContentExtractorService } from '../../../../../platform/webContentExtractor/common/webContentExtractor.js';
import { Schemas } from '../../../../../base/common/network.js';
import { IChatAttachmentResolveService } from './chatAttachmentResolveService.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { equals } from '../../../../../base/common/objects.js';
import { Iterable } from '../../../../../base/common/iterator.js';

export interface IChatAttachmentChangeEvent {
	readonly deleted: readonly string[];
	readonly added: readonly IChatRequestVariableEntry[];
	readonly updated: readonly IChatRequestVariableEntry[];
}

export class ChatAttachmentModel extends Disposable {

	private readonly _attachments = new Map<string, IChatRequestVariableEntry>();
	private readonly _fileWatchers = this._register(new DisposableMap<IChatRequestFileEntry['id'], IDisposable>());

	private _onDidChange = this._register(new Emitter<IChatAttachmentChangeEvent>());
	readonly onDidChange = this._onDidChange.event;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ISharedWebContentExtractorService private readonly webContentExtractorService: ISharedWebContentExtractorService,
		@IChatAttachmentResolveService private readonly chatAttachmentResolveService: IChatAttachmentResolveService,
	) {
		super();
	}

	get attachments(): ReadonlyArray<IChatRequestVariableEntry> {
		return Array.from(this._attachments.values());
	}

	get size(): number {
		return this._attachments.size;
	}

	get fileAttachments(): URI[] {
		return this.attachments.filter(file => file.kind === 'file' && URI.isUri(file.value))
			.map(file => file.value as URI);
	}

	getAttachmentIDs() {
		consoleObservableLogger.debug('>>> Entering getAttachmentIDs()');
		consoleObservableLogger.debug('<<< Exiting getAttachmentIDs()');
		return new Set(this._attachments.keys());
	}

	async addFile(uri: URI, range?: IRange) {
		consoleObservableLogger.debug(`>>> Entering addFile(uri=${uri},range=${range})`);
		if (/\.(png|jpe?g|gif|bmp|webp)$/i.test(uri.path)) {
			const context = await this.asImageVariableEntry(uri);
			consoleObservableLogger.debug(`addFile(uri=${uri},range=${range}): context → ${context}`);
			if (context) {
				this.addContext(context);
			}
			return;
		} else if (uri.scheme === Schemas.vscodeBrowser) {
			const entry = await this.chatAttachmentResolveService.resolveEditorAttachContext({ resource: uri });
			consoleObservableLogger.debug(`addFile(uri=${uri},range=${range}): entry → ${entry}`);
			if (entry) {
				this.addContext(entry);
			}
			return;
		} else {
			this.addContext(this.asFileVariableEntry(uri, range));
		}
		consoleObservableLogger.debug(`<<< Exiting addFile(uri=${uri},range=${range})`);
	}

	addFolder(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering addFolder(uri=${uri})`);
		const entry: IChatRequestVariableEntry = {
			kind: 'directory',
			value: uri,
			id: uri.toString(),
			name: basename(uri),
		};
		this.addContext(entry);
		consoleObservableLogger.debug(`<<< Exiting addFolder(uri=${uri})`);
	}

	clear(clearStickyAttachments: boolean = false): void {
		if (clearStickyAttachments) {
			consoleObservableLogger.debug(`>>> Entering clear(clearStickyAttachments=${clearStickyAttachments})`);
			const deleted = Array.from(this._attachments.keys());
			this._attachments.clear();
			this._fileWatchers.clearAndDisposeAll();
			this._onDidChange.fire({ deleted, added: [], updated: [] });
		} else {
			const deleted: string[] = [];
			const allIds = Array.from(this._attachments.keys());
			for (const id of allIds) {
				const entry = this._attachments.get(id);
				if (entry && !isPromptFileVariableEntry(entry)) {
					this._attachments.delete(id);
					this._fileWatchers.deleteAndDispose(id);
					deleted.push(id);
				}
			}
			this._onDidChange.fire({ deleted, added: [], updated: [] });
			consoleObservableLogger.debug(`clear(clearStickyAttachments=${clearStickyAttachments}): allIds → ${allIds}`);
		}
	}

	addContext(...attachments: IChatRequestVariableEntry[]) {
		consoleObservableLogger.debug(`>>> Entering addContext(attachments=${attachments})`);
		attachments = attachments.filter(attachment => !this._attachments.has(attachment.id));
		this.updateContext(Iterable.empty(), attachments);
	}

	clearAndSetContext(...attachments: IChatRequestVariableEntry[]) {
		consoleObservableLogger.debug(`>>> Entering clearAndSetContext(attachments=${attachments})`);
		this.updateContext(Array.from(this._attachments.keys()), attachments);
		consoleObservableLogger.debug(`<<< Exiting clearAndSetContext(attachments=${attachments})`);
	}

	delete(...variableEntryIds: string[]) {
		consoleObservableLogger.debug(`>>> Entering delete(variableEntryIds=${variableEntryIds})`);
		this.updateContext(variableEntryIds, Iterable.empty());
		consoleObservableLogger.debug(`<<< Exiting delete(variableEntryIds=${variableEntryIds})`);
	}

	updateContext(toDelete: Iterable<string>, upsert: Iterable<IChatRequestVariableEntry>) {
		consoleObservableLogger.debug(`>>> Entering updateContext(toDelete=${toDelete},upsert=${upsert})`);
		const deleted: string[] = [];
		const added: IChatRequestVariableEntry[] = [];
		const updated: IChatRequestVariableEntry[] = [];

		for (const id of toDelete) {
			const item = this._attachments.get(id);
			consoleObservableLogger.debug(`updateContext(toDelete=${toDelete},upsert=${upsert}): item → ${item}`);
			if (item) {
				this._attachments.delete(id);
				deleted.push(id);
				this._fileWatchers.deleteAndDispose(id);
			}
		}

		for (const item of upsert) {
			const oldItem = this._attachments.get(item.id);
			consoleObservableLogger.debug(`updateContext(toDelete=${toDelete},upsert=${upsert}): oldItem → ${oldItem}`);
			if (!oldItem) {
				this._attachments.set(item.id, item);
				added.push(item);
				this._watchAttachment(item);
				this._maybeResolveDirectoryImageCount(item);
			} else if (!equals(oldItem, item)) {
				this._fileWatchers.deleteAndDispose(item.id);
				this._attachments.set(item.id, item);
				updated.push(item);
				this._watchAttachment(item);
				this._maybeResolveDirectoryImageCount(item);
			}
		}

		if (deleted.length > 0 || added.length > 0 || updated.length > 0) {
			this._onDidChange.fire({ deleted, added, updated });
			consoleObservableLogger.debug(`<<< Exiting updateContext(toDelete=${toDelete},upsert=${upsert})`);
		}
	}

	private _maybeResolveDirectoryImageCount(attachment: IChatRequestVariableEntry): void {
		// Resolve the folder's image count asynchronously so the UI can warn when
		// it exceeds the model's per-request image limit. Skip if already resolved.
		if (attachment.kind !== 'directory' || typeof attachment.imageCount === 'number' || !URI.isUri(attachment.value)) {
			consoleObservableLogger.debug(`>>> Entering _maybeResolveDirectoryImageCount(attachment=${attachment})`);
			return;
		}
		const uri = attachment.value;
		this.chatAttachmentResolveService.resolveDirectoryImages(uri).then(images => {
			const current = this._attachments.get(attachment.id);
			if (current && current.kind === 'directory' && current.value?.toString() === uri.toString()) {
				this.updateContext(Iterable.empty(), [{ ...current, imageCount: images.length }]);
			}
		}, () => { /* ignore */ });
	}

	private _watchAttachment(attachment: IChatRequestVariableEntry): void {
		const uri = IChatRequestVariableEntry.toUri(attachment);
		consoleObservableLogger.debug(`_watchAttachment(attachment=${attachment}): uri → ${uri}`);
		if (!uri || uri.scheme !== Schemas.file) {
			consoleObservableLogger.debug(`>>> Entering _watchAttachment(attachment=${attachment})`);
			consoleObservableLogger.debug(`<<< Exiting _watchAttachment(attachment=${attachment})`);
			return;
		}

		const watcher = this.fileService.createWatcher(uri, { recursive: false, excludes: [] });
		consoleObservableLogger.debug(`_watchAttachment(attachment=${attachment}): watcher → ${watcher}`);
		const onDidChangeListener = watcher.onDidChange(e => {
			if (e.contains(uri, FileChangeType.DELETED)) {
				this.updateContext([attachment.id], Iterable.empty());
			}
		});

		this._fileWatchers.set(attachment.id, combinedDisposable(onDidChangeListener, watcher));
	}

	// ---- create utils

	asFileVariableEntry(uri: URI, range?: IRange): IChatRequestFileEntry {
		consoleObservableLogger.debug(`>>> Entering asFileVariableEntry(uri=${uri},range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting asFileVariableEntry(uri=${uri},range=${range})`);
		return {
			kind: 'file',
			value: range ? { uri, range } : uri,
			id: uri.toString() + (range?.toString() ?? ''),
			name: basename(uri),
		};
	}

	// Gets an image variable for a given URI, which may be a file or a web URL
	async asImageVariableEntry(uri: URI): Promise<IChatRequestVariableEntry | undefined> {
		if (uri.scheme === Schemas.file && await this.fileService.canHandleResource(uri)) {
			consoleObservableLogger.debug(`>>> Entering asImageVariableEntry(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting asImageVariableEntry(uri=${uri})`);
			return await this.chatAttachmentResolveService.resolveImageEditorAttachContext(uri);
		} else if (uri.scheme === Schemas.http || uri.scheme === Schemas.https) {
			const extractedImages = await this.webContentExtractorService.readImage(uri, CancellationToken.None);
			consoleObservableLogger.debug(`asImageVariableEntry(uri=${uri}): extractedImages → ${extractedImages}`);
			if (extractedImages) {
				return await this.chatAttachmentResolveService.resolveImageEditorAttachContext(uri, extractedImages);
			}
		}

		return undefined;
	}

}
