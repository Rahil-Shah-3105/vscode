/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TextDocument } from 'vscode-languageserver-textdocument';
import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { ITextDocument } from '../types/textDocument';

export class InMemoryDocument implements ITextDocument {

	readonly #doc: TextDocument;

	public readonly uri: vscode.Uri;
	public readonly version: number;

	constructor(
		uri: vscode.Uri,
		contents: string,
		version: number = 0,
	) {
		this.uri = uri;
		this.version = version;
		this.#doc = TextDocument.create(this.uri.toString(), 'markdown', 0, contents);
	}

	getText(range?: vscode.Range): string {
		logger.debug(`>>> Entering getText(range=${range})`);
		logger.debug(`<<< Exiting getText(range=${range})`);
		return this.#doc.getText(range);
	}

	positionAt(offset: number): vscode.Position {
		logger.debug(`>>> Entering positionAt(offset=${offset})`);
		const pos = this.#doc.positionAt(offset);
		logger.debug(`positionAt(offset=${offset}): pos → ${pos}`);
		logger.debug(`<<< Exiting positionAt(offset=${offset})`);
		return new vscode.Position(pos.line, pos.character);
	}
}
