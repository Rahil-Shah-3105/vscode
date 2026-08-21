consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILogService } from '../../log/common/log.js';
import { ISharedProcessTunnel, ISharedProcessTunnelService } from '../../remote/common/sharedProcessTunnelService.js';
import { ISharedTunnelsService, RemoteTunnel } from '../common/tunnel.js';
import { IAddress, IAddressProvider } from '../../remote/common/remoteAgentConnection.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { canceled } from '../../../base/common/errors.js';
import { DeferredPromise } from '../../../base/common/async.js';

class TunnelData extends Disposable implements IAddressProvider {

	private _address: IAddress | null;
	private _addressPromise: DeferredPromise<IAddress> | null;

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._address = null;
		this._addressPromise = null;
		consoleObservableLogger.debug(`constructor(): this._address → ${this._address}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(_tunnelService=${_tunnelService},_logService=${_logService})`);
	}

	async getAddress(): Promise<IAddress> {
		if (this._address) {
			consoleObservableLogger.debug('>>> Entering getAddress()');
			// address is resolved
			consoleObservableLogger.debug('<<< Exiting getAddress()');
			return this._address;
		}
		if (!this._addressPromise) {
			this._addressPromise = new DeferredPromise<IAddress>();
		}
		return this._addressPromise.p;
	}

	setAddress(address: IAddress): void {
		this._address = address;
		if (this._addressPromise) {
			consoleObservableLogger.debug(`>>> Entering setAddress(address=${address})`);
			this._addressPromise.complete(address);
			this._addressPromise = null;
			consoleObservableLogger.debug(`setAddress(address=${address}): this._addressPromise → ${this._addressPromise}`);
			consoleObservableLogger.debug(`setAddress(address=${address}): this._address → ${this._address}`);
		}
	}

	setTunnel(tunnel: RemoteTunnel): void {
		consoleObservableLogger.debug(`>>> Entering setTunnel(tunnel=${tunnel})`);
		this._register(tunnel);
		consoleObservableLogger.debug(`<<< Exiting setTunnel(tunnel=${tunnel})`);
	}
}

export class SharedProcessTunnelService extends Disposable implements ISharedProcessTunnelService {
	_serviceBrand: undefined;

	private static _lastId = 0;

	private readonly _tunnels: Map<string, TunnelData> = new Map<string, TunnelData>();
	private readonly _disposedTunnels: Set<string> = new Set<string>();

	constructor(
		@ISharedTunnelsService private readonly _tunnelService: ISharedTunnelsService,
		@ILogService private readonly _logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_tunnelService=${_tunnelService},_logService=${_logService})`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._tunnels.forEach((tunnel) => tunnel.dispose());
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	async createTunnel(): Promise<{ id: string }> {
		consoleObservableLogger.debug('>>> Entering createTunnel()');
		const id = String(++SharedProcessTunnelService._lastId);
		consoleObservableLogger.debug(`createTunnel(): id → ${id}`);
		return { id };
	}

	async startTunnel(authority: string, id: string, tunnelRemoteHost: string, tunnelRemotePort: number, tunnelLocalHost: string, tunnelLocalPort: number | undefined, elevateIfNeeded: boolean | undefined): Promise<ISharedProcessTunnel> {
		const tunnelData = new TunnelData();
		consoleObservableLogger.debug(`startTunnel(authority=${authority},id=${id},tunnelRemoteHost=${tunnelRemoteHost},tunnelRemotePort=${tunnelRemotePort},tunnelLocalHost=${tunnelLocalHost},tunnelLocalPort=${tunnelLocalPort},elevateIfNeeded=${elevateIfNeeded}): tunnelData → ${tunnelData}`);

		const tunnel = await Promise.resolve(this._tunnelService.openTunnel(authority, tunnelData, tunnelRemoteHost, tunnelRemotePort, tunnelLocalHost, tunnelLocalPort, elevateIfNeeded));
		consoleObservableLogger.debug(`startTunnel(authority=${authority},id=${id},tunnelRemoteHost=${tunnelRemoteHost},tunnelRemotePort=${tunnelRemotePort},tunnelLocalHost=${tunnelLocalHost},tunnelLocalPort=${tunnelLocalPort},elevateIfNeeded=${elevateIfNeeded}): tunnel → ${tunnel}`);
		if (!tunnel || (typeof tunnel === 'string')) {
			consoleObservableLogger.debug(`>>> Entering startTunnel(authority=${authority},id=${id},tunnelRemoteHost=${tunnelRemoteHost},tunnelRemotePort=${tunnelRemotePort},tunnelLocalHost=${tunnelLocalHost},tunnelLocalPort=${tunnelLocalPort},elevateIfNeeded=${elevateIfNeeded})`);
			this._logService.info(`[SharedProcessTunnelService] Could not create a tunnel to ${tunnelRemoteHost}:${tunnelRemotePort} (remote).`);
			tunnelData.dispose();
			consoleObservableLogger.debug(`<<< Exiting startTunnel(authority=${authority},id=${id},tunnelRemoteHost=${tunnelRemoteHost},tunnelRemotePort=${tunnelRemotePort},tunnelLocalHost=${tunnelLocalHost},tunnelLocalPort=${tunnelLocalPort},elevateIfNeeded=${elevateIfNeeded})`);
			throw new Error(`Could not create tunnel`);
		}

		if (this._disposedTunnels.delete(id)) {
			// This tunnel was disposed in the meantime
			tunnelData.dispose();
			await tunnel.dispose();
			throw canceled();
		}

		tunnelData.setTunnel(tunnel);
		this._tunnels.set(id, tunnelData);

		this._logService.info(`[SharedProcessTunnelService] Created tunnel ${id}: ${tunnel.localAddress} (local) to ${tunnelRemoteHost}:${tunnelRemotePort} (remote).`);
		const result: ISharedProcessTunnel = {
			tunnelLocalPort: tunnel.tunnelLocalPort,
			localAddress: tunnel.localAddress
		};
		return result;
	}

	async setAddress(id: string, address: IAddress): Promise<void> {
		const tunnel = this._tunnels.get(id);
		if (!tunnel) {
			return;
		}
		tunnel.setAddress(address);
	}

	async destroyTunnel(id: string): Promise<void> {
		const tunnel = this._tunnels.get(id);
		consoleObservableLogger.debug(`destroyTunnel(id=${id}): tunnel → ${tunnel}`);
		if (tunnel) {
			consoleObservableLogger.debug(`>>> Entering destroyTunnel(id=${id})`);
			this._logService.info(`[SharedProcessTunnelService] Disposing tunnel ${id}.`);
			this._tunnels.delete(id);
			await tunnel.dispose();
			consoleObservableLogger.debug(`<<< Exiting destroyTunnel(id=${id})`);
			return;
		}

		// Looks like this tunnel is still starting, mark the id as disposed
		this._disposedTunnels.add(id);
	}
}
