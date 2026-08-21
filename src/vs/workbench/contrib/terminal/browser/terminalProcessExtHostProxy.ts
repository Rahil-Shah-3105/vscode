consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IProcessReadyEvent, IShellLaunchConfig, ITerminalChildProcess, ITerminalDimensions, ITerminalLaunchError, IProcessProperty, ProcessPropertyType, IProcessPropertyMap } from '../../../../platform/terminal/common/terminal.js';
import { ITerminalService } from './terminal.js';
import { ITerminalProcessExtHostProxy } from '../common/terminal.js';

export class TerminalProcessExtHostProxy extends Disposable implements ITerminalChildProcess, ITerminalProcessExtHostProxy {
	readonly id = 0;
	readonly shouldPersist = false;

	private readonly _onProcessData = this._register(new Emitter<string>());
	readonly onProcessData: Event<string> = this._onProcessData.event;
	private readonly _onProcessReady = this._register(new Emitter<IProcessReadyEvent>());
	get onProcessReady(): Event<IProcessReadyEvent> { return this._onProcessReady.event; }

	private readonly _onStart = this._register(new Emitter<void>());
	readonly onStart: Event<void> = this._onStart.event;
	private readonly _onInput = this._register(new Emitter<string>());
	readonly onInput: Event<string> = this._onInput.event;
	private readonly _onBinary = this._register(new Emitter<string>());
	readonly onBinary: Event<string> = this._onBinary.event;
	private readonly _onResize: Emitter<{ cols: number; rows: number }> = this._register(new Emitter<{ cols: number; rows: number }>());
	readonly onResize: Event<{ cols: number; rows: number }> = this._onResize.event;
	private readonly _onAcknowledgeDataEvent = this._register(new Emitter<number>());
	readonly onAcknowledgeDataEvent: Event<number> = this._onAcknowledgeDataEvent.event;
	private readonly _onShutdown = this._register(new Emitter<boolean>());
	readonly onShutdown: Event<boolean> = this._onShutdown.event;
	private readonly _onRequestInitialCwd = this._register(new Emitter<void>());
	readonly onRequestInitialCwd: Event<void> = this._onRequestInitialCwd.event;
	private readonly _onRequestCwd = this._register(new Emitter<void>());
	readonly onRequestCwd: Event<void> = this._onRequestCwd.event;
	private readonly _onDidChangeProperty = this._register(new Emitter<IProcessProperty>());
	readonly onDidChangeProperty = this._onDidChangeProperty.event;
	private readonly _onProcessExit = this._register(new Emitter<number | undefined>());
	readonly onProcessExit: Event<number | undefined> = this._onProcessExit.event;

	private _pendingInitialCwdRequests: ((value: string | PromiseLike<string>) => void)[] = [];
	private _pendingCwdRequests: ((value: string | PromiseLike<string>) => void)[] = [];

	constructor(
		public instanceId: number,
		private _cols: number,
		private _rows: number,
		@ITerminalService private readonly _terminalService: ITerminalService,
	) {
		super();
	}

	emitData(data: string): void {
		consoleObservableLogger.debug(`>>> Entering emitData(data=${data})`);
		this._onProcessData.fire(data);
		consoleObservableLogger.debug(`<<< Exiting emitData(data=${data})`);
	}

	emitTitle(title: string): void {
		consoleObservableLogger.debug(`>>> Entering emitTitle(title=${title})`);
		this._onDidChangeProperty.fire({ type: ProcessPropertyType.Title, value: title });
		consoleObservableLogger.debug(`<<< Exiting emitTitle(title=${title})`);
	}

	emitReady(pid: number, cwd: string): void {
		consoleObservableLogger.debug(`>>> Entering emitReady(pid=${pid},cwd=${cwd})`);
		this._onProcessReady.fire({ pid, cwd, windowsPty: undefined });
		consoleObservableLogger.debug(`<<< Exiting emitReady(pid=${pid},cwd=${cwd})`);
	}

	emitProcessProperty({ type, value }: IProcessProperty): void {
		switch (type) {
			case ProcessPropertyType.Cwd:
				this.emitCwd(value as IProcessPropertyMap[ProcessPropertyType.Cwd]);
				break;
			case ProcessPropertyType.InitialCwd:
				this.emitInitialCwd(value as IProcessPropertyMap[ProcessPropertyType.InitialCwd]);
				break;
			case ProcessPropertyType.Title:
				this.emitTitle(value as IProcessPropertyMap[ProcessPropertyType.Title]);
				break;
			case ProcessPropertyType.OverrideDimensions:
				this.emitOverrideDimensions(value as IProcessPropertyMap[ProcessPropertyType.OverrideDimensions]);
				break;
			case ProcessPropertyType.ResolvedShellLaunchConfig:
				this.emitResolvedShellLaunchConfig(value as IProcessPropertyMap[ProcessPropertyType.ResolvedShellLaunchConfig]);
				consoleObservableLogger.debug('<<< Exiting emitProcessProperty()');
				break;
		}
	}

	emitExit(exitCode: number | undefined): void {
		consoleObservableLogger.debug(`>>> Entering emitExit(exitCode=${exitCode})`);
		this._onProcessExit.fire(exitCode);
		this.dispose();
		consoleObservableLogger.debug(`<<< Exiting emitExit(exitCode=${exitCode})`);
	}

