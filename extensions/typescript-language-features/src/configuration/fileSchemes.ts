/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { isWeb } from '../utils/platform';

export const file = 'file';
export const untitled = 'untitled';
export const git = 'git';
export const github = 'github';
export const azurerepos = 'azurerepos';
export const chatEditingTextModel = 'chat-editing-text-model';

/** Live share scheme */
export const vsls = 'vsls';
export const walkThroughSnippet = 'walkThroughSnippet';
export const vscodeNotebookCell = 'vscode-notebook-cell';
export const officeScript = 'office-script';

/** Used for code blocks in chat by vs code core */
export const chatCodeBlock = 'vscode-chat-code-block';

export function getSemanticSupportedSchemes() {
	logger.debug('>>> Entering getSemanticSupportedSchemes()');
	const alwaysSupportedSchemes = [
		untitled,
		walkThroughSnippet,
		vscodeNotebookCell,
		chatCodeBlock,
	];

	if (isWeb()) {
	logger.debug('<<< Exiting getSemanticSupportedSchemes()');
		return [
			...(vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.scheme),
			...alwaysSupportedSchemes,
		];
	}

	return [
		file,
		...alwaysSupportedSchemes,
	];
}

/**
 * File scheme for which JS/TS language feature should be disabled
 */
export const disabledSchemes = new Set([
	git,
	vsls,
	github,
	azurerepos,
	chatEditingTextModel,
]);

export function isOfScheme(uri: vscode.Uri, ...schemes: string[]): boolean {
	logger.debug(`>>> Entering isOfScheme(uri=${uri},schemes=${schemes})`);
	const normalizedUriScheme = uri.scheme.toLowerCase();
	logger.debug(`isOfScheme(uri=${uri},schemes=${schemes}): normalizedUriScheme → ${normalizedUriScheme}`);
	return schemes.some(scheme => normalizedUriScheme === scheme);
}
