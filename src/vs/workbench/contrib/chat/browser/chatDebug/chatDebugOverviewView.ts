/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { BreadcrumbsWidget } from '../../../../../base/browser/ui/breadcrumbs/breadcrumbsWidget.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { defaultBreadcrumbsWidgetStyles, defaultButtonStyles } from '../../../../../platform/theme/browser/defaultStyles.js';
import { ChatDebugLogLevel, IChatDebugEvent, IChatDebugService } from '../../common/chatDebugService.js';
import { safeIntl } from '../../../../../base/common/date.js';
import { IChatService } from '../../common/chatService/chatService.js';
import { ChatAgentLocation } from '../../common/constants.js';
import { IChatSessionsService, localChatSessionType } from '../../common/chatSessionsService.js';
import { getChatSessionType, LocalChatSessionUri } from '../../common/model/chatUri.js';
import { IChatWidgetService } from '../chat.js';
import { IPreferencesService } from '../../../../services/preferences/common/preferences.js';
import { isAgentHostSession } from './agentHostLogSources.js';
import { isChatDebugLoggingEnabledForSession, renderChatDebugLoggingDisabledMessage } from './chatDebugEnablement.js';
import { setupBreadcrumbKeyboardNavigation, TextBreadcrumbItem } from './chatDebugTypes.js';

const $ = DOM.$;
const numberFormatter = safeIntl.NumberFormat();
const aicFormatter = safeIntl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NANO_AIU_PER_AIC = 1_000_000_000;

export const enum OverviewNavigation {
	Home = 'home',
	Logs = 'logs',
	FlowChart = 'flowchart',
	CacheExplorer = 'cache',
	WireLog = 'wirelog',
}

export class ChatDebugOverviewView extends Disposable {

	private readonly _onNavigate = this._register(new Emitter<OverviewNavigation>());
	readonly onNavigate = this._onNavigate.event;

	readonly container: HTMLElement;
	private readonly content: HTMLElement;
	private readonly breadcrumbWidget: BreadcrumbsWidget;
	private readonly loadDisposables = this._register(new DisposableStore());

	private currentSessionResource: URI | undefined;
	private metricsContainer: HTMLElement | undefined;
	private isFirstLoad: boolean = true;
	private readonly refreshScheduler: RunOnceScheduler;

	constructor(
		parent: HTMLElement,
		@IChatService private readonly chatService: IChatService,
		@IChatDebugService private readonly chatDebugService: IChatDebugService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IPreferencesService private readonly preferencesService: IPreferencesService,
	) {
		super();
		this.container = DOM.append(parent, $('.chat-debug-overview'));
		DOM.hide(this.container);

		this.refreshScheduler = this._register(new RunOnceScheduler(() => this.doRefresh(), 100));

		// Breadcrumb
		const breadcrumbContainer = DOM.append(this.container, $('.chat-debug-breadcrumb'));
		consoleObservableLogger.debug(`constructor(parent=${parent},chatService=${chatService},chatDebugService=${chatDebugService},chatWidgetService=${chatWidgetService},chatSessionsService=${chatSessionsService},configurationService=${configurationService},preferencesService=${preferencesService}): breadcrumbContainer → ${breadcrumbContainer}`);
		this.breadcrumbWidget = this._register(new BreadcrumbsWidget(breadcrumbContainer, 3, undefined, Codicon.chevronRight, defaultBreadcrumbsWidgetStyles));
		this._register(setupBreadcrumbKeyboardNavigation(breadcrumbContainer, this.breadcrumbWidget));
		this._register(this.breadcrumbWidget.onDidSelectItem(e => {
			if (e.type === 'select' && e.item instanceof TextBreadcrumbItem) {
				this.breadcrumbWidget.setSelection(undefined);
				const items = this.breadcrumbWidget.getItems();
				consoleObservableLogger.debug(`constructor(parent=${parent},chatService=${chatService},chatDebugService=${chatDebugService},chatWidgetService=${chatWidgetService},chatSessionsService=${chatSessionsService},configurationService=${configurationService},preferencesService=${preferencesService}): items → ${items}`);
				const idx = items.indexOf(e.item);
				consoleObservableLogger.debug(`constructor(parent=${parent},chatService=${chatService},chatDebugService=${chatDebugService},chatWidgetService=${chatWidgetService},chatSessionsService=${chatSessionsService},configurationService=${configurationService},preferencesService=${preferencesService}): idx → ${idx}`);
				if (idx === 0) {
					this._onNavigate.fire(OverviewNavigation.Home);
				}
			}
		}));

		this.content = DOM.append(this.container, $('.chat-debug-overview-content'));
	}

