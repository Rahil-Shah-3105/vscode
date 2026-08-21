consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITerminalLaunchResult, IProcessPropertyMap, IPtyService, ITerminalChildProcess, ITerminalLaunchError, ProcessPropertyType } from '../../../../platform/terminal/common/terminal.js';
import { BasePty } from '../common/basePty.js';

/**
 * Responsible for establishing and maintaining a connection with an existing terminal process
 * created on the local pty host.
 */
export class LocalPty extends BasePty implements ITerminalChildProcess {
	constructor(
		id: number,
		shouldPersist: boolean,
		private readonly _proxy: IPtyService
	) {
		super(id, shouldPersist);
	}

	start(): Promise<ITerminalLaunchError | ITerminalLaunchResult | undefined> {
		consoleObservableLogger.debug('>>> Entering start()');
		consoleObservableLogger.debug('<<< Exiting start()');
		return this._proxy.start(this.id);
	}

	detach(forcePersist?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering detach(forcePersist=${forcePersist})`);
		consoleObservableLogger.debug(`<<< Exiting detach(forcePersist=${forcePersist})`);
		return this._proxy.detachFromProcess(this.id, forcePersist);
	}

	shutdown(immediate: boolean): void {
		consoleObservableLogger.debug(`>>> Entering shutdown(immediate=${immediate})`);
		this._proxy.shutdown(this.id, immediate);
		consoleObservableLogger.debug(`<<< Exiting shutdown(immediate=${immediate})`);
	}

	async processBinary(data: string): Promise<void> {
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering processBinary(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting processBinary(data=${data})`);
			return;
		}
		return this._proxy.processBinary(this.id, data);
	}

	input(data: string): void {
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering input(data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting input(data=${data})`);
			return;
		}
		this._proxy.input(this.id, data);
	}

	sendSignal(signal: string): void {
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering sendSignal(signal=${signal})`);
			consoleObservableLogger.debug(`<<< Exiting sendSignal(signal=${signal})`);
			return;
		}
		this._proxy.sendSignal(this.id, signal);
	}

	resize(cols: number, rows: number, pixelWidth?: number, pixelHeight?: number): void {
		if (this._inReplay || this._lastDimensions.cols === cols && this._lastDimensions.rows === rows) {
			consoleObservableLogger.debug(`>>> Entering resize(cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
			consoleObservableLogger.debug(`<<< Exiting resize(cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
			return;
		}
		this._lastDimensions.cols = cols;
		this._lastDimensions.rows = rows;
		this._proxy.resize(this.id, cols, rows, pixelWidth, pixelHeight);
	}

	async clearBuffer(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering clearBuffer()');
		this._proxy.clearBuffer?.(this.id);
		consoleObservableLogger.debug('<<< Exiting clearBuffer()');
	}

	freePortKillProcess(port: string): Promise<{ port: string; processId: string }> {
		if (!this._proxy.freePortKillProcess) {
			consoleObservableLogger.debug(`>>> Entering freePortKillProcess(port=${port})`);
		consoleObservableLogger.debug(`<<< Exiting freePortKillProcess(port=${port})`);
			throw new Error('freePortKillProcess does not exist on the local pty service');
		}
		return this._proxy.freePortKillProcess(port);
	}

	async refreshProperty<T extends ProcessPropertyType>(type: T): Promise<IProcessPropertyMap[T]> {
		consoleObservableLogger.debug(`>>> Entering refreshProperty(type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting refreshProperty(type=${type})`);
		return this._proxy.refreshProperty(this.id, type);
	}

	async updateProperty<T extends ProcessPropertyType>(type: T, value: IProcessPropertyMap[T]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateProperty(type=${type},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting updateProperty(type=${type},value=${value})`);
		return this._proxy.updateProperty(this.id, type, value);
	}

	acknowledgeDataEvent(charCount: number): void {
		if (this._inReplay) {
			consoleObservableLogger.debug(`>>> Entering acknowledgeDataEvent(charCount=${charCount})`);
			consoleObservableLogger.debug(`<<< Exiting acknowledgeDataEvent(charCount=${charCount})`);
			return;
		}
		this._proxy.acknowledgeDataEvent(this.id, charCount);
	}

	setUnicodeVersion(version: '6' | '11'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUnicodeVersion(version=${version})`);
		consoleObservableLogger.debug(`<<< Exiting setUnicodeVersion(version=${version})`);
		return this._proxy.setUnicodeVersion(this.id, version);
	}

	handleOrphanQuestion() {
		consoleObservableLogger.debug('>>> Entering handleOrphanQuestion()');
		this._proxy.orphanQuestionReply(this.id);
		consoleObservableLogger.debug('<<< Exiting handleOrphanQuestion()');
	}
}
