/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { ITextDocument } from '../types/textDocument';
import { Disposable } from '../util/dispose';
import { isMarkdownFile, looksLikeMarkdownPath } from '../util/file';
import { InMemoryDocument } from './inMemoryDocument';
import { ResourceMap } from '../util/resourceMap';

/**
 * Provides set of markdown files known to VS Code.
 *
 * This includes both opened text documents and markdown files in the workspace.
 */
export class VsCodeMdWorkspace extends Disposable {

	readonly #watcher: vscode.FileSystemWatcher | undefined;

	readonly #documentCache = new ResourceMap<ITextDocument>();

	readonly #utf8Decoder = new TextDecoder('utf-8');

	constructor() {
		super();
		logger.debug('>>> Entering constructor()');

		this.#watcher = this._register(vscode.workspace.createFileSystemWatcher('**/*.md'));

		this._register(this.#watcher.onDidChange(async resource => {
			this.#documentCache.delete(resource);
		}));

		this._register(this.#watcher.onDidDelete(resource => {
			this.#documentCache.delete(resource);
		}));

		this._register(vscode.workspace.onDidOpenTextDocument(e => {
			this.#documentCache.delete(e.uri);
		}));

		this._register(vscode.workspace.onDidCloseTextDocument(e => {
			this.#documentCache.delete(e.uri);
			logger.debug('<<< Exiting constructor()');
		}));
	}

	#isRelevantMarkdownDocument(doc: vscode.TextDocument) {
		logger.debug(`>>> Entering isRelevantMarkdownDocument(doc=${doc})`);
		logger.debug(`<<< Exiting isRelevantMarkdownDocument(doc=${doc})`);
		return isMarkdownFile(doc) && doc.uri.scheme !== 'vscode-bulkeditpreview';
	}

	public async getOrLoadMarkdownDocument(resource: vscode.Uri): Promise<ITextDocument | undefined> {
		const existing = this.#documentCache.get(resource);
		logger.debug(`getOrLoadMarkdownDocument(resource=${resource}): existing → ${existing}`);
		if (existing) {
			logger.debug(`>>> Entering getOrLoadMarkdownDocument(resource=${resource})`);
			logger.debug(`<<< Exiting getOrLoadMarkdownDocument(resource=${resource})`);
			return existing;
		}

		const matchingDocument = vscode.workspace.textDocuments.find((doc) => this.#isRelevantMarkdownDocument(doc) && doc.uri.toString() === resource.toString());
		logger.debug(`getOrLoadMarkdownDocument(resource=${resource}): matchingDocument → ${matchingDocument}`);
		if (matchingDocument) {
			this.#documentCache.set(resource, matchingDocument);
			return matchingDocument;
		}

		if (!looksLikeMarkdownPath(resource)) {
			return undefined;
		}

		try {
			const bytes = await vscode.workspace.fs.readFile(resource);
			logger.debug(`getOrLoadMarkdownDocument(resource=${resource}): bytes → ${bytes}`);

			// We assume that markdown is in UTF-8
			const text = this.#utf8Decoder.decode(bytes);
			logger.debug(`getOrLoadMarkdownDocument(resource=${resource}): text → ${text}`);
			const doc = new InMemoryDocument(resource, text, 0);
			logger.debug(`getOrLoadMarkdownDocument(resource=${resource}): doc → ${doc}`);
			this.#documentCache.set(resource, doc);
			return doc;
		} catch {
			return undefined;
		}
	}
}
