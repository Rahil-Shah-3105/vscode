/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '../../../base/common/lifecycle.js';
import { IProcessEnvironment, OS, OperatingSystem, isWindows } from '../../../base/common/platform.js';
import { ProxyChannel } from '../../../base/parts/ipc/common/ipc.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { ILogService, ILoggerService, LogLevel } from '../../log/common/log.js';
import { RemoteLoggerChannelClient } from '../../log/common/logIpc.js';
import { getResolvedShellEnv } from '../../shell/node/shellEnv.js';
import { IPtyHostProcessReplayEvent } from '../common/capabilities/capabilities.js';
import { RequestStore } from '../common/requestStore.js';
import { HeartbeatConstants, IHeartbeatService, ITerminalLaunchResult, IProcessDataEvent, IProcessProperty, IProcessPropertyMap, IProcessReadyEvent, IPtyHostLatencyMeasurement, IPtyHostService, IPtyService, IRequestResolveVariablesEvent, ISerializedTerminalState, IShellLaunchConfig, ITerminalLaunchError, ITerminalProcessOptions, ITerminalProfile, ITerminalsLayoutInfo, ProcessPropertyType, TerminalIcon, TerminalIpcChannels, TerminalSettingId, TitleEventSource } from '../common/terminal.js';
import { registerTerminalPlatformConfiguration } from '../common/terminalPlatformConfiguration.js';
import { IGetTerminalLayoutInfoArgs, IProcessDetails, ISetTerminalLayoutInfoArgs } from '../common/terminalProcess.js';
import { IPtyHostConnection, IPtyHostStarter } from './ptyHost.js';
import { detectAvailableProfiles } from './terminalProfiles.js';
import * as performance from '../../../base/common/performance.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { getSystemShell } from '../../../base/node/shell.js';
import { StopWatch } from '../../../base/common/stopwatch.js';

enum Constants {
	MaxRestarts = 5
}

/**
 * This service implements IPtyService by launching a pty host process, forwarding messages to and
 * from the pty host process and manages the connection.
 */
export class PtyHostService extends Disposable implements IPtyHostService {
	declare readonly _serviceBrand: undefined;

	private __connection?: IPtyHostConnection;
	// ProxyChannel is not used here because events get lost when forwarding across multiple proxies
	private __proxy?: IPtyService;

	private get _proxy(): IPtyService {
		this._ensurePtyHost();
		return this.__proxy!;
	}
	/**
	 * Get the proxy if it exists, otherwise undefined. This is used when calls are not needed to be
	 * passed through to the pty host if it has not yet been spawned.
	 */
	private get _optionalProxy(): IPtyService | undefined {
		return this.__proxy;
	}

	private _ensurePtyHost() {
		consoleObservableLogger.debug('>>> Entering _ensurePtyHost()');
		if (!this.__connection) {
			this._startPtyHost();
			consoleObservableLogger.debug('<<< Exiting _ensurePtyHost()');
		}
	}

	private readonly _resolveVariablesRequestStore: RequestStore<string[], { workspaceId: string; originalText: string[] }>;
	private _wasQuitRequested = false;
	private _restartCount = 0;
	private _isResponsive = true;
	private _heartbeatFirstTimeout?: Timeout;
	private _heartbeatSecondTimeout?: Timeout;

	private readonly _onPtyHostExit = this._register(new Emitter<number>());
	readonly onPtyHostExit = this._onPtyHostExit.event;
	private readonly _onPtyHostStart = this._register(new Emitter<void>());
	readonly onPtyHostStart = this._onPtyHostStart.event;
	private readonly _onPtyHostUnresponsive = this._register(new Emitter<void>());
	readonly onPtyHostUnresponsive = this._onPtyHostUnresponsive.event;
	private readonly _onPtyHostResponsive = this._register(new Emitter<void>());
	readonly onPtyHostResponsive = this._onPtyHostResponsive.event;
	private readonly _onPtyHostRequestResolveVariables = this._register(new Emitter<IRequestResolveVariablesEvent>());
	readonly onPtyHostRequestResolveVariables = this._onPtyHostRequestResolveVariables.event;

