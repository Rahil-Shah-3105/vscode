/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/chatViewPane.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { $, addDisposableListener, append, EventHelper, EventType, getWindow, setVisibility } from '../../../../../../base/browser/dom.js';
import { StandardMouseEvent } from '../../../../../../base/browser/mouseEvent.js';
import { Button } from '../../../../../../base/browser/ui/button/button.js';
import { Orientation, Sash } from '../../../../../../base/browser/ui/sash/sash.js';
import { DomScrollableElement } from '../../../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { CancellationToken, CancellationTokenSource } from '../../../../../../base/common/cancellation.js';
import { isCancellationError } from '../../../../../../base/common/errors.js';
import { Event } from '../../../../../../base/common/event.js';
import { MutableDisposable, toDisposable, DisposableStore, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { LRUCache } from '../../../../../../base/common/map.js';
import { MarshalledId } from '../../../../../../base/common/marshallingIds.js';
import { autorun, IObservable, IReader, observableFromEvent, observableValue } from '../../../../../../base/common/observable.js';
import { getComparisonKey, isEqual } from '../../../../../../base/common/resources.js';
import { ScrollbarVisibility } from '../../../../../../base/common/scrollable.js';
import { URI } from '../../../../../../base/common/uri.js';
import { localize } from '../../../../../../nls.js';
import { MenuWorkbenchToolBar } from '../../../../../../platform/actions/browser/toolbar.js';
import { MenuId } from '../../../../../../platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '../../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../../../platform/instantiation/common/serviceCollection.js';
import { IKeybindingService } from '../../../../../../platform/keybinding/common/keybinding.js';
import { ILogService } from '../../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../../platform/opener/common/opener.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../../../platform/telemetry/common/telemetry.js';
import { IWorkspaceContextService } from '../../../../../../platform/workspace/common/workspace.js';
import { defaultButtonStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
import { editorBackground } from '../../../../../../platform/theme/common/colorRegistry.js';
import { ChatViewTitleControl } from './chatViewTitleControl.js';
import { IThemeService } from '../../../../../../platform/theme/common/themeService.js';
import { isDark } from '../../../../../../platform/theme/common/theme.js';
import { IAccessibilityService } from '../../../../../../platform/accessibility/common/accessibility.js';
import { IViewPaneOptions, ViewPane } from '../../../../../browser/parts/views/viewPane.js';
import { Memento } from '../../../../../common/memento.js';
import { SIDE_BAR_FOREGROUND } from '../../../../../common/theme.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../../../common/views.js';
import { ILifecycleService, StartupKind } from '../../../../../services/lifecycle/common/lifecycle.js';
import { IChatViewTitleActionContext } from '../../../common/actions/chatActions.js';
import { IChatAgentService } from '../../../common/participants/chatAgents.js';
import { ChatContextKeys } from '../../../common/actions/chatContextKeys.js';
import { IChatModel, IChatModelInputState } from '../../../common/model/chatModel.js';
import { CHAT_PROVIDER_ID } from '../../../common/participants/chatParticipantContribTypes.js';
import { IChatModelReference, IChatService } from '../../../common/chatService/chatService.js';
import { IChatSessionsService, localChatSessionType } from '../../../common/chatSessionsService.js';
import { LocalChatSessionUri, getChatSessionType, isUntitledChatSession } from '../../../common/model/chatUri.js';
import { ChatAgentLocation, ChatConfiguration, ChatModeKind, getDefaultNewChatSessionResource, getDefaultNewChatSessionType } from '../../../common/constants.js';
import { AgentSessionsControl } from '../../agentSessions/agentSessionsControl.js';
import { ACTION_ID_NEW_CHAT } from '../../actions/chatActions.js';
import { ChatWidget, layoutChatWidgetForInputHeight } from '../../widget/chatWidget.js';
import { ChatViewWelcomeController, IViewWelcomeDelegate } from '../../viewsWelcome/chatViewWelcomeController.js';
import { IChatViewsWelcomeDescriptor } from '../../viewsWelcome/chatViewsWelcome.js';
import { MOUSE_BACK_FORWARD_NAVIGATION_SETTING } from '../../../../../services/history/common/history.js';
import { IWorkbenchLayoutService, LayoutSettings, Position } from '../../../../../services/layout/browser/layoutService.js';
import { AgentSessionsViewerOrientation, AgentSessionsViewerPosition } from '../../agentSessions/agentSessions.js';
import { IProgressService } from '../../../../../../platform/progress/common/progress.js';
import { CHAT_WIDGET_VIEW_STATE_CACHE_LIMIT, ChatViewId, IChatWidgetService, IChatWidgetViewState, setModelPreservingInputTypedWhileLoading } from '../../chat.js';
import { IActivityService, ProgressBadge } from '../../../../../services/activity/common/activity.js';
import { disposableTimeout } from '../../../../../../base/common/async.js';
import { AgentSessionsFilter, AgentSessionsGrouping } from '../../agentSessions/agentSessionsFilter.js';
import { IAgentSessionsService } from '../../agentSessions/agentSessionsService.js';
import { IAgentHostEnablementService } from '../../../../../../platform/agentHost/common/agentHostEnablementService.js';
import { HoverPosition } from '../../../../../../base/browser/ui/hover/hoverWidget.js';
import { IAgentSession } from '../../agentSessions/agentSessionsModel.js';
import { ChatEntitlementContextKeys, IChatEntitlementService } from '../../../../../services/chat/common/chatEntitlementService.js';
import { toErrorMessage } from '../../../../../../base/common/errorMessage.js';
import { IHostService } from '../../../../../services/host/browser/host.js';
import { IMicCaptureService } from '../../voiceClient/micCaptureService.js';
import { ITtsPlaybackService } from '../../voiceClient/ttsPlaybackService.js';
import { IVoiceSessionController } from '../../voiceClient/voiceSessionController.js';
import { IVoiceInputModeService, SimulatedVoiceState } from '../../voiceInputMode/voiceInputMode.js';
import { isGlowingVoiceState, readVoiceGlowIntensity, resolveVoiceGlowColors, VoiceGlowState } from '../../voiceClient/voiceGlow.js';
import { createVoiceGlowController } from '../../voiceClient/voiceGlowController.js';
import { combineVoiceInput } from '../../voiceClient/voiceInputUtils.js';
import { IVoiceModelSelectionResult, resolveVoiceModel } from '../../voiceClient/voiceToolDispatchService.js';
import { IAgentTitleBarStatusService } from '../../agentSessions/experiments/agentTitleBarStatusService.js';
import { IVoicePlaybackService } from '../../../common/voicePlaybackService.js';
import { VOICE_AGENT_PROGRESS_SETTING } from '../../../common/voiceClient/voiceClientService.js';
import { IWorkbenchEnvironmentService } from '../../../../../services/environment/common/environmentService.js';

interface IChatViewPaneState extends Partial<IChatModelInputState> {
	/**
	 * @deprecated This is kept around to support old view states. However it should not be set on new states and `sessionResource` should be used instead.
	 */
	sessionId?: string;
	sessionResource?: URI;

	sessionsSidebarWidth?: number;
}

type ChatViewPaneOpenedClassification = {
	owner: 'sbatten';
	comment: 'Event fired when the chat view pane is opened';
};

export class ChatViewPane extends ViewPane implements IViewWelcomeDelegate {

	private readonly memento: Memento<IChatViewPaneState>;
	private readonly viewState: IChatViewPaneState;

	private viewPaneContainer: HTMLElement | undefined;
	private readonly chatViewLocationContext: IContextKey<ViewContainerLocation>;

	private lastDimensions: { height: number; width: number } | undefined;
	private readonly lastDimensionsPerOrientation: Map<AgentSessionsViewerOrientation, { height: number; width: number }> = new Map();

	private welcomeController: ChatViewWelcomeController | undefined;

	private restoringSession: Promise<void> | undefined;
	private readonly loadSessionCts = this._register(new MutableDisposable<CancellationTokenSource>());
	private readonly _applyModelCts = this._register(new MutableDisposable<CancellationTokenSource>());
	/** While > 0 the sessions list is suppressed so a session transition's transiently-empty widget does not reveal it (see {@link beginSessionsListSuppression}). */
	private _sessionsListSuppressionCount = 0;
	private readonly modelRef = this._register(new MutableDisposable<IChatModelReference>());
	private readonly widgetViewStates = new LRUCache<string, IChatWidgetViewState>(CHAT_WIDGET_VIEW_STATE_CACHE_LIMIT);

	private readonly activityBadge = this._register(new MutableDisposable());
	private readonly _currentSessionResource = observableValue<URI | undefined>(this, undefined);
	/**
	 * Session resource of the last-focused chat widget, or this pane's own
	 * session when no chat widget is focused. Used to bind the voice glow /
	 * transcript to the single input voice targets, so with several chat inputs
	 * open (e.g. this pane plus a chat editor) only the focused one lights up.
	 */
	private _focusedSessionResource!: IObservable<URI | undefined>;

	constructor(
		options: IViewPaneOptions,
		@IKeybindingService keybindingService2: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IStorageService private readonly storageService: IStorageService,
		@IChatService private readonly chatService: IChatService,
		@IChatAgentService private readonly chatAgentService: IChatAgentService,
		@ILogService private readonly logService: ILogService,
		@INotificationService private readonly notificationService: INotificationService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@ILifecycleService lifecycleService: ILifecycleService,
		@IProgressService private readonly progressService: IProgressService,
		@IAgentSessionsService private readonly agentSessionsService: IAgentSessionsService,
		@IChatEntitlementService private readonly chatEntitlementService: IChatEntitlementService,
		@ICommandService private readonly commandService: ICommandService,
		@IActivityService private readonly activityService: IActivityService,
		@IHostService private readonly hostService: IHostService,
		@IMicCaptureService private readonly micCaptureService: IMicCaptureService,
		@ITtsPlaybackService private readonly ttsPlaybackService: ITtsPlaybackService,
		@IVoiceSessionController private readonly voiceSessionController: IVoiceSessionController,
		@IVoiceInputModeService private readonly voiceInputModeService: IVoiceInputModeService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IAgentTitleBarStatusService _agentTitleBarStatusService: IAgentTitleBarStatusService,
		@IVoicePlaybackService _voicePlaybackService: IVoicePlaybackService,
		@IWorkbenchEnvironmentService _workbenchEnvironmentService: IWorkbenchEnvironmentService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IAgentHostEnablementService private readonly agentHostEnablementService: IAgentHostEnablementService,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
	) {
		super(options, keybindingService2, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},keybindingService2=${keybindingService2},contextMenuService=${contextMenuService},configurationService=${configurationService},contextKeyService=${contextKeyService},viewDescriptorService=${viewDescriptorService},instantiationService=${instantiationService},openerService=${openerService},themeService=${themeService},hoverService=${hoverService},storageService=${storageService},chatService=${chatService},chatAgentService=${chatAgentService},logService=${logService},notificationService=${notificationService},layoutService=${layoutService},chatSessionsService=${chatSessionsService},telemetryService=${telemetryService},lifecycleService=${lifecycleService},progressService=${progressService},agentSessionsService=${agentSessionsService},chatEntitlementService=${chatEntitlementService},commandService=${commandService},activityService=${activityService},hostService=${hostService},micCaptureService=${micCaptureService},ttsPlaybackService=${ttsPlaybackService},voiceSessionController=${voiceSessionController},voiceInputModeService=${voiceInputModeService},chatWidgetService=${chatWidgetService},_agentTitleBarStatusService=${_agentTitleBarStatusService},_voicePlaybackService=${_voicePlaybackService},_workbenchEnvironmentService=${_workbenchEnvironmentService},workspaceContextService=${workspaceContextService},agentHostEnablementService=${agentHostEnablementService},accessibilityService=${accessibilityService})`);
		this.element.classList.add('chat-viewpane-container');

		// View state for the ViewPane is currently global per-provider basically,
		// but some other strictly per-model state will require a separate memento.
		this.memento = new Memento(`interactive-session-view-${CHAT_PROVIDER_ID}`, this.storageService);
		this.viewState = this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
		if (
			lifecycleService.startupKind !== StartupKind.ReloadedWindow &&
			this.configurationService.getValue<boolean>(ChatConfiguration.RestoreLastPanelSession) === false
		) {
			// clear persisted session on fresh start
			this.viewState.sessionId = undefined;
			this.viewState.sessionResource = undefined;
		}
		this.sessionsViewerVisible = false; // will be updated from layout code
		this.sessionsViewerSidebarWidth = Math.max(ChatViewPane.SESSIONS_SIDEBAR_MIN_WIDTH, this.viewState.sessionsSidebarWidth ?? ChatViewPane.SESSIONS_SIDEBAR_DEFAULT_WIDTH);
		consoleObservableLogger.debug(`constructor(options=${options},keybindingService2=${keybindingService2},contextMenuService=${contextMenuService},configurationService=${configurationService},contextKeyService=${contextKeyService},viewDescriptorService=${viewDescriptorService},instantiationService=${instantiationService},openerService=${openerService},themeService=${themeService},hoverService=${hoverService},storageService=${storageService},chatService=${chatService},chatAgentService=${chatAgentService},logService=${logService},notificationService=${notificationService},layoutService=${layoutService},chatSessionsService=${chatSessionsService},telemetryService=${telemetryService},lifecycleService=${lifecycleService},progressService=${progressService},agentSessionsService=${agentSessionsService},chatEntitlementService=${chatEntitlementService},commandService=${commandService},activityService=${activityService},hostService=${hostService},micCaptureService=${micCaptureService},ttsPlaybackService=${ttsPlaybackService},voiceSessionController=${voiceSessionController},voiceInputModeService=${voiceInputModeService},chatWidgetService=${chatWidgetService},_agentTitleBarStatusService=${_agentTitleBarStatusService},_voicePlaybackService=${_voicePlaybackService},_workbenchEnvironmentService=${_workbenchEnvironmentService},workspaceContextService=${workspaceContextService},agentHostEnablementService=${agentHostEnablementService},accessibilityService=${accessibilityService}): this.sessionsViewerVisible → ${this.sessionsViewerVisible}`);

		// Contextkeys
		this.chatViewLocationContext = ChatContextKeys.panelLocation.bindTo(contextKeyService);
		this.sessionsViewerOrientationContext = ChatContextKeys.agentSessionsViewerOrientation.bindTo(contextKeyService);
		this.sessionsViewerPositionContext = ChatContextKeys.agentSessionsViewerPosition.bindTo(contextKeyService);
		this.sessionsViewerVisibilityContext = ChatContextKeys.agentSessionsViewerVisible.bindTo(contextKeyService);

		this.updateContextKeys();

		// Tracks the session of the last-focused chat widget so the voice UI can
		// bind to exactly one input even when several are open.
		this._focusedSessionResource = observableFromEvent(this,
			this.chatWidgetService.onDidChangeFocusedSession,
			() => this.chatWidgetService.lastFocusedWidget?.viewModel?.sessionResource);

		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},keybindingService2=${keybindingService2},contextMenuService=${contextMenuService},configurationService=${configurationService},contextKeyService=${contextKeyService},viewDescriptorService=${viewDescriptorService},instantiationService=${instantiationService},openerService=${openerService},themeService=${themeService},hoverService=${hoverService},storageService=${storageService},chatService=${chatService},chatAgentService=${chatAgentService},logService=${logService},notificationService=${notificationService},layoutService=${layoutService},chatSessionsService=${chatSessionsService},telemetryService=${telemetryService},lifecycleService=${lifecycleService},progressService=${progressService},agentSessionsService=${agentSessionsService},chatEntitlementService=${chatEntitlementService},commandService=${commandService},activityService=${activityService},hostService=${hostService},micCaptureService=${micCaptureService},ttsPlaybackService=${ttsPlaybackService},voiceSessionController=${voiceSessionController},voiceInputModeService=${voiceInputModeService},chatWidgetService=${chatWidgetService},_agentTitleBarStatusService=${_agentTitleBarStatusService},_voicePlaybackService=${_voicePlaybackService},_workbenchEnvironmentService=${_workbenchEnvironmentService},workspaceContextService=${workspaceContextService},agentHostEnablementService=${agentHostEnablementService},accessibilityService=${accessibilityService})`);
		this.registerListeners();
	}

	private updateContextKeys(): void {
		consoleObservableLogger.debug('>>> Entering updateContextKeys()');
		const { position, location } = this.getViewPositionAndLocation();

		this.chatViewLocationContext.set(location ?? ViewContainerLocation.AuxiliaryBar);
		this.sessionsViewerOrientationContext.set(this.sessionsViewerOrientation);
		this.sessionsViewerPositionContext.set(position === Position.RIGHT ? AgentSessionsViewerPosition.Right : AgentSessionsViewerPosition.Left);
		consoleObservableLogger.debug('<<< Exiting updateContextKeys()');
	}

	private getViewPositionAndLocation(): { position: Position; location: ViewContainerLocation } {
		const viewLocation = this.viewDescriptorService.getViewLocationById(this.id);
		consoleObservableLogger.debug(`getViewPositionAndLocation(): viewLocation → ${viewLocation}`);
		const sideBarPosition = this.layoutService.getSideBarPosition();
		const panelPosition = this.layoutService.getPanelPosition();
		consoleObservableLogger.debug(`getViewPositionAndLocation(): panelPosition → ${panelPosition}`);

		let sideSessionsOnRightPosition: boolean;
		switch (viewLocation) {
			case ViewContainerLocation.Sidebar:
				sideSessionsOnRightPosition = sideBarPosition === Position.RIGHT;
				break;
			case ViewContainerLocation.Panel:
				sideSessionsOnRightPosition = panelPosition !== Position.LEFT;
				break;
			default:
				sideSessionsOnRightPosition = sideBarPosition === Position.LEFT;
				consoleObservableLogger.debug(`getViewPositionAndLocation(): sideBarPosition → ${sideBarPosition}`);
				break;
		}

		return {
			position: sideSessionsOnRightPosition ? Position.RIGHT : Position.LEFT,
			location: viewLocation ?? ViewContainerLocation.AuxiliaryBar,
		};
	}

	private getSessionHoverPosition() {
		consoleObservableLogger.debug('>>> Entering getSessionHoverPosition()');
		const viewLocation = this.viewDescriptorService.getViewLocationById(this.id);
		const sideBarPosition = this.layoutService.getSideBarPosition();
		consoleObservableLogger.debug(`getSessionHoverPosition(): viewLocation → ${viewLocation}`);
		consoleObservableLogger.debug(`getSessionHoverPosition(): sideBarPosition → ${sideBarPosition}`);

		if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.SideBySide) {
		consoleObservableLogger.debug('<<< Exiting getSessionHoverPosition()');
			return viewLocation === ViewContainerLocation.Sidebar && sideBarPosition === Position.RIGHT ? HoverPosition.LEFT : HoverPosition.RIGHT;
		}

		return {
			[Position.LEFT]: HoverPosition.RIGHT,
			[Position.RIGHT]: HoverPosition.LEFT,
			[Position.TOP]: HoverPosition.BELOW,
			[Position.BOTTOM]: HoverPosition.ABOVE
		}[viewLocation === ViewContainerLocation.Panel ? this.layoutService.getPanelPosition() : sideBarPosition];
	}

	private updateViewPaneClasses(fromEvent: boolean): void {
		const activityBarLocationDefault = this.configurationService.getValue<string>(LayoutSettings.ACTIVITY_BAR_LOCATION) === 'default';
		consoleObservableLogger.debug(`updateViewPaneClasses(fromEvent=${fromEvent}): activityBarLocationDefault → ${activityBarLocationDefault}`);
		this.viewPaneContainer?.classList.toggle('activity-bar-location-default', activityBarLocationDefault);
		this.viewPaneContainer?.classList.toggle('activity-bar-location-other', !activityBarLocationDefault);

		const { position, location } = this.getViewPositionAndLocation();
		consoleObservableLogger.debug(`updateViewPaneClasses(fromEvent=${fromEvent}): position → ${position}`);

		this.viewPaneContainer?.classList.toggle('chat-view-location-auxiliarybar', location === ViewContainerLocation.AuxiliaryBar);
		this.viewPaneContainer?.classList.toggle('chat-view-location-sidebar', location === ViewContainerLocation.Sidebar);
		this.viewPaneContainer?.classList.toggle('chat-view-location-panel', location === ViewContainerLocation.Panel);

		this.viewPaneContainer?.classList.toggle('chat-view-position-left', position === Position.LEFT);
		this.viewPaneContainer?.classList.toggle('chat-view-position-right', position === Position.RIGHT);

		if (fromEvent) {
			consoleObservableLogger.debug(`>>> Entering updateViewPaneClasses(fromEvent=${fromEvent})`);
			this.relayout();
			consoleObservableLogger.debug(`<<< Exiting updateViewPaneClasses(fromEvent=${fromEvent})`);
		}
	}

	private registerListeners(): void {

		// Agent changes
		this._register(this.chatAgentService.onDidChangeAgents(() => this.onDidChangeAgents()));

		// Session changes
		this._register(this.chatSessionsService.onDidCommitSession(async (e) => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			if (!this.modelRef.value) {
				return;
			}

			if (!isEqual(e.original, this.modelRef.value.object.sessionResource)) {
				return;
			}

			const modelRef = await this.chatService.acquireOrLoadSession(e.committed, ChatAgentLocation.Chat, CancellationToken.None, 'ChatViewPane#onDidCommitSession');
			consoleObservableLogger.debug(`registerListeners(): modelRef → ${modelRef}`);
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			await this.showModel(CancellationToken.None, modelRef);
		}));

		// Layout changes
		this._register(Event.any(
			Event.filter(this.configurationService.onDidChangeConfiguration, e => e.affectsConfiguration('workbench.sideBar.location')),
			this.layoutService.onDidChangePanelPosition,
			this.layoutService.onDidChangePartVisibility,
			Event.filter(this.viewDescriptorService.onDidChangeContainerLocation, e => e.viewContainer === this.viewDescriptorService.getViewContainerByViewId(this.id))
		)(() => {
			this.updateContextKeys();
			this.updateViewPaneClasses(true /* layout here */);
		}));

		// Settings changes
		this._register(Event.filter(this.configurationService.onDidChangeConfiguration, e => {
			return e.affectsConfiguration(LayoutSettings.ACTIVITY_BAR_LOCATION);
		})(() => this.updateViewPaneClasses(true)));
	}

	private onDidChangeAgents(): void {
		if (this.chatAgentService.getDefaultAgent(ChatAgentLocation.Chat)) {
			consoleObservableLogger.debug('>>> Entering onDidChangeAgents()');
			if (!this._widget?.viewModel && !this.restoringSession) {
				this.restoringSession =
					this.acquireTransferredOrPersistedSession(CancellationToken.None, 'ChatViewPane#onDidChangeAgents').then(async modelRef => {
						if (!this._widget) {
							return; // renderBody has not been called yet
						}

						// The widget may be hidden at this point, because welcome views were allowed. Use setVisible to
						// avoid doing a render while the widget is hidden. This is changing the condition in `shouldShowWelcome`
						// so it should fire onDidChangeViewWelcomeState.
						const wasVisible = this._widget.visible;
						try {
							this._widget.setVisible(false);

							await this.showModel(CancellationToken.None, modelRef, true, !modelRef);
						} finally {
							this._widget.setVisible(wasVisible);
						}
					});

				this.restoringSession.finally(() => this.restoringSession = undefined);
			consoleObservableLogger.debug('<<< Exiting onDidChangeAgents()');
			}
		}

		this._onDidChangeViewWelcomeState.fire();
	}

	private getTransferredOrPersistedSessionInfo(): URI | undefined {
		if (this.chatService.transferredSessionResource) {
			consoleObservableLogger.debug('>>> Entering getTransferredOrPersistedSessionInfo()');
			consoleObservableLogger.debug('<<< Exiting getTransferredOrPersistedSessionInfo()');
			return this.chatService.transferredSessionResource;
		}

		if (this.viewState.sessionResource) {
			return this.viewState.sessionResource;
		}

		return this.viewState.sessionId ? LocalChatSessionUri.forSession(this.viewState.sessionId) : undefined;
	}

	protected override renderBody(parent: HTMLElement): void {
		super.renderBody(parent);

		this.telemetryService.publicLog2<{}, ChatViewPaneOpenedClassification>('chatViewPaneOpened');

		this.viewPaneContainer = parent;
		this.viewPaneContainer.classList.add('chat-viewpane');
		consoleObservableLogger.debug(`renderBody(parent=${parent}): this.viewPaneContainer → ${this.viewPaneContainer}`);
		this.updateViewPaneClasses(false);

		// Controls wrapper — sessions + chat live inside here
		const controlsWrapper = append(parent, $('.voice-agent-controls-wrapper'));
		consoleObservableLogger.debug(`renderBody(parent=${parent}): controlsWrapper → ${controlsWrapper}`);
		this.createControls(controlsWrapper);
		const workbenchContainer = this.layoutService.getContainer(getWindow(parent));
		consoleObservableLogger.debug(`renderBody(parent=${parent}): workbenchContainer → ${workbenchContainer}`);
		this._register(addDisposableListener(workbenchContainer, EventType.MOUSE_DOWN, event => this.handleMouseBackNavigation(event), true));

		// Voice bar — hidden by default, voice is activated via mic button in toolbar.
		// The widget is still created for PTT keybinding support and session binding.
		this._voiceBarContainer = $('.voice-agent-bar-host');
		this._voiceBarContainer.style.display = 'none';
		this._updateVoiceBar(this._voiceBarContainer);

		// Transcript overlay — shown inside the input container when voice is active
		const inputContainerEl = this._widget.inputPart.inputContainerElement;
		if (inputContainerEl) {
			consoleObservableLogger.debug(`>>> Entering renderBody(parent=${parent})`);
			consoleObservableLogger.debug(`<<< Exiting renderBody(parent=${parent})`);
			this._setupVoiceTranscriptOverlay(inputContainerEl);
		}

		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('agents.voice.enabled')) {
				this._updateVoiceBar(this._voiceBarContainer!);
			}
		}));

		this.setupContextMenu(parent);

		this.applyModel();
	}

	private async handleMouseBackNavigation(event: MouseEvent): Promise<void> {
		if (
			event.button !== 3 ||
			this.sessionsViewerOrientation !== AgentSessionsViewerOrientation.Stacked ||
			this.sessionsViewerVisible ||
			this._sessionsListSuppressionCount > 0 ||
			this.welcomeController?.isShowingWelcome.get()
		) {
			consoleObservableLogger.debug(`>>> Entering handleMouseBackNavigation(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting handleMouseBackNavigation(event=${event})`);
			return;
		}

		const viewModel = this._widget.viewModel;
		if (!viewModel || (this._widget.isEmpty() && !viewModel.model.title)) {
			return;
		}

		if (
			!this.configurationService.getValue<boolean>(MOUSE_BACK_FORWARD_NAVIGATION_SETTING) ||
			!this.configurationService.getValue<boolean>(ChatConfiguration.ChatViewSessionsEnabled)
		) {
			return;
		}

		const activeElement = getWindow(this._widget.domNode).document.activeElement;
		consoleObservableLogger.debug(`handleMouseBackNavigation(event=${event}): activeElement → ${activeElement}`);
		if (!activeElement || !this._widget.domNode.contains(activeElement)) {
			return;
		}

		EventHelper.stop(event, true);
		event.stopImmediatePropagation();
		await this.clear();
		this.focusSessions();
	}

	private createControls(parent: HTMLElement): void {
	consoleObservableLogger.debug(`>>> Entering createControls(parent=${parent})`);

		// Sessions Control
		const sessionsControl = this.createSessionsControl(parent);
		consoleObservableLogger.debug(`createControls(parent=${parent}): sessionsControl → ${sessionsControl}`);

		// Welcome Control (used to show chat specific extension provided welcome views via `chatViewsWelcome` contribution point)
		const welcomeController = this.welcomeController = this._register(this.instantiationService.createInstance(ChatViewWelcomeController, parent, this, ChatAgentLocation.Chat));
		consoleObservableLogger.debug(`createControls(parent=${parent}): welcomeController → ${welcomeController}`);

		// Chat Control
		const chatWidget = this.createChatControl(parent);
		consoleObservableLogger.debug(`createControls(parent=${parent}): chatWidget → ${chatWidget}`);

		// Controls Listeners
		this.registerControlsListeners(sessionsControl, chatWidget, welcomeController);

		// Update sessions control visibility when all controls are created
		this.updateSessionsControlVisibility();
		consoleObservableLogger.debug(`<<< Exiting createControls(parent=${parent})`);
	}

	//#region Voice Agent Bar

	private _voiceBarContainer: HTMLElement | undefined;
	private readonly _voiceBarDisposables = this._register(new DisposableStore());

	private _updateVoiceBar(container: HTMLElement): void {
		this._voiceBarDisposables.clear();
		container.replaceChildren();

		// Always keep the container hidden — voice UI is now the mic toolbar
		// button + transcript overlay. We still register the command bridges
		// needed by VoiceSessionController.
		container.style.display = 'none';

		if (this.configurationService.getValue<boolean>('agents.voice.enabled')) {
			consoleObservableLogger.debug(`>>> Entering _updateVoiceBar(container=${container})`);
			// Voice command bridge — lets the VoiceSessionController reach into the chat widget
			this._voiceBarDisposables.add(CommandsRegistry.registerCommand('_chat.voice.acceptInput', (accessor, text: string) => {
				const chatWidgetService = accessor.get(IChatWidgetService);
				consoleObservableLogger.debug(`_updateVoiceBar(container=${container}): chatWidgetService → ${chatWidgetService}`);
				// Ignore lastFocusedWidget when its input no longer has focus because blur does not clear it.
				const focusedWidget = chatWidgetService.lastFocusedWidget;
				consoleObservableLogger.debug(`_updateVoiceBar(container=${container}): focusedWidget → ${focusedWidget}`);
				const widget = focusedWidget?.hasInputFocus() ? focusedWidget : this._widget;
				if (text && widget?.viewModel) {
					if (widget.viewModel.editing) {
						// When editing an old message, populate the active input
						// editor so the user can review before submitting.
						widget.input.setValue(text, false);
					} else {
						// Preserve any text the user already typed in the input.
						return widget.acceptInput(combineVoiceInput(widget.getInput(), text), {
							preserveFocus: true,
							isVoiceModeInput: this.configurationService.getValue<boolean>(VOICE_AGENT_PROGRESS_SETTING) === true,
						});
					}
				}
				return undefined;
			}));
			this._voiceBarDisposables.add(CommandsRegistry.registerCommand('_chat.voice.switchToSession', async (_accessor, resourceStr: string): Promise<boolean> => {
				if (!resourceStr) {
					return false;
				}
				try {
					const resource = URI.parse(resourceStr);
					consoleObservableLogger.debug(`_updateVoiceBar(container=${container}): resource → ${resource}`);
					this.viewState.sessionResource = resource;
					this.applyModel();
					await this.restoringSession;
					const restoredResource = this._widget?.viewModel?.sessionResource;
					return !!restoredResource && isEqual(restoredResource, resource);
				} catch {
					consoleObservableLogger.error(`Exception in _updateVoiceBar(container=${container}): (no error binding)`);
					return false;
				}
			}));
			this._voiceBarDisposables.add(CommandsRegistry.registerCommand('_chat.voice.getCurrentSession', (_accessor): string | undefined => {
				return this._widget?.viewModel?.sessionResource?.toString();
			}));
			this._voiceBarDisposables.add(CommandsRegistry.registerCommand('_chat.voice.selectModel', (_accessor, requestedModel: string): IVoiceModelSelectionResult => {
				const widget = this._getVoiceActionWidget();
				consoleObservableLogger.debug(`_updateVoiceBar(container=${container}): widget → ${widget}`);
				if (!widget) {
					return { ok: false, reason: 'no_input' };
				}
				const resolved = resolveVoiceModel(widget.inputPart.availableLanguageModels, requestedModel);
				consoleObservableLogger.debug(`_updateVoiceBar(container=${container}): resolved → ${resolved}`);
				if (!resolved.ok || !resolved.identifier) {
					consoleObservableLogger.debug(`<<< Exiting _updateVoiceBar(container=${container})`);
					return resolved;
				}
				return widget.inputPart.switchModelByIdentifier(resolved.identifier, true, true)
					? resolved
					: { ok: false, reason: 'selection_failed', available_models: resolved.available_models };
			}));
		}
	}

	private _getVoiceActionWidget() {
		consoleObservableLogger.debug('>>> Entering _getVoiceActionWidget()');
		const target = this._currentVoiceInputResource();
		consoleObservableLogger.debug(`_getVoiceActionWidget(): target → ${target}`);
		return target ? this.chatWidgetService.getWidgetBySessionResource(target) : this._widget;
	}

	/**
	 * The single chat input voice mode is currently bound to. An explicit target
	 * session wins, otherwise the last-focused chat widget's session falls back to
	 * this pane's own session. The glow / transcript render only on
	 * the pane whose session matches this, so with several chat inputs open (e.g.
	 * this pane plus a chat editor) exactly one lights up.
	 */
	private _currentVoiceInputResource(reader?: IReader): URI | undefined {
		const target = reader ? this.voiceSessionController.targetSession.read(reader) : this.voiceSessionController.targetSession.get();
		if (target) {
			consoleObservableLogger.debug(`>>> Entering _currentVoiceInputResource(reader=${reader})`);
			consoleObservableLogger.debug(`<<< Exiting _currentVoiceInputResource(reader=${reader})`);
			return target;
		}
		const focused = reader ? this._focusedSessionResource.read(reader) : this._focusedSessionResource.get();
		return focused ?? this._widget?.viewModel?.sessionResource;
	}

	private _setupVoiceTranscriptOverlay(inputContainerEl: HTMLElement): void {
		inputContainerEl.style.position = 'relative';
		const showTranscriptSetting = observableFromEvent(
			this,
			Event.filter(this.configurationService.onDidChangeConfiguration, e => e.affectsConfiguration('agents.voice.showTranscript')),
			() => this.configurationService.getValue<boolean>('agents.voice.showTranscript') !== false
		);
		const showLiveTranscriptSetting = observableFromEvent(
			this,
			Event.filter(this.configurationService.onDidChangeConfiguration, e => e.affectsConfiguration('agents.voice.liveTranscript')),
			() => this.configurationService.getValue<boolean>('agents.voice.liveTranscript') !== false
		);
		const inputValue = observableFromEvent(
			this,
			this._widget.inputEditor.onDidChangeModelContent,
			() => this._widget.getInput()
		);
		const transcriptOverlay = $('.voice-transcript-overlay');
		const transcriptScrollable = this._register(new DomScrollableElement(transcriptOverlay, {
			horizontal: ScrollbarVisibility.Hidden,
			vertical: ScrollbarVisibility.Auto,
		}));
		const transcriptOverlayNode = transcriptScrollable.getDomNode();
		consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): transcriptOverlay → ${transcriptOverlay}`);
		consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): transcriptScrollable → ${transcriptScrollable}`);
		consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): transcriptOverlayNode → ${transcriptOverlayNode}`);
		transcriptOverlayNode.classList.add('voice-transcript-overlay-scrollable');
		transcriptOverlayNode.style.display = 'none';
		inputContainerEl.append(transcriptOverlayNode);

		// Dynamic audio-reactive glow animation (matches aux window behavior)
		let animFrameId: number | undefined;
		const glowDataArrayRef: { value: Uint8Array | undefined } = { value: undefined };
		const win = getWindow(inputContainerEl);
		const glowController = this._register(createVoiceGlowController(
			inputContainerEl,
			() => isDark(this.themeService.getColorTheme().type) ? 'dark' : 'light',
			() => resolveVoiceGlowColors(this.themeService.getColorTheme()),
		));
		this._register(this.themeService.onDidColorThemeChange(() => glowController.refreshTheme()));
		consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): win → ${win}`);
		// Merge the real voice session with any dev/preview simulation so the walkthrough
		// commands drive the input-box glow exactly as a live session would.
		const getEffectiveVoice = (): { connected: boolean; voiceState: VoiceGlowState; simulating: boolean } => {
			consoleObservableLogger.debug(`>>> Entering _setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl})`);
			const sim: SimulatedVoiceState | undefined = this.voiceInputModeService.simulatedVoiceState.get();
			consoleObservableLogger.debug('>>> Entering getEffectiveVoice()');
			if (sim === 'idle' || sim === 'listening' || sim === 'speaking') {
				return { connected: true, voiceState: sim, simulating: true };
			}
			if (sim === 'off' || sim === 'connecting' || sim === 'dictating') {
				return { connected: false, voiceState: 'idle', simulating: true };
			}
			const voiceState = this.voiceSessionController.voiceState.get() as VoiceGlowState;
			consoleObservableLogger.debug('<<< Exiting getEffectiveVoice()');
			return {
				connected: this.voiceSessionController.isConnected.get(),
				// While muted the mic isn't heard; treat muted-listening as idle (no
				// glow). Only check mute in the listening state so other states don't
				// depend on it.
				voiceState: voiceState === 'listening' && this.voiceSessionController.isMuted.get() ? 'idle' : voiceState,
				simulating: false,
			};
		};
		const startGlowAnimation = () => {
			consoleObservableLogger.debug('>>> Entering startGlowAnimation()');
			if (animFrameId !== undefined) { return; }
			const animate = () => {
				consoleObservableLogger.debug('>>> Entering animate()');
				animFrameId = win.requestAnimationFrame(animate);
				const { connected, voiceState, simulating } = getEffectiveVoice();
				// Only glow the input of the session voice is bound to. Mirrors the
				// transcript overlay's ownership test (see below) so the glow and
				// the "Listening..."/transcript overlay always render on the same
				// pane and never on a different split/window (#8514) or a chat
				// editor open alongside this pane. A dev/preview simulation bypasses
				// ownership so the walkthrough can light up here.
				const currentSession = this._currentSessionResource.get();
				consoleObservableLogger.debug(`animate(): currentSession → ${currentSession}`);
				const boundResource = this._currentVoiceInputResource();
				consoleObservableLogger.debug(`animate(): boundResource → ${boundResource}`);
				const isOwner = !!currentSession && !!boundResource && isEqual(currentSession, boundResource);
				consoleObservableLogger.debug(`animate(): isOwner → ${isOwner}`);
				const glowActive = connected && isGlowingVoiceState(voiceState) && (simulating || isOwner);
				consoleObservableLogger.debug(`animate(): glowActive → ${glowActive}`);

				if (!glowActive) {
					glowController.clear();
					return;
				}

				// Get audio intensity from analyser
				const analyser = this.ttsPlaybackService.analyserNode
					?? (voiceState === 'listening' ? this.micCaptureService.analyserNode : null)
					?? null;
				let intensity: number;
				consoleObservableLogger.debug(`animate(): analyser → ${analyser}`);
				if (!analyser && simulating) {
					// No live audio (a simulation): synthesize a lively pulsing intensity
					// so the walkthrough glow behaves like real speech instead of sitting flat.
					const t = Date.now() / 1000;
					consoleObservableLogger.debug(`animate(): t → ${t}`);
					intensity = Math.min(1, 0.28 + 0.34 * Math.abs(Math.sin(t * 6.1)) + 0.22 * Math.abs(Math.sin(t * 11.3 + 1)));
				} else {
					intensity = readVoiceGlowIntensity(analyser, glowDataArrayRef);
				}

				glowController.render(voiceState, intensity, this.accessibilityService.isMotionReduced());
				consoleObservableLogger.debug('<<< Exiting animate()');
			};
			animFrameId = win.requestAnimationFrame(animate);
			consoleObservableLogger.debug('<<< Exiting startGlowAnimation()');
		};
		const stopGlowAnimation = () => {
			consoleObservableLogger.debug('>>> Entering stopGlowAnimation()');
			if (animFrameId !== undefined) {
				win.cancelAnimationFrame(animFrameId);
				animFrameId = undefined;
			}
			glowController.clear();
			consoleObservableLogger.debug(`stopGlowAnimation(): animFrameId → ${animFrameId}`);
		};
		this._register(autorun(reader => {
			const connected = this.voiceSessionController.isConnected.read(reader);
			const voiceState = this.voiceSessionController.voiceState.read(reader);
			// Only run the per-frame glow loop for states that actually render a
			// glow. Idle renders none, so keeping the loop alive then would burn a
			// requestAnimationFrame callback every frame for nothing. React to
			// simulated states too, so the walkthrough commands light up the glow.
			// A muted mic isn't heard, so the listening rim would misleadingly react
			// to the user's voice; treat muted-listening as idle (no glow). The mute
			// observable is only read in the listening state.
			const sim = this.voiceInputModeService.simulatedVoiceState.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): sim → ${sim}`);
			const simGlow = sim === 'listening' || sim === 'speaking';
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): simGlow → ${simGlow}`);
			const liveGlow = connected && isGlowingVoiceState(voiceState) && !(voiceState === 'listening' && this.voiceSessionController.isMuted.read(reader));
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): liveGlow → ${liveGlow}`);
			if (simGlow || liveGlow) {
				startGlowAnimation();
			} else {
				stopGlowAnimation();
			}
		}));
		this._register({ dispose: () => stopGlowAnimation() });

		// Voice transcript is per-session. The transcript is "owned" by the
		// session the user is dictating into (the explicit target session, or the
		// focused session when dictation began) and is only shown in that
		// session's view. Switching focus to a different session hides the
		// transcript here; switching to another existing session stops
		// transcription so it isn't misrouted there. Anything already dictated is
		// submitted to the original session; an idle hands-free turn may instead
		// follow an untitled "New Chat" session before any dictation starts.
		let listeningSession: URI | undefined;
		let ownerSession: URI | undefined;
		this._register(autorun(reader => {
			// Dev/preview: when a walkthrough is simulating, drive the overlay hint from the
			// simulated state + version so each design shows its own instruction.
			const simState = this.voiceInputModeService.simulatedVoiceState.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): simState → ${simState}`);
			const simVersion = this.voiceInputModeService.simulatedVersion.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): simVersion → ${simVersion}`);
			if (simState !== undefined) {
				if (simState === 'idle' && simVersion) {
					transcriptOverlayNode.style.display = '';
					transcriptOverlayNode.classList.remove('has-transcript');
					transcriptOverlay.replaceChildren();
					const hint = $('span.partial');
					switch (simVersion) {
						case 'handsFree':
							hint.textContent = localize('voiceMode.simHint.handsFree', "Hands-free \u2014 just start talking");
							break;
						case 'keyboardHold': {
							const kbLabel = this.keybindingService.lookupKeybinding('workbench.action.chat.voiceInputMode.holdToTalk')?.getLabel();
							hint.textContent = kbLabel
								? localize('voiceMode.pttHint', "Hold {0} to talk", kbLabel)
								: localize('voiceMode.simHint.keyboardHold', "Hold Space to talk");
							break;
						}
						case 'buttonHold':
							hint.textContent = localize('voiceMode.simHint.buttonHold', "Hold the button to talk, tap to turn off");
							consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): hint.textContent → ${hint.textContent}`);
							break;
						case 'clickToggle':
							hint.textContent = localize('voiceMode.simHint.clickToggle', "Tap the button to start listening");
							break;
					}
					transcriptOverlay.append(hint);
					transcriptScrollable.scanDomNode();
				} else {
					transcriptOverlayNode.style.display = 'none';
					transcriptOverlayNode.classList.remove('has-transcript');
				}
				return;
			}

			const turns = this.voiceSessionController.transcriptTurns.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): turns → ${turns}`);
			const connected = this.voiceSessionController.isConnected.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): connected → ${connected}`);
			const voiceState = this.voiceSessionController.voiceState.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): voiceState → ${voiceState}`);
			const targetSession = this.voiceSessionController.targetSession.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): targetSession → ${targetSession}`);
			const currentSession = this._currentSessionResource.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): currentSession → ${currentSession}`);
			const showTranscript = showTranscriptSetting.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): showTranscript → ${showTranscript}`);
			const showLiveTranscript = showLiveTranscriptSetting.read(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): showLiveTranscript → ${showLiveTranscript}`);
			const hasInput = inputValue.read(reader).length > 0;
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): hasInput → ${hasInput}`);
			const visible = turns.filter(t => t.text.length > 0 || (t.speaker === 'user' && t.isPartial));
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): visible → ${visible}`);
			const showListeningPlaceholder = voiceState === 'listening' && (!showTranscript || !showLiveTranscript);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): showListeningPlaceholder → ${showListeningPlaceholder}`);

			if (!connected) {
				listeningSession = undefined;
				ownerSession = undefined;
				transcriptOverlayNode.style.display = 'none';
				transcriptOverlayNode.classList.remove('has-transcript');
				return;
			}

			// Capture / maintain the session the current transcript belongs to.
			if (voiceState === 'listening') {
				if (!listeningSession) {
					listeningSession = targetSession ?? currentSession;
					ownerSession = listeningSession;
				} else if (!targetSession && currentSession && !isEqual(currentSession, listeningSession)) {
					const dictationSession = listeningSession;
					const activelyDictating = turns.some(t => t.speaker === 'user' && t.isPartial && t.text.trim().length > 0);
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): activelyDictating → ${activelyDictating}`);
					if (activelyDictating) {
						// The user has already spoken — submit their words to the
						// session they were dictating into rather than losing them
						// or misrouting to the newly focused session.
						this.voiceSessionController.finishListeningAndSubmitTo(dictationSession);
						listeningSession = undefined;
					} else if (isUntitledChatSession(currentSession)) {
						// Idle hands-free listen following into a fresh New Chat.
						listeningSession = currentSession;
						ownerSession = currentSession;
					} else {
						// Idle listen and the user switched to another existing
						// session before saying anything — nothing to submit.
						this.voiceSessionController.discardListening();
						listeningSession = undefined;
					}
				}
			} else {
				// Allow the next dictation to re-capture the owning session.
				listeningSession = undefined;
			}

			// Don't show a transcript that belongs to a different session here, or
			// on a pane that isn't the single input voice is bound to (focus-aware,
			// so a chat editor open alongside this pane doesn't also show it).
			const boundResource = this._currentVoiceInputResource(reader);
			consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): boundResource → ${boundResource}`);
			if (boundResource && currentSession && !isEqual(boundResource, currentSession)) {
				transcriptOverlayNode.style.display = 'none';
				transcriptOverlayNode.classList.remove('has-transcript');
				return;
			}
			const effectiveOwner = targetSession ?? ownerSession;
			if (effectiveOwner && currentSession && !isEqual(effectiveOwner, currentSession)) {
				transcriptOverlayNode.style.display = 'none';
				transcriptOverlayNode.classList.remove('has-transcript');
				return;
			}

			// Show hint when connected but no transcript yet
			if (visible.length === 0 || !showTranscript || showListeningPlaceholder) {
				if (hasInput) {
					transcriptOverlayNode.style.display = 'none';
					transcriptOverlayNode.classList.remove('has-transcript');
					return;
				}
				const handsFree = this.configurationService.getValue<boolean>('agents.voice.handsFree') === true;
				consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): handsFree → ${handsFree}`);
				if (showListeningPlaceholder) {
					transcriptOverlayNode.style.display = '';
					transcriptOverlayNode.classList.remove('has-transcript');
					transcriptOverlay.replaceChildren();
					const listening = $('span.listening');
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): listening → ${listening}`);
					listening.textContent = this.voiceSessionController.isMuted.read(reader)
						? localize('voiceMode.mutedUnmuteToSpeak', "Unmute to speak...")
						: localize('voiceMode.listening', "Listening...");
					transcriptOverlay.append(listening);
					transcriptScrollable.scanDomNode();
				} else if (!showTranscript && voiceState === 'speaking') {
					// Transcript is disabled: hint that the user can interrupt playback.
					transcriptOverlayNode.style.display = '';
					transcriptOverlayNode.classList.remove('has-transcript');
					transcriptOverlay.replaceChildren();
					const hint = $('span.partial');
					const kb = this.keybindingService.lookupKeybinding('workbench.action.chat.voiceInputMode.holdToTalk')
						?? this.keybindingService.lookupKeybinding('agentsVoice.pushToTalk');
					const kbLabel = kb?.getLabel();
					hint.textContent = kbLabel
						? localize('voiceMode.bargeInHint', "Speak or use {0}", kbLabel)
						: localize('voiceMode.bargeInHintNoKb', "Speak to barge in");
					transcriptOverlay.append(hint);
					transcriptScrollable.scanDomNode();
				} else if (voiceState === 'idle' && visible.length === 0 && showTranscript && !handsFree) {
					transcriptOverlayNode.style.display = '';
					transcriptOverlayNode.classList.remove('has-transcript');
					transcriptOverlay.replaceChildren();
					const hint = $('span.partial');
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): hint → ${hint}`);
					const kb = this.keybindingService.lookupKeybinding('agentsVoice.pushToTalk');
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): kb → ${kb}`);
					const kbLabel = kb?.getLabel();
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): kbLabel → ${kbLabel}`);
					hint.textContent = kbLabel
						? localize('voiceMode.pttOrBargeInHint', "Press {0} to talk or barge in", kbLabel)
						: localize('voiceMode.clickMicOrBargeInHint', "Click voice mode to talk or barge in");
					transcriptOverlay.append(hint);
					transcriptScrollable.scanDomNode();
				} else {
					transcriptOverlayNode.style.display = 'none';
					transcriptOverlayNode.classList.remove('has-transcript');
				}
				return;
			}

			transcriptOverlayNode.style.display = '';
			transcriptOverlayNode.classList.add('has-transcript');
			// Show only the latest visible turn
			const lastTurn = visible[visible.length - 1];
			const contentElements: HTMLElement[] = [];
			if (lastTurn.speaker === 'user') {
				const span = $('span');
				consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): span → ${span}`);
				if (lastTurn.isPartial) {
					const committedPart = lastTurn.committed || '';
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): committedPart → ${committedPart}`);
					const unsurePart = lastTurn.text.slice(committedPart.length);
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): unsurePart → ${unsurePart}`);
					if (committedPart) {
						const c = $('span.committed');
						consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): c → ${c}`);
						c.textContent = committedPart;
						span.append(c);
						consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): c.textContent → ${c.textContent}`);
					}
					const u = $('span.partial');
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): u → ${u}`);
					u.textContent = unsurePart + '\u2589';
					span.append(u);
				} else {
					span.className = 'committed';
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): span.className → ${span.className}`);
					consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): span.textContent → ${span.textContent}`);
					span.textContent = lastTurn.text;
				}
				contentElements.push(span);
			} else {
				const div = $('div.assistant-text');
				consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): div → ${div}`);
				div.textContent = lastTurn.text;
				contentElements.push(div);
				consoleObservableLogger.debug(`_setupVoiceTranscriptOverlay(inputContainerEl=${inputContainerEl}): div.textContent → ${div.textContent}`);
			}
			transcriptOverlay.replaceChildren(...contentElements);
			transcriptScrollable.scanDomNode();
			transcriptScrollable.setScrollPosition({ scrollTop: 0 });
		}));
	}

	//#endregion

	//#region Sessions Control

	private static readonly SESSIONS_SIDEBAR_MIN_WIDTH = 200;
	private static readonly SESSIONS_SIDEBAR_SNAP_THRESHOLD = this.SESSIONS_SIDEBAR_MIN_WIDTH / 2; // snap to hide when dragged below half of minimum width
	private static readonly SESSIONS_SIDEBAR_DEFAULT_WIDTH = 300;
	private static readonly SESSIONS_SIDEBAR_BORDER_WIDTH = 1;
	private static readonly CHAT_WIDGET_DEFAULT_WIDTH = 300;
	private static readonly SESSIONS_SIDEBAR_VIEW_MIN_WIDTH = this.CHAT_WIDGET_DEFAULT_WIDTH + this.SESSIONS_SIDEBAR_DEFAULT_WIDTH;

	private sessionsContainer: HTMLElement | undefined;
	private sessionsTitleContainer: HTMLElement | undefined;
	private sessionsTitle: HTMLElement | undefined;
	private sessionsNewButtonContainer: HTMLElement | undefined;
	private sessionsControlContainer: HTMLElement | undefined;
	private sessionsControl: AgentSessionsControl | undefined;

	get agentSessionsControl(): AgentSessionsControl | undefined { return this.sessionsControl; }

	private sessionsViewerVisible: boolean;
	private sessionsViewerOrientation = AgentSessionsViewerOrientation.Stacked;
	private sessionsViewerOrientationConfiguration: 'stacked' | 'sideBySide' = 'sideBySide';
	private sessionsViewerOrientationContext: IContextKey<AgentSessionsViewerOrientation>;
	private sessionsViewerVisibilityContext: IContextKey<boolean>;
	private sessionsViewerPositionContext: IContextKey<AgentSessionsViewerPosition>;
	private sessionsViewerSidebarWidth: number;
	private sessionsViewerSash: Sash | undefined;
	private readonly sessionsViewerSashDisposables = this._register(new MutableDisposable<DisposableStore>());

	private createSessionsControl(parent: HTMLElement): AgentSessionsControl {
		const sessionsContainer = this.sessionsContainer = parent.appendChild($('.agent-sessions-container'));
		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsContainer → ${sessionsContainer}`);

		// Sessions Title
		const sessionsTitleContainer = this.sessionsTitleContainer = append(sessionsContainer, $('.agent-sessions-title-container'));
		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsTitleContainer → ${sessionsTitleContainer}`);
		const sessionsTitle = this.sessionsTitle = append(sessionsTitleContainer, $('span.agent-sessions-title'));
		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsTitle → ${sessionsTitle}`);
		sessionsTitle.textContent = localize('sessions', "Sessions");
		this._register(addDisposableListener(sessionsTitle, EventType.CLICK, () => {
			consoleObservableLogger.debug(`>>> Entering createSessionsControl(parent=${parent})`);
			this.sessionsControl?.scrollToTop();
			consoleObservableLogger.debug(`<<< Exiting createSessionsControl(parent=${parent})`);
			this.sessionsControl?.focus();
		}));

		// Sessions Toolbar
		const sessionsToolbarContainer = append(sessionsTitleContainer, $('.agent-sessions-toolbar'));
		const sessionsToolbar = this._register(this.instantiationService.createInstance(MenuWorkbenchToolBar, sessionsToolbarContainer, MenuId.AgentSessionsToolbar, {
			menuOptions: { shouldForwardArgs: true }
		}));

		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsToolbarContainer → ${sessionsToolbarContainer}`);
		// Sessions Filter
		const sessionsFilter = this._register(this.instantiationService.createInstance(AgentSessionsFilter, {
			filterMenuId: MenuId.AgentSessionsViewerFilterSubMenu,
			groupResults: () => this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked ? AgentSessionsGrouping.Capped : AgentSessionsGrouping.Date
		}));
		this._register(Event.runAndSubscribe(sessionsFilter.onDidChange, () => {
			consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsToolbar → ${sessionsToolbar}`);
			consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsFilter → ${sessionsFilter}`);
			sessionsToolbarContainer.classList.toggle('filtered', !sessionsFilter.isDefault());
		}));

		// New Session Button
		const newSessionButtonContainer = this.sessionsNewButtonContainer = append(sessionsContainer, $('.agent-sessions-new-button-container'));
		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): newSessionButtonContainer → ${newSessionButtonContainer}`);
		const newSessionButton = this._register(new Button(newSessionButtonContainer, { ...defaultButtonStyles, secondary: true }));
		newSessionButton.label = localize('newSession', "New Session");
		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): newSessionButton → ${newSessionButton}`);
		const createNewChat = () => this.commandService.executeCommand(ACTION_ID_NEW_CHAT, this.getActionsContext());
		this._register(newSessionButton.onDidClick(createNewChat));

		// Sessions Control
		this.sessionsControlContainer = append(sessionsContainer, $('.agent-sessions-control-container'));
		const sessionsControl = this.sessionsControl = this._register(this.instantiationService.createInstance(AgentSessionsControl, this.sessionsControlContainer, {
			source: 'chatViewPane',
			filter: sessionsFilter,
			overrideStyles: this.getLocationBasedColors().listOverrideStyles,
			createNewChat,
			getHoverPosition: () => this.getSessionHoverPosition(),
			trackActiveEditorSession: () => {
				return !this._widget || this._widget.isEmpty(); // only track and reveal if chat widget is empty
			},
			overrideSessionOpenOptions: openEvent => {
				if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked && !openEvent.sideBySide) {
					return { ...openEvent, editorOptions: { ...openEvent.editorOptions, preserveFocus: false /* focus the chat widget when opening from stacked sessions viewer since this closes the stacked viewer */ } };
				}
				return openEvent;
			},
		}));
		this._register(this.onDidChangeBodyVisibility(visible => sessionsControl.setVisible(visible)));

		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsControl → ${sessionsControl}`);
		sessionsToolbar.context = sessionsControl;

		consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): sessionsToolbar.context → ${sessionsToolbar.context}`);
		// Refresh sessions when window gets focus to compensate for missing events
		this._register(this.hostService.onDidChangeFocus(hasFocus => {
			const startTime: number = Date.now();
			if (hasFocus) {
				sessionsControl.refresh();
			}
		}));
		consoleObservableLogger.info(`createSessionsControl(parent)=${parent}: database operation took ${Date.now() - startTime} ms`);

		// Deal with orientation configuration
		this._register(Event.runAndSubscribe(Event.filter(this.configurationService.onDidChangeConfiguration, e => e.affectsConfiguration(ChatConfiguration.ChatViewSessionsOrientation)), e => {
			const newSessionsViewerOrientationConfiguration = this.configurationService.getValue<'stacked' | 'sideBySide' | unknown>(ChatConfiguration.ChatViewSessionsOrientation);
			consoleObservableLogger.debug(`createSessionsControl(parent=${parent}): newSessionsViewerOrientationConfiguration → ${newSessionsViewerOrientationConfiguration}`);
			this.doUpdateConfiguredSessionsViewerOrientation(newSessionsViewerOrientationConfiguration, { updateConfiguration: false, layout: !!e });
		}));

		return sessionsControl;
	}

	getSessionsViewerOrientation(): AgentSessionsViewerOrientation {
		consoleObservableLogger.debug('>>> Entering getSessionsViewerOrientation()');
		consoleObservableLogger.debug('<<< Exiting getSessionsViewerOrientation()');
		return this.sessionsViewerOrientation;
	}

	updateConfiguredSessionsViewerOrientation(orientation: 'stacked' | 'sideBySide' | unknown): void {
		consoleObservableLogger.debug(`>>> Entering updateConfiguredSessionsViewerOrientation(orientation=${orientation})`);
		consoleObservableLogger.debug(`<<< Exiting updateConfiguredSessionsViewerOrientation(orientation=${orientation})`);
		return this.doUpdateConfiguredSessionsViewerOrientation(orientation, { updateConfiguration: true, layout: true });
	}

	private doUpdateConfiguredSessionsViewerOrientation(orientation: 'stacked' | 'sideBySide' | unknown, options: { updateConfiguration: boolean; layout: boolean }): void {
		const oldSessionsViewerOrientationConfiguration = this.sessionsViewerOrientationConfiguration;

		let validatedOrientation: 'stacked' | 'sideBySide';
		if (orientation === 'stacked' || orientation === 'sideBySide') {
			consoleObservableLogger.debug(`>>> Entering doUpdateConfiguredSessionsViewerOrientation(orientation=${orientation},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting doUpdateConfiguredSessionsViewerOrientation(orientation=${orientation},options=${options})`);
			validatedOrientation = orientation;
		} else {
			validatedOrientation = 'sideBySide'; // default
		}
		this.sessionsViewerOrientationConfiguration = validatedOrientation;

		consoleObservableLogger.debug(`doUpdateConfiguredSessionsViewerOrientation(orientation=${orientation},options=${options}): this.sessionsViewerOrientationConfiguration → ${this.sessionsViewerOrientationConfiguration}`);
		if (oldSessionsViewerOrientationConfiguration === this.sessionsViewerOrientationConfiguration) {
			return; // no change from our existing config
		}

		if (options.updateConfiguration) {
			this.configurationService.updateValue(ChatConfiguration.ChatViewSessionsOrientation, validatedOrientation);
		}

		if (options.layout) {
			this.relayout();
		}
	}

	private updateSessionsControlVisibility(): { changed: boolean; visible: boolean } {
		if (!this.sessionsContainer || !this.viewPaneContainer) {
			consoleObservableLogger.debug('>>> Entering updateSessionsControlVisibility()');
			consoleObservableLogger.debug('<<< Exiting updateSessionsControlVisibility()');
			return { changed: false, visible: false };
		}

		let newSessionsContainerVisible: boolean;
		if (!this.configurationService.getValue<boolean>(ChatConfiguration.ChatViewSessionsEnabled)) {
			newSessionsContainerVisible = false; // disabled in settings
		} else {

			// Sessions control: stacked
			if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
				newSessionsContainerVisible =
					(!!this.chatEntitlementService.sentiment.completed || this.chatEntitlementService.hasByokModels) &&					// chat is setup (otherwise make room for terms and welcome)
					(!this._widget || (this._widget.isEmpty() && !!this._widget.viewModel && !this._widget.viewModel.model.title)) &&	// chat widget empty (but not when model is loading or has a title)
					this._sessionsListSuppressionCount === 0 &&																			// not mid-transition (a slow session transiently shows an empty widget)
					!this.welcomeController?.isShowingWelcome.get();																	// welcome not showing
			}

			// Sessions control: sidebar
			else {
				newSessionsContainerVisible =
					!this.welcomeController?.isShowingWelcome.get() &&													// welcome not showing
					!!this.lastDimensions && this.lastDimensions.width >= ChatViewPane.SESSIONS_SIDEBAR_VIEW_MIN_WIDTH;	// has sessions or is showing all sessions
			}
		}

		this.viewPaneContainer.classList.toggle('has-sessions-control', newSessionsContainerVisible);

		const sessionsContainerVisible = this.sessionsContainer.style.display !== 'none';
		consoleObservableLogger.debug(`updateSessionsControlVisibility(): sessionsContainerVisible → ${sessionsContainerVisible}`);
		setVisibility(newSessionsContainerVisible, this.sessionsContainer);
		this.sessionsViewerVisible = newSessionsContainerVisible;
		this.sessionsViewerVisibilityContext.set(newSessionsContainerVisible);

		consoleObservableLogger.debug(`updateSessionsControlVisibility(): this.sessionsViewerVisible → ${this.sessionsViewerVisible}`);
		return {
			changed: sessionsContainerVisible !== newSessionsContainerVisible,
			visible: newSessionsContainerVisible
		};
	}

	private refreshSessionsControlVisibility(): void {
		const { changed } = this.updateSessionsControlVisibility();
		if (changed) {
			consoleObservableLogger.debug('>>> Entering refreshSessionsControlVisibility()');
			this.relayout();
			consoleObservableLogger.debug('<<< Exiting refreshSessionsControlVisibility()');
		}
	}

	/**
	 * Suppresses the sessions list until the returned disposable is disposed.
	 * Used to span a whole session transition (e.g. a "Continue in…" migration:
	 * load → materializing send → rebind) so the transiently-empty widget never
	 * falls back to the list.
	 */
	beginSessionsListSuppression(): IDisposable {
		this._sessionsListSuppressionCount++;
		this.refreshSessionsControlVisibility();
		return toDisposable(() => {
		consoleObservableLogger.debug('>>> Entering beginSessionsListSuppression()');
			this._sessionsListSuppressionCount--;
			this.refreshSessionsControlVisibility();
		});
		consoleObservableLogger.debug('<<< Exiting beginSessionsListSuppression()');
	}

	getFocusedSessions(): IAgentSession[] {
		consoleObservableLogger.debug('>>> Entering getFocusedSessions()');
		consoleObservableLogger.debug('<<< Exiting getFocusedSessions()');
		return this.sessionsControl?.getFocus() ?? [];
	}

	//#endregion

	//#region Chat Control

	private static readonly MIN_CHAT_WIDGET_HEIGHT = 116;

	private _widget!: ChatWidget;
	get widget(): ChatWidget { return this._widget; }

	private titleControl: ChatViewTitleControl | undefined;

	private createChatControl(parent: HTMLElement): ChatWidget {
		const chatControlsContainer = append(parent, $('.chat-controls-container'));
		consoleObservableLogger.debug(`createChatControl(parent=${parent}): chatControlsContainer → ${chatControlsContainer}`);

		const locationBasedColors = this.getLocationBasedColors();
		consoleObservableLogger.debug(`createChatControl(parent=${parent}): locationBasedColors → ${locationBasedColors}`);

		const editorOverflowWidgetsDomNode = this.layoutService.getContainer(getWindow(chatControlsContainer)).appendChild($('.chat-editor-overflow.monaco-editor'));
		consoleObservableLogger.debug(`createChatControl(parent=${parent}): editorOverflowWidgetsDomNode → ${editorOverflowWidgetsDomNode}`);
		this._register(toDisposable(() => editorOverflowWidgetsDomNode.remove()));

		// Chat Title
		this.createChatTitleControl(chatControlsContainer);

		// Chat Widget
		const scopedInstantiationService = this._register(this.instantiationService.createChild(new ServiceCollection([IContextKeyService, this.scopedContextKeyService])));
		this._widget = this._register(scopedInstantiationService.createInstance(
			ChatWidget,
			ChatAgentLocation.Chat,
			{ viewId: this.id },
			{
				autoScroll: mode => mode !== ChatModeKind.Ask,
				renderFollowups: true,
				supportsFileReferences: true,
				clear: () => this.clear(),
				enableFind: true,
				rendererOptions: {
					renderTextEditsAsSummary: (uri) => {
						consoleObservableLogger.debug(`>>> Entering createChatControl(parent=${parent})`);
						consoleObservableLogger.debug(`<<< Exiting createChatControl(parent=${parent})`);
						return true;
					},
					referencesExpandedWhenEmptyResponse: false,
					progressMessageAtBottomOfResponse: mode => mode !== ChatModeKind.Ask,
				},
				editorOverflowWidgetsDomNode,
				enableImplicitContext: true,
				enableWorkingSet: 'explicit',
				supportsChangingModes: true,
				dndContainer: parent,
			},
			{
				listForeground: SIDE_BAR_FOREGROUND,
				listBackground: locationBasedColors.background,
				overlayBackground: locationBasedColors.overlayBackground,
				inputEditorBackground: locationBasedColors.background,
				resultEditorBackground: editorBackground,
			}));
		this._widget.render(chatControlsContainer, parent);

		const updateWidgetVisibility = (reader?: IReader) => this._widget.setVisible(this.isBodyVisible() && !this.welcomeController?.isShowingWelcome.read(reader));
		this._register(this.onDidChangeBodyVisibility(() => updateWidgetVisibility()));
		this._register(autorun(reader => updateWidgetVisibility(reader)));

		return this._widget;
	}

	private createChatTitleControl(parent: HTMLElement): void {
		this.titleControl = this._register(this.instantiationService.createInstance(ChatViewTitleControl,
			parent,
			{
				focusChat: () => this._widget.focusInput()
			}
		));

		this._register(this.titleControl.onDidChangeHeight(() => {
			consoleObservableLogger.debug(`>>> Entering createChatTitleControl(parent=${parent})`);
			this.relayout();
			consoleObservableLogger.debug(`<<< Exiting createChatTitleControl(parent=${parent})`);
		}));
	}

	//#endregion

	private registerControlsListeners(sessionsControl: AgentSessionsControl, chatWidget: ChatWidget, welcomeController: ChatViewWelcomeController): void {

		// Sessions control visibility is impacted by multiple things:
		// - chat widget being in empty state or showing a chat
		// - extensions provided welcome view showing or not
		// - configuration setting
		// - `hasByokModels` flipping (BYOK models becoming available or going away)
		const hasByokModelsContextKeys = new Set([ChatEntitlementContextKeys.hasByokModels.key]);
		this._register(Event.any(
			chatWidget.onDidChangeEmptyState,
			Event.fromObservable(welcomeController.isShowingWelcome),
			Event.filter(this.configurationService.onDidChangeConfiguration, e => e.affectsConfiguration(ChatConfiguration.ChatViewSessionsEnabled)),
			Event.filter(this.contextKeyService.onDidChangeContext, e => e.affectsSome(hasByokModelsContextKeys))
		)(() => {
			consoleObservableLogger.debug(`>>> Entering registerControlsListeners(sessionsControl=${sessionsControl},chatWidget=${chatWidget},welcomeController=${welcomeController})`);
			if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
				sessionsControl.clearFocus(); // improve visual appearance when switching visibility by clearing focus
			}
			const { changed: visibilityChanged } = this.updateSessionsControlVisibility();
			if (visibilityChanged) {
				this.relayout();
			consoleObservableLogger.debug(`<<< Exiting registerControlsListeners(sessionsControl=${sessionsControl},chatWidget=${chatWidget},welcomeController=${welcomeController})`);
			}
		}));

		// Track the active chat model and reveal it in the sessions control if side-by-side
		this._register(chatWidget.onDidChangeViewModel(() => {
			const model = chatWidget.viewModel?.model;
			this.titleControl?.update(model);
			this._currentSessionResource.set(chatWidget.viewModel?.sessionResource, undefined);

			if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
				return; // only reveal in side-by-side mode
			}

			const sessionResource = chatWidget.viewModel?.sessionResource;
			if (sessionResource) {
				const revealed = sessionsControl.reveal(sessionResource);
				consoleObservableLogger.debug(`registerControlsListeners(sessionsControl=${sessionsControl},chatWidget=${chatWidget},welcomeController=${welcomeController}): revealed → ${revealed}`);
				if (!revealed) {
					// Session doesn't exist in the list yet (e.g., new untitled session),
					// clear the selection so the list doesn't show stale selection
					sessionsControl.clearFocus();
				}
			}
		}));

		// When sessions change (e.g., after first message in a new session)
		// reveal it unless the user is interacting with the list already
		this._register(this.agentSessionsService.model.onDidChangeSessions(() => {
			if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
				return; // only reveal in side-by-side mode
			}

			if (sessionsControl.hasFocusOrSelection()) {
				return; // do not reveal if user is interacting with sessions control
			}

			const sessionResource = chatWidget.viewModel?.sessionResource;
			if (sessionResource) {
				sessionsControl.reveal(sessionResource);
			}
		}));

		// When the currently displayed session is archived, start a new session
		this._register(this.agentSessionsService.model.onDidChangeSessionArchivedState(e => {
			if (e.isArchived()) {
				const currentSessionResource = chatWidget.viewModel?.sessionResource;
				if (currentSessionResource && isEqual(currentSessionResource, e.resource)) {
					this.clear();
				}
			}
		}));

		// When showing sessions stacked, adjust the height of the sessions list to make room for chat input
		this._register(autorun(reader => {
			chatWidget.inputPart.height.read(reader);
			if (this.sessionsViewerVisible && this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
				this.relayoutForInputHeight();
			}
		}));

		// Show progress badge when the current session is in progress
		const progressBadgeDisposables = this._register(new MutableDisposable<DisposableStore>());
		consoleObservableLogger.debug(`registerControlsListeners(sessionsControl=${sessionsControl},chatWidget=${chatWidget},welcomeController=${welcomeController}): progressBadgeDisposables → ${progressBadgeDisposables}`);
		const updateProgressBadge = () => {
			consoleObservableLogger.debug('>>> Entering updateProgressBadge()');
			progressBadgeDisposables.value = new DisposableStore();

			if (!this.configurationService.getValue<boolean>(ChatConfiguration.ChatViewProgressBadgeEnabled)) {
				this.activityBadge.clear();
				return;
			}

			const model = chatWidget.viewModel?.model;
			if (model) {
				progressBadgeDisposables.value.add(autorun(reader => {
					if (model.requestInProgress.read(reader)) {
						this.activityBadge.value = this.activityService.showViewActivity(this.id, {
							badge: new ProgressBadge(() => localize('sessionInProgress', "Agent Session in Progress"))
						});
					} else {
						this.activityBadge.clear();
					}
				}));
			} else {
				this.activityBadge.clear();
			}
			consoleObservableLogger.debug('<<< Exiting updateProgressBadge()');
		};
		this._register(chatWidget.onDidChangeViewModel(() => updateProgressBadge()));
		this._register(Event.filter(this.configurationService.onDidChangeConfiguration, e => e.affectsConfiguration(ChatConfiguration.ChatViewProgressBadgeEnabled))(() => updateProgressBadge()));
		updateProgressBadge();
	}

	private setupContextMenu(parent: HTMLElement): void {
		this._register(addDisposableListener(parent, EventType.CONTEXT_MENU, e => {
			consoleObservableLogger.debug(`>>> Entering setupContextMenu(parent=${parent})`);
			EventHelper.stop(e, true);
			consoleObservableLogger.debug(`<<< Exiting setupContextMenu(parent=${parent})`);

			this.contextMenuService.showContextMenu({
				menuId: MenuId.ChatWelcomeContext,
				contextKeyService: this.contextKeyService,
				getAnchor: () => new StandardMouseEvent(getWindow(parent), e)
			});
		}));
	}

	//#region Model Management

	private applyModel(): void {
		// Make the initial session resolution cancelable so an explicit request
		// (e.g. New Local Chat via `startNewLocalSession`) can preempt a slow /
		// blocking default-provider resolution instead of waiting for it.
		// Cancel any previous in-flight resolution first: assigning to the
		// MutableDisposable only disposes the old source, and disposing a
		// CancellationTokenSource does not cancel it.
		this._applyModelCts.value?.cancel();
		const cts = this._applyModelCts.value = new CancellationTokenSource();
		this.restoringSession = this._applyModel(cts.token).catch(err => {
			consoleObservableLogger.debug('>>> Entering applyModel()');
			if (!isCancellationError(err)) {
				consoleObservableLogger.error('Exception in applyModel()');
				this.logService.error('ChatViewPane#applyModel failed', err);
			}
		});
		this.restoringSession.finally(() => this.restoringSession = undefined);
	}

	private async _applyModel(token: CancellationToken): Promise<void> {
		const modelRef = await this.acquireTransferredOrPersistedSession(token, 'ChatViewPane#applyModel');
		await this.showModel(token, modelRef, true, !modelRef);
	}

	/**
	 * Force-start a new local chat session in the view, bypassing the
	 * default-provider override applied by `showModel()`. Used by the
	 * picker when the user explicitly selects "Local", and by New Local Chat.
	 */
	async startNewLocalSession(): Promise<IChatModel | undefined> {
		consoleObservableLogger.debug('>>> Entering startNewLocalSession()');
		// Preempt any in-flight initial session resolution (e.g. the computed
		// default provider). Without this, opening the view kicks off a default
		// resolution that, when the default is a non-local harness, blocks on
		// agent host activation; canceling it lets this explicit local request
		// win immediately.
		this._applyModelCts.value?.cancel();
		const ref = this.chatService.startNewLocalSession(ChatAgentLocation.Chat, { debugOwner: 'ChatViewPane#startNewLocalSession' });
		consoleObservableLogger.debug('<<< Exiting startNewLocalSession()');
		return this.showModel(CancellationToken.None, ref);
	}

	/**
	 * When the remembered or computed default session type is a non-local
	 * provider (for example when the agent host is enabled), return a new session
	 * reference for it instead of the built-in local provider. Returns
	 * `undefined` to fall back to `startNewLocalSession`.
	 */
	private async acquireDefaultNewSession(token: CancellationToken): Promise<IChatModelReference | undefined> {
		const workspace = this.workspaceContextService.getWorkspace();
		const defaultType = getDefaultNewChatSessionType(this.configurationService, this.chatSessionsService, this.storageService, workspace, this.agentHostEnablementService.enabled.get(), undefined, this.agentHostEnablementService.managedSandboxEnforced.get());
		if (defaultType === localChatSessionType) {
			return undefined;
		}
		const resource = getDefaultNewChatSessionResource(this.configurationService, this.chatSessionsService, this.storageService, workspace, this.agentHostEnablementService.enabled.get(), undefined, this.agentHostEnablementService.managedSandboxEnforced.get());
		try {
			return await this.chatService.acquireOrLoadSession(resource, ChatAgentLocation.Chat, token, 'ChatViewPane#acquireDefaultNewSession');
		} catch (error) {
			// A cancellation means the caller (e.g. `startNewLocalSession`)
			// deliberately preempted this resolution; propagate it so the
			// initial `applyModel` bails instead of creating a fallback session.
			if (isCancellationError(error)) {
				throw error;
			}
			this.logService.warn(`[ChatViewPane] Failed to acquire default agent-host session, falling back to local`, error);
			return undefined;
		}
	}

	private async acquireTransferredOrPersistedSession(token: CancellationToken, debugOwner: string): Promise<IChatModelReference | undefined> {
		const sessionResource = this.getTransferredOrPersistedSessionInfo();
		if (!sessionResource) {
			return undefined;
		}

		const modelRef = await this.chatService.acquireOrLoadSession(sessionResource, ChatAgentLocation.Chat, token, debugOwner);
		if (!modelRef) {
			return undefined;
		}

		if (this.shouldSkipRestoredLocalSession(sessionResource, modelRef.object)) {
			modelRef.dispose();
			return undefined;
		}

		consoleObservableLogger.debug(`<<< Exiting acquireTransferredOrPersistedSession(token=<redacted>,debugOwner=${debugOwner})`);
		return modelRef;
	}

	private shouldSkipRestoredLocalSession(sessionResource: URI, model: IChatModel): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldSkipRestoredLocalSession(sessionResource=${sessionResource},model=${model})`);
		const workspace = this.workspaceContextService.getWorkspace();
		consoleObservableLogger.debug(`shouldSkipRestoredLocalSession(sessionResource=${sessionResource},model=${model}): workspace → ${workspace}`);
		const defaultType = getDefaultNewChatSessionType(this.configurationService, this.chatSessionsService, this.storageService, workspace, this.agentHostEnablementService.enabled.get(), undefined, this.agentHostEnablementService.managedSandboxEnforced.get());
		consoleObservableLogger.debug(`shouldSkipRestoredLocalSession(sessionResource=${sessionResource},model=${model}): defaultType → ${defaultType}`);
		consoleObservableLogger.debug(`<<< Exiting shouldSkipRestoredLocalSession(sessionResource=${sessionResource},model=${model})`);
		return defaultType !== localChatSessionType
			&& getChatSessionType(sessionResource) === localChatSessionType
			&& !model.hasRequests;
	}

	private async showModel(token: CancellationToken, modelRef?: IChatModelReference | undefined, startNewSession = true, ignoreTransferredSession = false, inputBeforeLoad?: string): Promise<IChatModel | undefined> {
		const oldModelResource = this._widget.viewModel?.sessionResource;
		if (oldModelResource) {
			this.widgetViewStates.set(getComparisonKey(oldModelResource), this._widget.getViewState());
		}
		this.modelRef.value = undefined;

		// Baseline draft for preserving text typed during loading. `loadSession`
		// opens its load window before calling us, so it passes its own baseline;
		// otherwise this call's own await is the load window. See #325323.
		const baselineInput = inputBeforeLoad ?? this._widget?.getInput() ?? '';

		let ref: IChatModelReference | undefined;
		if (startNewSession) {
			if (modelRef) {
				ref = modelRef;
			} else if (!ignoreTransferredSession && this.chatService.transferredSessionResource) {
				ref = await this.chatService.acquireOrLoadSession(this.chatService.transferredSessionResource, ChatAgentLocation.Chat, token, 'ChatViewPane#showModel');
			} else {
				ref = await this.acquireDefaultNewSession(token) ?? this.chatService.startNewLocalSession(ChatAgentLocation.Chat, { debugOwner: 'ChatViewPane#showModel' });
			}
			if (!ref) {
				throw new Error('Could not start chat session');
			}
		}

		if (token.isCancellationRequested) {
			ref?.dispose();
			return undefined;
		}

		this.modelRef.value = ref;
		const model = ref?.object;

		if (model) {
			await this.updateWidgetLockState(getChatSessionType(model.sessionResource)); // Update widget lock state based on session type

			if (token.isCancellationRequested) {
				this.modelRef.value = undefined;
				return undefined;
			}

			// remember as model to restore in view state
			this.viewState.sessionResource = model.sessionResource;
		}

		if (model) {
			setModelPreservingInputTypedWhileLoading(this._widget, baselineInput, () => this._widget.setModel(model));
			const widgetViewState = this.widgetViewStates.get(getComparisonKey(model.sessionResource));
			if (widgetViewState) {
				this._widget.restoreViewState(widgetViewState);
			}
		} else {
			this._widget.setModel(model);
		}

		// Update title control
		this.titleControl?.update(model);

		// Update the toolbar context with new sessionId
		this.updateActions();

		// Mark the old model as read when closing unless explicitly marked unread.
		// Deferred because setRead fires _onDidChangeSessions which synchronously
		// re-renders the sessions list (~250ms), and that doesn't need to block
		// the new chat from displaying.
		if (oldModelResource) {
			const capturedOldResource = oldModelResource;
			this._register(disposableTimeout(() => {
				const oldSession = this.agentSessionsService.model.getSession(capturedOldResource);
				if (oldSession && !oldSession.isMarkedUnread()) {
					oldSession.setRead(true);
				}
			}, 0));
		}

		return model;
	}

	private async updateWidgetLockState(sessionType: string): Promise<void> {
		if (sessionType === localChatSessionType) {
			consoleObservableLogger.debug(`>>> Entering updateWidgetLockState(sessionType=${sessionType})`);
			this._widget.unlockFromCodingAgent();
			consoleObservableLogger.error(`Exception in updateWidgetLockState(sessionType=${sessionType}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting updateWidgetLockState(sessionType=${sessionType})`);
			return;
		}

		let canResolve = false;
		consoleObservableLogger.debug(`updateWidgetLockState(sessionType=${sessionType}): canResolve → ${canResolve}`);
		try {
			canResolve = await this.chatSessionsService.canResolveChatSession(sessionType);
		} catch (error) {
			this.logService.warn(`Failed to resolve chat session type '${sessionType}' for locking`, error);
		}

		if (!canResolve) {
			this._widget.unlockFromCodingAgent();
			return;
		}

		const contribution = this.chatSessionsService.getChatSessionContribution(sessionType);
		consoleObservableLogger.debug(`updateWidgetLockState(sessionType=${sessionType}): contribution → ${contribution}`);
		if (contribution) {
			this._widget.lockToCodingAgent(contribution.name, contribution.displayName, sessionType, contribution.agentHostProviderId);
		} else {
			this._widget.unlockFromCodingAgent();
		}
	}

	private async clear(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering clear()');
		// Cancel any in-flight loadSession call to prevent it from
		// overwriting the fresh session we are about to create.
		this.loadSessionCts.value?.cancel();

		// Grab the widget's latest view state because it will be loaded back into the widget
		this.updateViewState();
		await this.showModel(CancellationToken.None);

		// Update the toolbar context with new sessionId
		this.updateActions();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	async loadSession(sessionResource: URI): Promise<IChatModel | undefined> {
		const t0 = Date.now();
		consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): t0 → ${t0}`);
		this.logService.trace(`[ChatViewPane] loadSession start uri=${sessionResource.toString()}`);

		// Capture the input draft up front: the load window (clear + acquire below)
		// opens before `showModel` binds, so text typed during loading must be
		// baselined here to be preserved rather than erased. See #325323.
		const inputBeforeLoad = this._widget?.getInput() ?? '';
		consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): inputBeforeLoad → ${inputBeforeLoad}`);

		// Cancel any in-flight loadSession call so the last one always wins
		this.loadSessionCts.value?.cancel();
		const cts = this.loadSessionCts.value = new CancellationTokenSource();
		consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): cts → ${cts}`);
		const token = cts.token;

		// Wait for any in-progress session restore (e.g. from onDidChangeAgents)
		// to finish first, so our showModel call is guaranteed to be the last one.
		if (this.restoringSession) {
			consoleObservableLogger.debug(`>>> Entering loadSession(sessionResource=${sessionResource})`);
			consoleObservableLogger.error(`Exception in loadSession(sessionResource=${sessionResource}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting loadSession(sessionResource=${sessionResource})`);
			await this.restoringSession;
		}

		if (token.isCancellationRequested) {
			this.logService.trace(`[ChatViewPane] loadSession done total=${Date.now() - t0}ms uri=${sessionResource.toString()} cancelled=true phase=preAcquire`);
			return undefined;
		}

		return this.progressService.withProgress({ location: ChatViewId, delay: 200 }, async () => {
			let queue: Promise<void> = Promise.resolve();

			// A delay here to avoid blinking because only Cloud sessions are slow, most others are fast
			const clearWidget = disposableTimeout(() => {
				// Only clear the current model if this loadSession call is still the active one
				// and has not been cancelled. This preserves the "last call wins" behavior.
				if (token.isCancellationRequested || this.loadSessionCts.value !== cts) {
					return;
				}
				// clear current model without starting a new one
				queue = this.showModel(token, undefined, false).then(() => { });
			}, 100);
			const clearWidgetCancellationListener = token.onCancellationRequested(() => clearWidget.dispose());
			consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): clearWidget → ${clearWidget}`);
			consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): clearWidgetCancellationListener → ${clearWidgetCancellationListener}`);

			try {
				const newModelRef = await this.chatService.acquireOrLoadSession(sessionResource, ChatAgentLocation.Chat, token, 'ChatViewPane#loadSession');
				consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): newModelRef → ${newModelRef}`);
				clearWidget.dispose();
				await queue;

				if (token.isCancellationRequested) {
					newModelRef?.dispose();
					this.logService.trace(`[ChatViewPane] loadSession done total=${Date.now() - t0}ms uri=${sessionResource.toString()} cancelled=true phase=postAcquire`);
					return undefined;
				}

				const result = await this.showModel(token, newModelRef, true, false, inputBeforeLoad);
				this.logService.trace(`[ChatViewPane] loadSession done total=${Date.now() - t0}ms uri=${sessionResource.toString()}`);
				return result;
			} catch (err) {
				clearWidget.dispose();
				await queue;

				if (token.isCancellationRequested) {
					this.logService.trace(`[ChatViewPane] loadSession done total=${Date.now() - t0}ms uri=${sessionResource.toString()} cancelled=true phase=error`);
					return undefined;
				}

				// Recover by starting a fresh empty session so the widget
				// is not left in a broken state without title or back button.
				this.logService.error(`Failed to load chat session '${sessionResource.toString()}'`, err);
				this.notificationService.error(localize('chat.loadSessionFailed', "Failed to open chat session: {0}", toErrorMessage(err)));
				const result = await this.showModel(token, undefined, true, false, inputBeforeLoad);
				consoleObservableLogger.debug(`loadSession(sessionResource=${sessionResource}): result → ${result}`);
				this.logService.trace(`[ChatViewPane] loadSession done total=${Date.now() - t0}ms uri=${sessionResource.toString()} error=true`);
				return result;
			} finally {
				clearWidgetCancellationListener.dispose();
			}
		});
	}

	//#endregion

	override focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		super.focus();

		this.focusInput();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	focusInput(): void {
		consoleObservableLogger.debug('>>> Entering focusInput()');
		this._widget.focusInput();
		consoleObservableLogger.debug('<<< Exiting focusInput()');
	}

	focusSessions(): boolean {
		if (this.sessionsContainer?.style.display === 'none') {
			consoleObservableLogger.debug('>>> Entering focusSessions()');
			consoleObservableLogger.debug('<<< Exiting focusSessions()');
			return false; // not visible
		}

		this.sessionsControl?.focus();

		return true;
	}

	//#region Layout

	private layoutingBody = false;

	private relayout(): void {
		if (!this._widget?.visible) {
			consoleObservableLogger.debug('>>> Entering relayout()');
			consoleObservableLogger.debug('<<< Exiting relayout()');
			return;
		}

		if (this.lastDimensions) {
			this.layoutBody(this.lastDimensions.height, this.lastDimensions.width);
		}
	}

	private relayoutForInputHeight(): void {
		if (this.layoutingBody || !this._widget?.visible || !this.lastDimensions) {
			consoleObservableLogger.debug('>>> Entering relayoutForInputHeight()');
			consoleObservableLogger.debug('<<< Exiting relayoutForInputHeight()');
			return;
		}

		this.layoutChatAndSessions(this.lastDimensions.height, this.lastDimensions.width, false);
	}

	protected override layoutBody(height: number, width: number): void {
		if (this.layoutingBody) {
			consoleObservableLogger.debug(`>>> Entering layoutBody(height=${height},width=${width})`);
			consoleObservableLogger.debug(`<<< Exiting layoutBody(height=${height},width=${width})`);
			return; // prevent re-entrancy
		}

		this.layoutingBody = true;
		try {
			consoleObservableLogger.debug(`layoutBody(height=${height},width=${width}): this.layoutingBody → ${this.layoutingBody}`);
			this.doLayoutBody(height, width);
		} finally {
			this.layoutingBody = false;
		}
	}

	private doLayoutBody(height: number, width: number): void {
		consoleObservableLogger.debug(`>>> Entering doLayoutBody(height=${height},width=${width})`);
		super.layoutBody(height, width);

		this.lastDimensions = { height, width };
		this.layoutChatAndSessions(height, width, true);
		consoleObservableLogger.debug(`doLayoutBody(height=${height},width=${width}): this.lastDimensions → ${this.lastDimensions}`);
	}

	private layoutChatAndSessions(height: number, width: number, layoutInput: boolean): void {
		let remainingHeight = height;
		const remainingWidth = width;

		// Voice bar is now inside the input container, no separate height deduction needed

		// Title Control
		const titleHeight = this.titleControl?.getHeight() ?? 0;
		consoleObservableLogger.debug(`layoutChatAndSessions(height=${height},width=${width},layoutInput=${layoutInput}): titleHeight → ${titleHeight}`);
		remainingHeight -= titleHeight;

		// Sessions Control
		const { heightReduction, widthReduction } = this.layoutSessionsControl(remainingHeight, remainingWidth);

		// In stacked mode the sessions viewer sits above the chat widget, so the
		// widget's layout height is reduced by `heightReduction`. However, the input
		// part's max-height needs to be based on the full `remainingHeight` (before
		// the sessions viewer deduction) so the input can grow freely. As the input
		// grows, an autorun triggers relayout which shrinks the sessions viewer,
		// giving the widget more space and converging to the right sizes.
		const inputMaxHeight = this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked ? remainingHeight : undefined;

		// Chat Widget
		if (layoutInput) {
			consoleObservableLogger.debug(`>>> Entering layoutChatAndSessions(height=${height},width=${width},layoutInput=${layoutInput})`);
			this._widget.setInputPartMaxHeightOverride(inputMaxHeight);
			consoleObservableLogger.debug(`<<< Exiting layoutChatAndSessions(height=${height},width=${width},layoutInput=${layoutInput})`);
			this._widget.layout(remainingHeight - heightReduction, remainingWidth - widthReduction);
		} else {
			layoutChatWidgetForInputHeight(this._widget, inputMaxHeight, remainingHeight - heightReduction, remainingWidth - widthReduction);
		}

		// Remember last dimensions per orientation
		this.lastDimensionsPerOrientation.set(this.sessionsViewerOrientation, { height, width });
	}

	private layoutSessionsControl(height: number, width: number): { heightReduction: number; widthReduction: number } {
		let heightReduction = 0;
		consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): heightReduction → ${heightReduction}`);
		let widthReduction = 0;

		if (!this.sessionsContainer || !this.sessionsControlContainer || !this.sessionsControl || !this.viewPaneContainer || !this.sessionsTitleContainer || !this.sessionsTitle) {
			consoleObservableLogger.debug(`>>> Entering layoutSessionsControl(height=${height},width=${width})`);
			consoleObservableLogger.debug(`<<< Exiting layoutSessionsControl(height=${height},width=${width})`);
			return { heightReduction, widthReduction };
		}

		const oldSessionsViewerOrientation = this.sessionsViewerOrientation;
		let newSessionsViewerOrientation: AgentSessionsViewerOrientation;
		switch (this.sessionsViewerOrientationConfiguration) {
			// Stacked
			case 'stacked':
				newSessionsViewerOrientation = AgentSessionsViewerOrientation.Stacked;
				break;
			// Update orientation based on available width
			default:
				newSessionsViewerOrientation = width >= ChatViewPane.SESSIONS_SIDEBAR_VIEW_MIN_WIDTH ? AgentSessionsViewerOrientation.SideBySide : AgentSessionsViewerOrientation.Stacked;
		}

		this.sessionsViewerOrientation = newSessionsViewerOrientation;

		consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): this.sessionsViewerOrientation → ${this.sessionsViewerOrientation}`);
		if (newSessionsViewerOrientation === AgentSessionsViewerOrientation.SideBySide) {
			this.viewPaneContainer.classList.toggle('sessions-control-orientation-sidebyside', true);
			this.viewPaneContainer.classList.toggle('sessions-control-orientation-stacked', false);
			this.sessionsViewerOrientationContext.set(AgentSessionsViewerOrientation.SideBySide);
		} else {
			this.viewPaneContainer.classList.toggle('sessions-control-orientation-sidebyside', false);
			this.viewPaneContainer.classList.toggle('sessions-control-orientation-stacked', true);
			this.sessionsViewerOrientationContext.set(AgentSessionsViewerOrientation.Stacked);
		}

		if (oldSessionsViewerOrientation !== this.sessionsViewerOrientation) {
			const updatePromise = this.sessionsControl.update(); // Changing orientation has an impact to grouping, so we need to update
			consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): updatePromise → ${updatePromise}`);

			// Switching to side-by-side, reveal the current session after elements have loaded
			if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.SideBySide) {
				updatePromise.then(didUpdate => {
					if (!didUpdate) {
						return;
					}

					const sessionResource = this._widget?.viewModel?.sessionResource;
					if (sessionResource) {
						this.sessionsControl?.reveal(sessionResource);
					}
				});
			}
		}

		// Ensure visibility is in sync before we layout
		const { visible: sessionsContainerVisible } = this.updateSessionsControlVisibility();

		// Handle Sash (only visible in side-by-side)
		if (!sessionsContainerVisible || this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
			this.sessionsViewerSashDisposables.clear();
			this.sessionsViewerSash = undefined;
		} else if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.SideBySide) {
			consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): this.sessionsViewerSash → ${this.sessionsViewerSash}`);
			if (!this.sessionsViewerSashDisposables.value && this.viewPaneContainer) {
				this.createSessionsViewerSash(this.viewPaneContainer, height, width);
			}
		}

		if (!sessionsContainerVisible) {
			return { heightReduction: 0, widthReduction: 0 };
		}

		const sessionsTitleHeight = this.sessionsTitleContainer.offsetHeight;
		let availableSessionsHeight = height - sessionsTitleHeight;
		consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): availableSessionsHeight → ${availableSessionsHeight}`);
		let reservedChatWidgetHeight = 0;
		consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): reservedChatWidgetHeight → ${reservedChatWidgetHeight}`);
		if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.Stacked) {
			reservedChatWidgetHeight = Math.max(ChatViewPane.MIN_CHAT_WIDGET_HEIGHT, this._widget?.input?.height.get() ?? 0);
			availableSessionsHeight -= reservedChatWidgetHeight;
		} else {
			availableSessionsHeight -= this.sessionsNewButtonContainer?.offsetHeight ?? 0;
		}
		availableSessionsHeight = Math.max(0, availableSessionsHeight);

		// Show as sidebar
		if (this.sessionsViewerOrientation === AgentSessionsViewerOrientation.SideBySide) {
			const sessionsViewerSidebarWidth = this.computeEffectiveSideBySideSessionsSidebarWidth(width);
			consoleObservableLogger.debug(`layoutSessionsControl(height=${height},width=${width}): sessionsViewerSidebarWidth → ${sessionsViewerSidebarWidth}`);

			this.sessionsControlContainer.style.height = `${availableSessionsHeight}px`;
			this.sessionsControlContainer.style.width = `${sessionsViewerSidebarWidth}px`;
			this.sessionsControl.layout(availableSessionsHeight, sessionsViewerSidebarWidth);
			this.sessionsViewerSash?.layout();

			heightReduction = 0; // side by side to chat widget
			widthReduction = sessionsViewerSidebarWidth + ChatViewPane.SESSIONS_SIDEBAR_BORDER_WIDTH;
		}

		// Show stacked
		else {
			this.sessionsControlContainer.style.height = `${availableSessionsHeight}px`;
			this.sessionsControlContainer.style.width = ``;
			this.sessionsControl.layout(availableSessionsHeight, width);

			heightReduction = sessionsTitleHeight + availableSessionsHeight;
			widthReduction = 0; // stacked on top of the chat widget
		}

		return { heightReduction, widthReduction };
	}

	private computeEffectiveSideBySideSessionsSidebarWidth(width: number, sessionsViewerSidebarWidth = this.sessionsViewerSidebarWidth): number {
		consoleObservableLogger.debug(`>>> Entering computeEffectiveSideBySideSessionsSidebarWidth(width=${width},sessionsViewerSidebarWidth=${sessionsViewerSidebarWidth})`);
		consoleObservableLogger.debug(`<<< Exiting computeEffectiveSideBySideSessionsSidebarWidth(width=${width},sessionsViewerSidebarWidth=${sessionsViewerSidebarWidth})`);
		return Math.max(
			ChatViewPane.SESSIONS_SIDEBAR_MIN_WIDTH,			// never smaller than min width for side by side sessions
			Math.min(
				sessionsViewerSidebarWidth,
				width - ChatViewPane.CHAT_WIDGET_DEFAULT_WIDTH	// never so wide that chat widget is smaller than default width
			)
		);
	}

	getLastDimensions(orientation: AgentSessionsViewerOrientation): { height: number; width: number } | undefined {
		consoleObservableLogger.debug(`>>> Entering getLastDimensions(orientation=${orientation})`);
		consoleObservableLogger.debug(`<<< Exiting getLastDimensions(orientation=${orientation})`);
		return this.lastDimensionsPerOrientation.get(orientation);
	}

	private createSessionsViewerSash(container: HTMLElement, height: number, width: number): void {
		const disposables = this.sessionsViewerSashDisposables.value = new DisposableStore();

		const sash = this.sessionsViewerSash = disposables.add(new Sash(container, {
			getVerticalSashLeft: () => {
				consoleObservableLogger.debug(`>>> Entering createSessionsViewerSash(container=${container},height=${height},width=${width})`);
				const sessionsViewerSidebarWidth = this.computeEffectiveSideBySideSessionsSidebarWidth(this.lastDimensions?.width ?? width);
				const { position } = this.getViewPositionAndLocation();
				consoleObservableLogger.debug(`createSessionsViewerSash(container=${container},height=${height},width=${width}): sessionsViewerSidebarWidth → ${sessionsViewerSidebarWidth}`);
				if (position === Position.RIGHT) {
				consoleObservableLogger.debug(`createSessionsViewerSash(container=${container},height=${height},width=${width}): position → ${position}`);
					return (this.lastDimensions?.width ?? width) - sessionsViewerSidebarWidth;
				}

				consoleObservableLogger.debug(`<<< Exiting createSessionsViewerSash(container=${container},height=${height},width=${width})`);
				return sessionsViewerSidebarWidth;
			}
		}, { orientation: Orientation.VERTICAL }));

		let sashStartWidth: number | undefined;
		disposables.add(sash.onDidStart(() => sashStartWidth = this.sessionsViewerSidebarWidth));
		disposables.add(sash.onDidEnd(() => sashStartWidth = undefined));

		disposables.add(sash.onDidChange(e => {
			if (sashStartWidth === undefined || !this.lastDimensions) {
				return;
			}

			const { position } = this.getViewPositionAndLocation();
			const delta = e.currentX - e.startX;
			const newWidth = position === Position.RIGHT ? sashStartWidth - delta : sashStartWidth + delta;

			if (newWidth < ChatViewPane.SESSIONS_SIDEBAR_SNAP_THRESHOLD) {
				this.updateConfiguredSessionsViewerOrientation('stacked'); // snap to stacked when sized small enough
				return;
			}

			this.sessionsViewerSidebarWidth = this.computeEffectiveSideBySideSessionsSidebarWidth(this.lastDimensions.width, newWidth);
			this.viewState.sessionsSidebarWidth = this.sessionsViewerSidebarWidth;

			this.layoutBody(this.lastDimensions.height, this.lastDimensions.width);
		}));

		disposables.add(sash.onDidReset(() => {
			this.sessionsViewerSidebarWidth = ChatViewPane.SESSIONS_SIDEBAR_DEFAULT_WIDTH;
			this.viewState.sessionsSidebarWidth = this.sessionsViewerSidebarWidth;
			consoleObservableLogger.debug(`createSessionsViewerSash(container=${container},height=${height},width=${width}): this.sessionsViewerSidebarWidth → ${this.sessionsViewerSidebarWidth}`);

			this.relayout();
		}));
	}

	//#endregion

	override saveState(): void {

		// Don't do saveState when no widget, or no viewModel in which case
		// the state has not yet been restored - in that case the default
		// state would overwrite the real state
		if (this._widget?.viewModel) {
			consoleObservableLogger.debug('>>> Entering saveState()');
			this._widget.saveState();

			this.updateViewState();
			consoleObservableLogger.debug('<<< Exiting saveState()');
			this.memento.saveMemento();
		}

		super.saveState();
	}

	private updateViewState(viewState?: IChatModelInputState): void {
		const newViewState = viewState ?? this._widget.getInputState();
		consoleObservableLogger.debug(`updateViewState(viewState=${viewState}): newViewState → ${newViewState}`);
		if (newViewState) {
			consoleObservableLogger.debug(`>>> Entering updateViewState(viewState=${viewState})`);
			for (const [key, value] of Object.entries(newViewState)) {
				(this.viewState as Record<string, unknown>)[key] = value; // Assign all props to the memento so they get saved
				consoleObservableLogger.debug(`<<< Exiting updateViewState(viewState=${viewState})`);
			}
		}
	}

	override shouldShowWelcome(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldShowWelcome()');
		const noPersistedSessions = !this.chatService.hasSessions();
		consoleObservableLogger.debug(`shouldShowWelcome(): noPersistedSessions → ${noPersistedSessions}`);
		const hasCoreAgent = this.chatAgentService.getAgents().some(agent => agent.isCore && agent.locations.includes(ChatAgentLocation.Chat));
		consoleObservableLogger.debug(`shouldShowWelcome(): hasCoreAgent → ${hasCoreAgent}`);
		const hasDefaultAgent = this.chatAgentService.getDefaultAgent(ChatAgentLocation.Chat) !== undefined; // only false when Hide AI Features has run and unregistered the setup agents
		consoleObservableLogger.debug(`shouldShowWelcome(): hasDefaultAgent → ${hasDefaultAgent}`);
		const shouldShow = !hasCoreAgent && (!hasDefaultAgent || !this._widget?.viewModel && noPersistedSessions);
		consoleObservableLogger.debug(`shouldShowWelcome(): shouldShow → ${shouldShow}`);

		this.logService.trace(`ChatViewPane#shouldShowWelcome() = ${shouldShow}: hasCoreAgent=${hasCoreAgent} hasDefaultAgent=${hasDefaultAgent} || noViewModel=${!this._widget?.viewModel} && noPersistedSessions=${noPersistedSessions}`);

		consoleObservableLogger.debug('<<< Exiting shouldShowWelcome()');
		return !!shouldShow;
	}

	getMatchingWelcomeView(): IChatViewsWelcomeDescriptor | undefined {
		consoleObservableLogger.debug('>>> Entering getMatchingWelcomeView()');
		consoleObservableLogger.debug('<<< Exiting getMatchingWelcomeView()');
		return this.welcomeController?.getMatchingWelcomeView();
	}

	override getActionsContext(): IChatViewTitleActionContext | undefined {
		consoleObservableLogger.debug('>>> Entering getActionsContext()');
		consoleObservableLogger.debug('<<< Exiting getActionsContext()');
		return this._widget?.viewModel ? {
			sessionResource: this._widget.viewModel.sessionResource,
			$mid: MarshalledId.ChatViewContext
		} : undefined;
	}

}
