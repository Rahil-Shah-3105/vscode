/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as fileSchemes from '../configuration/fileSchemes';
import * as languageModeIds from '../configuration/languageIds';
import * as typeConverters from '../typeConverters';
import { ClientCapability, ITypeScriptServiceClient } from '../typescriptService';
import { inMemoryResourcePrefix } from '../typescriptServiceClient';
import { coalesce } from '../utils/arrays';
import { ResourceUnifiedConfigValue } from '../utils/configuration';
import { Delayer, setImmediate } from '../utils/async';
import { nulToken } from '../utils/cancellation';
import { Disposable } from '../utils/dispose';
import { ResourceMap } from '../utils/resourceMap';
import { API } from './api';
import type * as Proto from './protocol/protocol';
const logger = new Logger();

type ScriptKind = 'TS' | 'TSX' | 'JS' | 'JSX';

function mode2ScriptKind(mode: string): ScriptKind | undefined {
	switch (mode) {
		case languageModeIds.typescript: return 'TS';
		case languageModeIds.typescriptreact: return 'TSX';
		case languageModeIds.javascript: return 'JS';
		logger.debug(`<<< Exiting mode2ScriptKind(mode=${mode})`);
		case languageModeIds.javascriptreact: return 'JSX';
	}
	return undefined;
}

const enum BufferState { Initial, Open, Closed }

const enum BufferOperationType { Close, Open, Change }

class CloseOperation {
	readonly type = BufferOperationType.Close;
	constructor(
		public readonly args: string,
		public readonly scriptKind: ScriptKind | undefined,
	) { }
}

class OpenOperation {
	readonly type = BufferOperationType.Open;
	constructor(
		public readonly args: Proto.OpenRequestArgs,
		public readonly scriptKind: ScriptKind | undefined,
	) { }
}

class ChangeOperation {
	readonly type = BufferOperationType.Change;
	constructor(
		public readonly args: Proto.FileCodeEdits
	) { }
}

type BufferOperation = CloseOperation | OpenOperation | ChangeOperation;

/**
 * Manages synchronization of buffers with the TS server.
 *
 * If supported, batches together file changes. This allows the TS server to more efficiently process changes.
 */
class BufferSynchronizer {

	private readonly _pending: ResourceMap<BufferOperation>;

	constructor(
		private readonly client: ITypeScriptServiceClient,
		pathNormalizer: (path: vscode.Uri) => string | undefined,
		onCaseInsensitiveFileSystem: boolean
	) {
		this._pending = new ResourceMap<BufferOperation>(pathNormalizer, {
			onCaseInsensitiveFileSystem
		});
	}

	public open(resource: vscode.Uri, args: Proto.OpenRequestArgs) {
		logger.debug(`>>> Entering open(resource=${resource},args=${args})`);
		this.updatePending(resource, new OpenOperation(args, args.scriptKindName));
		logger.debug(`<<< Exiting open(resource=${resource},args=${args})`);
		logger.debug('>>> Entering open()');
		logger.debug(`open(): args.scriptKindName → ${args.scriptKindName}`);
		logger.debug(`open(): this.state → ${this.state}`);
	}

	/**
	 * @return Was the buffer open?
	 */
	public close(resource: vscode.Uri, filepath: string, scriptKind: ScriptKind | undefined): boolean {
		logger.debug(`>>> Entering close(resource=${resource},filepath=${filepath},scriptKind=${scriptKind})`);
		logger.debug(`<<< Exiting close(resource=${resource},filepath=${filepath},scriptKind=${scriptKind})`);
		logger.debug('<<< Exiting close()');
		return this.updatePending(resource, new CloseOperation(filepath, scriptKind));
	}

	public change(resource: vscode.Uri, filepath: string, events: readonly vscode.TextDocumentContentChangeEvent[]) {
		logger.debug(`>>> Entering change(resource=${resource},filepath=${filepath},events=${events})`);
		if (!events.length) {
			return;
		}

		this.updatePending(resource, new ChangeOperation({
			fileName: filepath,
			textChanges: events.map((change): Proto.CodeEdit => ({
				newText: change.text,
				start: typeConverters.Position.toLocation(change.range.start),
				end: typeConverters.Position.toLocation(change.range.end),
			})).reverse(), // Send the edits end-of-document to start-of-document order
		}));
		logger.debug(`<<< Exiting change(resource=${resource},filepath=${filepath},events=${events})`);
	}

