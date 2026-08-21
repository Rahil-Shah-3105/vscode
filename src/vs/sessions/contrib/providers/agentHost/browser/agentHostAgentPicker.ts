/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BaseActionViewItem, IActionViewItemOptions } from '../../../../../base/browser/ui/actionbar/actionViewItems.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { autorun } from '../../../../../base/common/observable.js';
import * as nls from '../../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IActionViewItemService } from '../../../../../platform/actions/browser/actionViewItemService.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { agentHostAgentPickerStorageKey, resolveAgentHostAgent } from '../../../../../platform/agentHost/common/customAgents.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../../workbench/common/contributions.js';
import { IChatWidgetService } from '../../../../../workbench/contrib/chat/browser/chat.js';
import { ChatContextKeyExprs, ChatContextKeys } from '../../../../../workbench/contrib/chat/common/actions/chatContextKeys.js';
import { ChatMode, IChatMode } from '../../../../../workbench/contrib/chat/common/chatModes.js';
import { IChatService } from '../../../../../workbench/contrib/chat/common/chatService/chatService.js';
import { logChangesToStateModel } from '../../../../../workbench/contrib/chat/common/model/chatModel.js';
import { ChatModeKind } from '../../../../../workbench/contrib/chat/common/constants.js';
import { Menus } from '../../../../browser/menus.js';
import { IAgentHostSessionsProvider, isAgentHostProvider, LOCAL_AGENT_HOST_PROVIDER_ID, REMOTE_AGENT_HOST_PROVIDER_RE } from '../../../../common/agentHostSessionsProvider.js';
import { SessionProviderIdContext, IsPhoneLayoutContext } from '../../../../common/contextkeys.js';
import { IsSessionsWindowContext } from '../../../../../workbench/common/contextkeys.js';
import { ISessionsProvidersService } from '../../../../services/sessions/browser/sessionsProvidersService.js';
import { ISession, ISessionAgentRef, SessionStatus } from '../../../../services/sessions/common/session.js';
import { ISessionsService } from '../../../../services/sessions/browser/sessionsService.js';
import { ModePicker, ModePickerModel } from '../../copilotChatSessions/browser/modePicker.js';
import { ISessionContext } from '../../../../services/sessions/browser/sessionContext.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IAction } from '../../../../../base/common/actions.js';
import { ILogService } from '../../../../../platform/log/common/log.js';

const IsActiveSessionAgentHost = ContextKeyExpr.or(
	ContextKeyExpr.equals(SessionProviderIdContext.key, LOCAL_AGENT_HOST_PROVIDER_ID),
	ContextKeyExpr.regex(SessionProviderIdContext.key, REMOTE_AGENT_HOST_PROVIDER_RE),
);

// -- Agent Host Agent Picker Action --

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'sessions.agentHost.agentPicker',
			title: nls.localize2('agentHostAgentPicker', "Agent"),
			f1: false,
			menu: [{
				id: Menus.NewSessionConfig,
				group: 'navigation',
				order: -1,
				when: ContextKeyExpr.and(IsActiveSessionAgentHost, IsPhoneLayoutContext.negate()),
			}, {
				// Running-session input bar — only inside the dedicated
				// Agents Window. The regular VS Code chat editor uses the
				// built-in mode picker for Agent Host custom agents.
				id: MenuId.ChatInput,
				group: 'navigation',
				order: 1,
				// Hide the agent picker while a delegation (continue in) target is pending.
				when: ContextKeyExpr.and(ChatContextKeyExprs.isAgentHostSession, IsSessionsWindowContext, IsPhoneLayoutContext.negate(), ChatContextKeys.hasPendingDelegationTarget.negate()),
			}],
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}
	override async run(): Promise<void> { /* handled by action view item */ }
});

class AgentHostModePickerActionViewItem extends BaseActionViewItem {
	constructor(private readonly picker: ModePicker, disposable: IDisposable) {
		super(undefined, { id: '', label: '', enabled: true, class: undefined, tooltip: '', run: () => { } });
		consoleObservableLogger.debug(`>>> Entering constructor(ModePicker=${ModePicker},disposable=${disposable})`);
		this._register(disposable);
		consoleObservableLogger.debug(`<<< Exiting constructor(ModePicker=${ModePicker},disposable=${disposable})`);
	}

