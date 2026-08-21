/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../base/common/event.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import * as extHostProtocol from './extHost.protocol.js';
import { ExtHostNotebookController } from './extHostNotebook.js';
import { NotebookDocumentMetadata } from '../../contrib/notebook/common/notebookCommon.js';
import { SerializableObjectWithBuffers } from '../../services/extensions/common/proxyIdentifier.js';
import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();

export class ExtHostNotebookDocuments implements extHostProtocol.ExtHostNotebookDocumentsShape {

	private readonly _onDidSaveNotebookDocument = new Emitter<vscode.NotebookDocument>();
	readonly onDidSaveNotebookDocument = this._onDidSaveNotebookDocument.event;

	private readonly _onDidChangeNotebookDocument = new Emitter<vscode.NotebookDocumentChangeEvent>();
	readonly onDidChangeNotebookDocument = this._onDidChangeNotebookDocument.event;

	constructor(
		private readonly _notebooksAndEditors: ExtHostNotebookController,
	) { }

	$acceptModelChanged(uri: UriComponents, event: SerializableObjectWithBuffers<extHostProtocol.NotebookCellsChangedEventDto>, isDirty: boolean, newMetadata?: NotebookDocumentMetadata): void {
		consoleObservableLogger.debug(`>>> Entering $acceptModelChanged(uri=${uri},event=${event},isDirty=${isDirty},newMetadata=${newMetadata})`);
		const document = this._notebooksAndEditors.getNotebookDocument(URI.revive(uri));
		consoleObservableLogger.debug(`$acceptModelChanged(uri=${uri},event=${event},isDirty=${isDirty},newMetadata=${newMetadata}): document → ${document}`);
		const e = document.acceptModelChanged(event.value, isDirty, newMetadata);
		consoleObservableLogger.debug(`$acceptModelChanged(uri=${uri},event=${event},isDirty=${isDirty},newMetadata=${newMetadata}): e → ${e}`);
		this._onDidChangeNotebookDocument.fire(e);
		consoleObservableLogger.debug(`<<< Exiting $acceptModelChanged(uri=${uri},event=${event},isDirty=${isDirty},newMetadata=${newMetadata})`);
	}

	$acceptDirtyStateChanged(uri: UriComponents, isDirty: boolean): void {
		consoleObservableLogger.debug(`>>> Entering $acceptDirtyStateChanged(uri=${uri},isDirty=${isDirty})`);
		const document = this._notebooksAndEditors.getNotebookDocument(URI.revive(uri));
		consoleObservableLogger.debug(`$acceptDirtyStateChanged(uri=${uri},isDirty=${isDirty}): document → ${document}`);
		document.acceptDirty(isDirty);
		consoleObservableLogger.debug(`<<< Exiting $acceptDirtyStateChanged(uri=${uri},isDirty=${isDirty})`);
	}

	$acceptModelSaved(uri: UriComponents): void {
		consoleObservableLogger.debug(`>>> Entering $acceptModelSaved(uri=${uri})`);
		const document = this._notebooksAndEditors.getNotebookDocument(URI.revive(uri));
		consoleObservableLogger.debug(`$acceptModelSaved(uri=${uri}): document → ${document}`);
		this._onDidSaveNotebookDocument.fire(document.apiNotebook);
		consoleObservableLogger.debug(`<<< Exiting $acceptModelSaved(uri=${uri})`);
	}
}