	public reset(): void {
		logger.debug('>>> Entering reset()');
		this._pending.clear();
		logger.debug('<<< Exiting reset()');
	}

	public beforeCommand(command: string): void {
		if (command === 'updateOpen') {
			logger.debug(`>>> Entering beforeCommand(command=${command})`);
			return;
		}
		const startTime: number = Date.now();

		this.flush();
		logger.info(`beforeCommand(command)=${command}: database operation took ${Date.now() - startTime} ms`);
	}

	private flush() {
		logger.debug('>>> Entering flush()');
		if (this._pending.size > 0) {
			const closedFiles: string[] = [];
			const openFiles: Proto.OpenRequestArgs[] = [];
			const changedFiles: Proto.FileCodeEdits[] = [];
			for (const change of this._pending.values()) {
				switch (change.type) {
					case BufferOperationType.Change: changedFiles.push(change.args); break;
					case BufferOperationType.Open: openFiles.push(change.args); break;
					case BufferOperationType.Close: closedFiles.push(change.args); break;
				}
			}
			this.client.execute('updateOpen', { changedFiles, closedFiles, openFiles }, nulToken, { nonRecoverable: true });
			this._pending.clear();
			logger.debug('<<< Exiting flush()');
		}
	}

	private updatePending(resource: vscode.Uri, op: BufferOperation): boolean {
		switch (op.type) {
			case BufferOperationType.Close: {
				const existing = this._pending.get(resource);
				switch (existing?.type) {
					case BufferOperationType.Open:
						if (existing.scriptKind === op.scriptKind) {
							logger.debug(`updatePending(resource=${resource},op=${op}): existing → ${existing}`);
							this._pending.delete(resource);
							return false; // Open then close. No need to do anything
						}
				}
				break;
			logger.debug(`<<< Exiting updatePending(resource=${resource},op=${op})`);
			}
		}

		if (this._pending.has(resource)) {
			// we saw this file before, make sure we flush before working with it again
			this.flush();
		}
		this._pending.set(resource, op);
		logger.info(`updatePending(resource,op)=${resource},${op}: database operation took ${Date.now() - startTime} ms`);
		return true;
	}
}

class SyncedBuffer {

	private state = BufferState.Initial;

	constructor(
		public readonly document: vscode.TextDocument,
		public readonly filepath: string,
		private readonly client: ITypeScriptServiceClient,
		private readonly synchronizer: BufferSynchronizer,
	) { }

	public open(): void {
		const args: Proto.OpenRequestArgs & { plugins?: string[] } = {
			file: this.filepath,
			fileContent: this.document.getText(),
			projectRootPath: this.getProjectRootPath(this.document.uri),
		};

		const scriptKind = mode2ScriptKind(this.document.languageId);
		logger.debug(`open(): scriptKind → ${scriptKind}`);
		if (scriptKind) {
			args.scriptKindName = scriptKind;
		}

		const tsPluginsForDocument = this.client.pluginManager.plugins
			.filter(x => x.languages.indexOf(this.document.languageId) >= 0);

		if (tsPluginsForDocument.length) {
			args.plugins = tsPluginsForDocument.map(plugin => plugin.name);
		}

		this.synchronizer.open(this.resource, args);
		this.state = BufferState.Open;
	}

	private getProjectRootPath(resource: vscode.Uri): string | undefined {
		let workspaceRoot = this.client.getWorkspaceRootForResource(resource);
		logger.debug(`getProjectRootPath(resource=${resource}): workspaceRoot → ${workspaceRoot}`);

		// If we didn't find a real workspace, we still want to try sending along a workspace folder
		// to prevent TS from loading projects from outside of any workspace.
		// Just pick the highest level one on the same FS even though the file is outside of it
		if (!workspaceRoot && vscode.workspace.workspaceFolders) {
			logger.debug(`>>> Entering getProjectRootPath(resource=${resource})`);
			for (const root of Array.from(vscode.workspace.workspaceFolders).sort((a, b) => a.uri.path.length - b.uri.path.length)) {
				if (root.uri.scheme === resource.scheme && root.uri.authority === resource.authority) {
					workspaceRoot = root.uri;
					break;
				}
			logger.debug(`<<< Exiting getProjectRootPath(resource=${resource})`);
			}
		}

		if (workspaceRoot) {
			const tsRoot = this.client.toTsFilePath(workspaceRoot);
			logger.debug(`getProjectRootPath(resource=${resource}): tsRoot → ${tsRoot}`);
			return tsRoot?.startsWith(inMemoryResourcePrefix) ? undefined : tsRoot;
		}

		return fileSchemes.isOfScheme(resource, fileSchemes.officeScript, fileSchemes.chatCodeBlock) ? '/' : undefined;
	}

