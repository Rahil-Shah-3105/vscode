/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();

export const typescript = 'typescript';
export const typescriptreact = 'typescriptreact';
export const javascript = 'javascript';
export const javascriptreact = 'javascriptreact';
export const jsxTags = 'jsx-tags';

export const jsTsLanguageModes = [
	javascript,
	javascriptreact,
	typescript,
	typescriptreact,
];

export function isSupportedLanguageMode(doc: vscode.TextDocument) {
	logger.debug(`>>> Entering isSupportedLanguageMode(doc=${doc})`);
	logger.debug(`<<< Exiting isSupportedLanguageMode(doc=${doc})`);
	return vscode.languages.match([typescript, typescriptreact, javascript, javascriptreact], doc) > 0;
}

export function isTypeScriptDocument(doc: vscode.TextDocument) {
	logger.debug(`>>> Entering isTypeScriptDocument(doc=${doc})`);
	logger.debug(`<<< Exiting isTypeScriptDocument(doc=${doc})`);
	return vscode.languages.match([typescript, typescriptreact], doc) > 0;
}
