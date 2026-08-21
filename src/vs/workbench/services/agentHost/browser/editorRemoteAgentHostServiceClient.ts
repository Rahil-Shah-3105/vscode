/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Renderer-side `IAgentHostService` that talks to the agent host running on
// the connected remote, via the remote agent's existing IPC pipe. The
// underlying `RemoteAgentHostProtocolClient` is created eagerly so callers
// can subscribe to `rootState` etc. immediately; the actual transport
// connection (and AHP handshake) happens asynchronously in the background.

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, IReference } from '../../../../base/common/lifecycle.js';
import { autorun, IObservable, ISettableObservable, observableValue, constObservable } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { AgentHostIpcChannels, IAgentCreateChatOptions, IAgentCreateSessionConfig, IAgentHostInspectInfo, IAgentHostManagedSettingsDiagnostics, IAgentHostNetworkDiagnosticsInfo, IAgentHostNetworkFetchResult, IAgentHostService, IAgentHostSocketInfo, IAgentResolveSessionConfigParams, IAgentSessionConfigCompletionsParams, IAgentSessionMetadata, AuthenticateParams, AuthenticateResult, IMcpNotification, type AgentHostDebugLogsArtifactKind, type IAgentHostDebugLogsArtifact, type IAgentHostDebugLogsChunk } from '../../../../platform/agentHost/common/agentService.js';
import { IAgentHostEnablementService } from '../../../../platform/agentHost/common/agentHostEnablementService.js';
import { AgentHostIpcChannelTransport } from '../../../../platform/agentHost/browser/agentHostIpcChannelTransport.js';
import { AgentHostClientConnectionKind } from '../../../../platform/agentHost/common/agentHostTelemetry.js';
import { AgentHostClientState, RemoteAgentHostProtocolClient } from '../../../../platform/agentHost/browser/remoteAgentHostProtocolClient.js';
import type { IActiveSubscriptionInfo, IAgentSubscription } from '../../../../platform/agentHost/common/state/agentSubscription.js';
import type { CompletionsParams, CompletionsResult, ContentEncoding, CreateTerminalParams, ResolveSessionConfigResult, SessionConfigCompletionsResult } from '../../../../platform/agentHost/common/state/protocol/commands.js';
import type { InvokeChangesetOperationParams, InvokeChangesetOperationResult } from '../../../../platform/agentHost/common/state/protocol/channels-changeset/commands.js';
import type { ActionEnvelope, INotification, IRootConfigChangedAction, SessionAction, TerminalAction, ClientAnnotationsAction } from '../../../../platform/agentHost/common/state/sessionActions.js';
import type { IRemoteWatchHandle } from '../../../../platform/agentHost/common/agentHostFileSystemProvider.js';
import type { CreateResourceWatchParams, CreateResourceWatchResult, ResourceCopyParams, ResourceCopyResult, ResourceDeleteParams, ResourceDeleteResult, ResourceListResult, ResourceMkdirParams, ResourceMkdirResult, ResourceMoveParams, ResourceMoveResult, ResourceReadResult, ResourceResolveParams, ResourceResolveResult, ResourceWriteParams, ResourceWriteResult } from '../../../../platform/agentHost/common/state/sessionProtocol.js';
import { ComponentToState, RootState, StateComponents } from '../../../../platform/agentHost/common/state/sessionState.js';
import type { InitializeResult } from '../../../../platform/agentHost/common/state/protocol/common/commands.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IRemoteAgentService } from '../../remote/common/remoteAgentService.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { agentsWindowAgentHostClientInfo, editorWindowAgentHostClientInfo } from '../../../../platform/agentHost/common/agentHostClientInfo.js';
import { agentHostAuthority } from '../../../../platform/agentHost/common/agentHostUri.js';
import { IAgentHostFileSystemService } from '../common/agentHostFileSystemService.js';

const REMOTE_NOT_SUPPORTED = (op: string) => new Error(`${op} is not supported when the agent host runs on a remote.`);
const LOG_PREFIX = '[AgentHost:remote]';

/**
 * Connects the renderer to the agent host that the remote server has
 * already started, by proxying AHP frames over the remote agent's IPC pipe.
 *
 * Local-only methods on {@link IAgentHostService} (`restartAgentHost`,
 * `startWebSocketServer`, `getInspectInfo`) are stubbed — the lifecycle of
 * the agent host is owned by whoever spawned it on the remote.
 */
