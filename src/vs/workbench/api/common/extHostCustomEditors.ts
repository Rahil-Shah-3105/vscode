/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../base/common/buffer.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { hash } from '../../../base/common/hash.js';
import { DisposableStore } from '../../../base/common/lifecycle.js';
import { Schemas } from '../../../base/common/network.js';
import { joinPath } from '../../../base/common/resources.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { ExtHostDocuments } from './extHostDocuments.js';
import { IExtensionStoragePaths } from './extHostStoragePaths.js';
import * as typeConverters from './extHostTypeConverters.js';
import { ExtHostWebviews, shouldSerializeBuffersForPostMessage, toExtensionData } from './extHostWebview.js';
import { ExtHostWebviewPanels } from './extHostWebviewPanels.js';
import { EditorGroupColumn } from '../../services/editor/common/editorGroupColumn.js';
import type * as vscode from 'vscode';
import { Cache } from './cache.js';
import * as extHostProtocol from './extHost.protocol.js';
import * as extHostTypes from './extHostTypes.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { isProposedApiEnabled } from '../../services/extensions/common/extensions.js';


class CustomDocumentStoreEntry {

	private _backupCounter = 1;

	constructor(
		public readonly document: vscode.CustomDocument,
		private readonly _storagePath: URI | undefined,
	) { }

	private readonly _edits = new Cache<vscode.CustomDocumentEditEvent>('custom documents');

	private _backup?: vscode.CustomDocumentBackup;

	addEdit(item: vscode.CustomDocumentEditEvent): number {
		consoleObservableLogger.debug(`>>> Entering addEdit(item=${item})`);
		consoleObservableLogger.debug(`<<< Exiting addEdit(item=${item})`);
		return this._edits.add([item]);
	}

	async undo(editId: number, isDirty: boolean): Promise<void> {
		await this.getEdit(editId).undo();
		if (!isDirty) {
			consoleObservableLogger.debug(`>>> Entering undo(editId=${editId},isDirty=${isDirty})`);
			this.disposeBackup();
			consoleObservableLogger.debug(`<<< Exiting undo(editId=${editId},isDirty=${isDirty})`);
		}
	}

	async redo(editId: number, isDirty: boolean): Promise<void> {
		await this.getEdit(editId).redo();
		if (!isDirty) {
			consoleObservableLogger.debug(`>>> Entering redo(editId=${editId},isDirty=${isDirty})`);
			this.disposeBackup();
			consoleObservableLogger.debug(`<<< Exiting redo(editId=${editId},isDirty=${isDirty})`);
		}
	}

	disposeEdits(editIds: number[]): void {
		for (const id of editIds) {
			consoleObservableLogger.debug(`>>> Entering disposeEdits(editIds=${editIds})`);
			this._edits.delete(id);
			consoleObservableLogger.debug(`<<< Exiting disposeEdits(editIds=${editIds})`);
		}
	}

	getNewBackupUri(): URI {
		if (!this._storagePath) {
			consoleObservableLogger.debug('>>> Entering getNewBackupUri()');
			consoleObservableLogger.debug('<<< Exiting getNewBackupUri()');
			throw new Error('Backup requires a valid storage path');
		}
		const fileName = hashPath(this.document.uri) + (this._backupCounter++);
		consoleObservableLogger.debug(`getNewBackupUri(): fileName → ${fileName}`);
		return joinPath(this._storagePath, fileName);
	}

	updateBackup(backup: vscode.CustomDocumentBackup): void {
		consoleObservableLogger.debug(`>>> Entering updateBackup(backup=${backup})`);
		this._backup?.delete();
		this._backup = backup;
		consoleObservableLogger.debug(`updateBackup(backup=${backup}): this._backup → ${this._backup}`);
	}

	disposeBackup(): void {
		consoleObservableLogger.debug('>>> Entering disposeBackup()');
		this._backup?.delete();
		this._backup = undefined;
		consoleObservableLogger.debug(`disposeBackup(): this._backup → ${this._backup}`);
	}

	private getEdit(editId: number): vscode.CustomDocumentEditEvent {
		const edit = this._edits.get(editId, 0);
		consoleObservableLogger.debug(`getEdit(editId=${editId}): edit → ${edit}`);
		if (!edit) {
			consoleObservableLogger.debug(`>>> Entering getEdit(editId=${editId})`);
		consoleObservableLogger.debug(`<<< Exiting getEdit(editId=${editId})`);
			throw new Error('No edit found');
		}
		return edit;
	}
}