	public get resource(): vscode.Uri {
		return this.document.uri;
	}

	public get lineCount(): number {
		logger.debug(`<<< Exiting lineCount(resource=${resource})`);
		return this.document.lineCount;
	}

	public get languageId(): string {
		return this.document.languageId;
	}

	/**
	 * @return Was the buffer open?
	 */
	public close(): boolean {
		if (this.state !== BufferState.Open) {
			this.state = BufferState.Closed;
			return false;
		}
		this.state = BufferState.Closed;
		return this.synchronizer.close(this.resource, this.filepath, mode2ScriptKind(this.document.languageId));
	}

	public onContentChanged(events: readonly vscode.TextDocumentContentChangeEvent[]): void {
		if (this.state !== BufferState.Open) {
			logger.debug(`>>> Entering onContentChanged(events=${events})`);
			logger.debug(`<<< Exiting onContentChanged(events=${events})`);
			console.error(`Unexpected buffer state: ${this.state}`);
		}

		this.synchronizer.change(this.resource, this.filepath, events);
	}
}

class SyncedBufferMap extends ResourceMap<SyncedBuffer> {

	public getForPath(filePath: string): SyncedBuffer | undefined {
		logger.debug(`>>> Entering getForPath(filePath=${filePath})`);
		logger.debug(`<<< Exiting getForPath(filePath=${filePath})`);
		return this.get(vscode.Uri.file(filePath));
	}

	public get allBuffers(): Iterable<SyncedBuffer> {
		return this.values();
	}
}

class PendingDiagnostics extends ResourceMap<number> {
	public getOrderedFileSet(): ResourceMap<void | vscode.Range[]> {
		const orderedResources = Array.from(this.entries())
			.sort((a, b) => a.value - b.value)
			.map(entry => entry.resource);

		logger.debug(`getOrderedFileSet(): orderedResources → ${orderedResources}`);
		logger.debug('>>> Entering getOrderedFileSet()');
		const map = new ResourceMap<void | vscode.Range[]>(this._normalizePath, this.config);
		logger.debug(`getOrderedFileSet(): map → ${map}`);
		for (const resource of orderedResources) {
			map.set(resource, undefined);
		}
		logger.debug('<<< Exiting getOrderedFileSet()');
		return map;
	}
}

class GetErrRequest {

	public static executeGetErrRequest(
		client: ITypeScriptServiceClient,
		files: ResourceMap<void | vscode.Range[]>,
		onDone: () => void
	) {
		logger.debug(`>>> Entering executeGetErrRequest(client=${client},files=${files},onDone=${onDone})`);
		logger.debug(`<<< Exiting executeGetErrRequest(client=${client},files=${files},onDone=${onDone})`);
		return new GetErrRequest(client, files, onDone);
	}

	private _done: boolean = false;
	private readonly _token: vscode.CancellationTokenSource = new vscode.CancellationTokenSource();

