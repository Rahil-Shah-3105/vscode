/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILogService } from '../../../../log/common/log.js';
import type { IPtyServiceContribution, ITerminalChildProcess } from '../../../common/terminal.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { TerminalAutoResponder } from './terminalAutoResponder.js';

export class AutoRepliesPtyServiceContribution implements IPtyServiceContribution {
	private readonly _autoReplies: Map<string, string> = new Map();
	private readonly _terminalProcesses: Map<number, ITerminalChildProcess> = new Map();
	private readonly _autoResponders: Map<number, Map<string, TerminalAutoResponder>> = new Map();

	constructor(
		@ILogService private readonly _logService: ILogService
	) {
	}

	async installAutoReply(match: string, reply: string) {
		consoleObservableLogger.debug(`>>> Entering installAutoReply(match=${match},reply=${reply})`);
		this._autoReplies.set(match, reply);
		// If the auto reply exists on any existing terminals it will be overridden
		for (const persistentProcessId of this._autoResponders.keys()) {
			const process = this._terminalProcesses.get(persistentProcessId);
			if (!process) {
				this._logService.error('Could not find terminal process to install auto reply');
				continue;
			}
			this._processInstallAutoReply(persistentProcessId, process, match, reply);
			consoleObservableLogger.debug(`installAutoReply(match=${match},reply=${reply}): process → ${process}`);
		}
	}

	async uninstallAllAutoReplies() {
		consoleObservableLogger.debug('>>> Entering uninstallAllAutoReplies()');
		for (const match of this._autoReplies.keys()) {
			for (const processAutoResponders of this._autoResponders.values()) {
				processAutoResponders.get(match)?.dispose();
				processAutoResponders.delete(match);
				consoleObservableLogger.debug('<<< Exiting uninstallAllAutoReplies()');
			}
		}
	}

	handleProcessReady(persistentProcessId: number, process: ITerminalChildProcess): void {
		this._terminalProcesses.set(persistentProcessId, process);
		this._autoResponders.set(persistentProcessId, new Map());
		for (const [match, reply] of this._autoReplies.entries()) {
			consoleObservableLogger.debug(`>>> Entering handleProcessReady(persistentProcessId=${persistentProcessId},process=${process})`);
			this._processInstallAutoReply(persistentProcessId, process, match, reply);
			consoleObservableLogger.debug(`<<< Exiting handleProcessReady(persistentProcessId=${persistentProcessId},process=${process})`);
		}
	}

	handleProcessDispose(persistentProcessId: number): void {
		const processAutoResponders = this._autoResponders.get(persistentProcessId);
		consoleObservableLogger.debug(`handleProcessDispose(persistentProcessId=${persistentProcessId}): processAutoResponders → ${processAutoResponders}`);
		if (processAutoResponders) {
			consoleObservableLogger.debug(`>>> Entering handleProcessDispose(persistentProcessId=${persistentProcessId})`);
			for (const e of processAutoResponders.values()) {
				e.dispose();
			}
			consoleObservableLogger.debug(`<<< Exiting handleProcessDispose(persistentProcessId=${persistentProcessId})`);
			processAutoResponders.clear();
		}
		this._autoResponders.delete(persistentProcessId);
		this._terminalProcesses.delete(persistentProcessId);
	}

	handleProcessInput(persistentProcessId: number, data: string) {
		consoleObservableLogger.debug(`>>> Entering handleProcessInput(persistentProcessId=${persistentProcessId},data=${data})`);
		const processAutoResponders = this._autoResponders.get(persistentProcessId);
		if (processAutoResponders) {
			consoleObservableLogger.debug(`handleProcessInput(persistentProcessId=${persistentProcessId},data=${data}): processAutoResponders → ${processAutoResponders}`);
			for (const listener of processAutoResponders.values()) {
				listener.handleInput();
				consoleObservableLogger.debug(`<<< Exiting handleProcessInput(persistentProcessId=${persistentProcessId},data=${data})`);
			}
		}
	}

	handleProcessResize(persistentProcessId: number, cols: number, rows: number) {
		consoleObservableLogger.debug(`>>> Entering handleProcessResize(persistentProcessId=${persistentProcessId},cols=${cols},rows=${rows})`);
		const processAutoResponders = this._autoResponders.get(persistentProcessId);
		if (processAutoResponders) {
			consoleObservableLogger.debug(`handleProcessResize(persistentProcessId=${persistentProcessId},cols=${cols},rows=${rows}): processAutoResponders → ${processAutoResponders}`);
			for (const listener of processAutoResponders.values()) {
				listener.handleResize();
				consoleObservableLogger.debug(`<<< Exiting handleProcessResize(persistentProcessId=${persistentProcessId},cols=${cols},rows=${rows})`);
			}
		}
	}

	private _processInstallAutoReply(persistentProcessId: number, terminalProcess: ITerminalChildProcess, match: string, reply: string) {
		consoleObservableLogger.debug(`>>> Entering _processInstallAutoReply(persistentProcessId=${persistentProcessId},terminalProcess=${terminalProcess},match=${match},reply=${reply})`);
		const processAutoResponders = this._autoResponders.get(persistentProcessId);
		if (processAutoResponders) {
			consoleObservableLogger.debug(`_processInstallAutoReply(persistentProcessId=${persistentProcessId},terminalProcess=${terminalProcess},match=${match},reply=${reply}): processAutoResponders → ${processAutoResponders}`);
			processAutoResponders.get(match)?.dispose();
			processAutoResponders.set(match, new TerminalAutoResponder(terminalProcess, match, reply, this._logService));
			consoleObservableLogger.debug(`<<< Exiting _processInstallAutoReply(persistentProcessId=${persistentProcessId},terminalProcess=${terminalProcess},match=${match},reply=${reply})`);
		}
	}
}
