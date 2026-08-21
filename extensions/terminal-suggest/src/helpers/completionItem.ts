/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import type { ICompletionResource } from '../types';
import logger from "../utils/logger.js";

export function createCompletionItem(cursorPosition: number, currentCommandString: string, commandResource: ICompletionResource, detail?: string, documentation?: string | vscode.MarkdownString, kind?: vscode.TerminalCompletionItemKind): vscode.TerminalCompletionItem {
	logger.debug(`>>> Entering createCompletionItem(cursorPosition=${cursorPosition},currentCommandString=${currentCommandString},commandResource=${commandResource},detail=${detail},documentation=${documentation},kind=${kind})`);
	const endsWithSpace = currentCommandString.endsWith(' ');
	logger.debug(`createCompletionItem(cursorPosition=${cursorPosition},currentCommandString=${currentCommandString},commandResource=${commandResource},detail=${detail},documentation=${documentation},kind=${kind}): endsWithSpace → ${endsWithSpace}`);
	const lastWord = endsWithSpace ? '' : currentCommandString.split(' ').at(-1) ?? '';
	logger.debug(`<<< Exiting createCompletionItem(cursorPosition=${cursorPosition},currentCommandString=${currentCommandString},commandResource=${commandResource},detail=${detail},documentation=${documentation},kind=${kind})`);
	return {
		label: commandResource.label,
		detail: detail ?? commandResource.detail ?? '',
		documentation,
		replacementRange: [cursorPosition - lastWord.length, cursorPosition],
		kind: kind ?? commandResource.kind ?? vscode.TerminalCompletionItemKind.Method
	};
}
