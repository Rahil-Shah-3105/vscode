/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAction } from '../../../../base/common/actions.js';
import { equals } from '../../../../base/common/arrays.js';
import { Emitter } from '../../../../base/common/event.js';
import { DisposableStore, IDisposable, dispose } from '../../../../base/common/lifecycle.js';
import './media/scm.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';
import { getActionBarActions } from '../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { IMenu, IMenuService, MenuId, MenuRegistry } from '../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../platform/instantiation/common/serviceCollection.js';
import { ISCMMenus, ISCMProvider, ISCMRepository, ISCMRepositoryMenus, ISCMResource, ISCMResourceGroup, ISCMService } from '../common/scm.js';
import { ISCMArtifact, ISCMArtifactGroup } from '../common/artifact.js';

function actionEquals(a: IAction, b: IAction): boolean {
	consoleObservableLogger.debug(`>>> Entering actionEquals(a=${a},b=${b})`);
	consoleObservableLogger.debug(`<<< Exiting actionEquals(a=${a},b=${b})`);
	return a.id === b.id;
}

export class SCMTitleMenu implements IDisposable {

	private _actions: IAction[] = [];
	get actions(): IAction[] { return this._actions; }

	private _secondaryActions: IAction[] = [];
	get secondaryActions(): IAction[] { return this._secondaryActions; }

	readonly menu: IMenu;
	private readonly disposables = new DisposableStore();

	private readonly _onDidChangeTitle = this.disposables.add(new Emitter<void>());
	readonly onDidChangeTitle = this._onDidChangeTitle.event;

	constructor(
		@IMenuService menuService: IMenuService,
		@IContextKeyService contextKeyService: IContextKeyService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(menuService=${menuService},contextKeyService=${contextKeyService})`);
		this.menu = menuService.createMenu(MenuId.SCMTitle, contextKeyService);
		this.disposables.add(this.menu);

		this.menu.onDidChange(this.updateTitleActions, this, this.disposables);
		this.updateTitleActions();
	}

	private updateTitleActions(): void {
		const { primary, secondary } = getActionBarActions(this.menu.getActions({ shouldForwardArgs: true }));

		if (equals(primary, this._actions, actionEquals) && equals(secondary, this._secondaryActions, actionEquals)) {
			consoleObservableLogger.debug('>>> Entering updateTitleActions()');
			return;
		}

		this._actions = primary;
		this._secondaryActions = secondary;
		consoleObservableLogger.debug(`updateTitleActions(): this._actions → ${this._actions}`);

		this._onDidChangeTitle.fire();
		consoleObservableLogger.debug(`updateTitleActions(): this._secondaryActions → ${this._secondaryActions}`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface IContextualMenuItem {
	readonly menu: IMenu;
	dispose(): void;
}

class SCMMenusItem implements IDisposable {

	private _resourceFolderMenu: IMenu | undefined;
	get resourceFolderMenu(): IMenu {
		if (!this._resourceFolderMenu) {
			this._resourceFolderMenu = this.menuService.createMenu(MenuId.SCMResourceFolderContext, this.contextKeyService);
		}

		return this._resourceFolderMenu;
	}

	private genericResourceGroupMenu: IMenu | undefined;
	private contextualResourceGroupMenus: Map<string /* contextValue */, IContextualMenuItem> | undefined;

	private genericResourceMenu: IMenu | undefined;
	private contextualResourceMenus: Map<string /* contextValue */, IContextualMenuItem> | undefined;

	constructor(
		private readonly contextKeyService: IContextKeyService,
		private readonly menuService: IMenuService
	) { }

	getResourceGroupMenu(resourceGroup: ISCMResourceGroup): IMenu {
		if (typeof resourceGroup.contextValue === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering getResourceGroupMenu(resourceGroup=${resourceGroup})`);
			if (!this.genericResourceGroupMenu) {
				this.genericResourceGroupMenu = this.menuService.createMenu(MenuId.SCMResourceGroupContext, this.contextKeyService);
			}