	emitOverrideDimensions(dimensions: ITerminalDimensions | undefined): void {
		consoleObservableLogger.debug(`>>> Entering emitOverrideDimensions(dimensions=${dimensions})`);
		this._onDidChangeProperty.fire({ type: ProcessPropertyType.OverrideDimensions, value: dimensions });
		consoleObservableLogger.debug(`<<< Exiting emitOverrideDimensions(dimensions=${dimensions})`);
	}

	emitResolvedShellLaunchConfig(shellLaunchConfig: IShellLaunchConfig): void {
		consoleObservableLogger.debug(`>>> Entering emitResolvedShellLaunchConfig(shellLaunchConfig=${shellLaunchConfig})`);
		this._onDidChangeProperty.fire({ type: ProcessPropertyType.ResolvedShellLaunchConfig, value: shellLaunchConfig });
		consoleObservableLogger.debug(`<<< Exiting emitResolvedShellLaunchConfig(shellLaunchConfig=${shellLaunchConfig})`);
	}

	emitInitialCwd(initialCwd: string): void {
		while (this._pendingInitialCwdRequests.length > 0) {
			consoleObservableLogger.debug(`>>> Entering emitInitialCwd(initialCwd=${initialCwd})`);
			this._pendingInitialCwdRequests.pop()!(initialCwd);
			consoleObservableLogger.debug(`<<< Exiting emitInitialCwd(initialCwd=${initialCwd})`);
		}
	}

	emitCwd(cwd: string): void {
		while (this._pendingCwdRequests.length > 0) {
			consoleObservableLogger.debug(`>>> Entering emitCwd(cwd=${cwd})`);
			this._pendingCwdRequests.pop()!(cwd);
			consoleObservableLogger.debug(`<<< Exiting emitCwd(cwd=${cwd})`);
		}
	}

	async start(): Promise<ITerminalLaunchError | undefined> {
		consoleObservableLogger.debug('>>> Entering start()');
		consoleObservableLogger.debug('<<< Exiting start()');
		return this._terminalService.requestStartExtensionTerminal(this, this._cols, this._rows);
	}

	shutdown(immediate: boolean): void {
		consoleObservableLogger.debug(`>>> Entering shutdown(immediate=${immediate})`);
		this._onShutdown.fire(immediate);
		consoleObservableLogger.debug(`<<< Exiting shutdown(immediate=${immediate})`);
	}

	input(data: string): void {
		consoleObservableLogger.debug(`>>> Entering input(data=${data})`);
		this._onInput.fire(data);
		consoleObservableLogger.debug(`<<< Exiting input(data=${data})`);
	}

	sendSignal(signal: string): void {
		consoleObservableLogger.debug(`>>> Entering sendSignal(signal=${signal})`);
		// No-op - Extension terminals don't have direct process access
		consoleObservableLogger.debug(`<<< Exiting sendSignal(signal=${signal})`);
	}

	resize(cols: number, rows: number): void {
		consoleObservableLogger.debug(`>>> Entering resize(cols=${cols},rows=${rows})`);
		this._onResize.fire({ cols, rows });
		consoleObservableLogger.debug(`<<< Exiting resize(cols=${cols},rows=${rows})`);
	}

	clearBuffer(): void {
		consoleObservableLogger.debug('>>> Entering clearBuffer()');
		// no-op
		consoleObservableLogger.debug('<<< Exiting clearBuffer()');
	}

	acknowledgeDataEvent(): void {
		consoleObservableLogger.debug('>>> Entering acknowledgeDataEvent()');
		// Flow control is disabled for extension terminals
		consoleObservableLogger.debug('<<< Exiting acknowledgeDataEvent()');
	}

	async setUnicodeVersion(version: '6' | '11'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUnicodeVersion(version=${version})`);
		// No-op
		consoleObservableLogger.debug(`<<< Exiting setUnicodeVersion(version=${version})`);
	}

	async processBinary(data: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering processBinary(data=${data})`);
		// Disabled for extension terminals
		this._onBinary.fire(data);
		consoleObservableLogger.debug(`<<< Exiting processBinary(data=${data})`);
	}

	getInitialCwd(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering getInitialCwd()');
		return new Promise<string>(resolve => {
			this._onRequestInitialCwd.fire();
			this._pendingInitialCwdRequests.push(resolve);
		});
		consoleObservableLogger.debug('<<< Exiting getInitialCwd()');
	}

	getCwd(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering getCwd()');
		return new Promise<string>(resolve => {
			this._onRequestCwd.fire();
			this._pendingCwdRequests.push(resolve);
		});
		consoleObservableLogger.debug('<<< Exiting getCwd()');
	}

	async refreshProperty<T extends ProcessPropertyType>(type: T): Promise<IProcessPropertyMap[T]> {
		consoleObservableLogger.debug(`>>> Entering refreshProperty(type=${type})`);
		// throws if called in extHostTerminalService
		consoleObservableLogger.debug(`<<< Exiting refreshProperty(type=${type})`);
		throw new Error('refreshProperty not implemented on extension host');
	}

	async updateProperty<T extends ProcessPropertyType>(type: T, value: IProcessPropertyMap[T]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateProperty(type=${type},value=${value})`);
		// throws if called in extHostTerminalService
		consoleObservableLogger.debug(`<<< Exiting updateProperty(type=${type},value=${value})`);
	}
}