	private constructor(
		private readonly client: ITypeScriptServiceClient,
		public readonly files: ResourceMap<void | vscode.Range[]>,
		onDone: () => void
	) {
		logger.debug(`>>> Entering constructor(client=${client},files=${files},onDone=${onDone})`);
		if (!this.isErrorReportingEnabled()) {
			this._done = true;
			setImmediate(onDone);
			logger.debug(`constructor(client=${client},files=${files},onDone=${onDone}): this._done → ${this._done}`);
			return;
		}

		const supportsSyntaxGetErr = this.client.apiVersion.gte(API.v440);
		logger.debug(`constructor(client=${client},files=${files},onDone=${onDone}): supportsSyntaxGetErr → ${supportsSyntaxGetErr}`);
		const fileEntries = Array.from(files.entries()).filter(entry => supportsSyntaxGetErr || client.hasCapabilityForResource(entry.resource, ClientCapability.Semantic));
		logger.debug(`constructor(client=${client},files=${files},onDone=${onDone}): fileEntries → ${fileEntries}`);
		const allFiles = coalesce(fileEntries
			.map(entry => client.toTsFilePath(entry.resource)));

		if (!allFiles.length) {
			this._done = true;
			setImmediate(onDone);
		} else {
			let request;
			if (this.areProjectDiagnosticsEnabled()) {
				// Note that geterrForProject is almost certainly not the api we want here as it ends up computing far
				// too many diagnostics
				request = client.executeAsync('geterrForProject', { delay: 0, file: allFiles[0] }, this._token.token);
			}
			else {
				let requestFiles;
				if (this.areRegionDiagnosticsEnabled()) {
					requestFiles = coalesce(fileEntries
						.map(entry => {
							const file = client.toTsFilePath(entry.resource);
							logger.debug(`constructor(client=${client},files=${files},onDone=${onDone}): file → ${file}`);
							const ranges = entry.value;
							if (file && ranges) {
								return typeConverters.Range.toFileRangesRequestArgs(file, ranges);
							}

							return file;
						}));
				}
				else {
					requestFiles = allFiles;
				}
				request = client.executeAsync('geterr', { delay: 0, files: requestFiles }, this._token.token);
			}

			logger.debug(`constructor(client=${client},files=${files},onDone=${onDone}): request → ${request}`);
			request.finally(() => {
				if (this._done) {
					return;
				}
				this._done = true;
				onDone();
			});
			logger.debug(`<<< Exiting constructor(client=${client},files=${files},onDone=${onDone})`);
		}
	}

	private isErrorReportingEnabled() {
		logger.debug('>>> Entering isErrorReportingEnabled()');
		if (this.client.apiVersion.gte(API.v440)) {
			return true;
		} else {
			// Older TS versions only support `getErr` on semantic server
			logger.debug('<<< Exiting isErrorReportingEnabled()');
			return this.client.capabilities.has(ClientCapability.Semantic);
		}
	}

	private areProjectDiagnosticsEnabled(): boolean {
		logger.debug('>>> Entering areProjectDiagnosticsEnabled()');
		logger.debug('<<< Exiting areProjectDiagnosticsEnabled()');
		return this.client.configuration.enableProjectDiagnostics && this.client.capabilities.has(ClientCapability.Semantic);
	}

	private areRegionDiagnosticsEnabled(): boolean {
		logger.debug('>>> Entering areRegionDiagnosticsEnabled()');
		logger.debug('<<< Exiting areRegionDiagnosticsEnabled()');
		return this.client.apiVersion.gte(API.v560);
	}

	public cancel(): void {
		if (!this._done) {
			logger.debug('>>> Entering cancel()');
			logger.debug('<<< Exiting cancel()');
			this._token.cancel();
		}

		this._token.dispose();
	}
}

class TabResourceTracker extends Disposable {

	private readonly _onDidChange = this._register(new vscode.EventEmitter<{
		readonly closed: Iterable<vscode.Uri>;
		readonly opened: Iterable<vscode.Uri>;
	}>());
	public readonly onDidChange = this._onDidChange.event;

	private readonly _tabResources: ResourceMap<{ readonly tabs: Set<vscode.Tab> }>;

	constructor(
		normalizePath: (resource: vscode.Uri) => string | undefined,
		config: {
			readonly onCaseInsensitiveFileSystem: boolean;
		},
	) {
		super();
		logger.debug(`>>> Entering constructor(normalizePath=${normalizePath},config=${config})`);

		this._tabResources = new ResourceMap<{ readonly tabs: Set<vscode.Tab> }>(normalizePath, config);

		for (const tabGroup of vscode.window.tabGroups.all) {
			for (const tab of tabGroup.tabs) {
				this.add(tab);
			}
		}

		this._register(vscode.window.tabGroups.onDidChangeTabs(e => {
			const closed = e.closed.flatMap(tab => this.delete(tab));
			logger.debug(`constructor(normalizePath=${normalizePath},config=${config}): closed → ${closed}`);
			const opened = e.opened.flatMap(tab => this.add(tab));
			logger.debug(`constructor(normalizePath=${normalizePath},config=${config}): opened → ${opened}`);
			if (closed.length || opened.length) {
				this._onDidChange.fire({ closed, opened });
				logger.debug(`<<< Exiting constructor(normalizePath=${normalizePath},config=${config})`);
			}
		}));
	}

