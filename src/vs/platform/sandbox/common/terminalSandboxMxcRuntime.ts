/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { win32 } from '../../../base/common/path.js';
import { URI } from '../../../base/common/uri.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';
import type { IWindowsMxcConfig, IWindowsMxcPolicyContainment, IWindowsMxcSandboxPolicy } from './sandboxHelperService.js';
consoleObservableLogger = new ConsoleObservableLogger();

export interface IWindowsMxcConfigOptions {
	command: string;
	shell?: string;
	cwd: URI | undefined;
	tempDir: URI;
	schemaVersion?: string;
	allowNetwork: boolean;
	allowReadPaths: string[];
	allowWritePaths: string[];
	denyReadPaths: string[];
	env: string[];
}

export type IWindowsMxcBuildSandboxPayload = (commandLine: string, policy: IWindowsMxcSandboxPolicy, workingDirectory?: string, containerName?: string, containment?: IWindowsMxcPolicyContainment) => Promise<IWindowsMxcConfig | undefined>;

export const IWindowsMxcTerminalSandboxRuntime = createDecorator<IWindowsMxcTerminalSandboxRuntime>('windowsMxcTerminalSandboxRuntime');

export interface IWindowsMxcTerminalSandboxRuntime {
	readonly _serviceBrand: undefined;

	getExecutablePath(appRoot: string, nativeModulesDir: string, arch: string | undefined): string;
	getRuntimeReadPaths(appRoot: string | undefined, executablePath: string | undefined): string[];
	createConfig(options: IWindowsMxcConfigOptions, buildSandboxPayload: IWindowsMxcBuildSandboxPayload): Promise<IWindowsMxcConfig>;
	wrapCommand(executablePath: string, configPath: string): string;
	wrapUnsandboxedCommand(command: string): string;
	toWindowsPath(uri: URI): string;
}

/**
 * Windows-only MXC integration for terminal sandboxing.
 *
 * This class is intentionally isolated from the SRT-backed runtime so it can be
 * removed once SRT supports Windows sandboxing.
 */
export class WindowsMxcTerminalSandboxRuntime implements IWindowsMxcTerminalSandboxRuntime {
	declare readonly _serviceBrand: undefined;

	private readonly _configVersion = '0.6.0-alpha';

	getExecutablePath(appRoot: string, nativeModulesDir: string, arch: string | undefined): string {
		consoleObservableLogger.debug(`>>> Entering getExecutablePath(appRoot=${appRoot},nativeModulesDir=${nativeModulesDir},arch=${arch})`);
		const binArch = arch === 'arm64' ? 'arm64' : 'x64';
		consoleObservableLogger.debug(`getExecutablePath(appRoot=${appRoot},nativeModulesDir=${nativeModulesDir},arch=${arch}): binArch → ${binArch}`);
		consoleObservableLogger.debug(`<<< Exiting getExecutablePath(appRoot=${appRoot},nativeModulesDir=${nativeModulesDir},arch=${arch})`);
		return win32.join(appRoot, nativeModulesDir, '@microsoft', 'mxc-sdk', 'bin', binArch, 'wxc-exec.exe');
	}

	getRuntimeReadPaths(appRoot: string | undefined, executablePath: string | undefined): string[] {
		const paths: string[] = [];
		if (appRoot) {
			consoleObservableLogger.debug(`>>> Entering getRuntimeReadPaths(appRoot=${appRoot},executablePath=${executablePath})`);
			consoleObservableLogger.debug(`<<< Exiting getRuntimeReadPaths(appRoot=${appRoot},executablePath=${executablePath})`);
			paths.push(appRoot);
		}
		if (executablePath) {
			paths.push(executablePath, win32.dirname(executablePath));
		}
		return [...new Set(paths)];
	}

