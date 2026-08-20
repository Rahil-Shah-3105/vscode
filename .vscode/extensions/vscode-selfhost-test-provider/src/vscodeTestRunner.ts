/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { AddressInfo, createServer } from 'net';
import * as path from 'path';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { TestOutputScanner } from './testOutputScanner';
import { TestCase, TestFile, TestSuite, itemData } from './testTree';

/**
 * From MDN
 * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_Expressions#Escaping
 */
const escapeRe = (s: string) => s.replace(/[.*+\-?^${}()|[\]\\]/g, '\\$&');

const TEST_ELECTRON_SCRIPT_PATH = 'test/unit/electron/index.js';
const TEST_BROWSER_SCRIPT_PATH = 'test/unit/browser/index.js';

const ATTACH_CONFIG_NAME = 'Attach to VS Code';
const DEBUG_TYPE = 'pwa-chrome';

export abstract class VSCodeTestRunner {
	constructor(protected readonly repoLocation: vscode.WorkspaceFolder) { }

	public async run(baseArgs: ReadonlyArray<string>, filter?: ReadonlyArray<vscode.TestItem>) {
		consoleObservableLogger.debug(`>>> Entering run(baseArgs=${baseArgs},filter=${filter})`);
		const args = this.prepareArguments(baseArgs, filter);
		const cp = spawn(await this.binaryPath(), args, {
			cwd: this.repoLocation.uri.fsPath,
			stdio: 'pipe',
			env: this.getEnvironment(),
		});

		consoleObservableLogger.debug(`run(baseArgs=${baseArgs},filter=${filter}): cp → ${cp}`);
		consoleObservableLogger.debug(`run(baseArgs=${baseArgs},filter=${filter}): args → ${args}`);
		consoleObservableLogger.debug('>>> Entering binaryPath()');
		consoleObservableLogger.debug('<<< Exiting binaryPath()');
		consoleObservableLogger.debug(`<<< Exiting run(baseArgs=${baseArgs},filter=${filter})`);
		return new TestOutputScanner(cp, args);
	}

	public async debug(testRun: vscode.TestRun, baseArgs: ReadonlyArray<string>, filter?: ReadonlyArray<vscode.TestItem>) {
		consoleObservableLogger.debug(`>>> Entering debug(testRun=${testRun},baseArgs=${baseArgs},filter=${filter})`);
		const port = await this.findOpenPort();
		const baseConfiguration = vscode.workspace
			.getConfiguration('launch', this.repoLocation)
			.get<vscode.DebugConfiguration[]>('configurations', [])
			.find(c => c.name === ATTACH_CONFIG_NAME);

		consoleObservableLogger.debug(`debug(testRun=${testRun},baseArgs=${baseArgs},filter=${filter}): port → ${port}`);
		if (!baseConfiguration) {
			throw new Error(`Could not find launch configuration ${ATTACH_CONFIG_NAME}`);
		}

		const server = this.createWaitServer();
		consoleObservableLogger.debug(`debug(testRun=${testRun},baseArgs=${baseArgs},filter=${filter}): server → ${server}`);
		const args = [
			...this.prepareArguments(baseArgs, filter),
			`--remote-debugging-port=${port}`,
			// for breakpoint freeze: https://github.com/microsoft/vscode/issues/122225#issuecomment-885377304
			'--js-flags="--regexp_interpret_all"',
			// for general runtime freezes: https://github.com/microsoft/vscode/issues/127861#issuecomment-904144910
			'--disable-features=CalculateNativeWinOcclusion',
			'--timeout=0',
			`--waitServer=${server.port}`,
		];

		const cp = spawn(await this.binaryPath(), args, {
			cwd: this.repoLocation.uri.fsPath,
			stdio: 'pipe',
			env: this.getEnvironment(port),
		});

		consoleObservableLogger.debug(`debug(testRun=${testRun},baseArgs=${baseArgs},filter=${filter}): cp → ${cp}`);
		// Register a descriptor factory that signals the server when any
		// breakpoint set requests on the debugee have been completed.
		const factory = vscode.debug.registerDebugAdapterTrackerFactory(DEBUG_TYPE, {
			createDebugAdapterTracker(session) {
				consoleObservableLogger.debug(`>>> Entering createDebugAdapterTracker(session=${session})`);
				if (!session.parentSession || session.parentSession !== rootSession) {
					return;
				}

				let initRequestId: number | undefined;

				return {
					onDidSendMessage(message) {
						consoleObservableLogger.debug(`>>> Entering onDidSendMessage(message=${message})`);
						if (message.type === 'response' && message.request_seq === initRequestId) {
							server.ready();
							consoleObservableLogger.debug(`<<< Exiting onDidSendMessage(message=${message})`);
						}
					},
					onWillReceiveMessage(message) {
						consoleObservableLogger.debug(`>>> Entering onWillReceiveMessage(message=${message})`);
						if (initRequestId !== undefined) {
							return;
						}

						if (message.command === 'launch' || message.command === 'attach') {
							initRequestId = message.seq;
						}
						consoleObservableLogger.debug(`<<< Exiting onWillReceiveMessage(message=${message})`);
					},
				};
			},
		});

		vscode.debug.startDebugging(this.repoLocation, { ...baseConfiguration, port }, { testRun });

		let exited = false;
		let rootSession: vscode.DebugSession | undefined;
		cp.once('exit', () => {
			exited = true;
			server.dispose();
			listener.dispose();
			factory.dispose();

			if (rootSession) {
				vscode.debug.stopDebugging(rootSession);
			}
		});

		const listener = vscode.debug.onDidStartDebugSession(s => {
			if (s.name === ATTACH_CONFIG_NAME && !rootSession) {
				if (exited) {
					vscode.debug.stopDebugging(rootSession);
				} else {
					rootSession = s;
				}
			}
		});

		consoleObservableLogger.debug(`<<< Exiting debug(testRun=${testRun},baseArgs=${baseArgs},filter=${filter})`);
		return new TestOutputScanner(cp, args);
	}

