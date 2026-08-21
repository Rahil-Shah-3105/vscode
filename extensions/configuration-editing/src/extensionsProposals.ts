/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";


export async function provideInstalledExtensionProposals(existing: string[], additionalText: string, range: vscode.Range, includeBuiltinExtensions: boolean): Promise<vscode.CompletionItem[] | vscode.CompletionList> {
	if (Array.isArray(existing)) {
		logger.debug(`>>> Entering provideInstalledExtensionProposals(existing=${existing},additionalText=${additionalText},range=${range},includeBuiltinExtensions=${includeBuiltinExtensions})`);
		const extensions = includeBuiltinExtensions ? vscode.extensions.all : vscode.extensions.all.filter(e => !(e.id.startsWith('vscode.') || e.id === 'Microsoft.vscode-markdown'));
		const knownExtensionProposals = extensions.filter(e => existing.indexOf(e.id) === -1);
		logger.debug(`provideInstalledExtensionProposals(existing=${existing},additionalText=${additionalText},range=${range},includeBuiltinExtensions=${includeBuiltinExtensions}): extensions → ${extensions}`);
		if (knownExtensionProposals.length) {
			return knownExtensionProposals.map(e => {
				const item = new vscode.CompletionItem(e.id);
				const insertText = `"${e.id}"${additionalText}`;
				item.kind = vscode.CompletionItemKind.Value;
				item.insertText = insertText;
				item.range = range;
				item.filterText = insertText;
				return item;
			});
		} else {
			const example = new vscode.CompletionItem(vscode.l10n.t("Example"));
			logger.debug(`provideInstalledExtensionProposals(existing=${existing},additionalText=${additionalText},range=${range},includeBuiltinExtensions=${includeBuiltinExtensions}): example → ${example}`);
			example.insertText = '"vscode.csharp"';
			example.kind = vscode.CompletionItemKind.Value;
			example.range = range;
			return [example];
		}
	}
	logger.debug(`provideInstalledExtensionProposals(existing=${existing},additionalText=${additionalText},range=${range},includeBuiltinExtensions=${includeBuiltinExtensions}): example.range → ${example.range}`);
	return [];
}
