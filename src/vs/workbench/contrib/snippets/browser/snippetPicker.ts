/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ISnippetsService } from './snippets.js';
import { Snippet, SnippetSource } from './snippetsFile.js';
import { IQuickPickItem, IQuickInputService, QuickPickInput } from '../../../../platform/quickinput/common/quickInput.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Event } from '../../../../base/common/event.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';

export async function pickSnippet(accessor: ServicesAccessor, languageIdOrSnippets: string | Snippet[], resourceUri?: URI): Promise<Snippet | undefined> {

	const snippetService = accessor.get(ISnippetsService);
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): snippetService → ${snippetService}`);
	const quickInputService = accessor.get(IQuickInputService);
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): quickInputService → ${quickInputService}`);

	interface ISnippetPick extends IQuickPickItem {
		snippet: Snippet;
	}

	let snippets: Snippet[];
	if (Array.isArray(languageIdOrSnippets)) {
		consoleObservableLogger.debug(`>>> Entering pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri})`);
		consoleObservableLogger.debug(`<<< Exiting pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri})`);
		snippets = languageIdOrSnippets;
	} else {
		snippets = (await snippetService.getSnippets(languageIdOrSnippets, resourceUri, { includeDisabledSnippets: true, includeNoPrefixSnippets: true }));
	}

	snippets.sort((a, b) => a.snippetSource - b.snippetSource);

	const makeSnippetPicks = () => {
		consoleObservableLogger.debug('>>> Entering makeSnippetPicks()');
		const result: QuickPickInput<ISnippetPick>[] = [];
		let prevSnippet: Snippet | undefined;
		for (const snippet of snippets) {
			const pick: ISnippetPick = {
				label: snippet.prefix || snippet.name,
				detail: snippet.description || snippet.body,
				snippet
			};
			if (!prevSnippet || prevSnippet.snippetSource !== snippet.snippetSource || prevSnippet.source !== snippet.source) {
				let label = '';
				switch (snippet.snippetSource) {
					case SnippetSource.User:
						label = nls.localize('sep.userSnippet', "User Snippets");
						consoleObservableLogger.debug(`makeSnippetPicks(): label → ${label}`);
						break;
					case SnippetSource.Extension:
						label = snippet.source;
						break;
					case SnippetSource.Workspace:
						label = nls.localize('sep.workspaceSnippet', "Workspace Snippets");
						break;
				}
				result.push({ type: 'separator', label });
			}

			if (snippet.snippetSource === SnippetSource.Extension) {
				const isEnabled = snippetService.isEnabled(snippet);
				consoleObservableLogger.debug(`makeSnippetPicks(): isEnabled → ${isEnabled}`);
				if (isEnabled) {
					pick.buttons = [{
						iconClass: ThemeIcon.asClassName(Codicon.eyeClosed),
						tooltip: nls.localize('disableSnippet', 'Hide from IntelliSense')
					}];
				} else {
					consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): pick.buttons → ${pick.buttons}`);
					pick.description = nls.localize('isDisabled', "(hidden from IntelliSense)");
					pick.buttons = [{
						iconClass: ThemeIcon.asClassName(Codicon.eye),
						tooltip: nls.localize('enable.snippet', 'Show in IntelliSense')
					}];
				}
			}

			consoleObservableLogger.debug(`makeSnippetPicks(): pick.buttons → ${pick.buttons}`);
			result.push(pick);
			prevSnippet = snippet;
		}
		consoleObservableLogger.debug(`makeSnippetPicks(): prevSnippet → ${prevSnippet}`);
		return result;
	};

	const disposables = new DisposableStore();
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): disposables → ${disposables}`);
	const picker = disposables.add(quickInputService.createQuickPick<ISnippetPick>({ useSeparators: true }));
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): picker → ${picker}`);
	picker.placeholder = nls.localize('pick.placeholder', "Select a snippet");
	picker.matchOnDetail = true;
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): picker.matchOnDetail → ${picker.matchOnDetail}`);
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): picker.ignoreFocusOut → ${picker.ignoreFocusOut}`);
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): picker.keepScrollPosition → ${picker.keepScrollPosition}`);
	picker.ignoreFocusOut = false;
	picker.keepScrollPosition = true;
	disposables.add(picker.onDidTriggerItemButton(ctx => {
		const isEnabled = snippetService.isEnabled(ctx.item.snippet);
		consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): isEnabled → ${isEnabled}`);
		snippetService.updateEnablement(ctx.item.snippet, !isEnabled);
		picker.items = makeSnippetPicks();
	}));
	picker.items = makeSnippetPicks();
	if (!picker.items.length) {
		picker.validationMessage = nls.localize('pick.noSnippetAvailable', "No snippet available");
	}
	picker.show();

	// wait for an item to be picked or the picker to become hidden
	await Promise.race([Event.toPromise(picker.onDidAccept), Event.toPromise(picker.onDidHide)]);
	const result = picker.selectedItems[0]?.snippet;
	consoleObservableLogger.debug(`pickSnippet(accessor=${accessor},languageIdOrSnippets=${languageIdOrSnippets},resourceUri=${resourceUri}): result → ${result}`);
	disposables.dispose();
	return result;
}
