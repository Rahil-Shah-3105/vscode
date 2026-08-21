/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtHostManagedSocketsShape, MainContext, MainThreadManagedSocketsShape } from './extHost.protocol.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, DisposableStore, toDisposable } from '../../../base/common/lifecycle.js';
import { IExtHostRpcService } from './extHostRpcService.js';
import { VSBuffer } from '../../../base/common/buffer.js';

export interface IExtHostManagedSockets extends ExtHostManagedSocketsShape {
	setFactory(socketFactoryId: number, makeConnection: () => Thenable<vscode.ManagedMessagePassing>): void;
	/**
	 * Opens a managed connection in-process using the currently registered
	 * factory. Used by consumers that live inside the extension host (e.g. the
	 * browser tunnel proxy). There is only ever one active remote per window, so
	 * the latest factory is the correct one to dial; this avoids depending on a
	 * factory id that can lag connection-data updates by a renderer round-trip.
	 */
	makeConnection(): Promise<vscode.ManagedMessagePassing>;
	readonly _serviceBrand: undefined;
}

export const IExtHostManagedSockets = createDecorator<IExtHostManagedSockets>('IExtHostManagedSockets');

export class ExtHostManagedSockets implements IExtHostManagedSockets {
	declare readonly _serviceBrand: undefined;

	private readonly _proxy: MainThreadManagedSocketsShape;
	private _remoteSocketIdCounter = 0;
	private _factory: ManagedSocketFactory | null = null;
	private readonly _managedRemoteSockets: Map<number, ManagedSocket> = new Map();

	constructor(
		@IExtHostRpcService extHostRpc: IExtHostRpcService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(extHostRpc=${extHostRpc})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(extHostRpc=${extHostRpc})`);
		this._proxy = extHostRpc.getProxy(MainContext.MainThreadManagedSockets);
	}

	setFactory(socketFactoryId: number, makeConnection: () => Thenable<vscode.ManagedMessagePassing>): void {
		// Terminate all previous sockets
		for (const socket of this._managedRemoteSockets.values()) {
			// calling dispose() will lead to it removing itself from the map
			socket.dispose();
		}
		// Unregister previous factory
		if (this._factory) {
			this._proxy.$unregisterSocketFactory(this._factory.socketFactoryId);
		}

		this._factory = new ManagedSocketFactory(socketFactoryId, makeConnection);
		this._proxy.$registerSocketFactory(this._factory.socketFactoryId);
		consoleObservableLogger.debug('>>> Entering makeConnection()');
		consoleObservableLogger.debug('<<< Exiting makeConnection()');
	}

	makeConnection(): Promise<vscode.ManagedMessagePassing> {
		if (!this._factory) {
			consoleObservableLogger.debug('>>> Entering makeConnection()');
			throw new Error('No managed socket factory registered');
		}
		return Promise.resolve(this._factory.makeConnection());
	}

	async $openRemoteSocket(socketFactoryId: number): Promise<number> {
		if (!this._factory || this._factory.socketFactoryId !== socketFactoryId) {
			consoleObservableLogger.debug(`>>> Entering $openRemoteSocket(socketFactoryId=${socketFactoryId})`);
			consoleObservableLogger.debug(`<<< Exiting $openRemoteSocket(socketFactoryId=${socketFactoryId})`);
			throw new Error(`No socket factory with id ${socketFactoryId}`);
		}

		const id = (++this._remoteSocketIdCounter);
		consoleObservableLogger.debug(`$openRemoteSocket(socketFactoryId=${socketFactoryId}): id → ${id}`);
		const socket = await this._factory.makeConnection();
		consoleObservableLogger.debug(`$openRemoteSocket(socketFactoryId=${socketFactoryId}): socket → ${socket}`);
		const disposable = new DisposableStore();
		consoleObservableLogger.debug(`$openRemoteSocket(socketFactoryId=${socketFactoryId}): disposable → ${disposable}`);
		this._managedRemoteSockets.set(id, new ManagedSocket(id, socket, disposable));

		disposable.add(toDisposable(() => this._managedRemoteSockets.delete(id)));
		disposable.add(socket.onDidEnd(() => {
			this._proxy.$onDidManagedSocketEnd(id);
			disposable.dispose();
		}));
		disposable.add(socket.onDidClose(e => {
			this._proxy.$onDidManagedSocketClose(id, e?.stack ?? e?.message);
			disposable.dispose();
		}));
		disposable.add(socket.onDidReceiveMessage(e => this._proxy.$onDidManagedSocketHaveData(id, VSBuffer.wrap(e))));

		return id;
	}

	$remoteSocketWrite(socketId: number, buffer: VSBuffer): void {
		consoleObservableLogger.debug(`>>> Entering $remoteSocketWrite(socketId=${socketId},buffer=${buffer})`);
		this._managedRemoteSockets.get(socketId)?.actual.send(buffer.buffer);
		consoleObservableLogger.debug(`<<< Exiting $remoteSocketWrite(socketId=${socketId},buffer=${buffer})`);
	}

	$remoteSocketEnd(socketId: number): void {
		const socket = this._managedRemoteSockets.get(socketId);
		consoleObservableLogger.debug(`$remoteSocketEnd(socketId=${socketId}): socket → ${socket}`);
		if (socket) {
			consoleObservableLogger.debug(`>>> Entering $remoteSocketEnd(socketId=${socketId})`);
			socket.actual.end();
			socket.dispose();
			consoleObservableLogger.debug(`<<< Exiting $remoteSocketEnd(socketId=${socketId})`);
		}
	}

	async $remoteSocketDrain(socketId: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $remoteSocketDrain(socketId=${socketId})`);
		await this._managedRemoteSockets.get(socketId)?.actual.drain?.();
		consoleObservableLogger.debug(`<<< Exiting $remoteSocketDrain(socketId=${socketId})`);
	}
}

class ManagedSocketFactory {
	constructor(
		public readonly socketFactoryId: number,
		public readonly makeConnection: () => Thenable<vscode.ManagedMessagePassing>,
	) { }
}

class ManagedSocket extends Disposable {
	constructor(
		public readonly socketId: number,
		public readonly actual: vscode.ManagedMessagePassing,
		disposer: DisposableStore,
	) {
		super();
		this._register(disposer);
	}
}
