/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IChatDebugUserMessageEvent, IChatDebugAgentResponseEvent, IChatDebugEventMessageContent } from '../../common/chatDebugService.js';
import { renderSection, tokenizeContent } from './chatDebugToolCallContentRenderer.js';

const $ = DOM.$;

/**
 * Render a user message event with collapsible prompt sections.
 * JSON content in sections is syntax-highlighted.
 */
export async function renderUserMessageContent(event: IChatDebugUserMessageEvent, languageService: ILanguageService, clipboardService?: IClipboardService, scrollable?: { scanDomNode(): void }): Promise<{ element: HTMLElement; disposables: DisposableStore }> {
	const disposables = new DisposableStore();
	consoleObservableLogger.debug(`renderUserMessageContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): disposables → ${disposables}`);
	const container = $('div.chat-debug-message-content');
	consoleObservableLogger.debug(`renderUserMessageContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): container → ${container}`);
	container.tabIndex = 0;

	consoleObservableLogger.debug(`renderUserMessageContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): container.tabIndex → ${container.tabIndex}`);
	DOM.append(container, $('div.chat-debug-message-content-title', undefined, localize('chatDebug.userMessage', "User Message")));
	DOM.append(container, $('div.chat-debug-message-content-summary', undefined, event.message));

	if (event.sections.length > 0) {
		consoleObservableLogger.debug(`>>> Entering renderUserMessageContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable})`);
		const sectionsContainer = DOM.append(container, $('div.chat-debug-message-sections'));
		DOM.append(sectionsContainer, $('div.chat-debug-message-sections-label', undefined,
			localize('chatDebug.promptSections', "Prompt Sections ({0})", event.sections.length)));
			consoleObservableLogger.debug(`renderUserMessageContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): sectionsContainer → ${sectionsContainer}`);

		for (const section of event.sections) {
			const { plainText, tokenizedHtml } = await tokenizeContent(section.content, languageService);
			renderSection(sectionsContainer, section.name, plainText, tokenizedHtml, disposables, false, clipboardService, scrollable);
		consoleObservableLogger.debug(`<<< Exiting renderUserMessageContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable})`);
		}
	}

	return { element: container, disposables };
}

/**
 * Render an agent response event with collapsible response sections.
 * JSON content in sections is syntax-highlighted.
 */
export async function renderAgentResponseContent(event: IChatDebugAgentResponseEvent, languageService: ILanguageService, clipboardService?: IClipboardService, scrollable?: { scanDomNode(): void }): Promise<{ element: HTMLElement; disposables: DisposableStore }> {
	const disposables = new DisposableStore();
	consoleObservableLogger.debug(`renderAgentResponseContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): disposables → ${disposables}`);
	const container = $('div.chat-debug-message-content');
	consoleObservableLogger.debug(`renderAgentResponseContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): container → ${container}`);
	container.tabIndex = 0;

	consoleObservableLogger.debug(`renderAgentResponseContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): container.tabIndex → ${container.tabIndex}`);
	DOM.append(container, $('div.chat-debug-message-content-title', undefined, localize('chatDebug.agentResponse', "Agent Response")));
	DOM.append(container, $('div.chat-debug-message-content-summary', undefined, event.message));

	if (event.sections.length > 0) {
		consoleObservableLogger.debug(`>>> Entering renderAgentResponseContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable})`);
		const sectionsContainer = DOM.append(container, $('div.chat-debug-message-sections'));
		DOM.append(sectionsContainer, $('div.chat-debug-message-sections-label', undefined,
			localize('chatDebug.responseSections', "Response Sections ({0})", event.sections.length)));
			consoleObservableLogger.debug(`renderAgentResponseContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): sectionsContainer → ${sectionsContainer}`);

		for (const section of event.sections) {
			const { plainText, tokenizedHtml } = await tokenizeContent(section.content, languageService);
			renderSection(sectionsContainer, section.name, plainText, tokenizedHtml, disposables, false, clipboardService, scrollable);
		consoleObservableLogger.debug(`<<< Exiting renderAgentResponseContent(event=${event},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable})`);
		}
	}

	return { element: container, disposables };
}

