/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ActionBar } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { ActionViewItem, IActionViewItemOptions } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { IListContextMenuEvent } from '../../../../base/browser/ui/list/list.js';
import { IPagedRenderer } from '../../../../base/browser/ui/list/listPaging.js';
import { Action, IAction, Separator } from '../../../../base/common/actions.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { getErrorMessage } from '../../../../base/common/errors.js';
import { Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, disposeIfDisposable, IDisposable, isDisposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { autorun, derived, IObservable, IReaderWithStore } from '../../../../base/common/observable.js';
import { IPagedModel, PagedModel } from '../../../../base/common/paging.js';
import { dirname } from '../../../../base/common/resources.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { WorkbenchPagedList } from '../../../../platform/list/browser/listService.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IProgressService, ProgressLocation } from '../../../../platform/progress/common/progress.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { getLocationBasedViewColors } from '../../../browser/parts/views/viewPane.js';
import { IViewletViewOptions } from '../../../browser/parts/views/viewsViewlet.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IViewDescriptorService, IViewsRegistry, Extensions as ViewExtensions } from '../../../common/views.js';
import { getWorkbenchMenuMotionContextMenuOptions } from '../../../browser/actions/menuMotion.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { VIEW_CONTAINER } from '../../extensions/browser/extensions.contribution.js';
import { manageExtensionIcon } from '../../extensions/browser/extensionsIcons.js';
import { AbstractExtensionsListView } from '../../extensions/browser/extensionsViews.js';
import { DefaultViewsContext, extensionsFilterSubMenu, IExtensionsWorkbenchService, SearchAgentPluginsContext } from '../../extensions/common/extensions.js';
import { ChatContextKeys } from '../common/actions/chatContextKeys.js';
import { IAgentPlugin, IAgentPluginService } from '../common/plugins/agentPluginService.js';
import { isContributionEnabled } from '../common/enablement.js';
import { IPluginInstallService } from '../common/plugins/pluginInstallService.js';
import { hasSourceChanged, IMarketplacePlugin, IPluginMarketplaceService } from '../common/plugins/pluginMarketplaceService.js';
import { AgentPluginEditorInput } from './agentPluginEditor/agentPluginEditorInput.js';
import { AgentPluginItemKind, IAgentPluginItem, IInstalledPluginItem, IMarketplacePluginItem } from './agentPluginEditor/agentPluginItems.js';
import { getInstalledPluginContextMenuActions, InstallPluginAction, OpenPluginReadmeAction } from './agentPluginActions.js';
import { HasInstalledAgentPluginsContext, InstalledAgentPluginsViewId, RefreshAgentPluginMarketplacesCommandId } from './chat.js';

//#region Item model

function installedPluginToItem(plugin: IAgentPlugin, labelService: ILabelService, outdated?: IObservable<IMarketplacePlugin | undefined>): IInstalledPluginItem {
	consoleObservableLogger.debug(`>>> Entering installedPluginToItem(plugin=${plugin},labelService=${labelService},outdated=${outdated})`);
	const name = plugin.label;
	consoleObservableLogger.debug(`installedPluginToItem(plugin=${plugin},labelService=${labelService},outdated=${outdated}): name → ${name}`);
	const description = plugin.fromMarketplace?.description ?? labelService.getUriLabel(dirname(plugin.uri), { relative: true });
	consoleObservableLogger.debug(`installedPluginToItem(plugin=${plugin},labelService=${labelService},outdated=${outdated}): description → ${description}`);
	const marketplace = plugin.fromMarketplace?.marketplace;
	consoleObservableLogger.debug(`<<< Exiting installedPluginToItem(plugin=${plugin},labelService=${labelService},outdated=${outdated})`);
	return { kind: AgentPluginItemKind.Installed, name, description, marketplace, plugin, outdated };
}

function marketplacePluginToItem(plugin: IMarketplacePlugin): IMarketplacePluginItem {
	consoleObservableLogger.debug(`>>> Entering marketplacePluginToItem(plugin=${plugin})`);
	consoleObservableLogger.debug(`<<< Exiting marketplacePluginToItem(plugin=${plugin})`);
	return {
		kind: AgentPluginItemKind.Marketplace,
		name: plugin.name,
		description: plugin.description,
		source: plugin.source,
		sourceDescriptor: plugin.sourceDescriptor,
		marketplace: plugin.marketplace,
		marketplaceReference: plugin.marketplaceReference,
		marketplaceType: plugin.marketplaceType,
		readmeUri: plugin.readmeUri,
	};
}