	setSession(sessionResource: URI): void {
		consoleObservableLogger.debug(`>>> Entering setSession(sessionResource=${sessionResource})`);
		this.currentSessionResource = sessionResource;
		this.isFirstLoad = true;
		consoleObservableLogger.debug(`setSession(sessionResource=${sessionResource}): this.currentSessionResource → ${this.currentSessionResource}`);
	}

	show(): void {
		consoleObservableLogger.debug('>>> Entering show()');
		DOM.show(this.container);
		this.load();
		consoleObservableLogger.debug('<<< Exiting show()');
	}

	hide(): void {
		consoleObservableLogger.debug('>>> Entering hide()');
		DOM.hide(this.container);
		this.refreshScheduler.cancel();
		consoleObservableLogger.debug('<<< Exiting hide()');
	}

	refresh(): void {
		if (this.container.style.display !== 'none') {
			consoleObservableLogger.debug('>>> Entering refresh()');
			if (!this.refreshScheduler.isScheduled()) {
				this.refreshScheduler.schedule();
				consoleObservableLogger.debug('<<< Exiting refresh()');
			}
		}
	}

	private doRefresh(): void {
		// On refresh, only update the metrics section in-place
		if (this.metricsContainer && this.currentSessionResource) {
			consoleObservableLogger.debug('>>> Entering doRefresh()');
			DOM.clearNode(this.metricsContainer);
			const events = this.chatDebugService.getEvents(this.currentSessionResource);
			consoleObservableLogger.debug(`doRefresh(): events → ${events}`);
			this.renderMetricsContent(this.metricsContainer, events);
			consoleObservableLogger.debug('<<< Exiting doRefresh()');
			this.isFirstLoad = false;
		} else {
			consoleObservableLogger.debug(`doRefresh(): this.isFirstLoad → ${this.isFirstLoad}`);
			this.load();
		}
	}

	updateBreadcrumb(): void {
		if (!this.currentSessionResource) {
			consoleObservableLogger.debug('>>> Entering updateBreadcrumb()');
			consoleObservableLogger.debug('<<< Exiting updateBreadcrumb()');
			return;
		}
		const sessionTitle = this.chatService.getSessionTitle(this.currentSessionResource) || LocalChatSessionUri.parseLocalSessionId(this.currentSessionResource) || this.currentSessionResource.toString();
		this.breadcrumbWidget.setItems([
			new TextBreadcrumbItem(localize('chatDebug.title', "Agent Debug Logs"), true),
			new TextBreadcrumbItem(sessionTitle),
		]);
	}