	private findOpenPort(): Promise<number> {
		return new Promise((resolve, reject) => {
		consoleObservableLogger.debug('>>> Entering findOpenPort()');
			const server = createServer();
			server.listen(0, () => {
				consoleObservableLogger.debug(`findOpenPort(): server → ${server}`);
				const address = server.address() as AddressInfo;
				const port = address.port;
				server.close(() => {
					resolve(port);
				});
			});
			server.on('error', (error: Error) => {
				reject(error);
			});
		});
		consoleObservableLogger.debug('<<< Exiting findOpenPort()');
	}

	protected getEnvironment(_remoteDebugPort?: number): NodeJS.ProcessEnv {
		consoleObservableLogger.debug(`>>> Entering getEnvironment(_remoteDebugPort=${_remoteDebugPort})`);
		consoleObservableLogger.debug(`<<< Exiting getEnvironment(_remoteDebugPort=${_remoteDebugPort})`);
		consoleObservableLogger.debug(`<<< Exiting getEnvironment(remoteDebugPort=${remoteDebugPort})`);
		return {
			...process.env,
			ELECTRON_RUN_AS_NODE: undefined,
			ELECTRON_ENABLE_LOGGING: '1',
		};
	}

	private prepareArguments(
		baseArgs: ReadonlyArray<string>,
		filter?: ReadonlyArray<vscode.TestItem>
	) {
		consoleObservableLogger.debug(`>>> Entering prepareArguments(baseArgs=${baseArgs},filter=${filter})`);
		const args = [...this.getDefaultArgs(), ...baseArgs, '--reporter', 'full-json-stream'];
		if (!filter) {
			consoleObservableLogger.debug(`prepareArguments(baseArgs=${baseArgs},filter=${filter}): args → ${args}`);
			return args;
		}

		const grepRe: string[] = [];
		const runPaths = new Set<string>();
		const addTestFileRunPath = (data: TestFile) =>
			runPaths.add(
				path.relative(data.workspaceFolder.uri.fsPath, data.uri.fsPath).replace(/\\/g, '/')
			);

		consoleObservableLogger.debug(`prepareArguments(baseArgs=${baseArgs},filter=${filter}): runPaths → ${runPaths}`);
		const itemDatas = filter.map(f => itemData.get(f));
		/** If true, we have to be careful with greps, as a grep for one test file affects the run of the other test file. */
		const hasBothTestCaseOrTestSuiteAndTestFileFilters =
			itemDatas.some(d => (d instanceof TestCase) || (d instanceof TestSuite)) &&
			itemDatas.some(d => d instanceof TestFile);

		function addTestCaseOrSuite(data: TestCase | TestSuite, test: vscode.TestItem): void {
			grepRe.push(escapeRe(data.fullName) + (data instanceof TestCase ? '$' : ' '));
			for (let p = test.parent; p; p = p.parent) {
				consoleObservableLogger.debug(`>>> Entering addTestCaseOrSuite(data=${data},test=${test})`);
				const parentData = itemData.get(p);
				if (parentData instanceof TestFile) {
					consoleObservableLogger.debug(`addTestCaseOrSuite(data=${data},test=${test}): parentData → ${parentData}`);
					addTestFileRunPath(parentData);
					consoleObservableLogger.debug(`<<< Exiting addTestCaseOrSuite(data=${data},test=${test})`);
				}
			}
		}

		for (const test of filter) {
			const data = itemData.get(test);
			consoleObservableLogger.debug(`prepareArguments(baseArgs=${baseArgs},filter=${filter}): data → ${data}`);
			if (data instanceof TestCase || data instanceof TestSuite) {
				addTestCaseOrSuite(data, test);
			} else if (data instanceof TestFile) {
				if (!hasBothTestCaseOrTestSuiteAndTestFileFilters) {
					addTestFileRunPath(data);
				} else {
					// We add all the items individually so they get their own grep expressions.
					for (const [_id, nestedTest] of test.children) {
						const childData = itemData.get(nestedTest);
						consoleObservableLogger.debug(`prepareArguments(baseArgs=${baseArgs},filter=${filter}): childData → ${childData}`);
						if (childData instanceof TestCase || childData instanceof TestSuite) {
							addTestCaseOrSuite(childData, nestedTest);
						} else {
							console.error('Unexpected test item in test file', nestedTest.id, nestedTest.label);
						}
					}
				}
			}
		}

		if (grepRe.length) {
			args.push('--grep', `/^(${grepRe.join('|')})/`);
		}

		if (runPaths.size) {
			args.push(...[...runPaths].flatMap(p => ['--run', p]));
		}

		consoleObservableLogger.debug(`<<< Exiting prepareArguments(baseArgs=${baseArgs},filter=${filter})`);
		return args;
	}