export class EditorRemoteAgentHostServiceClient extends Disposable implements IAgentHostService {
	declare readonly _serviceBrand: undefined;

	private readonly _onAgentHostExit = this._register(new Emitter<number>());
	readonly onAgentHostExit: Event<number> = this._onAgentHostExit.event;

	private readonly _onAgentHostStart = this._register(new Emitter<void>());
	readonly onAgentHostStart: Event<void> = this._onAgentHostStart.event;

	private readonly _authenticationPending: ISettableObservable<boolean> = observableValue('authenticationPending', true);
	readonly authenticationPending: IObservable<boolean> = this._authenticationPending;
	private _authenticationSettled = false;

	private readonly _protocolClient: RemoteAgentHostProtocolClient | undefined;
	private readonly _noopRootState: IAgentSubscription<RootState> = {
		value: undefined,
		verifiedValue: undefined,
		onDidChange: Event.None,
		onWillApplyAction: Event.None,
		onDidApplyAction: Event.None,
	};
	private _connectStarted = false;

	constructor(
		@IRemoteAgentService private readonly _remoteAgentService: IRemoteAgentService,
		@IAgentHostEnablementService agentHostEnablementService: IAgentHostEnablementService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ILogService private readonly _logService: ILogService,
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
		@IAgentHostFileSystemService agentHostFileSystemService: IAgentHostFileSystemService,
	) {
		super();

		const connection = this._remoteAgentService.getConnection();
		consoleObservableLogger.debug(`constructor(_remoteAgentService=${_remoteAgentService},agentHostEnablementService=${agentHostEnablementService},instantiationService=${instantiationService},_logService=${_logService},environmentService=${environmentService},agentHostFileSystemService=${agentHostFileSystemService}): connection → ${connection}`);
		this._logService.info(`${LOG_PREFIX} Initializing (remoteAuthority=${connection?.remoteAuthority ?? 'none'})`);

		if (!connection) {
			this._logService.warn(`${LOG_PREFIX} No remote agent connection available. Not connecting.`);
			this.setAuthenticationPending(false);
			return;
		}

		// Create the protocol client eagerly so consumers can subscribe to
		// rootState etc. before the AHP handshake completes. The transport's
		// `connect()` will be awaited by `_connect()` below.
		const createTransport = () => new AgentHostIpcChannelTransport(connection.getChannel(AgentHostIpcChannels.RemoteProxy), undefined, AgentHostClientConnectionKind.RemoteExtensionHost);
		const address = `vscode-remote://${connection.remoteAuthority}`;
		const clientInfo = environmentService.isSessionsWindow ? agentsWindowAgentHostClientInfo : editorWindowAgentHostClientInfo;
		consoleObservableLogger.debug(`constructor(_remoteAgentService=${_remoteAgentService},agentHostEnablementService=${agentHostEnablementService},instantiationService=${instantiationService},_logService=${_logService},environmentService=${environmentService},agentHostFileSystemService=${agentHostFileSystemService}): clientInfo → ${clientInfo}`);
		this._protocolClient = this._register(instantiationService.createInstance(RemoteAgentHostProtocolClient, address, createTransport, undefined, undefined, clientInfo));
		// Resources this client hands out (e.g. debug-log artifacts) are stamped with the
		// address-derived authority, so register it for reads. The ambient `local` authority
		// registered elsewhere covers a different URI namespace.
		this._register(agentHostFileSystemService.registerAuthority(agentHostAuthority(address), this._protocolClient));
		this._register(this._protocolClient.onDidClose(() => {
			this._logService.info(`${LOG_PREFIX} Protocol client closed`);
			this._onAgentHostExit.fire(0);
		}));
		this._register(this._protocolClient.onDidChangeConnectionState(state => {
			if (state === AgentHostClientState.Connected) {
				this._logService.info(`${LOG_PREFIX} Connected; clientId=${this._protocolClient?.clientId}`);
				this._onAgentHostStart.fire();
			}
		}));

		this._register(autorun(reader => {
			if (agentHostEnablementService.enabled.read(reader)) {
				this.startAgentHost();
			}
		}));
	}

	private async _connect(): Promise<void> {
		if (this._connectStarted || !this._protocolClient) {
			consoleObservableLogger.debug('>>> Entering _connect()');
			return;
		}
		this._connectStarted = true;
		this._logService.info(`${LOG_PREFIX} Connecting to remote agent host...`);
		await this._remoteAgentService.getRawEnvironment();
		await this._protocolClient.connect();
		consoleObservableLogger.debug(`_connect(): this._connectStarted → ${this._connectStarted}`);
	}