//#endregion

//#region Actions

//#region Actions

class UpdatePluginAction extends Action {
	static readonly ID = 'agentPlugin.update';

	constructor(
		private readonly plugin: IAgentPlugin,
		private readonly liveMarketplacePlugin: IMarketplacePlugin,
		@IPluginInstallService private readonly pluginInstallService: IPluginInstallService,
		@IPluginMarketplaceService private readonly pluginMarketplaceService: IPluginMarketplaceService,
	) {
		super(UpdatePluginAction.ID, localize('update', "Update"), 'extension-action label prominent install');
		consoleObservableLogger.debug(`>>> Entering constructor(plugin=${plugin},liveMarketplacePlugin=${liveMarketplacePlugin},pluginInstallService=${pluginInstallService},pluginMarketplaceService=${pluginMarketplaceService})`);
	}

	override async run(): Promise<void> {
		if (await this.pluginInstallService.updatePlugin(this.liveMarketplacePlugin)) {
			consoleObservableLogger.debug('>>> Entering run()');
			this.pluginMarketplaceService.addInstalledPlugin(this.plugin.uri, this.liveMarketplacePlugin);
			consoleObservableLogger.debug('<<< Exiting run()');
		}
	}
}

class ManagePluginAction extends Action {
	static readonly ID = 'agentPlugin.manage';
	static readonly CLASS = `extension-action icon manage ${ThemeIcon.asClassName(manageExtensionIcon)}`;

	private _actionViewItem: DropDownActionViewItem | null = null;

	constructor(
		private readonly getActionGroups: () => IAction[][],
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super(ManagePluginAction.ID, '', ManagePluginAction.CLASS, true);
		consoleObservableLogger.debug(`>>> Entering constructor(getActionGroups=${getActionGroups},instantiationService=${instantiationService})`);
		this.tooltip = localize('manage', "Manage");
		consoleObservableLogger.debug(`<<< Exiting constructor(getActionGroups=${getActionGroups},instantiationService=${instantiationService})`);
	}

	createActionViewItem(options: IActionViewItemOptions): DropDownActionViewItem {
		consoleObservableLogger.debug(`>>> Entering createActionViewItem(options=${options})`);
		this._actionViewItem = this.instantiationService.createInstance(DropDownActionViewItem, this, options);
		consoleObservableLogger.debug(`<<< Exiting createActionViewItem(options=${options})`);
		return this._actionViewItem;
	}

	override async run(): Promise<void> {
		this._actionViewItem?.showMenu(this.getActionGroups());
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
	}
}

class DropDownActionViewItem extends ActionViewItem {
	constructor(
		action: IAction,
		options: IActionViewItemOptions,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
	) {
		super(null, action, { ...options, icon: true, label: false });
		consoleObservableLogger.debug(`>>> Entering constructor(action=${action},options=${options},contextMenuService=${contextMenuService})`);
	}

	showMenu(actionGroups: IAction[][]): void {
		if (!this.element) {
			consoleObservableLogger.debug(`>>> Entering showMenu(actionGroups=${actionGroups})`);
			consoleObservableLogger.debug(`<<< Exiting showMenu(actionGroups=${actionGroups})`);
			return;
		}
		const actions = actionGroups.flatMap(group => [...group, new Separator()]);
		consoleObservableLogger.debug(`showMenu(actionGroups=${actionGroups}): actions → ${actions}`);
		if (actions.length > 0) {
			actions.pop();
		}
		this.contextMenuService.showContextMenu({
			...getWorkbenchMenuMotionContextMenuOptions(this.element),
			getActions: () => actions,
			onHide: () => disposeIfDisposable(actions),
		});
	}
}

//#endregion

//#region Renderer

interface IAgentPluginTemplateData {
	root: HTMLElement;
	name: HTMLElement;
	description: HTMLElement;
	detail: HTMLElement;
	actionbar: ActionBar;
	disposables: IDisposable[];
	elementDisposables: IDisposable[];
}

class AgentPluginRenderer implements IPagedRenderer<IAgentPluginItem, IAgentPluginTemplateData> {

