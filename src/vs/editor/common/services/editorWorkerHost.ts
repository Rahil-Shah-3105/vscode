consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IWebWorkerServer, IWebWorkerClient } from '../../../base/common/worker/webWorker.js';

export abstract class EditorWorkerHost {
	public static CHANNEL_NAME = 'editorWorkerHost';
	public static getChannel(workerServer: IWebWorkerServer): EditorWorkerHost {
		consoleObservableLogger.debug(`>>> Entering getChannel(workerServer=${workerServer})`);
		consoleObservableLogger.debug(`<<< Exiting getChannel(workerServer=${workerServer})`);
		return workerServer.getChannel<EditorWorkerHost>(EditorWorkerHost.CHANNEL_NAME);
	}
	public static setChannel(workerClient: IWebWorkerClient<unknown>, obj: EditorWorkerHost): void {
		consoleObservableLogger.debug(`>>> Entering setChannel(workerClient=${workerClient},obj=${obj})`);
		workerClient.setChannel<EditorWorkerHost>(EditorWorkerHost.CHANNEL_NAME, obj);
		consoleObservableLogger.debug(`<<< Exiting setChannel(workerClient=${workerClient},obj=${obj})`);
	}

	// foreign host request
	abstract $fhr(method: string, args: unknown[]): Promise<unknown>;
}
