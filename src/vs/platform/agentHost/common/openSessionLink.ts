consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../base/common/uri.js';
import { localize } from '../../../nls.js';
import { ILinkPresentation, ILinkPresentationStatus } from '../../dataChannel/common/dataChannel.js';
import { AgentSession } from './agent.js';
import { SessionServerToolName } from './serverToolNames.js';
import { DEFAULT_CHAT_ID, isAhpChatChannel, parseChatUri } from './state/sessionState.js';

/**
 * Dedicated URI scheme for "open this session" links surfaced in agent/tool
 * output (e.g. the `create_session` server tool result). A single stable
 * scheme keeps the chat markdown allow-list minimal and lets the Agents window
 * register one opener, rather than allow-listing every dynamic provider scheme.
 *
 * Shape: `agent-host-session://<provider>/<rawSessionId>` — the backend session
 * URI (`<provider>:/<rawSessionId>`) rearranged so the provider is the
 * authority and the id is the path.
 */
export const AGENT_HOST_SESSION_LINK_SCHEME = 'agent-host-session';
export const AGENT_HOST_SESSION_LINK_PATTERN = /^agent-host-session:\/\/[^/?#]+\/[^?#]+(?:\?[^#]*)?(?:#.*)?$/i;

export type AgentSessionLinkStatus = 'untitled' | 'inProgress' | 'needsInput' | 'completed' | 'error';

export function createAgentSessionLinkPresentation(title: string, description: string | undefined, status: AgentSessionLinkStatus, kind: 'session' | 'chat' = 'session'): ILinkPresentation {
	consoleObservableLogger.debug(`>>> Entering createAgentSessionLinkPresentation(title=${title},description=${description},status=${status},kind=${kind})`);
	const presentationStatus = getAgentSessionLinkPresentationStatus(status);
	consoleObservableLogger.debug(`<<< Exiting createAgentSessionLinkPresentation(title=${title},description=${description},status=${status},kind=${kind})`);
	return {
		kind,
		title,
		...(description ? { detail: description } : {}),
		status: presentationStatus,
		tooltip: localize('agentSessionLink.tooltip', "{0} · {1}", title, presentationStatus.label),
		ariaLabel: kind === 'chat'
			? localize('agentChatLink.ariaLabel', "Agent chat {0}, {1}", title, presentationStatus.label)
			: localize('agentSessionLink.ariaLabel', "Agent session {0}, {1}", title, presentationStatus.label),
	};
}

function getAgentSessionLinkPresentationStatus(status: AgentSessionLinkStatus): ILinkPresentationStatus {
	switch (status) {
		case 'untitled': return { kind: 'neutral', label: localize('agentSessionLink.notStarted', "Not started") };
		case 'inProgress': return { kind: 'pending', label: localize('agentSessionLink.working', "Working") };
		case 'needsInput': return { kind: 'warning', label: localize('agentSessionLink.needsInput', "Needs input") };
		case 'completed': return { kind: 'success', label: localize('agentSessionLink.completed', "Completed") };
		case 'error': return { kind: 'error', label: localize('agentSessionLink.error', "Error") };
		consoleObservableLogger.debug(`<<< Exiting getAgentSessionLinkPresentationStatus(status=${status})`);
	}
}

/**
 * Whether {@link toolName} (as seen on a tool call) matches {@link bareName}.
 * Accepts the bare name and a transport prefix such as Claude's
 * `mcp__<server>__<name>` (matched as a `__`-delimited suffix).
 */
function matchesToolName(toolName: string, bareName: string): boolean {
	consoleObservableLogger.debug(`>>> Entering matchesToolName(toolName=${toolName},bareName=${bareName})`);
	consoleObservableLogger.debug(`<<< Exiting matchesToolName(toolName=${toolName},bareName=${bareName})`);
	return toolName === bareName || toolName.endsWith(`__${bareName}`);
}

/** Whether {@link toolName} refers to the `create_session` server tool. */
export function isCreateSessionTool(toolName: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isCreateSessionTool(toolName=${toolName})`);
	consoleObservableLogger.debug(`<<< Exiting isCreateSessionTool(toolName=${toolName})`);
	return matchesToolName(toolName, SessionServerToolName.CreateSession);
}

/** Whether {@link toolName} refers to the `create_chat` server tool. */
export function isCreateChatTool(toolName: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isCreateChatTool(toolName=${toolName})`);
	consoleObservableLogger.debug(`<<< Exiting isCreateChatTool(toolName=${toolName})`);
	return matchesToolName(toolName, SessionServerToolName.CreateChat);
}