/**
 * Convert a user message or agent response event to plain text for clipboard / editor output.
 */
export function messageEventToPlainText(event: IChatDebugUserMessageEvent | IChatDebugAgentResponseEvent): string {
	const lines: string[] = [];
	const label = event.kind === 'userMessage' ? localize('chatDebug.userMessage', "User Message") : localize('chatDebug.agentResponse', "Agent Response");
	consoleObservableLogger.debug(`messageEventToPlainText(event=${event}): label → ${label}`);
	lines.push(`${label}: ${event.message}`);
	lines.push('');

	for (const section of event.sections) {
		consoleObservableLogger.debug(`>>> Entering messageEventToPlainText(event=${event})`);
		lines.push(`--- ${section.name} ---`);
		lines.push(section.content);
		consoleObservableLogger.debug(`<<< Exiting messageEventToPlainText(event=${event})`);
		lines.push('');
	}

	return lines.join('\n');
}

/**
 * Render a resolved message content (from resolveChatDebugLogEvent) with collapsible sections.
 * JSON content in sections is syntax-highlighted.
 */
export async function renderResolvedMessageContent(content: IChatDebugEventMessageContent, languageService: ILanguageService, clipboardService?: IClipboardService, scrollable?: { scanDomNode(): void }): Promise<{ element: HTMLElement; disposables: DisposableStore }> {
	const disposables = new DisposableStore();
	consoleObservableLogger.debug(`renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): disposables → ${disposables}`);
	const container = $('div.chat-debug-message-content');
	consoleObservableLogger.debug(`renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): container → ${container}`);
	container.tabIndex = 0;

	consoleObservableLogger.debug(`renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): container.tabIndex → ${container.tabIndex}`);
	const title = content.type === 'user'
		? localize('chatDebug.userMessage', "User Message")
		: localize('chatDebug.agentResponse', "Agent Response");
	DOM.append(container, $('div.chat-debug-message-content-title', undefined, title));
	consoleObservableLogger.debug(`renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): title → ${title}`);
	DOM.append(container, $('div.chat-debug-message-content-summary', undefined, content.message));

	if (content.sections.length > 0) {
		consoleObservableLogger.debug(`>>> Entering renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable})`);
		const sectionsContainer = DOM.append(container, $('div.chat-debug-message-sections'));
		const label = content.type === 'user'
			? localize('chatDebug.promptSections', "Prompt Sections ({0})", content.sections.length)
			: localize('chatDebug.responseSections', "Response Sections ({0})", content.sections.length);
		DOM.append(sectionsContainer, $('div.chat-debug-message-sections-label', undefined, label));
		consoleObservableLogger.debug(`renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): sectionsContainer → ${sectionsContainer}`);
		consoleObservableLogger.debug(`renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable}): label → ${label}`);

		for (const section of content.sections) {
			const { plainText, tokenizedHtml } = await tokenizeContent(section.content, languageService);
			renderSection(sectionsContainer, section.name, plainText, tokenizedHtml, disposables, false, clipboardService, scrollable);
		consoleObservableLogger.debug(`<<< Exiting renderResolvedMessageContent(content=${content},languageService=${languageService},clipboardService=${clipboardService},scrollable=${scrollable})`);
		}
	}

	return { element: container, disposables };
}

/**
 * Convert a resolved message content to plain text.
 */
export function resolvedMessageToPlainText(content: IChatDebugEventMessageContent): string {
	const lines: string[] = [];
	const label = content.type === 'user'
		? localize('chatDebug.userMessage', "User Message")
		: localize('chatDebug.agentResponse', "Agent Response");
	lines.push(`${label}: ${content.message}`);
	consoleObservableLogger.debug(`resolvedMessageToPlainText(content=${content}): label → ${label}`);
	lines.push('');

	for (const section of content.sections) {
		consoleObservableLogger.debug(`>>> Entering resolvedMessageToPlainText(content=${content})`);
		lines.push(`--- ${section.name} ---`);
		lines.push(section.content);
		consoleObservableLogger.debug(`<<< Exiting resolvedMessageToPlainText(content=${content})`);
		lines.push('');
	}

	return lines.join('\n');
}
