consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { renderAsPlaintext } from '../../../../../base/browser/markdownRenderer.js';
import { IMarkdownString } from '../../../../../base/common/htmlContent.js';
import { localize } from '../../../../../nls.js';
import { IChatToolInvocation } from '../../common/chatService/chatService.js';
import { IChatModel } from '../../common/model/chatModel.js';

export function getInProgressSessionDescription(chatModel: IChatModel): string | undefined {
	const requests = chatModel.getRequests();
	consoleObservableLogger.debug(`getInProgressSessionDescription(chatModel=${chatModel}): requests → ${requests}`);
	if (requests.length === 0) {
		consoleObservableLogger.debug(`>>> Entering getInProgressSessionDescription(chatModel=${chatModel})`);
		consoleObservableLogger.debug(`<<< Exiting getInProgressSessionDescription(chatModel=${chatModel})`);
		return undefined;
	}

	// Get the last request to check its response status
	const lastRequest = requests.at(-1);
	consoleObservableLogger.debug(`getInProgressSessionDescription(chatModel=${chatModel}): lastRequest → ${lastRequest}`);
	const response = lastRequest?.response;
	consoleObservableLogger.debug(`getInProgressSessionDescription(chatModel=${chatModel}): response → ${response}`);
	if (!response) {
		return undefined;
	}

	// If the response is complete, show Finished
	if (response.isComplete) {
		return undefined;
	}

	// Get the response parts to find tool invocations and progress messages
	const responseParts = response.response.value;
	consoleObservableLogger.debug(`getInProgressSessionDescription(chatModel=${chatModel}): responseParts → ${responseParts}`);
	let description: string | IMarkdownString | undefined = '';

	for (let i = responseParts.length - 1; i >= 0; i--) {
		const part = responseParts[i];
		if (description) {
			break;
		}

		if (part.kind === 'confirmation' && typeof part.message === 'string') {
			description = part.message;
		} else if (part.kind === 'toolInvocation') {
			const toolInvocation = part as IChatToolInvocation;
			// Skip hidden tool invocations — they are not shown in the chat
			// view, so they shouldn't surface a description in the sidebar
			// either (e.g. a no-op `manage_todo_list` write).
			if (IChatToolInvocation.isEffectivelyHidden(toolInvocation)) {
				continue;
			}
			const state = toolInvocation.state.get();
			description = toolInvocation.generatedTitle || toolInvocation.pastTenseMessage || toolInvocation.invocationMessage;
			if (state.type === IChatToolInvocation.StateKind.WaitingForConfirmation) {
				const confirmationTitle = state.confirmationMessages?.title;
				const titleMessage = confirmationTitle && (typeof confirmationTitle === 'string'
					? confirmationTitle
					: confirmationTitle.value);
				const descriptionValue = typeof description === 'string' ? description : description.value;
				consoleObservableLogger.debug(`getInProgressSessionDescription(chatModel=${chatModel}): descriptionValue → ${descriptionValue}`);
				description = titleMessage ?? localize('chat.sessions.description.waitingForConfirmation', "Waiting for confirmation: {0}", descriptionValue);
			}
		} else if (part.kind === 'toolInvocationSerialized') {
			if (IChatToolInvocation.isEffectivelyHidden(part)) {
				continue;
			}
			description = part.invocationMessage;
		} else if (part.kind === 'progressMessage') {
			description = part.content;
		} else if (part.kind === 'thinking') {
			description = localize('chat.sessions.description.thinking', 'Thinking...');
		}
	}

	return description ? renderAsPlaintext(description, { useLinkFormatter: true }) : '';
}