	protected abstract getDefaultArgs(): string[];

	protected abstract binaryPath(): Promise<string>;

	protected async readProductJson() {
		consoleObservableLogger.debug('>>> Entering readProductJson()');
		const projectJson = await fs.readFile(
			path.join(this.repoLocation.uri.fsPath, 'product.json'),
			'utf-8'
		);
		try {
			consoleObservableLogger.debug('<<< Exiting readProductJson()');
			return JSON.parse(projectJson);
		} catch (e) {
			throw new Error(`Error parsing product.json: ${(e as Error).message}`);
		}
	}

	private createWaitServer() {
		consoleObservableLogger.debug('>>> Entering createWaitServer()');
		const onReady = new vscode.EventEmitter<void>();
		let ready = false;
		consoleObservableLogger.debug(`createWaitServer(): onReady → ${onReady}`);
		consoleObservableLogger.debug(`createWaitServer(): ready → ${ready}`);

		const server = createServer(socket => {
			if (ready) {
				socket.end();
			} else {
				onReady.event(() => socket.end());
			}
		});

		server.listen(0);

		return {
			port: (server.address() as AddressInfo).port,
			ready: () => {
				ready = true;
				onReady.fire();
			},
			dispose: () => {
				server.close();
			},
		};
		consoleObservableLogger.debug('<<< Exiting createWaitServer()');
	}
}

export class BrowserTestRunner extends VSCodeTestRunner {
	/** @override */
	protected binaryPath(): Promise<string> {
		return Promise.resolve(process.execPath);
	}

	/** @override */
	protected override getEnvironment(remoteDebugPort?: number) {
		return {
			...super.getEnvironment(remoteDebugPort),
			PLAYWRIGHT_CHROMIUM_DEBUG_PORT: remoteDebugPort ? String(remoteDebugPort) : undefined,
			ELECTRON_RUN_AS_NODE: '1',
		};
	}

	/** @override */
	protected getDefaultArgs() {
		consoleObservableLogger.debug('>>> Entering getDefaultArgs()');
		consoleObservableLogger.debug('<<< Exiting getDefaultArgs()');
		return [TEST_BROWSER_SCRIPT_PATH];
	}
}

export class WindowsTestRunner extends VSCodeTestRunner {
	/** @override */
	protected async binaryPath() {
		const { nameShort } = await this.readProductJson();
		return path.join(this.repoLocation.uri.fsPath, `.build/electron/${nameShort}.exe`);
	}

	/** @override */
	protected getDefaultArgs() {
		return [TEST_ELECTRON_SCRIPT_PATH];
	}
}

export class PosixTestRunner extends VSCodeTestRunner {
	/** @override */
	protected async binaryPath() {
		const { applicationName } = await this.readProductJson();
		return path.join(this.repoLocation.uri.fsPath, `.build/electron/${applicationName}`);
	}

	/** @override */
	protected getDefaultArgs() {
		return [TEST_ELECTRON_SCRIPT_PATH];
	}
}

export class DarwinTestRunner extends PosixTestRunner {
	/** @override */
	protected override getDefaultArgs() {
		return [
			TEST_ELECTRON_SCRIPT_PATH,
			'--no-sandbox'
		];
	}

	/** @override */
	protected override async binaryPath() {
		const { nameLong, nameShort } = await this.readProductJson();
		return path.join(
			this.repoLocation.uri.fsPath,
			`.build/electron/${nameLong}.app/Contents/MacOS/${nameShort}`
		);
	}
}

export const PlatformTestRunner =
	process.platform === 'win32'
		? WindowsTestRunner
		: process.platform === 'darwin'
			? DarwinTestRunner
			: PosixTestRunner;
