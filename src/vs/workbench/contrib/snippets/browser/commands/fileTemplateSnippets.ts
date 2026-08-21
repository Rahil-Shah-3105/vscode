consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { groupBy, isFalsyOrEmpty } from '../../../../../base/common/arrays.js';
import { compare } from '../../../../../base/common/strings.js';
import { getCodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { SnippetController2 } from '../../../../../editor/contrib/snippet/browser/snippetController2.js';
import { localize, localize2 } from '../../../../../nls.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputService, IQuickPickItem, IQuickPickSeparator } from '../../../../../platform/quickinput/common/quickInput.js';
import { SnippetsAction } from './abstractSnippetsActions.js';
import { ISnippetsService } from '../snippets.js';
import { Snippet } from '../snippetsFile.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';

export class ApplyFileSnippetAction extends SnippetsAction {

	static readonly Id = 'workbench.action.populateFileFromSnippet';

	constructor() {
		super({
			id: ApplyFileSnippetAction.Id,
			title: localize2('label', "Fill File with Snippet"),
			f1: true,
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const snippetService = accessor.get(ISnippetsService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): snippetService → ${snippetService}`);
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): quickInputService → ${quickInputService}`);
		const editorService = accessor.get(IEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): editorService → ${editorService}`);
		const langService = accessor.get(ILanguageService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): langService → ${langService}`);

		const editor = getCodeEditor(editorService.activeTextEditorControl);
		consoleObservableLogger.debug(`run(accessor=${accessor}): editor → ${editor}`);
		if (!editor || !editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return;
		}

		const resourceUri = editor.getModel().uri;
		consoleObservableLogger.debug(`run(accessor=${accessor}): resourceUri → ${resourceUri}`);
		const snippets = await snippetService.getSnippets(undefined, resourceUri, { fileTemplateSnippets: true, noRecencySort: true, includeNoPrefixSnippets: true });
		consoleObservableLogger.debug(`run(accessor=${accessor}): snippets → ${snippets}`);
		if (snippets.length === 0) {
			return;
		}

		const selection = await this._pick(quickInputService, langService, snippets);
		consoleObservableLogger.debug(`run(accessor=${accessor}): selection → ${selection}`);
		if (!selection) {
			return;
		}

		if (editor.hasModel()) {
			// set language before applying so snippet comment variables resolve against this language
			editor.getModel().setLanguage(langService.createById(selection.langId), ApplyFileSnippetAction.Id);

			// apply snippet edit -> replaces everything
			SnippetController2.get(editor)?.apply([{
				range: editor.getModel().getFullModelRange(),
				template: selection.snippet.body
			}]);

			editor.focus();
		}
	}

	private async _pick(quickInputService: IQuickInputService, langService: ILanguageService, snippets: Snippet[]) {
	consoleObservableLogger.debug(`>>> Entering _pick(quickInputService=${quickInputService},langService=${langService},snippets=${snippets})`);

		// spread snippet onto each language it supports
		type SnippetAndLanguage = { langId: string; snippet: Snippet };
		const all: SnippetAndLanguage[] = [];
		for (const snippet of snippets) {
			if (isFalsyOrEmpty(snippet.scopes)) {
				all.push({ langId: '', snippet });
			} else {
				for (const langId of snippet.scopes) {
					all.push({ langId, snippet });
				}
			}
		}

		type SnippetAndLanguagePick = IQuickPickItem & { snippet: SnippetAndLanguage };
		const picks: (SnippetAndLanguagePick | IQuickPickSeparator)[] = [];

		const groups = groupBy(all, (a, b) => compare(a.langId, b.langId));
		consoleObservableLogger.debug(`_pick(quickInputService=${quickInputService},langService=${langService},snippets=${snippets}): groups → ${groups}`);

		for (const group of groups) {
			let first = true;
			consoleObservableLogger.debug(`_pick(quickInputService=${quickInputService},langService=${langService},snippets=${snippets}): first → ${first}`);
			for (const item of group) {

				if (first) {
					picks.push({
						type: 'separator',
						label: langService.getLanguageName(item.langId) ?? item.langId
					});
					first = false;
				}

				picks.push({
					snippet: item,
					label: item.snippet.prefix || item.snippet.name,
					detail: item.snippet.description
				});
			}
		}

		const pick = await quickInputService.pick(picks, {
			placeHolder: localize('placeholder', 'Select a snippet'),
			matchOnDetail: true,
		});

		consoleObservableLogger.debug(`_pick(quickInputService=${quickInputService},langService=${langService},snippets=${snippets}): pick → ${pick}`);
		consoleObservableLogger.debug(`<<< Exiting _pick(quickInputService=${quickInputService},langService=${langService},snippets=${snippets})`);
		return pick?.snippet;
	}
}