	override render(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
		container.classList.add('chat-input-picker-item', 'chat-agent-picker-item');
		this.picker.render(container);
		consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.picker.dispose();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

class AgentHostAgentPickerContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'sessions.contrib.agentHostAgentPicker';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ISessionsService sessionsService: ISessionsService,
		@ISessionsProvidersService sessionsProvidersService: ISessionsProvidersService,
		@IChatService private readonly chatService: IChatService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IStorageService private readonly storageService: IStorageService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService})`);
		const modePickerModel = this._register(instantiationService.createInstance(ModePickerModel));
		consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService}): modePickerModel → ${modePickerModel}`);
		let settingAgentInternally = false;

		const initAgentFromActiveSession = () => {
			consoleObservableLogger.debug('>>> Entering initAgentFromActiveSession()');
			const session = sessionsService.activeSession.get();
			this._initAgent(session, session?.mode.get()?.id, session?.status.get() === SessionStatus.Untitled, sessionsProvidersService, () => settingAgentInternally = true, () => settingAgentInternally = false);
			consoleObservableLogger.debug(`initAgentFromActiveSession(): session → ${session}`);
		};
		const syncChatInputModeFromActiveSession = () => {
			consoleObservableLogger.debug('>>> Entering syncChatInputModeFromActiveSession()');
			const session = sessionsService.activeSession.get();
			const selectedAgentUri = session?.mode.get()?.id;
			consoleObservableLogger.debug(`syncChatInputModeFromActiveSession(): session → ${session}`);
			consoleObservableLogger.debug(`syncChatInputModeFromActiveSession(): selectedAgentUri → ${selectedAgentUri}`);
			this._syncChatInputMode(session, selectedAgentUri, sessionsProvidersService);
		};

		this._register(autorun(reader => {
			const session = sessionsService.activeSession.read(reader);
			const provider = this._getProvider(session, sessionsProvidersService);
			const selectedAgentUri = session?.mode.read(reader)?.id;
			consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService}): selectedAgentUri → ${selectedAgentUri}`);

			modePickerModel.setSession(provider ? session : undefined, selectedAgentUri);

			const isUntitled = session?.status.read(reader) === SessionStatus.Untitled;
			consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService}): isUntitled → ${isUntitled}`);
			this._syncChatInputMode(session, selectedAgentUri, sessionsProvidersService);
			this._initAgent(session, selectedAgentUri, isUntitled, sessionsProvidersService, () => settingAgentInternally = true, () => settingAgentInternally = false);
		}));
		this._register(this.chatWidgetService.onDidAddWidget(() => {
			syncChatInputModeFromActiveSession();
		}));
		this._register(this.chatWidgetService.onDidChangeFocusedSession(() => {
			syncChatInputModeFromActiveSession();
		}));

		const customAgentsListener = this._register(new MutableDisposable());
		consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService}): customAgentsListener → ${customAgentsListener}`);
		this._register(autorun(reader => {
			const session = sessionsService.activeSession.read(reader);
			const provider = this._getProvider(session, sessionsProvidersService);
			consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService}): provider → ${provider}`);
			customAgentsListener.value = provider?.onDidChangeCustomAgents(() => {
				if (!settingAgentInternally) {
					initAgentFromActiveSession();
				}
			});
		}));

		const factory = (_action: IAction, _options: IActionViewItemOptions, scopedInstantiationService: IInstantiationService) => {
			consoleObservableLogger.debug(`>>> Entering factory(_action=${_action},_options=${_options},scopedInstantiationService=${scopedInstantiationService})`);
			const { session } = scopedInstantiationService.invokeFunction(accessor => accessor.get(ISessionContext));
			const picker = scopedInstantiationService.createInstance(ModePicker, modePickerModel, session);
			consoleObservableLogger.debug(`factory(_action=${_action},_options=${_options},scopedInstantiationService=${scopedInstantiationService}): picker → ${picker}`);
			const disposableStore = new DisposableStore();
			consoleObservableLogger.debug(`factory(_action=${_action},_options=${_options},scopedInstantiationService=${scopedInstantiationService}): disposableStore → ${disposableStore}`);

			disposableStore.add(picker.onDidSelect(mode => {
				this._selectMode(mode, session.get(), sessionsProvidersService);
			}));
			consoleObservableLogger.debug(`<<< Exiting factory(_action=${_action},_options=${_options},scopedInstantiationService=${scopedInstantiationService})`);
			return scopedInstantiationService.createInstance(AgentHostModePickerActionViewItem, picker, disposableStore);
		};

		this._register(actionViewItemService.register(Menus.NewSessionConfig, 'sessions.agentHost.agentPicker', factory));
		this._register(actionViewItemService.register(MenuId.ChatInput, 'sessions.agentHost.agentPicker', factory));
		consoleObservableLogger.debug(`<<< Exiting constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService},sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},chatService=${chatService},chatWidgetService=${chatWidgetService},storageService=${storageService},logService=${logService})`);
	}

	private _getProvider(session: ISession | undefined, sessionsProvidersService: ISessionsProvidersService): IAgentHostSessionsProvider | undefined {
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering _getProvider(session=${session},sessionsProvidersService=${sessionsProvidersService})`);
			consoleObservableLogger.debug(`<<< Exiting _getProvider(session=${session},sessionsProvidersService=${sessionsProvidersService})`);
			return undefined;
		}
		const provider = sessionsProvidersService.getProvider(session.providerId);
		consoleObservableLogger.debug(`_getProvider(session=${session},sessionsProvidersService=${sessionsProvidersService}): provider → ${provider}`);
		return provider && isAgentHostProvider(provider) ? provider : undefined;
	}

	private _syncChatInputMode(session: ISession | undefined, selectedAgentUri: string | undefined, sessionsProvidersService: ISessionsProvidersService): void {
		if (!session || !this._getProvider(session, sessionsProvidersService)) {
			consoleObservableLogger.debug(`>>> Entering _syncChatInputMode(session=${session},selectedAgentUri=${selectedAgentUri},sessionsProvidersService=${sessionsProvidersService})`);
			consoleObservableLogger.debug(`<<< Exiting _syncChatInputMode(session=${session},selectedAgentUri=${selectedAgentUri},sessionsProvidersService=${sessionsProvidersService})`);
			return;
		}

		const chatModel = this.chatService.getSession(session.resource);
		consoleObservableLogger.debug(`_syncChatInputMode(session=${session},selectedAgentUri=${selectedAgentUri},sessionsProvidersService=${sessionsProvidersService}): chatModel → ${chatModel}`);
		const currentMode = chatModel?.inputModel.state.get()?.mode;
		consoleObservableLogger.debug(`_syncChatInputMode(session=${session},selectedAgentUri=${selectedAgentUri},sessionsProvidersService=${sessionsProvidersService}): currentMode → ${currentMode}`);
		const nextMode = selectedAgentUri ? { id: selectedAgentUri, kind: ChatModeKind.Agent } : { id: ChatMode.Agent.id, kind: ChatModeKind.Agent };
		if (currentMode?.id === nextMode.id && currentMode.kind === nextMode.kind) {
			this._syncVisibleChatInputMode(session, nextMode.id);
			return;
		}

		chatModel?.inputModel.setState({ mode: nextMode });
		this._syncVisibleChatInputMode(session, nextMode.id);
	}

	private _syncVisibleChatInputMode(session: ISession, modeId: string): void {
		const widget = this.chatWidgetService.getWidgetBySessionResource(session.resource);
		consoleObservableLogger.debug(`_syncVisibleChatInputMode(session=${session},modeId=${modeId}): widget → ${widget}`);
		if (!widget) {
			consoleObservableLogger.debug(`>>> Entering _syncVisibleChatInputMode(session=${session},modeId=${modeId})`);
			consoleObservableLogger.debug(`<<< Exiting _syncVisibleChatInputMode(session=${session},modeId=${modeId})`);
			return;
		}

		const currentMode = widget.input.currentModeObs.get();
		consoleObservableLogger.debug(`_syncVisibleChatInputMode(session=${session},modeId=${modeId}): currentMode → ${currentMode}`);
		if (currentMode.id === modeId) {
			return;
		}

		const apply = async () => {
			consoleObservableLogger.debug('>>> Entering apply()');
			await widget.input.currentChatModesObs.get().waitForPendingUpdates();
			if (widget.viewModel?.model.sessionResource.toString() !== session.resource.toString()) {
				return;
			}

			const mode = widget.input.currentChatModesObs.get().findModeById(modeId);
			consoleObservableLogger.debug(`apply(): mode → ${mode}`);
			if (!mode) {
				return;
			}

			const chatModel = this.chatService.getSession(session.resource);
			consoleObservableLogger.debug(`apply(): chatModel → ${chatModel}`);
			logChangesToStateModel(chatModel?.inputModel, `[AGPK] _syncVisibleChatInputMode -> widget.input.setChatMode(${modeId}) for ${session.resource.toString()}`, undefined, chatModel?.inputModel.state.get(), this.logService);
			widget.input.setChatMode(modeId, false);
			consoleObservableLogger.debug('<<< Exiting apply()');
		};

		apply().catch(err => this.logService.error('[AgentHostAgentPickerProbe] sync visible chat input mode failed', err));
	}

	private _initAgent(
		session: ISession | undefined,
		selectedAgentUri: string | undefined,
		isUntitled: boolean,
		sessionsProvidersService: ISessionsProvidersService,
		beginInternalSet: () => void,
		endInternalSet: () => void,
	): void {
		const provider = this._getProvider(session, sessionsProvidersService);
		if (!session || !provider) {
			consoleObservableLogger.debug(`>>> Entering _initAgent(session=${session},selectedAgentUri=${selectedAgentUri},isUntitled=${isUntitled},sessionsProvidersService=${sessionsProvidersService},beginInternalSet=${beginInternalSet},endInternalSet=${endInternalSet})`);
			consoleObservableLogger.debug(`<<< Exiting _initAgent(session=${session},selectedAgentUri=${selectedAgentUri},isUntitled=${isUntitled},sessionsProvidersService=${sessionsProvidersService},beginInternalSet=${beginInternalSet},endInternalSet=${endInternalSet})`);
			return;
		}

		const agents = provider.getCustomAgents(session.sessionId);
		consoleObservableLogger.debug(`_initAgent(session=${session},selectedAgentUri=${selectedAgentUri},isUntitled=${isUntitled},sessionsProvidersService=${sessionsProvidersService},beginInternalSet=${beginInternalSet},endInternalSet=${endInternalSet}): agents → ${agents}`);
		const storedUri = isUntitled
			? this.storageService.get(agentHostAgentPickerStorageKey(session.resource.scheme), StorageScope.PROFILE)
			: undefined;
		const resolved = resolveAgentHostAgent(agents, selectedAgentUri, storedUri);
		consoleObservableLogger.info(`_initAgent(session=${session}, selectedAgentUri=${selectedAgentUri}, isUntitled=${isUntitled}, sessionsProvidersService=${sessionsProvidersService}, beginInternalSet=${beginInternalSet}, endInternalSet=${endInternalSet}): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug(`_initAgent(session=${session},selectedAgentUri=${selectedAgentUri},isUntitled=${isUntitled},sessionsProvidersService=${sessionsProvidersService},beginInternalSet=${beginInternalSet},endInternalSet=${endInternalSet}): resolved → ${resolved}`);

		if (!selectedAgentUri && isUntitled && resolved) {
			beginInternalSet();
			try {
				this._setAgent(session, provider, resolved);
			} finally {
				endInternalSet();
			}
		} else if (selectedAgentUri && !resolved && agents.length > 0 && !isUntitled) {
			beginInternalSet();
			try {
				this._setAgent(session, provider, undefined);
			} finally {
				endInternalSet();
			}
		}
	}

	private _selectMode(mode: IChatMode, session: ISession | undefined, sessionsProvidersService: ISessionsProvidersService): void {
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering _selectMode(mode=${mode},session=${session},sessionsProvidersService=${sessionsProvidersService})`);
			consoleObservableLogger.debug(`<<< Exiting _selectMode(mode=${mode},session=${session},sessionsProvidersService=${sessionsProvidersService})`);
			return;
		}
		const provider = sessionsProvidersService.getProvider(session.providerId);
		consoleObservableLogger.debug(`_selectMode(mode=${mode},session=${session},sessionsProvidersService=${sessionsProvidersService}): provider → ${provider}`);
		if (!provider || !isAgentHostProvider(provider)) {
			return;
		}
		if (mode.id === ChatMode.Agent.id) {
			this._setAgent(session, provider, undefined);
		} else {
			const rawAgentUri = mode.id;
			this._setAgent(session, provider, { uri: rawAgentUri, name: mode.name.get() });
		}
	}

	private _setAgent(session: ISession, provider: IAgentHostSessionsProvider, agent: ISessionAgentRef | undefined): void {
		const key = agentHostAgentPickerStorageKey(session.resource.scheme);
		if (agent) {
			consoleObservableLogger.debug(`>>> Entering _setAgent(session=${session},provider=${provider},agent=${agent})`);
			this.storageService.store(key, agent.uri, StorageScope.PROFILE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(key, StorageScope.PROFILE);
		}
		provider.setAgent?.(session.sessionId, agent ? { uri: agent.uri, name: agent.name } : undefined);
	}
}

registerWorkbenchContribution2(AgentHostAgentPickerContribution.ID, AgentHostAgentPickerContribution, WorkbenchPhase.AfterRestored);
