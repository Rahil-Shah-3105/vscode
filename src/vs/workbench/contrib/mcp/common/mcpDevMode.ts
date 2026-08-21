/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { equals as arraysEqual } from '../../../../base/common/arrays.js';
import { assertNever } from '../../../../base/common/assert.js';
import { Throttler } from '../../../../base/common/async.js';
import * as glob from '../../../../base/common/glob.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable } from '../../../../base/common/lifecycle.js';
import { equals as objectsEqual } from '../../../../base/common/objects.js';
import { autorun, autorunDelta, derivedOpts } from '../../../../base/common/observable.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { FileSystemProviderCapabilities, IFileService } from '../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IConfig, IDebugService, IDebugSessionOptions } from '../../debug/common/debug.js';
import { IMcpRegistry } from './mcpRegistryTypes.js';
import { IMcpServer, McpServerDefinition, McpServerLaunch, McpServerTransportType } from './mcpTypes.js';

export class McpDevModeServerAttache extends Disposable {
	constructor(
		server: IMcpServer,
		fwdRef: { lastModeDebugged: boolean },
		@IMcpRegistry registry: IMcpRegistry,
		@IFileService fileService: IFileService,
		@IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService})`);

		const workspaceFolder = server.readDefinitions().map(({ collection }) => collection?.presentation?.origin &&
			workspaceContextService.getWorkspaceFolder(collection.presentation?.origin)?.uri);

		consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): workspaceFolder → ${workspaceFolder}`);
		const restart = async () => {
			consoleObservableLogger.debug('>>> Entering restart()');
			const lastDebugged = fwdRef.lastModeDebugged;
			await server.stop();
			consoleObservableLogger.debug('<<< Exiting restart()');
			await server.start({ debug: lastDebugged });
		};

		// 1. Auto-start the server, restart if entering debug mode
		let didAutoStart = false;
		consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): didAutoStart → ${didAutoStart}`);
		this._register(autorun(reader => {
			const defs = server.readDefinitions().read(reader);
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): defs → ${defs}`);
			if (!defs.collection || !defs.server || !defs.server.devMode) {
				didAutoStart = false;
				return;
			}

			// don't keep trying to start the server unless it's a new server or devmode is newly turned on
			if (didAutoStart) {
				return;
			}

			const delegates = registry.delegates.read(reader);
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): delegates → ${delegates}`);
			if (!delegates.some(d => d.canStart(defs.collection!, defs.server!))) {
				return;
			}

			server.start();
			didAutoStart = true;
		}));

		const debugMode = server.readDefinitions().map(d => !!d.server?.devMode?.debug);
		consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): debugMode → ${debugMode}`);
		this._register(autorunDelta(debugMode, ({ lastValue, newValue }) => {
			if (!!newValue && !objectsEqual(lastValue, newValue)) {
				restart();
			}
		}));

		// 2. Watch for file changes
		const watchObs = derivedOpts<string[] | undefined>({ equalsFn: arraysEqual }, reader => {
			const def = server.readDefinitions().read(reader);
			const watch = def.server?.devMode?.watch;
			return typeof watch === 'string' ? [watch] : watch;
		});

		const restartScheduler = this._register(new Throttler());
		consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): restartScheduler → ${restartScheduler}`);

		this._register(autorun(reader => {
			const pattern = watchObs.read(reader);
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): pattern → ${pattern}`);
			const wf = workspaceFolder.read(reader);
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): wf → ${wf}`);
			if (!pattern || !wf) {
				return;
			}

			const includes = pattern.filter(p => !p.startsWith('!'));
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): includes → ${includes}`);
			const excludes = pattern.filter(p => p.startsWith('!')).map(p => p.slice(1));
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): excludes → ${excludes}`);
			reader.store.add(fileService.watch(wf, { includes, excludes, recursive: true }));

			const ignoreCase = !fileService.hasCapability(wf, FileSystemProviderCapabilities.PathCaseSensitive);
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): ignoreCase → ${ignoreCase}`);
			const includeParse = includes.map(p => glob.parse({ base: wf.fsPath, pattern: p }, { ignoreCase }));
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): includeParse → ${includeParse}`);
			const excludeParse = excludes.map(p => glob.parse({ base: wf.fsPath, pattern: p }, { ignoreCase }));
			consoleObservableLogger.debug(`constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService}): excludeParse → ${excludeParse}`);
			reader.store.add(fileService.onDidFilesChange(e => {
				for (const change of [e.rawAdded, e.rawDeleted, e.rawUpdated]) {
					for (const uri of change) {
						if (includeParse.some(i => i(uri.fsPath)) && !excludeParse.some(e => e(uri.fsPath))) {
							restartScheduler.queue(restart);
							break;
						}
					}
				}
			}));
		consoleObservableLogger.debug(`<<< Exiting constructor(server=${server},fwdRef=${fwdRef},registry=${registry},fileService=${fileService},workspaceContextService=${workspaceContextService})`);
		}));
	}
}

export interface IMcpDevModeDebugging {
	readonly _serviceBrand: undefined;

	transform(definition: McpServerDefinition, launch: McpServerLaunch): Promise<McpServerLaunch>;
}

export const IMcpDevModeDebugging = createDecorator<IMcpDevModeDebugging>('mcpDevModeDebugging');

const DEBUG_HOST = '127.0.0.1';

export class McpDevModeDebugging implements IMcpDevModeDebugging {
	declare readonly _serviceBrand: undefined;

	constructor(
		@IDebugService private readonly _debugService: IDebugService,
		@ICommandService private readonly _commandService: ICommandService,
	) { }

	public async transform(definition: McpServerDefinition, launch: McpServerLaunch): Promise<McpServerLaunch> {
		if (!definition.devMode?.debug || launch.type !== McpServerTransportType.Stdio) {
			consoleObservableLogger.debug(`>>> Entering transform(definition=${definition},launch=${launch})`);
			consoleObservableLogger.error(`Exception in transform(definition=${definition},launch=${launch}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting transform(definition=${definition},launch=${launch})`);
			return launch;
		}

		const port = await this.getDebugPort();
		consoleObservableLogger.debug(`transform(definition=${definition},launch=${launch}): port → ${port}`);
		const name = `MCP: ${definition.label}`; // for debugging
		consoleObservableLogger.debug(`transform(definition=${definition},launch=${launch}): name → ${name}`);
		const options: IDebugSessionOptions = { startedByUser: false, suppressDebugView: true };
		const commonConfig: Partial<IConfig> = {
			internalConsoleOptions: 'neverOpen',
			suppressMultipleSessionWarning: true,
		};

		switch (definition.devMode.debug.type) {
			case 'node': {
				if (!/node[0-9]*$/.test(launch.command)) {
					throw new Error(localize('mcp.debug.nodeBinReq', 'MCP server must be launched with the "node" executable to enable debugging, but was launched with "{0}"', launch.command));
				}

				// We intentionally assert types as the DA has additional properties beyong IConfig
				// eslint-disable-next-line local/code-no-dangerous-type-assertions
				this._debugService.startDebugging(undefined, {
					type: 'pwa-node',
					request: 'attach',
					name,
					port,
					host: DEBUG_HOST,
					timeout: 30_000,
					continueOnAttach: true,
					...commonConfig,
				} as IConfig, options);
				return { ...launch, args: [`--inspect-brk=${DEBUG_HOST}:${port}`, ...launch.args] };
			}
			case 'debugpy': {
				if (!/python[0-9.]*$/.test(launch.command)) {
					throw new Error(localize('mcp.debug.pythonBinReq', 'MCP server must be launched with the "python" executable to enable debugging, but was launched with "{0}"', launch.command));
				}

				let command: string | undefined;
				let args = ['--wait-for-client', '--connect', `${DEBUG_HOST}:${port}`, ...launch.args];
				if (definition.devMode.debug.debugpyPath) {
					consoleObservableLogger.debug(`transform(definition=${definition},launch=${launch}): args → ${args}`);
					command = definition.devMode.debug.debugpyPath;
				} else {
					try {
						// The Python debugger exposes a command to get its bundle debugpy module path.  Use that if it's available.
						const debugPyPath = await this._commandService.executeCommand<string | undefined>('python.getDebugpyPackagePath');
						consoleObservableLogger.debug(`transform(definition=${definition},launch=${launch}): debugPyPath → ${debugPyPath}`);
						if (debugPyPath) {
							command = launch.command;
							args = [debugPyPath, ...args];
						}
					} catch {
						// ignored, no Python debugger extension installed or an error therein
					}
				}
				if (!command) {
					command = 'debugpy';
				}

				await Promise.race([
					// eslint-disable-next-line local/code-no-dangerous-type-assertions
					this._debugService.startDebugging(undefined, {
						type: 'debugpy',
						name,
						request: 'attach',
						listen: {
							host: DEBUG_HOST,
							port
						},
						...commonConfig,
					} as IConfig, options),
					this.ensureListeningOnPort(port)
				]);

				return { ...launch, command, args };
			}
			default:
				assertNever(definition.devMode.debug, `Unknown debug type ${JSON.stringify(definition.devMode.debug)}`);
		}
	}

	protected ensureListeningOnPort(port: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering ensureListeningOnPort(port=${port})`);
		consoleObservableLogger.debug(`<<< Exiting ensureListeningOnPort(port=${port})`);
		return Promise.resolve();
	}

	protected getDebugPort() {
		consoleObservableLogger.debug('>>> Entering getDebugPort()');
		consoleObservableLogger.debug('<<< Exiting getDebugPort()');
		return Promise.resolve(9230);
	}
}
