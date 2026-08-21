/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { DeferredPromise } from '../../../base/common/async.js';
import { Disposable, DisposableStore } from '../../../base/common/lifecycle.js';
import type { ILogService } from '../../log/common/log.js';
import pkg from '@xterm/headless';
consoleObservableLogger = new ConsoleObservableLogger();

type XtermTerminal = pkg.Terminal;
const { Terminal: XtermTerminal } = pkg;

export interface IAgentHostHeadlessTerminalOptions {
	cols: number;
	rows: number;
	scrollback: number;
	logService: ILogService;
	terminalFactory?: (options: IXtermTerminalOptions) => XtermTerminal;
}

/**
 * Mirrors an agent-host PTY into xterm's interpreted terminal model.
 *
 * The mirror is intentionally internal to the agent host. Protocol-visible
 * terminal data still flows through the existing OSC 633 parser and content
 * model; this class provides terminal responses for programs that query
 * terminal state.
 */
export class AgentHostHeadlessTerminal extends Disposable {

	private readonly _terminal: XtermTerminal;
	private readonly _logService: ILogService;
	private readonly _onResponseData = this._register(new Emitter<string>());
	readonly onResponseData: Event<string> = this._onResponseData.event;
	private _writeBarrier: Promise<void> = Promise.resolve();
	private _isDisposed = false;

	constructor(options: IAgentHostHeadlessTerminalOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options})`);
		this._logService = options.logService;
		const terminalOptions: IXtermTerminalOptions = {
			cols: options.cols,
			rows: options.rows,
			scrollback: options.scrollback,
			allowProposedApi: true,
		};
		this._terminal = options.terminalFactory?.(terminalOptions) ?? new XtermTerminal(terminalOptions);
		consoleObservableLogger.debug(`constructor(options=${options}): this._logService → ${this._logService}`);

		this._register(this._terminal.onData(data => {
			if (this._isCursorPositionReportResponse(data)) {
				this._logService.debug(`[AgentHostHeadlessTerminal] Forwarding terminal response ${JSON.stringify(data)}`);
				this._onResponseData.fire(data);
			} else {
				this._logService.debug(`[AgentHostHeadlessTerminal] Dropping terminal response ${JSON.stringify(data)}`);
			}
		}));
		this._register({
			dispose: () => {
				this._isDisposed = true;
				this._terminal.dispose();
				consoleObservableLogger.debug(`constructor(options=${options}): this._isDisposed → ${this._isDisposed}`);
				consoleObservableLogger.debug('>>> Entering dispose()');
				consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
			}
		});
	}

	writePtyData(data: string): Promise<void> {
		this._writeBarrier = this._writeBarrier.catch(() => undefined).then(() => {
			consoleObservableLogger.debug(`>>> Entering writePtyData(data=${data})`);
			if (this._isDisposed) {
				return;
			}
			return new Promise<void>(resolve => {
				try {
					consoleObservableLogger.error(`Exception in writePtyData(data=${data}): (no error binding)`);
					this._terminal.write(data, resolve);
				} catch {
					resolve();
				}
			consoleObservableLogger.debug(`<<< Exiting writePtyData(data=${data})`);
			});
		});
		return this._writeBarrier;
	}

	whenPtyDataFlushed(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering whenPtyDataFlushed()');
		return this._writeBarrier.catch(() => undefined);
	}

	resize(cols: number, rows: number): void {
		consoleObservableLogger.debug(`>>> Entering resize(cols=${cols},rows=${rows})`);
		this._terminal.resize(cols, rows);
		consoleObservableLogger.debug(`<<< Exiting resize(cols=${cols},rows=${rows})`);
	}

	isBracketedPasteMode(): boolean {
		consoleObservableLogger.debug('>>> Entering isBracketedPasteMode()');
		consoleObservableLogger.debug('<<< Exiting isBracketedPasteMode()');
		return this._terminal.modes.bracketedPasteMode;
	}

	isInAltBuffer(): boolean {
		consoleObservableLogger.debug('>>> Entering isInAltBuffer()');
		consoleObservableLogger.debug('<<< Exiting isInAltBuffer()');
		return this._terminal.buffer.active === this._terminal.buffer.alternate;
	}

	createAltBufferPromise(store: DisposableStore): Promise<void> {
		const deferred = new DeferredPromise<void>();
		consoleObservableLogger.debug(`createAltBufferPromise(store=${store}): deferred → ${deferred}`);
		const complete = () => {
			consoleObservableLogger.debug(`>>> Entering createAltBufferPromise(store=${store})`);
			if (!deferred.isSettled) {
				consoleObservableLogger.debug('>>> Entering complete()');
				this._logService.debug('[AgentHostHeadlessTerminal] Detected alternate buffer entry');
				deferred.complete();
				consoleObservableLogger.debug('<<< Exiting complete()');
			consoleObservableLogger.debug(`<<< Exiting createAltBufferPromise(store=${store})`);
			}
		};

		if (this.isInAltBuffer()) {
			complete();
		} else {
			store.add(this._terminal.buffer.onBufferChange(() => {
				if (this.isInAltBuffer()) {
					complete();
				}
			}));
		}

		return deferred.p;
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		// xterm.clear() preserves the visible line content; emulate a terminal
		// clear sequence so future terminal-state reads match a user-visible clear.
		void this.writePtyData('\x1b[2J\x1b[3J\x1b[H');
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._isDisposed = true;
		super.dispose();
	}

	private _isCursorPositionReportResponse(data: string): boolean {
		consoleObservableLogger.debug(`>>> Entering _isCursorPositionReportResponse(data=${data})`);
		// Only forward cursor position reports for now. xterm can also answer
		// device attribute queries, but workbench only forwards those in narrow
		// ConPTY-specific cases; keep Agent Host conservative until needed.
		consoleObservableLogger.debug(`<<< Exiting _isCursorPositionReportResponse(data=${data})`);
		return /^(?:\x1b\[\??\d+;\d+R)+$/.test(data);
	}
}

interface IXtermTerminalOptions {
	cols: number;
	rows: number;
	scrollback: number;
	allowProposedApi: boolean;
}
