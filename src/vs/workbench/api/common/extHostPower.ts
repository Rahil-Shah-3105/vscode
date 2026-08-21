consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import { IExtHostRpcService } from './extHostRpcService.js';
import { ExtHostPowerShape, MainContext, MainThreadPowerShape, PowerSaveBlockerType, PowerSystemIdleState, PowerThermalState } from './extHost.protocol.js';

export class ExtHostPower extends Disposable implements ExtHostPowerShape {

	declare _serviceBrand: undefined;

	private readonly _proxy: MainThreadPowerShape;

	// Events
	private readonly _onDidSuspend = this._register(new Emitter<void>());
	readonly onDidSuspend: Event<void> = this._onDidSuspend.event;

	private readonly _onDidResume = this._register(new Emitter<void>());
	readonly onDidResume: Event<void> = this._onDidResume.event;

	private readonly _onDidChangeOnBatteryPower = this._register(new Emitter<boolean>());
	readonly onDidChangeOnBatteryPower: Event<boolean> = this._onDidChangeOnBatteryPower.event;

	private readonly _onDidChangeThermalState = this._register(new Emitter<PowerThermalState>());
	readonly onDidChangeThermalState: Event<PowerThermalState> = this._onDidChangeThermalState.event;

	private readonly _onDidChangeSpeedLimit = this._register(new Emitter<number>());
	readonly onDidChangeSpeedLimit: Event<number> = this._onDidChangeSpeedLimit.event;

	private readonly _onWillShutdown = this._register(new Emitter<void>());
	readonly onWillShutdown: Event<void> = this._onWillShutdown.event;

	private readonly _onDidLockScreen = this._register(new Emitter<void>());
	readonly onDidLockScreen: Event<void> = this._onDidLockScreen.event;

	private readonly _onDidUnlockScreen = this._register(new Emitter<void>());
	readonly onDidUnlockScreen: Event<void> = this._onDidUnlockScreen.event;

	constructor(
		@IExtHostRpcService extHostRpc: IExtHostRpcService,
	) {
		super();
		this._proxy = extHostRpc.getProxy(MainContext.MainThreadPower);
	}

	// === Proxy callbacks (called by MainThread) ===

	$onDidSuspend(): void {
		consoleObservableLogger.debug('>>> Entering $onDidSuspend()');
		this._onDidSuspend.fire();
		consoleObservableLogger.debug('<<< Exiting $onDidSuspend()');
	}

	$onDidResume(): void {
		consoleObservableLogger.debug('>>> Entering $onDidResume()');
		this._onDidResume.fire();
		consoleObservableLogger.debug('<<< Exiting $onDidResume()');
	}

	$onDidChangeOnBatteryPower(isOnBattery: boolean): void {
		consoleObservableLogger.debug(`>>> Entering $onDidChangeOnBatteryPower(isOnBattery=${isOnBattery})`);
		this._onDidChangeOnBatteryPower.fire(isOnBattery);
		consoleObservableLogger.debug(`<<< Exiting $onDidChangeOnBatteryPower(isOnBattery=${isOnBattery})`);
	}

	$onDidChangeThermalState(state: PowerThermalState): void {
		consoleObservableLogger.debug(`>>> Entering $onDidChangeThermalState(state=${state})`);
		this._onDidChangeThermalState.fire(state);
		consoleObservableLogger.debug(`<<< Exiting $onDidChangeThermalState(state=${state})`);
	}

	$onDidChangeSpeedLimit(limit: number): void {
		consoleObservableLogger.debug(`>>> Entering $onDidChangeSpeedLimit(limit=${limit})`);
		this._onDidChangeSpeedLimit.fire(limit);
		consoleObservableLogger.debug(`<<< Exiting $onDidChangeSpeedLimit(limit=${limit})`);
	}

	$onWillShutdown(): void {
		consoleObservableLogger.debug('>>> Entering $onWillShutdown()');
		this._onWillShutdown.fire();
		consoleObservableLogger.debug('<<< Exiting $onWillShutdown()');
	}

	$onDidLockScreen(): void {
		consoleObservableLogger.debug('>>> Entering $onDidLockScreen()');
		this._onDidLockScreen.fire();
		consoleObservableLogger.debug('<<< Exiting $onDidLockScreen()');
	}

	$onDidUnlockScreen(): void {
		consoleObservableLogger.debug('>>> Entering $onDidUnlockScreen()');
		this._onDidUnlockScreen.fire();
		consoleObservableLogger.debug('<<< Exiting $onDidUnlockScreen()');
	}

	// === API for extensions ===

	getSystemIdleState(idleThresholdSeconds: number): Promise<PowerSystemIdleState> {
		consoleObservableLogger.debug(`>>> Entering getSystemIdleState(idleThresholdSeconds=${idleThresholdSeconds})`);
		consoleObservableLogger.debug(`<<< Exiting getSystemIdleState(idleThresholdSeconds=${idleThresholdSeconds})`);
		return this._proxy.$getSystemIdleState(idleThresholdSeconds);
	}

	getSystemIdleTime(): Promise<number> {
		consoleObservableLogger.debug('>>> Entering getSystemIdleTime()');
		consoleObservableLogger.debug('<<< Exiting getSystemIdleTime()');
		return this._proxy.$getSystemIdleTime();
	}

	getCurrentThermalState(): Promise<PowerThermalState> {
		consoleObservableLogger.debug('>>> Entering getCurrentThermalState()');
		consoleObservableLogger.debug('<<< Exiting getCurrentThermalState()');
		return this._proxy.$getCurrentThermalState();
	}

	isOnBatteryPower(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering isOnBatteryPower()');
		consoleObservableLogger.debug('<<< Exiting isOnBatteryPower()');
		return this._proxy.$isOnBatteryPower();
	}

	async startPowerSaveBlocker(type: PowerSaveBlockerType): Promise<{ id: number; isStarted: boolean; dispose: () => void }> {
		const id = await this._proxy.$startPowerSaveBlocker(type);
		consoleObservableLogger.debug(`startPowerSaveBlocker(type=${type}): id → ${id}`);
		const proxy = this._proxy;
		const isSupported = id >= 0;
		let disposed = false;

		return {
			id,
			get isStarted(): boolean {
				consoleObservableLogger.debug(`startPowerSaveBlocker(type=${type}): disposed → ${disposed}`);
				return isSupported && !disposed;
			},
			dispose: () => {
				if (isSupported && !disposed) {
					disposed = true;
					proxy.$stopPowerSaveBlocker(id);
				}
			}
		};
	}
}

export const IExtHostPower = createDecorator<IExtHostPower>('IExtHostPower');
export interface IExtHostPower extends ExtHostPower, ExtHostPowerShape { }
