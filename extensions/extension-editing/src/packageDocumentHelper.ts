/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { getLocation, Location } from 'jsonc-parser';
import { implicitActivationEvent, redundantImplicitActivationEvent } from './constants';


export class PackageDocument {

	constructor(private document: vscode.TextDocument) { }

	public provideCompletionItems(position: vscode.Position, _token: vscode.CancellationToken): vscode.ProviderResult<vscode.CompletionItem[]> {
		const location = getLocation(this.document.getText(), this.document.offsetAt(position));

		if (location.path.length >= 2 && location.path[1] === 'configurationDefaults') {
			return this.provideLanguageOverridesCompletionItems(location, position);
		}

		return undefined;
	}

	public provideCodeActions(_range: vscode.Range, context: vscode.CodeActionContext, _token: vscode.CancellationToken): vscode.ProviderResult<vscode.CodeAction[]> {
		const codeActions: vscode.CodeAction[] = [];
		for (const diagnostic of context.diagnostics) {
			if (diagnostic.message === implicitActivationEvent || diagnostic.message === redundantImplicitActivationEvent) {
				const codeAction = new vscode.CodeAction(vscode.l10n.t("Remove activation event"), vscode.CodeActionKind.QuickFix);
				codeAction.edit = new vscode.WorkspaceEdit();
				const rangeForCharAfter = diagnostic.range.with(diagnostic.range.end, diagnostic.range.end.translate(0, 1));
				if (this.document.getText(rangeForCharAfter) === ',') {
					codeAction.edit.delete(this.document.uri, diagnostic.range.with(undefined, diagnostic.range.end.translate(0, 1)));
				} else {
					codeAction.edit.delete(this.document.uri, diagnostic.range);
				}
				codeActions.push(codeAction);
			}
		}
		return codeActions;
	}

	private provideLanguageOverridesCompletionItems(location: Location, position: vscode.Position): vscode.ProviderResult<vscode.CompletionItem[]> {
		let range = this.getReplaceRange(location, position);
		logger.debug(`provideLanguageOverridesCompletionItems(location=${location},position=${position}): range → ${range}`);
		const text = this.document.getText(range);
		logger.debug(`provideLanguageOverridesCompletionItems(location=${location},position=${position}): text → ${text}`);

		if (location.path.length === 2) {
		logger.debug(`>>> Entering provideLanguageOverridesCompletionItems(location=${location},position=${position})`);

			let snippet = '"[${1:language}]": {\n\t"$0"\n}';
			logger.debug(`provideLanguageOverridesCompletionItems(location=${location},position=${position}): snippet → ${snippet}`);

			// Suggestion model word matching includes quotes,
			// hence exclude the starting quote from the snippet and the range
			// ending quote gets replaced
			if (text && text.startsWith('"')) {
				range = new vscode.Range(new vscode.Position(range.start.line, range.start.character + 1), range.end);
				snippet = snippet.substring(1);
			}

			return Promise.resolve([this.newSnippetCompletionItem({
				label: vscode.l10n.t("Language specific editor settings"),
				documentation: vscode.l10n.t("Override editor settings for language"),
				snippet,
				range
			})]);
		}

		if (location.path.length === 3 && location.previousNode && typeof location.previousNode.value === 'string' && location.previousNode.value.startsWith('[')) {

			// Suggestion model word matching includes starting quote and open sqaure bracket
			// Hence exclude them from the proposal range
			range = new vscode.Range(new vscode.Position(range.start.line, range.start.character + 2), range.end);

			return vscode.languages.getLanguages().then(languages => {
				return languages.map(l => {

					// Suggestion model word matching includes closed sqaure bracket and ending quote
					// Hence include them in the proposal to replace
					return this.newSimpleCompletionItem(l, range, '', l + ']"');
				});
			});
		}
		logger.debug(`<<< Exiting provideLanguageOverridesCompletionItems(location=${location},position=${position})`);
		return Promise.resolve([]);
	}

	private getReplaceRange(location: Location, position: vscode.Position) {
		logger.debug(`>>> Entering getReplaceRange(location=${location},position=${position})`);
		const node = location.previousNode;
		if (node) {
			const nodeStart = this.document.positionAt(node.offset), nodeEnd = this.document.positionAt(node.offset + node.length);
			if (nodeStart.isBeforeOrEqual(position) && nodeEnd.isAfterOrEqual(position)) {
				return new vscode.Range(nodeStart, nodeEnd);
			}
		}
		return new vscode.Range(position, position);
	}

	private newSimpleCompletionItem(text: string, range: vscode.Range, description?: string, insertText?: string): vscode.CompletionItem {
		logger.debug(`>>> Entering newSimpleCompletionItem(text=${text},range=${range},description=${description},insertText=${insertText})`);
		const item = new vscode.CompletionItem(text);
		logger.debug(`newSimpleCompletionItem(text=${text},range=${range},description=${description},insertText=${insertText}): item → ${item}`);
		item.kind = vscode.CompletionItemKind.Value;
		item.detail = description;
		logger.debug(`newSimpleCompletionItem(text=${text},range=${range},description=${description},insertText=${insertText}): item.kind → ${item.kind}`);
		logger.debug(`newSimpleCompletionItem(text=${text},range=${range},description=${description},insertText=${insertText}): item.detail → ${item.detail}`);
		item.insertText = insertText ? insertText : text;
		logger.debug(`newSimpleCompletionItem(text=${text},range=${range},description=${description},insertText=${insertText}): item.insertText → ${item.insertText}`);
		item.range = range;
		logger.debug(`newSimpleCompletionItem(text=${text},range=${range},description=${description},insertText=${insertText}): item.range → ${item.range}`);
		return item;
	}

	private newSnippetCompletionItem(o: { label: string; documentation?: string; snippet: string; range: vscode.Range }): vscode.CompletionItem {
		logger.debug(`>>> Entering newSnippetCompletionItem(o=${o})`);
		const item = new vscode.CompletionItem(o.label);
		logger.debug(`newSnippetCompletionItem(o=${o}): item → ${item}`);
		item.kind = vscode.CompletionItemKind.Value;
		item.documentation = o.documentation;
		logger.debug(`newSnippetCompletionItem(o=${o}): item.kind → ${item.kind}`);
		logger.debug(`newSnippetCompletionItem(o=${o}): item.documentation → ${item.documentation}`);
		item.insertText = new vscode.SnippetString(o.snippet);
		item.range = o.range;
		logger.debug(`newSnippetCompletionItem(o=${o}): item.range → ${item.range}`);
		logger.debug(`<<< Exiting newSnippetCompletionItem(o=${o})`);
		return item;
	}
}