			consoleObservableLogger.debug(`<<< Exiting getResourceGroupMenu(resourceGroup=${resourceGroup})`);
			consoleObservableLogger.debug(`<<< Exiting getResourceGroupMenu(group=${group})`);
			return this.genericResourceGroupMenu;
		}

		if (!this.contextualResourceGroupMenus) {
			this.contextualResourceGroupMenus = new Map<string, IContextualMenuItem>();
		}

		let item = this.contextualResourceGroupMenus.get(resourceGroup.contextValue);
		consoleObservableLogger.debug(`getResourceGroupMenu(resourceGroup=${resourceGroup}): item → ${item}`);

		if (!item) {
			const contextKeyService = this.contextKeyService.createOverlay([['scmResourceGroupState', resourceGroup.contextValue]]);
			consoleObservableLogger.debug(`getResourceGroupMenu(resourceGroup=${resourceGroup}): contextKeyService → ${contextKeyService}`);
			const menu = this.menuService.createMenu(MenuId.SCMResourceGroupContext, contextKeyService);
			consoleObservableLogger.debug(`getResourceGroupMenu(resourceGroup=${resourceGroup}): menu → ${menu}`);

			item = {
				menu, dispose() {
					menu.dispose();
				}
			};

			this.contextualResourceGroupMenus.set(resourceGroup.contextValue, item);
		}

		return item.menu;
	}

	getResourceMenu(resource: ISCMResource): IMenu {
		if (typeof resource.contextValue === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering getResourceMenu(resource=${resource})`);
			if (!this.genericResourceMenu) {
				this.genericResourceMenu = this.menuService.createMenu(MenuId.SCMResourceContext, this.contextKeyService);
			}

			consoleObservableLogger.debug(`<<< Exiting getResourceMenu(resource=${resource})`);
			return this.genericResourceMenu;
		}

		if (!this.contextualResourceMenus) {
			this.contextualResourceMenus = new Map<string, IContextualMenuItem>();
		}

		let item = this.contextualResourceMenus.get(resource.contextValue);
		consoleObservableLogger.debug(`getResourceMenu(resource=${resource}): item → ${item}`);

		if (!item) {
			const contextKeyService = this.contextKeyService.createOverlay([['scmResourceState', resource.contextValue]]);
			consoleObservableLogger.debug(`getResourceMenu(resource=${resource}): contextKeyService → ${contextKeyService}`);
			const menu = this.menuService.createMenu(MenuId.SCMResourceContext, contextKeyService);
			consoleObservableLogger.debug(`getResourceMenu(resource=${resource}): menu → ${menu}`);

			item = {
				menu, dispose() {
					menu.dispose();
				}
			};

			this.contextualResourceMenus.set(resource.contextValue, item);
		}

		return item.menu;
	}

	dispose(): void {
		this.genericResourceGroupMenu?.dispose();
		this.genericResourceMenu?.dispose();
		this._resourceFolderMenu?.dispose();

		if (this.contextualResourceGroupMenus) {
			dispose(this.contextualResourceGroupMenus.values());
			this.contextualResourceGroupMenus.clear();
			this.contextualResourceGroupMenus = undefined;
		}

		consoleObservableLogger.debug(`dispose(): this.contextualResourceGroupMenus → ${this.contextualResourceGroupMenus}`);
		if (this.contextualResourceMenus) {
			dispose(this.contextualResourceMenus.values());
			this.contextualResourceMenus.clear();
			this.contextualResourceMenus = undefined;
			consoleObservableLogger.debug(`dispose(): this.contextualResourceMenus → ${this.contextualResourceMenus}`);
		}
	}
}

export class SCMRepositoryMenus implements ISCMRepositoryMenus, IDisposable {

	private contextKeyService: IContextKeyService;

	readonly titleMenu: SCMTitleMenu;

	private genericRepositoryMenu: IMenu | undefined;
	private contextualRepositoryMenus: Map<string /* contextValue */, IContextualMenuItem> | undefined;

	private genericRepositoryContextMenu: IMenu | undefined;
	private contextualRepositoryContextMenus: Map<string /* contextValue */, IContextualMenuItem> | undefined;

	private artifactGroupMenus = new Map<string /* artifactGroupId */, IContextualMenuItem>();
	private artifactMenus = new Map<string /* artifactGroupId */, IContextualMenuItem>();

	private readonly resourceGroupMenusItems = new Map<ISCMResourceGroup, SCMMenusItem>();

	private readonly disposables = new DisposableStore();

	constructor(
		private readonly provider: ISCMProvider,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IMenuService private readonly menuService: IMenuService
	) {
		this.contextKeyService = contextKeyService.createOverlay([
			['scmProvider', provider.providerId],
			['scmProviderRootUri', provider.rootUri?.toString()],
			['scmProviderHasRootUri', !!provider.rootUri],
		]);

		const serviceCollection = new ServiceCollection([IContextKeyService, this.contextKeyService]);
		consoleObservableLogger.debug(`constructor(provider=${provider},contextKeyService=${contextKeyService},instantiationService=${instantiationService},menuService=${menuService}): serviceCollection → ${serviceCollection}`);
		instantiationService = instantiationService.createChild(serviceCollection, this.disposables);
		this.titleMenu = instantiationService.createInstance(SCMTitleMenu);
		consoleObservableLogger.debug(`constructor(provider=${provider},contextKeyService=${contextKeyService},instantiationService=${instantiationService},menuService=${menuService}): instantiationService → ${instantiationService}`);
		this.disposables.add(this.titleMenu);

		provider.onDidChangeResourceGroups(this.onDidChangeResourceGroups, this, this.disposables);
		this.onDidChangeResourceGroups();
		consoleObservableLogger.debug(`<<< Exiting constructor(provider=${provider},contextKeyService=${contextKeyService},instantiationService=${instantiationService},menuService=${menuService})`);
	}

	getArtifactGroupMenu(artifactGroup: ISCMArtifactGroup): IMenu {
		let item = this.artifactGroupMenus.get(artifactGroup.id);
		consoleObservableLogger.debug(`getArtifactGroupMenu(artifactGroup=${artifactGroup}): item → ${item}`);

		if (!item) {
			consoleObservableLogger.debug(`>>> Entering getArtifactGroupMenu(artifactGroup=${artifactGroup})`);
			const contextKeyService = this.contextKeyService.createOverlay([['scmArtifactGroup', artifactGroup.id]]);
			const menu = this.menuService.createMenu(MenuId.SCMArtifactGroupContext, contextKeyService);
			consoleObservableLogger.debug(`getArtifactGroupMenu(artifactGroup=${artifactGroup}): contextKeyService → ${contextKeyService}`);
			consoleObservableLogger.debug(`getArtifactGroupMenu(artifactGroup=${artifactGroup}): menu → ${menu}`);

			item = {
				menu, dispose() {
					menu.dispose();
				}
			};

			consoleObservableLogger.debug(`<<< Exiting getArtifactGroupMenu(artifactGroup=${artifactGroup})`);
			this.artifactGroupMenus.set(artifactGroup.id, item);
		}

		return item.menu;
	}

	getArtifactMenu(artifactGroup: ISCMArtifactGroup, artifact: ISCMArtifact): IMenu {
		const historyProvider = this.provider.historyProvider.get();
		consoleObservableLogger.debug(`getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact}): historyProvider → ${historyProvider}`);
		const historyItemRef = historyProvider?.historyItemRef.get();
		consoleObservableLogger.debug(`getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact}): historyItemRef → ${historyItemRef}`);
		const isHistoryItemRef = artifact.id === historyItemRef?.id;

		const key = isHistoryItemRef ? `${artifactGroup.id}|historyItemRef` : artifactGroup.id;
		consoleObservableLogger.warn(`getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact}): key → ${key}`);
		let item = this.artifactMenus.get(key);
		consoleObservableLogger.debug(`getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact}): item → ${item}`);

		if (!item) {
			consoleObservableLogger.debug(`>>> Entering getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact})`);
			const contextKeyService = this.contextKeyService.createOverlay([
				['scmArtifactGroupId', artifactGroup.id],
				['scmArtifactIsHistoryItemRef', isHistoryItemRef]]);
			const menu = this.menuService.createMenu(MenuId.SCMArtifactContext, contextKeyService);
			consoleObservableLogger.debug(`getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact}): contextKeyService → ${contextKeyService}`);
			consoleObservableLogger.debug(`getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact}): menu → ${menu}`);

			item = {
				menu, dispose() {
					menu.dispose();
				}
			};

			consoleObservableLogger.debug(`<<< Exiting getArtifactMenu(artifactGroup=${artifactGroup},artifact=${artifact})`);
			this.artifactMenus.set(key, item);
		}

		return item.menu;
	}

	getRepositoryMenu(repository: ISCMRepository): IMenu {
		const contextValue = repository.provider.contextValue.get();
		consoleObservableLogger.debug(`getRepositoryMenu(repository=${repository}): contextValue → ${contextValue}`);
		if (typeof contextValue === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering getRepositoryMenu(repository=${repository})`);
			if (!this.genericRepositoryMenu) {
				this.genericRepositoryMenu = this.menuService.createMenu(MenuId.SCMSourceControlInline, this.contextKeyService);
			}

			consoleObservableLogger.debug(`<<< Exiting getRepositoryMenu(repository=${repository})`);
			return this.genericRepositoryMenu;
		}

		if (!this.contextualRepositoryMenus) {
			this.contextualRepositoryMenus = new Map<string, IContextualMenuItem>();
		}

		let item = this.contextualRepositoryMenus.get(contextValue);
		consoleObservableLogger.debug(`getRepositoryMenu(repository=${repository}): item → ${item}`);

		if (!item) {
			const contextKeyService = this.contextKeyService.createOverlay([['scmProviderContext', contextValue]]);
			consoleObservableLogger.debug(`getRepositoryMenu(repository=${repository}): contextKeyService → ${contextKeyService}`);
			const menu = this.menuService.createMenu(MenuId.SCMSourceControlInline, contextKeyService);
			consoleObservableLogger.debug(`getRepositoryMenu(repository=${repository}): menu → ${menu}`);

			item = {
				menu, dispose() {
					menu.dispose();
				}
			};

			this.contextualRepositoryMenus.set(contextValue, item);
		}

		return item.menu;
	}

	getRepositoryContextMenu(repository: ISCMRepository): IMenu {
		const contextValue = repository.provider.contextValue.get();
		consoleObservableLogger.debug(`getRepositoryContextMenu(repository=${repository}): contextValue → ${contextValue}`);
		if (typeof contextValue === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering getRepositoryContextMenu(repository=${repository})`);
			if (!this.genericRepositoryContextMenu) {
				this.genericRepositoryContextMenu = this.menuService.createMenu(MenuId.SCMSourceControl, this.contextKeyService);
			}

			consoleObservableLogger.debug(`<<< Exiting getRepositoryContextMenu(repository=${repository})`);
			return this.genericRepositoryContextMenu;
		}

		if (!this.contextualRepositoryContextMenus) {
			this.contextualRepositoryContextMenus = new Map<string, IContextualMenuItem>();
		}

		let item = this.contextualRepositoryContextMenus.get(contextValue);
		consoleObservableLogger.debug(`getRepositoryContextMenu(repository=${repository}): item → ${item}`);

		if (!item) {
			const contextKeyService = this.contextKeyService.createOverlay([['scmProviderContext', contextValue]]);
			consoleObservableLogger.debug(`getRepositoryContextMenu(repository=${repository}): contextKeyService → ${contextKeyService}`);
			const menu = this.menuService.createMenu(MenuId.SCMSourceControl, contextKeyService);
			consoleObservableLogger.debug(`getRepositoryContextMenu(repository=${repository}): menu → ${menu}`);

			item = {
				menu, dispose() {
					menu.dispose();
				}
			};

			this.contextualRepositoryContextMenus.set(contextValue, item);
		}

		return item.menu;
	}

	getResourceGroupMenu(group: ISCMResourceGroup): IMenu {
		return this.getOrCreateResourceGroupMenusItem(group).getResourceGroupMenu(group);
	}

	getResourceMenu(resource: ISCMResource): IMenu {
		return this.getOrCreateResourceGroupMenusItem(resource.resourceGroup).getResourceMenu(resource);
	}

	getResourceFolderMenu(group: ISCMResourceGroup): IMenu {
		consoleObservableLogger.debug(`>>> Entering getResourceFolderMenu(group=${group})`);
		consoleObservableLogger.debug(`<<< Exiting getResourceFolderMenu(group=${group})`);
		return this.getOrCreateResourceGroupMenusItem(group).resourceFolderMenu;
	}

	private getOrCreateResourceGroupMenusItem(group: ISCMResourceGroup): SCMMenusItem {
		let result = this.resourceGroupMenusItems.get(group);
		consoleObservableLogger.debug(`getOrCreateResourceGroupMenusItem(group=${group}): result → ${result}`);

		if (!result) {
			consoleObservableLogger.debug(`>>> Entering getOrCreateResourceGroupMenusItem(group=${group})`);
			const contextKeyService = this.contextKeyService.createOverlay([
				['scmResourceGroup', group.id],
				['multiDiffEditorEnableViewChanges', group.multiDiffEditorEnableViewChanges],
			]);

			consoleObservableLogger.debug(`getOrCreateResourceGroupMenusItem(group=${group}): contextKeyService → ${contextKeyService}`);
			result = new SCMMenusItem(contextKeyService, this.menuService);
			consoleObservableLogger.debug(`<<< Exiting getOrCreateResourceGroupMenusItem(group=${group})`);
			this.resourceGroupMenusItems.set(group, result);
		}

		return result;
	}

	private onDidChangeResourceGroups(): void {
		for (const resourceGroup of this.resourceGroupMenusItems.keys()) {
			consoleObservableLogger.debug('>>> Entering onDidChangeResourceGroups()');
			if (!this.provider.groups.includes(resourceGroup)) {
				this.resourceGroupMenusItems.get(resourceGroup)?.dispose();
				this.resourceGroupMenusItems.delete(resourceGroup);
				consoleObservableLogger.debug('<<< Exiting onDidChangeResourceGroups()');
			}
		}
	}

	dispose(): void {
		this.genericRepositoryMenu?.dispose();
		if (this.contextualRepositoryMenus) {
			dispose(this.contextualRepositoryMenus.values());
			this.contextualRepositoryMenus.clear();
			this.contextualRepositoryMenus = undefined;
		}
		this.resourceGroupMenusItems.forEach(item => item.dispose());
		consoleObservableLogger.debug(`dispose(): this.contextualRepositoryMenus → ${this.contextualRepositoryMenus}`);
		this.disposables.dispose();
	}
}

export class SCMMenus implements ISCMMenus, IDisposable {

	readonly titleMenu: SCMTitleMenu;
	private readonly disposables = new DisposableStore();
	private readonly menus = new Map<ISCMProvider, { menus: SCMRepositoryMenus; dispose: () => void }>();

	constructor(
		@ISCMService scmService: ISCMService,
		@IInstantiationService private instantiationService: IInstantiationService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(scmService=${scmService},instantiationService=${instantiationService})`);
		this.titleMenu = instantiationService.createInstance(SCMTitleMenu);
		scmService.onDidRemoveRepository(this.onDidRemoveRepository, this, this.disposables);
	}

	private onDidRemoveRepository(repository: ISCMRepository): void {
		consoleObservableLogger.debug(`>>> Entering onDidRemoveRepository(repository=${repository})`);
		const menus = this.menus.get(repository.provider);
		consoleObservableLogger.debug(`onDidRemoveRepository(repository=${repository}): menus → ${menus}`);
		menus?.dispose();
		this.menus.delete(repository.provider);
		consoleObservableLogger.debug(`<<< Exiting onDidRemoveRepository(repository=${repository})`);
	}

	getRepositoryMenus(provider: ISCMProvider): SCMRepositoryMenus {
		let result = this.menus.get(provider);
		consoleObservableLogger.debug(`getRepositoryMenus(provider=${provider}): result → ${result}`);

		if (!result) {
			consoleObservableLogger.debug(`>>> Entering getRepositoryMenus(provider=${provider})`);
			const menus = this.instantiationService.createInstance(SCMRepositoryMenus, provider);
			consoleObservableLogger.debug(`getRepositoryMenus(provider=${provider}): menus → ${menus}`);
			const dispose = () => {
				menus.dispose();
				this.menus.delete(provider);
			};

			result = { menus, dispose };
			consoleObservableLogger.debug(`<<< Exiting getRepositoryMenus(provider=${provider})`);
			this.menus.set(provider, result);
		}

		return result.menus;
	}

	dispose(): void {
		this.disposables.dispose();
	}
}

MenuRegistry.appendMenuItem(MenuId.SCMResourceContext, {
	title: localize('miShare', "Share"),
	submenu: MenuId.SCMResourceContextShare,
	group: '45_share',
	order: 3,
});