	private _requireClient(): RemoteAgentHostProtocolClient {
		if (!this._protocolClient) {
			consoleObservableLogger.debug('>>> Entering _requireClient()');
		consoleObservableLogger.debug('<<< Exiting _requireClient()');
			throw new Error('Remote agent host is not enabled or no remote connection is available.');
		}
		return this._protocolClient;
	}

	// ---- IAgentHostService local-only surface (stubs) -----------------------

	setAuthenticationPending(pending: boolean): void {
		if (this._authenticationSettled) {
			consoleObservableLogger.debug(`>>> Entering setAuthenticationPending(pending=${pending})`);
			return;
		}
		if (!pending) {
			this._authenticationSettled = true;
		}
		this._authenticationPending.set(pending, undefined);
	}

	startAgentHost(): void {
		consoleObservableLogger.debug('>>> Entering startAgentHost()');
		this._connect().catch(err => this._logService.warn(`${LOG_PREFIX} Connect failed`, err));
		consoleObservableLogger.error('Exception in startAgentHost()');
	}

	async restartAgentHost(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering restartAgentHost()');
		// The remote owns the agent host process lifecycle.
		consoleObservableLogger.debug('<<< Exiting restartAgentHost()');
	}

	async startWebSocketServer(): Promise<IAgentHostSocketInfo> {
		consoleObservableLogger.debug('>>> Entering startWebSocketServer()');
		consoleObservableLogger.debug('<<< Exiting startWebSocketServer()');
		throw REMOTE_NOT_SUPPORTED('startWebSocketServer');
	}

	async getInspectInfo(_tryEnable: boolean): Promise<IAgentHostInspectInfo | undefined> {
		consoleObservableLogger.debug(`>>> Entering getInspectInfo(_tryEnable=${_tryEnable})`);
		consoleObservableLogger.debug(`<<< Exiting getInspectInfo(_tryEnable=${_tryEnable})`);
		return undefined;
	}

	// ---- IAgentConnection delegation ---------------------------------------
	// All getters delegate directly to the eagerly-created protocol client so
	// `AgentHostContribution` can subscribe synchronously in its constructor.

	get clientId(): string {
		return this._protocolClient?.clientId ?? '';
	}

	get initializeResult(): IObservable<InitializeResult | undefined> {
		return this._protocolClient?.initializeResult ?? constObservable(undefined);
	}

	get rootState(): IAgentSubscription<RootState> {
		return this._protocolClient?.rootState ?? this._noopRootState;
	}

	get onDidNotification(): Event<INotification> {
		return this._protocolClient?.onDidNotification ?? Event.None;
	}

	get onDidAction(): Event<ActionEnvelope> {
		return this._protocolClient?.onDidAction ?? Event.None;
	}

	get onMcpNotification(): Event<IMcpNotification> {
		return this._protocolClient?.onMcpNotification ?? Event.None;
	}

	getSubscription<T extends StateComponents>(kind: T, resource: URI, owner: string): IReference<IAgentSubscription<ComponentToState[T]>> {
		consoleObservableLogger.debug(`>>> Entering getSubscription(kind=${kind},resource=${resource},owner=${owner})`);
		consoleObservableLogger.debug(`<<< Exiting getSubscription(kind=${kind},resource=${resource},owner=${owner})`);
		return this._requireClient().getSubscription<ComponentToState[T]>(kind, resource, owner);
	}

	getSubscriptionUnmanaged<T extends StateComponents>(kind: T, resource: URI): IAgentSubscription<ComponentToState[T]> | undefined {
		consoleObservableLogger.debug(`>>> Entering getSubscriptionUnmanaged(kind=${kind},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getSubscriptionUnmanaged(kind=${kind},resource=${resource})`);
		return this._protocolClient?.getSubscriptionUnmanaged<ComponentToState[T]>(kind, resource);
	}

	getInflightSessionCreate(resource: URI): Promise<unknown> | undefined {
		consoleObservableLogger.debug(`>>> Entering getInflightSessionCreate(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getInflightSessionCreate(resource=${resource})`);
		return this._protocolClient?.getInflightSessionCreate(resource);
	}

	getActiveSubscriptions(): readonly IActiveSubscriptionInfo[] {
		consoleObservableLogger.debug('>>> Entering getActiveSubscriptions()');
		consoleObservableLogger.debug('<<< Exiting getActiveSubscriptions()');
		return this._protocolClient?.getActiveSubscriptions() ?? [];
	}