	private readonly _onProcessData = this._register(new Emitter<{ id: number; event: IProcessDataEvent | string }>());
	readonly onProcessData = this._onProcessData.event;
	private readonly _onProcessReady = this._register(new Emitter<{ id: number; event: IProcessReadyEvent }>());
	readonly onProcessReady = this._onProcessReady.event;
	private readonly _onProcessReplay = this._register(new Emitter<{ id: number; event: IPtyHostProcessReplayEvent }>());
	readonly onProcessReplay = this._onProcessReplay.event;
	private readonly _onProcessOrphanQuestion = this._register(new Emitter<{ id: number }>());
	readonly onProcessOrphanQuestion = this._onProcessOrphanQuestion.event;
	private readonly _onDidRequestDetach = this._register(new Emitter<{ requestId: number; workspaceId: string; instanceId: number }>());
	readonly onDidRequestDetach = this._onDidRequestDetach.event;
	private readonly _onDidChangeProperty = this._register(new Emitter<{ id: number; property: IProcessProperty }>());
	readonly onDidChangeProperty = this._onDidChangeProperty.event;
	private readonly _onProcessExit = this._register(new Emitter<{ id: number; event: number | undefined }>());
	readonly onProcessExit = this._onProcessExit.event;

	private readonly _ptyHostStore = this._register(new DisposableStore());

	constructor(
		private readonly _ptyHostStarter: IPtyHostStarter,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@ILogService private readonly _logService: ILogService,
		@ILoggerService private readonly _loggerService: ILoggerService,
	) {
		super();

		// Platform configuration is required on the process running the pty host (shared process or
		// remote server).
		registerTerminalPlatformConfiguration();

		this._register(this._ptyHostStarter);
		this._register(toDisposable(() => this._disposePtyHost()));

		this._resolveVariablesRequestStore = this._register(new RequestStore(undefined, this._logService));
		this._register(this._resolveVariablesRequestStore.onCreateRequest(this._onPtyHostRequestResolveVariables.fire, this._onPtyHostRequestResolveVariables));

		// Start the pty host when a window requests a connection, if the starter has that capability.
		if (this._ptyHostStarter.onRequestConnection) {
			this._register(Event.once(this._ptyHostStarter.onRequestConnection)(() => this._ensurePtyHost()));
		}

		if (this._ptyHostStarter.onWillShutdown) {
			this._register(this._ptyHostStarter.onWillShutdown(() => this._wasQuitRequested = true));
		}
	}

	private get _ignoreProcessNames(): string[] {
		return this._configurationService.getValue<string[]>(TerminalSettingId.IgnoreProcessNames);
	}

	private async _refreshIgnoreProcessNames(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering _refreshIgnoreProcessNames()');
		consoleObservableLogger.debug('<<< Exiting _refreshIgnoreProcessNames()');
		return this._optionalProxy?.refreshIgnoreProcessNames?.(this._ignoreProcessNames);
	}

	private async _resolveShellEnv(): Promise<typeof process.env> {
		if (isWindows) {
			consoleObservableLogger.debug('>>> Entering _resolveShellEnv()');
			consoleObservableLogger.error('Exception in _resolveShellEnv():', (error as Error).message, error);
			consoleObservableLogger.debug('<<< Exiting _resolveShellEnv()');
			return process.env;
		}

		try {
			return await getResolvedShellEnv(this._configurationService, this._logService, { _: [] }, process.env);
		} catch (error) {
			this._logService.error('ptyHost was unable to resolve shell environment', error);

			return {};
		}
	}

