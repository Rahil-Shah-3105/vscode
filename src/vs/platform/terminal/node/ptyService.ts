/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile, exec } from 'child_process';
import { AutoOpenBarrier, ProcessTimeRunOnceScheduler, Promises, Queue, timeout } from '../../../base/common/async.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, toDisposable } from '../../../base/common/lifecycle.js';
import { IProcessEnvironment, isWindows, OperatingSystem, OS } from '../../../base/common/platform.js';
import { URI } from '../../../base/common/uri.js';
import { getSystemShell } from '../../../base/node/shell.js';
import { ILogService, LogLevel } from '../../log/common/log.js';
import { RequestStore } from '../common/requestStore.js';
import { IProcessDataEvent, IProcessReadyEvent, IPtyService, IRawTerminalInstanceLayoutInfo, IReconnectConstants, IShellLaunchConfig, ITerminalInstanceLayoutInfoById, ITerminalLaunchError, ITerminalsLayoutInfo, ITerminalTabLayoutInfoById, TerminalIcon, IProcessProperty, TitleEventSource, ProcessPropertyType, IProcessPropertyMap, IFixedTerminalDimensions, IPersistentTerminalProcessLaunchConfig, ICrossVersionSerializedTerminalState, ISerializedTerminalState, ITerminalProcessOptions, IPtyHostLatencyMeasurement, type IPtyServiceContribution, PosixShellType, ITerminalLaunchResult } from '../common/terminal.js';
import { TerminalDataBufferer } from '../common/terminalDataBuffering.js';
import { escapeNonWindowsPath } from '../common/terminalEnvironment.js';
import type { ISerializeOptions, SerializeAddon as XtermSerializeAddon } from '@xterm/addon-serialize';
import type { Unicode11Addon as XtermUnicode11Addon } from '@xterm/addon-unicode11';
import { IGetTerminalLayoutInfoArgs, IProcessDetails, ISetTerminalLayoutInfoArgs, ITerminalTabLayoutInfoDto } from '../common/terminalProcess.js';
import { sanitizeEnvForLogging } from './terminalEnvironment.js';
import { TerminalProcess } from './terminalProcess.js';
import { localize } from '../../../nls.js';
import { ignoreProcessNames } from './childProcessMonitor.js';
import { ErrorNoTelemetry } from '../../../base/common/errors.js';
import { ShellIntegrationAddon } from '../common/xterm/shellIntegrationAddon.js';
import { formatMessageForTerminal } from '../common/terminalStrings.js';
import { IPtyHostProcessReplayEvent } from '../common/capabilities/capabilities.js';
import { IProductService } from '../../product/common/productService.js';
import { join } from '../../../base/common/path.js';
import { memoize } from '../../../base/common/decorators.js';
import * as performance from '../../../base/common/performance.js';
import pkg from '@xterm/headless';
import { AutoRepliesPtyServiceContribution } from './terminalContrib/autoReplies/autoRepliesContribController.js';
import { hasKey, isFunction, isNumber, isString } from '../../../base/common/types.js';
import { getWindowsBuildNumberAsync } from '../../../base/node/windowsVersion.js';

type XtermTerminal = pkg.Terminal;
const { Terminal: XtermTerminal } = pkg;

/**
 * Sanitizes arguments for logging, specifically handling env objects in createProcess calls.
 */
function sanitizeArgsForLogging(fnName: string, args: unknown[]): unknown[] {
	// createProcess signature: shellLaunchConfig, cwd, cols, rows, unicodeVersion, env (index 5), executableEnv (index 6), ...
	if (fnName === 'createProcess' && args.length > 5) {
		_interactionState.debug(`>>> Entering sanitizeArgsForLogging(fnName=${fnName},args=${args})`);
		const sanitizedArgs = [...args];
		if (args[5] && typeof args[5] === 'object') {
			sanitizedArgs[5] = sanitizeEnvForLogging(args[5] as IProcessEnvironment);
		}
		if (args[6] && typeof args[6] === 'object') {
			sanitizedArgs[6] = sanitizeEnvForLogging(args[6] as IProcessEnvironment);
		_interactionState.debug(`<<< Exiting sanitizeArgsForLogging(fnName=${fnName},args=${args})`);
		}
		return sanitizedArgs;
	}
	return args;
}

interface ITraceRpcArgs {
	logService: ILogService;
	simulatedLatency: number;
}

export function traceRpc(_target: Object, key: string, descriptor: PropertyDescriptor) {
	_interactionState.debug(`>>> Entering traceRpc(_target=${_target},key=${key},descriptor=${descriptor})`);
	if (!isFunction(descriptor.value)) {
		throw new Error('not supported');
	}
	const fnKey = 'value';
	_interactionState.debug(`traceRpc(_target=${_target},key=${key},descriptor=${descriptor}): fnKey → ${fnKey}`);
	const fn = descriptor.value;
	descriptor[fnKey] = async function <TThis extends { traceRpcArgs: ITraceRpcArgs }>(this: TThis, ...args: unknown[]) {
		if (this.traceRpcArgs.logService.getLevel() === LogLevel.Trace) {
			const sanitizedArgs = sanitizeArgsForLogging(fn.name, args);
			_interactionState.debug(`traceRpc(_target=${_target},key=${key},descriptor=${descriptor}): sanitizedArgs → ${sanitizedArgs}`);
			this.traceRpcArgs.logService.trace(`[RPC Request] PtyService#${fn.name}(${sanitizedArgs.map(e => JSON.stringify(e)).join(', ')})`);
		}
		if (this.traceRpcArgs.simulatedLatency) {
			await timeout(this.traceRpcArgs.simulatedLatency);
		}
		let result: unknown;
		try {
			result = await fn.apply(this, args);
		} catch (e) {
			_interactionState.error(`Exception in traceRpc(_target=${_target},key=${key},descriptor=${descriptor}): ${(e as Error).message}`, e);
			this.traceRpcArgs.logService.error(`[RPC Response] PtyService#${fn.name}`, e);
			throw e;
		}
		if (this.traceRpcArgs.logService.getLevel() === LogLevel.Trace) {
			this.traceRpcArgs.logService.trace(`[RPC Response] PtyService#${fn.name}`, result);
		}
		_interactionState.debug(`<<< Exiting traceRpc(_target=${_target},key=${key},descriptor=${descriptor})`);
		return result;
	};
}

type WorkspaceId = string;

let SerializeAddon: typeof XtermSerializeAddon;
let Unicode11Addon: typeof XtermUnicode11Addon;

export class PtyService extends Disposable implements IPtyService {
	declare readonly _serviceBrand: undefined;

	private readonly _ptys: Map<number, PersistentTerminalProcess> = new Map();
	private readonly _workspaceLayoutInfos = new Map<WorkspaceId, ISetTerminalLayoutInfoArgs>();
	private readonly _detachInstanceRequestStore: RequestStore<IProcessDetails | undefined, { workspaceId: string; instanceId: number }>;
	private readonly _revivedPtyIdMap: Map<string, { newId: number; state: ISerializedTerminalState }> = new Map();

	// #region Pty service contribution RPC calls

	private readonly _autoRepliesContribution: AutoRepliesPtyServiceContribution;
	@traceRpc
	async installAutoReply(match: string, reply: string) {
		_interactionState.debug(`>>> Entering installAutoReply(match=${match},reply=${reply})`);
		await this._autoRepliesContribution.installAutoReply(match, reply);
		_interactionState.debug(`<<< Exiting installAutoReply(match=${match},reply=${reply})`);
	}
	@traceRpc
	async uninstallAllAutoReplies() {
		_interactionState.debug('>>> Entering uninstallAllAutoReplies()');
		await this._autoRepliesContribution.uninstallAllAutoReplies();
		_interactionState.debug('<<< Exiting uninstallAllAutoReplies()');
	}

	// #endregion

	private readonly _contributions: IPtyServiceContribution[];

	private _lastPtyId: number = 0;

	private readonly _onHeartbeat = this._register(new Emitter<void>());
	readonly onHeartbeat = this._traceEvent('_onHeartbeat', this._onHeartbeat.event);

	private readonly _onProcessData = this._register(new Emitter<{ id: number; event: IProcessDataEvent | string }>());
	readonly onProcessData = this._traceEvent('_onProcessData', this._onProcessData.event);
	private readonly _onProcessReplay = this._register(new Emitter<{ id: number; event: IPtyHostProcessReplayEvent }>());
	readonly onProcessReplay = this._traceEvent('_onProcessReplay', this._onProcessReplay.event);
	private readonly _onProcessReady = this._register(new Emitter<{ id: number; event: IProcessReadyEvent }>());
	readonly onProcessReady = this._traceEvent('_onProcessReady', this._onProcessReady.event);
	private readonly _onProcessExit = this._register(new Emitter<{ id: number; event: number | undefined }>());
	readonly onProcessExit = this._traceEvent('_onProcessExit', this._onProcessExit.event);
	private readonly _onProcessOrphanQuestion = this._register(new Emitter<{ id: number }>());
	readonly onProcessOrphanQuestion = this._traceEvent('_onProcessOrphanQuestion', this._onProcessOrphanQuestion.event);
	private readonly _onDidRequestDetach = this._register(new Emitter<{ requestId: number; workspaceId: string; instanceId: number }>());
	readonly onDidRequestDetach = this._traceEvent('_onDidRequestDetach', this._onDidRequestDetach.event);
	private readonly _onDidChangeProperty = this._register(new Emitter<{ id: number; property: IProcessProperty }>());
	readonly onDidChangeProperty = this._traceEvent('_onDidChangeProperty', this._onDidChangeProperty.event);

