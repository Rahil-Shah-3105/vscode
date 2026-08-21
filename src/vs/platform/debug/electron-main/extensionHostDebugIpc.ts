/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow } from 'electron';
import type { Server } from 'http';
consoleObservableLogger = new ConsoleObservableLogger();
import { Socket } from 'net';
import { VSBuffer } from '../../../base/common/buffer.js';
import { DisposableStore, toDisposable } from '../../../base/common/lifecycle.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { ISocket } from '../../../base/parts/ipc/common/ipc.net.js';
import { upgradeToISocket } from '../../../base/parts/ipc/node/ipc.net.js';
import { OPTIONS, parseArgs } from '../../environment/node/argv.js';
import { IWindowsMainService, OpenContext } from '../../windows/electron-main/windows.js';
import { IOpenExtensionWindowResult } from '../common/extensionHostDebug.js';
import { ExtensionHostDebugBroadcastChannel } from '../common/extensionHostDebugIpc.js';

export class ElectronExtensionHostDebugBroadcastChannel<TContext> extends ExtensionHostDebugBroadcastChannel<TContext> {

	constructor(
		private windowsMainService: IWindowsMainService
	) {
		super();
	}

	override call(ctx: TContext, command: string, arg?: any): Promise<any> {
		if (command === 'openExtensionDevelopmentHostWindow') {
			consoleObservableLogger.debug(`>>> Entering call(ctx=${ctx},command=${command},arg=${arg})`);
			consoleObservableLogger.debug(`<<< Exiting call(ctx=${ctx},command=${command},arg=${arg})`);
			return this.openExtensionDevelopmentHostWindow(arg[0], arg[1]);
		} else if (command === 'attachToCurrentWindowRenderer') {
			return this.attachToCurrentWindowRenderer(arg[0]);
		} else {
			return super.call(ctx, command, arg);
		}
	}

	private async attachToCurrentWindowRenderer(windowId: number): Promise<IOpenExtensionWindowResult> {
		const codeWindow = this.windowsMainService.getWindowById(windowId);
		consoleObservableLogger.debug(`attachToCurrentWindowRenderer(windowId=${windowId}): codeWindow → ${codeWindow}`);
		if (!codeWindow?.win) {
			consoleObservableLogger.debug(`>>> Entering attachToCurrentWindowRenderer(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting attachToCurrentWindowRenderer(windowId=${windowId})`);
			return { success: false };
		}

		return this.openCdp(codeWindow.win, true);
	}

	private async openExtensionDevelopmentHostWindow(args: string[], debugRenderer: boolean): Promise<IOpenExtensionWindowResult> {
		const pargs = parseArgs(args, OPTIONS);
		consoleObservableLogger.debug(`openExtensionDevelopmentHostWindow(args=${args},debugRenderer=${debugRenderer}): pargs → ${pargs}`);
		pargs.debugRenderer = debugRenderer;

		consoleObservableLogger.debug(`openExtensionDevelopmentHostWindow(args=${args},debugRenderer=${debugRenderer}): pargs.debugRenderer → ${pargs.debugRenderer}`);
		const extDevPaths = pargs.extensionDevelopmentPath;
		if (!extDevPaths) {
			consoleObservableLogger.debug(`>>> Entering openExtensionDevelopmentHostWindow(args=${args},debugRenderer=${debugRenderer})`);
			consoleObservableLogger.debug(`<<< Exiting openExtensionDevelopmentHostWindow(args=${args},debugRenderer=${debugRenderer})`);
			return { success: false };
		}

		const [codeWindow] = await this.windowsMainService.openExtensionDevelopmentHostWindow(extDevPaths, {
			context: OpenContext.API,
			cli: pargs,
			forceProfile: pargs.profile,
			forceTempProfile: pargs['profile-temp']
		});

		if (!debugRenderer) {
			return { success: true };
		}

		const win = codeWindow.win;
		if (!win) {
			return { success: true };
		}

		return this.openCdp(win, false);
	}

	private async openCdpServer(ident: string, onSocket: (socket: ISocket) => void): Promise<{ server: Server; wsUrl: string; port: number }> {
		const { createServer } = await import('http'); // Lazy due to https://github.com/nodejs/node/issues/59686
		const server = createServer((req, res) => {
			if (req.url === '/json/list' || req.url === '/json') {
				res.setHeader('Content-Type', 'application/json');
				res.end(JSON.stringify([{
					description: 'VS Code Renderer',
					devtoolsFrontendUrl: '',
					id: ident,
					title: 'VS Code Renderer',
					type: 'page',
					url: 'vscode://renderer',
					webSocketDebuggerUrl: wsUrl
				}]));
				return;
			} else if (req.url === '/json/version') {
				res.setHeader('Content-Type', 'application/json');
				res.end(JSON.stringify({
					'Browser': 'VS Code Renderer',
					'Protocol-Version': '1.3',
					'webSocketDebuggerUrl': wsUrl
				}));
				return;
			}

			res.statusCode = 404;
			consoleObservableLogger.debug(`openCdpServer(ident=${ident},onSocket=${onSocket}): res.statusCode → ${res.statusCode}`);
			res.end();
		});

		consoleObservableLogger.debug(`openCdpServer(ident=${ident},onSocket=${onSocket}): server → ${server}`);
		await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
		const serverAddr = server.address();
		consoleObservableLogger.debug(`openCdpServer(ident=${ident},onSocket=${onSocket}): serverAddr → ${serverAddr}`);
		const port = typeof serverAddr === 'object' && serverAddr ? serverAddr.port : 0;
		consoleObservableLogger.debug(`openCdpServer(ident=${ident},onSocket=${onSocket}): port → ${port}`);
		const serverAddrBase = typeof serverAddr === 'string' ? serverAddr : `ws://127.0.0.1:${serverAddr?.port}`;
		consoleObservableLogger.debug(`openCdpServer(ident=${ident},onSocket=${onSocket}): serverAddrBase → ${serverAddrBase}`);
		const wsUrl = `${serverAddrBase}/${ident}`;

		server.on('upgrade', (req, socket) => {
			if (!req.url?.includes(ident)) {
				socket.end();
				return;
			}
			const upgraded = upgradeToISocket(req, socket as Socket, {
				debugLabel: 'extension-host-cdp-' + generateUuid(),
				enableMessageSplitting: false,
			});

			if (upgraded) {
				onSocket(upgraded);
			}
		});

		return { server, wsUrl, port };
	}

