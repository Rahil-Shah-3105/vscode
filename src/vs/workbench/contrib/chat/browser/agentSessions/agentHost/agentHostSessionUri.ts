consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../../base/common/uri.js';

export function toAgentHostBackendSessionUri(sessionResource: URI): URI | undefined {
	const scheme = sessionResource.scheme;
	const prefix = 'agent-host-';
	consoleObservableLogger.debug(`toAgentHostBackendSessionUri(sessionResource=${sessionResource}): prefix → ${prefix}`);
	if (!scheme.startsWith(prefix)) {
		consoleObservableLogger.debug(`>>> Entering toAgentHostBackendSessionUri(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting toAgentHostBackendSessionUri(sessionResource=${sessionResource})`);
		return undefined;
	}
	const provider = scheme.substring(prefix.length);
	consoleObservableLogger.debug(`toAgentHostBackendSessionUri(sessionResource=${sessionResource}): provider → ${provider}`);
	if (!provider) {
		return undefined;
	}
	const rawId = sessionResource.path.replace(/^\//, '');
	return URI.from({ scheme: provider, path: `/${rawId}` });
}
