consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { combinedDisposable, DisposableMap } from '../../../../base/common/lifecycle.js';
import { basename, isEqual } from '../../../../base/common/resources.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IAgentHostCustomizationService, AbstractAgentHostCustomizationService, type IAgentHostCustomizationTarget } from '../../../../workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { IAgentHostSessionsProvider, isAgentHostProvider } from '../../../common/agentHostSessionsProvider.js';
import { ISessionsProvidersService } from '../../sessions/browser/sessionsProvidersService.js';
import { ISessionsManagementService } from '../../sessions/common/sessionsManagement.js';
import { ISessionsService } from '../../sessions/browser/sessionsService.js';
import { ISessionsProvider } from '../../sessions/common/sessionsProvider.js';
import { AgentCustomization, CustomizationType } from '../../../../platform/agentHost/common/state/sessionState.js';
import { type CustomizationEnablement } from '../../../../platform/agentHost/common/state/protocol/state.js';
import { ISession } from '../../sessions/common/session.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IAgentHostActiveClientService } from '../../../../workbench/contrib/chat/browser/agentSessions/agentHost/agentHostActiveClientService.js';

export class AgentHostCustomizationService extends AbstractAgentHostCustomizationService {
	private readonly _providerListeners = this._register(new DisposableMap<ISessionsProvider>());

	constructor(
		@ISessionsManagementService private readonly _sessionsManagementService: ISessionsManagementService,
		@ISessionsService private readonly _sessionsService: ISessionsService,
		@ISessionsProvidersService private readonly _sessionsProvidersService: ISessionsProvidersService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ILogService logService: ILogService,
		@IAgentHostActiveClientService private readonly _activeClientService: IAgentHostActiveClientService,
	) {
		super(instantiationService, logService);
		this._register(this._sessionsManagementService.onDidChangeSessions(e => {
			for (const session of e.removed) {
				this._disposeMcpDiagnostics(session.resource);
			}
			this._fireCustomAgentsChanged();
			this._fireCustomizationsChanged();
		}));
	}

	private _getSession(sessionResource: URI): ISession | undefined {
		const activeSession = this._sessionsService.activeSession.get();
		consoleObservableLogger.debug(`_getSession(sessionResource=${sessionResource}): activeSession → ${activeSession}`);
		if (activeSession && isEqual(activeSession.resource, sessionResource)) {
			consoleObservableLogger.debug(`>>> Entering _getSession(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting _getSession(sessionResource=${sessionResource})`);
			return activeSession;
		}
		return this._sessionsManagementService.getSession(sessionResource);
	}

	private _getAHSProvider(session: ISession): IAgentHostSessionsProvider | undefined {
		const provider = this._sessionsProvidersService.getProvider(session.providerId);
		consoleObservableLogger.debug(`_getAHSProvider(session=${session}): provider → ${provider}`);
		if (provider && isAgentHostProvider(provider)) {
			consoleObservableLogger.debug(`>>> Entering _getAHSProvider(session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting _getAHSProvider(session=${session})`);
			this._ensureProviderListener(provider);
			return provider;
		}
		return undefined;
	}

