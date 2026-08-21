consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITerminalInstance, ITerminalService } from '../../terminal/browser/terminal.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableMap, IDisposable } from '../../../../base/common/lifecycle.js';
import { IDebugService, IDebugSession, IReplElement } from '../../debug/common/debug.js';
import { removeAnsiEscapeCodes } from '../../../../base/common/strings.js';
import { RunOnceWorker } from '../../../../base/common/async.js';

export class UrlFinder extends Disposable {
	/**
	 * Debounce time in ms before processing accumulated terminal data.
	 */
	private static readonly dataDebounceTimeout = 500;

	/**
	 * Maximum amount of data to accumulate before skipping URL detection.
	 * When data exceeds this threshold, it indicates high-throughput scenarios
	 * (like games or animations) where URL detection is unlikely to find useful results.
	 */
	private static readonly maxDataLength = 10000;
	/**
	 * Local server url pattern matching following urls:
	 * http://localhost:3000/ - commonly used across multiple frameworks
	 * https://127.0.0.1:5001/ - ASP.NET
	 * http://:8080 - Beego Golang
	 * http://0.0.0.0:4000 - Elixir Phoenix
	 */
	private static readonly localUrlRegex = /\b\w{0,20}(?::\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|:\d{2,5})[\w\-\.\~:\/\?\#[\]\@!\$&\(\)\*\+\,\;\=]*/gim;
	private static readonly extractPortRegex = /(localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{1,5})/;
	/**
	 * https://github.com/microsoft/vscode-remote-release/issues/3949
	 */
	private static readonly localPythonServerRegex = /HTTP\son\s(127\.0\.0\.1|0\.0\.0\.0)\sport\s(\d+)/;

	private static readonly excludeTerminals = ['Dev Containers'];

	private readonly _onDidMatchLocalUrl = this._register(new Emitter<{ host: string; port: number }>());
	readonly onDidMatchLocalUrl = this._onDidMatchLocalUrl.event;
	private readonly listeners: Map<ITerminalInstance | string, IDisposable> = new Map();
	private readonly terminalDataWorkers = this._register(new DisposableMap<ITerminalInstance, RunOnceWorker<string>>());

	constructor(terminalService: ITerminalService, debugService: IDebugService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(terminalService=${terminalService},debugService=${debugService})`);
		// Terminal
		terminalService.instances.forEach(instance => {
			this.registerTerminalInstance(instance);
		});
		this._register(terminalService.onDidCreateInstance(instance => {
			this.registerTerminalInstance(instance);
		}));
		this._register(terminalService.onDidDisposeInstance(instance => {
			this.listeners.get(instance)?.dispose();
			this.listeners.delete(instance);
			this.terminalDataWorkers.deleteAndDispose(instance);
		}));

		// Debug
		this._register(debugService.onDidNewSession(session => {
			if (!session.parentSession || (session.parentSession && session.hasSeparateRepl())) {
				this.listeners.set(session.getId(), session.onDidChangeReplElements(() => {
					this.processNewReplElements(session);
				}));
			}
		}));
		this._register(debugService.onDidEndSession(({ session }) => {
			if (this.listeners.has(session.getId())) {
				this.listeners.get(session.getId())?.dispose();
				this.listeners.delete(session.getId());
				consoleObservableLogger.debug(`<<< Exiting constructor(terminalService=${terminalService},debugService=${debugService})`);
			}
		}));
	}

	private registerTerminalInstance(instance: ITerminalInstance) {
		consoleObservableLogger.debug(`>>> Entering registerTerminalInstance(instance=${instance})`);
		if (!UrlFinder.excludeTerminals.includes(instance.title)) {
			this.listeners.set(instance, instance.onData(data => {
				this.getOrCreateWorker(instance).work(data);
				consoleObservableLogger.debug(`<<< Exiting registerTerminalInstance(instance=${instance})`);
			}));
		}
	}

	private getOrCreateWorker(instance: ITerminalInstance): RunOnceWorker<string> {
		let worker = this.terminalDataWorkers.get(instance);
		consoleObservableLogger.debug(`getOrCreateWorker(instance=${instance}): worker → ${worker}`);
		if (!worker) {
			consoleObservableLogger.debug(`>>> Entering getOrCreateWorker(instance=${instance})`);
			worker = new RunOnceWorker<string>(chunks => this.processTerminalData(chunks), UrlFinder.dataDebounceTimeout);
			consoleObservableLogger.debug(`<<< Exiting getOrCreateWorker(instance=${instance})`);
			this.terminalDataWorkers.set(instance, worker);
		}
		return worker;
	}

	private processTerminalData(chunks: string[]): void {
		// Skip processing if data exceeds threshold (high-throughput scenario like games)
		const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
		if (totalLength > UrlFinder.maxDataLength) {
			consoleObservableLogger.debug(`>>> Entering processTerminalData(chunks=${chunks})`);
			return;
		}
		this.processData(chunks.join(''));
	}

	private replPositions: Map<string, { position: number; tail: IReplElement }> = new Map();
	private processNewReplElements(session: IDebugSession) {
		consoleObservableLogger.debug(`>>> Entering processNewReplElements(session=${session})`);
		const oldReplPosition = this.replPositions.get(session.getId());
		const replElements = session.getReplElements();
		consoleObservableLogger.debug(`processNewReplElements(session=${session}): oldReplPosition → ${oldReplPosition}`);
		consoleObservableLogger.debug(`processNewReplElements(session=${session}): replElements → ${replElements}`);
		this.replPositions.set(session.getId(), { position: replElements.length - 1, tail: replElements[replElements.length - 1] });

		if (!oldReplPosition && replElements.length > 0) {
			replElements.forEach(element => this.processData(element.toString()));
		} else if (oldReplPosition && (replElements.length - 1 !== oldReplPosition.position)) {
			// Process lines until we reach the old "tail"
			for (let i = replElements.length - 1; i >= 0; i--) {
				const element = replElements[i];
				if (element === oldReplPosition.tail) {
					break;
				} else {
					this.processData(element.toString());
					consoleObservableLogger.debug(`<<< Exiting processNewReplElements(session=${session})`);
				}
			}
		}
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		for (const listener of this.listeners.values()) {
			listener.dispose();
			consoleObservableLogger.debug('<<< Exiting dispose()');
		}
	}

	private processData(data: string) {
		consoleObservableLogger.debug(`>>> Entering processData(data=${data})`);
		// strip ANSI terminal codes
		data = removeAnsiEscapeCodes(data);
		const urlMatches = data.match(UrlFinder.localUrlRegex) || [];
		consoleObservableLogger.debug(`processData(data=${data}): data → ${data}`);
		consoleObservableLogger.debug(`processData(data=${data}): urlMatches → ${urlMatches}`);
		if (urlMatches && urlMatches.length > 0) {
			urlMatches.forEach((match) => {
				// check if valid url
				let serverUrl;
				try {
					serverUrl = new URL(match);
				} catch (e) {
					consoleObservableLogger.error(`Exception in processData(data=${data}): ${(e as Error).message}`, e);
					// Not a valid URL
				}
				if (serverUrl) {
					consoleObservableLogger.debug(`processData(data=${data}): serverUrl → ${serverUrl}`);
					// check if the port is a valid integer value
					const portMatch = match.match(UrlFinder.extractPortRegex);
					const port = parseFloat(serverUrl.port ? serverUrl.port : (portMatch ? portMatch[2] : 'NaN'));
					consoleObservableLogger.debug(`processData(data=${data}): portMatch → ${portMatch}`);
					consoleObservableLogger.debug(`processData(data=${data}): port → ${port}`);
					if (!isNaN(port) && Number.isInteger(port) && port > 0 && port <= 65535) {
						// normalize the host name
						let host = serverUrl.hostname;
						consoleObservableLogger.debug(`processData(data=${data}): host → ${host}`);
						if (host !== '0.0.0.0' && host !== '127.0.0.1') {
							host = 'localhost';
						}
						// Exclude node inspect, except when using default port
						if (port !== 9229 && data.startsWith('Debugger listening on')) {
							return;
						}
						this._onDidMatchLocalUrl.fire({ port, host });
					}
				}
			});
		} else {
			// Try special python case
			const pythonMatch = data.match(UrlFinder.localPythonServerRegex);
			consoleObservableLogger.debug(`processData(data=${data}): pythonMatch → ${pythonMatch}`);
			if (pythonMatch && pythonMatch.length === 3) {
				this._onDidMatchLocalUrl.fire({ host: pythonMatch[1], port: Number(pythonMatch[2]) });
				consoleObservableLogger.debug(`<<< Exiting processData(data=${data})`);
			}
		}
	}
}