class CustomDocumentStore {
	private readonly _documents = new Map<string, CustomDocumentStoreEntry>();

	public get(viewType: string, resource: vscode.Uri): CustomDocumentStoreEntry | undefined {
		consoleObservableLogger.debug(`>>> Entering get(viewType=${viewType},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting get(viewType=${viewType},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting get(viewType=${viewType})`);
		return this._documents.get(this.key(viewType, resource));
	}

	public add(viewType: string, document: vscode.CustomDocument, storagePath: URI | undefined): CustomDocumentStoreEntry {
		const key = this.key(viewType, document.uri);
		if (this._documents.has(key)) {
			consoleObservableLogger.debug(`>>> Entering add(viewType=${viewType},document=${document},storagePath=${storagePath})`);
			consoleObservableLogger.debug(`<<< Exiting add(viewType=${viewType},document=${document},storagePath=${storagePath})`);
			consoleObservableLogger.debug(`<<< Exiting add(viewType=${viewType},entry=${entry})`);
			throw new Error(`Document already exists for viewType:${viewType} resource:${document.uri}`);
		}
		const entry = new CustomDocumentStoreEntry(document, storagePath);
		consoleObservableLogger.debug(`add(viewType=${viewType},document=${document},storagePath=${storagePath}): entry → ${entry}`);
		this._documents.set(key, entry);
		return entry;
	}

	public delete(viewType: string, resource: vscode.Uri) {
		consoleObservableLogger.debug(`>>> Entering delete(viewType=${viewType},resource=${resource})`);
		// Use the resource parameter directly instead of document.uri, because the document's
		// URI may have changed (e.g., after SaveAs from untitled to a file path).
		const key = this.key(viewType, resource);
		this._documents.delete(key);
		consoleObservableLogger.debug(`<<< Exiting delete(viewType=${viewType},resource=${resource})`);
	}

	private key(viewType: string, resource: vscode.Uri): string {
		consoleObservableLogger.debug(`>>> Entering key(viewType=${viewType},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting key(viewType=${viewType},resource=${resource})`);
		return `${viewType}@@@${resource}`;
	}
}

const enum CustomEditorType {
	Text,
	Custom
}

type ProviderEntry = {
	readonly extension: IExtensionDescription;
	readonly type: CustomEditorType.Text;
	readonly provider: vscode.CustomTextEditorProvider;
} | {
	readonly extension: IExtensionDescription;
	readonly type: CustomEditorType.Custom;
	readonly provider: vscode.CustomReadonlyEditorProvider;
};

class EditorProviderStore {
	private readonly _providers = new Map<string, ProviderEntry>();

	public addTextProvider(viewType: string, extension: IExtensionDescription, provider: vscode.CustomTextEditorProvider): vscode.Disposable {
		consoleObservableLogger.debug(`>>> Entering addTextProvider(viewType=${viewType},extension=${extension},provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting addTextProvider(viewType=${viewType},extension=${extension},provider=${provider})`);
		return this.add(viewType, { type: CustomEditorType.Text, extension, provider });
	}

	public addCustomProvider(viewType: string, extension: IExtensionDescription, provider: vscode.CustomReadonlyEditorProvider): vscode.Disposable {
		consoleObservableLogger.debug(`>>> Entering addCustomProvider(viewType=${viewType},extension=${extension},provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting addCustomProvider(viewType=${viewType},extension=${extension},provider=${provider})`);
		return this.add(viewType, { type: CustomEditorType.Custom, extension, provider });
	}

	public get(viewType: string): ProviderEntry | undefined {
		return this._providers.get(viewType);
	}

	private add(viewType: string, entry: ProviderEntry): vscode.Disposable {
		if (this._providers.has(viewType)) {
			throw new Error(`Provider for viewType:${viewType} already registered`);
		}
		this._providers.set(viewType, entry);
		return new extHostTypes.Disposable(() => this._providers.delete(viewType));
	}
}

export class ExtHostCustomEditors implements extHostProtocol.ExtHostCustomEditorsShape {

	private readonly _proxy: extHostProtocol.MainThreadCustomEditorsShape;

	private readonly _editorProviders = new EditorProviderStore();

	private readonly _documents = new CustomDocumentStore();

