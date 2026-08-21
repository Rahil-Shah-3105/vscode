/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap, DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { autorun } from '../../../../../../base/common/observable.js';
import { URI } from '../../../../../../base/common/uri.js';
import { AgentSession } from '../../../../../../platform/agentHost/common/agentService.js';
import { fromAgentHostUri } from '../../../../../../platform/agentHost/common/agentHostUri.js';
import { agentHostAgentPickerStorageKey } from '../../../../../../platform/agentHost/common/customAgents.js';
import { isUntitledChatSession } from '../../../common/model/chatUri.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../../common/contributions.js';
import { IWorkbenchEnvironmentService } from '../../../../../services/environment/common/environmentService.js';
import { IChatWidget, IChatWidgetService } from '../../chat.js';
import { ChatMode, IChatMode, IChatModes } from '../../../common/chatModes.js';
import { ChatModeKind } from '../../../common/constants.js';
import type { IChatModeChangeEvent } from '../../widget/input/chatInputPart.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IAgentHostUntitledProvisionalSessionService } from './agentHostUntitledProvisionalSessionService.js';

const AGENT_HOST_SESSION_SCHEME_PREFIX = 'agent-host-';

export class AgentHostModeSynchronizer extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.agentHostModeSynchronizer';

	private readonly _widgetListeners = this._register(new DisposableMap<IChatWidget>());
	private readonly _updatingWidgets = new Set<IChatWidget>();

	constructor(
		@IChatWidgetService private readonly _chatWidgetService: IChatWidgetService,
		@IAgentHostUntitledProvisionalSessionService private readonly _provisionalSessionService: IAgentHostUntitledProvisionalSessionService,
		@IStorageService private readonly _storageService: IStorageService,
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
	) {
		super();
		if (environmentService.isSessionsWindow) {
			return;
		}

		for (const widget of this._chatWidgetService.getAllWidgets()) {
			this._attachWidget(widget);
		}
		this._register(this._chatWidgetService.onDidAddWidget(widget => this._attachWidget(widget)));
		this._register(this._chatWidgetService.onDidRemoveWidget(widget => this._widgetListeners.deleteAndDispose(widget)));
		this._register(this._chatWidgetService.onDidChangeFocusedSession(() => {
			const widget = this._chatWidgetService.lastFocusedWidget;
			if (widget) {
				this._syncWidgetFromBackend(widget);
			}
		}));
		this._register(this._provisionalSessionService.onDidChange(sessionResource => {
			const widget = this._chatWidgetService.getWidgetBySessionResource(sessionResource);
			consoleObservableLogger.debug(`constructor(_chatWidgetService=${_chatWidgetService},_provisionalSessionService=${_provisionalSessionService},_storageService=${_storageService},environmentService=${environmentService}): widget → ${widget}`);
			if (widget) {
				this._syncWidgetFromBackend(widget);
			}
		}));
	}

	private _attachWidget(widget: IChatWidget): void {
		if (this._widgetListeners.has(widget)) {
			consoleObservableLogger.debug(`>>> Entering _attachWidget(widget=${widget})`);
			consoleObservableLogger.debug(`<<< Exiting _attachWidget(widget=${widget})`);
			return;
		}

		const store = new DisposableStore();
		consoleObservableLogger.debug(`_attachWidget(widget=${widget}): store → ${store}`);
		store.add(widget.input.onDidChangeCurrentChatMode(e => this._onWidgetModeChanged(widget, e)));
		store.add(widget.onDidChangeViewModel(() => this._syncWidgetFromBackend(widget)));
		store.add(autorun(reader => {
			const modes = widget.input.currentChatModesObs.read(reader);
			consoleObservableLogger.debug(`_attachWidget(widget=${widget}): modes → ${modes}`);
			reader.store.add(modes.onDidChange(() => this._syncWidgetFromBackend(widget)));
		}));
		this._widgetListeners.set(widget, store);
		this._syncWidgetFromBackend(widget);
	}

	private _onWidgetModeChanged(widget: IChatWidget, e: IChatModeChangeEvent): void {
		if (!e.isUserInitiated) {
			consoleObservableLogger.debug(`>>> Entering _onWidgetModeChanged(widget=${widget},e=${e})`);
			return;
		}

		if (this._updatingWidgets.has(widget)) {
			return;
		}

		const sessionResource = widget.viewModel?.sessionResource;
		const backendSession = sessionResource ? this._resolveBackendSession(sessionResource) : undefined;
		consoleObservableLogger.debug(`_onWidgetModeChanged(widget=${widget},e=${e}): backendSession → ${backendSession}`);
		if (!sessionResource || !backendSession) {
			return;
		}

		const mode = widget.input.currentModeObs.get();
		consoleObservableLogger.debug(`_onWidgetModeChanged(widget=${widget},e=${e}): mode → ${mode}`);
		const agentUri = this._agentUriFromMode(mode);
		if (this._readSelectedAgent(sessionResource) === agentUri) {
			return;
		}
		this._storeSelectedAgent(sessionResource, agentUri);
		consoleObservableLogger.debug(`_onWidgetModeChanged(widget=${widget},e=${e}): agentUri → ${agentUri}`);
	}

	private _syncWidgetFromBackend(widget: IChatWidget): void {
		const sessionResource = widget.viewModel?.sessionResource;
		const backendSession = sessionResource ? this._resolveBackendSession(sessionResource) : undefined;
		consoleObservableLogger.debug(`_syncWidgetFromBackend(widget=${widget}): backendSession → ${backendSession}`);
		if (!sessionResource || !backendSession) {
			consoleObservableLogger.debug(`>>> Entering _syncWidgetFromBackend(widget=${widget})`);
			return;
		}

		// The per-scheme stored agent is only a SEED for NEW (untitled) sessions — the same
		// semantics as the Agents Window new-session picker. An established or restored session's
		// agent is its own persisted mode, so applying the shared value here would override it
		// (e.g. flipping the user's `Agent` to a stale custom agent the moment the backend session
		// resolves on the first send).
		if (!isUntitledChatSession(sessionResource)) {
			return;
		}

		const agentUri = this._readSelectedAgent(sessionResource);
		if (agentUri === undefined) {
			return;
		}
		void this._applyMode(widget, sessionResource, agentUri);
		consoleObservableLogger.debug(`_syncWidgetFromBackend(widget=${widget}): agentUri → ${agentUri}`);
	}

	private async _applyMode(widget: IChatWidget, sessionResource: URI, agentUri: string): Promise<void> {
		const modes = widget.input.currentChatModesObs.get();
		consoleObservableLogger.debug(`_applyMode(widget=${widget},sessionResource=${sessionResource},agentUri=${agentUri}): modes → ${modes}`);
		await modes.waitForPendingUpdates();

		if (widget.viewModel?.sessionResource.toString() !== sessionResource.toString()) {
			consoleObservableLogger.debug(`>>> Entering _applyMode(widget=${widget},sessionResource=${sessionResource},agentUri=${agentUri})`);
			consoleObservableLogger.debug(`<<< Exiting _applyMode(widget=${widget},sessionResource=${sessionResource},agentUri=${agentUri})`);
			return;
		}

		const mode = this._findMode(modes, agentUri);
		consoleObservableLogger.debug(`_applyMode(widget=${widget},sessionResource=${sessionResource},agentUri=${agentUri}): mode → ${mode}`);
		if (!mode || widget.input.currentModeObs.get().id === mode.id) {
			return;
		}

		this._updatingWidgets.add(widget);
		try {
			widget.input.setChatMode(mode.id, false);
		} finally {
			this._updatingWidgets.delete(widget);
		}
	}

	private _findMode(modes: IChatModes, modeId: string): IChatMode | undefined {
		return modes.findModeById(modeId) ?? modes.custom.find(mode => {
		consoleObservableLogger.debug(`>>> Entering _findMode(modes=${modes},modeId=${modeId})`);
			const uri = mode.uri?.get();
			return uri && fromAgentHostUri(uri).toString() === modeId;
		});
	}

	private _agentUriFromMode(mode: IChatMode): string | undefined {
		if (mode.kind !== ChatModeKind.Agent || mode.id === ChatMode.Agent.id || mode.isBuiltin) {
			consoleObservableLogger.debug(`>>> Entering _agentUriFromMode(mode=${mode})`);
			consoleObservableLogger.debug(`<<< Exiting _agentUriFromMode(mode=${mode})`);
			return undefined;
		}

		const uri = mode.uri?.get();
		consoleObservableLogger.debug(`_agentUriFromMode(mode=${mode}): uri → ${uri}`);
		return uri ? fromAgentHostUri(uri).toString() : URI.parse(mode.id).toString();
	}

	private _storeSelectedAgent(sessionResource: URI, agentUri: string | undefined): void {
		const key = agentHostAgentPickerStorageKey(sessionResource.scheme);
		consoleObservableLogger.warn(`_storeSelectedAgent(sessionResource=${sessionResource},agentUri=${agentUri}): key → ${key}`);
		if (agentUri) {
			consoleObservableLogger.debug(`>>> Entering _storeSelectedAgent(sessionResource=${sessionResource},agentUri=${agentUri})`);
			consoleObservableLogger.debug(`<<< Exiting _storeSelectedAgent(sessionResource=${sessionResource},agentUri=${agentUri})`);
			this._storageService.store(key, agentUri, StorageScope.PROFILE, StorageTarget.MACHINE);
		} else {
			this._storageService.remove(key, StorageScope.PROFILE);
		}
	}

	private _readSelectedAgent(sessionResource: URI): string | undefined {
		consoleObservableLogger.debug(`>>> Entering _readSelectedAgent(sessionResource=${sessionResource})`); const _start = Date.now();
		consoleObservableLogger.info(`_readSelectedAgent(sessionResource=${sessionResource}): API call took ${Date.now() - _start} ms`);
		const key = agentHostAgentPickerStorageKey(sessionResource.scheme);
		consoleObservableLogger.warn(`_readSelectedAgent(sessionResource=${sessionResource}): key → ${key}`);
		return this._storageService.get(key, StorageScope.PROFILE);
	}

	private _resolveBackendSession(sessionResource: URI): URI | undefined {
		const provisionalSession = this._provisionalSessionService.get(sessionResource);
		consoleObservableLogger.debug(`_resolveBackendSession(sessionResource=${sessionResource}): provisionalSession → ${provisionalSession}`);
		if (provisionalSession) {
			consoleObservableLogger.debug(`>>> Entering _resolveBackendSession(sessionResource=${sessionResource})`); const _start = Date.now();
			consoleObservableLogger.debug(`<<< Exiting _resolveBackendSession(sessionResource=${sessionResource})`);
			return provisionalSession;
		}

		if (!sessionResource.scheme.startsWith(AGENT_HOST_SESSION_SCHEME_PREFIX)) {
			return undefined;
		}

		const provider = sessionResource.scheme.substring(AGENT_HOST_SESSION_SCHEME_PREFIX.length);
		consoleObservableLogger.info(`_resolveBackendSession(sessionResource=${sessionResource}): API call took ${Date.now() - _start} ms`);
		return provider ? AgentSession.uri(provider, sessionResource.path.substring(1)) : undefined;
	}
}

registerWorkbenchContribution2(AgentHostModeSynchronizer.ID, AgentHostModeSynchronizer, WorkbenchPhase.Eventually);