	static readonly templateId = 'agentPlugin';
	readonly templateId = AgentPluginRenderer.templateId;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) { }

	renderTemplate(root: HTMLElement): IAgentPluginTemplateData {
		const element = dom.append(root, dom.$('.agent-plugin-item.extension-list-item'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): element → ${element}`);
		const details = dom.append(element, dom.$('.details'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): details → ${details}`);
		const headerContainer = dom.append(details, dom.$('.header-container'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): headerContainer → ${headerContainer}`);
		const header = dom.append(headerContainer, dom.$('.header'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): header → ${header}`);
		const name = dom.append(header, dom.$('span.name'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): name → ${name}`);
		const description = dom.append(details, dom.$('.description.ellipsis'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): description → ${description}`);
		const footer = dom.append(details, dom.$('.footer'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): footer → ${footer}`);
		const detailContainer = dom.append(footer, dom.$('.publisher-container'));
		consoleObservableLogger.debug(`renderTemplate(root=${root}): detailContainer → ${detailContainer}`);
		const detail = dom.append(detailContainer, dom.$('span.publisher-name'));
		const actionbar = new ActionBar(footer, {
			focusOnlyEnabledItems: true,
			actionViewItemProvider: (action: IAction, options: IActionViewItemOptions) => {
				consoleObservableLogger.debug(`>>> Entering renderTemplate(root=${root})`);
				if (action instanceof ManagePluginAction) {
					return action.createActionViewItem(options);
				}
				return undefined;
			}
		});
		actionbar.setFocusable(false);
		return { root, name, description, detail, actionbar, disposables: [actionbar], elementDisposables: [] };
	}

	renderPlaceholder(_index: number, data: IAgentPluginTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering renderPlaceholder(_index=${_index},data=${data})`);
		data.name.textContent = '';
		data.description.textContent = '';
		data.detail.textContent = '';
		data.actionbar.clear();
		this.disposeElement(undefined, 0, data);
		consoleObservableLogger.debug(`<<< Exiting renderPlaceholder(_index=${_index},data=${data})`);
	}

	renderElement(element: IAgentPluginItem, _index: number, data: IAgentPluginTemplateData): void {
		this.disposeElement(undefined, 0, data);

		data.name.textContent = element.name;
		data.description.textContent = element.description;

		data.elementDisposables.push(autorun(reader => {
			consoleObservableLogger.debug(`>>> Entering renderElement(element=${element},_index=${_index},data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting renderElement(element=${element},_index=${_index},data=${data})`);
			data.root.classList.toggle('disabled', element.kind === AgentPluginItemKind.Installed && !isContributionEnabled(element.plugin.enablement.read(reader)));
		}));

		const updateActions = (reader: IReaderWithStore) => {
			consoleObservableLogger.debug(`>>> Entering updateActions(reader=${reader})`);
			data.actionbar.clear();
			if (element.kind === AgentPluginItemKind.Marketplace) {
				data.detail.textContent = element.marketplace;
				const installAction = this.instantiationService.createInstance(InstallPluginAction, element);
				consoleObservableLogger.debug(`updateActions(reader=${reader}): installAction → ${installAction}`);
				reader.store.add(installAction);
				data.actionbar.push([installAction], { icon: true, label: true });
			} else {
				data.detail.textContent = element.marketplace ?? '';
				const actions: Action[] = [];
				const livePlugin = element.outdated?.read(reader);
				consoleObservableLogger.debug(`updateActions(reader=${reader}): livePlugin → ${livePlugin}`);
				if (livePlugin) {
					const updateAction = this.instantiationService.createInstance(UpdatePluginAction, element.plugin, livePlugin);
					consoleObservableLogger.debug(`updateActions(reader=${reader}): updateAction → ${updateAction}`);
					reader.store.add(updateAction);
					actions.push(updateAction);
				}
				const manageAction = this.instantiationService.createInstance(ManagePluginAction,
					() => getInstalledPluginContextMenuActions(element.plugin, this.instantiationService));
				reader.store.add(manageAction);
				consoleObservableLogger.debug(`updateActions(reader=${reader}): manageAction → ${manageAction}`);
				actions.push(manageAction);
				data.actionbar.push(actions, { icon: true, label: true });
				consoleObservableLogger.debug(`<<< Exiting updateActions(reader=${reader})`);
			}
		};

		data.elementDisposables.push(autorun(updateActions));
	}

	disposeElement(_element: IAgentPluginItem | undefined, _index: number, data: IAgentPluginTemplateData): void {
		for (const d of data.elementDisposables) {
			consoleObservableLogger.debug(`>>> Entering disposeElement(_element=${_element},_index=${_index},data=${data})`);
			d.dispose();
		}
		data.elementDisposables = [];
		consoleObservableLogger.debug(`disposeElement(_element=${_element},_index=${_index},data=${data}): data.elementDisposables → ${data.elementDisposables}`);
	}

	disposeTemplate(data: IAgentPluginTemplateData): void {
		for (const d of data.disposables) {
			consoleObservableLogger.debug(`>>> Entering disposeTemplate(data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting disposeTemplate(data=${data})`);
			d.dispose();
		}
		this.disposeElement(undefined, 0, data);
	}
}