	private _startPtyHost(): void {
		const connection = this._ptyHostStarter.start();
		consoleObservableLogger.debug(`_startPtyHost(): connection → ${connection}`);
		const client = connection.client;
		const store = this._ptyHostStore;
		// Transfer ownership of the per-host connection store so it is disposed together with the listeners below on the next restart.
		store.add(connection.store);

		// Log a full stack trace which will tell the exact reason the pty host is starting up
		if (this._logService.getLevel() === LogLevel.Trace) {
			consoleObservableLogger.debug('>>> Entering _startPtyHost()');
			consoleObservableLogger.debug('<<< Exiting _startPtyHost()');
			this._logService.trace('PtyHostService#_startPtyHost', new Error().stack?.replace(/^Error/, ''));
		}

		// Setup heartbeat service and trigger a heartbeat immediately to reset the timeouts
		const heartbeatService = ProxyChannel.toService<IHeartbeatService>(client.getChannel(TerminalIpcChannels.Heartbeat));
		consoleObservableLogger.debug(`_startPtyHost(): heartbeatService → ${heartbeatService}`);
		store.add(heartbeatService.onBeat(() => this._handleHeartbeat()));
		this._handleHeartbeat(true);

		// Handle exit
		store.add(connection.onDidProcessExit(e => {
			this._onPtyHostExit.fire(e.code);
			if (!this._wasQuitRequested && !this._store.isDisposed) {
				if (this._restartCount <= Constants.MaxRestarts) {
					this._logService.error(`ptyHost terminated unexpectedly with code ${e.code}`);
					this._restartCount++;
					this.restartPtyHost();
				} else {
					this._logService.error(`ptyHost terminated unexpectedly with code ${e.code}, giving up`);
				}
			}
		}));

		// Create proxy and forward events
		const proxy = ProxyChannel.toService<IPtyService>(client.getChannel(TerminalIpcChannels.PtyHost));
		consoleObservableLogger.debug(`_startPtyHost(): proxy → ${proxy}`);
		store.add(proxy.onProcessData(e => this._onProcessData.fire(e)));
		store.add(proxy.onProcessReady(e => this._onProcessReady.fire(e)));
		store.add(proxy.onProcessExit(e => this._onProcessExit.fire(e)));
		store.add(proxy.onDidChangeProperty(e => this._onDidChangeProperty.fire(e)));
		store.add(proxy.onProcessReplay(e => this._onProcessReplay.fire(e)));
		store.add(proxy.onProcessOrphanQuestion(e => this._onProcessOrphanQuestion.fire(e)));
		store.add(proxy.onDidRequestDetach(e => this._onDidRequestDetach.fire(e)));

		store.add(new RemoteLoggerChannelClient(this._loggerService, client.getChannel(TerminalIpcChannels.Logger)));

		this.__connection = connection;
		this.__proxy = proxy;
		consoleObservableLogger.debug(`_startPtyHost(): this.__connection → ${this.__connection}`);

		this._onPtyHostStart.fire();
		consoleObservableLogger.debug(`_startPtyHost(): this.__proxy → ${this.__proxy}`);

		store.add(this._configurationService.onDidChangeConfiguration(async e => {
			if (e.affectsConfiguration(TerminalSettingId.IgnoreProcessNames)) {
				await this._refreshIgnoreProcessNames();
			}
		}));
		this._refreshIgnoreProcessNames();
	}