	constructor(
		mainContext: extHostProtocol.IMainContext,
		private readonly _extHostDocuments: ExtHostDocuments,
		private readonly _extensionStoragePaths: IExtensionStoragePaths | undefined,
		private readonly _extHostWebview: ExtHostWebviews,
		private readonly _extHostWebviewPanels: ExtHostWebviewPanels,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},_extHostDocuments=${_extHostDocuments},_extensionStoragePaths=${_extensionStoragePaths},_extHostWebview=${_extHostWebview},_extHostWebviewPanels=${_extHostWebviewPanels})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext},_extHostDocuments=${_extHostDocuments},_extensionStoragePaths=${_extensionStoragePaths},_extHostWebview=${_extHostWebview},_extHostWebviewPanels=${_extHostWebviewPanels})`);
		this._proxy = mainContext.getProxy(extHostProtocol.MainContext.MainThreadCustomEditors);
	}

	public registerCustomEditorProvider(
		extension: IExtensionDescription,
		viewType: string,
		provider: vscode.CustomReadonlyEditorProvider | vscode.CustomTextEditorProvider,
		options: { webviewOptions?: vscode.WebviewPanelOptions; supportsMultipleEditorsPerDocument?: boolean },
	): vscode.Disposable {
		const disposables = new DisposableStore();
		if (isCustomTextEditorProvider(provider)) {
			disposables.add(this._editorProviders.addTextProvider(viewType, extension, provider));
			this._proxy.$registerTextEditorProvider(toExtensionData(extension), viewType, options.webviewOptions || {}, {
				supportsMove: !!provider.moveCustomTextEditor,
				supportsInlineDiff: isProposedApiEnabled(extension, 'customEditorDiffs') && isCustomTextEditorProviderWithInlineDiffCapability(provider),
				supportsSideBySideDiff: isProposedApiEnabled(extension, 'customEditorDiffs') && isCustomTextEditorProviderWithSideBySideDiffCapability(provider),
			}, shouldSerializeBuffersForPostMessage(extension));
		} else {
			disposables.add(this._editorProviders.addCustomProvider(viewType, extension, provider));
			const supportsCustomEditorDiffs = isProposedApiEnabled(extension, 'customEditorDiffs');

			if (isCustomEditorProviderWithEditingCapability(provider)) {
				disposables.add(provider.onDidChangeCustomDocument(e => {
					const entry = this.getCustomDocumentEntry(viewType, e.document.uri);
					if (isEditEvent(e)) {
						const editId = entry.addEdit(e);
						this._proxy.$onDidEdit(e.document.uri, viewType, editId, e.label);
					} else {
						this._proxy.$onContentChange(e.document.uri, viewType);
					}
				}));
			}

			this._proxy.$registerCustomEditorProvider(toExtensionData(extension), viewType, options.webviewOptions || {}, {
				supportsInlineDiff: supportsCustomEditorDiffs && isCustomEditorProviderWithInlineDiffCapability(provider),
				supportsSideBySideDiff: supportsCustomEditorDiffs && isCustomEditorProviderWithSideBySideDiffCapability(provider),
			}, !!options.supportsMultipleEditorsPerDocument, shouldSerializeBuffersForPostMessage(extension));
		}

		return extHostTypes.Disposable.from(
			disposables,
			new extHostTypes.Disposable(() => {
				this._proxy.$unregisterEditorProvider(viewType);
			}));
			consoleObservableLogger.debug(`>>> Entering isCustomEditorProviderWithSideBySideDiffCapability(provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting isCustomEditorProviderWithSideBySideDiffCapability(provider=${provider})`);
	}

	async $createCustomDocument(resource: UriComponents, viewType: string, backupId: string | undefined, untitledDocumentData: VSBuffer | undefined, cancellation: CancellationToken) {
		consoleObservableLogger.debug(`>>> Entering createCustomDocument(resource=${resource},viewType=${viewType},backupId=${backupId},untitledDocumentData=${untitledDocumentData},cancellation=${cancellation})`);
		const entry = this._editorProviders.get(viewType);
		if (!entry) {
			consoleObservableLogger.debug(`createCustomDocument(resource=${resource},viewType=${viewType},backupId=${backupId},untitledDocumentData=${untitledDocumentData},cancellation=${cancellation}): entry → ${entry}`);
			throw new Error(`No provider found for '${viewType}'`);
		}

		if (entry.type !== CustomEditorType.Custom) {
			throw new Error(`Invalid provide type for '${viewType}'`);
		}

		const revivedResource = URI.revive(resource);
		consoleObservableLogger.debug(`createCustomDocument(resource=${resource},viewType=${viewType},backupId=${backupId},untitledDocumentData=${untitledDocumentData},cancellation=${cancellation}): revivedResource → ${revivedResource}`);
		const document = await entry.provider.openCustomDocument(revivedResource, { backupId, untitledDocumentData: untitledDocumentData?.buffer }, cancellation);
		consoleObservableLogger.debug(`createCustomDocument(resource=${resource},viewType=${viewType},backupId=${backupId},untitledDocumentData=${untitledDocumentData},cancellation=${cancellation}): document → ${document}`);

		let storageRoot: URI | undefined;
		if (isCustomEditorProviderWithEditingCapability(entry.provider) && this._extensionStoragePaths) {
			storageRoot = this._extensionStoragePaths.workspaceValue(entry.extension) ?? this._extensionStoragePaths.globalValue(entry.extension);
		}
		this._documents.add(viewType, document, storageRoot);

		consoleObservableLogger.debug(`<<< Exiting createCustomDocument(resource=${resource},viewType=${viewType},backupId=${backupId},untitledDocumentData=${untitledDocumentData},cancellation=${cancellation})`);
		return { editable: isCustomEditorProviderWithEditingCapability(entry.provider) };
	}

	async $disposeCustomDocument(resource: UriComponents, viewType: string): Promise<void> {
		const entry = this._editorProviders.get(viewType);
		if (!entry) {
			throw new Error(`No provider found for '${viewType}'`);
		}

		if (entry.type !== CustomEditorType.Custom) {
			throw new Error(`Invalid provider type for '${viewType}'`);
		}

		const revivedResource = URI.revive(resource);
		const { document } = this.getCustomDocumentEntry(viewType, revivedResource);
		// Pass the resource we used to look up the document, not document.uri,
		// because the document's URI may have changed (e.g., after SaveAs).
		this._documents.delete(viewType, revivedResource);
		document.dispose();
	}

	async $resolveCustomEditor(
		resource: UriComponents,
		handle: extHostProtocol.WebviewHandle,
		viewType: string,
		initData: {
			title: string;
			contentOptions: extHostProtocol.IWebviewContentOptions;
			options: extHostProtocol.IWebviewPanelOptions;
			active: boolean;
		},
		position: EditorGroupColumn,
		cancellation: CancellationToken,
	): Promise<void> {
		const entry = this._editorProviders.get(viewType);
		if (!entry) {
			throw new Error(`No provider found for '${viewType}'`);
		}

		const viewColumn = typeConverters.ViewColumn.to(position);

		const webview = this._extHostWebview.createNewWebview(handle, initData.contentOptions, entry.extension);
		// The main thread starts the custom editor's webview with empty content
		// options. Ensure `localResourceRoots` defaults to the workspace folders
		// and the providing extension's install directory, as documented on
		// `WebviewOptions.localResourceRoots`.
		this._extHostWebview.ensureDefaultContentOptions(handle, initData.contentOptions, entry.extension);
		const panel = this._extHostWebviewPanels.createNewWebviewPanel(handle, viewType, initData.title, viewColumn, initData.options, webview, initData.active);

		const revivedResource = URI.revive(resource);

		switch (entry.type) {
			case CustomEditorType.Custom: {
				const { document } = this.getCustomDocumentEntry(viewType, revivedResource);
				return entry.provider.resolveCustomEditor(document, panel, cancellation);
			}
			case CustomEditorType.Text: {
				const document = this._extHostDocuments.getDocument(revivedResource);
				return entry.provider.resolveCustomTextEditor(document, panel, cancellation);
			}
			default: {
				throw new Error('Unknown webview provider type');
			}
		}
	}

	async $resolveCustomEditorInlineDiff(
		originalResource: UriComponents,
		modifiedResource: UriComponents,
		handle: extHostProtocol.WebviewHandle,
		viewType: string,
		initData: extHostProtocol.CustomEditorDiffInitData,
		position: EditorGroupColumn,
		cancellation: CancellationToken,
	): Promise<void> {
		const { entry, panel } = this.createCustomEditorDiffPanel(handle, viewType, initData, position);
		const revivedOriginalResource = URI.revive(originalResource);
		consoleObservableLogger.debug(`$resolveCustomEditorInlineDiff(originalResource=${originalResource},modifiedResource=${modifiedResource},handle=${handle},viewType=${viewType},initData=${initData},position=${position},cancellation=${cancellation}): revivedOriginalResource → ${revivedOriginalResource}`);
		const revivedModifiedResource = URI.revive(modifiedResource);
		consoleObservableLogger.debug(`$resolveCustomEditorInlineDiff(originalResource=${originalResource},modifiedResource=${modifiedResource},handle=${handle},viewType=${viewType},initData=${initData},position=${position},cancellation=${cancellation}): revivedModifiedResource → ${revivedModifiedResource}`);

		if (entry.type === CustomEditorType.Text) {
			consoleObservableLogger.debug(`>>> Entering $resolveCustomEditorInlineDiff(originalResource=${originalResource},modifiedResource=${modifiedResource},handle=${handle},viewType=${viewType},initData=${initData},position=${position},cancellation=${cancellation})`);
			if (!isCustomTextEditorProviderWithInlineDiffCapability(entry.provider)) {
				throw new Error(`Provider for '${viewType}' does not support inline custom text editor diffs`);
			}

			const originalDocument = this._extHostDocuments.getDocument(revivedOriginalResource);
			const modifiedDocument = this._extHostDocuments.getDocument(revivedModifiedResource);
			return entry.provider.resolveCustomTextEditorInlineDiff({ original: originalDocument, modified: modifiedDocument }, panel, cancellation);
		}

		if (!isCustomEditorProviderWithInlineDiffCapability(entry.provider)) {
			throw new Error(`Provider for '${viewType}' does not support inline custom editor diffs`);
		}

		const { document: originalDocument } = this.getCustomDocumentEntry(viewType, revivedOriginalResource);
		const { document: modifiedDocument } = this.getCustomDocumentEntry(viewType, revivedModifiedResource);
		return entry.provider.resolveCustomEditorInlineDiff({ original: originalDocument, modified: modifiedDocument }, panel, cancellation);
	}

	async $resolveCustomEditorSideBySideDiff(
		originalResource: UriComponents,
		modifiedResource: UriComponents,
		webviewHandles: extHostProtocol.CustomEditorSideBySideDiffWebviewHandles,
		viewType: string,
		initData: extHostProtocol.CustomEditorSideBySideDiffInitData,
		position: EditorGroupColumn,
		cancellation: CancellationToken,
	): Promise<void> {
		const { entry, panel: originalPanel } = this.createCustomEditorDiffPanel(webviewHandles.original, viewType, initData.original, position);
		const { panel: modifiedPanel } = this.createCustomEditorDiffPanel(webviewHandles.modified, viewType, initData.modified, position);
		const revivedOriginalResource = URI.revive(originalResource);
		consoleObservableLogger.debug(`$resolveCustomEditorSideBySideDiff(originalResource=${originalResource},modifiedResource=${modifiedResource},webviewHandles=${webviewHandles},viewType=${viewType},initData=${initData},position=${position},cancellation=${cancellation}): revivedOriginalResource → ${revivedOriginalResource}`);
		const revivedModifiedResource = URI.revive(modifiedResource);
		consoleObservableLogger.debug(`$resolveCustomEditorSideBySideDiff(originalResource=${originalResource},modifiedResource=${modifiedResource},webviewHandles=${webviewHandles},viewType=${viewType},initData=${initData},position=${position},cancellation=${cancellation}): revivedModifiedResource → ${revivedModifiedResource}`);

		if (entry.type === CustomEditorType.Text) {
			consoleObservableLogger.debug(`>>> Entering $resolveCustomEditorSideBySideDiff(originalResource=${originalResource},modifiedResource=${modifiedResource},webviewHandles=${webviewHandles},viewType=${viewType},initData=${initData},position=${position},cancellation=${cancellation})`);
			if (!isCustomTextEditorProviderWithSideBySideDiffCapability(entry.provider)) {
				throw new Error(`Provider for '${viewType}' does not support side by side custom text editor diffs`);
			}

			const originalDocument = this._extHostDocuments.getDocument(revivedOriginalResource);
			const modifiedDocument = this._extHostDocuments.getDocument(revivedModifiedResource);
			return entry.provider.resolveCustomTextEditorSideBySideDiff({ original: originalDocument, modified: modifiedDocument }, { original: originalPanel, modified: modifiedPanel }, cancellation);
		}

		if (!isCustomEditorProviderWithSideBySideDiffCapability(entry.provider)) {
			throw new Error(`Provider for '${viewType}' does not support side by side custom editor diffs`);
		}

		const { document: originalDocument } = this.getCustomDocumentEntry(viewType, revivedOriginalResource);
		const { document: modifiedDocument } = this.getCustomDocumentEntry(viewType, revivedModifiedResource);
		return entry.provider.resolveCustomEditorSideBySideDiff({ original: originalDocument, modified: modifiedDocument }, { original: originalPanel, modified: modifiedPanel }, cancellation);
	}

	private createCustomEditorDiffPanel(
		handle: extHostProtocol.WebviewHandle,
		viewType: string,
		initData: extHostProtocol.CustomEditorDiffInitData,
		position: EditorGroupColumn,
	): { entry: ProviderEntry; panel: vscode.WebviewPanel } {
		const entry = this._editorProviders.get(viewType);
		consoleObservableLogger.debug(`createCustomEditorDiffPanel(handle=${handle},viewType=${viewType},initData=${initData},position=${position}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering createCustomEditorDiffPanel(handle=${handle},viewType=${viewType},initData=${initData},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting createCustomEditorDiffPanel(handle=${handle},viewType=${viewType},initData=${initData},position=${position})`);
			throw new Error(`No provider found for '${viewType}'`);
		}

		const viewColumn = typeConverters.ViewColumn.to(position);
		consoleObservableLogger.debug(`createCustomEditorDiffPanel(handle=${handle},viewType=${viewType},initData=${initData},position=${position}): viewColumn → ${viewColumn}`);
		const webview = this._extHostWebview.createNewWebview(handle, initData.contentOptions, entry.extension);
		consoleObservableLogger.debug(`createCustomEditorDiffPanel(handle=${handle},viewType=${viewType},initData=${initData},position=${position}): webview → ${webview}`);
		this._extHostWebview.ensureDefaultContentOptions(handle, initData.contentOptions, entry.extension);
		const panel = this._extHostWebviewPanels.createNewWebviewPanel(handle, viewType, initData.title, viewColumn, initData.options, webview, initData.active);
		consoleObservableLogger.debug(`createCustomEditorDiffPanel(handle=${handle},viewType=${viewType},initData=${initData},position=${position}): panel → ${panel}`);
		return { entry, panel };
	}

	$disposeEdits(resourceComponents: UriComponents, viewType: string, editIds: number[]): void {
		consoleObservableLogger.debug(`>>> Entering $disposeEdits(resourceComponents=${resourceComponents},viewType=${viewType},editIds=${editIds})`);
		const document = this.getCustomDocumentEntry(viewType, resourceComponents);
		consoleObservableLogger.debug(`$disposeEdits(resourceComponents=${resourceComponents},viewType=${viewType},editIds=${editIds}): document → ${document}`);
		document.disposeEdits(editIds);
		consoleObservableLogger.debug(`<<< Exiting $disposeEdits(resourceComponents=${resourceComponents},viewType=${viewType},editIds=${editIds})`);
	}

	async $onMoveCustomEditor(handle: string, newResourceComponents: UriComponents, viewType: string): Promise<void> {
		const entry = this._editorProviders.get(viewType);
		consoleObservableLogger.debug(`$onMoveCustomEditor(handle=${handle},newResourceComponents=${newResourceComponents},viewType=${viewType}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering $onMoveCustomEditor(handle=${handle},newResourceComponents=${newResourceComponents},viewType=${viewType})`);
			throw new Error(`No provider found for '${viewType}'`);
		}

		if (!(entry.provider as vscode.CustomTextEditorProvider).moveCustomTextEditor) {
			throw new Error(`Provider does not implement move '${viewType}'`);
		}

		const webview = this._extHostWebviewPanels.getWebviewPanel(handle);
		consoleObservableLogger.debug(`$onMoveCustomEditor(handle=${handle},newResourceComponents=${newResourceComponents},viewType=${viewType}): webview → ${webview}`);
		if (!webview) {
			throw new Error(`No webview found`);
		}

		const resource = URI.revive(newResourceComponents);
		consoleObservableLogger.debug(`$onMoveCustomEditor(handle=${handle},newResourceComponents=${newResourceComponents},viewType=${viewType}): resource → ${resource}`);
		const document = this._extHostDocuments.getDocument(resource);
		await (entry.provider as vscode.CustomTextEditorProvider).moveCustomTextEditor!(document, webview, CancellationToken.None);
		consoleObservableLogger.debug(`$onMoveCustomEditor(handle=${handle},newResourceComponents=${newResourceComponents},viewType=${viewType}): document → ${document}`);
	}

	async $undo(resourceComponents: UriComponents, viewType: string, editId: number, isDirty: boolean): Promise<void> {
		const entry = this.getCustomDocumentEntry(viewType, resourceComponents);
		return entry.undo(editId, isDirty);
	}

	async $redo(resourceComponents: UriComponents, viewType: string, editId: number, isDirty: boolean): Promise<void> {
		const entry = this.getCustomDocumentEntry(viewType, resourceComponents);
		return entry.redo(editId, isDirty);
	}

	async $revert(resourceComponents: UriComponents, viewType: string, cancellation: CancellationToken): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $revert(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation})`);
		const entry = this.getCustomDocumentEntry(viewType, resourceComponents);
		consoleObservableLogger.debug(`$revert(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation}): entry → ${entry}`);
		const provider = this.getCustomEditorProvider(viewType);
		consoleObservableLogger.debug(`$revert(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation}): provider → ${provider}`);
		await provider.revertCustomDocument(entry.document, cancellation);
		entry.disposeBackup();
		consoleObservableLogger.debug(`<<< Exiting $revert(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation})`);
	}

	async $onSave(resourceComponents: UriComponents, viewType: string, cancellation: CancellationToken): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $onSave(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation})`);
		const entry = this.getCustomDocumentEntry(viewType, resourceComponents);
		consoleObservableLogger.debug(`$onSave(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation}): entry → ${entry}`);
		const provider = this.getCustomEditorProvider(viewType);
		consoleObservableLogger.debug(`$onSave(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation}): provider → ${provider}`);
		await provider.saveCustomDocument(entry.document, cancellation);
		entry.disposeBackup();
		consoleObservableLogger.debug(`<<< Exiting $onSave(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation})`);
	}

	async $onSaveAs(resourceComponents: UriComponents, viewType: string, targetResource: UriComponents, cancellation: CancellationToken): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $onSaveAs(resourceComponents=${resourceComponents},viewType=${viewType},targetResource=${targetResource},cancellation=${cancellation})`);
		const entry = this.getCustomDocumentEntry(viewType, resourceComponents);
		consoleObservableLogger.debug(`$onSaveAs(resourceComponents=${resourceComponents},viewType=${viewType},targetResource=${targetResource},cancellation=${cancellation}): entry → ${entry}`);
		const provider = this.getCustomEditorProvider(viewType);
		consoleObservableLogger.debug(`$onSaveAs(resourceComponents=${resourceComponents},viewType=${viewType},targetResource=${targetResource},cancellation=${cancellation}): provider → ${provider}`);
		return provider.saveCustomDocumentAs(entry.document, URI.revive(targetResource), cancellation);
	}

	async $backup(resourceComponents: UriComponents, viewType: string, cancellation: CancellationToken): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering $backup(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation})`);
		const entry = this.getCustomDocumentEntry(viewType, resourceComponents);
		consoleObservableLogger.debug(`$backup(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation}): entry → ${entry}`);
		const provider = this.getCustomEditorProvider(viewType);

		const backup = await provider.backupCustomDocument(entry.document, {
			destination: entry.getNewBackupUri(),
		}, cancellation);
		entry.updateBackup(backup);
		consoleObservableLogger.debug(`<<< Exiting $backup(resourceComponents=${resourceComponents},viewType=${viewType},cancellation=${cancellation})`);
		return backup.id;
	}

	private getCustomDocumentEntry(viewType: string, resource: UriComponents): CustomDocumentStoreEntry {
		const entry = this._documents.get(viewType, URI.revive(resource));
		consoleObservableLogger.debug(`getCustomDocumentEntry(viewType=${viewType},resource=${resource}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering getCustomDocumentEntry(viewType=${viewType},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getCustomDocumentEntry(viewType=${viewType},resource=${resource})`);
			throw new Error('No custom document found');
		}
		return entry;
	}

	private getCustomEditorProvider(viewType: string): vscode.CustomEditorProvider {
		const entry = this._editorProviders.get(viewType);
		consoleObservableLogger.debug(`getCustomEditorProvider(viewType=${viewType}): entry → ${entry}`);
		const provider = entry?.provider;
		if (!provider || !isCustomEditorProviderWithEditingCapability(provider)) {
			consoleObservableLogger.debug(`>>> Entering getCustomEditorProvider(viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting getCustomEditorProvider(viewType=${viewType})`);
			throw new Error('Custom document is not editable');
		}
		return provider;
	}
}

function isCustomEditorProviderWithEditingCapability(provider: vscode.CustomTextEditorProvider | vscode.CustomEditorProvider | vscode.CustomReadonlyEditorProvider): provider is vscode.CustomEditorProvider {
	consoleObservableLogger.debug(`>>> Entering isCustomEditorProviderWithEditingCapability(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting isCustomEditorProviderWithEditingCapability(provider=${provider})`);
	return !!(provider as vscode.CustomEditorProvider).onDidChangeCustomDocument;
}

function isCustomTextEditorProvider(provider: vscode.CustomReadonlyEditorProvider<vscode.CustomDocument> | vscode.CustomTextEditorProvider): provider is vscode.CustomTextEditorProvider {
	consoleObservableLogger.debug(`>>> Entering isCustomTextEditorProvider(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting isCustomTextEditorProvider(provider=${provider})`);
	return typeof (provider as vscode.CustomTextEditorProvider).resolveCustomTextEditor === 'function';
}

function isCustomTextEditorProviderWithInlineDiffCapability(provider: vscode.CustomTextEditorProvider): provider is vscode.CustomTextEditorProvider & Required<Pick<vscode.CustomTextEditorProvider, 'resolveCustomTextEditorInlineDiff'>> {
	consoleObservableLogger.debug(`>>> Entering isCustomTextEditorProviderWithInlineDiffCapability(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting isCustomTextEditorProviderWithInlineDiffCapability(provider=${provider})`);
	return typeof provider.resolveCustomTextEditorInlineDiff === 'function';
}

function isCustomTextEditorProviderWithSideBySideDiffCapability(provider: vscode.CustomTextEditorProvider): provider is vscode.CustomTextEditorProvider & Required<Pick<vscode.CustomTextEditorProvider, 'resolveCustomTextEditorSideBySideDiff'>> {
	consoleObservableLogger.debug(`>>> Entering isCustomTextEditorProviderWithSideBySideDiffCapability(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting isCustomTextEditorProviderWithSideBySideDiffCapability(provider=${provider})`);
	return typeof provider.resolveCustomTextEditorSideBySideDiff === 'function';
}

function isCustomEditorProviderWithInlineDiffCapability(provider: vscode.CustomReadonlyEditorProvider): provider is vscode.CustomReadonlyEditorProvider & Required<Pick<vscode.CustomReadonlyEditorProvider, 'resolveCustomEditorInlineDiff'>> {
	consoleObservableLogger.debug(`>>> Entering isCustomEditorProviderWithInlineDiffCapability(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting isCustomEditorProviderWithInlineDiffCapability(provider=${provider})`);
	return typeof provider.resolveCustomEditorInlineDiff === 'function';
}

function isCustomEditorProviderWithSideBySideDiffCapability(provider: vscode.CustomReadonlyEditorProvider): provider is vscode.CustomReadonlyEditorProvider & Required<Pick<vscode.CustomReadonlyEditorProvider, 'resolveCustomEditorSideBySideDiff'>> {
	consoleObservableLogger.debug(`>>> Entering isCustomEditorProviderWithSideBySideDiffCapability(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting isCustomEditorProviderWithSideBySideDiffCapability(provider=${provider})`);
	return typeof provider.resolveCustomEditorSideBySideDiff === 'function';
}

function isEditEvent(e: vscode.CustomDocumentContentChangeEvent | vscode.CustomDocumentEditEvent): e is vscode.CustomDocumentEditEvent {
	consoleObservableLogger.debug(`>>> Entering isEditEvent(e=${e})`);
	consoleObservableLogger.debug(`<<< Exiting isEditEvent(e=${e})`);
	return typeof (e as vscode.CustomDocumentEditEvent).undo === 'function'
		&& typeof (e as vscode.CustomDocumentEditEvent).redo === 'function';
}

function hashPath(resource: URI): string {
	consoleObservableLogger.debug(`>>> Entering hashPath(resource=${resource})`);
	const str = resource.scheme === Schemas.file || resource.scheme === Schemas.untitled ? resource.fsPath : resource.toString();
	consoleObservableLogger.debug(`hashPath(resource=${resource}): str → ${str}`);
	return hash(str) + '';
}