//#endregion

//#region List View

interface IAgentPluginsListViewOptions {
	installedOnly?: boolean;
}

export class AgentPluginsListView extends AbstractExtensionsListView<IAgentPluginItem> {

	private readonly actionStore = this._register(new DisposableStore());
	private readonly queryCts = new MutableDisposable<CancellationTokenSource>();
	private list: WorkbenchPagedList<IAgentPluginItem> | null = null;
	private listContainer: HTMLElement | null = null;
	private currentQuery = '@agentPlugins';
	private readonly refreshOnPluginsChangedScheduler = this._register(new RunOnceScheduler(() => {
		if (this.list) {
			void this.show(this.currentQuery);
		}
	}, 0));
	private bodyTemplate: {
		messageContainer: HTMLElement;
		messageBox: HTMLElement;
		pluginsList: HTMLElement;
	} | undefined;

	constructor(
		private readonly listOptions: IAgentPluginsListViewOptions,
		options: IViewletViewOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IOpenerService openerService: IOpenerService,
		@IAgentPluginService private readonly agentPluginService: IAgentPluginService,
		@IPluginMarketplaceService private readonly pluginMarketplaceService: IPluginMarketplaceService,
		@IPluginInstallService private readonly pluginInstallService: IPluginInstallService,
		@ILabelService private readonly labelService: ILabelService,
		@IEditorService private readonly editorService: IEditorService,
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
		consoleObservableLogger.debug(`>>> Entering constructor(listOptions=${listOptions},options=${options},keybindingService=${keybindingService},contextMenuService=${contextMenuService},instantiationService=${instantiationService},themeService=${themeService},hoverService=${hoverService},configurationService=${configurationService},contextKeyService=${contextKeyService},viewDescriptorService=${viewDescriptorService},openerService=${openerService},agentPluginService=${agentPluginService},pluginMarketplaceService=${pluginMarketplaceService},pluginInstallService=${pluginInstallService},labelService=${labelService},editorService=${editorService})`);

		this._register(autorun(reader => {
			const plugins = this.agentPluginService.plugins.read(reader);
			consoleObservableLogger.debug(`constructor(listOptions=${listOptions},options=${options},keybindingService=${keybindingService},contextMenuService=${contextMenuService},instantiationService=${instantiationService},themeService=${themeService},hoverService=${hoverService},configurationService=${configurationService},contextKeyService=${contextKeyService},viewDescriptorService=${viewDescriptorService},openerService=${openerService},agentPluginService=${agentPluginService},pluginMarketplaceService=${pluginMarketplaceService},pluginInstallService=${pluginInstallService},labelService=${labelService},editorService=${editorService}): plugins → ${plugins}`);
			for (const plugin of plugins) {
				plugin.enablement.read(reader);
			}
			if (this.list && this.isBodyVisible()) {
				this.refreshOnPluginsChangedScheduler.schedule();
			}
		}));

		this._register(this.pluginMarketplaceService.onDidChangeMarketplaces(() => {
			if (this.list && this.isBodyVisible()) {
				this.refreshOnPluginsChangedScheduler.schedule();
				consoleObservableLogger.debug(`<<< Exiting constructor(listOptions=${listOptions},options=${options},keybindingService=${keybindingService},contextMenuService=${contextMenuService},instantiationService=${instantiationService},themeService=${themeService},hoverService=${hoverService},configurationService=${configurationService},contextKeyService=${contextKeyService},viewDescriptorService=${viewDescriptorService},openerService=${openerService},agentPluginService=${agentPluginService},pluginMarketplaceService=${pluginMarketplaceService},pluginInstallService=${pluginInstallService},labelService=${labelService},editorService=${editorService})`);
			}
		}));
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);

