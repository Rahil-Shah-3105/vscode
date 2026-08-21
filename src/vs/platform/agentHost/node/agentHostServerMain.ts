/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Standalone agent host server with WebSocket protocol transport.
// Start with: node out/vs/platform/agentHost/node/agentHostServerMain.js [--port <port>] [--host <host>] [--connection-token <token>] [--connection-token-file <path>] [--without-connection-token] [--enable-mock-agent] [--claude-sdk-root <path>] [--codex-sdk-root <path>] [--quiet] [--log <level>]

import { fileURLToPath } from 'url';

// This standalone process isn't bootstrapped via bootstrap-esm.ts, so we must
// set _VSCODE_FILE_ROOT ourselves so that FileAccess can resolve module paths.
// This file lives at out/vs/platform/agentHost/node/ - the root is `out/`.
globalThis._VSCODE_FILE_ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

import * as fs from 'fs';
import * as os from 'os';
import type { Event } from '../../../base/common/event.js';
import { DisposableStore, MutableDisposable } from '../../../base/common/lifecycle.js';
import { raceTimeout } from '../../../base/common/async.js';
import { joinPath } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { localize } from '../../../nls.js';
import { NativeEnvironmentService } from '../../environment/node/environmentService.js';
import { INativeEnvironmentService } from '../../environment/common/environment.js';
import { parseArgs, OPTIONS } from '../../environment/node/argv.js';
import { getLogLevel, ILogService } from '../../log/common/log.js';
import { LogService } from '../../log/common/logService.js';
import { LoggerService } from '../../log/node/loggerService.js';
import { OtlpEmitterLogger, OtlpLogEmitter } from '../common/otlp/otlpLogEmitter.js';
import product from '../../product/common/product.js';
import { IProductService } from '../../product/common/productService.js';
import { InstantiationService } from '../../instantiation/common/instantiationService.js';
import { ServiceCollection } from '../../instantiation/common/serviceCollection.js';
import { registerAgentHostNetworkServices } from './agentHostBootstrap.js';
import { BANG_COMMAND_PREFIX } from './agentHostBangCommand.js';
import { CopilotAgent } from './copilot/copilotAgent.js';
import { INetworkDiagnosticsService, NetworkDiagnosticsService } from './networkDiagnosticsService.js';
import { IByokLmBridgeRegistry, NullByokLmBridgeRegistry } from './byokLmBridgeRegistry.js';
import { IByokLmProxyService, NullByokLmProxyService } from './copilot/byokLmProxyService.js';
import { IAgentHostWorktreeIsolation, WorktreeIsolation } from './shared/worktreeIsolation.js';
import { CopilotApiService, ICopilotApiService } from './shared/copilotApiService.js';
import { ClaudeAgent } from './claude/claudeAgent.js';
import { ClaudeAgentSdkService, ClaudeSdkPackage, IClaudeAgentSdkService } from './claude/claudeAgentSdkService.js';
import { ClaudeProxyService, IClaudeProxyService } from './claude/claudeProxyService.js';
import { CodexAgent, CodexSdkPackage } from './codex/codexAgent.js';
import { createCodexProviderConfiguration } from './codex/codexProviderConfiguration.js';
import { CodexProxyService, ICodexProxyService } from './codex/codexProxyService.js';
import { AgentSdkDownloader, IAgentSdkDownloader, type IAgentSdkDownloadProgress } from './agentSdkDownloader.js';
import { IAgentHostOTelService } from '../common/otel/agentHostOTelService.js';
import { AgentHostOTelService } from './otel/agentHostOTelService.js';
import { AgentHostCodexEnabledConfigKey, platformRootSchema } from '../common/agentHostSchema.js';
import { AgentModelRefreshScheduler, MODEL_REFRESH_INTERVAL_MS } from './agentModelRefreshScheduler.js';
import { AgentService } from './agentService.js';
import { IAgentHostStateManager } from './agentHostStateManager.js';
import { IAgentHostPromptCache } from './agentHostPromptCache.js';
import { IAgentHostSessionTitleSignal } from './agentHostSessionTitleSignal.js';
import { AgentHostClaudeAgentEnabledEnvVar, AgentHostClaudeSdkRootEnvVar, AgentHostCodexAgentEnabledEnvVar, IAgentService, AgentHostCodexAgentSdkRootEnvVar, isAgentEnabled } from '../common/agentService.js';
import { IAgentConfigurationService } from './agentConfigurationService.js';
import { IAgentHostStorageService } from './agentHostStorageService.js';
import { IAgentHostCustomizationEnablementService } from './agentHostCustomizationEnablementService.js';
import { IAgentHostManagedSettingsService } from './agentHostManagedSettingsService.js';
import { IAgentHostGitHubEndpointService } from './agentHostGitHubEndpointService.js';
import { IAgentHostCompletions } from './agentHostCompletions.js';
import { IAgentHostTerminalManager } from './agentHostTerminalManager.js';
import { WebSocketProtocolServer } from './webSocketTransport.js';
import { ProtocolServerHandler } from './protocolServerHandler.js';
import { AgentHostClientConnectionTelemetryTracker } from './agentHostClientConnectionTelemetry.js';
import { FileService } from '../../files/common/fileService.js';
import { IFileService } from '../../files/common/files.js';
import { DiskFileSystemProvider } from '../../files/node/diskFileSystemProvider.js';
import { Schemas } from '../../../base/common/network.js';
import { ISessionDataService } from '../common/sessionDataService.js';
import { IDiffComputeService } from '../common/diffComputeService.js';
import { IAgentEditAttributionService } from '../common/fileEditAttribution.js';
import { NodeWorkerDiffComputeService } from './diffComputeService.js';
import { AgentEditAttributionService } from './shared/agentEditAttributionService.js';
import { IEditSurvivalReporterFactory, EditSurvivalReporterFactory } from './shared/editSurvivalReporter.js';
import { EditArcReporterService, IEditArcReporterService } from './shared/editArcReporter.js';
import { SessionDataService } from './sessionDataService.js';
import { IWindowsMxcTerminalSandboxRuntime, WindowsMxcTerminalSandboxRuntime } from '../../sandbox/common/terminalSandboxMxcRuntime.js';
import { ISandboxHelperService } from '../../sandbox/common/sandboxHelperService.js';
import { SandboxHelperService } from '../../sandbox/node/sandboxHelper.js';
import { AgentHostClientFileSystemProvider } from '../common/agentHostClientFileSystemProvider.js';
import { AGENT_CLIENT_SCHEME } from '../common/agentClientUri.js';
import { resolveServerUrls } from './serverUrls.js';
import { AgentPluginManager } from './agentPluginManager.js';
import { IAgentPluginManager } from '../common/agentPluginManager.js';
import { registerPendingEditContentProvider } from './copilot/pendingEditContentStore.js';
import { AgentHostGitService } from './agentHostGitService.js';
import { IAgentHostGitService } from '../common/agentHostGitService.js';
import { IAgentHostCheckpointService } from '../common/agentHostCheckpointService.js';
import { AgentHostFileMonitorService, IAgentHostFileMonitorService } from './agentHostFileMonitorService.js';
import { createAgentHostTelemetryService } from './agentHostTelemetryService.js';
import { ITelemetryService } from '../../telemetry/common/telemetry.js';
import ErrorTelemetry from '../../telemetry/node/errorTelemetry.js';
import { AgentHostLaunchKind } from '../common/agentHostTelemetry.js';

