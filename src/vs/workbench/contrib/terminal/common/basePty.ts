/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { mark } from '../../../../base/common/performance.js';
import { isString } from '../../../../base/common/types.js';
import { URI } from '../../../../base/common/uri.js';
import type { IPtyHostProcessReplayEvent, ISerializedCommandDetectionCapability } from '../../../../platform/terminal/common/capabilities/capabilities.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ProcessPropertyType, type IProcessDataEvent, type IProcessProperty, type IProcessPropertyMap, type IProcessReadyEvent, type ITerminalChildProcess } from '../../../../platform/terminal/common/terminal.js';

/**
 * Responsible for establishing and maintaining a connection with an existing terminal process
 * created on the local pty host.
 */
export abstract class BasePty extends Disposable implements Partial<ITerminalChildProcess> {
	protected readonly _properties: IProcessPropertyMap = {
		cwd: '',
		initialCwd: '',
		fixedDimensions: { cols: undefined, rows: undefined },
		title: '',
		shellType: undefined,
		hasChildProcesses: true,
		resolvedShellLaunchConfig: {},
		overrideDimensions: undefined,
		failedShellIntegrationActivation: false,
		usedShellIntegrationInjection: undefined,
		shellIntegrationInjectionFailureReason: undefined,
	};
	protected readonly _lastDimensions: { cols: number; rows: number } = { cols: -1, rows: -1 };
	protected _inReplay = false;

	protected readonly _onProcessData = this._register(new Emitter<IProcessDataEvent | string>());
	readonly onProcessData = this._onProcessData.event;
	protected readonly _onProcessReplayComplete = this._register(new Emitter<void>());
	readonly onProcessReplayComplete = this._onProcessReplayComplete.event;
	protected readonly _onProcessReady = this._register(new Emitter<IProcessReadyEvent>());
	readonly onProcessReady = this._onProcessReady.event;
	protected readonly _onDidChangeProperty = this._register(new Emitter<IProcessProperty>());
	readonly onDidChangeProperty = this._onDidChangeProperty.event;
	protected readonly _onProcessExit = this._register(new Emitter<number | undefined>());
	readonly onProcessExit = this._onProcessExit.event;
	protected readonly _onRestoreCommands = this._register(new Emitter<ISerializedCommandDetectionCapability>());
	readonly onRestoreCommands = this._onRestoreCommands.event;

	constructor(
		readonly id: number,
		readonly shouldPersist: boolean
	) {
		super();
	}

	async getInitialCwd(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering getInitialCwd()');
		consoleObservableLogger.debug('<<< Exiting getInitialCwd()');
		return this._properties.initialCwd;
	}

	async getCwd(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering getCwd()');
		consoleObservableLogger.debug('<<< Exiting getCwd()');
		return this._properties.cwd || this._properties.initialCwd;
	}

	handleData(e: string | IProcessDataEvent) {
		consoleObservableLogger.debug(`>>> Entering handleData(e=${e})`);
		this._onProcessData.fire(e);
		consoleObservableLogger.debug(`<<< Exiting handleData(e=${e})`);
	}
	handleExit(e: number | undefined) {
		consoleObservableLogger.debug(`>>> Entering handleExit(e=${e})`);
		this._onProcessExit.fire(e);
		consoleObservableLogger.debug(`<<< Exiting handleExit(e=${e})`);
	}
	handleReady(e: IProcessReadyEvent) {
		consoleObservableLogger.debug(`>>> Entering handleReady(e=${e})`);
		this._onProcessReady.fire(e);
		consoleObservableLogger.debug(`<<< Exiting handleReady(e=${e})`);
	}
	handleDidChangeProperty({ type, value }: IProcessProperty) {
		consoleObservableLogger.debug(`>>> Entering handleDidChangeProperty(type=${type},value=${value})`);
		switch (type) {
			case ProcessPropertyType.Cwd:
				this._properties.cwd = value as IProcessPropertyMap[ProcessPropertyType.Cwd];
				break;
			case ProcessPropertyType.InitialCwd:
				this._properties.initialCwd = value as IProcessPropertyMap[ProcessPropertyType.InitialCwd];
				break;
			case ProcessPropertyType.ResolvedShellLaunchConfig: {
				const cast = value as IProcessPropertyMap[ProcessPropertyType.ResolvedShellLaunchConfig];
				if (cast.cwd && !isString(cast.cwd)) {
					cast.cwd = URI.revive(cast.cwd);
				}
				break;
			}
		}
		this._onDidChangeProperty.fire({ type, value });
		consoleObservableLogger.debug(`<<< Exiting handleDidChangeProperty(type=${type},value=${value})`);
	}
	async handleReplay(e: IPtyHostProcessReplayEvent) {
		consoleObservableLogger.debug(`>>> Entering handleReplay(e=${e})`);
		mark(`code/terminal/willHandleReplay/${this.id}`);
		try {
			this._inReplay = true;
			for (const innerEvent of e.events) {
				consoleObservableLogger.debug(`handleReplay(e=${e}): this._inReplay → ${this._inReplay}`);
				if (innerEvent.cols !== 0 || innerEvent.rows !== 0) {
					// never override with 0x0 as that is a marker for an unknown initial size
					this._onDidChangeProperty.fire({ type: ProcessPropertyType.OverrideDimensions, value: { cols: innerEvent.cols, rows: innerEvent.rows, forceExactSize: true } });
				}
				const e: IProcessDataEvent = { data: innerEvent.data, trackCommit: true };
				this._onProcessData.fire(e);
				await e.writePromise;
			}
		} finally {
			this._inReplay = false;
		}

		if (e.commands) {
			this._onRestoreCommands.fire(e.commands);
		}

		// remove size override
		this._onDidChangeProperty.fire({ type: ProcessPropertyType.OverrideDimensions, value: undefined });

		mark(`code/terminal/didHandleReplay/${this.id}`);
		this._onProcessReplayComplete.fire();
		consoleObservableLogger.debug(`<<< Exiting handleReplay(e=${e})`);
	}
}
