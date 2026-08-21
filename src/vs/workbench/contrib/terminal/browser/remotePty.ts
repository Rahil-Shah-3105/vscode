consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Barrier } from '../../../../base/common/async.js';
import { ITerminalLaunchResult, IProcessPropertyMap, ITerminalChildProcess, ITerminalLaunchError, ITerminalLogService, ProcessPropertyType } from '../../../../platform/terminal/common/terminal.js';
import { BasePty } from '../common/basePty.js';
import { RemoteTerminalChannelClient } from '../common/remote/remoteTerminalChannel.js';
import { IRemoteAgentService } from '../../../services/remote/common/remoteAgentService.js';
import { hasKey } from '../../../../base/common/types.js';

export class RemotePty extends BasePty implements ITerminalChildProcess {
	private readonly _startBarrier: Barrier;

	constructor(
		id: number,
		shouldPersist: boolean,
		private readonly _remoteTerminalChannel: RemoteTerminalChannelClient,
		@IRemoteAgentService private readonly _remoteAgentService: IRemoteAgentService,
		@ITerminalLogService private readonly _logService: ITerminalLogService
	) {
		super(id, shouldPersist);
		this._startBarrier = new Barrier();
	}

	async start(): Promise<ITerminalLaunchError | ITerminalLaunchResult | undefined> {
		// Fetch the environment to check shell permissions
		const env = await this._remoteAgentService.getEnvironment();
		consoleObservableLogger.debug(`start(): env → ${env}`);
		consoleObservableLogger.debug('>>> Entering start()');
		if (!env) {
			// Extension host processes are only allowed in remote extension hosts currently
			throw new Error('Could not fetch remote environment');
		}

		this._logService.trace('Spawning remote agent process', { terminalId: this.id });

		const startResult = await this._remoteTerminalChannel.start(this.id);
		consoleObservableLogger.debug(`start(): startResult → ${startResult}`);

		if (startResult && hasKey(startResult, { message: true })) {
			// An error occurred
			return startResult;
		}

		this._startBarrier.open();
		consoleObservableLogger.debug('<<< Exiting start()');
		return startResult;
	}

	async detach(forcePersist?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering detach(forcePersist=${forcePersist})`);
		await this._startBarrier.wait();
		consoleObservableLogger.debug(`<<< Exiting detach(forcePersist=${forcePersist})`);
		return this._remoteTerminalChannel.detachFromProcess(this.id, forcePersist);
	}

	shutdown(immediate: boolean): void {
		this._startBarrier.wait().then(_ => {
			consoleObservableLogger.debug(`>>> Entering shutdown(immediate=${immediate})`);
			this._remoteTerminalChannel.shutdown(this.id, immediate);
		});
	}

	input(data: string): void {
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering input(data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting input(data=${data})`);
			return;
		}

		this._startBarrier.wait().then(_ => {
			this._remoteTerminalChannel.input(this.id, data);
		});
	}

	sendSignal(signal: string): void {
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering sendSignal(signal=${signal})`);
			consoleObservableLogger.debug(`<<< Exiting sendSignal(signal=${signal})`);
			return;
		}

		this._startBarrier.wait().then(_ => {
			this._remoteTerminalChannel.sendSignal(this.id, signal);
		});
	}

	processBinary(e: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering processBinary(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting processBinary(e=${e})`);
		return this._remoteTerminalChannel.processBinary(this.id, e);
	}

	resize(cols: number, rows: number, pixelWidth?: number, pixelHeight?: number): void {
		if (this._inReplay || this._lastDimensions.cols === cols && this._lastDimensions.rows === rows) {
			consoleObservableLogger.debug(`>>> Entering resize(cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
			consoleObservableLogger.debug(`<<< Exiting resize(cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
			return;
		}
		this._startBarrier.wait().then(_ => {
			this._lastDimensions.cols = cols;
			this._lastDimensions.rows = rows;
			this._remoteTerminalChannel.resize(this.id, cols, rows, pixelWidth, pixelHeight);
		});
	}

	async clearBuffer(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering clearBuffer()');
		await this._remoteTerminalChannel.clearBuffer(this.id);
		consoleObservableLogger.debug('<<< Exiting clearBuffer()');
	}

	freePortKillProcess(port: string): Promise<{ port: string; processId: string }> {
		if (!this._remoteTerminalChannel.freePortKillProcess) {
			consoleObservableLogger.debug(`>>> Entering freePortKillProcess(port=${port})`);
		consoleObservableLogger.debug(`<<< Exiting freePortKillProcess(port=${port})`);
			throw new Error('freePortKillProcess does not exist on the local pty service');
		}
		return this._remoteTerminalChannel.freePortKillProcess(port);
	}

	acknowledgeDataEvent(charCount: number): void {
		// Support flow control for server spawned processes
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering acknowledgeDataEvent(charCount=${charCount})`);
			consoleObservableLogger.debug(`<<< Exiting acknowledgeDataEvent(charCount=${charCount})`);
			return;
		}

		this._startBarrier.wait().then(_ => {
			this._remoteTerminalChannel.acknowledgeDataEvent(this.id, charCount);
		});
	}

	async setUnicodeVersion(version: '6' | '11'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUnicodeVersion(version=${version})`);
		consoleObservableLogger.debug(`<<< Exiting setUnicodeVersion(version=${version})`);
		return this._remoteTerminalChannel.setUnicodeVersion(this.id, version);
	}

	async refreshProperty<T extends ProcessPropertyType>(type: T): Promise<IProcessPropertyMap[T]> {
		consoleObservableLogger.debug(`>>> Entering refreshProperty(type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting refreshProperty(type=${type})`);
		return this._remoteTerminalChannel.refreshProperty(this.id, type);
	}

	async updateProperty<T extends ProcessPropertyType>(type: T, value: IProcessPropertyMap[T]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateProperty(type=${type},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting updateProperty(type=${type},value=${value})`);
		return this._remoteTerminalChannel.updateProperty(this.id, type, value);
	}

	handleOrphanQuestion() {
		consoleObservableLogger.debug('>>> Entering handleOrphanQuestion()');
		this._remoteTerminalChannel.orphanQuestionReply(this.id);
		consoleObservableLogger.debug('<<< Exiting handleOrphanQuestion()');
	}
}
