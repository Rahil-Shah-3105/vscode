consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IOpenEvent, WorkbenchCompressibleAsyncDataTree } from '../../../../../platform/list/browser/listService.js';
import { $, append, EventHelper, addDisposableListener, EventType, getWindow, hide, setVisibility } from '../../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../../base/browser/keyboardEvent.js';
import { KeyCode } from '../../../../../base/common/keyCodes.js';
import { localize } from '../../../../../nls.js';
import { AgentSessionSection, getAgentSessionPullRequestContextValue, IAgentSession, IAgentSessionSection, IAgentSessionsModel, IMarshalledAgentSessionContext, isAgentSession, isAgentSessionSection, isAgentSessionShowLess, isAgentSessionShowMore } from './agentSessionsModel.js';
import { AgentSessionListItem, AgentSessionRenderer, AgentSessionsAccessibilityProvider, AgentSessionsCompressionDelegate, AgentSessionsDataSource, AgentSessionsDragAndDrop, AgentSessionsIdentityProvider, AgentSessionsKeyboardNavigationLabelProvider, AgentSessionsListDelegate, AgentSessionSectionRenderer, AgentSessionSectionLabels, AgentSessionShowLessRenderer, AgentSessionShowMoreRenderer, AgentSessionsSorter, getRepositoryName, IAgentSessionsFilter } from './agentSessionsViewer.js';
import { AgentSessionsGrouping, AgentSessionsSorting } from './agentSessionsFilter.js';
import { AgentSessionApprovalModel } from './agentSessionApprovalModel.js';
import { FuzzyScore } from '../../../../../base/common/filters.js';
import { IMenuService, MenuId } from '../../../../../platform/actions/common/actions.js';
import { IChatSessionsService } from '../../common/chatSessionsService.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { Throttler } from '../../../../../base/common/async.js';
import { observableValue } from '../../../../../base/common/observable.js';
import { ITreeContextMenuEvent } from '../../../../../base/browser/ui/tree/tree.js';
import { MarshalledId } from '../../../../../base/common/marshallingIds.js';
import { Separator } from '../../../../../base/common/actions.js';
import { RenderIndentGuides, TreeFindMode } from '../../../../../base/browser/ui/tree/abstractTree.js';
import { IAgentSessionsService } from './agentSessionsService.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { IListStyles } from '../../../../../base/browser/ui/list/listWidget.js';
import { IStyleOverride } from '../../../../../platform/theme/browser/defaultStyles.js';
import { IAgentSessionsControl } from './agentSessions.js';
import { HoverPosition } from '../../../../../base/browser/ui/hover/hoverWidget.js';
import { URI } from '../../../../../base/common/uri.js';
import { ISessionOpenOptions, openSession } from './agentSessionsOpener.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ChatEditorInput } from '../widgetHosts/editor/chatEditorInput.js';
import { IMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { IChatWidget } from '../chat.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { LayoutSettings } from '../../../../services/layout/browser/layoutService.js';

export interface IAgentSessionsControlOptions {
	readonly overrideStyles: IStyleOverride<IListStyles>;
	readonly filter: IAgentSessionsFilter;
	readonly source: string;
	readonly disableHover?: boolean;
	readonly enableApprovalRow?: boolean;
	readonly repositoryGroupLimit?: number;
	readonly hideSectionCount?: boolean;
	readonly hideSessionBadge?: boolean;
	readonly useStatusOnlyIcons?: boolean;
	readonly compactShowMore?: boolean;
	readonly itemHeight?: number;
	readonly sectionHeight?: number;

	createNewChat(): void;
	getHoverPosition(): HoverPosition;
	trackActiveEditorSession(): boolean;
	collapseOlderSections?(): boolean;

	overrideSessionOpenOptions?(openEvent: IOpenEvent<AgentSessionListItem | undefined>): ISessionOpenOptions;
	overrideSessionOpen?(resource: URI, openOptions?: ISessionOpenOptions): Promise<void>;
	notifySessionOpened?(resource: URI, widget: IChatWidget): void;
}

type AgentSessionOpenedClassification = {
	owner: 'bpasero';
	providerType: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The provider type of the opened agent session.' };
	source: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The source of the opened agent session.' };
	comment: 'Event fired when a agent session is opened from the agent sessions control.';
};

type AgentSessionOpenedEvent = {
	providerType: string;
	source: string;
};

export class AgentSessionsControl extends Disposable implements IAgentSessionsControl {

	private sessionsContainer: HTMLElement | undefined;
	get element(): HTMLElement | undefined { return this.sessionsContainer; }

	private emptyFilterMessage: HTMLElement | undefined;

	private sessionsList: WorkbenchCompressibleAsyncDataTree<IAgentSessionsModel, AgentSessionListItem, FuzzyScore> | undefined;
	private sessionsDataSource: AgentSessionsDataSource | undefined;
	private static readonly RECENT_SESSIONS_FOR_EXPAND = 5;

	private sessionsListFindIsOpen = false;
	private _isProgrammaticCollapseChange = false;
	private readonly _recentRepositoryLabels = new Set<string>();

	private readonly updateSessionsListThrottler = this._register(new Throttler());

	private readonly _onDidUpdate = this._register(new Emitter<void>());
	readonly onDidUpdate: Event<void> = this._onDidUpdate.event;

	private visible: boolean = true;

	private focusedAgentSessionArchivedContextKey: IContextKey<boolean>;
	private focusedAgentSessionPinnedContextKey: IContextKey<boolean>;
	private focusedAgentSessionReadContextKey: IContextKey<boolean>;
	private focusedAgentSessionTypeContextKey: IContextKey<string>;
	private hasMultipleAgentSessionsSelectedContextKey: IContextKey<boolean>;

	constructor(
		private readonly container: HTMLElement,
		private readonly options: IAgentSessionsControlOptions,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@IMenuService private readonly menuService: IMenuService,
		@IAgentSessionsService private readonly agentSessionsService: IAgentSessionsService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IEditorService private readonly editorService: IEditorService,
		@IStorageService private readonly storageService: IStorageService,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},options=${options},contextMenuService=${contextMenuService},contextKeyService=${contextKeyService},instantiationService=${instantiationService},chatSessionsService=${chatSessionsService},menuService=${menuService},agentSessionsService=${agentSessionsService},telemetryService=${telemetryService},editorService=${editorService},storageService=${storageService},accessibilityService=${accessibilityService},configurationService=${configurationService})`);

		this.focusedAgentSessionArchivedContextKey = ChatContextKeys.isArchivedAgentSession.bindTo(this.contextKeyService);
		this.focusedAgentSessionPinnedContextKey = ChatContextKeys.isPinnedAgentSession.bindTo(this.contextKeyService);
		this.focusedAgentSessionReadContextKey = ChatContextKeys.isReadAgentSession.bindTo(this.contextKeyService);
		this.focusedAgentSessionTypeContextKey = ChatContextKeys.agentSessionType.bindTo(this.contextKeyService);
		this.hasMultipleAgentSessionsSelectedContextKey = ChatContextKeys.hasMultipleAgentSessionsSelected.bindTo(this.contextKeyService);

		this.create(this.container);

		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},options=${options},contextMenuService=${contextMenuService},contextKeyService=${contextKeyService},instantiationService=${instantiationService},chatSessionsService=${chatSessionsService},menuService=${menuService},agentSessionsService=${agentSessionsService},telemetryService=${telemetryService},editorService=${editorService},storageService=${storageService},accessibilityService=${accessibilityService},configurationService=${configurationService})`);
		this.registerListeners();
	}

	private registerListeners(): void {
		consoleObservableLogger.debug('>>> Entering registerListeners()');
		this._register(this.editorService.onDidActiveEditorChange(() => this.revealAndFocusActiveEditorSession()));
		consoleObservableLogger.debug('<<< Exiting registerListeners()');
	}

	private revealAndFocusActiveEditorSession(): void {
		if (
			!this.options.trackActiveEditorSession() ||
			!this.visible
		) {
			consoleObservableLogger.debug('>>> Entering revealAndFocusActiveEditorSession()');
			consoleObservableLogger.debug('<<< Exiting revealAndFocusActiveEditorSession()');
			return;
		}

		const input = this.editorService.activeEditor;
		consoleObservableLogger.debug(`revealAndFocusActiveEditorSession(): input → ${input}`);
		const resource = (input instanceof ChatEditorInput) ? input.sessionResource : input?.resource;
		consoleObservableLogger.debug(`revealAndFocusActiveEditorSession(): resource → ${resource}`);
		if (!resource) {
			return;
		}

		const matchingSession = this.agentSessionsService.model.getSession(resource);
		consoleObservableLogger.debug(`revealAndFocusActiveEditorSession(): matchingSession → ${matchingSession}`);
		if (matchingSession && this.sessionsList?.hasNode(matchingSession)) {
			if (this.sessionsList.getRelativeTop(matchingSession) === null) {
				this.sessionsList.reveal(matchingSession, 0.5); // only reveal when not already visible
			}

			this.sessionsList.setFocus([matchingSession]);
			this.sessionsList.setSelection([matchingSession]);
		}
	}

	private create(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering create(container=${container})`);
		this.sessionsContainer = append(container, $('.agent-sessions-viewer'));

		this.createEmptyFilterMessage(this.sessionsContainer);
		this.createList(this.sessionsContainer);
		consoleObservableLogger.debug(`<<< Exiting create(container=${container})`);
	}

	private createEmptyFilterMessage(container: HTMLElement): void {
		this.emptyFilterMessage = append(container, $('.agent-sessions-empty-filter-message'));
		hide(this.emptyFilterMessage);

		const span = append(this.emptyFilterMessage, $('span'));
		consoleObservableLogger.debug(`createEmptyFilterMessage(container=${container}): span → ${span}`);
		span.textContent = `${localize('agentSessions.noFilterResults', "No matching sessions")} - `;

		const link = append(this.emptyFilterMessage, $('span.reset-filter-link'));
		consoleObservableLogger.debug(`createEmptyFilterMessage(container=${container}): link → ${link}`);
		link.textContent = localize('agentSessions.resetFilter', "Reset Filter");
		link.tabIndex = 0;
		consoleObservableLogger.debug(`createEmptyFilterMessage(container=${container}): link.tabIndex → ${link.tabIndex}`);
		link.setAttribute('role', 'button');
		this._register(addDisposableListener(link, EventType.CLICK, () => this.options.filter.reset()));
		this._register(addDisposableListener(link, EventType.KEY_DOWN, (e) => {
			consoleObservableLogger.debug(`>>> Entering createEmptyFilterMessage(container=${container})`);
			const event = new StandardKeyboardEvent(e);
			if (event.keyCode === KeyCode.Enter || event.keyCode === KeyCode.Space) {
				consoleObservableLogger.debug(`createEmptyFilterMessage(container=${container}): event → ${event}`);
				EventHelper.stop(e, true);
				this.options.filter.reset();
				consoleObservableLogger.debug(`<<< Exiting createEmptyFilterMessage(container=${container})`);
			}
		}));
	}

	private static readonly SECTION_COLLAPSE_STATE_KEY = 'agentSessions.sectionCollapseState';

	private getSavedCollapseState(section: AgentSessionSection): boolean | undefined {
		const raw = this.storageService.get(AgentSessionsControl.SECTION_COLLAPSE_STATE_KEY, StorageScope.PROFILE);
		consoleObservableLogger.debug(`getSavedCollapseState(section=${section}): raw → ${raw}`);
		if (raw) {
			consoleObservableLogger.debug(`>>> Entering getSavedCollapseState(section=${section})`); const _start = Date.now();
			try {
				const state: Record<string, boolean> = JSON.parse(raw);
				if (typeof state[section] === 'boolean') {
					return state[section];
				}
			} catch {
				// ignore corrupt data
			consoleObservableLogger.debug(`<<< Exiting getSavedCollapseState(section=${section})`);
			}
		}
		consoleObservableLogger.info(`getSavedCollapseState(section=${section}): API call took ${Date.now() - _start} ms`);
		return undefined;
	}

	private saveSectionCollapseState(section: AgentSessionSection, collapsed: boolean): void {
		let state: Record<string, boolean> = {};
		const raw = this.storageService.get(AgentSessionsControl.SECTION_COLLAPSE_STATE_KEY, StorageScope.PROFILE);
		consoleObservableLogger.debug(`saveSectionCollapseState(section=${section},collapsed=${collapsed}): raw → ${raw}`);
		consoleObservableLogger.info(`saveSectionCollapseState(section=${section}, collapsed=${collapsed}): API call took ${Date.now() - _start} ms`);
		if (raw) {
			consoleObservableLogger.debug(`>>> Entering saveSectionCollapseState(section=${section},collapsed=${collapsed})`); const _start = Date.now();
			try {
				const parsed = JSON.parse(raw);
				consoleObservableLogger.debug(`saveSectionCollapseState(section=${section},collapsed=${collapsed}): parsed → ${parsed}`);
				if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
					state = parsed;
				}
			} catch {
				consoleObservableLogger.error(`Exception in saveSectionCollapseState(section=${section},collapsed=${collapsed}): (no error binding)`);
				// ignore corrupt data
			consoleObservableLogger.debug(`<<< Exiting saveSectionCollapseState(section=${section},collapsed=${collapsed})`);
			}
		}
		state[section] = collapsed;
		this.storageService.store(AgentSessionsControl.SECTION_COLLAPSE_STATE_KEY, JSON.stringify(state), StorageScope.PROFILE, StorageTarget.USER);
	}

	resetSectionCollapseState(): void {
		consoleObservableLogger.debug('>>> Entering resetSectionCollapseState()');
		this.storageService.remove(AgentSessionsControl.SECTION_COLLAPSE_STATE_KEY, StorageScope.PROFILE);
		consoleObservableLogger.debug('<<< Exiting resetSectionCollapseState()');
	}

	private createList(container: HTMLElement): void {
		const collapseByDefault = (element: unknown) => {
			consoleObservableLogger.debug(`>>> Entering createList(container=${container})`);
			if (isAgentSessionSection(element)) {
				// Check for persisted user preference first
				consoleObservableLogger.debug(`>>> Entering collapseByDefault(element=${element})`);
				const saved = this.getSavedCollapseState(element.section);
				if (saved !== undefined) {
					consoleObservableLogger.debug(`collapseByDefault(element=${element}): saved → ${saved}`);
					return saved;
				}

				if (element.section === AgentSessionSection.More && !this.options.filter.getExcludes().read) {
					return true; // More section is always collapsed unless only showing unread
				}
				if (element.section === AgentSessionSection.Archived && this.options.filter.getExcludes().archived) {
					return true; // Archived section is collapsed when archived are excluded
				}
				if (this.options.collapseOlderSections?.()) {
					const olderSections = [AgentSessionSection.Week, AgentSessionSection.Older, AgentSessionSection.Archived];
					if (olderSections.includes(element.section)) {
						return true; // Collapse older time sections if option is enabled
					}
					if (element.section === AgentSessionSection.Yesterday && this.hasTodaySessions()) {
						return true; // Also collapse Yesterday when there are sessions from Today
					}
					if (element.section === AgentSessionSection.Repository && !this._recentRepositoryLabels.has(element.label)) {
						return true; // Collapse repository sections that don't contain recent sessions
					}
				consoleObservableLogger.debug(`<<< Exiting collapseByDefault(element=${element})`);
				}
			}

			consoleObservableLogger.error(`Exception in createList(container=${container}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting createList(container=${container})`);
			return false;
		};

		const sorter = new AgentSessionsSorter(() => this.options.filter.sortResults?.() ?? AgentSessionsSorting.Created);
		consoleObservableLogger.debug(`createList(container=${container}): sorter → ${sorter}`);
		const approvalModel = this.options.enableApprovalRow ? this._register(this.instantiationService.createInstance(AgentSessionApprovalModel)) : undefined;
		consoleObservableLogger.debug(`createList(container=${container}): approvalModel → ${approvalModel}`);
		const activeSessionResource = observableValue<URI | undefined>(this, undefined);
		const sessionRenderer = this._register(this.instantiationService.createInstance(AgentSessionRenderer, {
			...this.options,
			isGroupedByRepository: () => this.options.filter.groupResults?.() === AgentSessionsGrouping.Repository,
			isSortedByUpdated: () => this.options.filter.sortResults?.() === AgentSessionsSorting.Updated,
			pauseSessionUpdates: () => this.pauseUpdates(),
		}, approvalModel, activeSessionResource));
		const compact = this.options.compactShowMore;
		const sessionDataSource = this.sessionsDataSource = this._register(new AgentSessionsDataSource(this.options.filter, sorter, this.options.repositoryGroupLimit));
		const listDelegate = new AgentSessionsListDelegate(
			approvalModel,
			this.options.compactShowMore,
			() => this.options.itemHeight ?? (this.configurationService.getValue<boolean>(LayoutSettings.MODERN_UI) === true ? AgentSessionsListDelegate.COMPACT_ITEM_HEIGHT : AgentSessionsListDelegate.ITEM_HEIGHT),
			() => this.options.sectionHeight ?? (this.configurationService.getValue<boolean>(LayoutSettings.MODERN_UI) === true ? AgentSessionsListDelegate.SPACED_SECTION_HEIGHT : AgentSessionsListDelegate.SECTION_HEIGHT),
		);
		const list = this.sessionsList = this._register(this.instantiationService.createInstance(WorkbenchCompressibleAsyncDataTree,
			'AgentSessionsView',
			container,
			listDelegate,
			new AgentSessionsCompressionDelegate(),
			[
				sessionRenderer,
				this.instantiationService.createInstance(AgentSessionSectionRenderer, { hideSectionCount: this.options.hideSectionCount }),
				new AgentSessionShowMoreRenderer({ compactLabel: this.options.compactShowMore }),
				new AgentSessionShowLessRenderer(),
			],
			sessionDataSource,
			{
				accessibilityProvider: new AgentSessionsAccessibilityProvider(),
				dnd: this.instantiationService.createInstance(AgentSessionsDragAndDrop),
				identityProvider: new AgentSessionsIdentityProvider(),
				horizontalScrolling: false,
				multipleSelectionSupport: true,
				findWidgetEnabled: true,
				defaultFindMode: TreeFindMode.Filter,
				keyboardNavigationLabelProvider: new AgentSessionsKeyboardNavigationLabelProvider(),
				overrideStyles: this.options.overrideStyles,
				twistieAdditionalCssClass: () => 'force-no-twistie',
				collapseByDefault: (element: unknown) => collapseByDefault(element),
				renderIndentGuides: RenderIndentGuides.None,
			}
		)) as WorkbenchCompressibleAsyncDataTree<IAgentSessionsModel, AgentSessionListItem, FuzzyScore>;
		consoleObservableLogger.debug(`createList(container=${container}): activeSessionResource → ${activeSessionResource}`);
		consoleObservableLogger.debug(`createList(container=${container}): sessionRenderer → ${sessionRenderer}`);
		consoleObservableLogger.debug(`createList(container=${container}): sessionDataSource → ${sessionDataSource}`);
		consoleObservableLogger.debug(`createList(container=${container}): listDelegate → ${listDelegate}`);
		consoleObservableLogger.debug(`createList(container=${container}): list → ${list}`);

		ChatContextKeys.agentSessionsViewerFocused.bindTo(list.contextKeyService);

		this._register(this.configurationService.onDidChangeConfiguration(event => {
			if (!event.affectsConfiguration(LayoutSettings.MODERN_UI)) {
				return;
			}

			const nodes = [...list.getNode().children];
			consoleObservableLogger.debug(`createList(container=${container}): nodes → ${nodes}`);
			while (nodes.length > 0) {
				const node = nodes.pop()!;
				consoleObservableLogger.debug(`createList(container=${container}): node → ${node}`);
				if (isAgentSession(node.element) || isAgentSessionSection(node.element)) {
					list.updateElementHeight(node.element, listDelegate.getHeight(node.element));
				}
				nodes.push(...node.children);
			}
		}));

		this._register(sessionRenderer.onDidChangeItemHeight(session => {
			if (list.hasNode(session)) {
				list.updateElementHeight(session, undefined);
			}
		}));

		// In compact mode, expand show-more/show-less when hovering any item in the same group
		if (compact) {
			let expandedShowMoreElement: AgentSessionListItem | undefined;
			let expandedSectionLabel: string | undefined;
			let currentAnimatedHeight = AgentSessionShowMoreRenderer.COLLAPSED_HEIGHT;
			consoleObservableLogger.debug(`createList(container=${container}): currentAnimatedHeight → ${currentAnimatedHeight}`);

			const sectionToShowMore = new Map<string, AgentSessionListItem>();
			consoleObservableLogger.debug(`createList(container=${container}): sectionToShowMore → ${sectionToShowMore}`);

			const rebuildSectionMap = () => {
				consoleObservableLogger.debug('>>> Entering rebuildSectionMap()');
				sectionToShowMore.clear();
				try {
					const rootNode = list.getNode();
					for (const sectionNode of rootNode.children) {
						if (isAgentSessionSection(sectionNode.element)) {
							const label = sectionNode.element.label;
							for (const child of sectionNode.children) {
								if (isAgentSessionShowMore(child.element) || isAgentSessionShowLess(child.element)) {
									sectionToShowMore.set(label, child.element);
								}
							}
						}
					}
				} catch {
					consoleObservableLogger.debug(`rebuildSectionMap(): rootNode → ${rootNode}`);
					// Tree may not be initialized yet
					consoleObservableLogger.debug('<<< Exiting rebuildSectionMap()');
				}
			};

			let expandAnimationId: number | undefined;
			let collapseAnimationId: number | undefined;
			const targetWindow = getWindow(container);
			consoleObservableLogger.debug(`createList(container=${container}): targetWindow → ${targetWindow}`);

			// Cancel pending animations on dispose to avoid calling into a disposed tree
			this._register({
				dispose: () => {
					if (expandAnimationId) { targetWindow.cancelAnimationFrame(expandAnimationId); }
					if (collapseAnimationId) { targetWindow.cancelAnimationFrame(collapseAnimationId); }
				}
			});

			const animateHeight = (element: AgentSessionListItem, from: number, to: number, onComplete?: () => void) => {
				// Respect prefers-reduced-motion
				if (this.accessibilityService.isMotionReduced()) {
					if (list.hasNode(element)) {
						isUpdatingHeight = true;
						try {
							list.updateElementHeight(element, to);
						} finally {
							isUpdatingHeight = false;
						}
						currentAnimatedHeight = to;
					}
					onComplete?.();
					return undefined;
				}

				const duration = 150;
				const start = Date.now();
				const step = () => {
					consoleObservableLogger.debug('>>> Entering step()');
					const elapsed = Date.now() - start;
					const progress = Math.min(elapsed / duration, 1);
					consoleObservableLogger.debug(`step(): elapsed → ${elapsed}`);
					consoleObservableLogger.debug(`step(): progress → ${progress}`);
					const eased = 1 - Math.pow(1 - progress, 2);
					const height = Math.round(from + (to - from) * eased);
					consoleObservableLogger.debug(`step(): eased → ${eased}`);
					consoleObservableLogger.debug(`step(): height → ${height}`);
					if (list.hasNode(element)) {
						isUpdatingHeight = true;
						try {
							list.updateElementHeight(element, height);
						} finally {
							isUpdatingHeight = false;
						}
						currentAnimatedHeight = height;
					}
					if (progress < 1) {
						return targetWindow.requestAnimationFrame(step);
					}
					onComplete?.();
					consoleObservableLogger.debug('<<< Exiting step()');
					return undefined;
				};
				consoleObservableLogger.debug(`<<< Exiting animateHeight(element=${element},from=${from},to=${to},onComplete=${onComplete})`);
				return targetWindow.requestAnimationFrame(step);
			};

			const collapseCurrentShowMore = () => {
				consoleObservableLogger.debug('>>> Entering collapseCurrentShowMore()');
				if (collapseAnimationId) {
					targetWindow.cancelAnimationFrame(collapseAnimationId);
					collapseAnimationId = undefined;
				}
				if (expandAnimationId) {
					targetWindow.cancelAnimationFrame(expandAnimationId);
					expandAnimationId = undefined;
				}
				if (expandedShowMoreElement && expandedSectionLabel) {
					if (list.hasNode(expandedShowMoreElement)) {
						collapseAnimationId = animateHeight(
							expandedShowMoreElement,
							currentAnimatedHeight,
							AgentSessionShowMoreRenderer.COLLAPSED_HEIGHT,
							() => { collapseAnimationId = undefined; }
						);
					}
				}
				expandedShowMoreElement = undefined;
				expandedSectionLabel = undefined;
				consoleObservableLogger.debug(`collapseCurrentShowMore(): expandedShowMoreElement → ${expandedShowMoreElement}`);
			};

			const expandShowMore = (sectionLabel: string) => {
				consoleObservableLogger.debug(`>>> Entering expandShowMore(sectionLabel=${sectionLabel})`);
				if (expandedSectionLabel === sectionLabel) {
					return;
				}

				collapseCurrentShowMore();

				const showMoreItem = sectionToShowMore.get(sectionLabel);
				consoleObservableLogger.debug(`expandShowMore(sectionLabel=${sectionLabel}): showMoreItem → ${showMoreItem}`);
				if (!showMoreItem || !list.hasNode(showMoreItem)) {
					return;
				}

				expandedShowMoreElement = showMoreItem;
				expandedSectionLabel = sectionLabel;
				consoleObservableLogger.debug(`expandShowMore(sectionLabel=${sectionLabel}): expandedShowMoreElement → ${expandedShowMoreElement}`);
				currentAnimatedHeight = AgentSessionShowMoreRenderer.COLLAPSED_HEIGHT;
				expandAnimationId = animateHeight(
					showMoreItem,
					AgentSessionShowMoreRenderer.COLLAPSED_HEIGHT,
					AgentSessionShowMoreRenderer.HEIGHT,
					() => { expandAnimationId = undefined; }
				);
				consoleObservableLogger.debug(`<<< Exiting expandShowMore(sectionLabel=${sectionLabel})`);
			};

			// Listen to tree model changes — rebuild the section map.
			// Use a flag to avoid re-entrancy since updateElementHeight
			// triggers model changes.
			let isUpdatingHeight = false;
			this._register(list.onDidChangeModel(() => {
				if (isUpdatingHeight) {
					return;
				}
				expandedShowMoreElement = undefined;
				expandedSectionLabel = undefined;
				currentAnimatedHeight = AgentSessionShowMoreRenderer.COLLAPSED_HEIGHT;
				rebuildSectionMap();
			}));

			// On mouseover, determine section from the hovered element
			this._register(addDisposableListener(container, 'mouseover', (e: MouseEvent) => {
				const target = e.target as HTMLElement;
				const row = target.closest('.monaco-list-row');
				consoleObservableLogger.debug(`createList(container=${container}): row → ${row}`);
				if (!row) {
					return;
				}

				let sectionLabel: string | undefined;

				// Section header — querySelector is needed to identify elements within virtualized list rows
				// eslint-disable-next-line no-restricted-syntax
				const sectionHeaderEl = row.querySelector('.agent-session-section-label');
				consoleObservableLogger.debug(`createList(container=${container}): sectionHeaderEl → ${sectionHeaderEl}`);
				if (sectionHeaderEl) {
					sectionLabel = sectionHeaderEl.textContent ?? undefined;
				}

				// Show-more element
				if (!sectionLabel) {
					// eslint-disable-next-line no-restricted-syntax
					const showMoreEl = row.querySelector('.agent-session-show-more');
					consoleObservableLogger.debug(`createList(container=${container}): showMoreEl → ${showMoreEl}`);
					if (showMoreEl) {
						sectionLabel = showMoreEl.getAttribute('data-section-label') ?? undefined;
					}
				}

				// Session item — use data-section-label attribute
				if (!sectionLabel) {
					// eslint-disable-next-line no-restricted-syntax
					const sessionItem = row.querySelector('.agent-session-item[data-section-label]');
					consoleObservableLogger.debug(`createList(container=${container}): sessionItem → ${sessionItem}`);
					if (sessionItem) {
						sectionLabel = sessionItem.getAttribute('data-section-label') ?? undefined;
					}
				}

				// If we couldn't determine the section but are still hovering
				// inside a row with a session item, keep the current state
				// (prevents collapse when hovering toolbar icons, diff stats, etc.)
				if (!sectionLabel) {
					// eslint-disable-next-line no-restricted-syntax
					if (row.querySelector('.agent-session-item')) {
						return;
					}
					collapseCurrentShowMore();
					return;
				}

				if (!sectionToShowMore.has(sectionLabel)) {
					collapseCurrentShowMore();
					return;
				}

				expandShowMore(sectionLabel);
			}));

			this._register(addDisposableListener(container, 'mouseleave', () => {
				collapseCurrentShowMore();
			}));

			rebuildSectionMap();
		}

		this._register(sessionDataSource.onDidGetChildren(count => {
			this.updateEmpty(count === 0);
		}));

		this._register(sessionDataSource.onDidExpandRepositoryGroup(() => {
			this.update();
		}));

		const model = this.agentSessionsService.model;
		consoleObservableLogger.debug(`createList(container=${container}): model → ${model}`);

		this._register(this.options.filter.onDidChange(async () => {
			if (this.visible) {
				this.updateSectionCollapseStates();
				this.update();
			}
		}));

		this._register(model.onDidChangeSessions(() => {
			if (this.visible) {
				this.update();
			}
		}));

		this.computeRecentRepositoryLabels();
		list.setInput(model);

		this._register(list.onDidOpen(e => this.openAgentSession(e)));
		this._register(list.onContextMenu(e => this.showContextMenu(e)));

		this._register(list.onMouseDblClick(({ element }) => {
			if (element === null) {
				this.options.createNewChat();
			}
		}));

		this._register(Event.any(list.onDidChangeFocus, list.onDidChangeSelection, model.onDidChangeSessions)(() => {
			const focused = list.getFocus().at(0);
			consoleObservableLogger.debug(`createList(container=${container}): focused → ${focused}`);
			if (focused && isAgentSession(focused)) {
				this.focusedAgentSessionArchivedContextKey.set(focused.isArchived());
				this.focusedAgentSessionPinnedContextKey.set(focused.isPinned());
				this.focusedAgentSessionReadContextKey.set(focused.isRead());
				this.focusedAgentSessionTypeContextKey.set(focused.providerType);
				activeSessionResource.set(focused.resource, undefined);
			} else {
				this.focusedAgentSessionArchivedContextKey.reset();
				this.focusedAgentSessionPinnedContextKey.reset();
				this.focusedAgentSessionReadContextKey.reset();
				this.focusedAgentSessionTypeContextKey.reset();
				activeSessionResource.set(undefined, undefined);
			}

			const selection = list.getSelection().filter(isAgentSession);
			consoleObservableLogger.debug(`createList(container=${container}): selection → ${selection}`);
			this.hasMultipleAgentSessionsSelectedContextKey.set(selection.length > 1);
		}));

		this._register(list.onDidChangeFindOpenState(open => {
			this.sessionsListFindIsOpen = open;

			consoleObservableLogger.debug(`createList(container=${container}): this.sessionsListFindIsOpen → ${this.sessionsListFindIsOpen}`);
			this.updateSectionCollapseStates();
		}));

		this._register(list.onDidChangeCollapseState(e => {
			if (this._isProgrammaticCollapseChange) {
				return;
			}
			const element = e.node.element?.element;
			if (element && isAgentSessionSection(element)) {
				this.saveSectionCollapseState(element.section, e.node.collapsed);
			}
		}));
	}

	private updateEmpty(isEmpty: boolean): void {
		if (!this.emptyFilterMessage || !this.sessionsList) {
			consoleObservableLogger.debug(`>>> Entering updateEmpty(isEmpty=${isEmpty})`);
			consoleObservableLogger.debug(`<<< Exiting updateEmpty(isEmpty=${isEmpty})`);
			return;
		}

		const model = this.agentSessionsService.model;
		consoleObservableLogger.debug(`updateEmpty(isEmpty=${isEmpty}): model → ${model}`);
		const hasSessionsInModel = model.sessions.length > 0;
		const isFilterActive = !this.options.filter.isDefault();
		consoleObservableLogger.debug(`updateEmpty(isEmpty=${isEmpty}): isFilterActive → ${isFilterActive}`);

		const showEmpty = hasSessionsInModel && isEmpty && isFilterActive;
		setVisibility(showEmpty, this.emptyFilterMessage);
		setVisibility(!showEmpty, this.sessionsList.getHTMLElement());
	}

	private hasTodaySessions(): boolean {
		consoleObservableLogger.debug('>>> Entering hasTodaySessions()');
		const startOfToday = new Date().setHours(0, 0, 0, 0);

		consoleObservableLogger.debug('<<< Exiting hasTodaySessions()');
		return this.agentSessionsService.model.sessions.some(session =>
			!session.isArchived() &&
			session.timing.created >= startOfToday
		);
	}

	private computeRecentRepositoryLabels(): void {
		this._recentRepositoryLabels.clear();

		const sessions = this.agentSessionsService.model.sessions
			.filter(s => !s.isArchived() && !s.isPinned())
			.sort((a, b) => b.timing.created - a.timing.created)
			.slice(0, AgentSessionsControl.RECENT_SESSIONS_FOR_EXPAND);

		consoleObservableLogger.debug(`computeRecentRepositoryLabels(): sessions → ${sessions}`);
		consoleObservableLogger.debug('>>> Entering computeRecentRepositoryLabels()');
		for (const session of sessions) {
			const name = getRepositoryName(session);
			this._recentRepositoryLabels.add(name ?? AgentSessionSectionLabels[AgentSessionSection.Repository]);
			consoleObservableLogger.debug(`computeRecentRepositoryLabels(): name → ${name}`);
		}
	}

	private async openAgentSession(e: IOpenEvent<AgentSessionListItem | undefined>): Promise<void> {
		const element = e.element;
		if (!element || isAgentSessionSection(element)) {
			consoleObservableLogger.debug(`>>> Entering openAgentSession(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting openAgentSession(e=${e})`);
			return; // Section headers are not openable
		}

		if (isAgentSessionShowMore(element)) {
			this.sessionsDataSource?.expandRepositoryGroup(element.sectionLabel);
			return;
		}

		if (isAgentSessionShowLess(element)) {
			this.sessionsDataSource?.collapseRepositoryGroup(element.sectionLabel);
			return;
		}

		this.telemetryService.publicLog2<AgentSessionOpenedEvent, AgentSessionOpenedClassification>('agentSessionOpened', {
			providerType: element.providerType,
			source: this.options.source
		});

		const options = this.options.overrideSessionOpenOptions?.(e) ?? e;
		consoleObservableLogger.debug(`openAgentSession(e=${e}): options → ${options}`);
		if (this.options.overrideSessionOpen) {
			await this.options.overrideSessionOpen(element.resource, options);
		} else {
			const widget = await this.instantiationService.invokeFunction(openSession, element, options);
			consoleObservableLogger.debug(`openAgentSession(e=${e}): widget → ${widget}`);
			if (widget) {
				this.options.notifySessionOpened?.(element.resource, widget);
			}
		}
	}

	private async showContextMenu({ element, anchor, browserEvent }: ITreeContextMenuEvent<AgentSessionListItem>): Promise<void> {
		if (!element || isAgentSessionShowMore(element) || isAgentSessionShowLess(element)) {
			consoleObservableLogger.debug('>>> Entering showContextMenu()');
			consoleObservableLogger.debug('<<< Exiting showContextMenu()');
			return;
		}

		EventHelper.stop(browserEvent, true);

		if (isAgentSessionSection(element)) {
			this.showAgentSessionSectionContextMenu(element, anchor);
		} else {
			this.showAgentSessionContextMenu(element, anchor);
		}
	}

	private async showAgentSessionSectionContextMenu(section: IAgentSessionSection, anchor: HTMLElement | IMouseEvent): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering showAgentSessionSectionContextMenu(section=${section},anchor=${anchor})`);
		const contextOverlay: Array<[string, boolean | string]> = [];
		contextOverlay.push([ChatContextKeys.agentSessionSection.key, section.section]);

		const menu = this.menuService.createMenu(MenuId.AgentSessionSectionContext, this.contextKeyService.createOverlay(contextOverlay));

		this.contextMenuService.showContextMenu({
			getActions: () => Separator.join(...menu.getActions({ arg: section, shouldForwardArgs: true }).map(([, actions]) => actions)),
			getAnchor: () => anchor,
			getActionsContext: () => this,
		});

		consoleObservableLogger.debug(`showAgentSessionSectionContextMenu(section=${section},anchor=${anchor}): menu → ${menu}`);
		menu.dispose();
		consoleObservableLogger.debug(`<<< Exiting showAgentSessionSectionContextMenu(section=${section},anchor=${anchor})`);
	}

	private async showAgentSessionContextMenu(session: IAgentSession, anchor: HTMLElement | IMouseEvent): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering showAgentSessionContextMenu(session=${session},anchor=${anchor})`);
		this.chatSessionsService.activateChatSessionItemProvider(session.providerType);

		const contextOverlay: Array<[string, boolean | string]> = [];
		contextOverlay.push([ChatContextKeys.isArchivedAgentSession.key, session.isArchived()]);
		contextOverlay.push([ChatContextKeys.isPinnedAgentSession.key, session.isPinned()]);
		contextOverlay.push([ChatContextKeys.isReadAgentSession.key, session.isRead()]);
		contextOverlay.push([ChatContextKeys.agentSessionType.key, session.providerType]);
		contextOverlay.push([ChatContextKeys.agentSessionPullRequest.key, getAgentSessionPullRequestContextValue(session)]);

		const menu = this.menuService.createMenu(MenuId.AgentSessionsContext, this.contextKeyService.createOverlay(contextOverlay));
		consoleObservableLogger.debug(`showAgentSessionContextMenu(session=${session},anchor=${anchor}): menu → ${menu}`);

		const selection = this.sessionsList?.getSelection().filter(isAgentSession) ?? [];
		consoleObservableLogger.debug(`showAgentSessionContextMenu(session=${session},anchor=${anchor}): selection → ${selection}`);
		const marshalledContext: IMarshalledAgentSessionContext = {
			session,
			sessions: selection.length > 1 && selection.includes(session) ? selection : [session],
			$mid: MarshalledId.AgentSessionContext
		};

		this.contextMenuService.showContextMenu({
			getActions: () => Separator.join(...menu.getActions({ arg: marshalledContext, shouldForwardArgs: true }).map(([, actions]) => actions)),
			getAnchor: () => anchor,
			getActionsContext: () => marshalledContext,
		});

		menu.dispose();
		consoleObservableLogger.debug(`<<< Exiting showAgentSessionContextMenu(session=${session},anchor=${anchor})`);
	}

	openFind(): void {
		consoleObservableLogger.debug('>>> Entering openFind()');
		this.sessionsList?.openFind();
		consoleObservableLogger.debug('<<< Exiting openFind()');
	}

	private updateSectionCollapseStates(): void {
		if (!this.sessionsList) {
			consoleObservableLogger.debug('>>> Entering updateSectionCollapseStates()');
			consoleObservableLogger.debug('<<< Exiting updateSectionCollapseStates()');
			return;
		}

		this._isProgrammaticCollapseChange = true;
		try {
			consoleObservableLogger.debug(`updateSectionCollapseStates(): this._isProgrammaticCollapseChange → ${this._isProgrammaticCollapseChange}`);
			this._updateSectionCollapseStatesCore();
		} finally {
			this._isProgrammaticCollapseChange = false;
		}
	}

	private _updateSectionCollapseStatesCore(): void {
		if (!this.sessionsList) {
			consoleObservableLogger.debug('>>> Entering _updateSectionCollapseStatesCore()');
			consoleObservableLogger.debug('<<< Exiting _updateSectionCollapseStatesCore()');
			return;
		}

		const model = this.agentSessionsService.model;
		consoleObservableLogger.debug(`_updateSectionCollapseStatesCore(): model → ${model}`);
		for (const child of this.sessionsList.getNode(model).children) {
			if (!isAgentSessionSection(child.element)) {
				continue;
			}

			switch (child.element.section) {
				case AgentSessionSection.Archived: {
					const shouldCollapseArchived =
						!this.sessionsListFindIsOpen &&				// always expand when find is open
						this.options.filter.getExcludes().archived;	// only collapse when archived are excluded from filter

					if (shouldCollapseArchived && !child.collapsed) {
						this.sessionsList.collapse(child.element);
					} else if (!shouldCollapseArchived && child.collapsed) {
						this.sessionsList.expand(child.element);
					}
					break;
				}
				case AgentSessionSection.More: {
					if (child.collapsed && this.sessionsListFindIsOpen) {
						this.sessionsList.expand(child.element); // always expand when find is open
					}
					break;
				}
			}
		}
	}

	refresh(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering refresh()');
		consoleObservableLogger.debug('<<< Exiting refresh()');
		return this.agentSessionsService.model.resolve(undefined);
	}

	collapseAllSections(): void {
		if (!this.sessionsList) {
			consoleObservableLogger.debug('>>> Entering collapseAllSections()');
			consoleObservableLogger.debug('<<< Exiting collapseAllSections()');
			return;
		}

		const model = this.agentSessionsService.model;
		consoleObservableLogger.debug(`collapseAllSections(): model → ${model}`);
		for (const child of this.sessionsList.getNode(model).children) {
			if (isAgentSessionSection(child.element) && !child.collapsed) {
				this.sessionsList.collapse(child.element);
			}
		}
	}

	async update(): Promise<boolean> {
		if (this.updatePauseOwner) {
			consoleObservableLogger.debug('>>> Entering update()');
			// While updates are paused (e.g. a session hover is open), avoid re-sorting the list so items don't jump
			// around under the user's cursor. Remember that an update is pending and run it once updates are resumed.
			this.hasPendingUpdate = true;
			consoleObservableLogger.debug(`update(): this.hasPendingUpdate → ${this.hasPendingUpdate}`);
			return false;
		}

		return this.updateSessionsListThrottler.queue(async () => {
			if (this.updatePauseOwner) {
				this.hasPendingUpdate = true;
				return false;
			}

			this.hasPendingUpdate = false;
			this.computeRecentRepositoryLabels();
			await this.sessionsList?.updateChildren();

			this._onDidUpdate.fire();
			return true;
		});
	}

	private updatePauseOwner: object | undefined;
	private hasPendingUpdate = false;

	private pauseUpdates(): IDisposable {
		const owner = {};
		this.updatePauseOwner = owner;
		return toDisposable(() => {
		consoleObservableLogger.debug('>>> Entering pauseUpdates()');
		consoleObservableLogger.debug(`pauseUpdates(): this.updatePauseOwner → ${this.updatePauseOwner}`);
			if (this.updatePauseOwner !== owner) {
				return;
			}
			this.updatePauseOwner = undefined;
			if (this.hasPendingUpdate && this.visible) {
				this.update();
				consoleObservableLogger.debug('<<< Exiting pauseUpdates()');
			}
		});
	}

	setVisible(visible: boolean): void {
		if (this.visible === visible) {
			consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
			consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
			return;
		}

		this.visible = visible;

		consoleObservableLogger.debug(`setVisible(visible=${visible}): this.visible → ${this.visible}`);
		if (this.visible) {
			this.update();
		}
	}

	layout(height: number, width: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(height=${height},width=${width})`);
		this.sessionsList?.layout(height, width);
		consoleObservableLogger.debug(`<<< Exiting layout(height=${height},width=${width})`);
	}

	focus(): void {
		this.sessionsList?.domFocus();

		try {
			if ((this.sessionsList?.getFocus().length ?? 0) === 0) {
				consoleObservableLogger.debug('>>> Entering focus()');
				consoleObservableLogger.debug('<<< Exiting focus()');
				consoleObservableLogger.error('Exception in focus()');
				this.sessionsList?.focusFirst();
			}
		} catch {
			// Tree model may be temporarily inconsistent during async refresh.
		}
	}

	clearFocus(): void {
		consoleObservableLogger.debug('>>> Entering clearFocus()');
		this.sessionsList?.setFocus([]);
		this.sessionsList?.setSelection([]);
		consoleObservableLogger.debug('<<< Exiting clearFocus()');
	}

	hasFocusOrSelection(): boolean {
		consoleObservableLogger.debug('>>> Entering hasFocusOrSelection()');
		consoleObservableLogger.debug('<<< Exiting hasFocusOrSelection()');
		return (this.sessionsList?.getFocus().length ?? 0) > 0 || (this.sessionsList?.getSelection().length ?? 0) > 0;
	}

	scrollToTop(): void {
		if (this.sessionsList) {
			consoleObservableLogger.debug('>>> Entering scrollToTop()');
			this.sessionsList.scrollTop = 0;
			consoleObservableLogger.debug('<<< Exiting scrollToTop()');
		}
	}

	getFocus(): IAgentSession[] {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		const focused = this.sessionsList?.getFocus() ?? [];
		consoleObservableLogger.debug(`getFocus(): focused → ${focused}`);

		consoleObservableLogger.debug('<<< Exiting getFocus()');
		return focused.filter(e => isAgentSession(e));
	}

	reveal(sessionResource: URI): boolean {
		if (!this.sessionsList) {
			consoleObservableLogger.debug(`>>> Entering reveal(sessionResource=${sessionResource})`);
			consoleObservableLogger.error(`Exception in reveal(sessionResource=${sessionResource}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting reveal(sessionResource=${sessionResource})`);
			return false;
		}

		const session = this.agentSessionsService.model.getSession(sessionResource);
		consoleObservableLogger.debug(`reveal(sessionResource=${sessionResource}): session → ${session}`);
		if (!session || !this.sessionsList.hasNode(session)) {
			return false;
		}

		try {
			if (this.sessionsList.getRelativeTop(session) === null) {
				this.sessionsList.reveal(session, 0.5); // only reveal when not already visible
			}
		} catch {
			// Tree model may be temporarily inconsistent during async refresh.
			return false;
		}

		this.sessionsList.setFocus([session]);
		this.sessionsList.setSelection([session]);

		return true;
	}
}