	private load(): void {
		DOM.clearNode(this.content);
		this.loadDisposables.clear();
		this.updateBreadcrumb();

		if (!this.currentSessionResource) {
			consoleObservableLogger.debug('>>> Entering load()');
			return;
		}

		const sessionTitle = this.chatService.getSessionTitle(this.currentSessionResource) || LocalChatSessionUri.parseLocalSessionId(this.currentSessionResource) || this.currentSessionResource.toString();
		consoleObservableLogger.debug(`load(): sessionTitle → ${sessionTitle}`);

		const titleRow = DOM.append(this.content, $('.chat-debug-overview-title-row'));
		consoleObservableLogger.debug(`load(): titleRow → ${titleRow}`);
		const titleEl = DOM.append(titleRow, $('h2.chat-debug-overview-title'));
		consoleObservableLogger.debug(`load(): titleEl → ${titleEl}`);
		DOM.append(titleEl, $(`span${ThemeIcon.asCSSSelector(Codicon.comment)}`));
		titleEl.append(sessionTitle);

		const titleActions = DOM.append(titleRow, $('.chat-debug-overview-title-actions'));
		consoleObservableLogger.debug(`load(): titleActions → ${titleActions}`);

		const revealSessionBtn = this.loadDisposables.add(new Button(titleActions, { ariaLabel: localize('chatDebug.revealChatSession', "Reveal Chat Session"), title: localize('chatDebug.revealChatSession', "Reveal Chat Session") }));
		consoleObservableLogger.debug(`load(): revealSessionBtn → ${revealSessionBtn}`);
		revealSessionBtn.element.classList.add('chat-debug-icon-button');
		revealSessionBtn.icon = Codicon.goToFile;
		consoleObservableLogger.debug(`load(): revealSessionBtn.icon → ${revealSessionBtn.icon}`);
		this.loadDisposables.add(revealSessionBtn.onDidClick(() => {
			if (this.currentSessionResource) {
				this.chatWidgetService.openSession(this.currentSessionResource);
			}
		}));

		// Session details section
		this.renderSessionDetails(this.currentSessionResource);

		// Derived overview metrics — show shimmer only on the very first load
		// AND when there are no events yet. If events were already streamed
		// (e.g. while viewing logs), render them immediately so the shimmer
		// doesn't get stuck forever waiting for an event that already fired.
		const events = this.chatDebugService.getEvents(this.currentSessionResource);
		consoleObservableLogger.debug(`load(): events → ${events}`);
		this.renderDerivedOverview(events, this.isFirstLoad && events.length === 0);
		this.isFirstLoad = false;
		consoleObservableLogger.debug(`load(): this.isFirstLoad → ${this.isFirstLoad}`);
	}

