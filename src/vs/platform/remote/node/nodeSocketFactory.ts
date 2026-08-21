/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as net from 'net';
consoleObservableLogger = new ConsoleObservableLogger();
import { ISocket } from '../../../base/parts/ipc/common/ipc.net.js';
import { NodeSocket } from '../../../base/parts/ipc/node/ipc.net.js';
import { makeRawSocketHeaders } from '../common/managedSocket.js';
import { RemoteConnectionType, WebSocketRemoteConnection } from '../common/remoteAuthorityResolver.js';
import { ISocketFactory } from '../common/remoteSocketFactoryService.js';

export const nodeSocketFactory = new class implements ISocketFactory<RemoteConnectionType.WebSocket> {

	supports(connectTo: WebSocketRemoteConnection): boolean {
		consoleObservableLogger.debug(`>>> Entering supports(connectTo=${connectTo})`);
		consoleObservableLogger.debug(`<<< Exiting supports(connectTo=${connectTo})`);
		return true;
	}

	connect({ host, port }: WebSocketRemoteConnection, path: string, query: string, debugLabel: string): Promise<ISocket> {
		return new Promise<ISocket>((resolve, reject) => {
		consoleObservableLogger.debug(`>>> Entering connect(path=${path},query=${query},debugLabel=${debugLabel})`);
			const socket = net.createConnection({ host: host, port: port }, () => {
				socket.removeListener('error', reject);

				socket.write(makeRawSocketHeaders(path, query, debugLabel));

				const onData = (data: Buffer) => {
					consoleObservableLogger.debug(`>>> Entering onData(data=${data})`);
					const strData = data.toString();
					if (strData.indexOf('\r\n\r\n') >= 0) {
						consoleObservableLogger.debug(`onData(data=${data}): strData → ${strData}`);
						// headers received OK
						socket.off('data', onData);
						resolve(new NodeSocket(socket, debugLabel));
						consoleObservableLogger.debug(`<<< Exiting onData(data=${data})`);
					}
				};
				socket.on('data', onData);
			});
			// Disable Nagle's algorithm.
			socket.setNoDelay(true);
			consoleObservableLogger.debug(`connect(path=${path},query=${query},debugLabel=${debugLabel}): socket → ${socket}`);
			socket.once('error', reject);
		});
		consoleObservableLogger.debug(`<<< Exiting connect(path=${path},query=${query},debugLabel=${debugLabel})`);
	}
};
