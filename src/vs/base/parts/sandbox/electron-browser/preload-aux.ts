consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

(function () {
consoleObservableLogger.debug('>>> Entering function()');

	const { ipcRenderer, webFrame, contextBridge } = require('electron');
	consoleObservableLogger.debug('<<< Exiting function()');

	function validateIPC(channel: string): true | never {
		if (!channel?.startsWith('vscode:')) {
			consoleObservableLogger.debug(`>>> Entering validateIPC(channel=${channel})`);
		consoleObservableLogger.debug(`<<< Exiting validateIPC(channel=${channel})`);
			throw new Error(`Unsupported event IPC channel '${channel}'`);
		}

		return true;
	}

	const globals = {

		/**
		 * A minimal set of methods exposed from Electron's `ipcRenderer`
		 * to support communication to main process.
		 */
		ipcRenderer: {

			send(channel: string, ...args: unknown[]): void {
				if (validateIPC(channel)) {
					consoleObservableLogger.debug(`>>> Entering send(channel=${channel},args=${args})`);
					ipcRenderer.send(channel, ...args);
					consoleObservableLogger.debug(`<<< Exiting send(channel=${channel},args=${args})`);
				}
			},

			invoke(channel: string, ...args: unknown[]): Promise<unknown> {
				consoleObservableLogger.debug(`>>> Entering invoke(channel=${channel},args=${args})`);
				validateIPC(channel);

				consoleObservableLogger.debug(`<<< Exiting invoke(channel=${channel},args=${args})`);
				return ipcRenderer.invoke(channel, ...args);
			}
		},

		/**
		 * Support for subset of methods of Electron's `webFrame` type.
		 */
		webFrame: {

			setZoomLevel(level: number): void {
				if (typeof level === 'number') {
					consoleObservableLogger.debug(`>>> Entering setZoomLevel(level=${level})`);
					webFrame.setZoomLevel(level);
					consoleObservableLogger.debug(`<<< Exiting setZoomLevel(level=${level})`);
				}
			}
		}
	};

	try {
		contextBridge.exposeInMainWorld('vscode', globals);
	} catch (error) {
		console.error(error);
	}
}());