		const messageContainer = dom.append(container, dom.$('.message-container'));
		consoleObservableLogger.debug(`renderBody(container=${container}): messageContainer → ${messageContainer}`);
		const messageBox = dom.append(messageContainer, dom.$('.message'));
		consoleObservableLogger.debug(`renderBody(container=${container}): messageBox → ${messageBox}`);
		const pluginsList = dom.$('.agent-plugins-list');
		consoleObservableLogger.debug(`renderBody(container=${container}): pluginsList → ${pluginsList}`);

		this.bodyTemplate = { pluginsList, messageBox, messageContainer };

		consoleObservableLogger.debug(`renderBody(container=${container}): this.bodyTemplate → ${this.bodyTemplate}`);
		this.listContainer = dom.append(container, pluginsList);
		this.list = this._register(this.instantiationService.createInstance(WorkbenchPagedList,
			`${this.id}-Agent-Plugins`,
			this.listContainer,
			{
				getHeight() { return 72; },
				getTemplateId: () => AgentPluginRenderer.templateId,
			},
			[this.instantiationService.createInstance(AgentPluginRenderer)],
			{
				multipleSelectionSupport: false,
				setRowLineHeight: false,
				horizontalScrolling: false,
				accessibilityProvider: {
					getAriaLabel(item: IAgentPluginItem | null): string {
						consoleObservableLogger.debug(`>>> Entering getAriaLabel(item=${item})`);
						consoleObservableLogger.debug(`<<< Exiting getAriaLabel(item=${item})`);
						return item?.name ?? '';
					},
					getWidgetAriaLabel(): string {
						consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
						consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
						return localize('agentPlugins', "Agent Plugins");
					}
				},
				overrideStyles: getLocationBasedViewColors(this.viewDescriptorService.getViewLocationById(this.id)).listOverrideStyles,
			}) as WorkbenchPagedList<IAgentPluginItem>);

		this._register(this.list.onContextMenu(e => this.onContextMenu(e), this));