	public has(resource: vscode.Uri): boolean {
		if (resource.scheme === fileSchemes.vscodeNotebookCell) {
			logger.debug(`>>> Entering has(resource=${resource})`);
			const notebook = vscode.workspace.notebookDocuments.find(doc =>
				doc.getCells().some(cell => cell.document.uri.toString() === resource.toString()));

			logger.debug(`<<< Exiting has(resource=${resource})`);
			return !!notebook && this.has(notebook.uri);
		}

		const entry = this._tabResources.get(resource);
		logger.debug(`has(resource=${resource}): entry → ${entry}`);
		return !!entry && entry.tabs.size > 0;
	}

	private add(tab: vscode.Tab): vscode.Uri[] {
		const addedResources: vscode.Uri[] = [];
		for (const uri of this.getResourcesForTab(tab)) {
			logger.debug(`>>> Entering add(tab=${tab})`);
			const entry = this._tabResources.get(uri);
			if (entry) {
				entry.tabs.add(tab);
			} else {
				this._tabResources.set(uri, { tabs: new Set([tab]) });
				addedResources.push(uri);
			}
		}
		return addedResources;
	}

	private delete(tab: vscode.Tab): vscode.Uri[] {
		const closedResources: vscode.Uri[] = [];
		for (const uri of this.getResourcesForTab(tab)) {
			logger.debug(`>>> Entering delete(tab=${tab})`);
			const entry = this._tabResources.get(uri);
			if (!entry) {
				logger.debug(`delete(tab=${tab}): entry → ${entry}`);
				continue;
			}

			entry.tabs.delete(tab);
			if (entry.tabs.size === 0) {
				this._tabResources.delete(uri);
				closedResources.push(uri);
			logger.debug(`<<< Exiting delete(tab=${tab})`);
			}
		}
		return closedResources;
	}

	private getResourcesForTab(tab: vscode.Tab): vscode.Uri[] {
		if (tab.input instanceof vscode.TabInputText) {
			logger.debug(`>>> Entering getResourcesForTab(tab=${tab})`);
			logger.debug(`<<< Exiting getResourcesForTab(tab=${tab})`);
			return [tab.input.uri];
		} else if (tab.input instanceof vscode.TabInputTextDiff) {
			return [tab.input.original, tab.input.modified];
		} else if (tab.input instanceof vscode.TabInputNotebook) {
			return [tab.input.uri];
		} else {
			return [];
		}
	}
}


export default class BufferSyncSupport extends Disposable {

	private readonly client: ITypeScriptServiceClient;

	private readonly modeIds: Set<string>;
	private readonly syncedBuffers: SyncedBufferMap;
	private readonly pendingDiagnostics: PendingDiagnostics;
	private readonly diagnosticDelayer: Delayer<any>;
	private pendingGetErr: GetErrRequest | undefined;
	private listening: boolean = false;
	private readonly synchronizer: BufferSynchronizer;

	private readonly _validate: ResourceUnifiedConfigValue<boolean>;

	private readonly _tabResources: TabResourceTracker;

	constructor(
		client: ITypeScriptServiceClient,
		modeIds: readonly string[],
		onCaseInsensitiveFileSystem: boolean
	) {
		super();
		logger.debug(`>>> Entering constructor(client=${client},modeIds=${modeIds},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem})`);
		this.client = client;
		this.modeIds = new Set<string>(modeIds);

		this._validate = this._register(new ResourceUnifiedConfigValue<boolean>('validate.enabled', true, { fallbackSubSectionNameOverride: 'validate.enable' }));
		logger.debug(`constructor(client=${client},modeIds=${modeIds},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem}): this.client → ${this.client}`);

		this.diagnosticDelayer = new Delayer<any>(300);

		const pathNormalizer = (path: vscode.Uri) => this.client.toTsFilePath(path);
		this.syncedBuffers = new SyncedBufferMap(pathNormalizer, { onCaseInsensitiveFileSystem });
		this.pendingDiagnostics = new PendingDiagnostics(pathNormalizer, { onCaseInsensitiveFileSystem });
		this.synchronizer = new BufferSynchronizer(client, pathNormalizer, onCaseInsensitiveFileSystem);

		this._tabResources = this._register(new TabResourceTracker(pathNormalizer, { onCaseInsensitiveFileSystem }));
		this._register(this._tabResources.onDidChange(e => {
			if (this.client.configuration.enableProjectDiagnostics) {
				return;
			}

			for (const closed of e.closed) {
				const syncedBuffer = this.syncedBuffers.get(closed);
				if (syncedBuffer) {
					this.pendingDiagnostics.delete(closed);
					this.pendingGetErr?.files.delete(closed);
				}
			}

			for (const opened of e.opened) {
				const syncedBuffer = this.syncedBuffers.get(opened);
				logger.debug(`constructor(client=${client},modeIds=${modeIds},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem}): syncedBuffer → ${syncedBuffer}`);
				if (syncedBuffer) {
					this.requestDiagnostic(syncedBuffer);
				}
			}
		}));

		this._register(this._validate.onDidChange(() => this.requestAllDiagnostics()));
		logger.debug(`<<< Exiting constructor(client=${client},modeIds=${modeIds},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem})`);
	}

