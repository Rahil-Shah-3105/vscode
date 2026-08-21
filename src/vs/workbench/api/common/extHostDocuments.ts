/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { DisposableStore } from '../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { ExtHostDocumentsShape, IMainContext, MainContext, MainThreadDocumentsShape } from './extHost.protocol.js';
import { ExtHostDocumentData, setWordDefinitionFor } from './extHostDocumentData.js';
import { ExtHostDocumentsAndEditors } from './extHostDocumentsAndEditors.js';
import * as TypeConverters from './extHostTypeConverters.js';
import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { assertReturnsDefined } from '../../../base/common/types.js';
import { deepFreeze } from '../../../base/common/objects.js';
import { TextDocumentChangeReason } from './extHostTypes.js';
import { ISerializedModelContentChangedEvent } from '../../../editor/common/textModelEvents.js';

export class ExtHostDocuments implements ExtHostDocumentsShape {

	private readonly _toDispose = new DisposableStore();

	private readonly _onDidAddDocument = this._toDispose.add(new Emitter<vscode.TextDocument>());
	private readonly _onDidRemoveDocument = this._toDispose.add(new Emitter<vscode.TextDocument>());
	private readonly _onDidChangeDocument = this._toDispose.add(new Emitter<Omit<vscode.TextDocumentChangeEvent, 'detailedReason'>>());
	private readonly _onDidChangeDocumentWithReason = this._toDispose.add(new Emitter<vscode.TextDocumentChangeEvent>());
	private readonly _onDidSaveDocument = this._toDispose.add(new Emitter<vscode.TextDocument>());

	readonly onDidAddDocument: Event<vscode.TextDocument> = this._onDidAddDocument.event;
	readonly onDidRemoveDocument: Event<vscode.TextDocument> = this._onDidRemoveDocument.event;
	readonly onDidChangeDocument: Event<vscode.TextDocumentChangeEvent> = this._onDidChangeDocument.event as Event<vscode.TextDocumentChangeEvent>;
	readonly onDidChangeDocumentWithReason: Event<vscode.TextDocumentChangeEvent> = this._onDidChangeDocumentWithReason.event;
	readonly onDidSaveDocument: Event<vscode.TextDocument> = this._onDidSaveDocument.event;
	private _proxy: MainThreadDocumentsShape;
	private _documentsAndEditors: ExtHostDocumentsAndEditors;
	private _documentLoader = new Map<string, Promise<ExtHostDocumentData>>();