	protected _resolveTarget(sessionResource: URI): IAgentHostCustomizationTarget | undefined {
		const session = this._getSession(sessionResource);
		consoleObservableLogger.debug(`_resolveTarget(sessionResource=${sessionResource}): session → ${session}`);
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering _resolveTarget(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _resolveTarget(sessionResource=${sessionResource})`);
			return undefined;
		}
		const provider = this._getAHSProvider(session);
		consoleObservableLogger.debug(`_resolveTarget(sessionResource=${sessionResource}): provider → ${provider}`);
		if (!provider) {
			return undefined;
		}
		return {
			customizations: provider.getCustomizations(session.sessionId),
			workingDirectory: provider.getWorkingDirectory(session.sessionId),
			workingDirectories: provider.getWorkingDirectories(session.sessionId),
			rootConfig: provider.getRootConfig(),
			isBundledMcpServer: (pluginUri, serverName) => this._activeClientService.isBundledMcpServer(pluginUri, serverName),
			authenticate: request => provider.authenticate(request),
			setCustomizationEnablement: (rawId, enablement: readonly CustomizationEnablement[]) => {
				provider.setCustomizationEnablement(session.sessionId, rawId, enablement);
			},
			startMcpServer: rawId => {
				return provider.getMcpServers(session.sessionId).find(server => this._serverIdMatchesRawId(server.id, rawId))?.start() ?? Promise.resolve();
			},
			stopMcpServer: rawId => {
				return provider.getMcpServers(session.sessionId).find(server => this._serverIdMatchesRawId(server.id, rawId))?.stop() ?? Promise.resolve();
			},
			setRootConfigValue: (property, value) => {
				void provider.setRootConfigValue(property, value);
			},
		};
	}

	override getCustomAgents(sessionResource: URI): readonly AgentCustomization[] {
		const session = this._getSession(sessionResource);
		if (session) {
			consoleObservableLogger.debug(`>>> Entering getCustomAgents(sessionResource=${sessionResource})`);
			const provider = this._getAHSProvider(session);
			if (provider) {
				const agents = provider.getCustomAgents(session.sessionId);
				consoleObservableLogger.debug(`getCustomAgents(sessionResource=${sessionResource}): agents → ${agents}`);
				const activeMode = session.mode.get()?.id;
				consoleObservableLogger.debug(`getCustomAgents(sessionResource=${sessionResource}): activeMode → ${activeMode}`);
				return agents.length === 0 && activeMode ? [this._agentFromMode(activeMode)] : agents;
			}
		}
		return [];
	}

	private _ensureProviderListener(provider: IAgentHostSessionsProvider): void {
		if (this._providerListeners.has(provider)) {
			consoleObservableLogger.debug(`>>> Entering _ensureProviderListener(provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting _ensureProviderListener(provider=${provider})`);
			return;
		}

		// Keep both subscriptions alive under one map key so replacing the provider entry disposes both together.
		this._providerListeners.set(provider, combinedDisposable(
			provider.onDidChangeCustomAgents(() => {
				this._fireCustomAgentsChanged();
			}),
			provider.onDidChangeCustomizations(() => {
				this._fireCustomizationsChanged();
			})
		));
	}

	private _serverIdMatchesRawId(serverId: string, rawId: string): boolean {
		consoleObservableLogger.debug(`>>> Entering _serverIdMatchesRawId(serverId=${serverId},rawId=${rawId})`);
		const separator = serverId.indexOf('/');
		consoleObservableLogger.debug(`_serverIdMatchesRawId(serverId=${serverId},rawId=${rawId}): separator → ${separator}`);
		consoleObservableLogger.debug(`<<< Exiting _serverIdMatchesRawId(serverId=${serverId},rawId=${rawId})`);
		return serverId === rawId || (separator >= 0 && serverId.slice(separator + 1) === rawId);
	}

	private _agentFromMode(uri: string): AgentCustomization {
		consoleObservableLogger.debug(`>>> Entering _agentFromMode(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting _agentFromMode(uri=${uri})`);
		return {
			id: uri,
			uri,
			name: agentNameFromUri(uri),
			type: CustomizationType.Agent,
		};
	}
}

function agentNameFromUri(uri: string): string {
	try {
		let name = basename(URI.parse(uri));
		consoleObservableLogger.debug(`agentNameFromUri(uri=${uri}): name → ${name}`);
		for (const suffix of ['.agent.md', '.md']) {
			consoleObservableLogger.debug(`>>> Entering agentNameFromUri(uri=${uri})`);
			if (name.endsWith(suffix)) {
				name = name.substring(0, name.length - suffix.length);
				break;
			consoleObservableLogger.error(`Exception in agentNameFromUri(uri=${uri}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting agentNameFromUri(uri=${uri})`);
			}
		}
		return name || uri;
	} catch {
		return uri;
	}
}

registerSingleton(IAgentHostCustomizationService, AgentHostCustomizationService, InstantiationType.Delayed);