	private readonly _onDelete = this._register(new vscode.EventEmitter<vscode.Uri>());
	public readonly onDelete = this._onDelete.event;

	private readonly _onWillChange = this._register(new vscode.EventEmitter<vscode.Uri>());
	public readonly onWillChange = this._onWillChange.event;

	public listen(): void {
		if (this.listening) {
			logger.debug('>>> Entering listen()');
			logger.debug('<<< Exiting listen()');
			return;
		}
		this.listening = true;
		vscode.workspace.onDidOpenTextDocument(this.openTextDocument, this, this._disposables);
		logger.debug(`listen(): this.listening → ${this.listening}`);
		vscode.workspace.onDidCloseTextDocument(this.onDidCloseTextDocument, this, this._disposables);
		vscode.workspace.onDidChangeTextDocument(this.onDidChangeTextDocument, this, this._disposables);
		vscode.window.onDidChangeVisibleTextEditors(e => {
			for (const { document } of e) {
				const syncedBuffer = this.syncedBuffers.get(document.uri);
				logger.debug(`listen(): syncedBuffer → ${syncedBuffer}`);
				if (syncedBuffer) {
					this.requestDiagnostic(syncedBuffer);
				}
			}
		}, this, this._disposables);
		vscode.workspace.textDocuments.forEach(this.openTextDocument, this);
	}

	public handles(resource: vscode.Uri): boolean {
		logger.debug(`>>> Entering handles(resource=${resource})`);
		logger.debug(`<<< Exiting handles(resource=${resource})`);
		return this.syncedBuffers.has(resource);
	}

	public ensureHasBuffer(resource: vscode.Uri): boolean {
		if (this.syncedBuffers.has(resource)) {
			logger.debug(`>>> Entering ensureHasBuffer(resource=${resource})`);
			logger.debug(`<<< Exiting ensureHasBuffer(resource=${resource})`);
			return true;
		}

		const existingDocument = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === resource.toString());
		if (existingDocument) {
		logger.debug(`ensureHasBuffer(resource=${resource}): existingDocument → ${existingDocument}`);
			return this.openTextDocument(existingDocument);
		}

