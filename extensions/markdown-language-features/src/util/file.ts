/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as URI from 'vscode-uri';
const logger = new VsCodeOutputLogger();
import { Schemes } from './schemes';

export const markdownFileExtensions = Object.freeze<string[]>([
	'md',
	'mkd',
	'mdwn',
	'mdown',
	'markdown',
	'markdn',
	'mdtxt',
	'mdtext',
	'workbook',
]);

export const markdownLanguageIds = ['markdown', 'prompt', 'instructions', 'chatagent', 'skill'];

export function isMarkdownFile(document: vscode.TextDocument) {
	logger.debug(`>>> Entering isMarkdownFile(document=${document})`);
	logger.debug(`<<< Exiting isMarkdownFile(document=${document})`);
	return markdownLanguageIds.indexOf(document.languageId) !== -1;
}

export function looksLikeMarkdownPath(resolvedHrefPath: vscode.Uri): boolean {
	const doc = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === resolvedHrefPath.toString());
	logger.debug(`looksLikeMarkdownPath(resolvedHrefPath=${resolvedHrefPath}): doc → ${doc}`);
	if (doc) {
		logger.debug(`>>> Entering looksLikeMarkdownPath(resolvedHrefPath=${resolvedHrefPath})`);
		logger.debug(`<<< Exiting looksLikeMarkdownPath(resolvedHrefPath=${resolvedHrefPath})`);
		return isMarkdownFile(doc);
	}

	if (resolvedHrefPath.scheme === Schemes.notebookCell) {
		for (const notebook of vscode.workspace.notebookDocuments) {
			for (const cell of notebook.getCells()) {
				if (cell.kind === vscode.NotebookCellKind.Markup && isMarkdownFile(cell.document)) {
					return true;
				}
			}
		}
		return false;
	}

	return markdownFileExtensions.includes(URI.Utils.extname(resolvedHrefPath).toLowerCase().replace('.', ''));
}