	private _traceEvent<T>(name: string, event: Event<T>): Event<T> {
		event(e => {
			_interactionState.debug(`>>> Entering _traceEvent(name=${name},event=${event})`);
			if (this._logService.getLevel() === LogLevel.Trace) {
				this._logService.trace(`[RPC Event] PtyService#${name}.fire(${JSON.stringify(e)})`);
			_interactionState.debug(`<<< Exiting _traceEvent(name=${name},event=${event})`);
			}
		});
		return event;
	}

	@memoize
	get traceRpcArgs(): ITraceRpcArgs {
		return {
			logService: this._logService,
			simulatedLatency: this._simulatedLatency
		};
	}

	constructor(
		private readonly _logService: ILogService,
		private readonly _productService: IProductService,
		private readonly _reconnectConstants: IReconnectConstants,
		private readonly _simulatedLatency: number
	) {
		super();
		_interactionState.debug(`>>> Entering constructor(_logService=${_logService},_productService=${_productService},_reconnectConstants=${_reconnectConstants},_simulatedLatency=${_simulatedLatency})`);

		this._register(toDisposable(() => {
			for (const pty of this._ptys.values()) {
				pty.shutdown(true);
			}
			this._ptys.clear();
		}));

		this._detachInstanceRequestStore = this._register(new RequestStore(undefined, this._logService));
		this._register(this._detachInstanceRequestStore.onCreateRequest(this._onDidRequestDetach.fire, this._onDidRequestDetach));

		this._autoRepliesContribution = new AutoRepliesPtyServiceContribution(this._logService);

		this._contributions = [this._autoRepliesContribution];

	_interactionState.debug(`constructor(_logService=${_logService},_productService=${_productService},_reconnectConstants=${_reconnectConstants},_simulatedLatency=${_simulatedLatency}): this._contributions → ${this._contributions}`);
	}

	@traceRpc
	async refreshIgnoreProcessNames(names: string[]): Promise<void> {
		_interactionState.debug(`>>> Entering refreshIgnoreProcessNames(names=${names})`);
		ignoreProcessNames.length = 0;
		ignoreProcessNames.push(...names);
		_interactionState.debug(`refreshIgnoreProcessNames(names=${names}): ignoreProcessNames.length → ${ignoreProcessNames.length}`);
	}

	@traceRpc
	async requestDetachInstance(workspaceId: string, instanceId: number): Promise<IProcessDetails | undefined> {
		_interactionState.debug(`>>> Entering requestDetachInstance(workspaceId=${workspaceId},instanceId=${instanceId})`);
		_interactionState.debug(`<<< Exiting requestDetachInstance(workspaceId=${workspaceId},instanceId=${instanceId})`);
		return this._detachInstanceRequestStore.createRequest({ workspaceId, instanceId });
	}

	@traceRpc
	async acceptDetachInstanceReply(requestId: number, persistentProcessId: number): Promise<void> {
		let processDetails: IProcessDetails | undefined = undefined;
		const pty = this._ptys.get(persistentProcessId);
		if (pty) {
			_interactionState.debug(`>>> Entering acceptDetachInstanceReply(requestId=${requestId},persistentProcessId=${persistentProcessId})`);
			processDetails = await this._buildProcessDetails(persistentProcessId, pty);
		}
		this._detachInstanceRequestStore.acceptReply(requestId, processDetails);
	}

	@traceRpc
	async freePortKillProcess(port: string): Promise<{ port: string; processId: string }> {
		const stdout = await new Promise<string>((resolve, reject) => {
			_interactionState.debug(`>>> Entering freePortKillProcess(port=${port})`);
			exec(isWindows ? `netstat -ano | findstr "${port}"` : `lsof -nP -iTCP -sTCP:LISTEN | grep ${port}`, {}, (err, stdout) => {
				if (err) {
					_interactionState.debug(`<<< Exiting freePortKillProcess(port=${port})`);
					return reject('Problem occurred when listing active processes');
				}
				resolve(stdout);
			_interactionState.error(`Exception in freePortKillProcess(port=${port}): (no error binding)`);
			});
		});
		const processesForPort = stdout.split(/\r?\n/).filter(s => !!s.trim());
		_interactionState.debug(`freePortKillProcess(port=${port}): processesForPort → ${processesForPort}`);
		if (processesForPort.length >= 1) {
			const capturePid = /\s+(\d+)(?:\s+|$)/;
			_interactionState.debug(`freePortKillProcess(port=${port}): capturePid → ${capturePid}`);
			const processId = processesForPort[0].match(capturePid)?.[1];
			_interactionState.debug(`freePortKillProcess(port=${port}): processId → ${processId}`);
			if (processId) {
				try {
					process.kill(Number.parseInt(processId));
				} catch { }
			} else {
				throw new Error(`Processes for port ${port} were not found`);
			}
			return { port, processId };
		}
		throw new Error(`Could not kill process with port ${port}`);
	}

	@traceRpc
	async serializeTerminalState(ids: number[]): Promise<string> {
		const promises: Promise<ISerializedTerminalState>[] = [];
		for (const [persistentProcessId, persistentProcess] of this._ptys.entries()) {
			_interactionState.debug(`>>> Entering serializeTerminalState(ids=${ids})`);
			// Only serialize persistent processes that have had data written or performed a replay
			if (persistentProcess.hasWrittenData && ids.indexOf(persistentProcessId) !== -1) {
				promises.push(Promises.withAsyncBody<ISerializedTerminalState>(async r => {
					r({
						id: persistentProcessId,
						shellLaunchConfig: persistentProcess.shellLaunchConfig,
						processDetails: await this._buildProcessDetails(persistentProcessId, persistentProcess),
						processLaunchConfig: persistentProcess.processLaunchOptions,
						unicodeVersion: persistentProcess.unicodeVersion,
						replayEvent: await persistentProcess.serializeNormalBuffer(),
						timestamp: Date.now()
					});
				}));
			_interactionState.debug(`<<< Exiting serializeTerminalState(ids=${ids})`);
			}
		}
		const serialized: ICrossVersionSerializedTerminalState = {
			version: 1,
			state: await Promise.all(promises)
		};
		return JSON.stringify(serialized);
	}

	@traceRpc
	async reviveTerminalProcesses(workspaceId: string, state: ISerializedTerminalState[], dateTimeFormatLocale: string) {
		_interactionState.debug(`>>> Entering reviveTerminalProcesses(workspaceId=${workspaceId},state=${state},dateTimeFormatLocale=${dateTimeFormatLocale})`);
		const promises: Promise<void>[] = [];
		for (const terminal of state) {
			promises.push(this._reviveTerminalProcess(workspaceId, terminal));
		}
		await Promise.all(promises);
		_interactionState.debug(`<<< Exiting reviveTerminalProcesses(workspaceId=${workspaceId},state=${state},dateTimeFormatLocale=${dateTimeFormatLocale})`);
	}

	private async _reviveTerminalProcess(workspaceId: string, terminal: ISerializedTerminalState): Promise<void> {
		const restoreMessage = localize('terminal-history-restored', "History restored");
		_interactionState.debug(`_reviveTerminalProcess(workspaceId=${workspaceId},terminal=${terminal}): restoreMessage → ${restoreMessage}`);

		// Conpty v1.22+ uses passthrough and doesn't reprint the buffer often, this means that when
		// the terminal is revived, the cursor would be at the bottom of the buffer then when
		// PSReadLine requests `GetConsoleCursorInfo` it will be handled by conpty itself by design.
		// This causes the cursor to move to the top into the replayed terminal contents. To avoid
		// this, the post restore message will print new lines to get a clear viewport and put the
		// cursor back at to top left.
		let postRestoreMessage = '';
		_interactionState.debug(`_reviveTerminalProcess(workspaceId=${workspaceId},terminal=${terminal}): postRestoreMessage → ${postRestoreMessage}`);
		if (isWindows) {
			_interactionState.debug(`>>> Entering _reviveTerminalProcess(workspaceId=${workspaceId},terminal=${terminal})`);
			const lastReplayEvent = terminal.replayEvent.events.length > 0 ? terminal.replayEvent.events.at(-1) : undefined;
			if (lastReplayEvent) {
				_interactionState.debug(`_reviveTerminalProcess(workspaceId=${workspaceId},terminal=${terminal}): lastReplayEvent → ${lastReplayEvent}`);
				postRestoreMessage += '\r\n'.repeat(lastReplayEvent.rows - 1) + `\x1b[H`;
			_interactionState.debug(`<<< Exiting _reviveTerminalProcess(workspaceId=${workspaceId},terminal=${terminal})`);
			}
		}

		// TODO: We may at some point want to show date information in a hover via a custom sequence:
		//   new Date(terminal.timestamp).toLocaleDateString(dateTimeFormatLocale)
		//   new Date(terminal.timestamp).toLocaleTimeString(dateTimeFormatLocale)
		const newId = await this.createProcess(
			{
				...terminal.shellLaunchConfig,
				cwd: terminal.processDetails.cwd,
				color: terminal.processDetails.color,
				icon: terminal.processDetails.icon,
				name: terminal.processDetails.titleSource === TitleEventSource.Api ? terminal.processDetails.title : undefined,
				initialText: terminal.replayEvent.events[0].data + formatMessageForTerminal(restoreMessage, { loudFormatting: true }) + postRestoreMessage
			},
			terminal.processDetails.cwd,
			terminal.replayEvent.events[0].cols,
			terminal.replayEvent.events[0].rows,
			terminal.unicodeVersion,
			terminal.processLaunchConfig.env,
			terminal.processLaunchConfig.executableEnv,
			terminal.processLaunchConfig.options,
			true,
			terminal.processDetails.workspaceId,
			terminal.processDetails.workspaceName,
			true,
			terminal.replayEvent.events[0].data
		);
		// Don't start the process here as there's no terminal to answer CPR
		const oldId = this._getRevivingProcessId(workspaceId, terminal.id);
		_interactionState.debug(`_reviveTerminalProcess(workspaceId=${workspaceId},terminal=${terminal}): oldId → ${oldId}`);
		this._revivedPtyIdMap.set(oldId, { newId, state: terminal });
		this._logService.info(`Revived process, old id ${oldId} -> new id ${newId}`);
	}