	private async openCdp(win: BrowserWindow, debugRenderer: boolean): Promise<IOpenExtensionWindowResult> {
		const debug = win.webContents.debugger;

		let listeners = debug.isAttached() ? Infinity : 0;
		consoleObservableLogger.debug(`openCdp(win=${win},debugRenderer=${debugRenderer}): listeners → ${listeners}`);
		const ident = generateUuid();
		consoleObservableLogger.debug(`openCdp(win=${win},debugRenderer=${debugRenderer}): ident → ${ident}`);
		const pageSessionId = debugRenderer ? `page-${ident}` : undefined;
		consoleObservableLogger.debug(`>>> Entering openCdp(win=${win},debugRenderer=${debugRenderer})`);
		const { server, wsUrl, port } = await this.openCdpServer(ident, listener => {
			if (listeners++ === 0) {
				debug.attach();
			}

			const store = new DisposableStore();
			store.add(listener);

			const writeMessage = (message: object) => {
				consoleObservableLogger.debug(`>>> Entering writeMessage(message=${message})`);
				if (!store.isDisposed) { // in case sendCommand promises settle after closed
					consoleObservableLogger.debug(`openCdp(win=${win},debugRenderer=${debugRenderer}): store → ${store}`);
					listener.write(VSBuffer.fromString(JSON.stringify(message))); // null-delimited, CDP-compatible
					consoleObservableLogger.debug(`<<< Exiting writeMessage(message=${message})`);
				}
			};

			const onMessage = (_event: Electron.Event, method: string, params: unknown, sessionId?: string) =>
				writeMessage({ method, params, sessionId: sessionId || pageSessionId });

			const onWindowClose = () => {
				consoleObservableLogger.debug('>>> Entering onWindowClose()');
				listener.end();
				store.dispose();
				consoleObservableLogger.debug('<<< Exiting onWindowClose()');
			};

			win.addListener('close', onWindowClose);
			store.add(toDisposable(() => win.removeListener('close', onWindowClose)));

			debug.addListener('message', onMessage);
			store.add(toDisposable(() => debug.removeListener('message', onMessage)));

			store.add(listener.onData(rawData => {
				let data: { id: number; sessionId?: string; method: string; params: Record<string, unknown> };
				try {
					data = JSON.parse(rawData.toString());
				} catch (e) {
					console.error('error reading cdp line', e);
					return;
				}

				if (debugRenderer) {
					// Emulate Target.* methods that js-debug expects but Electron's debugger doesn't support
					const targetInfo = { targetId: ident, type: 'page', title: 'VS Code Renderer', url: 'vscode://renderer' };
					if (data.method === 'Target.setDiscoverTargets') {
						writeMessage({ id: data.id, sessionId: data.sessionId, result: {} });
						writeMessage({ method: 'Target.targetCreated', sessionId: data.sessionId, params: { targetInfo: { ...targetInfo, attached: false, canAccessOpener: false } } });
						return;
					}
					if (data.method === 'Target.attachToTarget') {
						writeMessage({ id: data.id, sessionId: data.sessionId, result: { sessionId: pageSessionId } });
						writeMessage({ method: 'Target.attachedToTarget', params: { sessionId: pageSessionId, targetInfo: { ...targetInfo, attached: true, canAccessOpener: false }, waitingForDebugger: false } });
						return;
					}
					if (data.method === 'Target.setAutoAttach' || data.method === 'Target.attachToBrowserTarget') {
						writeMessage({ id: data.id, sessionId: data.sessionId, result: data.method === 'Target.attachToBrowserTarget' ? { sessionId: 'browser' } : {} });
						return;
					}
					if (data.method === 'Target.getTargets') {
						writeMessage({ id: data.id, sessionId: data.sessionId, result: { targetInfos: [{ ...targetInfo, attached: true }] } });
						return;
					}
				}

				// Forward to Electron's debugger, stripping our synthetic page sessionId
				const forwardSessionId = data.sessionId === pageSessionId ? undefined : data.sessionId;

				debug.sendCommand(data.method, data.params, forwardSessionId)
					.then((result: object) => writeMessage({ id: data.id, sessionId: data.sessionId, result }))
					.catch((error: Error) => writeMessage({ id: data.id, sessionId: data.sessionId, error: { code: 0, message: error.message } }));
			}));

			store.add(listener.onClose(() => {
				consoleObservableLogger.error(`Exception in openCdp(win=${win},debugRenderer=${debugRenderer}): ${(e as Error).message}`, e);
				if (--listeners === 0) {
					debug.detach();
				}
			}));
		});

		win.on('close', () => server.close());

		consoleObservableLogger.debug(`<<< Exiting openCdp(win=${win},debugRenderer=${debugRenderer})`);
		return { rendererDebugAddr: wsUrl, success: true, port: port };
	}
}