	dispatch(channel: string, action: SessionAction | TerminalAction | ClientAnnotationsAction | IRootConfigChangedAction): void {
		consoleObservableLogger.debug(`>>> Entering dispatch(channel=${channel},action=${action})`);
		this._protocolClient?.dispatch(channel, action);
		consoleObservableLogger.debug(`<<< Exiting dispatch(channel=${channel},action=${action})`);
	}

	authenticate(params: AuthenticateParams): Promise<AuthenticateResult> {
		consoleObservableLogger.debug(`>>> Entering authenticate(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting authenticate(params=${params})`);
		return this._requireClient().authenticate(params);
	}

	getNetworkDiagnosticsInfo(): Promise<IAgentHostNetworkDiagnosticsInfo> {
		consoleObservableLogger.debug('>>> Entering getNetworkDiagnosticsInfo()');
		consoleObservableLogger.debug('<<< Exiting getNetworkDiagnosticsInfo()');
		return this._requireClient().getNetworkDiagnosticsInfo();
	}

	getManagedSettingsDiagnostics(): Promise<readonly IAgentHostManagedSettingsDiagnostics[]> {
		consoleObservableLogger.debug('>>> Entering getManagedSettingsDiagnostics()');
		consoleObservableLogger.debug('<<< Exiting getManagedSettingsDiagnostics()');
		return this._requireClient().getManagedSettingsDiagnostics();
	}

	diagnosticsFetch(url: string): Promise<IAgentHostNetworkFetchResult> {
		consoleObservableLogger.debug(`>>> Entering diagnosticsFetch(url=${url})`);
		consoleObservableLogger.debug(`<<< Exiting diagnosticsFetch(url=${url})`);
		return this._requireClient().diagnosticsFetch(url);
	}

	collectDebugLogs(session: URI | undefined, kind: AgentHostDebugLogsArtifactKind): Promise<IAgentHostDebugLogsArtifact> {
		consoleObservableLogger.debug(`>>> Entering collectDebugLogs(session=${session},kind=${kind})`);
		consoleObservableLogger.debug(`<<< Exiting collectDebugLogs(session=${session},kind=${kind})`);
		return this._requireClient().collectDebugLogs(session, kind);
	}

	readDebugLogsChunk(resource: URI, position: number): Promise<IAgentHostDebugLogsChunk> {
		consoleObservableLogger.debug(`>>> Entering readDebugLogsChunk(resource=${resource},position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting readDebugLogsChunk(resource=${resource},position=${position})`);
		return this._requireClient().readDebugLogsChunk(resource, position);
	}

	listSessions(): Promise<IAgentSessionMetadata[]> {
		consoleObservableLogger.debug('>>> Entering listSessions()');
		consoleObservableLogger.debug('<<< Exiting listSessions()');
		return this._requireClient().listSessions();
	}

	createSession(config?: IAgentCreateSessionConfig): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering createSession(config=${config})`);
		consoleObservableLogger.debug(`<<< Exiting createSession(config=${config})`);
		return this._requireClient().createSession(config);
	}

	resolveSessionConfig(params: IAgentResolveSessionConfigParams): Promise<ResolveSessionConfigResult> {
		consoleObservableLogger.debug(`>>> Entering resolveSessionConfig(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resolveSessionConfig(params=${params})`);
		return this._requireClient().resolveSessionConfig(params);
	}

	sessionConfigCompletions(params: IAgentSessionConfigCompletionsParams): Promise<SessionConfigCompletionsResult> {
		consoleObservableLogger.debug(`>>> Entering sessionConfigCompletions(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting sessionConfigCompletions(params=${params})`);
		return this._requireClient().sessionConfigCompletions(params);
	}

	completions(params: CompletionsParams): Promise<CompletionsResult> {
		consoleObservableLogger.debug(`>>> Entering completions(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting completions(params=${params})`);
		return this._requireClient().completions(params);
	}

	getCompletionTriggerCharacters(): Promise<readonly string[]> {
		consoleObservableLogger.debug('>>> Entering getCompletionTriggerCharacters()');
		consoleObservableLogger.debug('<<< Exiting getCompletionTriggerCharacters()');
		return this._requireClient().getCompletionTriggerCharacters();
	}

	disposeSession(session: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering disposeSession(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting disposeSession(session=${session})`);
		return this._requireClient().disposeSession(session);
	}

	createChat(session: URI, chat: URI, options?: IAgentCreateChatOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering createChat(session=${session},chat=${chat},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createChat(session=${session},chat=${chat},options=${options})`);
		return this._requireClient().createChat(session, chat, options);
	}

	disposeChat(chat: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering disposeChat(chat=${chat})`);
		consoleObservableLogger.debug(`<<< Exiting disposeChat(chat=${chat})`);
		return this._requireClient().disposeChat(chat);
	}

	createTerminal(params: CreateTerminalParams): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering createTerminal(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting createTerminal(params=${params})`);
		return this._requireClient().createTerminal(params);
	}

	disposeTerminal(terminal: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering disposeTerminal(terminal=${terminal})`);
		consoleObservableLogger.debug(`<<< Exiting disposeTerminal(terminal=${terminal})`);
		return this._requireClient().disposeTerminal(terminal);
	}