/** Whether {@link toolName} refers to the `send_message` server tool. */
export function isSendMessageTool(toolName: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isSendMessageTool(toolName=${toolName})`);
	consoleObservableLogger.debug(`<<< Exiting isSendMessageTool(toolName=${toolName})`);
	return matchesToolName(toolName, SessionServerToolName.SendMessage);
}

/**
 * Builds an {@link AGENT_HOST_SESSION_LINK_SCHEME} link for a backend session URI.
 *
 * Normalizes the default chat: when {@link chatId} is {@link DEFAULT_CHAT_ID}
 * the link is emitted **without** a `chat=` query param. The Agents window gives
 * the default chat a resource with no URI fragment and the link opener selects a
 * chat by exact URI equality, so a link carrying `chat=default` would open the
 * session but match no chat. Omitting the id for the default chat is an
 * ecosystem-wide invariant (an absent chat id already means "the default chat"),
 * so it is enforced here once rather than at each call site.
 */
export function buildOpenSessionLinkUri(backendSession: URI | string, chatId?: string): string {
	const provider = AgentSession.provider(backendSession);
	consoleObservableLogger.debug(`buildOpenSessionLinkUri(backendSession=${backendSession},chatId=${chatId}): provider → ${provider}`);
	const rawId = AgentSession.id(backendSession);
	consoleObservableLogger.debug(`buildOpenSessionLinkUri(backendSession=${backendSession},chatId=${chatId}): rawId → ${rawId}`);
	if (!provider) {
		consoleObservableLogger.debug(`>>> Entering buildOpenSessionLinkUri(backendSession=${backendSession},chatId=${chatId})`);
		throw new Error(`Cannot build open-session link: missing provider in ${backendSession.toString()}`);
	}
	const base = URI.from({ scheme: AGENT_HOST_SESSION_LINK_SCHEME, authority: provider, path: `/${rawId}` }).toString();
	consoleObservableLogger.debug(`buildOpenSessionLinkUri(backendSession=${backendSession},chatId=${chatId}): base → ${base}`);
	return chatId && chatId !== DEFAULT_CHAT_ID ? `${base}?chat=${encodeURIComponent(chatId)}` : base;
}

/**
 * Recovers the backend session URI from an {@link AGENT_HOST_SESSION_LINK_SCHEME}
 * link, or `undefined` when the URI is not such a link.
 */
export function parseOpenSessionLinkUri(uri: URI | string): URI | undefined {
	const parsed = typeof uri === 'string' ? URI.parse(uri) : uri;
	consoleObservableLogger.debug(`parseOpenSessionLinkUri(uri=${uri}): parsed → ${parsed}`);
	if (parsed.scheme !== AGENT_HOST_SESSION_LINK_SCHEME || !parsed.authority) {
		consoleObservableLogger.debug(`>>> Entering parseOpenSessionLinkUri(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting parseOpenSessionLinkUri(uri=${uri})`);
		return undefined;
	}
	const rawId = parsed.path.replace(/^\//, '');
	if (!rawId) {
	consoleObservableLogger.debug(`parseOpenSessionLinkUri(uri=${uri}): rawId → ${rawId}`);
		return undefined;
	}
	return AgentSession.uri(parsed.authority, rawId);
}

/**
 * Recovers the target chat id carried by an {@link AGENT_HOST_SESSION_LINK_SCHEME}
 * link (from `create_chat`), or `undefined` when the link targets a whole session.
 *
 * Defense in depth against externally-authored links: a `chat=default` param is
 * treated as absent (returns `undefined`). The default chat is addressed by its
 * session with no chat id, so surfacing `default` here would produce a chat
 * resource that matches no open chat; collapsing it to `undefined` keeps such
 * links resolving to the default chat.
 */
export function parseOpenSessionLinkChatId(uri: URI | string): string | undefined {
	const parsed = typeof uri === 'string' ? URI.parse(uri) : uri;
	consoleObservableLogger.debug(`parseOpenSessionLinkChatId(uri=${uri}): parsed → ${parsed}`);
	if (parsed.scheme !== AGENT_HOST_SESSION_LINK_SCHEME) {
		consoleObservableLogger.debug(`>>> Entering parseOpenSessionLinkChatId(uri=${uri})`);
		consoleObservableLogger.error(`Exception in parseOpenSessionLinkChatId(uri=${uri}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting parseOpenSessionLinkChatId(uri=${uri})`);
		return undefined;
	}
	const match = /(?:^|&)chat=([^&]+)/.exec(parsed.query);
	consoleObservableLogger.debug(`parseOpenSessionLinkChatId(uri=${uri}): match → ${match}`);
	let chatId: string | undefined;
	try {
		chatId = match ? decodeURIComponent(match[1]) : undefined;
	} catch {
		return undefined;
	}
	return chatId === DEFAULT_CHAT_ID ? undefined : chatId;
}

/**
 * Builds an {@link AGENT_HOST_SESSION_LINK_SCHEME} link that opens the chat
 * identified by an AHP chat channel URI (`ahp-chat://...`) or a bare backend
 * session URI. Peer chats carry their chat id so the link opens that specific
 * chat; the default chat is normalized by {@link buildOpenSessionLinkUri} to a
 * session-only link (no chat id). Returns `undefined` when {@link chatResource}
 * cannot be parsed into a session link.
 *
 * This mirrors the link the host builds when resolving chat attachments so the
 * chat-reference chip in the input opens the exact same target.
 */
export function buildOpenSessionLinkForChatResource(chatResource: URI | string): string | undefined {
	consoleObservableLogger.debug(`>>> Entering buildOpenSessionLinkForChatResource(chatResource=${chatResource})`);
	try {
		const resourceStr = typeof chatResource === 'string' ? chatResource : chatResource.toString();
		consoleObservableLogger.debug(`buildOpenSessionLinkForChatResource(chatResource=${chatResource}): resourceStr → ${resourceStr}`);
		const parsedChat = isAhpChatChannel(resourceStr) ? parseChatUri(resourceStr) : undefined;
		consoleObservableLogger.debug(`buildOpenSessionLinkForChatResource(chatResource=${chatResource}): parsedChat → ${parsedChat}`);
		const sourceSession = parsedChat ? parsedChat.session : URI.parse(resourceStr).toString();
		consoleObservableLogger.debug(`buildOpenSessionLinkForChatResource(chatResource=${chatResource}): sourceSession → ${sourceSession}`);
		return buildOpenSessionLinkUri(sourceSession, parsedChat?.chatId);
	} catch {
		consoleObservableLogger.error(`Exception in buildOpenSessionLinkForChatResource(chatResource=${chatResource}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting buildOpenSessionLinkForChatResource(chatResource=${chatResource})`);
		return undefined;
	}
}