	constructor(mainContext: IMainContext, documentsAndEditors: ExtHostDocumentsAndEditors) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},documentsAndEditors=${documentsAndEditors})`);
		this._proxy = mainContext.getProxy(MainContext.MainThreadDocuments);
		this._documentsAndEditors = documentsAndEditors;

		this._documentsAndEditors.onDidRemoveDocuments(documents => {
			for (const data of documents) {
				consoleObservableLogger.debug(`constructor(mainContext=${mainContext},documentsAndEditors=${documentsAndEditors}): this._documentsAndEditors → ${this._documentsAndEditors}`);
				this._onDidRemoveDocument.fire(data.document);
			}
		}, undefined, this._toDispose);
		this._documentsAndEditors.onDidAddDocuments(documents => {
			for (const data of documents) {
				this._onDidAddDocument.fire(data.document);
			}
		}, undefined, this._toDispose);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext},documentsAndEditors=${documentsAndEditors})`);
	}

	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._toDispose.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public getAllDocumentData(): ExtHostDocumentData[] {
		consoleObservableLogger.debug('>>> Entering getAllDocumentData()');
		consoleObservableLogger.debug('<<< Exiting getAllDocumentData()');
		return [...this._documentsAndEditors.allDocuments()];
	}

	public getDocumentData(resource: vscode.Uri): ExtHostDocumentData | undefined {
		if (!resource) {
			consoleObservableLogger.debug(`>>> Entering getDocumentData(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting getDocumentData(resource=${resource})`);
			return undefined;
		}
		const data = this._documentsAndEditors.getDocument(resource);
		consoleObservableLogger.debug(`getDocumentData(resource=${resource}): data → ${data}`);
		if (data) {
			return data;
		}
		return undefined;
	}

	public getDocument(resource: vscode.Uri): vscode.TextDocument {
		const data = this.getDocumentData(resource);
		consoleObservableLogger.debug(`getDocument(resource=${resource}): data → ${data}`);
		if (!data?.document) {
			consoleObservableLogger.debug(`>>> Entering getDocument(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getDocument(resource=${resource})`);
			throw new Error(`Unable to retrieve document from URI '${resource}'`);
		}
		return data.document;
	}

	public ensureDocumentData(uri: URI, options?: { encoding?: string }): Promise<ExtHostDocumentData> {

		const cached = this._documentsAndEditors.getDocument(uri);
		consoleObservableLogger.debug(`ensureDocumentData(uri=${uri},options=${options}): cached → ${cached}`);
		if (cached && (!options?.encoding || cached.document.encoding === options.encoding)) {
			consoleObservableLogger.debug(`>>> Entering ensureDocumentData(uri=${uri},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting ensureDocumentData(uri=${uri},options=${options})`);
			return Promise.resolve(cached);
		}

		let promise = this._documentLoader.get(uri.toString());
		consoleObservableLogger.debug(`ensureDocumentData(uri=${uri},options=${options}): promise → ${promise}`);
		if (!promise) {
			promise = this._proxy.$tryOpenDocument(uri, options).then(uriData => {
				this._documentLoader.delete(uri.toString());
				const canonicalUri = URI.revive(uriData);
				consoleObservableLogger.debug(`ensureDocumentData(uri=${uri},options=${options}): canonicalUri → ${canonicalUri}`);
				return assertReturnsDefined(this._documentsAndEditors.getDocument(canonicalUri));
			}, err => {
				this._documentLoader.delete(uri.toString());
				return Promise.reject(err);
			});
			this._documentLoader.set(uri.toString(), promise);
		} else {
			if (options?.encoding) {
				promise = promise.then(data => {
					if (data.document.encoding !== options.encoding) {
						return this.ensureDocumentData(uri, options);
					}
					return data;
				});
			}
		}

		return promise;
	}

	public createDocumentData(options?: { language?: string; content?: string; encoding?: string }): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering createDocumentData(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createDocumentData(options=${options})`);
		return this._proxy.$tryCreateDocument(options).then(data => URI.revive(data));
	}

	public $acceptModelLanguageChanged(uriComponents: UriComponents, newLanguageId: string): void {
		const uri = URI.revive(uriComponents);
		consoleObservableLogger.debug(`$acceptModelLanguageChanged(uriComponents=${uriComponents},newLanguageId=${newLanguageId}): uri → ${uri}`);
		const data = this._documentsAndEditors.getDocument(uri);
		consoleObservableLogger.debug(`$acceptModelLanguageChanged(uriComponents=${uriComponents},newLanguageId=${newLanguageId}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering $acceptModelLanguageChanged(uriComponents=${uriComponents},newLanguageId=${newLanguageId})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptModelLanguageChanged(uriComponents=${uriComponents},newLanguageId=${newLanguageId})`);
			throw new Error('unknown document');
		}
		// Treat a language change as a remove + add

		this._onDidRemoveDocument.fire(data.document);
		data._acceptLanguageId(newLanguageId);
		this._onDidAddDocument.fire(data.document);
	}

	public $acceptModelSaved(uriComponents: UriComponents): void {
		const uri = URI.revive(uriComponents);
		consoleObservableLogger.debug(`$acceptModelSaved(uriComponents=${uriComponents}): uri → ${uri}`);
		const data = this._documentsAndEditors.getDocument(uri);
		consoleObservableLogger.debug(`$acceptModelSaved(uriComponents=${uriComponents}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering $acceptModelSaved(uriComponents=${uriComponents})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptModelSaved(uriComponents=${uriComponents})`);
			throw new Error('unknown document');
		}
		this.$acceptDirtyStateChanged(uriComponents, false);
		this._onDidSaveDocument.fire(data.document);
	}

	public $acceptDirtyStateChanged(uriComponents: UriComponents, isDirty: boolean): void {
		const uri = URI.revive(uriComponents);
		consoleObservableLogger.debug(`$acceptDirtyStateChanged(uriComponents=${uriComponents},isDirty=${isDirty}): uri → ${uri}`);
		const data = this._documentsAndEditors.getDocument(uri);
		consoleObservableLogger.debug(`$acceptDirtyStateChanged(uriComponents=${uriComponents},isDirty=${isDirty}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering $acceptDirtyStateChanged(uriComponents=${uriComponents},isDirty=${isDirty})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptDirtyStateChanged(uriComponents=${uriComponents},isDirty=${isDirty})`);
			throw new Error('unknown document');
		}
		data._acceptIsDirty(isDirty);
		this._onDidChangeDocument.fire({
			document: data.document,
			contentChanges: [],
			reason: undefined,
		});
		this._onDidChangeDocumentWithReason.fire({
			document: data.document,
			contentChanges: [],
			reason: undefined,
			detailedReason: undefined,
		});
	}

	public $acceptEncodingChanged(uriComponents: UriComponents, encoding: string): void {
		const uri = URI.revive(uriComponents);
		consoleObservableLogger.debug(`$acceptEncodingChanged(uriComponents=${uriComponents},encoding=${encoding}): uri → ${uri}`);
		const data = this._documentsAndEditors.getDocument(uri);
		consoleObservableLogger.debug(`$acceptEncodingChanged(uriComponents=${uriComponents},encoding=${encoding}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering $acceptEncodingChanged(uriComponents=${uriComponents},encoding=${encoding})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptEncodingChanged(uriComponents=${uriComponents},encoding=${encoding})`);
			throw new Error('unknown document');
		}
		data._acceptEncoding(encoding);
		this._onDidChangeDocument.fire({
			document: data.document,
			contentChanges: [],
			reason: undefined,
		});
		this._onDidChangeDocumentWithReason.fire({
			document: data.document,
			contentChanges: [],
			reason: undefined,
			detailedReason: undefined,
		});
	}

	public $acceptModelChanged(uriComponents: UriComponents, events: ISerializedModelContentChangedEvent, isDirty: boolean): void {
		const uri = URI.revive(uriComponents);
		consoleObservableLogger.debug(`$acceptModelChanged(uriComponents=${uriComponents},events=${events},isDirty=${isDirty}): uri → ${uri}`);
		const data = this._documentsAndEditors.getDocument(uri);
		consoleObservableLogger.debug(`$acceptModelChanged(uriComponents=${uriComponents},events=${events},isDirty=${isDirty}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering $acceptModelChanged(uriComponents=${uriComponents},events=${events},isDirty=${isDirty})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptModelChanged(uriComponents=${uriComponents},events=${events},isDirty=${isDirty})`);
			throw new Error('unknown document');
		}
		data._acceptIsDirty(isDirty);
		data.onEvents(events);

		let reason: vscode.TextDocumentChangeReason | undefined = undefined;
		if (events.isUndoing) {
			reason = TextDocumentChangeReason.Undo;
		} else if (events.isRedoing) {
			reason = TextDocumentChangeReason.Redo;
		}

		this._onDidChangeDocument.fire(deepFreeze<Omit<vscode.TextDocumentChangeEvent, 'detailedReason'>>({
			document: data.document,
			contentChanges: events.changes.map((change) => {
				return {
					range: TypeConverters.Range.to(change.range),
					rangeOffset: change.rangeOffset,
					rangeLength: change.rangeLength,
					text: change.text
				};
			}),
			reason,
		}));
		this._onDidChangeDocumentWithReason.fire(deepFreeze<vscode.TextDocumentChangeEvent>({
			document: data.document,
			contentChanges: events.changes.map((change) => {
				return {
					range: TypeConverters.Range.to(change.range),
					rangeOffset: change.rangeOffset,
					rangeLength: change.rangeLength,
					text: change.text
				};
			}),
			reason,
			detailedReason: events.detailedReason ? {
				source: events.detailedReason.source as string,
				metadata: events.detailedReason,
			} : undefined,
		}));
	}

	public setWordDefinitionFor(languageId: string, wordDefinition: RegExp | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setWordDefinitionFor(languageId=${languageId},wordDefinition=${wordDefinition})`);
		setWordDefinitionFor(languageId, wordDefinition);
		consoleObservableLogger.debug(`<<< Exiting setWordDefinitionFor(languageId=${languageId},wordDefinition=${wordDefinition})`);
	}
}
