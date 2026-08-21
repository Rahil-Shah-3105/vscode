consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../common/buffer.js';
import { Event } from '../../../common/event.js';
import { IDisposable } from '../../../common/lifecycle.js';
import { IPCClient } from '../common/ipc.js';
import { Protocol as ElectronProtocol } from '../common/ipc.electron.js';
import { ipcRenderer } from '../../sandbox/electron-browser/globals.js';

/**
 * An implementation of `IPCClient` on top of Electron `ipcRenderer` IPC communication
 * provided from sandbox globals (via preload script).
 */
export class Client extends IPCClient implements IDisposable {

	private protocol: ElectronProtocol;

	private static createProtocol(): ElectronProtocol {
		consoleObservableLogger.debug('>>> Entering createProtocol()');
		const onMessage = Event.fromNodeEventEmitter<VSBuffer>(ipcRenderer, 'vscode:message', (_, message) => VSBuffer.wrap(message));
		consoleObservableLogger.debug(`createProtocol(): onMessage → ${onMessage}`);
		ipcRenderer.send('vscode:hello');

		consoleObservableLogger.debug('<<< Exiting createProtocol()');
		return new ElectronProtocol(ipcRenderer, onMessage);
	}

	constructor(id: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id})`);
		const protocol = Client.createProtocol();
		super(protocol, id);

		this.protocol = protocol;
		consoleObservableLogger.debug(`constructor(id=${id}): this.protocol → ${this.protocol}`);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.protocol.disconnect();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
