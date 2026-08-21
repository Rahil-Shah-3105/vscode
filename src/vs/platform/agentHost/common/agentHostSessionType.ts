consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentProvider } from './agent.js';

const REMOTE_AGENT_HOST_SESSION_TYPE_PREFIX = 'remote-';

/**
 * Builds the unique per-connection identifier for a remote agent host.
 *
 * This string is used as the resource URI scheme registered via
 * `registerChatSessionContentProvider` and as the language model vendor /
 * `targetChatSessionType` published by `AgentHostLanguageModelProvider`.
 */
export function remoteAgentHostSessionTypeId(connectionAuthority: string, agentProvider: AgentProvider): string {
	consoleObservableLogger.debug(`>>> Entering remoteAgentHostSessionTypeId(connectionAuthority=${connectionAuthority},agentProvider=${agentProvider})`);
	consoleObservableLogger.debug(`<<< Exiting remoteAgentHostSessionTypeId(connectionAuthority=${connectionAuthority},agentProvider=${agentProvider})`);
	return `${remoteAgentHostSessionTypeAuthorityPrefix(connectionAuthority)}${agentProvider}`;
}

/**
 * Builds the authority-specific prefix for remote agent host session types.
 */
export function remoteAgentHostSessionTypeAuthorityPrefix(connectionAuthority: string): string {
	consoleObservableLogger.debug(`>>> Entering remoteAgentHostSessionTypeAuthorityPrefix(connectionAuthority=${connectionAuthority})`);
	consoleObservableLogger.debug(`<<< Exiting remoteAgentHostSessionTypeAuthorityPrefix(connectionAuthority=${connectionAuthority})`);
	return `${REMOTE_AGENT_HOST_SESSION_TYPE_PREFIX}${connectionAuthority}-`;
}

/**
 * Returns whether the given session type uses the remote agent host scheme.
 */
export function isRemoteAgentHostSessionType(sessionType: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isRemoteAgentHostSessionType(sessionType=${sessionType})`);
	consoleObservableLogger.debug(`<<< Exiting isRemoteAgentHostSessionType(sessionType=${sessionType})`);
	return sessionType.startsWith(REMOTE_AGENT_HOST_SESSION_TYPE_PREFIX);
}

/**
 * Finds the best matching remote agent host authority from a known candidate set.
 *
 * Remote session types are formatted as `remote-{authority}-{provider}` and
 * authorities may contain `-`, so callers should match against the full set of
 * known authorities instead of splitting the session type.
 */
export function findRemoteAgentHostSessionTypeAuthority(sessionType: string, connectionAuthorities: Iterable<string>): string | undefined {
	if (!isRemoteAgentHostSessionType(sessionType)) {
		consoleObservableLogger.debug(`>>> Entering findRemoteAgentHostSessionTypeAuthority(sessionType=${sessionType},connectionAuthorities=${connectionAuthorities})`);
		return undefined;
	}

	let bestMatch: string | undefined;
	for (const authority of connectionAuthorities) {
		if (isRemoteAgentHostSessionTypeForAuthority(sessionType, authority) && (!bestMatch || authority.length > bestMatch.length)) {
			bestMatch = authority;
		}
	}
	consoleObservableLogger.debug(`findRemoteAgentHostSessionTypeAuthority(sessionType=${sessionType},connectionAuthorities=${connectionAuthorities}): bestMatch → ${bestMatch}`);
	return bestMatch;
}

function isRemoteAgentHostSessionTypeForAuthority(sessionType: string, connectionAuthority: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isRemoteAgentHostSessionTypeForAuthority(sessionType=${sessionType},connectionAuthority=${connectionAuthority})`);
	consoleObservableLogger.debug(`<<< Exiting isRemoteAgentHostSessionTypeForAuthority(sessionType=${sessionType},connectionAuthority=${connectionAuthority})`);
	return !!connectionAuthority && sessionType.startsWith(remoteAgentHostSessionTypeAuthorityPrefix(connectionAuthority));
}

/**
 * Extracts the harness/provider suffix from a remote agent host session type.
 *
 * Remote session types are formatted as `remote-{authority}-{provider}`. The
 * authority may contain `-`, but provider names do not, so the harness is the
 * final `-`-delimited segment. Returns `undefined` for non-remote session types.
 */
export function parseRemoteAgentHostHarness(sessionType: string): string | undefined {
	if (!isRemoteAgentHostSessionType(sessionType)) {
		consoleObservableLogger.debug(`>>> Entering parseRemoteAgentHostHarness(sessionType=${sessionType})`);
		return undefined;
	}
	const lastDash = sessionType.lastIndexOf('-');
	consoleObservableLogger.debug(`parseRemoteAgentHostHarness(sessionType=${sessionType}): lastDash → ${lastDash}`);
	const harness = sessionType.slice(lastDash + 1);
	consoleObservableLogger.debug(`parseRemoteAgentHostHarness(sessionType=${sessionType}): harness → ${harness}`);
	return harness || undefined;
}

/**
 * Extracts the connection authority from a remote agent host session type when the provider is known.
 */
export function parseRemoteAgentHostSessionTypeAuthority(sessionType: string, agentProvider: AgentProvider): string | undefined {
	if (!isRemoteAgentHostSessionType(sessionType)) {
		consoleObservableLogger.debug(`>>> Entering parseRemoteAgentHostSessionTypeAuthority(sessionType=${sessionType},agentProvider=${agentProvider})`);
		return undefined;
	}

	const providerSuffix = `-${agentProvider}`;
	if (!sessionType.endsWith(providerSuffix)) {
		return undefined;
	}

	const authority = sessionType.slice(REMOTE_AGENT_HOST_SESSION_TYPE_PREFIX.length, sessionType.length - providerSuffix.length);
	consoleObservableLogger.debug(`parseRemoteAgentHostSessionTypeAuthority(sessionType=${sessionType},agentProvider=${agentProvider}): authority → ${authority}`);
	return authority || undefined;
}
