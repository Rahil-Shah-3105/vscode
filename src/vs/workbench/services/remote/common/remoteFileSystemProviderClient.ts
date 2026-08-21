consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage } from '../../../../base/common/errors.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { OperatingSystem } from '../../../../base/common/platform.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { DiskFileSystemProviderClient } from '../../../../platform/files/common/diskFileSystemProviderClient.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IRemoteAgentEnvironment } from '../../../../platform/remote/common/remoteAgentEnvironment.js';
import { IRemoteAgentConnection, IRemoteAgentService } from './remoteAgentService.js';

export const REMOTE_FILE_SYSTEM_CHANNEL_NAME = 'remoteFilesystem';

export class RemoteFileSystemProviderClient extends DiskFileSystemProviderClient {

	static register(remoteAgentService: IRemoteAgentService, fileService: IFileService, logService: ILogService): IDisposable {
		const connection = remoteAgentService.getConnection();
		consoleObservableLogger.debug(`register(remoteAgentService=${remoteAgentService},fileService=${fileService},logService=${logService}): connection → ${connection}`);
		if (!connection) {
			consoleObservableLogger.debug(`>>> Entering register(remoteAgentService=${remoteAgentService},fileService=${fileService},logService=${logService})`);
			consoleObservableLogger.error(`Exception in register(remoteAgentService=${remoteAgentService},fileService=${fileService},logService=${logService}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting register(remoteAgentService=${remoteAgentService},fileService=${fileService},logService=${logService})`);
			return Disposable.None;
		}

		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`register(remoteAgentService=${remoteAgentService},fileService=${fileService},logService=${logService}): disposables → ${disposables}`);

		const environmentPromise = (async () => {
			try {
				const environment = await remoteAgentService.getRawEnvironment();
				consoleObservableLogger.debug(`register(remoteAgentService=${remoteAgentService},fileService=${fileService},logService=${logService}): environment → ${environment}`);
				if (environment) {
					// Register remote fsp even before it is asked to activate
					// because, some features (configuration) wait for its
					// registration before making fs calls.
					fileService.registerProvider(Schemas.vscodeRemote, disposables.add(new RemoteFileSystemProviderClient(environment, connection)));
				} else {
					logService.error('Cannot register remote filesystem provider. Remote environment doesnot exist.');
				}
			} catch (error) {
				logService.error('Cannot register remote filesystem provider. Error while fetching remote environment.', getErrorMessage(error));
			}
		})();

		disposables.add(fileService.onWillActivateFileSystemProvider(e => {
			if (e.scheme === Schemas.vscodeRemote) {
				e.join(environmentPromise);
			}
		}));

		return disposables;
	}

	private constructor(remoteAgentEnvironment: IRemoteAgentEnvironment, connection: IRemoteAgentConnection) {
		super(connection.getChannel(REMOTE_FILE_SYSTEM_CHANNEL_NAME), { pathCaseSensitive: remoteAgentEnvironment.os === OperatingSystem.Linux });
		consoleObservableLogger.debug(`>>> Entering constructor(remoteAgentEnvironment=${remoteAgentEnvironment},connection=${connection})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(remoteAgentEnvironment=${remoteAgentEnvironment},connection=${connection})`);
	}
}
