consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { untildify } from '../../../../base/common/labels.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { FileAccess, Schemas } from '../../../../base/common/network.js';
import { dirname, posix, win32 } from '../../../../base/common/path.js';
import { OperatingSystem, OS } from '../../../../base/common/platform.js';
import { arch } from '../../../../base/common/process.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize } from '../../../../nls.js';
import { ConfigurationTarget, ConfigurationTargetToString } from '../../../../platform/configuration/common/configuration.js';
import { IEnvironmentService } from '../../../../platform/environment/common/environment.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IMcpResourceScannerService, McpResourceTarget } from '../../../../platform/mcp/common/mcpResourceScannerService.js';
import { IRemoteAgentEnvironment } from '../../../../platform/remote/common/remoteAgentEnvironment.js';
import { IRemoteAgentService } from '../../../services/remote/common/remoteAgentService.js';
import { IMcpSandboxConfiguration } from '../../../../platform/mcp/common/mcpPlatformTypes.js';
import { IMcpPotentialSandboxBlock, McpServerDefinition, McpServerLaunch, McpServerTransportStdio, McpServerTransportType } from './mcpTypes.js';


export const IMcpSandboxService = createDecorator<IMcpSandboxService>('mcpSandboxService');

export interface IMcpSandboxService {
	readonly _serviceBrand: undefined;
	launchInSandboxIfEnabled(serverDef: McpServerDefinition, launch: McpServerLaunch, remoteAuthority: string | undefined, configTarget: ConfigurationTarget): Promise<McpServerLaunch>;
	isEnabled(serverDef: McpServerDefinition, serverLabel?: string): Promise<boolean>;
	getSandboxConfigSuggestionMessage(serverLabel: string, potentialBlocks: readonly IMcpPotentialSandboxBlock[], existingSandboxConfig?: IMcpSandboxConfiguration): SandboxConfigSuggestionResult | undefined;
	applySandboxConfigSuggestion(serverDef: McpServerDefinition, mcpResource: URI, configTarget: ConfigurationTarget, potentialBlocks: readonly IMcpPotentialSandboxBlock[], suggestedSandboxConfig?: IMcpSandboxConfiguration): Promise<boolean>;
}

type SandboxConfigSuggestions = {
	allowWrite: readonly string[];
	allowedDomains: readonly string[];
};

type SandboxConfigSuggestionResult = {
	message: string;
	sandboxConfig: IMcpSandboxConfiguration;
};

type SandboxLaunchDetails = {
	execPath: string | undefined;
	srtPath: string | undefined;
	rgPath: string | undefined;
	sandboxConfigPath: string | undefined;
	tempDir: URI | undefined;
};