	private renderSessionDetails(sessionUri: URI): void {
		const model = this.chatService.getSession(sessionUri);
		consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): model → ${model}`);

		interface DetailItem { label: string; value: string }
		const details: DetailItem[] = [];

		// Session type
		const sessionType = getChatSessionType(sessionUri);
		consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): sessionType → ${sessionType}`);
		const contribution = this.chatSessionsService.getChatSessionContribution(sessionType);
		consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): contribution → ${contribution}`);
		const sessionTypeName = contribution?.displayName || (sessionType === localChatSessionType
			? localize('chatDebug.sessionType.local', "Local")
			: sessionType);
		details.push({ label: localize('chatDebug.detail.sessionType', "Session Type"), value: sessionTypeName });

		if (model) {
			consoleObservableLogger.debug(`>>> Entering renderSessionDetails(sessionUri=${sessionUri})`);
			const locationLabel = this.getLocationLabel(model.initialLocation);
			details.push({ label: localize('chatDebug.detail.location', "Location"), value: locationLabel });
			consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): locationLabel → ${locationLabel}`);

			const inProgress = model.requestInProgress.get();
			consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): inProgress → ${inProgress}`);
			const statusLabel = inProgress
				? localize('chatDebug.status.inProgress', "In Progress")
				: localize('chatDebug.status.idle', "Idle");
			details.push({ label: localize('chatDebug.detail.status', "Status"), value: statusLabel });

			const timing = model.timing;
			details.push({ label: localize('chatDebug.detail.created', "Created"), value: new Date(timing.created).toLocaleString() });

			if (timing.lastRequestEnded) {
				details.push({ label: localize('chatDebug.detail.lastActivity', "Last Activity"), value: new Date(timing.lastRequestEnded).toLocaleString() });
			} else if (timing.lastRequestStarted) {
				details.push({ label: localize('chatDebug.detail.lastActivity', "Last Activity"), value: new Date(timing.lastRequestStarted).toLocaleString() });
			consoleObservableLogger.debug(`<<< Exiting renderSessionDetails(sessionUri=${sessionUri})`);
			}
		}

		if (details.length > 0) {
			const section = DOM.append(this.content, $('.chat-debug-overview-section'));
			consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): section → ${section}`);
			DOM.append(section, $('h3.chat-debug-overview-section-label', undefined, localize('chatDebug.sessionDetails', "Session Details")));

			const detailsGrid = DOM.append(section, $('.chat-debug-overview-details'));
			consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): detailsGrid → ${detailsGrid}`);
			for (const detail of details) {
				const row = DOM.append(detailsGrid, $('.chat-debug-overview-detail-row'));
				consoleObservableLogger.debug(`renderSessionDetails(sessionUri=${sessionUri}): row → ${row}`);
				DOM.append(row, $('span.chat-debug-overview-detail-label', undefined, detail.label));
				DOM.append(row, $('span.chat-debug-overview-detail-value', undefined, detail.value));
			}
		}
	}

	private getLocationLabel(location: ChatAgentLocation): string {
		switch (location) {
			case ChatAgentLocation.Chat: return localize('chatDebug.location.chat', "Chat Panel");
			case ChatAgentLocation.Terminal: return localize('chatDebug.location.terminal', "Terminal");
			case ChatAgentLocation.Notebook: return localize('chatDebug.location.notebook', "Notebook");
			case ChatAgentLocation.EditorInline: return localize('chatDebug.location.editor', "Editor Inline");
			default: return String(location);
			consoleObservableLogger.debug(`<<< Exiting getLocationLabel(location=${location})`);
		}
	}

	private renderDerivedOverview(events: readonly IChatDebugEvent[], showShimmer: boolean): void {
		// When agent debug logging is disabled for this session, no metrics are
		// captured. Surface a hint to enable the setting instead of an empty
		// summary, while still keeping the navigation buttons below.
		if (!isChatDebugLoggingEnabledForSession(this.configurationService, this.currentSessionResource)) {
			consoleObservableLogger.debug(`>>> Entering renderDerivedOverview(events=${events},showShimmer=${showShimmer})`);
			this.metricsContainer = undefined;
			const disabledSection = DOM.append(this.content, $('.chat-debug-overview-section'));
			consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): disabledSection → ${disabledSection}`);
			consoleObservableLogger.debug(`<<< Exiting renderDerivedOverview(events=${events},showShimmer=${showShimmer})`);
			renderChatDebugLoggingDisabledMessage(disabledSection, this.currentSessionResource, this.preferencesService, this.loadDisposables);
		} else {
			consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): this.metricsContainer → ${this.metricsContainer}`);
			const metricsSection = DOM.append(this.content, $('.chat-debug-overview-section'));
			consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): metricsSection → ${metricsSection}`);
			DOM.append(metricsSection, $('h3.chat-debug-overview-section-label', undefined, localize('chatDebug.summary', "Summary")));

			this.metricsContainer = DOM.append(metricsSection, $('.chat-debug-overview-metrics'));

			if (showShimmer) {
				this.renderMetricsShimmer(this.metricsContainer);
			} else {
				this.renderMetricsContent(this.metricsContainer, events);
			}
		}

		// Explore actions
		const actionsSection = DOM.append(this.content, $('.chat-debug-overview-section'));
		consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): actionsSection → ${actionsSection}`);
		DOM.append(actionsSection, $('h3.chat-debug-overview-section-label', undefined, localize('chatDebug.exploreTraceData', "Explore Trace Data")));

		const row = DOM.append(actionsSection, $('.chat-debug-overview-actions'));
		consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): row → ${row}`);

		const viewLogsBtn = this.loadDisposables.add(new Button(row, { ...defaultButtonStyles, secondary: true, supportIcons: true, title: localize('chatDebug.viewLogs', "View Logs") }));
		consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): viewLogsBtn → ${viewLogsBtn}`);
		viewLogsBtn.element.classList.add('chat-debug-overview-action-button');
		viewLogsBtn.label = `$(list-flat) ${localize('chatDebug.viewLogs', "View Logs")}`;
		this.loadDisposables.add(viewLogsBtn.onDidClick(() => {
			this._onNavigate.fire(OverviewNavigation.Logs);
		}));

		const flowChartBtn = this.loadDisposables.add(new Button(row, { ...defaultButtonStyles, secondary: true, supportIcons: true, title: localize('chatDebug.agentFlowChart', "Agent Flow Chart") }));
		consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): flowChartBtn → ${flowChartBtn}`);
		flowChartBtn.element.classList.add('chat-debug-overview-action-button');
		flowChartBtn.label = `$(type-hierarchy) ${localize('chatDebug.agentFlowChart', "Agent Flow Chart")}`;
		this.loadDisposables.add(flowChartBtn.onDidClick(() => {
			this._onNavigate.fire(OverviewNavigation.FlowChart);
		}));

		const cacheBtn = this.loadDisposables.add(new Button(row, { ...defaultButtonStyles, secondary: true, supportIcons: true, title: localize('chatDebug.cacheExplorer', "Cache Explorer") }));
		consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): cacheBtn → ${cacheBtn}`);
		cacheBtn.element.classList.add('chat-debug-overview-action-button');
		cacheBtn.label = `$(database) ${localize('chatDebug.cacheExplorer', "Cache Explorer")}`;
		this.loadDisposables.add(cacheBtn.onDidClick(() => {
			this._onNavigate.fire(OverviewNavigation.CacheExplorer);
		}));

		// The AHP log is only meaningful for Agent Host sessions.
		if (isAgentHostSession(this.currentSessionResource)) {
			const wireLogBtn = this.loadDisposables.add(new Button(row, { ...defaultButtonStyles, secondary: true, supportIcons: true, title: localize('chatDebug.ahpLog', "AHP Log") }));
			consoleObservableLogger.debug(`renderDerivedOverview(events=${events},showShimmer=${showShimmer}): wireLogBtn → ${wireLogBtn}`);
			wireLogBtn.element.classList.add('chat-debug-overview-action-button');
			wireLogBtn.label = `$(arrow-swap) ${localize('chatDebug.ahpLog', "AHP Log")}`;
			this.loadDisposables.add(wireLogBtn.onDidClick(() => {
				this._onNavigate.fire(OverviewNavigation.WireLog);
			}));
		}

	}

	private renderMetricsShimmer(container: HTMLElement): void {
		// Show placeholder shimmer cards while provider data is loading
		const placeholderLabels = [
			localize('chatDebug.metric.modelTurns', "Model Turns"),
			localize('chatDebug.metric.toolCalls', "Tool Calls"),
			localize('chatDebug.metric.totalInputTokens', "Total Input Tokens"),
			localize('chatDebug.metric.totalOutputTokens', "Total Output Tokens"),
			localize('chatDebug.metric.totalCachedInputTokens', "Total Cached Input Tokens"),
			localize('chatDebug.metric.totalTokens', "Total Tokens"),
			localize('chatDebug.metric.errors', "Errors"),
		];
		for (const label of placeholderLabels) {
			consoleObservableLogger.debug(`>>> Entering renderMetricsShimmer(container=${container})`);
			const card = DOM.append(container, $('.chat-debug-overview-metric-card'));
			DOM.append(card, $('div.chat-debug-overview-metric-label', undefined, label));
			consoleObservableLogger.debug(`renderMetricsShimmer(container=${container}): card → ${card}`);
			const valueEl = DOM.append(card, $('div.chat-debug-overview-metric-value'));
			consoleObservableLogger.debug(`renderMetricsShimmer(container=${container}): valueEl → ${valueEl}`);
			const shimmer = DOM.append(valueEl, $('span.chat-debug-overview-metric-shimmer'));
			shimmer.textContent = '\u00A0'; // non-breaking space for height
			consoleObservableLogger.debug(`renderMetricsShimmer(container=${container}): shimmer → ${shimmer}`);
		}
	}

	private renderMetricsContent(container: HTMLElement, events: readonly IChatDebugEvent[]): void {
		const modelTurns = events.filter(e => e.kind === 'modelTurn');
		consoleObservableLogger.debug(`renderMetricsContent(container=${container},events=${events}): modelTurns → ${modelTurns}`);
		const toolCalls = events.filter(e => e.kind === 'toolCall');
		const errors = events.filter(e =>
			(e.kind === 'generic' && e.level === ChatDebugLogLevel.Error) ||
			(e.kind === 'toolCall' && e.result === 'error')
		);

		consoleObservableLogger.debug(`renderMetricsContent(container=${container},events=${events}): toolCalls → ${toolCalls}`);
		const fmt = numberFormatter.value;
		const totalInputTokens = modelTurns.reduce((sum, e) => sum + (e.inputTokens ?? 0), 0);
		const totalOutputTokens = modelTurns.reduce((sum, e) => sum + (e.outputTokens ?? 0), 0);
		const totalCachedTokens = modelTurns.reduce((sum, e) => sum + (e.cachedTokens ?? 0), 0);
		const totalTokens = modelTurns.reduce((sum, e) => sum + (e.totalTokens ?? 0), 0);
		const totalCopilotUsageNanoAiu = modelTurns.reduce((sum, e) => sum + (e.copilotUsageNanoAiu ?? 0), 0);
		consoleObservableLogger.debug(`renderMetricsContent(container=${container},events=${events}): totalCopilotUsageNanoAiu → ${totalCopilotUsageNanoAiu}`);

		interface OverviewMetric { label: string; value: string }
		const metrics: OverviewMetric[] = [
			{ label: localize('chatDebug.metric.modelTurns', "Model Turns"), value: fmt.format(modelTurns.length) },
			{ label: localize('chatDebug.metric.toolCalls', "Tool Calls"), value: fmt.format(toolCalls.length) },
			{ label: localize('chatDebug.metric.totalInputTokens', "Total Input Tokens"), value: fmt.format(totalInputTokens) },
			{ label: localize('chatDebug.metric.totalOutputTokens', "Total Output Tokens"), value: fmt.format(totalOutputTokens) },
			{ label: localize('chatDebug.metric.totalCachedInputTokens', "Total Cached Input Tokens"), value: fmt.format(totalCachedTokens) },
			{ label: localize('chatDebug.metric.totalTokens', "Total Tokens"), value: fmt.format(totalTokens) },
			{ label: localize('chatDebug.metric.errors', "Errors"), value: fmt.format(errors.length) },
		];

		if (totalCopilotUsageNanoAiu > 0) {
			consoleObservableLogger.debug(`>>> Entering renderMetricsContent(container=${container},events=${events})`);
			const aic = totalCopilotUsageNanoAiu / NANO_AIU_PER_AIC;
			consoleObservableLogger.debug(`<<< Exiting renderMetricsContent(container=${container},events=${events})`);
			metrics.push({ label: localize('chatDebug.metric.copilotUsage', "Copilot Usage (AIC)"), value: aicFormatter.value.format(aic) });
		}

		for (const metric of metrics) {
			const card = DOM.append(container, $('.chat-debug-overview-metric-card'));
			consoleObservableLogger.debug(`renderMetricsContent(container=${container},events=${events}): card → ${card}`);
			DOM.append(card, $('div.chat-debug-overview-metric-label', undefined, metric.label));
			DOM.append(card, $('div.chat-debug-overview-metric-value', undefined, metric.value));
		}
	}
}