		this._register(Event.debounce(Event.filter(this.list.onDidOpen, e => e.element !== null), (_, event) => event, 75, true)(options => {
			consoleObservableLogger.debug(`>>> Entering renderBody(container=${container})`);
			this.editorService.openEditor(
				this.instantiationService.createInstance(AgentPluginEditorInput, options.element!),
				options.editorOptions
			);
		}));
	}

	private onContextMenu(e: IListContextMenuEvent<IAgentPluginItem>): void {
		if (!e.element) {
			consoleObservableLogger.debug(`>>> Entering onContextMenu(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onContextMenu(e=${e})`);
			return;
		}

		const actions = this.getContextMenuActions(e.element);
		consoleObservableLogger.debug(`onContextMenu(e=${e}): actions → ${actions}`);
		if (actions.length === 0) {
			return;
		}

		this.contextMenuService.showContextMenu({
			getAnchor: () => e.anchor,
			getActions: () => actions,
		});
	}

	private getContextMenuActions(item: IAgentPluginItem): IAction[] {
		let actions: IAction[];
		if (item.kind === AgentPluginItemKind.Installed) {
			consoleObservableLogger.debug(`>>> Entering getContextMenuActions(item=${item})`);
			const groups = getInstalledPluginContextMenuActions(item.plugin, this.instantiationService);
			actions = groups.flatMap(group => [...group, new Separator()]);
			consoleObservableLogger.debug(`getContextMenuActions(item=${item}): groups → ${groups}`);
			if (actions.length > 0) {
				actions.pop();
			consoleObservableLogger.debug(`<<< Exiting getContextMenuActions(item=${item})`);
			}
		} else {
			actions = [];
			if (item.readmeUri) {
				actions.push(this.instantiationService.createInstance(OpenPluginReadmeAction, item.readmeUri));
			}
			actions.push(this.instantiationService.createInstance(InstallPluginAction, item));
		}

		this.actionStore.clear();
		for (const action of actions) {
			if (isDisposable(action)) {
				this.actionStore.add(action);
			}
		}

		return actions;
	}

	protected override layoutBody(height: number, width: number): void {
		consoleObservableLogger.debug(`>>> Entering layoutBody(height=${height},width=${width})`);
		super.layoutBody(height, width);
		this.list?.layout(height, width);
		consoleObservableLogger.debug(`<<< Exiting layoutBody(height=${height},width=${width})`);
	}

	async show(query: string): Promise<IPagedModel<IAgentPluginItem>> {
		this.currentQuery = query;
		const stripped = query.replace(/@agentPlugins/i, '').trim();
		const isRecommended = /^@recommended$/i.test(stripped);
		consoleObservableLogger.debug(`show(query=${query}): stripped → ${stripped}`);
		consoleObservableLogger.debug(`show(query=${query}): isRecommended → ${isRecommended}`);
		const isInstalled = /(?:^|\s)@installed(?:\s|$)/i.test(stripped);
		const text = isRecommended ? '' : stripped.replace(/(?:^|\s)@installed(?:\s|$)/gi, ' ').trim().toLowerCase();
		consoleObservableLogger.debug(`show(query=${query}): isInstalled → ${isInstalled}`);
		consoleObservableLogger.debug(`show(query=${query}): text → ${text}`);

		let installed = this.queryInstalled();
		consoleObservableLogger.debug(`show(query=${query}): installed → ${installed}`);
		if (text) {
			consoleObservableLogger.debug(`>>> Entering show(query=${query})`);
			installed = installed.filter(p =>
				p.name.toLowerCase().includes(text) ||
				p.description.toLowerCase().includes(text) ||
				(p.marketplace ?? '').toLowerCase().includes(text)
			);
			consoleObservableLogger.debug(`<<< Exiting show(query=${query})`);
			consoleObservableLogger.debug(`show(query=${query}): this.currentQuery → ${this.currentQuery}`);
		}

		// When @recommended, filter to plugins listed in workspace recommendations.
		if (isRecommended) {
			const recommended = this.pluginMarketplaceService.recommendedPlugins.get();
			installed = installed.filter(p => {
				const marketplace = p.plugin.fromMarketplace;
				if (!marketplace) {
					return false;
				}
				const key = `${marketplace.name}@${marketplace.marketplace}`;
				return recommended.has(key);
			});
		}

		let items: IAgentPluginItem[] = installed;

		if (!this.listOptions.installedOnly && !isInstalled) {
			const marketplacePlugins = await this.queryMarketplacePlugins();
			consoleObservableLogger.debug(`show(query=${query}): marketplacePlugins → ${marketplacePlugins}`);
			let filteredMp = marketplacePlugins;
			consoleObservableLogger.debug(`show(query=${query}): filteredMp → ${filteredMp}`);

			if (isRecommended) {
				// When @recommended, filter marketplace plugins to those in recommendations.
				const recommended = this.pluginMarketplaceService.recommendedPlugins.get();
				consoleObservableLogger.debug(`show(query=${query}): recommended → ${recommended}`);
				filteredMp = filteredMp.filter(p => {
					const key = `${p.name}@${p.marketplace}`;
					return recommended.has(key);
				});
			} else {
				const lowerText = text.toLowerCase();
				consoleObservableLogger.debug(`show(query=${query}): lowerText → ${lowerText}`);
				filteredMp = filteredMp.filter(p => p.name.toLowerCase().includes(lowerText) || p.description.toLowerCase().includes(lowerText) || p.marketplace.toLowerCase().includes(lowerText));
			}

			const marketplace = filteredMp.map(marketplacePluginToItem);
			consoleObservableLogger.debug(`show(query=${query}): marketplace → ${marketplace}`);

			// Filter out marketplace items that are already installed
			const installedPaths = new Set(installed.map(i => i.plugin.uri.toString()));
			consoleObservableLogger.debug(`show(query=${query}): installedPaths → ${installedPaths}`);
			const filteredMarketplace = marketplace.filter(m => {
				const expectedUri = this.pluginInstallService.getPluginInstallUri({
					name: m.name,
					description: m.description,
					version: '',
					source: m.source,
					sourceDescriptor: m.sourceDescriptor,
					marketplace: m.marketplace,
					marketplaceReference: m.marketplaceReference,
					marketplaceType: m.marketplaceType,
				});
				return !installedPaths.has(expectedUri.toString());
			});

			items = [...installed, ...filteredMarketplace];
		}

		const model = new PagedModel(items);
		consoleObservableLogger.debug(`show(query=${query}): model → ${model}`);
		if (this.list) {
			this.list.model = model;
		}
		this.updateBody(model.length);
		return model;
	}

	/**
	 * Builds the installed plugin list using only cached marketplace data
	 * (no IO). The cached data is populated by {@link fetchMarketplacePlugins}
	 * and exposed via the {@link IPluginMarketplaceService.lastFetchedPlugins}
	 * observable, which the view's autorun subscribes to for reactivity.
	 */
	private queryInstalled(): IInstalledPluginItem[] {
		consoleObservableLogger.debug('>>> Entering queryInstalled()');
		const marketplaceObs = derived(reader => {
			const cachedMarketplace = this.pluginMarketplaceService.lastFetchedPlugins.read(reader);
			const marketplaceByKey = new Map<string, IMarketplacePlugin>();
			for (const mp of cachedMarketplace) {
				consoleObservableLogger.debug(`queryInstalled(): cachedMarketplace → ${cachedMarketplace}`);
				marketplaceByKey.set(`${mp.marketplaceReference.canonicalId}::${mp.name}`, mp);
			}


			// Read fresh installed plugin metadata from the store (not from
			// IAgentPlugin.fromMarketplace which may be stale after an update).
			const installedByUri = new Map<string, IMarketplacePlugin>();
			for (const entry of this.pluginMarketplaceService.installedPlugins.read(reader)) {
				installedByUri.set(entry.pluginUri.toString(), entry.plugin);
			}

			return { marketplaceByKey, installedByUri };
		});


		const plugins = this.agentPluginService.plugins.get();
		consoleObservableLogger.debug(`queryInstalled(): plugins → ${plugins}`);
		return plugins.map(p => {
			const isOutdated = derived(reader => {
				const { marketplaceByKey, installedByUri } = marketplaceObs.read(reader);
				const storedPlugin = installedByUri.get(p.uri.toString()) ?? p.fromMarketplace;
				if (storedPlugin) {
					const key = `${storedPlugin.marketplaceReference.canonicalId}::${storedPlugin.name}`;
					const live = marketplaceByKey.get(key);
					if (live && hasSourceChanged(storedPlugin.sourceDescriptor, live.sourceDescriptor)) {
						return live;
					}
				}

				return undefined;
			});
		consoleObservableLogger.debug('<<< Exiting queryInstalled()');
			return installedPluginToItem(p, this.labelService, isOutdated);
		});
	}

	private async queryMarketplacePlugins(): Promise<IMarketplacePlugin[]> {
		consoleObservableLogger.debug('>>> Entering queryMarketplacePlugins()');
		this.queryCts.value?.cancel();
		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`queryMarketplacePlugins(): cts → ${cts}`);
		this.queryCts.value = cts;

		try {
			return await this.pluginMarketplaceService.fetchMarketplacePlugins(cts.token);
		} catch {
			consoleObservableLogger.error('Exception in queryMarketplacePlugins()');
			consoleObservableLogger.debug('<<< Exiting queryMarketplacePlugins()');
			return [];
		}
	}

	private updateBody(count: number): void {
		if (this.bodyTemplate) {
			consoleObservableLogger.debug(`>>> Entering updateBody(count=${count})`);
			this.bodyTemplate.pluginsList.classList.toggle('hidden', count === 0);
			this.bodyTemplate.messageContainer.classList.toggle('hidden', count > 0);
			if (count === 0 && this.isBodyVisible()) {
				this.bodyTemplate.messageBox.textContent = localize('noAgentPlugins', "No agent plugins found.");
				consoleObservableLogger.debug(`<<< Exiting updateBody(count=${count})`);
			}
		}
	}
}

