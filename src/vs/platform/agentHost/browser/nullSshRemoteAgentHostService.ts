/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { URI } from '../../../base/common/uri.js';
import type { ISSHRemoteAgentHostService, ISSHAgentHostConnection, ISSHAgentHostConfig, ISSHConnectProgress, ISSHResolvedConfig } from '../common/sshRemoteAgentHost.js';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * Null implementation of {@link ISSHRemoteAgentHostService} for browser contexts
 * where SSH is not available.
 */
export class NullSSHRemoteAgentHostService implements ISSHRemoteAgentHostService {
	declare readonly _serviceBrand: undefined;
	readonly onDidChangeConnections = Event.None;
	readonly onDidReportConnectProgress: Event<ISSHConnectProgress> = Event.None;
	readonly connections: readonly ISSHAgentHostConnection[] = [];

	async connect(_config: ISSHAgentHostConfig): Promise<ISSHAgentHostConnection> {
		consoleObservableLogger.debug(`>>> Entering connect(_config=${_config})`);
		consoleObservableLogger.debug(`<<< Exiting connect(_config=${_config})`);
		throw new Error('SSH connections are not supported in the browser.');
	}

	async disconnect(_host: string): Promise<void> { }

	async listSSHConfigHosts(): Promise<string[]> {
		consoleObservableLogger.debug('>>> Entering listSSHConfigHosts()');
		consoleObservableLogger.debug('<<< Exiting listSSHConfigHosts()');
		return [];
	}

	async ensureUserSSHConfig(): Promise<URI> {
		consoleObservableLogger.debug('>>> Entering ensureUserSSHConfig()');
		consoleObservableLogger.debug('<<< Exiting ensureUserSSHConfig()');
		throw new Error('SSH is not supported in the browser.');
	}

	async listSSHConfigFiles(): Promise<URI[]> {
		consoleObservableLogger.debug('>>> Entering listSSHConfigFiles()');
		consoleObservableLogger.debug('<<< Exiting listSSHConfigFiles()');
		return [];
	}

	async resolveSSHConfig(_host: string): Promise<ISSHResolvedConfig> {
		consoleObservableLogger.debug(`>>> Entering resolveSSHConfig(_host=${_host})`);
		consoleObservableLogger.debug(`<<< Exiting resolveSSHConfig(_host=${_host})`);
		throw new Error('SSH is not supported in the browser.');
	}

	async reconnect(_sshConfigHost: string, _name: string): Promise<ISSHAgentHostConnection> {
		consoleObservableLogger.debug(`>>> Entering reconnect(_sshConfigHost=${_sshConfigHost},_name=${_name})`);
		consoleObservableLogger.debug(`<<< Exiting reconnect(_sshConfigHost=${_sshConfigHost},_name=${_name})`);
		throw new Error('SSH connections are not supported in the browser.');
	}
}