	async createProcess(
		shellLaunchConfig: IShellLaunchConfig,
		cwd: string,
		cols: number,
		rows: number,
		unicodeVersion: '6' | '11',
		env: IProcessEnvironment,
		executableEnv: IProcessEnvironment,
		options: ITerminalProcessOptions,
		shouldPersist: boolean,
		workspaceId: string,
		workspaceName: string
	): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName})`);
		const timeout = setTimeout(() => this._handleUnresponsiveCreateProcess(), HeartbeatConstants.CreateProcessTimeout);
		consoleObservableLogger.debug(`createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName}): timeout → ${timeout}`);
		const id = await this._proxy.createProcess(shellLaunchConfig, cwd, cols, rows, unicodeVersion, env, executableEnv, options, shouldPersist, workspaceId, workspaceName);
		consoleObservableLogger.debug(`createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName}): id → ${id}`);
		clearTimeout(timeout);
		consoleObservableLogger.debug(`<<< Exiting createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName})`);
		return id;
	}
	updateTitle(id: number, title: string, titleSource: TitleEventSource): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateTitle(id=${id},title=${title},titleSource=${titleSource})`);
		consoleObservableLogger.debug(`<<< Exiting updateTitle(id=${id},title=${title},titleSource=${titleSource})`);
		return this._proxy.updateTitle(id, title, titleSource);
	}
	updateIcon(id: number, userInitiated: boolean, icon: TerminalIcon, color?: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateIcon(id=${id},userInitiated=${userInitiated},icon=${icon},color=${color})`);
		consoleObservableLogger.debug(`<<< Exiting updateIcon(id=${id},userInitiated=${userInitiated},icon=${icon},color=${color})`);
		return this._proxy.updateIcon(id, userInitiated, icon, color);
	}
	attachToProcess(id: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering attachToProcess(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting attachToProcess(id=${id})`);
		return this._proxy.attachToProcess(id);
	}
	detachFromProcess(id: number, forcePersist?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering detachFromProcess(id=${id},forcePersist=${forcePersist})`);
		consoleObservableLogger.debug(`<<< Exiting detachFromProcess(id=${id},forcePersist=${forcePersist})`);
		return this._proxy.detachFromProcess(id, forcePersist);
	}
	shutdownAll(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering shutdownAll()');
		consoleObservableLogger.debug('<<< Exiting shutdownAll()');
		return this._proxy.shutdownAll();
	}
	listProcesses(): Promise<IProcessDetails[]> {
		consoleObservableLogger.debug('>>> Entering listProcesses()');
		consoleObservableLogger.debug('<<< Exiting listProcesses()');
		return this._proxy.listProcesses();
	}
	async getPerformanceMarks(): Promise<performance.PerformanceMark[]> {
		consoleObservableLogger.debug('>>> Entering getPerformanceMarks()');
		consoleObservableLogger.debug('<<< Exiting getPerformanceMarks()');
		return this._optionalProxy?.getPerformanceMarks() ?? [];
	}
	async reduceConnectionGraceTime(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering reduceConnectionGraceTime()');
		consoleObservableLogger.debug('<<< Exiting reduceConnectionGraceTime()');
		return this._optionalProxy?.reduceConnectionGraceTime();
	}
	start(id: number): Promise<ITerminalLaunchError | ITerminalLaunchResult | undefined> {
		consoleObservableLogger.debug(`>>> Entering start(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting start(id=${id})`);
		return this._proxy.start(id);
	}
	shutdown(id: number, immediate: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering shutdown(id=${id},immediate=${immediate})`);
		consoleObservableLogger.debug(`<<< Exiting shutdown(id=${id},immediate=${immediate})`);
		return this._proxy.shutdown(id, immediate);
	}
	input(id: number, data: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering input(id=${id},data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting input(id=${id},data=${data})`);
		return this._proxy.input(id, data);
	}
	sendSignal(id: number, signal: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering sendSignal(id=${id},signal=${signal})`);
		consoleObservableLogger.debug(`<<< Exiting sendSignal(id=${id},signal=${signal})`);
		return this._proxy.sendSignal(id, signal);
	}
	processBinary(id: number, data: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering processBinary(id=${id},data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting processBinary(id=${id},data=${data})`);
		return this._proxy.processBinary(id, data);
	}
	resize(id: number, cols: number, rows: number, pixelWidth?: number, pixelHeight?: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering resize(id=${id},cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
		consoleObservableLogger.debug(`<<< Exiting resize(id=${id},cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
		return this._proxy.resize(id, cols, rows, pixelWidth, pixelHeight);
	}
	clearBuffer(id: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering clearBuffer(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting clearBuffer(id=${id})`);
		return this._proxy.clearBuffer(id);
	}
	acknowledgeDataEvent(id: number, charCount: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering acknowledgeDataEvent(id=${id},charCount=${charCount})`);
		consoleObservableLogger.debug(`<<< Exiting acknowledgeDataEvent(id=${id},charCount=${charCount})`);
		return this._proxy.acknowledgeDataEvent(id, charCount);
	}
	setUnicodeVersion(id: number, version: '6' | '11'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUnicodeVersion(id=${id},version=${version})`);
		consoleObservableLogger.debug(`<<< Exiting setUnicodeVersion(id=${id},version=${version})`);
		return this._proxy.setUnicodeVersion(id, version);
	}
	setNextCommandId(id: number, commandLine: string, commandId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setNextCommandId(id=${id},commandLine=${commandLine},commandId=${commandId})`);
		consoleObservableLogger.debug(`<<< Exiting setNextCommandId(id=${id},commandLine=${commandLine},commandId=${commandId})`);
		return this._proxy.setNextCommandId(id, commandLine, commandId);
	}
	getInitialCwd(id: number): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getInitialCwd(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getInitialCwd(id=${id})`);
		return this._proxy.getInitialCwd(id);
	}
	getCwd(id: number): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getCwd(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getCwd(id=${id})`);
		return this._proxy.getCwd(id);
	}
	async getLatency(): Promise<IPtyHostLatencyMeasurement[]> {
		consoleObservableLogger.debug('>>> Entering getLatency()');
		const sw = new StopWatch();
		const results = await this._proxy.getLatency();
		consoleObservableLogger.debug(`getLatency(): results → ${results}`);
		sw.stop();
		consoleObservableLogger.debug('<<< Exiting getLatency()');
		return [
			{
				label: 'ptyhostservice<->ptyhost',
				latency: sw.elapsed()
			},
			...results
		];
	}
	orphanQuestionReply(id: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering orphanQuestionReply(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting orphanQuestionReply(id=${id})`);
		return this._proxy.orphanQuestionReply(id);
	}

	installAutoReply(match: string, reply: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering installAutoReply(match=${match},reply=${reply})`);
		consoleObservableLogger.debug(`<<< Exiting installAutoReply(match=${match},reply=${reply})`);
		return this._proxy.installAutoReply(match, reply);
	}
	uninstallAllAutoReplies(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering uninstallAllAutoReplies()');
		consoleObservableLogger.debug('<<< Exiting uninstallAllAutoReplies()');
		return this._proxy.uninstallAllAutoReplies();
	}

	getDefaultSystemShell(osOverride?: OperatingSystem): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getDefaultSystemShell(osOverride=${osOverride})`);
		consoleObservableLogger.debug(`<<< Exiting getDefaultSystemShell(osOverride=${osOverride})`);
		return this._optionalProxy?.getDefaultSystemShell(osOverride) ?? getSystemShell(osOverride ?? OS, process.env);
	}
	async getProfiles(workspaceId: string, profiles: unknown, defaultProfile: unknown, includeDetectedProfiles: boolean = false): Promise<ITerminalProfile[]> {
		consoleObservableLogger.debug(`>>> Entering getProfiles(workspaceId=${workspaceId},profiles=${profiles},defaultProfile=${defaultProfile},includeDetectedProfiles=${includeDetectedProfiles})`);
		const shellEnv = await this._resolveShellEnv();
		consoleObservableLogger.debug(`getProfiles(workspaceId=${workspaceId},profiles=${profiles},defaultProfile=${defaultProfile},includeDetectedProfiles=${includeDetectedProfiles}): shellEnv → ${shellEnv}`);
		return detectAvailableProfiles(profiles, defaultProfile, includeDetectedProfiles, this._configurationService, shellEnv, undefined, this._logService, this._resolveVariables.bind(this, workspaceId));
	}
	async getEnvironment(): Promise<IProcessEnvironment> {
		// If the pty host is yet to be launched, just return the environment of this process as it
		// is essentially the same when used to evaluate terminal profiles.
		if (!this.__proxy) {
			consoleObservableLogger.debug('>>> Entering getEnvironment()');
		consoleObservableLogger.debug('<<< Exiting getEnvironment()');
			return { ...process.env };
		}
		return this._proxy.getEnvironment();
	}
	getWslPath(original: string, direction: 'unix-to-win' | 'win-to-unix'): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getWslPath(original=${original},direction=${direction})`);
		consoleObservableLogger.debug(`<<< Exiting getWslPath(original=${original},direction=${direction})`);
		return this._proxy.getWslPath(original, direction);
	}

	getRevivedPtyNewId(workspaceId: string, id: number): Promise<number | undefined> {
		consoleObservableLogger.debug(`>>> Entering getRevivedPtyNewId(workspaceId=${workspaceId},id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getRevivedPtyNewId(workspaceId=${workspaceId},id=${id})`);
		return this._proxy.getRevivedPtyNewId(workspaceId, id);
	}

	setTerminalLayoutInfo(args: ISetTerminalLayoutInfoArgs): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setTerminalLayoutInfo(args=${args})`);
		consoleObservableLogger.debug(`<<< Exiting setTerminalLayoutInfo(args=${args})`);
		return this._proxy.setTerminalLayoutInfo(args);
	}
	async getTerminalLayoutInfo(args: IGetTerminalLayoutInfoArgs): Promise<ITerminalsLayoutInfo | undefined> {
		consoleObservableLogger.debug(`>>> Entering getTerminalLayoutInfo(args=${args})`);
		// This is optional as we want reconnect requests to go through only if the pty host exists.
		// Revive is handled specially as reviveTerminalProcesses is guaranteed to be called before
		// the request for layout info.
		consoleObservableLogger.debug(`<<< Exiting getTerminalLayoutInfo(args=${args})`);
		return this._optionalProxy?.getTerminalLayoutInfo(args);
	}

	async requestDetachInstance(workspaceId: string, instanceId: number): Promise<IProcessDetails | undefined> {
		consoleObservableLogger.debug(`>>> Entering requestDetachInstance(workspaceId=${workspaceId},instanceId=${instanceId})`);
		consoleObservableLogger.debug(`<<< Exiting requestDetachInstance(workspaceId=${workspaceId},instanceId=${instanceId})`);
		return this._proxy.requestDetachInstance(workspaceId, instanceId);
	}

	async acceptDetachInstanceReply(requestId: number, persistentProcessId: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering acceptDetachInstanceReply(requestId=${requestId},persistentProcessId=${persistentProcessId})`);
		consoleObservableLogger.debug(`<<< Exiting acceptDetachInstanceReply(requestId=${requestId},persistentProcessId=${persistentProcessId})`);
		return this._proxy.acceptDetachInstanceReply(requestId, persistentProcessId);
	}

	async freePortKillProcess(port: string): Promise<{ port: string; processId: string }> {
		if (!this._proxy.freePortKillProcess) {
			consoleObservableLogger.debug(`>>> Entering freePortKillProcess(port=${port})`);
		consoleObservableLogger.debug(`<<< Exiting freePortKillProcess(port=${port})`);
			throw new Error('freePortKillProcess does not exist on the pty proxy');
		}
		return this._proxy.freePortKillProcess(port);
	}

	async serializeTerminalState(ids: number[]): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering serializeTerminalState(ids=${ids})`);
		consoleObservableLogger.debug(`<<< Exiting serializeTerminalState(ids=${ids})`);
		return this._proxy.serializeTerminalState(ids);
	}

	async reviveTerminalProcesses(workspaceId: string, state: ISerializedTerminalState[], dateTimeFormatLocate: string) {
		consoleObservableLogger.debug(`>>> Entering reviveTerminalProcesses(workspaceId=${workspaceId},state=${state},dateTimeFormatLocate=${dateTimeFormatLocate})`);
		consoleObservableLogger.debug(`<<< Exiting reviveTerminalProcesses(workspaceId=${workspaceId},state=${state},dateTimeFormatLocate=${dateTimeFormatLocate})`);
		return this._proxy.reviveTerminalProcesses(workspaceId, state, dateTimeFormatLocate);
	}

	async refreshProperty<T extends ProcessPropertyType>(id: number, property: T): Promise<IProcessPropertyMap[T]> {
		return this._proxy.refreshProperty(id, property);

	}
	async updateProperty<T extends ProcessPropertyType>(id: number, property: T, value: IProcessPropertyMap[T]): Promise<void> {
		return this._proxy.updateProperty(id, property, value);
	}

	async restartPtyHost(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering restartPtyHost()');
		this._disposePtyHost();
		this._isResponsive = true;
		this._startPtyHost();
		consoleObservableLogger.debug(`restartPtyHost(): this._isResponsive → ${this._isResponsive}`);
	}

	private _disposePtyHost(): void {
		consoleObservableLogger.debug('>>> Entering _disposePtyHost()');
		// Heartbeat timers are bare setTimeout handles, not disposables in the store, so they need an explicit clear.
		// shutdownAll() is fired before clearing the store so any in-flight exit listener still has a live proxy to read from;
		// the per-host listener store is cleared last so the on-exit signal isn't dropped on the floor.
		this._clearHeartbeatTimeouts();
		// Fire-and-forget: the IPC channel may already be gone; swallow rejections so we don't surface an unhandled promise.
		this._optionalProxy?.shutdownAll().catch(() => { });
		consoleObservableLogger.error('Exception in _disposePtyHost()');
		this.__connection = undefined;
		this.__proxy = undefined;
		consoleObservableLogger.debug(`_disposePtyHost(): this.__connection → ${this.__connection}`);
		consoleObservableLogger.debug(`_disposePtyHost(): this.__proxy → ${this.__proxy}`);
		this._ptyHostStore.clear();
	}

	private _handleHeartbeat(isConnecting?: boolean) {
		consoleObservableLogger.debug(`>>> Entering _handleHeartbeat(isConnecting=${isConnecting})`);
		this._clearHeartbeatTimeouts();
		this._heartbeatFirstTimeout = setTimeout(() => this._handleHeartbeatFirstTimeout(), isConnecting ? HeartbeatConstants.ConnectingBeatInterval : (HeartbeatConstants.BeatInterval * HeartbeatConstants.FirstWaitMultiplier));
		if (!this._isResponsive) {
			this._isResponsive = true;
			this._onPtyHostResponsive.fire();
			consoleObservableLogger.debug(`_handleHeartbeat(isConnecting=${isConnecting}): this._isResponsive → ${this._isResponsive}`);
		}
	}

	private _handleHeartbeatFirstTimeout() {
		consoleObservableLogger.debug('>>> Entering _handleHeartbeatFirstTimeout()');
		this._logService.warn(`No ptyHost heartbeat after ${HeartbeatConstants.BeatInterval * HeartbeatConstants.FirstWaitMultiplier / 1000} seconds`);
		this._heartbeatFirstTimeout = undefined;
		this._heartbeatSecondTimeout = setTimeout(() => this._handleHeartbeatSecondTimeout(), HeartbeatConstants.BeatInterval * HeartbeatConstants.SecondWaitMultiplier);
	}

	private _handleHeartbeatSecondTimeout() {
		consoleObservableLogger.debug('>>> Entering _handleHeartbeatSecondTimeout()');
		this._logService.error(`No ptyHost heartbeat after ${(HeartbeatConstants.BeatInterval * HeartbeatConstants.FirstWaitMultiplier + HeartbeatConstants.BeatInterval * HeartbeatConstants.FirstWaitMultiplier) / 1000} seconds`);
		this._heartbeatSecondTimeout = undefined;
		if (this._isResponsive) {
			consoleObservableLogger.debug(`_handleHeartbeatSecondTimeout(): this._heartbeatSecondTimeout → ${this._heartbeatSecondTimeout}`);
			this._isResponsive = false;
			this._onPtyHostUnresponsive.fire();
			consoleObservableLogger.debug(`_handleHeartbeatSecondTimeout(): this._isResponsive → ${this._isResponsive}`);
		}
	}

	private _handleUnresponsiveCreateProcess() {
		consoleObservableLogger.debug('>>> Entering _handleUnresponsiveCreateProcess()');
		this._clearHeartbeatTimeouts();
		this._logService.error(`No ptyHost response to createProcess after ${HeartbeatConstants.CreateProcessTimeout / 1000} seconds`);
		if (this._isResponsive) {
			this._isResponsive = false;
			this._onPtyHostUnresponsive.fire();
			consoleObservableLogger.debug(`_handleUnresponsiveCreateProcess(): this._isResponsive → ${this._isResponsive}`);
		}
	}

	private _clearHeartbeatTimeouts() {
		consoleObservableLogger.debug('>>> Entering _clearHeartbeatTimeouts()');
		if (this._heartbeatFirstTimeout) {
			clearTimeout(this._heartbeatFirstTimeout);
			this._heartbeatFirstTimeout = undefined;
		}
		if (this._heartbeatSecondTimeout) {
			consoleObservableLogger.debug(`_clearHeartbeatTimeouts(): this._heartbeatFirstTimeout → ${this._heartbeatFirstTimeout}`);
			clearTimeout(this._heartbeatSecondTimeout);
			this._heartbeatSecondTimeout = undefined;
			consoleObservableLogger.debug(`_clearHeartbeatTimeouts(): this._heartbeatSecondTimeout → ${this._heartbeatSecondTimeout}`);
		}
	}

	private _resolveVariables(workspaceId: string, text: string[]): Promise<string[]> {
		consoleObservableLogger.debug(`>>> Entering _resolveVariables(workspaceId=${workspaceId},text=${text})`);
		consoleObservableLogger.debug(`<<< Exiting _resolveVariables(workspaceId=${workspaceId},text=${text})`);
		return this._resolveVariablesRequestStore.createRequest({ workspaceId, originalText: text });
	}
	async acceptPtyHostResolvedVariables(requestId: number, resolved: string[]) {
		consoleObservableLogger.debug(`>>> Entering acceptPtyHostResolvedVariables(requestId=${requestId},resolved=${resolved})`);
		this._resolveVariablesRequestStore.acceptReply(requestId, resolved);
		consoleObservableLogger.debug(`<<< Exiting acceptPtyHostResolvedVariables(requestId=${requestId},resolved=${resolved})`);
	}
}