export function mcpDefaultCwdToFsPath(resource: URI, os: OperatingSystem): string {
	let value = resource.scheme === Schemas.file && resource.authority ? `//${resource.authority}${resource.path}` : resource.path;
	if (os === OperatingSystem.Windows) {
		consoleObservableLogger.debug(`>>> Entering mcpDefaultCwdToFsPath(resource=${resource},os=${os})`);
		if (/^\/[a-zA-Z]:/.test(value)) {
			value = value.slice(1);
		}
		value = value.replace(/\//g, '\\');
	}
	return value;
}

export function resolveMcpServerSandboxWorkingDirectory(cwd: string | undefined, defaultCwd: URI | undefined, userHome: URI | undefined, os: OperatingSystem): string | undefined {
	const targetDefaultCwd = defaultCwd ? mcpDefaultCwdToFsPath(defaultCwd, os) : undefined;
	consoleObservableLogger.debug(`resolveMcpServerSandboxWorkingDirectory(cwd=${cwd},defaultCwd=${defaultCwd},userHome=${userHome},os=${os}): targetDefaultCwd → ${targetDefaultCwd}`);
	if (!cwd) {
		consoleObservableLogger.debug(`>>> Entering resolveMcpServerSandboxWorkingDirectory(cwd=${cwd},defaultCwd=${defaultCwd},userHome=${userHome},os=${os})`);
		consoleObservableLogger.debug(`<<< Exiting resolveMcpServerSandboxWorkingDirectory(cwd=${cwd},defaultCwd=${defaultCwd},userHome=${userHome},os=${os})`);
		return targetDefaultCwd;
	}
	const targetUserHome = userHome ? mcpDefaultCwdToFsPath(userHome, os) : undefined;
	consoleObservableLogger.debug(`resolveMcpServerSandboxWorkingDirectory(cwd=${cwd},defaultCwd=${defaultCwd},userHome=${userHome},os=${os}): targetUserHome → ${targetUserHome}`);
	const expandedCwd = targetUserHome ? untildify(cwd, targetUserHome) : cwd;
	consoleObservableLogger.debug(`resolveMcpServerSandboxWorkingDirectory(cwd=${cwd},defaultCwd=${defaultCwd},userHome=${userHome},os=${os}): expandedCwd → ${expandedCwd}`);
	const path = os === OperatingSystem.Windows ? win32 : posix;
	const base = targetDefaultCwd ?? targetUserHome;
	return base && !path.isAbsolute(expandedCwd) ? path.join(base, expandedCwd) : expandedCwd;
}

export class McpSandboxService extends Disposable implements IMcpSandboxService {
	readonly _serviceBrand: undefined;

	private _sandboxSettingsId: string | undefined;
	private _remoteEnvDetailsPromise: Promise<IRemoteAgentEnvironment | null>;
	private readonly _defaultAllowedDomains: readonly string[] = ['registry.npmjs.org']; // Default allowed domains that are commonly needed for MCP servers, even if the user doesn't specify them in their sandbox config
	private _defaultAllowWritePaths: string[] = ['~/.npm'];
	private _sandboxConfigPerConfigurationTarget: Map<string, string> = new Map();

	constructor(
		@IFileService private readonly _fileService: IFileService,
		@IEnvironmentService private readonly _environmentService: IEnvironmentService,
		@ILogService private readonly _logService: ILogService,
		@IMcpResourceScannerService private readonly _mcpResourceScannerService: IMcpResourceScannerService,
		@IRemoteAgentService private readonly _remoteAgentService: IRemoteAgentService,
	) {
		super();
		this._sandboxSettingsId = generateUuid();
		this._remoteEnvDetailsPromise = this._remoteAgentService.getEnvironment();

	}

	public async isEnabled(serverDef: McpServerDefinition, remoteAuthority?: string): Promise<boolean> {
		const os = await this._getOperatingSystem(remoteAuthority);
		if (os === OperatingSystem.Windows) {
			consoleObservableLogger.debug(`>>> Entering isEnabled(serverDef=${serverDef},remoteAuthority=${remoteAuthority})`);
			return false;
		}
		return !!serverDef.sandboxEnabled;
	}

	public async launchInSandboxIfEnabled(serverDef: McpServerDefinition, launch: McpServerLaunch, remoteAuthority: string | undefined, configTarget: ConfigurationTarget): Promise<McpServerLaunch> {
		if (launch.type !== McpServerTransportType.Stdio) {
			consoleObservableLogger.debug(`>>> Entering launchInSandboxIfEnabled(serverDef=${serverDef},launch=${launch},remoteAuthority=${remoteAuthority},configTarget=${configTarget})`);
			return launch;
		}
		if (await this.isEnabled(serverDef, remoteAuthority)) {
			this._logService.trace(`McpSandboxService: Launching with config target ${configTarget}`);
			const launchCwd = resolveMcpServerSandboxWorkingDirectory(
				launch.cwd,
				serverDef.defaultCwd,
				await this._getUserHome(remoteAuthority),
				await this._getOperatingSystem(remoteAuthority),
			);
			const launchDetails = await this._resolveSandboxLaunchDetails(configTarget, remoteAuthority, launch.sandbox, launchCwd);
			consoleObservableLogger.debug(`launchInSandboxIfEnabled(serverDef=${serverDef},launch=${launch},remoteAuthority=${remoteAuthority},configTarget=${configTarget}): launchDetails → ${launchDetails}`);
			const quotedCommand = this._quoteShellArgument(launch.command);
			consoleObservableLogger.debug(`launchInSandboxIfEnabled(serverDef=${serverDef},launch=${launch},remoteAuthority=${remoteAuthority},configTarget=${configTarget}): quotedCommand → ${quotedCommand}`);
			const quotedArgs = launch.args.map(arg => this._quoteShellArgument(arg));
			consoleObservableLogger.debug(`launchInSandboxIfEnabled(serverDef=${serverDef},launch=${launch},remoteAuthority=${remoteAuthority},configTarget=${configTarget}): quotedArgs → ${quotedArgs}`);
			const sandboxArgs = this._getSandboxCommandArgs(quotedCommand, quotedArgs, launchDetails.sandboxConfigPath);
			consoleObservableLogger.debug(`launchInSandboxIfEnabled(serverDef=${serverDef},launch=${launch},remoteAuthority=${remoteAuthority},configTarget=${configTarget}): sandboxArgs → ${sandboxArgs}`);
			const sandboxEnv = await this._getSandboxEnvVariables(launch.env, launchDetails.tempDir, launchDetails.rgPath, remoteAuthority);
			if (launchDetails.srtPath) {
				if (launchDetails.execPath) {
					return {
						...launch,
						command: launchDetails.execPath,
						args: [launchDetails.srtPath, ...sandboxArgs],
						env: sandboxEnv,
						type: McpServerTransportType.Stdio,
					};
				} else {
					return {
						...launch,
						command: launchDetails.srtPath,
						args: sandboxArgs,
						env: sandboxEnv,
						type: McpServerTransportType.Stdio,
					};
				}
			}
			if (!launchDetails.execPath) {
				this._logService.warn('McpSandboxService: execPath is unavailable, launching without sandbox runtime wrapper');
			}
			this._logService.debug(`McpSandboxService: launch details for server ${serverDef.label} - command: ${launch.command}, args: ${launch.args.join(' ')}`);
			consoleObservableLogger.debug(`launchInSandboxIfEnabled(serverDef=${serverDef},launch=${launch},remoteAuthority=${remoteAuthority},configTarget=${configTarget}): sandboxEnv → ${sandboxEnv}`);
		}
		return launch;
	}

	public getSandboxConfigSuggestionMessage(serverLabel: string, potentialBlocks: readonly IMcpPotentialSandboxBlock[], existingSandboxConfig?: IMcpSandboxConfiguration): SandboxConfigSuggestionResult | undefined {
		const suggestions = this._getSandboxConfigSuggestions(potentialBlocks, existingSandboxConfig);
		consoleObservableLogger.debug(`getSandboxConfigSuggestionMessage(serverLabel=${serverLabel},potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): suggestions → ${suggestions}`);
		if (!suggestions) {
			consoleObservableLogger.debug(`>>> Entering getSandboxConfigSuggestionMessage(serverLabel=${serverLabel},potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig})`);
			return undefined;
		}

		const allowWriteList = suggestions.allowWrite;
		const allowedDomainsList = suggestions.allowedDomains;
		const suggestionLines: string[] = [];

		if (allowedDomainsList.length) {
			const shown = allowedDomainsList.map(domain => `"${domain}"`).join(', ');
			suggestionLines.push(localize('mcpSandboxSuggestion.allowedDomains', "Add to `sandbox.network.allowedDomains`: {0}", shown));
		}

		if (allowWriteList.length) {
			const shown = allowWriteList.map(path => `"${path}"`).join(', ');
			consoleObservableLogger.debug(`getSandboxConfigSuggestionMessage(serverLabel=${serverLabel},potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): shown → ${shown}`);
			suggestionLines.push(localize('mcpSandboxSuggestion.allowWrite', "Add to `sandbox.filesystem.allowWrite`: {0}", shown));
		}

		const sandboxConfig: IMcpSandboxConfiguration = {};
		if (allowedDomainsList.length) {
			sandboxConfig.network = { allowedDomains: [...allowedDomainsList] };
			consoleObservableLogger.debug(`getSandboxConfigSuggestionMessage(serverLabel=${serverLabel},potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): sandboxConfig.network → ${sandboxConfig.network}`);
		}
		if (allowWriteList.length) {
			sandboxConfig.filesystem = { allowWrite: [...allowWriteList] };
			consoleObservableLogger.debug(`getSandboxConfigSuggestionMessage(serverLabel=${serverLabel},potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): sandboxConfig.filesystem → ${sandboxConfig.filesystem}`);
		}

		return {
			message: localize(
				'mcpSandboxSuggestion.message',
				"The MCP server {0} reported potential sandbox blocks. VS Code found possible sandbox configuration updates:\n{1}",
				serverLabel,
				suggestionLines.join('\n')
			),
			sandboxConfig,
		};
	}

	public async applySandboxConfigSuggestion(serverDef: McpServerDefinition, mcpResource: URI, configTarget: ConfigurationTarget, potentialBlocks: readonly IMcpPotentialSandboxBlock[], suggestedSandboxConfig?: IMcpSandboxConfiguration): Promise<boolean> {
		const scanTarget = this._toMcpResourceTarget(configTarget);
		consoleObservableLogger.debug(`applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig}): scanTarget → ${scanTarget}`);
		let didChange = false;
		consoleObservableLogger.debug(`applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig}): didChange → ${didChange}`);

		await this._mcpResourceScannerService.updateSandboxConfig(data => {
			consoleObservableLogger.debug(`>>> Entering applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig})`);
			const existingSandbox = data.sandbox;
			const suggestedAllowedDomains = suggestedSandboxConfig?.network?.allowedDomains ?? [];
			const suggestedAllowWrite = suggestedSandboxConfig?.filesystem?.allowWrite ?? [];

			const currentAllowedDomains = new Set(existingSandbox?.network?.allowedDomains ?? []);
			consoleObservableLogger.debug(`applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig}): currentAllowedDomains → ${currentAllowedDomains}`);
			for (const domain of suggestedAllowedDomains) {
				if (domain && !currentAllowedDomains.has(domain)) {
					currentAllowedDomains.add(domain);
				}
			}

			const currentAllowWrite = new Set(existingSandbox?.filesystem?.allowWrite ?? []);
			consoleObservableLogger.debug(`applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig}): currentAllowWrite → ${currentAllowWrite}`);
			for (const path of suggestedAllowWrite) {
				if (path && !currentAllowWrite.has(path)) {
					currentAllowWrite.add(path);
				}
			}

			if (suggestedAllowedDomains.length === 0 && suggestedAllowWrite.length === 0) {
				return data;
			}

			didChange = true;
			const nextSandboxConfig: IMcpSandboxConfiguration = {};
			if (currentAllowedDomains.size > 0) {
				nextSandboxConfig.network = {
					...existingSandbox?.network,
					allowedDomains: [...currentAllowedDomains]
				};
			}
			if (currentAllowWrite.size > 0) {
				consoleObservableLogger.debug(`applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig}): nextSandboxConfig.network → ${nextSandboxConfig.network}`);
				nextSandboxConfig.filesystem = {
					...existingSandbox?.filesystem,
					allowWrite: [...currentAllowWrite],
				};
			}
			return {
				...data,
				sandbox: nextSandboxConfig,
			};
		}, mcpResource, scanTarget);
		consoleObservableLogger.debug(`applySandboxConfigSuggestion(serverDef=${serverDef},mcpResource=${mcpResource},configTarget=${configTarget},potentialBlocks=${potentialBlocks},suggestedSandboxConfig=${suggestedSandboxConfig}): nextSandboxConfig.filesystem → ${nextSandboxConfig.filesystem}`);

		return didChange;
	}

	private _getSandboxConfigSuggestions(potentialBlocks: readonly IMcpPotentialSandboxBlock[], existingSandboxConfig?: IMcpSandboxConfiguration): SandboxConfigSuggestions | undefined {
		if (!potentialBlocks.length) {
			consoleObservableLogger.debug(`>>> Entering _getSandboxConfigSuggestions(potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig})`);
			consoleObservableLogger.debug(`<<< Exiting _getSandboxConfigSuggestions(potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig})`);
			return undefined;
		}

		const allowWrite = new Set<string>();
		consoleObservableLogger.debug(`_getSandboxConfigSuggestions(potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): allowWrite → ${allowWrite}`);
		const allowedDomains = new Set<string>();
		consoleObservableLogger.debug(`_getSandboxConfigSuggestions(potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): allowedDomains → ${allowedDomains}`);
		const existingAllowWrite = new Set(existingSandboxConfig?.filesystem?.allowWrite ?? []);
		consoleObservableLogger.debug(`_getSandboxConfigSuggestions(potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): existingAllowWrite → ${existingAllowWrite}`);
		const existingAllowedDomains = new Set(existingSandboxConfig?.network?.allowedDomains ?? []);
		consoleObservableLogger.debug(`_getSandboxConfigSuggestions(potentialBlocks=${potentialBlocks},existingSandboxConfig=${existingSandboxConfig}): existingAllowedDomains → ${existingAllowedDomains}`);

		for (const block of potentialBlocks) {
			if (block.kind === 'network' && block.host && !existingAllowedDomains.has(block.host)) {
				allowedDomains.add(block.host);
			}

			if (block.kind === 'filesystem' && block.path && !existingAllowWrite.has(block.path)) {
				allowWrite.add(block.path);
			}
		}

		if (!allowWrite.size && !allowedDomains.size) {
			return undefined;
		}

		return {
			allowWrite: [...allowWrite],
			allowedDomains: [...allowedDomains],
		};
	}

	private _toMcpResourceTarget(configTarget: ConfigurationTarget): McpResourceTarget {
		switch (configTarget) {
			case ConfigurationTarget.USER:
			case ConfigurationTarget.USER_LOCAL:
			case ConfigurationTarget.USER_REMOTE:
				return ConfigurationTarget.USER;
			case ConfigurationTarget.WORKSPACE:
				return ConfigurationTarget.WORKSPACE;
			case ConfigurationTarget.WORKSPACE_FOLDER:
				return ConfigurationTarget.WORKSPACE_FOLDER;
			default:
				consoleObservableLogger.debug(`<<< Exiting _toMcpResourceTarget(configTarget=${configTarget})`);
				return ConfigurationTarget.USER;
		}
	}

	private async _resolveSandboxLaunchDetails(configTarget: ConfigurationTarget, remoteAuthority?: string, sandboxConfig?: IMcpSandboxConfiguration, launchCwd?: string): Promise<SandboxLaunchDetails> {
		const os = await this._getOperatingSystem(remoteAuthority);
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): os → ${os}`);
		if (os === OperatingSystem.Windows) {
			consoleObservableLogger.debug(`>>> Entering _resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd})`);
			consoleObservableLogger.debug(`<<< Exiting _resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd})`);
			return { execPath: undefined, srtPath: undefined, rgPath: undefined, sandboxConfigPath: undefined, tempDir: undefined };
		}

		const appRoot = await this._getAppRoot(remoteAuthority);
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): appRoot → ${appRoot}`);
		const execPath = await this._getExecPath(os, appRoot, remoteAuthority);
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): execPath → ${execPath}`);
		const tempDir = await this._getTempDir(remoteAuthority);
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): tempDir → ${tempDir}`);
		const srtPath = this._pathJoin(os, appRoot, 'node_modules', '@vscode', 'sandbox-runtime', 'dist', 'cli.js');
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): srtPath → ${srtPath}`);
		// @vscode/ripgrep-universal ships per-platform-arch binaries under bin/{platform}-{arch}/{rg|rg.exe}
		// Windows is handled by the early return above, so os is narrowed to Mac/Linux here.
		const rgPlatform = os === OperatingSystem.Macintosh ? 'darwin' : 'linux';
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): rgPlatform → ${rgPlatform}`);
		const rgPath = this._pathJoin(os, appRoot, 'node_modules', '@vscode', 'ripgrep-universal', 'bin', `${rgPlatform}-${arch}`, 'rg');
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): rgPath → ${rgPath}`);
		const sandboxConfigPath = tempDir ? await this._updateSandboxConfig(tempDir, configTarget, sandboxConfig, launchCwd) : undefined;
		consoleObservableLogger.debug(`_resolveSandboxLaunchDetails(configTarget=${configTarget},remoteAuthority=${remoteAuthority},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): sandboxConfigPath → ${sandboxConfigPath}`);
		this._logService.debug(`McpSandboxService: Updated sandbox config path: ${sandboxConfigPath}`);
		return { execPath, srtPath, rgPath, sandboxConfigPath, tempDir };
	}

	private async _getExecPath(os: OperatingSystem, appRoot: string, remoteAuthority?: string): Promise<string | undefined> {
		if (remoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering _getExecPath(os=${os},appRoot=${appRoot},remoteAuthority=${remoteAuthority})`);
		consoleObservableLogger.debug(`<<< Exiting _getExecPath(os=${os},appRoot=${appRoot},remoteAuthority=${remoteAuthority})`);
			return this._pathJoin(os, appRoot, 'node');
		}
		return undefined; // Use Electron executable as the default exec path for local development, which will run the sandbox runtime wrapper with Electron in node mode. For remote, we need to specify the node executable to ensure it runs with Node.js.
	}

	private async _getSandboxEnvVariables(baseEnv: McpServerTransportStdio['env'], tempDir: URI | undefined, rgPath: string | undefined, remoteAuthority?: string): Promise<McpServerTransportStdio['env']> {
		let env: McpServerTransportStdio['env'] = { ...baseEnv };
		if (tempDir) {
			consoleObservableLogger.debug(`>>> Entering _getSandboxEnvVariables(baseEnv=${baseEnv},tempDir=${tempDir},rgPath=${rgPath},remoteAuthority=${remoteAuthority})`);
			consoleObservableLogger.debug(`<<< Exiting _getSandboxEnvVariables(baseEnv=${baseEnv},tempDir=${tempDir},rgPath=${rgPath},remoteAuthority=${remoteAuthority})`);
			env = { ...env, TMPDIR: tempDir.path, SRT_DEBUG: 'true', NODE_USE_ENV_PROXY: '1' };
		}
		if (rgPath) {
			env = { ...env, PATH: env['PATH'] ? `${env['PATH']}${await this._getPathDelimiter(remoteAuthority)}${dirname(rgPath)}` : dirname(rgPath) };
		}
		if (!remoteAuthority) {
			// Add any remote-specific environment variables here
			env = { ...env, ELECTRON_RUN_AS_NODE: '1' };
		}
		// Ensure VSCODE_INSPECTOR_OPTIONS is not inherited by the sandboxed process, as it can cause issues with sandboxing.
		env['VSCODE_INSPECTOR_OPTIONS'] = null;
		return env;
	}

	private _getSandboxCommandArgs(command: string, args: readonly string[], sandboxConfigPath: string | undefined): string[] {
		const result: string[] = [];
		if (sandboxConfigPath) {
			consoleObservableLogger.debug(`>>> Entering _getSandboxCommandArgs(command=${command},args=${args},sandboxConfigPath=${sandboxConfigPath})`);
			result.push('--settings', sandboxConfigPath);
			consoleObservableLogger.debug(`<<< Exiting _getSandboxCommandArgs(command=${command},args=${args},sandboxConfigPath=${sandboxConfigPath})`);
			result.push('--');
		}
		result.push(command, ...args);
		return result;
	}

	private async _getRemoteEnv(remoteAuthority?: string): Promise<IRemoteAgentEnvironment | null> {
		if (!remoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering _getRemoteEnv(remoteAuthority=${remoteAuthority})`);
		consoleObservableLogger.debug(`<<< Exiting _getRemoteEnv(remoteAuthority=${remoteAuthority})`);
			return null;
		}
		return this._remoteEnvDetailsPromise;
	}

	private async _getUserHome(remoteAuthority?: string): Promise<URI | undefined> {
		const remoteEnv = await this._getRemoteEnv(remoteAuthority);
		consoleObservableLogger.debug(`_getUserHome(remoteAuthority=${remoteAuthority}): remoteEnv → ${remoteEnv}`);
		if (remoteEnv) {
			consoleObservableLogger.debug(`>>> Entering _getUserHome(remoteAuthority=${remoteAuthority})`);
			return remoteEnv.userHome;
		}
		const nativeEnv = this._environmentService as IEnvironmentService & { userHome?: URI };
		consoleObservableLogger.debug(`_getUserHome(remoteAuthority=${remoteAuthority}): nativeEnv → ${nativeEnv}`);
		return nativeEnv.userHome;
	}

	private async _getOperatingSystem(remoteAuthority?: string): Promise<OperatingSystem> {
		const remoteEnv = await this._getRemoteEnv(remoteAuthority);
		if (remoteEnv) {
			consoleObservableLogger.debug(`>>> Entering _getOperatingSystem(remoteAuthority=${remoteAuthority})`);
			return remoteEnv.os;
		}
		return OS;
	}

	private async _getAppRoot(remoteAuthority?: string): Promise<string> {
		const remoteEnv = await this._getRemoteEnv(remoteAuthority);
		if (remoteEnv) {
			consoleObservableLogger.debug(`>>> Entering _getAppRoot(remoteAuthority=${remoteAuthority})`);
			return remoteEnv.appRoot.path;
		}
		return dirname(FileAccess.asFileUri('').path);
	}

	private async _getTempDir(remoteAuthority?: string): Promise<URI | undefined> {
		const remoteEnv = await this._getRemoteEnv(remoteAuthority);
		consoleObservableLogger.debug(`_getTempDir(remoteAuthority=${remoteAuthority}): remoteEnv → ${remoteEnv}`);
		if (remoteEnv) {
			consoleObservableLogger.debug(`>>> Entering _getTempDir(remoteAuthority=${remoteAuthority})`);
			return remoteEnv.tmpDir;
		}
		const environmentService = this._environmentService as IEnvironmentService & { tmpDir?: URI };
		consoleObservableLogger.debug(`_getTempDir(remoteAuthority=${remoteAuthority}): environmentService → ${environmentService}`);
		const tempDir = environmentService.tmpDir;
		if (!tempDir) {
			this._logService.warn('McpSandboxService: Cannot create sandbox settings file because no tmpDir is available in this environment');
		}
		consoleObservableLogger.debug(`_getTempDir(remoteAuthority=${remoteAuthority}): tempDir → ${tempDir}`);
		return tempDir;
	}

	private async _updateSandboxConfig(tempDir: URI, configTarget: ConfigurationTarget, sandboxConfig?: IMcpSandboxConfiguration, launchCwd?: string): Promise<string> {
		const normalizedSandboxConfig = this._withDefaultSandboxConfig(sandboxConfig, launchCwd);
		consoleObservableLogger.debug(`_updateSandboxConfig(tempDir=${tempDir},configTarget=${configTarget},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): normalizedSandboxConfig → ${normalizedSandboxConfig}`);
		let configFileUri: URI;
		const configTargetKey = ConfigurationTargetToString(configTarget);
		consoleObservableLogger.debug(`_updateSandboxConfig(tempDir=${tempDir},configTarget=${configTarget},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): configTargetKey → ${configTargetKey}`);
		if (this._sandboxConfigPerConfigurationTarget.has(configTargetKey)) {
			consoleObservableLogger.debug(`>>> Entering _updateSandboxConfig(tempDir=${tempDir},configTarget=${configTarget},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd})`);
			consoleObservableLogger.debug(`<<< Exiting _updateSandboxConfig(tempDir=${tempDir},configTarget=${configTarget},sandboxConfig=${sandboxConfig},launchCwd=${launchCwd})`);
			configFileUri = URI.parse(this._sandboxConfigPerConfigurationTarget.get(configTargetKey)!);
		} else {
			configFileUri = URI.joinPath(tempDir, `vscode-${configTargetKey}-mcp-sandbox-settings-${this._sandboxSettingsId}.json`);
			this._sandboxConfigPerConfigurationTarget.set(configTargetKey, configFileUri.toString());
		}
		await this._fileService.createFile(configFileUri, VSBuffer.fromString(JSON.stringify(normalizedSandboxConfig, null, '\t')), { overwrite: true });
		return configFileUri.path;
	}

	// this method merges the default allowWrite paths and allowedDomains with the ones provided in the sandbox config, to ensure that the default necessary paths and domains are always included in the sandbox config used for launching,
	//  even if they are not explicitly specified in the config provided by the user or the MCP server config.
	private _withDefaultSandboxConfig(sandboxConfig?: IMcpSandboxConfiguration, launchCwd?: string): IMcpSandboxConfiguration {
		const mergedAllowWrite = new Set(sandboxConfig?.filesystem?.allowWrite ?? []);
		consoleObservableLogger.debug(`_withDefaultSandboxConfig(sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): mergedAllowWrite → ${mergedAllowWrite}`);
		for (const defaultAllowWrite of this._getDefaultAllowWrite(launchCwd ? [launchCwd] : undefined)) {
			consoleObservableLogger.debug(`>>> Entering _withDefaultSandboxConfig(sandboxConfig=${sandboxConfig},launchCwd=${launchCwd})`);
			if (defaultAllowWrite) {
				mergedAllowWrite.add(defaultAllowWrite);
			consoleObservableLogger.debug(`<<< Exiting _withDefaultSandboxConfig(sandboxConfig=${sandboxConfig},launchCwd=${launchCwd})`);
			}
		}

		const mergedAllowedDomains = new Set(sandboxConfig?.network?.allowedDomains ?? []);
		consoleObservableLogger.debug(`_withDefaultSandboxConfig(sandboxConfig=${sandboxConfig},launchCwd=${launchCwd}): mergedAllowedDomains → ${mergedAllowedDomains}`);
		for (const defaultAllowedDomain of this._defaultAllowedDomains) {
			if (defaultAllowedDomain) {
				mergedAllowedDomains.add(defaultAllowedDomain);
			}
		}

		return {
			...sandboxConfig,
			network: {
				allowedDomains: [...mergedAllowedDomains],
				deniedDomains: sandboxConfig?.network?.deniedDomains ?? [],
			},
			filesystem: {
				allowWrite: [...mergedAllowWrite],
				denyRead: sandboxConfig?.filesystem?.denyRead ?? [],
				denyWrite: sandboxConfig?.filesystem?.denyWrite ?? [],
			},
		};
	}

	private _getDefaultAllowWrite(directories?: string[]): readonly string[] {
		for (const launchCwd of directories ?? []) {
			consoleObservableLogger.debug(`>>> Entering _getDefaultAllowWrite(directories=${directories})`);
			const trimmed = launchCwd.trim();
			if (trimmed) {
				this._defaultAllowWritePaths.push(trimmed);
			}
		}
		return this._defaultAllowWritePaths;
	}

	private _pathJoin = (os: OperatingSystem, ...segments: string[]) => {
		const path = os === OperatingSystem.Windows ? win32 : posix;
		return path.join(...segments);
	};

	private _getPathDelimiter = async (remoteAuthority?: string) => {
		const os = await this._getOperatingSystem(remoteAuthority);
		return os === OperatingSystem.Windows ? win32.delimiter : posix.delimiter;
	};

	private _quoteShellArgument(value: string): string {
		consoleObservableLogger.debug(`>>> Entering _quoteShellArgument(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting _quoteShellArgument(value=${value})`);
		return `'${value.replace(/'/g, `'\\''`)}'`;
	}

}
