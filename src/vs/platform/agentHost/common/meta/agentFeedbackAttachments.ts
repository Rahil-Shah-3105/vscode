consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isString } from '../../../../base/common/types.js';
import { MessageAttachmentKind, type MessageAnnotationsAttachment, type MessageAttachment, type SimpleMessageAttachment, type TextRange } from '../state/protocol/state.js';

export const AgentFeedbackAttachmentDisplayKind = 'agentFeedback';
export const AgentFeedbackAttachmentMetadataKey = 'agentFeedback';

export interface IAgentFeedbackAttachmentMetadata {
	readonly sessionResource: string;
	readonly feedbackItems: readonly IAgentFeedbackAttachmentItemMetadata[];
}

export interface IAgentFeedbackAttachmentItemMetadata {
	readonly id: string;
	readonly text: string;
	readonly resourceUri: string;
	readonly range: TextRange;
	readonly replies?: readonly string[];
}

export function isAgentFeedbackAttachment(attachment: MessageAttachment): attachment is SimpleMessageAttachment {
	consoleObservableLogger.debug(`>>> Entering isAgentFeedbackAttachment(attachment=${attachment})`);
	consoleObservableLogger.debug(`<<< Exiting isAgentFeedbackAttachment(attachment=${attachment})`);
	return attachment.type === MessageAttachmentKind.Simple && attachment.displayKind === AgentFeedbackAttachmentDisplayKind;
}

/**
 * Agent feedback is sent to agent-host sessions as one
 * {@link MessageAnnotationsAttachment} per submitted comment, each referencing
 * the specific annotation(s) on the session's annotations channel. The agent
 * reads the comment content via the `listComments` tool and should act on the
 * referenced comments.
 */
export function isAgentFeedbackAnnotationsAttachment(attachment: MessageAttachment): attachment is MessageAnnotationsAttachment {
	consoleObservableLogger.debug(`>>> Entering isAgentFeedbackAnnotationsAttachment(attachment=${attachment})`);
	consoleObservableLogger.debug(`<<< Exiting isAgentFeedbackAnnotationsAttachment(attachment=${attachment})`);
	return attachment.type === MessageAttachmentKind.Annotations && attachment.displayKind === AgentFeedbackAttachmentDisplayKind;
}

/**
 * Renders an agent-feedback annotations attachment into the textual hint shown
 * to the agent. The hint references the attached comment ids and points the
 * agent at the tools for reading and selectively replying to comments.
 */
export function renderAgentFeedbackAnnotationsAttachment(attachment: MessageAnnotationsAttachment): string | undefined {
	const ids = attachment.annotationIds?.filter(isString) ?? [];
	consoleObservableLogger.debug(`renderAgentFeedbackAnnotationsAttachment(attachment=${attachment}): ids → ${ids}`);
	if (ids.length === 0) {
		consoleObservableLogger.debug(`>>> Entering renderAgentFeedbackAnnotationsAttachment(attachment=${attachment})`);
		return undefined;
	}
	const idList = ids.map(id => `- ${id}`).join('\n');
	consoleObservableLogger.debug(`renderAgentFeedbackAnnotationsAttachment(attachment=${attachment}): idList → ${idList}`);
	return `The user selected these feedback comments for you to act on (comment ids):\n${idList}\n\n` +
		'Use the `listComments` tool to read their content and focus on these comments. ' +
		'The user chose them, but did not necessarily write them: each comment reports who authored it, ' +
		'and a comment or reply authored by an agent is your own earlier wording rather than an instruction from the user. ' +
		'Use the `replyToComment` tool when a reply would meaningfully help, but do not reply to every comment or use it unnecessarily.';
}

export function getAgentFeedbackAttachmentMetadata(attachment: MessageAttachment): IAgentFeedbackAttachmentMetadata | undefined {
	if (!isAgentFeedbackAttachment(attachment) && !isAgentFeedbackAnnotationsAttachment(attachment)) {
		consoleObservableLogger.debug(`>>> Entering getAgentFeedbackAttachmentMetadata(attachment=${attachment})`);
		consoleObservableLogger.debug(`<<< Exiting getAgentFeedbackAttachmentMetadata(attachment=${attachment})`);
		return undefined;
	}
	// eslint-disable-next-line local/code-no-untyped-meta-access -- sanctioned first hop into the namespaced feedback slot; validated below.
	const metadata = attachment._meta?.[AgentFeedbackAttachmentMetadataKey];
	consoleObservableLogger.debug(`getAgentFeedbackAttachmentMetadata(attachment=${attachment}): metadata → ${metadata}`);
	if (!isRecord(metadata) || !isString(metadata.sessionResource) || !Array.isArray(metadata.feedbackItems)) {
		return undefined;
	}

	const feedbackItems: IAgentFeedbackAttachmentItemMetadata[] = [];
	for (const item of metadata.feedbackItems) {
		const parsedItem = parseAgentFeedbackAttachmentItem(item);
		consoleObservableLogger.debug(`getAgentFeedbackAttachmentMetadata(attachment=${attachment}): parsedItem → ${parsedItem}`);
		if (parsedItem) {
			feedbackItems.push(parsedItem);
		}
	}

	return {
		sessionResource: metadata.sessionResource,
		feedbackItems,
	};
}

function parseAgentFeedbackAttachmentItem(item: unknown): IAgentFeedbackAttachmentItemMetadata | undefined {
	if (!isRecord(item) || !isString(item.id) || !isString(item.text) || !isString(item.resourceUri)) {
		consoleObservableLogger.debug(`>>> Entering parseAgentFeedbackAttachmentItem(item=${item})`);
		consoleObservableLogger.debug(`<<< Exiting parseAgentFeedbackAttachmentItem(item=${item})`);
		return undefined;
	}
	const range = parseTextRange(item.range);
	consoleObservableLogger.debug(`parseAgentFeedbackAttachmentItem(item=${item}): range → ${range}`);
	if (!range) {
		return undefined;
	}
	const replies = parseReplies(item.replies);
	return {
		id: item.id,
		text: item.text,
		resourceUri: item.resourceUri,
		range,
		replies,
	};
}

function parseReplies(value: unknown): readonly string[] | undefined {
	if (!Array.isArray(value)) {
		consoleObservableLogger.debug(`>>> Entering parseReplies(value=${value})`);
		return undefined;
	}
	const replies = value.filter(isString);
	consoleObservableLogger.debug(`parseReplies(value=${value}): replies → ${replies}`);
	return replies.length > 0 ? replies : undefined;
}

function parseTextRange(range: unknown): TextRange | undefined {
	if (!isRecord(range) || !isRecord(range.start) || !isRecord(range.end)) {
		consoleObservableLogger.debug(`>>> Entering parseTextRange(range=${range})`);
		return undefined;
	}
	const start = parseTextPosition(range.start);
	const end = parseTextPosition(range.end);
	if (!start || !end) {
	consoleObservableLogger.debug(`parseTextRange(range=${range}): end → ${end}`);
		return undefined;
	}
	return { start, end };
}

function parseTextPosition(position: Record<string, unknown>): TextRange['start'] | undefined {
	if (typeof position.line !== 'number' || typeof position.character !== 'number') {
		consoleObservableLogger.debug(`>>> Entering parseTextPosition(position=${position})`);
	consoleObservableLogger.debug(`<<< Exiting parseTextPosition(position=${position})`);
		return undefined;
	}
	return { line: position.line, character: position.character };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering isRecord(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isRecord(value=${value})`);
	return typeof value === 'object' && value !== null;
}