	async createConfig(options: IWindowsMxcConfigOptions, buildSandboxPayload: IWindowsMxcBuildSandboxPayload): Promise<IWindowsMxcConfig> {
		const tempDirPath = this.toWindowsPath(options.tempDir);
		consoleObservableLogger.debug(`createConfig(options=${options},buildSandboxPayload=${buildSandboxPayload}): tempDirPath → ${tempDirPath}`);
		const shell = options.shell
			? this._quoteWindowsCommandLineArgument(options.shell)
			: 'pwsh.exe';
		const commandLine = `${shell} -NoProfile -Command ${this._quoteWindowsCommandLineArgument(options.command)}`;
		consoleObservableLogger.debug(`createConfig(options=${options},buildSandboxPayload=${buildSandboxPayload}): commandLine → ${commandLine}`);
		const cwd = options.cwd ? this.toWindowsPath(options.cwd) : tempDirPath;
		consoleObservableLogger.debug(`createConfig(options=${options},buildSandboxPayload=${buildSandboxPayload}): cwd → ${cwd}`);
		const policy: IWindowsMxcSandboxPolicy = {
			version: options.schemaVersion ?? this._configVersion,
			timeoutMs: 0,
			filesystem: {
				readwritePaths: options.allowWritePaths.map(path => this._normalizeWindowsPath(path)),
				readonlyPaths: [tempDirPath, ...(options.shell && win32.isAbsolute(options.shell) ? [win32.dirname(options.shell)] : []), ...options.allowReadPaths].map(path => this._normalizeWindowsPath(path)),
				deniedPaths: options.denyReadPaths.map(path => this._normalizeWindowsPath(path)),
			},
			network: this._createNetworkPolicy(options.allowNetwork),
			ui: {
				allowWindows: true,
				clipboard: 'none',
				allowInputInjection: false,
			},
		};

		const config = await buildSandboxPayload(commandLine, policy, cwd);
		consoleObservableLogger.debug(`createConfig(options=${options},buildSandboxPayload=${buildSandboxPayload}): config → ${config}`);
		if (!config?.process) {
			consoleObservableLogger.debug(`>>> Entering createConfig(options=${options},buildSandboxPayload=${buildSandboxPayload})`);
			consoleObservableLogger.debug(`<<< Exiting createConfig(options=${options},buildSandboxPayload=${buildSandboxPayload})`);
			throw new Error('Unable to build Windows MXC sandbox payload');
		}

		config.process.env = [...options.env];

		return config;
	}

	wrapCommand(executablePath: string, configPath: string): string {
		consoleObservableLogger.debug(`>>> Entering wrapCommand(executablePath=${executablePath},configPath=${configPath})`);
		consoleObservableLogger.debug(`<<< Exiting wrapCommand(executablePath=${executablePath},configPath=${configPath})`);
		return `& ${this._quotePowerShellArgument(executablePath)} ${this._quotePowerShellArgument(configPath)}`;
	}

	wrapUnsandboxedCommand(command: string): string {
		consoleObservableLogger.debug(`>>> Entering wrapUnsandboxedCommand(command=${command})`);
		consoleObservableLogger.debug(`<<< Exiting wrapUnsandboxedCommand(command=${command})`);
		return command;
	}

	toWindowsPath(uri: URI): string {
		let value: string;
		if (uri.authority && uri.path.length > 1 && uri.scheme === 'file') {
			consoleObservableLogger.debug(`>>> Entering toWindowsPath(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting toWindowsPath(uri=${uri})`);
			value = `\\\\${uri.authority}${uri.path}`;
		} else if (/^\/[a-zA-Z]:/.test(uri.path)) {
			value = uri.path.slice(1);
		} else {
			value = uri.fsPath;
		}
		return this._normalizeWindowsPath(value);
	}

	private _normalizeWindowsPath(path: string): string {
		consoleObservableLogger.debug(`>>> Entering _normalizeWindowsPath(path=${path})`);
		consoleObservableLogger.debug(`<<< Exiting _normalizeWindowsPath(path=${path})`);
		return path.replace(/\//g, '\\');
	}

	private _createNetworkPolicy(allowNetwork: boolean): NonNullable<IWindowsMxcSandboxPolicy['network']> {
		consoleObservableLogger.debug(`>>> Entering _createNetworkPolicy(allowNetwork=${allowNetwork})`);
		// MXC does not support per-host network policies on Windows. Rely on the
		// overall allow/block policy instead of emitting unsupported host lists.
		consoleObservableLogger.debug(`<<< Exiting _createNetworkPolicy(allowNetwork=${allowNetwork})`);
		return { allowOutbound: allowNetwork };
	}

	private _quotePowerShellArgument(value: string): string {
		consoleObservableLogger.debug(`>>> Entering _quotePowerShellArgument(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting _quotePowerShellArgument(value=${value})`);
		return `'${value.replace(/'/g, `''`)}'`;
	}

	private _quoteWindowsCommandLineArgument(value: string): string {
		consoleObservableLogger.debug(`>>> Entering _quoteWindowsCommandLineArgument(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting _quoteWindowsCommandLineArgument(value=${value})`);
		return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/g, '$&$&')}"`;
	}
}