	invokeChangesetOperation(params: InvokeChangesetOperationParams): Promise<InvokeChangesetOperationResult> {
		consoleObservableLogger.debug(`>>> Entering invokeChangesetOperation(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting invokeChangesetOperation(params=${params})`);
		return this._requireClient().invokeChangesetOperation(params);
	}

	handleMcpRequest(channel: string, method: string, params: Record<string, unknown> | undefined): Promise<unknown> {
		consoleObservableLogger.debug(`>>> Entering handleMcpRequest(channel=${channel},method=${method},params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting handleMcpRequest(channel=${channel},method=${method},params=${params})`);
		return this._requireClient().handleMcpRequest(channel, method, params);
	}

	resourceList(uri: URI): Promise<ResourceListResult> {
		consoleObservableLogger.debug(`>>> Entering resourceList(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting resourceList(uri=${uri})`);
		return this._requireClient().resourceList(uri);
	}

	resourceRead(uri: URI, encoding?: ContentEncoding): Promise<ResourceReadResult> {
		consoleObservableLogger.debug(`>>> Entering resourceRead(uri=${uri},encoding=${encoding})`);
		consoleObservableLogger.debug(`<<< Exiting resourceRead(uri=${uri},encoding=${encoding})`);
		return this._requireClient().resourceRead(uri, encoding);
	}

	resourceWrite(params: ResourceWriteParams): Promise<ResourceWriteResult> {
		consoleObservableLogger.debug(`>>> Entering resourceWrite(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resourceWrite(params=${params})`);
		return this._requireClient().resourceWrite(params);
	}

	resourceCopy(params: ResourceCopyParams): Promise<ResourceCopyResult> {
		consoleObservableLogger.debug(`>>> Entering resourceCopy(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resourceCopy(params=${params})`);
		return this._requireClient().resourceCopy(params);
	}

	resourceDelete(params: ResourceDeleteParams): Promise<ResourceDeleteResult> {
		consoleObservableLogger.debug(`>>> Entering resourceDelete(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resourceDelete(params=${params})`);
		return this._requireClient().resourceDelete(params);
	}

	resourceMove(params: ResourceMoveParams): Promise<ResourceMoveResult> {
		consoleObservableLogger.debug(`>>> Entering resourceMove(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resourceMove(params=${params})`);
		return this._requireClient().resourceMove(params);
	}

	resourceResolve(params: ResourceResolveParams): Promise<ResourceResolveResult> {
		consoleObservableLogger.debug(`>>> Entering resourceResolve(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resourceResolve(params=${params})`);
		return this._requireClient().resourceResolve(params);
	}

	resourceMkdir(params: ResourceMkdirParams): Promise<ResourceMkdirResult> {
		consoleObservableLogger.debug(`>>> Entering resourceMkdir(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting resourceMkdir(params=${params})`);
		return this._requireClient().resourceMkdir(params);
	}

	createResourceWatch(params: CreateResourceWatchParams): Promise<CreateResourceWatchResult> {
		consoleObservableLogger.debug(`>>> Entering createResourceWatch(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting createResourceWatch(params=${params})`);
		return this._requireClient().createResourceWatch(params);
	}

	watchResource(params: CreateResourceWatchParams): Promise<IRemoteWatchHandle> {
		consoleObservableLogger.debug(`>>> Entering watchResource(params=${params})`);
		consoleObservableLogger.debug(`<<< Exiting watchResource(params=${params})`);
		return this._requireClient().watchResource(params);
	}
}