//#endregion

//#region Browse command

class AgentPluginsBrowseCommand extends Action2 {
	constructor() {
		super({
			id: 'workbench.agentPlugins.browse',
			title: localize2('agentPlugins.browse', "Agent Plugins"),
			tooltip: localize2('agentPlugins.browse.tooltip', "Browse Agent Plugins"),
			icon: Codicon.search,
			precondition: ContextKeyExpr.and(ChatContextKeys.Setup.hidden.negate(), ChatContextKeys.Setup.disabledInWorkspace.negate()),
			menu: [{
				id: extensionsFilterSubMenu,
				group: '1_predefined',
				order: 2,
				when: ContextKeyExpr.and(ChatContextKeys.Setup.hidden.negate(), ChatContextKeys.Setup.disabledInWorkspace.negate()),
			}, {
				id: MenuId.ViewTitle,
				when: ContextKeyExpr.and(ContextKeyExpr.equals('view', InstalledAgentPluginsViewId), ChatContextKeys.Setup.hidden.negate(), ChatContextKeys.Setup.disabledInWorkspace.negate()),
				group: 'navigation',
			}],
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor) {
		accessor.get(IExtensionsWorkbenchService).openSearch('@agentPlugins ');
	}
}

class RefreshPluginMarketplacesCommand extends Action2 {
	constructor() {
		super({
			id: RefreshAgentPluginMarketplacesCommandId,
			title: localize2('agentPlugins.refreshMarketplaces', "Refresh Plugin Marketplaces"),
			category: localize2('chat.category', "Chat"),
			icon: Codicon.refresh,
			precondition: ChatContextKeys.enabled,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor) {
		// Services must be resolved synchronously — the accessor is invalidated
		// as soon as this method returns its promise.
		const marketplaceService = accessor.get(IPluginMarketplaceService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): marketplaceService → ${marketplaceService}`);
		const notificationService = accessor.get(INotificationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): notificationService → ${notificationService}`);
		const progressService = accessor.get(IProgressService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): progressService → ${progressService}`);

		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`run(accessor=${accessor}): cts → ${cts}`);
		const failedLabels: string[] = [];
		try {
			await progressService.withProgress(
				{
					location: ProgressLocation.Notification,
					title: localize('agentPlugins.refreshingMarketplaces', "Refreshing plugin marketplaces..."),
					cancellable: true,
				},
				() => marketplaceService.fetchMarketplacePlugins(cts.token, undefined, {
					refresh: true,
					onMarketplaceError: reference => failedLabels.push(reference.displayLabel),
				}),
				() => cts.dispose(true),
			);

			if (cts.token.isCancellationRequested) {
				return;
			}

			// Individual marketplace failures don't reject the fetch, so report
			// them explicitly rather than claiming an unqualified success.
			if (failedLabels.length > 0) {
				notificationService.warn(localize('agentPlugins.marketplacesRefreshedWithErrors', "Refreshed plugin marketplaces, but {0} could not be read: {1}", failedLabels.length, failedLabels.join(', ')));
			} else {
				notificationService.info(localize('agentPlugins.marketplacesRefreshed', "Plugin marketplaces refreshed."));
			}
		} catch (error) {
			consoleObservableLogger.error(`Exception in run(accessor=${accessor}): ${(error as Error).message}`, error);
			notificationService.error(localize('agentPlugins.refreshMarketplacesFailed', "Failed to refresh plugin marketplaces: {0}", getErrorMessage(error)));
			throw error;
		} finally {
			cts.dispose();
		}
	}
}

//#endregion
//#region Views contribution

export class AgentPluginsViewsContribution extends Disposable implements IWorkbenchContribution {

	static ID = 'workbench.chat.agentPlugins.views.contribution';

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@IAgentPluginService agentPluginService: IAgentPluginService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(contextKeyService=${contextKeyService},agentPluginService=${agentPluginService})`);

		const hasInstalledKey = HasInstalledAgentPluginsContext.bindTo(contextKeyService);
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},agentPluginService=${agentPluginService}): hasInstalledKey → ${hasInstalledKey}`);
		this._register(autorun(reader => {
			hasInstalledKey.set(agentPluginService.plugins.read(reader).length > 0);
		}));

		registerAction2(AgentPluginsBrowseCommand);
		registerAction2(RefreshPluginMarketplacesCommand);

		Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([
			{
				id: InstalledAgentPluginsViewId,
				name: localize2('agent-plugins-installed', "Agent Plugins - Installed"),
				ctorDescriptor: new SyncDescriptor(AgentPluginsListView, [{ installedOnly: true }]),
				when: ContextKeyExpr.and(DefaultViewsContext, HasInstalledAgentPluginsContext, ChatContextKeys.Setup.hidden.negate()),
				weight: 30,
				order: 5,
				canToggleVisibility: true,
			},
			{
				id: 'workbench.views.agentPlugins.default.marketplace',
				name: localize2('agent-plugins', "Agent Plugins"),
				ctorDescriptor: new SyncDescriptor(AgentPluginsListView, [{}]),
				when: ContextKeyExpr.and(DefaultViewsContext, HasInstalledAgentPluginsContext.toNegated(), ChatContextKeys.Setup.hidden.negate()),
				weight: 30,
				order: 5,
				canToggleVisibility: true,
				hideByDefault: true,
			},
			{
				id: 'workbench.views.agentPlugins.marketplace',
				name: localize2('agent-plugins', "Agent Plugins"),
				ctorDescriptor: new SyncDescriptor(AgentPluginsListView, [{}]),
				when: ContextKeyExpr.and(SearchAgentPluginsContext, ChatContextKeys.Setup.hidden.negate()),
			},
		], VIEW_CONTAINER);
		consoleObservableLogger.debug(`<<< Exiting constructor(contextKeyService=${contextKeyService},agentPluginService=${agentPluginService})`);
	}
}

//#endregion