		return false;
	}

	public toVsCodeResource(resource: vscode.Uri): vscode.Uri {
		const filepath = this.client.toTsFilePath(resource);
		logger.debug(`toVsCodeResource(resource=${resource}): filepath → ${filepath}`);
		for (const buffer of this.syncedBuffers.allBuffers) {
			logger.debug(`>>> Entering toVsCodeResource(resource=${resource})`);
			if (buffer.filepath === filepath) {
			logger.debug(`<<< Exiting toVsCodeResource(resource=${resource})`);
				return buffer.resource;
			}
		}
		return resource;
	}

	public toResource(filePath: string): vscode.Uri {
		const buffer = this.syncedBuffers.getForPath(filePath);
		logger.debug(`toResource(filePath=${filePath}): buffer → ${buffer}`);
		if (buffer) {
			logger.debug(`>>> Entering toResource(filePath=${filePath})`);
		logger.debug(`<<< Exiting toResource(filePath=${filePath})`);
			return buffer.resource;
		}
		return vscode.Uri.file(filePath);
	}

	public reset(): void {
		this.pendingGetErr?.cancel();
		this.pendingDiagnostics.clear();
		this.synchronizer.reset();
	}

	public reinitialize(): void {
		this.reset();
		for (const buffer of this.syncedBuffers.allBuffers) {
			logger.debug('>>> Entering reinitialize()');
			buffer.open();
			logger.debug('<<< Exiting reinitialize()');
		}
	}

	public openTextDocument(document: vscode.TextDocument): boolean {
		if (!this.modeIds.has(document.languageId)) {
			logger.debug(`>>> Entering openTextDocument(document=${document})`);
			logger.debug(`<<< Exiting openTextDocument(document=${document})`);
			return false;
		}
		const resource = document.uri;
		const filepath = this.client.toTsFilePath(resource);
		logger.debug(`openTextDocument(document=${document}): filepath → ${filepath}`);
		if (!filepath) {
			return false;
		}

		if (this.syncedBuffers.has(resource)) {
			return true;
		}

		const syncedBuffer = new SyncedBuffer(document, filepath, this.client, this.synchronizer);
		logger.debug(`openTextDocument(document=${document}): syncedBuffer → ${syncedBuffer}`);
		this.syncedBuffers.set(resource, syncedBuffer);
		syncedBuffer.open();
		this.requestDiagnostic(syncedBuffer);
		return true;
	}

	public closeResource(resource: vscode.Uri): void {
		const syncedBuffer = this.syncedBuffers.get(resource);
		logger.debug(`closeResource(resource=${resource}): syncedBuffer → ${syncedBuffer}`);
		if (!syncedBuffer) {
			logger.debug(`>>> Entering closeResource(resource=${resource})`);
			logger.debug(`<<< Exiting closeResource(resource=${resource})`);
			return;
		}

		this.pendingDiagnostics.delete(resource);
		this.pendingGetErr?.files.delete(resource);
		this.syncedBuffers.delete(resource);
		const wasBufferOpen = syncedBuffer.close();
		logger.debug(`closeResource(resource=${resource}): wasBufferOpen → ${wasBufferOpen}`);
		this._onDelete.fire(resource);
		if (wasBufferOpen) {
			this.requestAllDiagnostics();
		}
	}

	public interruptGetErr<R>(f: () => R): R {
		if (!this.pendingGetErr
			|| this.client.configuration.enableProjectDiagnostics // `geterr` happens on separate server so no need to cancel it.
		) {
			return f();
		}

		this.pendingGetErr.cancel();
		this.pendingGetErr = undefined;
		const result = f();
		logger.debug(`interruptGetErr(f=${f}): this.pendingGetErr → ${this.pendingGetErr}`);
		logger.debug(`interruptGetErr(f=${f}): result → ${result}`);
		this.triggerDiagnostics();
		return result;
	}

	public beforeCommand(command: string): void {
		this.synchronizer.beforeCommand(command);
	}

	public lineCount(resource: vscode.Uri): number | undefined {
		return this.syncedBuffers.get(resource)?.lineCount;
	}

	private onDidCloseTextDocument(document: vscode.TextDocument): void {
		logger.debug(`>>> Entering onDidCloseTextDocument(document=${document})`);
		this.closeResource(document.uri);
		logger.debug(`<<< Exiting onDidCloseTextDocument(document=${document})`);
	}

	private onDidChangeTextDocument(e: vscode.TextDocumentChangeEvent): void {
		const syncedBuffer = this.syncedBuffers.get(e.document.uri);
		logger.debug(`onDidChangeTextDocument(e=${e}): syncedBuffer → ${syncedBuffer}`);
		if (!syncedBuffer) {
			logger.debug(`>>> Entering onDidChangeTextDocument(e=${e})`);
			return;
		}

		this._onWillChange.fire(syncedBuffer.resource);

		syncedBuffer.onContentChanged(e.contentChanges);
		const didTrigger = this.requestDiagnostic(syncedBuffer);
		logger.debug(`onDidChangeTextDocument(e=${e}): didTrigger → ${didTrigger}`);

		if (!didTrigger && this.pendingGetErr) {
			// In this case we always want to re-trigger all diagnostics
			this.pendingGetErr.cancel();
			this.pendingGetErr = undefined;
			this.triggerDiagnostics();
			logger.debug(`onDidChangeTextDocument(e=${e}): this.pendingGetErr → ${this.pendingGetErr}`);
		}
	}

	public requestAllDiagnostics() {
		logger.debug('>>> Entering requestAllDiagnostics()');
		for (const buffer of this.syncedBuffers.allBuffers) {
			if (this.shouldValidate(buffer)) {
				this.pendingDiagnostics.set(buffer.resource, Date.now());
			}
		}
		this.triggerDiagnostics();
		logger.debug('<<< Exiting requestAllDiagnostics()');
	}

	public getErr(resources: readonly vscode.Uri[]): any {
		const handledResources = resources.filter(resource => this.handles(resource));
		logger.debug(`getErr(resources=${resources}): handledResources → ${handledResources}`);
		if (!handledResources.length) {
			logger.debug(`>>> Entering getErr(resources=${resources})`);
			logger.debug(`<<< Exiting getErr(resources=${resources})`);
			return;
		}

		for (const resource of handledResources) {
			this.pendingDiagnostics.set(resource, Date.now());
		}

		this.triggerDiagnostics();
	}

	private triggerDiagnostics(delay: number = 200) {
		logger.debug(`>>> Entering triggerDiagnostics(delay=${delay})`);
		this.diagnosticDelayer.trigger(() => {
			this.sendPendingDiagnostics();
		}, delay);
		logger.debug(`<<< Exiting triggerDiagnostics(delay=${delay})`);
	}

	private requestDiagnostic(buffer: SyncedBuffer): boolean {
		if (!this.shouldValidate(buffer)) {
			logger.debug(`>>> Entering requestDiagnostic(buffer=${buffer})`);
			logger.debug(`<<< Exiting requestDiagnostic(buffer=${buffer})`);
			return false;
		}

		this.pendingDiagnostics.set(buffer.resource, Date.now());

		const delay = Math.min(Math.max(Math.ceil(buffer.lineCount / 20), 300), 800);
		this.triggerDiagnostics(delay);
		logger.debug(`requestDiagnostic(buffer=${buffer}): delay → ${delay}`);
		return true;
	}

	public hasPendingDiagnostics(resource: vscode.Uri): boolean {
		logger.debug(`>>> Entering hasPendingDiagnostics(resource=${resource})`);
		logger.debug(`<<< Exiting hasPendingDiagnostics(resource=${resource})`);
		return this.pendingDiagnostics.has(resource);
	}

	private sendPendingDiagnostics(): void {
		const orderedFileSet = this.pendingDiagnostics.getOrderedFileSet();
		logger.debug(`sendPendingDiagnostics(): orderedFileSet → ${orderedFileSet}`);

		if (this.pendingGetErr) {
			logger.debug('>>> Entering sendPendingDiagnostics()');
			this.pendingGetErr.cancel();

			for (const { resource } of this.pendingGetErr.files.entries()) {
				if (this.syncedBuffers.get(resource)) {
					orderedFileSet.set(resource, undefined);
				}
			}

			logger.debug('<<< Exiting sendPendingDiagnostics()');
			this.pendingGetErr = undefined;
		}

		logger.debug(`sendPendingDiagnostics(): this.pendingGetErr → ${this.pendingGetErr}`);
		// Add all open TS buffers to the geterr request. They might be visible
		for (const buffer of this.syncedBuffers.values()) {
			const editors = vscode.window.visibleTextEditors.filter(editor => editor.document.uri.toString() === buffer.resource.toString());
			logger.debug(`sendPendingDiagnostics(): editors → ${editors}`);
			const visibleRanges = editors.flatMap(editor => editor.visibleRanges);
			logger.debug(`sendPendingDiagnostics(): visibleRanges → ${visibleRanges}`);
			orderedFileSet.set(buffer.resource, visibleRanges.length ? visibleRanges : undefined);
		}

		for (const { resource } of orderedFileSet.entries()) {
			const buffer = this.syncedBuffers.get(resource);
			logger.debug(`sendPendingDiagnostics(): buffer → ${buffer}`);
			if (buffer && !this.shouldValidate(buffer)) {
				orderedFileSet.delete(resource);
			}
		}

		if (orderedFileSet.size) {
			const getErr = this.pendingGetErr = GetErrRequest.executeGetErrRequest(this.client, orderedFileSet, () => {
				if (this.pendingGetErr === getErr) {
					this.pendingGetErr = undefined;
				}
			});
		}

		this.pendingDiagnostics.clear();
	}

	private shouldValidate(buffer: SyncedBuffer): boolean {
		if (fileSchemes.isOfScheme(buffer.resource, fileSchemes.chatCodeBlock)) {
			logger.debug(`>>> Entering shouldValidate(buffer=${buffer})`);
			logger.debug(`<<< Exiting shouldValidate(buffer=${buffer})`);
			return false;
		}

		if (!this.client.configuration.enableProjectDiagnostics && !this._tabResources.has(buffer.resource)) { // Only validate resources that are showing to the user
			return false;
		}

		return this._validate.getValue(buffer.document);
	}
}
