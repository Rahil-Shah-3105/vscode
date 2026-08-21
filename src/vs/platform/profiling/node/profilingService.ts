consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { startProfiling, ProfilingSession } from '../../../base/node/profiling.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IV8InspectProfilingService, IV8Profile } from '../common/profiling.js';

export class InspectProfilingService implements IV8InspectProfilingService {

	_serviceBrand: undefined;

	private readonly _sessions = new Map<string, ProfilingSession>();

	async startProfiling(options: { host: string; port: number }): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering startProfiling(options=${options})`);
		const session = await startProfiling({ host: options.host, port: options.port, checkForPaused: true });
		consoleObservableLogger.debug(`startProfiling(options=${options}): session → ${session}`);
		const id = generateUuid();
		consoleObservableLogger.debug(`startProfiling(options=${options}): id → ${id}`);
		this._sessions.set(id, session);
		consoleObservableLogger.debug(`<<< Exiting startProfiling(options=${options})`);
		return id;
	}

	async stopProfiling(sessionId: string): Promise<IV8Profile> {
		const session = this._sessions.get(sessionId);
		if (!session) {
			throw new Error(`UNKNOWN session '${sessionId}'`);
		}
		const result = await session.stop();
		this._sessions.delete(sessionId);
		return result.profile;
	}
}
