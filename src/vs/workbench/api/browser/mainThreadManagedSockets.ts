consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../base/common/buffer.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, DisposableMap, DisposableStore } from '../../../base/common/lifecycle.js';
import { ISocket, SocketCloseEventType } from '../../../base/parts/ipc/common/ipc.net.js';
import { ManagedSocket, RemoteSocketHalf, connectManagedSocket } from '../../../platform/remote/common/managedSocket.js';
import { ManagedRemoteConnection, RemoteConnectionType } from '../../../platform/remote/common/remoteAuthorityResolver.js';
import { IRemoteSocketFactoryService, ISocketFactory } from '../../../platform/remote/common/remoteSocketFactoryService.js';
import { IExtHostContext, extHostNamedCustomer } from '../../services/extensions/common/extHostCustomers.js';
import { ExtHostContext, ExtHostManagedSocketsShape, MainContext, MainThreadManagedSocketsShape } from '../common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadManagedSockets)
export class MainThreadManagedSockets extends Disposable implements MainThreadManagedSocketsShape {

	private readonly _proxy: ExtHostManagedSocketsShape;
	private readonly _registrations = this._register(new DisposableMap<number>());
	private readonly _remoteSockets = new Map<number, RemoteSocketHalf>();

	constructor(
		extHostContext: IExtHostContext,
		@IRemoteSocketFactoryService private readonly _remoteSocketFactoryService: IRemoteSocketFactoryService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(extHostContext=${extHostContext},_remoteSocketFactoryService=${_remoteSocketFactoryService})`);
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostManagedSockets);
	}

	async $registerSocketFactory(socketFactoryId: number): Promise<void> {
		const that = this;
		const store = new DisposableStore();
		consoleObservableLogger.debug(`$registerSocketFactory(socketFactoryId=${socketFactoryId}): store → ${store}`);
		const socketFactory = new class implements ISocketFactory<RemoteConnectionType.Managed> {

			supports(connectTo: ManagedRemoteConnection): boolean {
				consoleObservableLogger.debug(`>>> Entering supports(connectTo=${connectTo})`);
				consoleObservableLogger.debug(`<<< Exiting supports(connectTo=${connectTo})`);
				return (connectTo.id === socketFactoryId);
			}

			connect(connectTo: ManagedRemoteConnection, path: string, query: string, debugLabel: string): Promise<ISocket> {
				return new Promise<ISocket>((resolve, reject) => {
				consoleObservableLogger.debug(`>>> Entering $registerSocketFactory(socketFactoryId=${socketFactoryId})`);
					if (connectTo.id !== socketFactoryId) {
						consoleObservableLogger.debug(`>>> Entering connect(connectTo=${connectTo},path=${path},query=${query},debugLabel=${debugLabel})`);
						consoleObservableLogger.debug(`<<< Exiting connect(connectTo=${connectTo},path=${path},query=${query},debugLabel=${debugLabel})`);
						return reject(new Error('Invalid connectTo'));
					}

					const factoryId = connectTo.id;
					that._proxy.$openRemoteSocket(factoryId).then(socketId => {
						const half: RemoteSocketHalf = {
							onClose: new Emitter(),
							onData: new Emitter(),
							onEnd: new Emitter(),
						};
						that._remoteSockets.set(socketId, half);

						MainThreadManagedSocket.connect(socketId, that._proxy, path, query, debugLabel, half)
							.then(
								socket => {
									store.add(Event.once(socket.onDidDispose)(() => that._remoteSockets.delete(socketId)));
									resolve(socket);
								},
								err => {
									that._remoteSockets.delete(socketId);
									reject(err);
								});
					}).catch(reject);
				});
				consoleObservableLogger.debug(`<<< Exiting $registerSocketFactory(socketFactoryId=${socketFactoryId})`);
			}
		};
		store.add(this._remoteSocketFactoryService.register(RemoteConnectionType.Managed, socketFactory));
		this._registrations.set(socketFactoryId, store);

	}

	async $unregisterSocketFactory(socketFactoryId: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $unregisterSocketFactory(socketFactoryId=${socketFactoryId})`);
		this._registrations.deleteAndDispose(socketFactoryId);
		consoleObservableLogger.debug(`<<< Exiting $unregisterSocketFactory(socketFactoryId=${socketFactoryId})`);
	}

	$onDidManagedSocketHaveData(socketId: number, data: VSBuffer): void {
		consoleObservableLogger.debug(`>>> Entering $onDidManagedSocketHaveData(socketId=${socketId},data=${data})`);
		this._remoteSockets.get(socketId)?.onData.fire(data);
		consoleObservableLogger.debug(`<<< Exiting $onDidManagedSocketHaveData(socketId=${socketId},data=${data})`);
	}

	$onDidManagedSocketClose(socketId: number, error: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering $onDidManagedSocketClose(socketId=${socketId},error=${error})`);
		this._remoteSockets.get(socketId)?.onClose.fire({
			type: SocketCloseEventType.NodeSocketCloseEvent,
			error: error ? new Error(error) : undefined,
			hadError: !!error
		});
		this._remoteSockets.delete(socketId);
		consoleObservableLogger.debug(`<<< Exiting $onDidManagedSocketClose(socketId=${socketId},error=${error})`);
	}

	$onDidManagedSocketEnd(socketId: number): void {
		consoleObservableLogger.debug(`>>> Entering $onDidManagedSocketEnd(socketId=${socketId})`);
		this._remoteSockets.get(socketId)?.onEnd.fire();
		consoleObservableLogger.debug(`<<< Exiting $onDidManagedSocketEnd(socketId=${socketId})`);
	}
}

export class MainThreadManagedSocket extends ManagedSocket {
	public static connect(
		socketId: number,
		proxy: ExtHostManagedSocketsShape,
		path: string, query: string, debugLabel: string,
		half: RemoteSocketHalf
	): Promise<MainThreadManagedSocket> {
		const socket = new MainThreadManagedSocket(socketId, proxy, debugLabel, half);
		consoleObservableLogger.debug(`connect(socketId=${socketId},proxy=${proxy},path=${path},query=${query},debugLabel=${debugLabel},half=${half}): socket → ${socket}`);
		return connectManagedSocket(socket, path, query, debugLabel, half);
	}

	private constructor(
		private readonly socketId: number,
		private readonly proxy: ExtHostManagedSocketsShape,
		debugLabel: string,
		half: RemoteSocketHalf,
	) {
		super(debugLabel, half);
		consoleObservableLogger.debug(`>>> Entering constructor(socketId=${socketId},proxy=${proxy},debugLabel=${debugLabel},half=${half})`);
	}

	public override write(buffer: VSBuffer): void {
		consoleObservableLogger.debug(`>>> Entering write(buffer=${buffer})`);
		this.proxy.$remoteSocketWrite(this.socketId, buffer);
		consoleObservableLogger.debug(`<<< Exiting write(buffer=${buffer})`);
	}

	protected override closeRemote(): void {
		consoleObservableLogger.debug('>>> Entering closeRemote()');
		this.proxy.$remoteSocketEnd(this.socketId);
		consoleObservableLogger.debug('<<< Exiting closeRemote()');
	}

	public override drain(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering drain()');
		consoleObservableLogger.debug('<<< Exiting drain()');
		return this.proxy.$remoteSocketDrain(this.socketId);
	}
}
