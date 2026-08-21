consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { Position } from '../../../../../editor/common/core/position.js';
import { EditorContextKeys } from '../../../../../editor/common/editorContextKeys.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { SnippetController2 } from '../../../../../editor/contrib/snippet/browser/snippetController2.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { SnippetEditorAction } from './abstractSnippetsActions.js';
import { pickSnippet } from '../snippetPicker.js';
import { Snippet } from '../snippetsFile.js';
import { ISnippetsService } from '../snippets.js';
import { localize2 } from '../../../../../nls.js';

export async function getSurroundableSnippets(snippetsService: ISnippetsService, model: ITextModel, position: Position, includeDisabledSnippets: boolean): Promise<Snippet[]> {
consoleObservableLogger.debug(`>>> Entering getSurroundableSnippets(snippetsService=${snippetsService},model=${model},position=${position},includeDisabledSnippets=${includeDisabledSnippets})`);

	const { lineNumber, column } = position;
	model.tokenization.tokenizeIfCheap(lineNumber);
	const languageId = model.getLanguageIdAtPosition(lineNumber, column);
	consoleObservableLogger.debug(`getSurroundableSnippets(snippetsService=${snippetsService},model=${model},position=${position},includeDisabledSnippets=${includeDisabledSnippets}): languageId → ${languageId}`);

	const allSnippets = await snippetsService.getSnippets(languageId, model.uri, { includeNoPrefixSnippets: true, includeDisabledSnippets });
	consoleObservableLogger.debug(`getSurroundableSnippets(snippetsService=${snippetsService},model=${model},position=${position},includeDisabledSnippets=${includeDisabledSnippets}): allSnippets → ${allSnippets}`);
	return allSnippets.filter(snippet => snippet.usesSelection);
}

export class SurroundWithSnippetEditorAction extends SnippetEditorAction {

	static readonly options = {
		id: 'editor.action.surroundWithSnippet',
		title: localize2('label', "Surround with Snippet...")
	};

	constructor() {
		super({
			...SurroundWithSnippetEditorAction.options,
			precondition: ContextKeyExpr.and(
				EditorContextKeys.writable,
				EditorContextKeys.hasNonEmptySelection
			),
			f1: true,
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor) {
		consoleObservableLogger.debug(`>>> Entering runEditorCommand(accessor=${accessor},editor=${editor})`);
		if (!editor.hasModel()) {
			return;
		}

		const instaService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`runEditorCommand(accessor=${accessor},editor=${editor}): instaService → ${instaService}`);
		const snippetsService = accessor.get(ISnippetsService);
		consoleObservableLogger.debug(`runEditorCommand(accessor=${accessor},editor=${editor}): snippetsService → ${snippetsService}`);
		const clipboardService = accessor.get(IClipboardService);
		consoleObservableLogger.debug(`runEditorCommand(accessor=${accessor},editor=${editor}): clipboardService → ${clipboardService}`);

		const model = editor.getModel();
		consoleObservableLogger.debug(`runEditorCommand(accessor=${accessor},editor=${editor}): model → ${model}`);
		const snippets = await getSurroundableSnippets(snippetsService, model, editor.getPosition(), true);
		consoleObservableLogger.debug(`runEditorCommand(accessor=${accessor},editor=${editor}): snippets → ${snippets}`);
		if (!snippets.length) {
			return;
		}

		const snippet = await instaService.invokeFunction(pickSnippet, snippets, model.uri);
		consoleObservableLogger.debug(`runEditorCommand(accessor=${accessor},editor=${editor}): snippet → ${snippet}`);
		if (!snippet) {
			return;
		}

		let clipboardText: string | undefined;
		if (snippet.needsClipboard) {
			clipboardText = await clipboardService.readText();
		}

		editor.focus();
		SnippetController2.get(editor)?.insert(snippet.codeSnippet, { clipboardText });
		snippetsService.updateUsageTimestamp(snippet);
		consoleObservableLogger.debug(`<<< Exiting runEditorCommand(accessor=${accessor},editor=${editor})`);
	}
}