/** Log to stderr so messages appear in the terminal alongside the process. */
function log(msg: string): void {
	otlpLogger.debug(`>>> Entering log(msg=${msg})`);
	process.stderr.write(`[AgentHostServer] ${msg}\n`);
	otlpLogger.debug(`<<< Exiting log(msg=${msg})`);
}

// ---- Options ----------------------------------------------------------------

const connectionTokenRegex = /^[0-9A-Za-z_-]+$/;

interface IServerOptions {
	readonly port: number;
	readonly host: string | undefined;
	readonly enableMockAgent: boolean;
	/**
	 * Absolute path to the **SDK root directory** that contains
	 * `node_modules/@anthropic-ai/claude-agent-sdk`. Acts as the dev override
	 * for the Claude agent; empty falls through to `product.agentSdks.claude`.
	 */
	readonly claudeSdkRoot: string;
	/**
	 * Absolute path to the **SDK root directory** that contains
	 * `node_modules/@openai/codex`. Acts as the dev override for the Codex
	 * agent; empty falls through to `product.agentSdks.codex`.
	 */
	readonly codexSdkRoot: string;
	readonly quiet: boolean;
	/** Connection token string, or `undefined` when `--without-connection-token`. */
	readonly connectionToken: string | undefined;
}

function parseServerOptions(): IServerOptions {
	const argv = process.argv.slice(2);
	otlpLogger.debug(`parseServerOptions(): argv → ${argv}`);
	const envPort = parseInt(process.env['VSCODE_AGENT_HOST_PORT'] ?? '8081', 10);
	otlpLogger.debug(`parseServerOptions(): envPort → ${envPort}`);
	const portIdx = argv.indexOf('--port');
	otlpLogger.debug(`parseServerOptions(): portIdx → ${portIdx}`);
	const port = portIdx >= 0 ? parseInt(argv[portIdx + 1], 10) : envPort;
	otlpLogger.debug(`parseServerOptions(): port → ${port}`);
	const hostIdx = argv.indexOf('--host');
	otlpLogger.debug(`parseServerOptions(): hostIdx → ${hostIdx}`);
	const host = hostIdx >= 0 ? argv[hostIdx + 1] : undefined;
	const enableMockAgent = argv.includes('--enable-mock-agent');
	otlpLogger.debug(`parseServerOptions(): enableMockAgent → ${enableMockAgent}`);
	// `--claude-sdk-root` and `--codex-sdk-root` are dev overrides — they
	// short-circuit the on-demand download from `product.agentSdks`. They must
	// point at an SDK ROOT DIRECTORY (the parent of `node_modules/`), not the
	// package directory or the binary file itself. Required in air-gapped
	// deployments where the CDN is unreachable AND no product config is
	// present; in those environments, set one of these flags or the matching
	// env var, otherwise the corresponding provider will not register.
	const claudeSdkRootIdx = argv.indexOf('--claude-sdk-root');
	otlpLogger.debug(`parseServerOptions(): claudeSdkRootIdx → ${claudeSdkRootIdx}`);
	const claudeSdkRoot = (claudeSdkRootIdx >= 0 ? argv[claudeSdkRootIdx + 1] : process.env[AgentHostClaudeSdkRootEnvVar]) ?? '';
	otlpLogger.debug(`parseServerOptions(): claudeSdkRoot → ${claudeSdkRoot}`);
	const codexSdkRootIdx = argv.indexOf('--codex-sdk-root');
	otlpLogger.debug(`parseServerOptions(): codexSdkRootIdx → ${codexSdkRootIdx}`);
	const codexSdkRoot = (codexSdkRootIdx >= 0 ? argv[codexSdkRootIdx + 1] : process.env[AgentHostCodexAgentSdkRootEnvVar]) ?? '';
	otlpLogger.debug(`parseServerOptions(): codexSdkRoot → ${codexSdkRoot}`);
	const quiet = argv.includes('--quiet');
	otlpLogger.debug(`parseServerOptions(): quiet → ${quiet}`);

	// Connection token
	const withoutConnectionToken = argv.includes('--without-connection-token');
	const connectionTokenIdx = argv.indexOf('--connection-token');
	const connectionTokenFileIdx = argv.indexOf('--connection-token-file');
	const rawToken = connectionTokenIdx >= 0 ? argv[connectionTokenIdx + 1] : undefined;
	const tokenFilePath = connectionTokenFileIdx >= 0 ? argv[connectionTokenFileIdx + 1] : undefined;

	let connectionToken: string | undefined;
	if (withoutConnectionToken) {
		otlpLogger.debug('>>> Entering parseServerOptions()');
		if (rawToken !== undefined || tokenFilePath !== undefined) {
			log('Error: --without-connection-token cannot be used with --connection-token or --connection-token-file');
			process.exit(1);
		}
		otlpLogger.debug('<<< Exiting parseServerOptions()');
		connectionToken = undefined;
	} else if (tokenFilePath !== undefined) {
		if (rawToken !== undefined) {
			log('Error: --connection-token cannot be used with --connection-token-file');
			process.exit(1);
		}
		try {
			connectionToken = fs.readFileSync(tokenFilePath).toString().replace(/\r?\n$/, '');
		} catch {
			log(`Error: Unable to read connection token file at '${tokenFilePath}'`);
			process.exit(1);
		}
		if (!connectionTokenRegex.test(connectionToken!)) {
			log(`Error: The connection token in '${tokenFilePath}' does not adhere to the characters 0-9, a-z, A-Z, _, or -.`);
			process.exit(1);
		}
	} else if (rawToken !== undefined) {
		if (!connectionTokenRegex.test(rawToken)) {
			log(`Error: The connection token '${rawToken}' does not adhere to the characters 0-9, a-z, A-Z, _, or -.`);
			process.exit(1);
		}
		connectionToken = rawToken;
	} else {
		// Default: generate a random token (secure by default)
		connectionToken = generateUuid();
	}

	return { port, host, enableMockAgent, claudeSdkRoot, codexSdkRoot, quiet, connectionToken };
}