	@traceRpc
	async shutdownAll(): Promise<void> {
		_interactionState.debug('>>> Entering shutdownAll()');
		this.dispose();
		_interactionState.debug('<<< Exiting shutdownAll()');
	}

	@traceRpc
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
		workspaceName: string,
		isReviving?: boolean,
		rawReviveBuffer?: string
	): Promise<number> {
		if (shellLaunchConfig.attachPersistentProcess) {
			_interactionState.debug(`>>> Entering createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName},isReviving=${isReviving},rawReviveBuffer=${rawReviveBuffer})`);
			_interactionState.debug(`<<< Exiting createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName},isReviving=${isReviving},rawReviveBuffer=${rawReviveBuffer})`);
			throw new Error('Attempt to create a process when attach object was provided');
		}
		const id = ++this._lastPtyId;
		_interactionState.debug(`createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName},isReviving=${isReviving},rawReviveBuffer=${rawReviveBuffer}): id → ${id}`);
		const process = new TerminalProcess(shellLaunchConfig, cwd, cols, rows, env, executableEnv, options, this._logService, this._productService);
		_interactionState.debug(`createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName},isReviving=${isReviving},rawReviveBuffer=${rawReviveBuffer}): process → ${process}`);
		const processLaunchOptions: IPersistentTerminalProcessLaunchConfig = {
			env,
			executableEnv,
			options
		};
		const persistentProcess = new PersistentTerminalProcess(id, process, workspaceId, workspaceName, shouldPersist, cols, rows, processLaunchOptions, unicodeVersion, this._reconnectConstants, this._logService, isReviving && isString(shellLaunchConfig.initialText) ? shellLaunchConfig.initialText : undefined, rawReviveBuffer, shellLaunchConfig.icon, shellLaunchConfig.color, shellLaunchConfig.name, shellLaunchConfig.fixedDimensions);
		_interactionState.debug(`createProcess(shellLaunchConfig=${shellLaunchConfig},cwd=${cwd},cols=${cols},rows=${rows},unicodeVersion=${unicodeVersion},env=${env},executableEnv=${executableEnv},options=${options},shouldPersist=${shouldPersist},workspaceId=${workspaceId},workspaceName=${workspaceName},isReviving=${isReviving},rawReviveBuffer=${rawReviveBuffer}): persistentProcess → ${persistentProcess}`);
		process.onProcessExit(event => {
			for (const contrib of this._contributions) {
				contrib.handleProcessDispose(id);
			}
			persistentProcess.dispose();
			this._ptys.delete(id);
			this._onProcessExit.fire({ id, event });
		});
		persistentProcess.onProcessData(event => this._onProcessData.fire({ id, event }));
		persistentProcess.onProcessReplay(event => this._onProcessReplay.fire({ id, event }));
		persistentProcess.onProcessReady(event => this._onProcessReady.fire({ id, event }));
		persistentProcess.onProcessOrphanQuestion(() => this._onProcessOrphanQuestion.fire({ id }));
		persistentProcess.onDidChangeProperty(property => this._onDidChangeProperty.fire({ id, property }));
		persistentProcess.onPersistentProcessReady(() => {
			for (const contrib of this._contributions) {
				contrib.handleProcessReady(id, process);
			}
		});
		this._ptys.set(id, persistentProcess);
		return id;
	}

	@traceRpc
	async attachToProcess(id: number): Promise<void> {
		try {
			await this._throwIfNoPty(id).attach();
			this._logService.info(`Persistent process reconnection "${id}"`);
		} catch (e) {
			_interactionState.debug(`>>> Entering attachToProcess(id=${id})`);
			this._logService.warn(`Persistent process reconnection "${id}" failed`, e.message);
			_interactionState.error(`Exception in attachToProcess(id=${id}): ${(e as Error).message}`, e);
			_interactionState.debug(`<<< Exiting attachToProcess(id=${id})`);
			throw e;
		}
	}

	@traceRpc
	async updateTitle(id: number, title: string, titleSource: TitleEventSource): Promise<void> {
		_interactionState.debug(`>>> Entering updateTitle(id=${id},title=${title},titleSource=${titleSource})`);
		this._throwIfNoPty(id).setTitle(title, titleSource);
		_interactionState.debug(`<<< Exiting updateTitle(id=${id},title=${title},titleSource=${titleSource})`);
	}

	@traceRpc
	async updateIcon(id: number, userInitiated: boolean, icon: URI | { light: URI; dark: URI } | { id: string; color?: { id: string } }, color?: string): Promise<void> {
		_interactionState.debug(`>>> Entering updateIcon(id=${id},userInitiated=${userInitiated},icon=${icon},color=${color})`);
		this._throwIfNoPty(id).setIcon(userInitiated, icon, color);
		_interactionState.debug(`<<< Exiting updateIcon(id=${id},userInitiated=${userInitiated},icon=${icon},color=${color})`);
	}

	@traceRpc
	async clearBuffer(id: number): Promise<void> {
		_interactionState.debug(`>>> Entering clearBuffer(id=${id})`);
		this._throwIfNoPty(id).clearBuffer();
		_interactionState.debug(`<<< Exiting clearBuffer(id=${id})`);
		_interactionState.debug('>>> Entering clearBuffer()');
		_interactionState.debug('<<< Exiting clearBuffer()');
	}

	@traceRpc
	async refreshProperty<T extends ProcessPropertyType>(id: number, type: T): Promise<IProcessPropertyMap[T]> {
		return this._throwIfNoPty(id).refreshProperty(type);
	}

	@traceRpc
	async updateProperty<T extends ProcessPropertyType>(id: number, type: T, value: IProcessPropertyMap[T]): Promise<void> {
		return this._throwIfNoPty(id).updateProperty(type, value);
	}

	@traceRpc
	async detachFromProcess(id: number, forcePersist?: boolean): Promise<void> {
		_interactionState.debug(`>>> Entering detachFromProcess(id=${id},forcePersist=${forcePersist})`);
		_interactionState.debug(`<<< Exiting detachFromProcess(id=${id},forcePersist=${forcePersist})`);
		return this._throwIfNoPty(id).detach(forcePersist);
	}

	@traceRpc
	async reduceConnectionGraceTime(): Promise<void> {
		for (const pty of this._ptys.values()) {
			_interactionState.debug('>>> Entering reduceConnectionGraceTime()');
			pty.reduceGraceTime();
			_interactionState.debug('<<< Exiting reduceConnectionGraceTime()');
		}
	}

	@traceRpc
	async listProcesses(): Promise<IProcessDetails[]> {
		_interactionState.debug('>>> Entering listProcesses()');
		const persistentProcesses = Array.from(this._ptys.entries()).filter(([_, pty]) => pty.shouldPersistTerminal);
		_interactionState.debug(`listProcesses(): persistentProcesses → ${persistentProcesses}`);

		this._logService.info(`Listing ${persistentProcesses.length} persistent terminals, ${this._ptys.size} total terminals`);
		const promises = persistentProcesses.map(async ([id, terminalProcessData]) => this._buildProcessDetails(id, terminalProcessData));
		_interactionState.debug(`listProcesses(): promises → ${promises}`);
		const allTerminals = await Promise.all(promises);
		_interactionState.debug(`listProcesses(): allTerminals → ${allTerminals}`);
		_interactionState.debug('<<< Exiting listProcesses()');
		return allTerminals.filter(entry => entry.isOrphan);
	}

	@traceRpc
	async getPerformanceMarks(): Promise<performance.PerformanceMark[]> {
		_interactionState.debug('>>> Entering getPerformanceMarks()');
		_interactionState.debug('<<< Exiting getPerformanceMarks()');
		return performance.getMarks();
	}

	@traceRpc
	async start(id: number): Promise<ITerminalLaunchError | ITerminalLaunchResult | undefined> {
		_interactionState.debug(`>>> Entering start(id=${id})`);
		const pty = this._ptys.get(id);
		_interactionState.debug(`start(id=${id}): pty → ${pty}`);
		_interactionState.debug(`<<< Exiting start(id=${id})`);
		_interactionState.debug('<<< Exiting start()');
		return pty ? pty.start() : { message: `Could not find pty with id "${id}"` };
	}

	@traceRpc
	async shutdown(id: number, immediate: boolean): Promise<void> {
		_interactionState.debug(`>>> Entering shutdown(id=${id},immediate=${immediate})`);
		// Don't throw if the pty is already shutdown
		_interactionState.debug(`<<< Exiting shutdown(id=${id},immediate=${immediate})`);
		_interactionState.debug(`<<< Exiting shutdown(immediate=${immediate})`);
		return this._ptys.get(id)?.shutdown(immediate);
	}
	@traceRpc
	async input(id: number, data: string): Promise<void> {
		const pty = this._throwIfNoPty(id);
		_interactionState.debug(`input(id=${id},data=${data}): pty → ${pty}`);
		if (pty) {
			_interactionState.debug(`>>> Entering input(id=${id},data=${data})`);
			for (const contrib of this._contributions) {
				contrib.handleProcessInput(id, data);
			}
			pty.input(data);
			_interactionState.debug(`<<< Exiting input(id=${id},data=${data})`);
		}
		_interactionState.debug(`>>> Entering input(data=${data})`);
		_interactionState.debug(`<<< Exiting input(data=${data})`);
	}
	@traceRpc
	async sendSignal(id: number, signal: string): Promise<void> {
		_interactionState.debug(`>>> Entering sendSignal(id=${id},signal=${signal})`);
		_interactionState.debug(`<<< Exiting sendSignal(id=${id},signal=${signal})`);
		_interactionState.debug(`<<< Exiting sendSignal(signal=${signal})`);
		return this._throwIfNoPty(id).sendSignal(signal);
	}
	@traceRpc
	async processBinary(id: number, data: string): Promise<void> {
		_interactionState.debug(`>>> Entering processBinary(id=${id},data=${data})`);
		_interactionState.debug(`<<< Exiting processBinary(id=${id},data=${data})`);
		return this._throwIfNoPty(id).writeBinary(data);
	}
	@traceRpc
	async resize(id: number, cols: number, rows: number, pixelWidth?: number, pixelHeight?: number): Promise<void> {
		const pty = this._throwIfNoPty(id);
		_interactionState.debug(`resize(id=${id},cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight}): pty → ${pty}`);
		if (pty) {
			_interactionState.debug(`>>> Entering resize(id=${id},cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
			for (const contrib of this._contributions) {
				contrib.handleProcessResize(id, cols, rows, pixelWidth, pixelHeight);
			}
			pty.resize(cols, rows, pixelWidth, pixelHeight);
			_interactionState.debug(`<<< Exiting resize(id=${id},cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
		}
		_interactionState.debug(`>>> Entering resize(cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
		_interactionState.debug(`<<< Exiting resize(cols=${cols},rows=${rows},pixelWidth=${pixelWidth},pixelHeight=${pixelHeight})`);
	}
	@traceRpc
	async getInitialCwd(id: number): Promise<string> {
		_interactionState.debug(`>>> Entering getInitialCwd(id=${id})`);
		_interactionState.debug(`<<< Exiting getInitialCwd(id=${id})`);
		_interactionState.debug('<<< Exiting getInitialCwd()');
		return this._throwIfNoPty(id).getInitialCwd();
	}
	@traceRpc
	async getCwd(id: number): Promise<string> {
		_interactionState.debug(`>>> Entering getCwd(id=${id})`);
		_interactionState.debug(`<<< Exiting getCwd(id=${id})`);
		_interactionState.debug('<<< Exiting getCwd()');
		return this._throwIfNoPty(id).getCwd();
	}
	@traceRpc
	async acknowledgeDataEvent(id: number, charCount: number): Promise<void> {
		_interactionState.debug(`>>> Entering acknowledgeDataEvent(id=${id},charCount=${charCount})`);
		_interactionState.debug(`<<< Exiting acknowledgeDataEvent(id=${id},charCount=${charCount})`);
		_interactionState.debug(`<<< Exiting acknowledgeDataEvent(charCount=${charCount})`);
		return this._throwIfNoPty(id).acknowledgeDataEvent(charCount);
	}
	@traceRpc
	async setUnicodeVersion(id: number, version: '6' | '11'): Promise<void> {
		_interactionState.debug(`>>> Entering setUnicodeVersion(id=${id},version=${version})`);
		_interactionState.debug(`setUnicodeVersion(version=${version}): this._unicodeAddon → ${this._unicodeAddon}`);
		_interactionState.debug(`<<< Exiting setUnicodeVersion(version=${version})`);
		return this._throwIfNoPty(id).setUnicodeVersion(version);
	}

	@traceRpc
	async setNextCommandId(id: number, commandLine: string, commandId: string): Promise<void> {
		_interactionState.debug(`>>> Entering setNextCommandId(id=${id},commandLine=${commandLine},commandId=${commandId})`);
		_interactionState.debug(`<<< Exiting setNextCommandId(id=${id},commandLine=${commandLine},commandId=${commandId})`);
		_interactionState.debug(`<<< Exiting setNextCommandId(commandLine=${commandLine},commandId=${commandId})`);
		return this._throwIfNoPty(id).setNextCommandId(commandLine, commandId);
	}
	@traceRpc
	async getLatency(): Promise<IPtyHostLatencyMeasurement[]> {
		_interactionState.debug('>>> Entering getLatency()');
		_interactionState.debug('<<< Exiting getLatency()');
		return [];
	}
	@traceRpc
	async orphanQuestionReply(id: number): Promise<void> {
		_interactionState.debug(`>>> Entering orphanQuestionReply(id=${id})`);
		_interactionState.debug(`orphanQuestionReply(): this._orphanQuestionBarrier → ${this._orphanQuestionBarrier}`);
		return this._throwIfNoPty(id).orphanQuestionReply();
	}

	@traceRpc
	async getDefaultSystemShell(osOverride: OperatingSystem = OS): Promise<string> {
		_interactionState.debug(`>>> Entering getDefaultSystemShell(osOverride=${osOverride})`);
		_interactionState.debug(`<<< Exiting getDefaultSystemShell(osOverride=${osOverride})`);
		return getSystemShell(osOverride, process.env);
	}

	@traceRpc
	async getEnvironment(): Promise<IProcessEnvironment> {
		_interactionState.debug('>>> Entering getEnvironment()');
		_interactionState.debug('<<< Exiting getEnvironment()');
		return { ...process.env };
	}

	@traceRpc
	async getWslPath(original: string, direction: 'unix-to-win' | 'win-to-unix' | unknown): Promise<string> {
		if (direction === 'win-to-unix') {
			_interactionState.debug(`>>> Entering getWslPath(original=${original},direction=${direction})`);
			if (!isWindows) {
				return original;
			}
			if (await getWindowsBuildNumberAsync() < 17063) {
				return original.replace(/\\/g, '/');
			}
			const wslExecutable = await this._getWSLExecutablePath();
			if (!wslExecutable) {
				return original;
			}
			return new Promise<string>(c => {
				const proc = execFile(wslExecutable, ['-e', 'wslpath', original], {}, (error, stdout, stderr) => {
					c(error ? original : escapeNonWindowsPath(stdout.trim(), PosixShellType.Bash));
				});
				proc.stdin!.end();
			_interactionState.debug(`<<< Exiting getWslPath(original=${original},direction=${direction})`);
			});
		}
		if (direction === 'unix-to-win') {
			// The backend is Windows, for example a local Windows workspace with a wsl session in
			// the terminal.
			if (isWindows) {
				if (await getWindowsBuildNumberAsync() < 17063) {
					return original;
				}
				const wslExecutable = await this._getWSLExecutablePath();
				_interactionState.debug(`getWslPath(original=${original},direction=${direction}): wslExecutable → ${wslExecutable}`);
				if (!wslExecutable) {
					return original;
				}
				return new Promise<string>(c => {
					const proc = execFile(wslExecutable, ['-e', 'wslpath', '-w', original], {}, (error, stdout, stderr) => {
						c(error ? original : stdout.trim());
					});
					proc.stdin!.end();
				});
			}
		}
		// Fallback just in case
		return original;
	}

	private async _getWSLExecutablePath(): Promise<string | undefined> {
		const useWSLexe = await getWindowsBuildNumberAsync() >= 16299;
		_interactionState.debug(`_getWSLExecutablePath(): useWSLexe → ${useWSLexe}`);
		const is32ProcessOn64Windows = process.env.hasOwnProperty('PROCESSOR_ARCHITEW6432');
		_interactionState.debug(`_getWSLExecutablePath(): is32ProcessOn64Windows → ${is32ProcessOn64Windows}`);
		const systemRoot = process.env['SystemRoot'];
		if (systemRoot) {
			_interactionState.debug('>>> Entering _getWSLExecutablePath()');
			return join(systemRoot, is32ProcessOn64Windows ? 'Sysnative' : 'System32', useWSLexe ? 'wsl.exe' : 'bash.exe');
		}
		return undefined;
	}

	@traceRpc
	async getRevivedPtyNewId(workspaceId: string, id: number): Promise<number | undefined> {
		try {
			return this._revivedPtyIdMap.get(this._getRevivingProcessId(workspaceId, id))?.newId;
		} catch (e) {
			_interactionState.debug(`>>> Entering getRevivedPtyNewId(workspaceId=${workspaceId},id=${id})`);
			_interactionState.debug(`<<< Exiting getRevivedPtyNewId(workspaceId=${workspaceId},id=${id})`);
			this._logService.warn(`Couldn't find terminal ID ${workspaceId}-${id}`, e.message);
		}
		return undefined;
	}

	@traceRpc
	async setTerminalLayoutInfo(args: ISetTerminalLayoutInfoArgs): Promise<void> {
		_interactionState.debug(`>>> Entering setTerminalLayoutInfo(args=${args})`);
		this._workspaceLayoutInfos.set(args.workspaceId, args);
		_interactionState.debug(`<<< Exiting setTerminalLayoutInfo(args=${args})`);
	}

	@traceRpc
	async getTerminalLayoutInfo(args: IGetTerminalLayoutInfoArgs): Promise<ITerminalsLayoutInfo | undefined> {
		performance.mark('code/willGetTerminalLayoutInfo');
		const layout = this._workspaceLayoutInfos.get(args.workspaceId);
		_interactionState.debug(`getTerminalLayoutInfo(args=${args}): layout → ${layout}`);
		if (layout) {
			_interactionState.debug(`>>> Entering getTerminalLayoutInfo(args=${args})`);
			const doneSet: Set<number> = new Set();
			const expandedTabs = await Promise.all(layout.tabs.map(async tab => this._expandTerminalTab(args.workspaceId, tab, doneSet)));
			_interactionState.debug(`getTerminalLayoutInfo(args=${args}): expandedTabs → ${expandedTabs}`);
			const tabs = expandedTabs.filter(t => t.terminals.length > 0);
			_interactionState.debug(`getTerminalLayoutInfo(args=${args}): tabs → ${tabs}`);
			const expandedBackground = (await Promise.all(layout.background?.map(b => this._expandTerminalInstance(args.workspaceId, b, doneSet)) ?? [])).filter(b => b.terminal !== null).map(b => b.terminal);
			_interactionState.debug(`getTerminalLayoutInfo(args=${args}): expandedBackground → ${expandedBackground}`);
			performance.mark('code/didGetTerminalLayoutInfo');
			_interactionState.debug(`<<< Exiting getTerminalLayoutInfo(args=${args})`);
			return { tabs, background: expandedBackground };
		}
		performance.mark('code/didGetTerminalLayoutInfo');
		return undefined;
	}

	private async _expandTerminalTab(workspaceId: string, tab: ITerminalTabLayoutInfoById, doneSet: Set<number>): Promise<ITerminalTabLayoutInfoDto> {
		_interactionState.debug(`>>> Entering _expandTerminalTab(workspaceId=${workspaceId},tab=${tab},doneSet=${doneSet})`);
		const expandedTerminals = (await Promise.all(tab.terminals.map(t => this._expandTerminalInstance(workspaceId, t, doneSet))));
		_interactionState.debug(`_expandTerminalTab(workspaceId=${workspaceId},tab=${tab},doneSet=${doneSet}): expandedTerminals → ${expandedTerminals}`);
		const filtered = expandedTerminals.filter(term => term.terminal !== null) as IRawTerminalInstanceLayoutInfo<IProcessDetails>[];
		_interactionState.debug(`<<< Exiting _expandTerminalTab(workspaceId=${workspaceId},tab=${tab},doneSet=${doneSet})`);
		return {
			isActive: tab.isActive,
			activePersistentProcessId: tab.activePersistentProcessId,
			terminals: filtered
		};
	}

	private async _expandTerminalInstance(workspaceId: string, t: ITerminalInstanceLayoutInfoById | number, doneSet: Set<number>): Promise<IRawTerminalInstanceLayoutInfo<IProcessDetails | null>> {
		const hasLayout = !isNumber(t);
		_interactionState.debug(`_expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet}): hasLayout → ${hasLayout}`);
		const ptyId = hasLayout ? t.terminal : t;
		try {
			const oldId = this._getRevivingProcessId(workspaceId, ptyId);
			_interactionState.debug(`_expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet}): oldId → ${oldId}`);
			const revivedPtyId = this._revivedPtyIdMap.get(oldId)?.newId;
			_interactionState.debug(`_expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet}): revivedPtyId → ${revivedPtyId}`);
			this._logService.info(`Expanding terminal instance, old id ${oldId} -> new id ${revivedPtyId}`);
			this._revivedPtyIdMap.delete(oldId);
			const persistentProcessId = revivedPtyId ?? ptyId;
			if (doneSet.has(persistentProcessId)) {
				_interactionState.debug(`>>> Entering _expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet})`);
				_interactionState.error(`Exception in _expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet}): ${(e as Error).message}`, e);
				_interactionState.debug(`<<< Exiting _expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet})`);
				throw new Error(`Terminal ${persistentProcessId} has already been expanded`);
			}
			doneSet.add(persistentProcessId);
			const persistentProcess = this._throwIfNoPty(persistentProcessId);
			_interactionState.debug(`_expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet}): persistentProcess → ${persistentProcess}`);
			const processDetails = persistentProcess && await this._buildProcessDetails(ptyId, persistentProcess, revivedPtyId !== undefined);
			return {
				terminal: { ...processDetails, id: persistentProcessId },
				relativeSize: hasLayout ? t.relativeSize : 0
			};
		} catch (e) {
			_interactionState.debug(`_expandTerminalInstance(workspaceId=${workspaceId},t=${t},doneSet=${doneSet}): processDetails → ${processDetails}`);
			this._logService.warn(`Couldn't get layout info, a terminal was probably disconnected`, e.message);
			this._logService.debug('Reattach to wrong terminal debug info - layout info by id', t);
			this._logService.debug('Reattach to wrong terminal debug info - _revivePtyIdMap', Array.from(this._revivedPtyIdMap.values()));
			this._logService.debug('Reattach to wrong terminal debug info - _ptys ids', Array.from(this._ptys.keys()));
			// this will be filtered out and not reconnected
			return {
				terminal: null,
				relativeSize: hasLayout ? t.relativeSize : 0
			};
		}
	}

	private _getRevivingProcessId(workspaceId: string, ptyId: number): string {
		_interactionState.debug(`>>> Entering _getRevivingProcessId(workspaceId=${workspaceId},ptyId=${ptyId})`);
		_interactionState.debug(`<<< Exiting _getRevivingProcessId(workspaceId=${workspaceId},ptyId=${ptyId})`);
		return `${workspaceId}-${ptyId}`;
	}

	private async _buildProcessDetails(id: number, persistentProcess: PersistentTerminalProcess, wasRevived: boolean = false): Promise<IProcessDetails> {
		_interactionState.debug(`>>> Entering _buildProcessDetails(id=${id},persistentProcess=${persistentProcess},wasRevived=${wasRevived})`);
		performance.mark(`code/willBuildProcessDetails/${id}`);
		// If the process was just revived, don't do the orphan check as it will
		// take some time
		const [cwd, isOrphan] = await Promise.all([persistentProcess.getCwd(), wasRevived ? true : persistentProcess.isOrphaned()]);
		const result = {
			id,
			title: persistentProcess.title,
			titleSource: persistentProcess.titleSource,
			pid: persistentProcess.pid,
			workspaceId: persistentProcess.workspaceId,
			workspaceName: persistentProcess.workspaceName,
			cwd,
			isOrphan,
			icon: persistentProcess.icon,
			color: persistentProcess.color,
			fixedDimensions: persistentProcess.fixedDimensions,
			environmentVariableCollections: persistentProcess.processLaunchOptions.options.environmentVariableCollections,
			reconnectionProperties: persistentProcess.shellLaunchConfig.reconnectionProperties,
			waitOnExit: persistentProcess.shellLaunchConfig.waitOnExit,
			hideFromUser: persistentProcess.shellLaunchConfig.hideFromUser,
			isFeatureTerminal: persistentProcess.shellLaunchConfig.isFeatureTerminal,
			type: persistentProcess.shellLaunchConfig.type,
			hasChildProcesses: persistentProcess.hasChildProcesses,
			shellIntegrationNonce: persistentProcess.processLaunchOptions.options.shellIntegration.nonce,
			tabActions: persistentProcess.shellLaunchConfig.tabActions
		};
		performance.mark(`code/didBuildProcessDetails/${id}`);
		_interactionState.debug(`_buildProcessDetails(id=${id},persistentProcess=${persistentProcess},wasRevived=${wasRevived}): result → ${result}`);
		_interactionState.debug(`<<< Exiting _buildProcessDetails(id=${id},persistentProcess=${persistentProcess},wasRevived=${wasRevived})`);
		return result;
	}

	private _throwIfNoPty(id: number): PersistentTerminalProcess {
		const pty = this._ptys.get(id);
		if (!pty) {
			_interactionState.debug(`>>> Entering _throwIfNoPty(id=${id})`);
			throw new ErrorNoTelemetry(`Could not find pty ${id} on pty host`);
		}
		return pty;
	}
}

const enum InteractionState {
	/** The terminal has not been interacted with. */
	None = 'None',
	/** The terminal has only been interacted with by the replay mechanism. */
	ReplayOnly = 'ReplayOnly',
	/** The terminal has been directly interacted with this session. */
	Session = 'Session'
}

class PersistentTerminalProcess extends Disposable {

	private readonly _bufferer: TerminalDataBufferer;

	private readonly _pendingCommands = new Map<number, { resolve: (data: unknown) => void; reject: (err: unknown) => void }>();

	private _isStarted: boolean = false;
	private _interactionState: MutationLogger<InteractionState>;

	private _orphanQuestionBarrier: AutoOpenBarrier | null;
	private _orphanQuestionReplyTime: number;
	private _orphanRequestQueue = new Queue<boolean>();
	private _disconnectRunner1: ProcessTimeRunOnceScheduler;
	private _disconnectRunner2: ProcessTimeRunOnceScheduler;

	private readonly _onProcessReplay = this._register(new Emitter<IPtyHostProcessReplayEvent>());
	readonly onProcessReplay = this._onProcessReplay.event;
	private readonly _onProcessReady = this._register(new Emitter<IProcessReadyEvent>());
	readonly onProcessReady = this._onProcessReady.event;
	private readonly _onPersistentProcessReady = this._register(new Emitter<void>());
	/** Fired when the persistent process has a ready process and has finished its replay. */
	readonly onPersistentProcessReady = this._onPersistentProcessReady.event;
	private readonly _onProcessData = this._register(new Emitter<string>());
	readonly onProcessData = this._onProcessData.event;
	private readonly _onProcessOrphanQuestion = this._register(new Emitter<void>());
	readonly onProcessOrphanQuestion = this._onProcessOrphanQuestion.event;
	private readonly _onDidChangeProperty = this._register(new Emitter<IProcessProperty>());
	readonly onDidChangeProperty = this._onDidChangeProperty.event;

	private _inReplay = false;

	private _pid = -1;
	private _cwd = '';
	private _title: string | undefined;
	private _titleSource: TitleEventSource = TitleEventSource.Process;
	private _serializer: ITerminalSerializer;
	private _wasRevived: boolean;
	private _fixedDimensions: IFixedTerminalDimensions | undefined;

	get pid(): number { return this._pid; }
	get shellLaunchConfig(): IShellLaunchConfig { return this._terminalProcess.shellLaunchConfig; }
	get hasWrittenData(): boolean { return this._interactionState.value !== InteractionState.None; }
	get title(): string { return this._title || this._terminalProcess.currentTitle; }
	get titleSource(): TitleEventSource { return this._titleSource; }
	get icon(): TerminalIcon | undefined { return this._icon; }
	get color(): string | undefined { return this._color; }
	get fixedDimensions(): IFixedTerminalDimensions | undefined { return this._fixedDimensions; }
	get hasChildProcesses(): boolean { return this._terminalProcess.hasChildProcesses; }

	setTitle(title: string, titleSource: TitleEventSource): void {
		if (titleSource === TitleEventSource.Api) {
			_interactionState.debug(`>>> Entering setTitle(title=${title},titleSource=${titleSource})`);
			this._interactionState.setValue(InteractionState.Session, 'setTitle');
			this._serializer.freeRawReviveBuffer();
		}
		this._title = title;
		this._titleSource = titleSource;
		_interactionState.debug(`setTitle(title=${title},titleSource=${titleSource}): this._title → ${this._title}`);
	}

	setIcon(userInitiated: boolean, icon: TerminalIcon, color?: string): void {
		if (!this._icon || hasKey(icon, { id: true }) && hasKey(this._icon, { id: true }) && icon.id !== this._icon.id ||
			!this.color || color !== this._color) {
			_interactionState.debug(`>>> Entering setIcon(userInitiated=${userInitiated},icon=${icon},color=${color})`);

			this._serializer.freeRawReviveBuffer();
			if (userInitiated) {
				this._interactionState.setValue(InteractionState.Session, 'setIcon');
			}
		}
		this._icon = icon;
		this._color = color;
	}

	private _setFixedDimensions(fixedDimensions?: IFixedTerminalDimensions): void {
		_interactionState.debug(`>>> Entering _setFixedDimensions(fixedDimensions=${fixedDimensions})`);
		this._fixedDimensions = fixedDimensions;
		_interactionState.debug(`<<< Exiting _setFixedDimensions(fixedDimensions=${fixedDimensions})`);
	}

	constructor(
		private _persistentProcessId: number,
		private readonly _terminalProcess: TerminalProcess,
		readonly workspaceId: string,
		readonly workspaceName: string,
		readonly shouldPersistTerminal: boolean,
		cols: number,
		rows: number,
		readonly processLaunchOptions: IPersistentTerminalProcessLaunchConfig,
		public unicodeVersion: '6' | '11',
		reconnectConstants: IReconnectConstants,
		private readonly _logService: ILogService,
		reviveBuffer: string | undefined,
		rawReviveBuffer: string | undefined,
		private _icon?: TerminalIcon,
		private _color?: string,
		name?: string,
		fixedDimensions?: IFixedTerminalDimensions
	) {
		super();
		_interactionState.debug(`>>> Entering constructor(_persistentProcessId=${_persistentProcessId},_terminalProcess=${_terminalProcess},workspaceId=${workspaceId},workspaceName=${workspaceName},shouldPersistTerminal=${shouldPersistTerminal},cols=${cols},rows=${rows},processLaunchOptions=${processLaunchOptions},unicodeVersion=${unicodeVersion},reconnectConstants=${reconnectConstants},_logService=${_logService},reviveBuffer=${reviveBuffer},rawReviveBuffer=${rawReviveBuffer},_icon=${_icon},_color=${_color},name=${name},fixedDimensions=${fixedDimensions})`);
		this._interactionState = new MutationLogger(`Persistent process "${this._persistentProcessId}" interaction state`, InteractionState.None, this._logService);
		this._wasRevived = reviveBuffer !== undefined;
		this._serializer = new XtermSerializer(
			cols,
			rows,
			reconnectConstants.scrollback,
			unicodeVersion,
			reviveBuffer,
			processLaunchOptions.options.shellIntegration.nonce,
			shouldPersistTerminal ? rawReviveBuffer : undefined,
			this._logService
		);
		if (name) {
			this.setTitle(name, TitleEventSource.Api);
		}
		this._fixedDimensions = fixedDimensions;
		this._orphanQuestionBarrier = null;
		_interactionState.debug(`constructor(_persistentProcessId=${_persistentProcessId},_terminalProcess=${_terminalProcess},workspaceId=${workspaceId},workspaceName=${workspaceName},shouldPersistTerminal=${shouldPersistTerminal},cols=${cols},rows=${rows},processLaunchOptions=${processLaunchOptions},unicodeVersion=${unicodeVersion},reconnectConstants=${reconnectConstants},_logService=${_logService},reviveBuffer=${reviveBuffer},rawReviveBuffer=${rawReviveBuffer},_icon=${_icon},_color=${_color},name=${name},fixedDimensions=${fixedDimensions}): this._fixedDimensions → ${this._fixedDimensions}`);
		this._orphanQuestionReplyTime = 0;
		this._disconnectRunner1 = this._register(new ProcessTimeRunOnceScheduler(() => {
			_interactionState.debug(`constructor(_persistentProcessId=${_persistentProcessId},_terminalProcess=${_terminalProcess},workspaceId=${workspaceId},workspaceName=${workspaceName},shouldPersistTerminal=${shouldPersistTerminal},cols=${cols},rows=${rows},processLaunchOptions=${processLaunchOptions},unicodeVersion=${unicodeVersion},reconnectConstants=${reconnectConstants},_logService=${_logService},reviveBuffer=${reviveBuffer},rawReviveBuffer=${rawReviveBuffer},_icon=${_icon},_color=${_color},name=${name},fixedDimensions=${fixedDimensions}): this._orphanQuestionBarrier → ${this._orphanQuestionBarrier}`);
			this._logService.info(`Persistent process "${this._persistentProcessId}": The reconnection grace time of ${printTime(reconnectConstants.graceTime)} has expired, shutting down pid "${this._pid}"`);
			this.shutdown(true);
			_interactionState.debug(`constructor(_persistentProcessId=${_persistentProcessId},_terminalProcess=${_terminalProcess},workspaceId=${workspaceId},workspaceName=${workspaceName},shouldPersistTerminal=${shouldPersistTerminal},cols=${cols},rows=${rows},processLaunchOptions=${processLaunchOptions},unicodeVersion=${unicodeVersion},reconnectConstants=${reconnectConstants},_logService=${_logService},reviveBuffer=${reviveBuffer},rawReviveBuffer=${rawReviveBuffer},_icon=${_icon},_color=${_color},name=${name},fixedDimensions=${fixedDimensions}): this._orphanQuestionReplyTime → ${this._orphanQuestionReplyTime}`);
		}, reconnectConstants.graceTime));
		this._disconnectRunner2 = this._register(new ProcessTimeRunOnceScheduler(() => {
			this._logService.info(`Persistent process "${this._persistentProcessId}": The short reconnection grace time of ${printTime(reconnectConstants.shortGraceTime)} has expired, shutting down pid ${this._pid}`);
			this.shutdown(true);
		}, reconnectConstants.shortGraceTime));
		this._register(this._terminalProcess.onProcessExit(() => this._bufferer.stopBuffering(this._persistentProcessId)));
		this._register(this._terminalProcess.onProcessReady(e => {
			this._pid = e.pid;
			this._cwd = e.cwd;
			_interactionState.debug(`constructor(_persistentProcessId=${_persistentProcessId},_terminalProcess=${_terminalProcess},workspaceId=${workspaceId},workspaceName=${workspaceName},shouldPersistTerminal=${shouldPersistTerminal},cols=${cols},rows=${rows},processLaunchOptions=${processLaunchOptions},unicodeVersion=${unicodeVersion},reconnectConstants=${reconnectConstants},_logService=${_logService},reviveBuffer=${reviveBuffer},rawReviveBuffer=${rawReviveBuffer},_icon=${_icon},_color=${_color},name=${name},fixedDimensions=${fixedDimensions}): this._pid → ${this._pid}`);
			this._onProcessReady.fire(e);
		}));
		this._register(this._terminalProcess.onDidChangeProperty(e => {
			_interactionState.debug(`constructor(_persistentProcessId=${_persistentProcessId},_terminalProcess=${_terminalProcess},workspaceId=${workspaceId},workspaceName=${workspaceName},shouldPersistTerminal=${shouldPersistTerminal},cols=${cols},rows=${rows},processLaunchOptions=${processLaunchOptions},unicodeVersion=${unicodeVersion},reconnectConstants=${reconnectConstants},_logService=${_logService},reviveBuffer=${reviveBuffer},rawReviveBuffer=${rawReviveBuffer},_icon=${_icon},_color=${_color},name=${name},fixedDimensions=${fixedDimensions}): this._cwd → ${this._cwd}`);
			this._onDidChangeProperty.fire(e);
		}));

		// Data buffering to reduce the amount of messages going to the renderer
		this._bufferer = new TerminalDataBufferer((_, data) => this._onProcessData.fire(data));
		this._register(this._bufferer.startBuffering(this._persistentProcessId, this._terminalProcess.onProcessData));

		// Data recording for reconnect
		this._register(this.onProcessData(e => this._serializer.handleData(e)));
	}

	async attach(): Promise<void> {
		if (!this._disconnectRunner1.isScheduled() && !this._disconnectRunner2.isScheduled()) {
			_interactionState.debug('>>> Entering attach()');
			_interactionState.debug('<<< Exiting attach()');
			this._logService.warn(`Persistent process "${this._persistentProcessId}": Process had no disconnect runners but was an orphan`);
		}
		this._disconnectRunner1.cancel();
		this._disconnectRunner2.cancel();
	}

	async detach(forcePersist?: boolean): Promise<void> {
		// Keep the process around if it was indicated to persist and it has had some iteraction or
		// was replayed
		if (this.shouldPersistTerminal && (this._interactionState.value !== InteractionState.None || forcePersist)) {
			_interactionState.debug(`>>> Entering detach(forcePersist=${forcePersist})`);
			_interactionState.debug(`<<< Exiting detach(forcePersist=${forcePersist})`);
			this._disconnectRunner1.schedule();
		} else {
			this.shutdown(true);
		}
	}

	serializeNormalBuffer(): Promise<IPtyHostProcessReplayEvent> {
		_interactionState.debug('>>> Entering serializeNormalBuffer()');
		_interactionState.debug('<<< Exiting serializeNormalBuffer()');
		return this._serializer.generateReplayEvent(true, this._interactionState.value !== InteractionState.Session);
	}

	async refreshProperty<T extends ProcessPropertyType>(type: T): Promise<IProcessPropertyMap[T]> {
		_interactionState.debug(`>>> Entering refreshProperty(type=${type})`);
		_interactionState.debug(`<<< Exiting refreshProperty(type=${type})`);
		return this._terminalProcess.refreshProperty(type);
	}

	async updateProperty<T extends ProcessPropertyType>(type: T, value: IProcessPropertyMap[T]): Promise<void> {
		if (type === ProcessPropertyType.FixedDimensions) {
			_interactionState.debug(`>>> Entering updateProperty(type=${type},value=${value})`);
			_interactionState.debug(`<<< Exiting updateProperty(type=${type},value=${value})`);
			return this._setFixedDimensions(value as IProcessPropertyMap[ProcessPropertyType.FixedDimensions]);
		}
	}

	async start(): Promise<ITerminalLaunchError | ITerminalLaunchResult | undefined> {
		if (!this._isStarted) {
			const result = await this._terminalProcess.start();
			if (result && hasKey(result, { message: true })) {
				// it's a terminal launch error
				return result;
			}
			this._isStarted = true;

			// If the process was revived, trigger a replay on first start. An alternative approach
			// could be to start it on the pty host before attaching but this fails on Windows as
			// conpty's inherit cursor option which is required, ends up sending DSR CPR which
			// causes conhost to hang when no response is received from the terminal (which wouldn't
			// be attached yet). https://github.com/microsoft/terminal/issues/11213
			if (this._wasRevived) {
				this.triggerReplay();
			} else {
				this._onPersistentProcessReady.fire();
			}
			return result;
		}

		this._onProcessReady.fire({ pid: this._pid, cwd: this._cwd, windowsPty: this._terminalProcess.getWindowsPty() });
		this._onDidChangeProperty.fire({ type: ProcessPropertyType.Title, value: this._terminalProcess.currentTitle });
		this._onDidChangeProperty.fire({ type: ProcessPropertyType.ShellType, value: this._terminalProcess.shellType });
		this.triggerReplay();
		return undefined;
	}
	shutdown(immediate: boolean): void {
		return this._terminalProcess.shutdown(immediate);
	}
	input(data: string): void {
		this._interactionState.setValue(InteractionState.Session, 'input');
		this._serializer.freeRawReviveBuffer();
		if (this._inReplay) {
			return;
		}
		return this._terminalProcess.input(data);
	}
	sendSignal(signal: string): void {
		if (this._inReplay) {
			return;
		}
		return this._terminalProcess.sendSignal(signal);
	}
	writeBinary(data: string): Promise<void> {
		_interactionState.debug(`>>> Entering writeBinary(data=${data})`);
		_interactionState.debug(`<<< Exiting writeBinary(data=${data})`);
		return this._terminalProcess.processBinary(data);
	}
	resize(cols: number, rows: number, pixelWidth?: number, pixelHeight?: number): void {
		if (this._inReplay) {
			return;
		}
		this._serializer.handleResize(cols, rows);

		// Buffered events should flush when a resize occurs
		this._bufferer.flushBuffer(this._persistentProcessId);

		return this._terminalProcess.resize(cols, rows, pixelWidth, pixelHeight);
	}
	async clearBuffer(): Promise<void> {
		this._serializer.clearBuffer();
		this._terminalProcess.clearBuffer();
	}
	setUnicodeVersion(version: '6' | '11'): void {
		this.unicodeVersion = version;
		this._serializer.setUnicodeVersion?.(version);
		// TODO: Pass in unicode version in ctor
	}

	async setNextCommandId(commandLine: string, commandId: string): Promise<void> {
		this._serializer.setNextCommandId?.(commandLine, commandId);
	}

	acknowledgeDataEvent(charCount: number): void {
		if (this._inReplay) {
			return;
		}
		return this._terminalProcess.acknowledgeDataEvent(charCount);
	}
	getInitialCwd(): Promise<string> {
		return this._terminalProcess.getInitialCwd();
	}
	getCwd(): Promise<string> {
		return this._terminalProcess.getCwd();
	}

	async triggerReplay(): Promise<void> {
		if (this._interactionState.value === InteractionState.None) {
			_interactionState.debug('>>> Entering triggerReplay()');
			_interactionState.debug('<<< Exiting triggerReplay()');
			this._interactionState.setValue(InteractionState.ReplayOnly, 'triggerReplay');
		}
		const ev = await this._serializer.generateReplayEvent();
		_interactionState.debug(`triggerReplay(): ev → ${ev}`);
		let dataLength = 0;
		_interactionState.debug(`triggerReplay(): dataLength → ${dataLength}`);
		for (const e of ev.events) {
			dataLength += e.data.length;
		}
		this._logService.info(`Persistent process "${this._persistentProcessId}": Replaying ${dataLength} chars and ${ev.events.length} size events`);
		this._onProcessReplay.fire(ev);
		this._terminalProcess.clearUnacknowledgedChars();
		this._onPersistentProcessReady.fire();
	}

	sendCommandResult(reqId: number, isError: boolean, serializedPayload: unknown): void {
		const data = this._pendingCommands.get(reqId);
		if (!data) {
			_interactionState.debug(`>>> Entering sendCommandResult(reqId=${reqId},isError=${isError},serializedPayload=${serializedPayload})`);
			return;
		}
		this._pendingCommands.delete(reqId);
	}

	orphanQuestionReply(): void {
		this._orphanQuestionReplyTime = Date.now();
		if (this._orphanQuestionBarrier) {
			const barrier = this._orphanQuestionBarrier;
			this._orphanQuestionBarrier = null;
			barrier.open();
		}
	}

	reduceGraceTime(): void {
		if (this._disconnectRunner2.isScheduled()) {
			_interactionState.debug('>>> Entering reduceGraceTime()');
			// we are disconnected and already running the short reconnection timer
			_interactionState.debug('<<< Exiting reduceGraceTime()');
			return;
		}
		if (this._disconnectRunner1.isScheduled()) {
			// we are disconnected and running the long reconnection timer
			this._disconnectRunner2.schedule();
		}
	}

	async isOrphaned(): Promise<boolean> {
		_interactionState.debug('>>> Entering isOrphaned()');
		_interactionState.debug('<<< Exiting isOrphaned()');
		return await this._orphanRequestQueue.queue(async () => this._isOrphaned());
	}

	private async _isOrphaned(): Promise<boolean> {
		// The process is already known to be orphaned
		if (this._disconnectRunner1.isScheduled() || this._disconnectRunner2.isScheduled()) {
			_interactionState.debug('>>> Entering _isOrphaned()');
			_interactionState.debug('<<< Exiting _isOrphaned()');
			return true;
		}

		// Ask whether the renderer(s) whether the process is orphaned and await the reply
		if (!this._orphanQuestionBarrier) {
			// the barrier opens after 4 seconds with or without a reply
			this._orphanQuestionBarrier = new AutoOpenBarrier(4000);
			this._orphanQuestionReplyTime = 0;
			this._onProcessOrphanQuestion.fire();
		}

		_interactionState.debug(`_isOrphaned(): this._orphanQuestionReplyTime → ${this._orphanQuestionReplyTime}`);
		await this._orphanQuestionBarrier.wait();
		return (Date.now() - this._orphanQuestionReplyTime > 500);
	}
}

class MutationLogger<T> {
	get value(): T { return this._value; }
	setValue(value: T, reason: string) {
		if (this._value !== value) {
			this._value = value;
			this._log(reason);
		}
	}

	constructor(
		private readonly _name: string,
		private _value: T,
		private readonly _logService: ILogService
	) {
		_interactionState.debug(`>>> Entering constructor(_name=${_name},_value=${_value},_logService=${_logService})`);
		this._log('initialized');
		_interactionState.debug(`<<< Exiting constructor(_name=${_name},_value=${_value},_logService=${_logService})`);
	}

	private _log(reason: string): void {
		_interactionState.debug(`>>> Entering _log(reason=${reason})`);
		this._logService.debug(`MutationLogger "${this._name}" set to "${this._value}", reason: ${reason}`);
		_interactionState.debug(`<<< Exiting _log(reason=${reason})`);
	}
}

class XtermSerializer implements ITerminalSerializer {
	private readonly _xterm: XtermTerminal;
	private readonly _shellIntegrationAddon: ShellIntegrationAddon;
	private _unicodeAddon?: XtermUnicode11Addon;

	constructor(
		cols: number,
		rows: number,
		scrollback: number,
		unicodeVersion: '6' | '11',
		reviveBufferWithRestoreMessage: string | undefined,
		shellIntegrationNonce: string,
		private _rawReviveBuffer: string | undefined,
		logService: ILogService
	) {
		this._xterm = new XtermTerminal({
			cols,
			rows,
			scrollback,
			allowProposedApi: true
		});
		if (reviveBufferWithRestoreMessage) {
			this._xterm.writeln(reviveBufferWithRestoreMessage);
		}
		this.setUnicodeVersion(unicodeVersion);
		this._shellIntegrationAddon = new ShellIntegrationAddon(shellIntegrationNonce, true, undefined, undefined, logService);
		this._xterm.loadAddon(this._shellIntegrationAddon);
	}

	freeRawReviveBuffer(): void {
		_interactionState.debug('>>> Entering freeRawReviveBuffer()');
		// Free the memory of the terminal if it will need to be re-serialized
		this._rawReviveBuffer = undefined;
		_interactionState.debug(`freeRawReviveBuffer(): this._rawReviveBuffer → ${this._rawReviveBuffer}`);
	}

	handleData(data: string): void {
		_interactionState.debug(`>>> Entering handleData(data=${data})`);
		this._xterm.write(data);
		_interactionState.debug(`<<< Exiting handleData(data=${data})`);
	}

	handleResize(cols: number, rows: number): void {
		_interactionState.debug(`>>> Entering handleResize(cols=${cols},rows=${rows})`);
		this._xterm.resize(cols, rows);
		_interactionState.debug(`<<< Exiting handleResize(cols=${cols},rows=${rows})`);
	}

	clearBuffer(): void {
		this._xterm.clear();
	}

	setNextCommandId(commandLine: string, commandId: string): void {
		this._shellIntegrationAddon.setNextCommandId(commandLine, commandId);
	}

	async generateReplayEvent(normalBufferOnly?: boolean, restoreToLastReviveBuffer?: boolean): Promise<IPtyHostProcessReplayEvent> {
		const serialize = new (await this._getSerializeConstructor());
		_interactionState.debug(`generateReplayEvent(normalBufferOnly=${normalBufferOnly},restoreToLastReviveBuffer=${restoreToLastReviveBuffer}): serialize → ${serialize}`);
		this._xterm.loadAddon(serialize);
		const options: ISerializeOptions = {
			scrollback: this._xterm.options.scrollback
		};
		if (normalBufferOnly) {
			_interactionState.debug(`>>> Entering generateReplayEvent(normalBufferOnly=${normalBufferOnly},restoreToLastReviveBuffer=${restoreToLastReviveBuffer})`);
			options.excludeAltBuffer = true;
			options.excludeModes = true;
			_interactionState.debug(`<<< Exiting generateReplayEvent(normalBufferOnly=${normalBufferOnly},restoreToLastReviveBuffer=${restoreToLastReviveBuffer})`);
			_interactionState.debug(`generateReplayEvent(normalBufferOnly=${normalBufferOnly},restoreToLastReviveBuffer=${restoreToLastReviveBuffer}): options.excludeAltBuffer → ${options.excludeAltBuffer}`);
		}
		let serialized: string;
		_interactionState.debug(`generateReplayEvent(normalBufferOnly=${normalBufferOnly},restoreToLastReviveBuffer=${restoreToLastReviveBuffer}): options.excludeModes → ${options.excludeModes}`);
		if (restoreToLastReviveBuffer && this._rawReviveBuffer) {
			serialized = this._rawReviveBuffer;
		} else {
			serialized = serialize.serialize(options);
		}
		return {
			events: [
				{
					cols: this._xterm.cols,
					rows: this._xterm.rows,
					data: serialized
				}
			],
			commands: this._shellIntegrationAddon.serialize()
		};
	}

	async setUnicodeVersion(version: '6' | '11'): Promise<void> {
		if (this._xterm.unicode.activeVersion === version) {
			return;
		}
		if (version === '11') {
			this._unicodeAddon = new (await this._getUnicode11Constructor());
			this._xterm.loadAddon(this._unicodeAddon);
		} else {
			this._unicodeAddon?.dispose();
			this._unicodeAddon = undefined;
		}
		this._xterm.unicode.activeVersion = version;
	}

	async _getUnicode11Constructor(): Promise<typeof Unicode11Addon> {
		if (!Unicode11Addon) {
			_interactionState.debug('>>> Entering _getUnicode11Constructor()');
			_interactionState.debug('<<< Exiting _getUnicode11Constructor()');
			Unicode11Addon = (await import('@xterm/addon-unicode11')).Unicode11Addon;
		}
		return Unicode11Addon;
	}

	async _getSerializeConstructor(): Promise<typeof SerializeAddon> {
		if (!SerializeAddon) {
			_interactionState.debug('>>> Entering _getSerializeConstructor()');
			_interactionState.debug('<<< Exiting _getSerializeConstructor()');
			SerializeAddon = (await import('@xterm/addon-serialize')).SerializeAddon;
		}
		return SerializeAddon;
	}
}

function printTime(ms: number): string {
	let h = 0;
	_interactionState.debug(`printTime(ms=${ms}): h → ${h}`);
	let m = 0;
	_interactionState.debug(`printTime(ms=${ms}): m → ${m}`);
	let s = 0;
	_interactionState.debug(`printTime(ms=${ms}): s → ${s}`);
	if (ms >= 1000) {
		_interactionState.debug(`>>> Entering printTime(ms=${ms})`);
		s = Math.floor(ms / 1000);
		_interactionState.debug(`<<< Exiting printTime(ms=${ms})`);
		ms -= s * 1000;
	}
	if (s >= 60) {
		m = Math.floor(s / 60);
		s -= m * 60;
	}
	if (m >= 60) {
		h = Math.floor(m / 60);
		m -= h * 60;
	}
	const _h = h ? `${h}h` : ``;
	const _m = m ? `${m}m` : ``;
	const _s = s ? `${s}s` : ``;
	const _ms = ms ? `${ms}ms` : ``;
	return `${_h}${_m}${_s}${_ms}`;
}

interface ITerminalSerializer {
	handleData(data: string): void;
	freeRawReviveBuffer(): void;
	handleResize(cols: number, rows: number): void;
	clearBuffer(): void;
	generateReplayEvent(normalBufferOnly?: boolean, restoreToLastReviveBuffer?: boolean): Promise<IPtyHostProcessReplayEvent>;
	setUnicodeVersion?(version: '6' | '11'): void;
	setNextCommandId?(commandLine: string, commandId: string): void;
}