// ---- Main -------------------------------------------------------------------

async function main(): Promise<void> {
	const options = parseServerOptions();
	otlpLogger.debug(`main(): options → ${options}`);
	const disposables = new DisposableStore();
	otlpLogger.debug(`main(): disposables → ${disposables}`);
	const errorTelemetry = disposables.add(new MutableDisposable<ErrorTelemetry>());
	otlpLogger.debug(`main(): errorTelemetry → ${errorTelemetry}`);

	// Services
	const productService: IProductService = { _serviceBrand: undefined, ...product };
	const args = parseArgs(process.argv.slice(2), OPTIONS);
	otlpLogger.debug(`main(): args → ${args}`);
	const environmentService = new NativeEnvironmentService(args, productService);
	otlpLogger.debug(`main(): environmentService → ${environmentService}`);

	// Logging — production logging unless --quiet
	let logService: ILogService;
	let loggerService: LoggerService | undefined;
	// Shared by every ProtocolServerHandler this process spawns. Always
	// created (cost is negligible) so that the OTLP logs channel is
	// available even in `--quiet` mode where there is no file logger.
	const otlpLogEmitter = disposables.add(new OtlpLogEmitter());
	otlpLogger.debug(`main(): otlpLogEmitter → ${otlpLogEmitter}`);
	const otlpLogger = disposables.add(new OtlpEmitterLogger(otlpLogEmitter));
	otlpLogger.debug(`main(): otlpLogger → ${otlpLogger}`);

	if (options.quiet) {
		otlpLogger.debug('>>> Entering main()');
		otlpLogger.error('Exception in main()');
		logService = disposables.add(new LogService(otlpLogger));
	} else {
		const services = new ServiceCollection();
		otlpLogger.debug(`main(): services → ${services}`);
		services.set(IProductService, productService);
		services.set(INativeEnvironmentService, environmentService);
		loggerService = new LoggerService(getLogLevel(environmentService), environmentService.logsHome);
		const logger = loggerService.createLogger('agenthost-server', { name: localize('agentHostServer', "Agent Host Server") });
		logService = disposables.add(new LogService(logger, [otlpLogger]));
		otlpLogger.debug(`main(): logger → ${logger}`);
		services.set(ILogService, logService);
		log('Starting standalone agent host server');
	}

	logService.info('[AgentHostServer] Starting standalone agent host server');

	// File service
	const fileService = disposables.add(new FileService(logService));
	otlpLogger.debug(`main(): fileService → ${fileService}`);
	disposables.add(fileService.registerProvider(Schemas.file, disposables.add(new DiskFileSystemProvider(logService))));
	// In-memory filesystem backing transient file-edit previews shown during
	// tool-call confirmations.
	disposables.add(registerPendingEditContentProvider(fileService));

	// Session data service
	const sessionDataService = new SessionDataService(URI.file(environmentService.userDataPath), fileService, logService);
	otlpLogger.debug(`main(): sessionDataService → ${sessionDataService}`);
	const rootConfigResource = joinPath(environmentService.appSettingsHome, 'globalStorage', 'agent-host-config.json');
	otlpLogger.debug(`main(): rootConfigResource → ${rootConfigResource}`);
	const storageResource = joinPath(environmentService.appSettingsHome, 'globalStorage', 'agent-host-storage.json');
	otlpLogger.debug(`main(): storageResource → ${storageResource}`);

	// Build the DI container early so the git service can be created via
	// `createInstance` (it needs IFileService + INativeEnvironmentService).
	// The git service is shared by AgentService (for diff computation +
	// showBlob) and the production agent registration path.
	const diServices = new ServiceCollection();
	otlpLogger.debug(`main(): diServices → ${diServices}`);
	diServices.set(IProductService, productService);
	diServices.set(INativeEnvironmentService, environmentService);
	diServices.set(ILogService, logService);
	diServices.set(IFileService, fileService);
	diServices.set(ISessionDataService, sessionDataService);
	const networkServices = await registerAgentHostNetworkServices(diServices, fileService, environmentService, logService, disposables);
	otlpLogger.debug(`main(): networkServices → ${networkServices}`);
	const proxyResolver = networkServices.proxyResolver;
	otlpLogger.debug(`main(): proxyResolver → ${proxyResolver}`);
	const fetchFn = proxyResolver.fetch.bind(proxyResolver);
	otlpLogger.debug(`main(): fetchFn → ${fetchFn}`);
	const telemetryService = await createAgentHostTelemetryService({ environmentService, productService, fileService, loggerService, logService, disposables, disableTelemetry: options.quiet, fetchFn, requestService: networkServices.requestService });
	otlpLogger.debug(`main(): telemetryService → ${telemetryService}`);
	errorTelemetry.value = new ErrorTelemetry(telemetryService);
	diServices.set(ITelemetryService, telemetryService);
	const instantiationService = new InstantiationService(diServices);
	otlpLogger.debug(`main(): instantiationService → ${instantiationService}`);
	const fileMonitorService = disposables.add(instantiationService.createInstance(AgentHostFileMonitorService));
	otlpLogger.debug(`main(): fileMonitorService → ${fileMonitorService}`);
	diServices.set(IAgentHostFileMonitorService, fileMonitorService);
	diServices.set(IWindowsMxcTerminalSandboxRuntime, instantiationService.createInstance(WindowsMxcTerminalSandboxRuntime));
	diServices.set(ISandboxHelperService, new SandboxHelperService());
	const gitService = instantiationService.createInstance(AgentHostGitService);
	otlpLogger.debug(`main(): gitService → ${gitService}`);
	diServices.set(IAgentHostGitService, gitService);

	// Create the agent service (owns AgentHostStateManager + AgentSideEffects internally)
	const agentService = new AgentService(logService, fileService, sessionDataService, productService, gitService, rootConfigResource, telemetryService, fileMonitorService, undefined, fetchFn, [createCodexProviderConfiguration(environmentService.userHome)], AgentHostLaunchKind.VSCodeCLI, storageResource, undefined, undefined, {
		logsHome: environmentService.logsHome,
		tmpDir: environmentService.tmpDir,
	});
	disposables.add(agentService);
	otlpLogger.debug(`main(): agentService → ${agentService}`);
	diServices.set(IAgentService, agentService);
	diServices.set(IAgentHostStateManager, agentService.stateManager);
	// Narrow host seams providers consume instead of the whole state manager.
	diServices.set(IAgentHostPromptCache, agentService.promptCache);
	diServices.set(IAgentHostSessionTitleSignal, agentService.sessionTitleSignal);
	diServices.set(IAgentHostManagedSettingsService, agentService.managedSettingsService);
	const networkDiagnosticsService = instantiationService.createInstance(NetworkDiagnosticsService);
	otlpLogger.debug(`main(): networkDiagnosticsService → ${networkDiagnosticsService}`);
	diServices.set(INetworkDiagnosticsService, networkDiagnosticsService);
	agentService.setNetworkDiagnosticsService(networkDiagnosticsService);
	diServices.set(IAgentHostStorageService, agentService.storageService);
	diServices.set(IAgentHostCustomizationEnablementService, agentService.customizationEnablementService);
	diServices.set(IAgentHostGitHubEndpointService, agentService.gitHubEndpointService);

	// Register agents
	let sdkDownloadProgress: Event<IAgentSdkDownloadProgress> | undefined;
	if (!options.quiet) {
		// Production agents (require DI)
		const pluginManager = new AgentPluginManager(URI.file(environmentService.userDataPath), fileService, logService);
		otlpLogger.debug(`main(): pluginManager → ${pluginManager}`);
		diServices.set(IAgentPluginManager, pluginManager);
		diServices.set(IDiffComputeService, disposables.add(new NodeWorkerDiffComputeService(logService)));
		const editAttributionService = disposables.add(instantiationService.createInstance(AgentEditAttributionService, undefined, undefined));
		otlpLogger.debug(`main(): editAttributionService → ${editAttributionService}`);
		diServices.set(IAgentEditAttributionService, editAttributionService);
		agentService.setEditAttributionService(editAttributionService);
		diServices.set(IEditSurvivalReporterFactory, instantiationService.createInstance(EditSurvivalReporterFactory));
		diServices.set(IAgentHostTerminalManager, agentService.terminalManager);
		diServices.set(IAgentConfigurationService, agentService.configurationService);
		const editArcReporterService = disposables.add(instantiationService.createInstance(EditArcReporterService, undefined));
		otlpLogger.debug(`main(): editArcReporterService → ${editArcReporterService}`);
		diServices.set(IEditArcReporterService, editArcReporterService);
		diServices.set(IAgentHostCompletions, agentService.completionsService);
		diServices.set(IAgentHostCheckpointService, agentService.checkpointService);
		diServices.set(IAgentHostGitService, gitService);
		// Register `ICopilotApiService` BEFORE `IClaudeProxyService` —
		// the proxy service constructor requires it.
		const copilotApiService = instantiationService.createInstance(CopilotApiService, fetchFn);
		otlpLogger.debug(`main(): copilotApiService → ${copilotApiService}`);
		diServices.set(ICopilotApiService, copilotApiService);
		// Host-owned worktree isolation controller: a single instance drives folder
		// / worktree isolation for every agent, so providers stay unaware of it. It
		// owns its branch-name generator, created from ICopilotApiService.
		const worktreeIsolation = disposables.add(instantiationService.createInstance(WorktreeIsolation, undefined));
		otlpLogger.debug(`main(): worktreeIsolation → ${worktreeIsolation}`);
		diServices.set(IAgentHostWorktreeIsolation, worktreeIsolation);
		agentService.setWorktreeIsolation(worktreeIsolation);
		// CLI flags become env vars BEFORE the downloader is constructed so
		// `isAvailable()` and `loadSdkRoot()` see them as dev overrides.
		if (options.claudeSdkRoot) {
			process.env[AgentHostClaudeSdkRootEnvVar] = options.claudeSdkRoot;
		}
		if (options.codexSdkRoot) {
			process.env[AgentHostCodexAgentSdkRootEnvVar] = options.codexSdkRoot;
		}
		// Register the agent SDK downloader BEFORE any service that injects it.
		const agentSdkDownloader = disposables.add(instantiationService.createInstance(AgentSdkDownloader));
		otlpLogger.debug(`main(): agentSdkDownloader → ${agentSdkDownloader}`);
		diServices.set(IAgentSdkDownloader, agentSdkDownloader);
		sdkDownloadProgress = agentSdkDownloader.onDidDownloadProgress;
		const claudeProxyService = disposables.add(instantiationService.createInstance(ClaudeProxyService));
		diServices.set(IClaudeProxyService, claudeProxyService);
		otlpLogger.debug(`main(): claudeProxyService → ${claudeProxyService}`);
		const claudeAgentSdkService = instantiationService.createInstance(ClaudeAgentSdkService);
		otlpLogger.debug(`main(): claudeAgentSdkService → ${claudeAgentSdkService}`);
		diServices.set(IClaudeAgentSdkService, claudeAgentSdkService);
		const codexProxyService = disposables.add(instantiationService.createInstance(CodexProxyService));
		otlpLogger.debug(`main(): codexProxyService → ${codexProxyService}`);
		diServices.set(ICodexProxyService, codexProxyService);
		const agentHostOTelService = disposables.add(instantiationService.createInstance(AgentHostOTelService, fetchFn));
		otlpLogger.debug(`main(): agentHostOTelService → ${agentHostOTelService}`);
		diServices.set(IAgentHostOTelService, agentHostOTelService);
		// BYOK is unsupported in the remote agent host (no extension host runs
		// next to it to serve the renderer LM API). Inject null implementations
		// to satisfy CopilotAgent / CopilotSessionLauncher DI.
		diServices.set(IByokLmBridgeRegistry, new NullByokLmBridgeRegistry());
		diServices.set(IByokLmProxyService, new NullByokLmProxyService());
		const copilotAgent = disposables.add(instantiationService.createInstance(CopilotAgent));
		otlpLogger.debug(`main(): copilotAgent → ${copilotAgent}`);
		agentService.registerProvider(copilotAgent);
		log('CopilotAgent registered');
		// Claude and Codex providers are gated on two things:
		//  1. The user-facing enable toggle (`chat.agentHost.<x>Agent.enabled`,
		//     forwarded as an env var by the renderer-side starters; the remote
		//     server reads the env directly). Claude defaults to on, Codex
		//     defaults to off.
		//  2. The SDK being reachable. Claude is a devDependency of this repo
		//     so the bare-import path in `ClaudeAgentSdkService._loadSdk`
		//     always succeeds in dev; in built/shipped server installs the
		//     SDK comes from the CLI flag / env var dev override or a
		//     `product.agentSdks.claude` entry. Codex is likewise a
		//     devDependency, so `CodexAgent._resolveSdkRoot` resolves it from
		//     `node_modules` in dev; built/shipped installs use the env-var
		//     override or `product.agentSdks.codex`.
		if (isAgentEnabled(process.env[AgentHostClaudeAgentEnabledEnvVar], true) && (!environmentService.isBuilt || agentSdkDownloader.isAvailable(ClaudeSdkPackage))) {
			const claudeAgent = disposables.add(instantiationService.createInstance(ClaudeAgent));
			otlpLogger.debug(`main(): claudeAgent → ${claudeAgent}`);
			agentService.registerProvider(claudeAgent);
			log('ClaudeAgent registered');
		}
		if (!environmentService.isBuilt || agentSdkDownloader.isAvailable(CodexSdkPackage)) {
			const agentConfigurationService = agentService.configurationService;
			otlpLogger.debug(`main(): agentConfigurationService → ${agentConfigurationService}`);
			let codexRegistered = false;
			otlpLogger.debug(`main(): codexRegistered → ${codexRegistered}`);
			const registerCodexIfEnabled = () => {
				otlpLogger.debug('>>> Entering registerCodexIfEnabled()');
				if (codexRegistered) {
					return;
				}
				const enabledByEnv = isAgentEnabled(process.env[AgentHostCodexAgentEnabledEnvVar], false);
				otlpLogger.debug(`registerCodexIfEnabled(): enabledByEnv → ${enabledByEnv}`);
				const enabledByRootConfig = agentConfigurationService.getRootValue(platformRootSchema, AgentHostCodexEnabledConfigKey) === true;
				otlpLogger.debug(`registerCodexIfEnabled(): enabledByRootConfig → ${enabledByRootConfig}`);
				if (enabledByEnv || enabledByRootConfig) {
					codexRegistered = true;
					const codexAgent = disposables.add(instantiationService.createInstance(CodexAgent));
					agentService.registerProvider(codexAgent);
					otlpLogger.debug(`registerCodexIfEnabled(): codexAgent → ${codexAgent}`);
					log('CodexAgent registered');
				}
				otlpLogger.debug('<<< Exiting registerCodexIfEnabled()');
			};
			registerCodexIfEnabled();
			disposables.add(agentConfigurationService.onDidRootConfigChange(() => registerCodexIfEnabled()));
		}
	}

	// Surface agent-SDK download progress to clients as generic `progress`
	// notifications. The downloader fires process-global frames keyed by package
	// id; the agent service surfaces frames requested by a waiting session or
	// another user-initiated flow, routed through the state manager so both local
	// (IPC) and remote (WebSocket) renderers receive them via the same path as
	// session updates.
	if (sdkDownloadProgress) {
		disposables.add(sdkDownloadProgress(p => agentService.emitDownloadProgress(
			p.packageId,
			p.displayName,
			p.receivedBytes,
			p.totalBytes,
			p.phase === 'completed' || p.phase === 'failed',
			p.explicitlyRequested,
		)));
	}

	if (options.enableMockAgent) {
		// Dynamic import to avoid bundling test code in production
		import('../test/node/mockAgent.js').then(({ ScriptedMockAgent }) => {
			const mockAgent = disposables.add(new ScriptedMockAgent());
			otlpLogger.debug(`main(): mockAgent → ${mockAgent}`);
			agentService.registerProvider(mockAgent);
		}).catch(err => {
			logService.error('[AgentHostServer] Failed to load mock agent', err);
		});
	}

	// Keep every provider's model catalog fresh. Provider-owned refresh
	// triggers (authentication, transport flips, client restarts) are all
	// edge-based, so this periodic tick is the only thing that notices a model
	// added service-side while the host stays up. Owned here, at process
	// lifetime, rather than inside `AgentHostService`: a service that arms a
	// recurring timer in its constructor is one that no faked-timer unit test
	// can ever drain.
	disposables.add(instantiationService.createInstance(AgentModelRefreshScheduler, agentService.agents, agentService.onDidStartTurn, MODEL_REFRESH_INTERVAL_MS));

	// WebSocket server
	const wsServer = disposables.add(await WebSocketProtocolServer.create({
		port: options.port,
		host: options.host,
		connectionTokenValidate: options.connectionToken
			? token => token === options.connectionToken
			: undefined,
	}, logService, { instantiationService, logsHome: environmentService.logsHome }));


	const clientFileSystemProvider = disposables.add(new AgentHostClientFileSystemProvider());
	disposables.add(fileService.registerProvider(AGENT_CLIENT_SCHEME, clientFileSystemProvider));
	const connectionTelemetryTracker = disposables.add(new AgentHostClientConnectionTelemetryTracker());

	// Wire up protocol handler
	disposables.add(instantiationService.createInstance(
		ProtocolServerHandler,
		agentService,
		agentService.stateManager,
		wsServer,
		{
			hostLaunchKind: AgentHostLaunchKind.VSCodeCLI,
			connectionTelemetryTracker,
			defaultDirectory: URI.file(os.homedir()).toString(),
			completionTriggerCharacters: agentService.completionTriggerCharacters,
			terminalCommandPrefix: BANG_COMMAND_PREFIX,
			otlpLogEmitter,
		},
		clientFileSystemProvider,
	));

	// Report ready
	function reportReady(addr: string): void {
		const listeningPort = Number(addr.split(':').pop());
		otlpLogger.debug(`reportReady(addr=${addr}): listeningPort → ${listeningPort}`);
		process.stdout.write(`READY:${listeningPort}\n`);

		const urls = resolveServerUrls(options.host, listeningPort);
		otlpLogger.debug(`reportReady(addr=${addr}): urls → ${urls}`);
		for (const url of urls.local) {
			otlpLogger.debug(`>>> Entering reportReady(addr=${addr})`);
			log(`  Local:   ${url}`);
			otlpLogger.debug(`<<< Exiting reportReady(addr=${addr})`);
			logService.info(`[AgentHostServer] Local:   ${url}`);
		}
		for (const url of urls.network) {
			log(`  Network: ${url}`);
			logService.info(`[AgentHostServer] Network: ${url}`);
		}
		if (urls.network.length === 0 && options.host === undefined) {
			log('  Network: use --host to expose');
			logService.info('[AgentHostServer] Network: use --host to expose');
		}
	}

	const address = wsServer.address;
	if (address) {
		reportReady(address);
	} else {
		const interval = setInterval(() => {
			const addr = wsServer.address;
			if (addr) {
				clearInterval(interval);
				reportReady(addr);
			}
		}, 10);
	}

	// Keep alive until stdin closes or signal
	process.stdin.resume();
	process.stdin.on('end', () => { void shutdown(); });
	process.on('SIGTERM', () => { void shutdown(); });
	process.on('SIGINT', () => { void shutdown(); });

	let shuttingDown = false;
	async function shutdown(): Promise<void> {
		if (shuttingDown) {
			otlpLogger.debug('>>> Entering shutdown()');
			otlpLogger.debug('<<< Exiting shutdown()');
			return;
		}
		shuttingDown = true;
		logService.info('[AgentHostServer] Shutting down...');
		// Close the WebSocket server first so no further actions can be
		// dispatched while we wait for in-flight writes to flush — otherwise
		// a late-arriving action could keep queuing DB writes and either
		// undermine the flush or push us past the timeout.
		wsServer.dispose();
		// Wait for in-flight persistence writes to flush. Without this, a
		// SIGTERM arriving during a session or agent-host storage write can
		// drop the latest decision.
		// Capped so a stuck write cannot hang shutdown indefinitely.
		await raceTimeout(Promise.all([sessionDataService.whenIdle(), agentService.customizationEnablementService.whenIdle()]), 3000, () => {
			logService.warn('[AgentHostServer] Timed out waiting for persistence writes to flush; exiting anyway.');
		});
		disposables.dispose();
		loggerService?.dispose();
		process.exit(0);
	}
}

main();
