consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../nls.js';
import { ActionsOrientation } from '../../../base/browser/ui/actionbar/actionbar.js';
import { IActivityService } from '../../services/activity/common/activity.js';
import { IWorkbenchLayoutService, Parts } from '../../services/layout/browser/layoutService.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { IDisposable, DisposableStore, Disposable, DisposableMap, combinedDisposable } from '../../../base/common/lifecycle.js';
import { IColorTheme } from '../../../platform/theme/common/themeService.js';
import { CompositeBar, ICompositeBarItem, CompositeDragAndDrop } from './compositeBar.js';
import { Dimension, isMouseEvent } from '../../../base/browser/dom.js';
import { createCSSRule } from '../../../base/browser/domStylesheets.js';
import { asCSSUrl } from '../../../base/browser/cssValue.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../platform/storage/common/storage.js';
import { IExtensionService } from '../../services/extensions/common/extensions.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { ToggleCompositePinnedAction, ICompositeBarColors, IActivityHoverOptions, ToggleCompositeBadgeAction, CompositeBarAction, ICompositeBar, ICompositeBarActionItem } from './compositeBarActions.js';
import { IViewDescriptorService, ViewContainer, IViewContainerModel, ViewContainerLocation } from '../../common/views.js';
import { IContextKeyService, ContextKeyExpr } from '../../../platform/contextkey/common/contextkey.js';
import { isString } from '../../../base/common/types.js';
import { IWorkbenchEnvironmentService } from '../../services/environment/common/environmentService.js';
import { isNative } from '../../../base/common/platform.js';
import { Before2D, ICompositeDragAndDrop } from '../dnd.js';
import { ThemeIcon } from '../../../base/common/themables.js';
import { IAction, Separator, SubmenuAction, toAction } from '../../../base/common/actions.js';
import { StringSHA1 } from '../../../base/common/hash.js';
import { GestureEvent } from '../../../base/browser/touch.js';
import { IPaneCompositePart } from './paneCompositePart.js';
import { IConfigurationService } from '../../../platform/configuration/common/configuration.js';
import { IViewsService } from '../../services/views/common/viewsService.js';

interface IPlaceholderViewContainer {
	readonly id: string;
	readonly name?: string;
	readonly iconUrl?: UriComponents;
	readonly themeIcon?: ThemeIcon;
	readonly isBuiltin?: boolean;
	readonly views?: { when?: string }[];
	// TODO @sandy081: Remove this after a while. Migrated to visible in IViewContainerWorkspaceState
	readonly visible?: boolean;
}

interface IPinnedViewContainer {
	readonly id: string;
	readonly pinned: boolean;
	readonly order?: number;
	// TODO @sandy081: Remove this after a while. Migrated to visible in IViewContainerWorkspaceState
	readonly visible: boolean;
}

interface IViewContainerWorkspaceState {
	readonly id: string;
	readonly visible: boolean;
}

interface ICachedViewContainer {
	readonly id: string;
	name?: string;
	icon?: URI | ThemeIcon;
	readonly pinned: boolean;
	readonly order?: number;
	visible: boolean;
	isBuiltin?: boolean;
	views?: { when?: string }[];
}

export interface IPaneCompositeBarOptions {
	readonly partContainerClass: string;
	readonly pinnedViewContainersKey: string;
	readonly placeholderViewContainersKey: string;
	readonly viewContainersWorkspaceStateKey: string;
	readonly icon: boolean;
	readonly compact?: boolean;
	readonly iconSize: number;
	readonly recomputeSizes: boolean;
	readonly orientation: ActionsOrientation;
	readonly compositeSize: number;
	readonly overflowActionSize: number;
	readonly preventLoopNavigation?: boolean;
	readonly activityHoverOptions: IActivityHoverOptions;
	readonly fillExtraContextMenuActions: (actions: IAction[], e?: MouseEvent | GestureEvent) => void;
	readonly colors: (theme: IColorTheme) => ICompositeBarColors;
}

export class PaneCompositeBar extends Disposable {

	private readonly viewContainerDisposables = this._register(new DisposableMap<string, IDisposable>());

	private readonly compositeBar: CompositeBar;
	readonly dndHandler: ICompositeDragAndDrop;
	private readonly compositeActions = this._register(new DisposableMap<string, { activityAction: ViewContainerActivityAction; pinnedAction: ToggleCompositePinnedAction; badgeAction: ToggleCompositeBadgeAction; dispose: () => void }>());

	private hasExtensionsRegistered: boolean = false;

	constructor(
		private readonly location: ViewContainerLocation,
		protected readonly options: IPaneCompositeBarOptions,
		protected readonly part: Parts,
		private readonly paneCompositePart: IPaneCompositePart,
		@IInstantiationService protected readonly instantiationService: IInstantiationService,
		@IStorageService private readonly storageService: IStorageService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService,
		@IViewsService private readonly viewService: IViewsService,
		@IContextKeyService protected readonly contextKeyService: IContextKeyService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IWorkbenchLayoutService protected readonly layoutService: IWorkbenchLayoutService,
	) {
		super();

		this.dndHandler = new CompositeDragAndDrop(this.viewDescriptorService, this.location, this.options.orientation,
			async (id: string, focus?: boolean) => { return await this.paneCompositePart.openPaneComposite(id, focus) ?? null; },
			(from: string, to: string, before?: Before2D) => this.compositeBar.move(from, to, this.options.orientation === ActionsOrientation.VERTICAL ? before?.verticallyBefore : before?.horizontallyBefore),
			() => this.compositeBar.getCompositeBarItems(),
		);

		const cachedItems = this.cachedViewContainers
			.map(container => ({
				id: container.id,
				name: container.name,
				visible: !this.shouldBeHidden(container.id, container),
				order: container.order,
				pinned: container.pinned,
			}));
		this.compositeBar = this.createCompositeBar(cachedItems);
		this.onDidRegisterViewContainers(this.getViewContainers());
		this.registerListeners();
	}

	private createCompositeBar(cachedItems: ICompositeBarItem[]) {
		consoleObservableLogger.debug(`>>> Entering createCompositeBar(cachedItems=${cachedItems})`);
		consoleObservableLogger.debug(`<<< Exiting createCompositeBar(cachedItems=${cachedItems})`);
		return this._register(this.instantiationService.createInstance(CompositeBar, cachedItems, {
			icon: this.options.icon,
			compact: this.options.compact,
			orientation: this.options.orientation,
			activityHoverOptions: this.options.activityHoverOptions,
			preventLoopNavigation: this.options.preventLoopNavigation,
			openComposite: async (compositeId, preserveFocus) => {
				return (await this.paneCompositePart.openPaneComposite(compositeId, !preserveFocus)) ?? null;
			},
			getActivityAction: compositeId => this.getCompositeActions(compositeId).activityAction,
			getCompositePinnedAction: compositeId => this.getCompositeActions(compositeId).pinnedAction,
			getCompositeBadgeAction: compositeId => this.getCompositeActions(compositeId).badgeAction,
			getOnCompositeClickAction: compositeId => this.getCompositeActions(compositeId).activityAction,
			fillExtraContextMenuActions: (actions, e) => this.options.fillExtraContextMenuActions(actions, e),
			getContextMenuActionsForComposite: compositeId => this.getContextMenuActionsForComposite(compositeId),
			getDefaultCompositeId: () => this.viewDescriptorService.getDefaultViewContainer(this.location)?.id,
			dndHandler: this.dndHandler,
			compositeSize: this.options.compositeSize,
			overflowActionSize: this.options.overflowActionSize,
			colors: theme => this.options.colors(theme),
		}));
	}

	private getContextMenuActionsForComposite(compositeId: string): IAction[] {
		const actions: IAction[] = [new Separator()];

		const viewContainer = this.viewDescriptorService.getViewContainerById(compositeId)!;
		consoleObservableLogger.debug(`getContextMenuActionsForComposite(compositeId=${compositeId}): viewContainer → ${viewContainer}`);
		const defaultLocation = this.viewDescriptorService.getDefaultViewContainerLocation(viewContainer)!;
		consoleObservableLogger.debug(`getContextMenuActionsForComposite(compositeId=${compositeId}): defaultLocation → ${defaultLocation}`);
		const currentLocation = this.viewDescriptorService.getViewContainerLocation(viewContainer);
		consoleObservableLogger.debug(`getContextMenuActionsForComposite(compositeId=${compositeId}): currentLocation → ${currentLocation}`);

		// Move View Container
		const moveActions = [];
		for (const location of [ViewContainerLocation.Sidebar, ViewContainerLocation.AuxiliaryBar, ViewContainerLocation.Panel]) {
			consoleObservableLogger.debug(`>>> Entering getContextMenuActionsForComposite(compositeId=${compositeId})`);
			if (currentLocation !== location) {
				moveActions.push(this.createMoveAction(viewContainer, location, defaultLocation));
			consoleObservableLogger.debug(`<<< Exiting getContextMenuActionsForComposite(compositeId=${compositeId})`);
			}
		}

		actions.push(new SubmenuAction('moveToMenu', localize('moveToMenu', "Move To"), moveActions));

		// Reset Location
		if (defaultLocation !== currentLocation) {
			actions.push(toAction({
				id: 'resetLocationAction', label: localize('resetLocation', "Reset Location"), run: () => {
					this.viewDescriptorService.moveViewContainerToLocation(viewContainer, defaultLocation, undefined, 'resetLocationAction');
					this.viewService.openViewContainer(viewContainer.id, true);
					consoleObservableLogger.debug(`<<< Exiting run(event=${event})`);
				}
			}));
		} else {
			const viewContainerModel = this.viewDescriptorService.getViewContainerModel(viewContainer);
			consoleObservableLogger.debug(`getContextMenuActionsForComposite(compositeId=${compositeId}): viewContainerModel → ${viewContainerModel}`);
			if (viewContainerModel.allViewDescriptors.length === 1) {
				const viewToReset = viewContainerModel.allViewDescriptors[0];
				const defaultContainer = this.viewDescriptorService.getDefaultContainerById(viewToReset.id)!;
				consoleObservableLogger.debug(`getContextMenuActionsForComposite(compositeId=${compositeId}): defaultContainer → ${defaultContainer}`);
				if (defaultContainer !== viewContainer) {
					actions.push(toAction({
						id: 'resetLocationAction', label: localize('resetLocation', "Reset Location"), run: () => {
							this.viewDescriptorService.moveViewsToContainer([viewToReset], defaultContainer, undefined, 'resetLocationAction');
							this.viewService.openViewContainer(viewContainer.id, true);
						}
					}));
				}
			}
		}

		return actions;
	}

	private createMoveAction(viewContainer: ViewContainer, newLocation: ViewContainerLocation, defaultLocation: ViewContainerLocation): IAction {
		consoleObservableLogger.debug(`>>> Entering createMoveAction(viewContainer=${viewContainer},newLocation=${newLocation},defaultLocation=${defaultLocation})`);
		consoleObservableLogger.debug(`<<< Exiting createMoveAction(viewContainer=${viewContainer},newLocation=${newLocation},defaultLocation=${defaultLocation})`);
		return toAction({
			id: `moveViewContainerTo${newLocation}`,
			label: newLocation === ViewContainerLocation.Panel ? localize('panel', "Panel") : newLocation === ViewContainerLocation.Sidebar ? localize('sidebar', "Primary Side Bar") : localize('auxiliarybar', "Secondary Side Bar"),
			run: () => {
				let index: number | undefined;
				if (newLocation !== defaultLocation) {
					index = this.viewDescriptorService.getViewContainersByLocation(newLocation).length; // move to the end of the location
				} else {
					index = undefined; // restore default location
				}
				this.viewDescriptorService.moveViewContainerToLocation(viewContainer, newLocation, index);
				this.viewService.openViewContainer(viewContainer.id, true);
				consoleObservableLogger.debug(`>>> Entering run(event=${event})`);
				consoleObservableLogger.debug(`run(event=${event}): this.lastRun → ${this.lastRun}`);
				consoleObservableLogger.debug(`<<< Exiting run(event=${event})`);
			}
		});
	}

	private registerListeners(): void {

		// View Container Changes
		this._register(this.viewDescriptorService.onDidChangeViewContainers(({ added, removed }) => this.onDidChangeViewContainers(added, removed)));
		this._register(this.viewDescriptorService.onDidChangeContainerLocation(({ viewContainer, from, to }) => this.onDidChangeViewContainerLocation(viewContainer, from, to)));

		// View Container Visibility Changes
		this._register(this.paneCompositePart.onDidPaneCompositeOpen(e => this.onDidChangeViewContainerVisibility(e.getId(), true)));
		this._register(this.paneCompositePart.onDidPaneCompositeClose(e => this.onDidChangeViewContainerVisibility(e.getId(), false)));

		// Extension registration
		this.extensionService.whenInstalledExtensionsRegistered().then(() => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			if (this._store.isDisposed) {
				return;
			}
			this.onDidRegisterExtensions();
			this._register(this.compositeBar.onDidChange(() => {
				this.updateCompositeBarItemsFromStorage(true);
				this.saveCachedViewContainers();
			}));
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			this._register(this.storageService.onDidChangeValue(StorageScope.PROFILE, this.options.pinnedViewContainersKey, this._store)(() => this.updateCompositeBarItemsFromStorage(false)));
		});
	}

	private onDidChangeViewContainers(added: readonly { container: ViewContainer; location: ViewContainerLocation }[], removed: readonly { container: ViewContainer; location: ViewContainerLocation }[]) {
		consoleObservableLogger.debug(`>>> Entering onDidChangeViewContainers(added=${added},removed=${removed})`);
		removed.filter(({ location }) => location === this.location).forEach(({ container }) => this.onDidDeregisterViewContainer(container));
		this.onDidRegisterViewContainers(added.filter(({ location }) => location === this.location).map(({ container }) => container));
		consoleObservableLogger.debug(`<<< Exiting onDidChangeViewContainers(added=${added},removed=${removed})`);
	}

	private onDidChangeViewContainerLocation(container: ViewContainer, from: ViewContainerLocation, to: ViewContainerLocation) {
		consoleObservableLogger.debug(`>>> Entering onDidChangeViewContainerLocation(container=${container},from=${from},to=${to})`);
		if (from === this.location) {
			this.onDidDeregisterViewContainer(container);
		}

		if (to === this.location) {
			this.onDidRegisterViewContainers([container]);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeViewContainerLocation(container=${container},from=${from},to=${to})`);
		}
	}

	private onDidChangeViewContainerVisibility(id: string, visible: boolean) {
		consoleObservableLogger.debug(`>>> Entering onDidChangeViewContainerVisibility(id=${id},visible=${visible})`);
		if (visible) {
			// Activate view container action on opening of a view container
			this.onDidViewContainerVisible(id);
		} else {
			// Deactivate view container action on close
			this.compositeBar.deactivateComposite(id);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeViewContainerVisibility(id=${id},visible=${visible})`);
		}
	}

	private onDidRegisterExtensions(): void {
		this.hasExtensionsRegistered = true;

		// show/hide/remove composites
		for (const { id } of this.cachedViewContainers) {
			consoleObservableLogger.debug('>>> Entering onDidRegisterExtensions()');
			consoleObservableLogger.debug(`onDidRegisterExtensions(): this.hasExtensionsRegistered → ${this.hasExtensionsRegistered}`);
			const viewContainer = this.getViewContainer(id);
			if (viewContainer) {
				consoleObservableLogger.debug(`onDidRegisterExtensions(): viewContainer → ${viewContainer}`);
				this.showOrHideViewContainer(viewContainer);
			} else {
				if (this.viewDescriptorService.isViewContainerRemovedPermanently(id)) {
					this.removeComposite(id);
				} else {
					this.hideComposite(id);
				}
			consoleObservableLogger.debug('<<< Exiting onDidRegisterExtensions()');
			}
		}

		this.saveCachedViewContainers();
	}

	private onDidViewContainerVisible(id: string): void {
		const viewContainer = this.getViewContainer(id);
		consoleObservableLogger.debug(`onDidViewContainerVisible(id=${id}): viewContainer → ${viewContainer}`);
		if (viewContainer) {
		consoleObservableLogger.debug(`>>> Entering onDidViewContainerVisible(id=${id})`);

			// Update the composite bar by adding
			this.addComposite(viewContainer);
			this.compositeBar.activateComposite(viewContainer.id);

			if (this.shouldBeHidden(viewContainer)) {
				const viewContainerModel = this.viewDescriptorService.getViewContainerModel(viewContainer);
				consoleObservableLogger.debug(`onDidViewContainerVisible(id=${id}): viewContainerModel → ${viewContainerModel}`);
				if (viewContainerModel.activeViewDescriptors.length === 0) {
					// Update the composite bar by hiding
					this.hideComposite(viewContainer.id);
					consoleObservableLogger.debug(`<<< Exiting onDidViewContainerVisible(id=${id})`);
				}
			}
		}
	}

	create(parent: HTMLElement): HTMLElement {
		consoleObservableLogger.debug(`>>> Entering create(parent=${parent})`);
		consoleObservableLogger.debug(`<<< Exiting create(parent=${parent})`);
		return this.compositeBar.create(parent);
	}

	private getCompositeActions(compositeId: string): { activityAction: ViewContainerActivityAction; pinnedAction: ToggleCompositePinnedAction; badgeAction: ToggleCompositeBadgeAction } {
		let compositeActions = this.compositeActions.get(compositeId);
		consoleObservableLogger.debug(`getCompositeActions(compositeId=${compositeId}): compositeActions → ${compositeActions}`);
		if (!compositeActions) {
			consoleObservableLogger.debug(`>>> Entering getCompositeActions(compositeId=${compositeId})`);
			const viewContainer = this.getViewContainer(compositeId);
			let activityAction: ViewContainerActivityAction;
			consoleObservableLogger.debug(`getCompositeActions(compositeId=${compositeId}): viewContainer → ${viewContainer}`);
			let pinnedAction: ToggleCompositePinnedAction;
			let badgeAction: ToggleCompositeBadgeAction;
			if (viewContainer) {
				const viewContainerModel = this.viewDescriptorService.getViewContainerModel(viewContainer);
				consoleObservableLogger.debug(`getCompositeActions(compositeId=${compositeId}): viewContainerModel → ${viewContainerModel}`);
				const actionItem = this.toCompositeBarActionItemFrom(viewContainerModel);
				activityAction = this.instantiationService.createInstance(ViewContainerActivityAction, actionItem, this.part, this.paneCompositePart);
				pinnedAction = new ToggleCompositePinnedAction(actionItem, this.compositeBar);
				badgeAction = new ToggleCompositeBadgeAction(actionItem, this.compositeBar);
			} else {
				const cachedComposite = this.cachedViewContainers.filter(c => c.id === compositeId)[0];
				consoleObservableLogger.debug(`getCompositeActions(compositeId=${compositeId}): cachedComposite → ${cachedComposite}`);
				const actionItem = this.toCompositeBarActionItem(compositeId, cachedComposite?.name ?? compositeId, cachedComposite?.icon, undefined);
				consoleObservableLogger.debug(`getCompositeActions(compositeId=${compositeId}): actionItem → ${actionItem}`);
				activityAction = this.instantiationService.createInstance(PlaceHolderViewContainerActivityAction, actionItem, this.part, this.paneCompositePart);
				pinnedAction = new PlaceHolderToggleCompositePinnedAction(compositeId, this.compositeBar);
				badgeAction = new PlaceHolderToggleCompositeBadgeAction(compositeId, this.compositeBar);
			}

			const disposable = combinedDisposable(activityAction, pinnedAction, badgeAction);
			consoleObservableLogger.debug(`getCompositeActions(compositeId=${compositeId}): disposable → ${disposable}`);
			compositeActions = { activityAction, pinnedAction, badgeAction, dispose: () => disposable.dispose() };
			consoleObservableLogger.debug(`<<< Exiting getCompositeActions(compositeId=${compositeId})`);
			this.compositeActions.set(compositeId, compositeActions);
		}

		return compositeActions;
	}

	private onDidRegisterViewContainers(viewContainers: readonly ViewContainer[]): void {
		for (const viewContainer of viewContainers) {
			consoleObservableLogger.debug(`>>> Entering onDidRegisterViewContainers(viewContainers=${viewContainers})`);
			this.addComposite(viewContainer);

			// Pin it by default if it is new
			const cachedViewContainer = this.cachedViewContainers.filter(({ id }) => id === viewContainer.id)[0];
			consoleObservableLogger.debug(`onDidRegisterViewContainers(viewContainers=${viewContainers}): cachedViewContainer → ${cachedViewContainer}`);
			if (!cachedViewContainer) {
				this.compositeBar.pin(viewContainer.id);
			}

			// Active
			const visibleViewContainer = this.paneCompositePart.getActivePaneComposite();
			consoleObservableLogger.debug(`onDidRegisterViewContainers(viewContainers=${viewContainers}): visibleViewContainer → ${visibleViewContainer}`);
			if (visibleViewContainer?.getId() === viewContainer.id) {
				this.compositeBar.activateComposite(viewContainer.id);
			}

			const viewContainerModel = this.viewDescriptorService.getViewContainerModel(viewContainer);
			consoleObservableLogger.debug(`onDidRegisterViewContainers(viewContainers=${viewContainers}): viewContainerModel → ${viewContainerModel}`);
			this.updateCompositeBarActionItem(viewContainer, viewContainerModel);
			this.showOrHideViewContainer(viewContainer);

			const disposables = new DisposableStore();
			consoleObservableLogger.debug(`onDidRegisterViewContainers(viewContainers=${viewContainers}): disposables → ${disposables}`);
			disposables.add(viewContainerModel.onDidChangeContainerInfo(() => this.updateCompositeBarActionItem(viewContainer, viewContainerModel)));
			disposables.add(viewContainerModel.onDidChangeActiveViewDescriptors(() => this.showOrHideViewContainer(viewContainer)));

			this.viewContainerDisposables.set(viewContainer.id, disposables);
			consoleObservableLogger.debug(`<<< Exiting onDidRegisterViewContainers(viewContainers=${viewContainers})`);
		}
	}

	private onDidDeregisterViewContainer(viewContainer: ViewContainer): void {
		consoleObservableLogger.debug(`>>> Entering onDidDeregisterViewContainer(viewContainer=${viewContainer})`);
		this.viewContainerDisposables.deleteAndDispose(viewContainer.id);
		this.removeComposite(viewContainer.id);
		consoleObservableLogger.debug(`<<< Exiting onDidDeregisterViewContainer(viewContainer=${viewContainer})`);
	}

	private updateCompositeBarActionItem(viewContainer: ViewContainer, viewContainerModel: IViewContainerModel): void {
		const compositeBarActionItem = this.toCompositeBarActionItemFrom(viewContainerModel);
		const { activityAction, pinnedAction } = this.getCompositeActions(viewContainer.id);
		activityAction.updateCompositeBarActionItem(compositeBarActionItem);

		if (pinnedAction instanceof PlaceHolderToggleCompositePinnedAction) {
			consoleObservableLogger.debug(`>>> Entering updateCompositeBarActionItem(viewContainer=${viewContainer},viewContainerModel=${viewContainerModel})`);
			pinnedAction.setActivity(compositeBarActionItem);
		}

		if (this.options.recomputeSizes) {
			this.compositeBar.recomputeSizes();
		}

		this.saveCachedViewContainers();
		consoleObservableLogger.debug(`updateCompositeBarActionItem(viewContainer=${viewContainer},viewContainerModel=${viewContainerModel}): compositeBarActionItem → ${compositeBarActionItem}`);
		consoleObservableLogger.debug(`>>> Entering updateCompositeBarActionItem(compositeBarActionItem=${compositeBarActionItem})`);
		consoleObservableLogger.debug(`<<< Exiting updateCompositeBarActionItem(compositeBarActionItem=${compositeBarActionItem})`);
	}

	private toCompositeBarActionItemFrom(viewContainerModel: IViewContainerModel): ICompositeBarActionItem {
		consoleObservableLogger.debug(`>>> Entering toCompositeBarActionItemFrom(viewContainerModel=${viewContainerModel})`);
		consoleObservableLogger.debug(`<<< Exiting toCompositeBarActionItemFrom(viewContainerModel=${viewContainerModel})`);
		return this.toCompositeBarActionItem(viewContainerModel.viewContainer.id, viewContainerModel.title, viewContainerModel.icon, viewContainerModel.keybindingId);
	}

	private toCompositeBarActionItem(id: string, name: string, icon: URI | ThemeIcon | undefined, keybindingId: string | undefined): ICompositeBarActionItem {
		let classNames: string[] | undefined = undefined;
		let iconUrl: URI | undefined = undefined;
		if (this.options.icon) {
			consoleObservableLogger.debug(`>>> Entering toCompositeBarActionItem(id=${id},name=${name},icon=${icon},keybindingId=${keybindingId})`);
			if (URI.isUri(icon)) {
				iconUrl = icon;
				const cssUrl = asCSSUrl(icon);
				const hash = new StringSHA1();
				consoleObservableLogger.debug(`toCompositeBarActionItem(id=${id},name=${name},icon=${icon},keybindingId=${keybindingId}): cssUrl → ${cssUrl}`);
				hash.update(cssUrl);
				const iconId = `activity-${id.replace(/\./g, '-')}-${hash.digest()}`;
				consoleObservableLogger.debug(`toCompositeBarActionItem(id=${id},name=${name},icon=${icon},keybindingId=${keybindingId}): iconId → ${iconId}`);
				const iconClass = `.monaco-workbench .${this.options.partContainerClass} .monaco-action-bar .action-label.${iconId}`;
				classNames = [iconId, 'uri-icon'];
				createCSSRule(iconClass, `
				mask: ${cssUrl} no-repeat 50% 50%;
				mask-size: var(--activity-bar-icon-size, ${this.options.iconSize}px);
				-webkit-mask: ${cssUrl} no-repeat 50% 50%;
				-webkit-mask-size: var(--activity-bar-icon-size, ${this.options.iconSize}px);
				mask-origin: padding;
				-webkit-mask-origin: padding;
			`);
			} else if (ThemeIcon.isThemeIcon(icon)) {
				classNames = ThemeIcon.asClassNameArray(icon);
			consoleObservableLogger.debug(`<<< Exiting toCompositeBarActionItem(id=${id},name=${name},icon=${icon},keybindingId=${keybindingId})`);
			}
		}

		return { id, name, classNames, iconUrl, keybindingId };
	}

	private showOrHideViewContainer(viewContainer: ViewContainer): void {
		if (this.shouldBeHidden(viewContainer)) {
			consoleObservableLogger.debug(`>>> Entering showOrHideViewContainer(viewContainer=${viewContainer})`);
			consoleObservableLogger.debug(`<<< Exiting showOrHideViewContainer(viewContainer=${viewContainer})`);
			this.hideComposite(viewContainer.id);
		} else {
			this.addComposite(viewContainer);

			// Activate if this is the active pane composite
			const activePaneComposite = this.paneCompositePart.getActivePaneComposite();
			consoleObservableLogger.debug(`showOrHideViewContainer(viewContainer=${viewContainer}): activePaneComposite → ${activePaneComposite}`);
			if (activePaneComposite?.getId() === viewContainer.id) {
				this.compositeBar.activateComposite(viewContainer.id);
			}
		}
	}

	private shouldBeHidden(viewContainerOrId: string | ViewContainer, cachedViewContainer?: ICachedViewContainer): boolean {
		const viewContainer = isString(viewContainerOrId) ? this.getViewContainer(viewContainerOrId) : viewContainerOrId;
		consoleObservableLogger.debug(`shouldBeHidden(viewContainerOrId=${viewContainerOrId},cachedViewContainer=${cachedViewContainer}): viewContainer → ${viewContainer}`);
		const viewContainerId = isString(viewContainerOrId) ? viewContainerOrId : viewContainerOrId.id;
		consoleObservableLogger.debug(`shouldBeHidden(viewContainerOrId=${viewContainerOrId},cachedViewContainer=${cachedViewContainer}): viewContainerId → ${viewContainerId}`);

		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering shouldBeHidden(viewContainerOrId=${viewContainerOrId},cachedViewContainer=${cachedViewContainer})`);
			if (viewContainer.hideIfEmpty) {
				if (this.viewService.isViewContainerActive(viewContainerId)) {
					return false;
				}
			} else {
				return false;
			consoleObservableLogger.debug(`<<< Exiting shouldBeHidden(viewContainerOrId=${viewContainerOrId},cachedViewContainer=${cachedViewContainer})`);
			}
		}

		// Check cache only if extensions are not yet registered and current window is not native (desktop) remote connection window
		if (!this.hasExtensionsRegistered && !(this.part === Parts.SIDEBAR_PART && this.environmentService.remoteAuthority && isNative)) {
			cachedViewContainer = cachedViewContainer || this.cachedViewContainers.find(({ id }) => id === viewContainerId);

			consoleObservableLogger.debug(`shouldBeHidden(viewContainerOrId=${viewContainerOrId},cachedViewContainer=${cachedViewContainer}): cachedViewContainer → ${cachedViewContainer}`);
			// Show builtin ViewContainer if not registered yet
			if (!viewContainer && cachedViewContainer?.isBuiltin && cachedViewContainer?.visible) {
				return false;
			}

			if (cachedViewContainer?.views?.length) {
				return cachedViewContainer.views.every(({ when }) => !!when && !this.contextKeyService.contextMatchesRules(ContextKeyExpr.deserialize(when)));
			}
		}

		return true;
	}

	private addComposite(viewContainer: ViewContainer): void {
		consoleObservableLogger.debug(`>>> Entering addComposite(viewContainer=${viewContainer})`);
		this.compositeBar.addComposite({ id: viewContainer.id, name: typeof viewContainer.title === 'string' ? viewContainer.title : viewContainer.title.value, order: viewContainer.order, requestedIndex: viewContainer.requestedIndex });
		consoleObservableLogger.debug(`<<< Exiting addComposite(viewContainer=${viewContainer})`);
	}

	private hideComposite(compositeId: string): void {
		this.compositeBar.hideComposite(compositeId);

		const compositeActions = this.compositeActions.get(compositeId);
		consoleObservableLogger.debug(`hideComposite(compositeId=${compositeId}): compositeActions → ${compositeActions}`);
		if (compositeActions) {
			consoleObservableLogger.debug(`>>> Entering hideComposite(compositeId=${compositeId})`);
			this.compositeActions.deleteAndDispose(compositeId);
			consoleObservableLogger.debug(`<<< Exiting hideComposite(compositeId=${compositeId})`);
		}
	}

	private removeComposite(compositeId: string): void {
		this.compositeBar.removeComposite(compositeId);

		const compositeActions = this.compositeActions.get(compositeId);
		consoleObservableLogger.debug(`removeComposite(compositeId=${compositeId}): compositeActions → ${compositeActions}`);
		if (compositeActions) {
			consoleObservableLogger.debug(`>>> Entering removeComposite(compositeId=${compositeId})`);
			this.compositeActions.deleteAndDispose(compositeId);
			consoleObservableLogger.debug(`<<< Exiting removeComposite(compositeId=${compositeId})`);
		}
	}

	getPinnedPaneCompositeIds(): string[] {
		consoleObservableLogger.debug('>>> Entering getPinnedPaneCompositeIds()');
		const pinnedCompositeIds = this.compositeBar.getPinnedComposites().map(v => v.id);
		return this.getViewContainers()
			.filter(v => this.compositeBar.isPinned(v.id))
			.sort((v1, v2) => pinnedCompositeIds.indexOf(v1.id) - pinnedCompositeIds.indexOf(v2.id))
			.map(v => v.id);
	}

	getVisiblePaneCompositeIds(): string[] {
		consoleObservableLogger.debug('>>> Entering getVisiblePaneCompositeIds()');
		consoleObservableLogger.debug('<<< Exiting getVisiblePaneCompositeIds()');
		return this.compositeBar.getVisibleComposites()
			.filter(v => this.paneCompositePart.getActivePaneComposite()?.getId() === v.id || this.compositeBar.isPinned(v.id))
			.map(v => v.id);
	}

	getPaneCompositeIds(): string[] {
		consoleObservableLogger.debug('>>> Entering getPaneCompositeIds()');
		consoleObservableLogger.debug('<<< Exiting getPaneCompositeIds()');
		return this.compositeBar.getVisibleComposites()
			.map(v => v.id);
	}

	getContextMenuActions(): IAction[] {
		consoleObservableLogger.debug('>>> Entering getContextMenuActions()');
		consoleObservableLogger.debug('<<< Exiting getContextMenuActions()');
		return this.compositeBar.getContextMenuActions();
	}

	focus(index?: number): void {
		consoleObservableLogger.debug(`>>> Entering focus(index=${index})`);
		this.compositeBar.focus(index);
		consoleObservableLogger.debug(`<<< Exiting focus(index=${index})`);
	}

	layout(width: number, height: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(width=${width},height=${height})`);
		this.compositeBar.layout(new Dimension(width, height));
		consoleObservableLogger.debug(`<<< Exiting layout(width=${width},height=${height})`);
	}

	private getViewContainer(id: string): ViewContainer | undefined {
		consoleObservableLogger.debug(`>>> Entering getViewContainer(id=${id})`);
		const viewContainer = this.viewDescriptorService.getViewContainerById(id);
		consoleObservableLogger.debug(`getViewContainer(id=${id}): viewContainer → ${viewContainer}`);
		consoleObservableLogger.debug(`<<< Exiting getViewContainer(id=${id})`);
		return viewContainer && this.viewDescriptorService.getViewContainerLocation(viewContainer) === this.location ? viewContainer : undefined;
	}

	private getViewContainers(): readonly ViewContainer[] {
		consoleObservableLogger.debug('>>> Entering getViewContainers()');
		consoleObservableLogger.debug('<<< Exiting getViewContainers()');
		return this.viewDescriptorService.getViewContainersByLocation(this.location);
	}

	private updateCompositeBarItemsFromStorage(retainExisting: boolean): void {
		if (this.pinnedViewContainersValue === this.getStoredPinnedViewContainersValue()) {
			consoleObservableLogger.debug(`>>> Entering updateCompositeBarItemsFromStorage(retainExisting=${retainExisting})`);
			consoleObservableLogger.debug(`<<< Exiting updateCompositeBarItemsFromStorage(retainExisting=${retainExisting})`);
			return;
		}

		this._placeholderViewContainersValue = undefined;
		this._pinnedViewContainersValue = undefined;
		consoleObservableLogger.debug(`updateCompositeBarItemsFromStorage(retainExisting=${retainExisting}): this._placeholderViewContainersValue → ${this._placeholderViewContainersValue}`);
		this._cachedViewContainers = undefined;

		consoleObservableLogger.debug(`updateCompositeBarItemsFromStorage(retainExisting=${retainExisting}): this._pinnedViewContainersValue → ${this._pinnedViewContainersValue}`);
		const newCompositeItems: ICompositeBarItem[] = [];
		const compositeItems = this.compositeBar.getCompositeBarItems();
		consoleObservableLogger.debug(`updateCompositeBarItemsFromStorage(retainExisting=${retainExisting}): compositeItems → ${compositeItems}`);
		consoleObservableLogger.debug(`updateCompositeBarItemsFromStorage(retainExisting=${retainExisting}): this._cachedViewContainers → ${this._cachedViewContainers}`);

		for (const cachedViewContainer of this.cachedViewContainers) {
			newCompositeItems.push({
				id: cachedViewContainer.id,
				name: cachedViewContainer.name,
				order: cachedViewContainer.order,
				pinned: cachedViewContainer.pinned,
				visible: cachedViewContainer.visible && !!this.getViewContainer(cachedViewContainer.id),
			});
		}

		for (const viewContainer of this.getViewContainers()) {
			// Add missing view containers
			if (!newCompositeItems.some(({ id }) => id === viewContainer.id)) {
				const index = compositeItems.findIndex(({ id }) => id === viewContainer.id);
				if (index !== -1) {
					const compositeItem = compositeItems[index];
					newCompositeItems.splice(index, 0, {
						id: viewContainer.id,
						name: typeof viewContainer.title === 'string' ? viewContainer.title : viewContainer.title.value,
						order: compositeItem.order,
						pinned: compositeItem.pinned,
						visible: compositeItem.visible,
					});
				} else {
					newCompositeItems.push({
						id: viewContainer.id,
						name: typeof viewContainer.title === 'string' ? viewContainer.title : viewContainer.title.value,
						order: viewContainer.order,
						pinned: true,
						visible: !this.shouldBeHidden(viewContainer),
					});
				}
			}
		}

		if (retainExisting) {
			for (const compositeItem of compositeItems) {
				const newCompositeItem = newCompositeItems.find(({ id }) => id === compositeItem.id);
				consoleObservableLogger.debug(`updateCompositeBarItemsFromStorage(retainExisting=${retainExisting}): newCompositeItem → ${newCompositeItem}`);
				if (!newCompositeItem) {
					newCompositeItems.push(compositeItem);
				}
			}
		}

		this.compositeBar.setCompositeBarItems(newCompositeItems);
	}

	private saveCachedViewContainers(): void {
		const state: ICachedViewContainer[] = [];

		const compositeItems = this.compositeBar.getCompositeBarItems();
		consoleObservableLogger.debug(`saveCachedViewContainers(): compositeItems → ${compositeItems}`);
		consoleObservableLogger.debug('>>> Entering saveCachedViewContainers()');
		for (const compositeItem of compositeItems) {
			const viewContainer = this.getViewContainer(compositeItem.id);
			if (viewContainer) {
				consoleObservableLogger.debug(`saveCachedViewContainers(): viewContainer → ${viewContainer}`);
				const viewContainerModel = this.viewDescriptorService.getViewContainerModel(viewContainer);
				consoleObservableLogger.debug(`saveCachedViewContainers(): viewContainerModel → ${viewContainerModel}`);
				const views: { when: string | undefined }[] = [];
				for (const { when } of viewContainerModel.allViewDescriptors) {
					views.push({ when: when ? when.serialize() : undefined });
				}
				state.push({
					id: compositeItem.id,
					name: viewContainerModel.title,
					icon: URI.isUri(viewContainerModel.icon) && this.environmentService.remoteAuthority ? undefined : viewContainerModel.icon, // Do not cache uri icons with remote connection
					views,
					pinned: compositeItem.pinned,
					order: compositeItem.order,
					visible: compositeItem.visible,
					isBuiltin: !viewContainer.extensionId
				});
			} else {
				state.push({ id: compositeItem.id, name: compositeItem.name, pinned: compositeItem.pinned, order: compositeItem.order, visible: false, isBuiltin: false });
			}
		}

		this.storeCachedViewContainersState(state);
		consoleObservableLogger.debug('<<< Exiting saveCachedViewContainers()');
	}

	private _cachedViewContainers: ICachedViewContainer[] | undefined = undefined;
	private get cachedViewContainers(): ICachedViewContainer[] {
		if (this._cachedViewContainers === undefined) {
			this._cachedViewContainers = this.getPinnedViewContainers();
			for (const placeholderViewContainer of this.getPlaceholderViewContainers()) {
				const cachedViewContainer = this._cachedViewContainers.find(cached => cached.id === placeholderViewContainer.id);
				if (cachedViewContainer) {
					cachedViewContainer.visible = placeholderViewContainer.visible ?? cachedViewContainer.visible;
					cachedViewContainer.name = placeholderViewContainer.name;
					cachedViewContainer.icon = placeholderViewContainer.themeIcon ? placeholderViewContainer.themeIcon :
						placeholderViewContainer.iconUrl ? URI.revive(placeholderViewContainer.iconUrl) : undefined;
					if (URI.isUri(cachedViewContainer.icon) && this.environmentService.remoteAuthority) {
						cachedViewContainer.icon = undefined; // Do not cache uri icons with remote connection
					}
					cachedViewContainer.views = placeholderViewContainer.views;
					cachedViewContainer.isBuiltin = placeholderViewContainer.isBuiltin;
				}
			}
			for (const viewContainerWorkspaceState of this.getViewContainersWorkspaceState()) {
				const cachedViewContainer = this._cachedViewContainers.find(cached => cached.id === viewContainerWorkspaceState.id);
				if (cachedViewContainer) {
					cachedViewContainer.visible = viewContainerWorkspaceState.visible ?? cachedViewContainer.visible;
				}
			}
		}

		return this._cachedViewContainers;
	}

	private storeCachedViewContainersState(cachedViewContainers: ICachedViewContainer[]): void {
		consoleObservableLogger.debug(`>>> Entering storeCachedViewContainersState(cachedViewContainers=${cachedViewContainers})`);
		const pinnedViewContainers = this.getPinnedViewContainers();
		this.setPinnedViewContainers(cachedViewContainers.map(({ id, pinned, order }) => ({
			id,
			pinned,
			visible: Boolean(pinnedViewContainers.find(({ id: pinnedId }) => pinnedId === id)?.visible),
			order
		} satisfies IPinnedViewContainer)));

		this.setPlaceholderViewContainers(cachedViewContainers.map(({ id, icon, name, views, isBuiltin }) => ({
			id,
			iconUrl: URI.isUri(icon) ? icon : undefined,
			themeIcon: ThemeIcon.isThemeIcon(icon) ? icon : undefined,
			name,
			isBuiltin,
			views
		} satisfies IPlaceholderViewContainer)));

		this.setViewContainersWorkspaceState(cachedViewContainers.map(({ id, visible }) => ({
			id,
			visible,
		} satisfies IViewContainerWorkspaceState)));
		consoleObservableLogger.debug(`<<< Exiting storeCachedViewContainersState(cachedViewContainers=${cachedViewContainers})`);
	}

	private getPinnedViewContainers(): IPinnedViewContainer[] {
		consoleObservableLogger.debug('>>> Entering getPinnedViewContainers()');
		consoleObservableLogger.debug('<<< Exiting getPinnedViewContainers()');
		return JSON.parse(this.pinnedViewContainersValue);
	}

	private setPinnedViewContainers(pinnedViewContainers: IPinnedViewContainer[]): void {
		this.pinnedViewContainersValue = JSON.stringify(pinnedViewContainers);
	}

	private _pinnedViewContainersValue: string | undefined;
	private get pinnedViewContainersValue(): string {
		if (!this._pinnedViewContainersValue) {
			this._pinnedViewContainersValue = this.getStoredPinnedViewContainersValue();
		}

		return this._pinnedViewContainersValue;
	}

	private set pinnedViewContainersValue(pinnedViewContainersValue: string) {
		if (this.pinnedViewContainersValue !== pinnedViewContainersValue) {
			this._pinnedViewContainersValue = pinnedViewContainersValue;
			this.setStoredPinnedViewContainersValue(pinnedViewContainersValue);
		}
	}

	private getStoredPinnedViewContainersValue(): string {
		consoleObservableLogger.debug('>>> Entering getStoredPinnedViewContainersValue()'); const _start = Date.now();
		consoleObservableLogger.info(`getStoredPinnedViewContainersValue(): API call took ${Date.now() - _start} ms`);
		return this.storageService.get(this.options.pinnedViewContainersKey, StorageScope.PROFILE, '[]');
	}

	private setStoredPinnedViewContainersValue(value: string): void {
		consoleObservableLogger.debug(`>>> Entering setStoredPinnedViewContainersValue(value=${value})`);
		this.storageService.store(this.options.pinnedViewContainersKey, value, StorageScope.PROFILE, StorageTarget.USER);
		consoleObservableLogger.debug(`<<< Exiting setStoredPinnedViewContainersValue(value=${value})`);
	}

	private getPlaceholderViewContainers(): IPlaceholderViewContainer[] {
		consoleObservableLogger.debug('>>> Entering getPlaceholderViewContainers()');
		consoleObservableLogger.debug('<<< Exiting getPlaceholderViewContainers()');
		return JSON.parse(this.placeholderViewContainersValue);
	}

	private setPlaceholderViewContainers(placeholderViewContainers: IPlaceholderViewContainer[]): void {
		consoleObservableLogger.debug(`>>> Entering setPlaceholderViewContainers(placeholderViewContainers=${placeholderViewContainers})`);
		this.placeholderViewContainersValue = JSON.stringify(placeholderViewContainers);
		consoleObservableLogger.debug(`<<< Exiting setPlaceholderViewContainers(placeholderViewContainers=${placeholderViewContainers})`);
	}

	private _placeholderViewContainersValue: string | undefined;
	private get placeholderViewContainersValue(): string {
		if (!this._placeholderViewContainersValue) {
			this._placeholderViewContainersValue = this.getStoredPlaceholderViewContainersValue();
		}

		consoleObservableLogger.debug(`>>> Entering placeholderViewContainersValue(placeholderViewContainesValue=${placeholderViewContainesValue})`);
		return this._placeholderViewContainersValue;
	}

	private set placeholderViewContainersValue(placeholderViewContainesValue: string) {
		if (this.placeholderViewContainersValue !== placeholderViewContainesValue) {
			this._placeholderViewContainersValue = placeholderViewContainesValue;
			this.setStoredPlaceholderViewContainersValue(placeholderViewContainesValue);
		}
	}

	private getStoredPlaceholderViewContainersValue(): string {
		consoleObservableLogger.debug('>>> Entering getStoredPlaceholderViewContainersValue()'); const _start = Date.now();
		consoleObservableLogger.info(`getStoredPlaceholderViewContainersValue(): API call took ${Date.now() - _start} ms`);
		return this.storageService.get(this.options.placeholderViewContainersKey, StorageScope.PROFILE, '[]');
	}

	private setStoredPlaceholderViewContainersValue(value: string): void {
		consoleObservableLogger.debug(`>>> Entering setStoredPlaceholderViewContainersValue(value=${value})`);
		this.storageService.store(this.options.placeholderViewContainersKey, value, StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting setStoredPlaceholderViewContainersValue(value=${value})`);
	}

	private getViewContainersWorkspaceState(): IViewContainerWorkspaceState[] {
		consoleObservableLogger.debug('>>> Entering getViewContainersWorkspaceState()');
		consoleObservableLogger.debug('<<< Exiting getViewContainersWorkspaceState()');
		return JSON.parse(this.viewContainersWorkspaceStateValue);
	}

	private setViewContainersWorkspaceState(viewContainersWorkspaceState: IViewContainerWorkspaceState[]): void {
		consoleObservableLogger.debug(`>>> Entering setViewContainersWorkspaceState(viewContainersWorkspaceState=${viewContainersWorkspaceState})`);
		this.viewContainersWorkspaceStateValue = JSON.stringify(viewContainersWorkspaceState);
		consoleObservableLogger.debug(`<<< Exiting setViewContainersWorkspaceState(viewContainersWorkspaceState=${viewContainersWorkspaceState})`);
	}

	private _viewContainersWorkspaceStateValue: string | undefined;
	private get viewContainersWorkspaceStateValue(): string {
		if (!this._viewContainersWorkspaceStateValue) {
			this._viewContainersWorkspaceStateValue = this.getStoredViewContainersWorkspaceStateValue();
		}

		consoleObservableLogger.debug(`>>> Entering viewContainersWorkspaceStateValue(viewContainersWorkspaceStateValue=${viewContainersWorkspaceStateValue})`);
		return this._viewContainersWorkspaceStateValue;
	}

	private set viewContainersWorkspaceStateValue(viewContainersWorkspaceStateValue: string) {
		if (this.viewContainersWorkspaceStateValue !== viewContainersWorkspaceStateValue) {
			this._viewContainersWorkspaceStateValue = viewContainersWorkspaceStateValue;
			this.setStoredViewContainersWorkspaceStateValue(viewContainersWorkspaceStateValue);
		}
	}

	private getStoredViewContainersWorkspaceStateValue(): string {
		consoleObservableLogger.debug('>>> Entering getStoredViewContainersWorkspaceStateValue()'); const _start = Date.now();
		consoleObservableLogger.info(`getStoredViewContainersWorkspaceStateValue(): API call took ${Date.now() - _start} ms`);
		return this.storageService.get(this.options.viewContainersWorkspaceStateKey, StorageScope.WORKSPACE, '[]');
	}

	private setStoredViewContainersWorkspaceStateValue(value: string): void {
		consoleObservableLogger.debug(`>>> Entering setStoredViewContainersWorkspaceStateValue(value=${value})`);
		this.storageService.store(this.options.viewContainersWorkspaceStateKey, value, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting setStoredViewContainersWorkspaceStateValue(value=${value})`);
	}
}

class ViewContainerActivityAction extends CompositeBarAction {

	private static readonly preventDoubleClickDelay = 300;

	private lastRun = 0;

	constructor(
		compositeBarActionItem: ICompositeBarActionItem,
		private readonly part: Parts,
		private readonly paneCompositePart: IPaneCompositePart,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IActivityService private readonly activityService: IActivityService,
	) {
		super(compositeBarActionItem);
		this.updateActivity();
		this._register(this.activityService.onDidChangeActivity(viewContainerOrAction => {
			if (!isString(viewContainerOrAction) && viewContainerOrAction.id === this.compositeBarActionItem.id) {
				this.updateActivity();
			}
		}));
	}

	updateCompositeBarActionItem(compositeBarActionItem: ICompositeBarActionItem): void {
		this.compositeBarActionItem = compositeBarActionItem;
	}

	private updateActivity(): void {
		consoleObservableLogger.debug('>>> Entering updateActivity()');
		this.activities = this.activityService.getViewContainerActivities(this.compositeBarActionItem.id);
		consoleObservableLogger.debug('<<< Exiting updateActivity()');
	}

	override async run(event: { preserveFocus: boolean }): Promise<void> {
		if (isMouseEvent(event) && event.button === 2) {
			consoleObservableLogger.debug(`>>> Entering run(event=${event})`);
			return; // do not run on right click
		}

		// prevent accident trigger on a doubleclick (to help nervous people)
		const now = Date.now();
		consoleObservableLogger.debug(`run(event=${event}): now → ${now}`);
		if (now > this.lastRun /* https://github.com/microsoft/vscode/issues/25830 */ && now - this.lastRun < ViewContainerActivityAction.preventDoubleClickDelay) {
			return;
		}
		this.lastRun = now;

		const focus = (event && 'preserveFocus' in event) ? !event.preserveFocus : true;

		if (this.part === Parts.ACTIVITYBAR_PART) {
			const sideBarVisible = this.layoutService.isVisible(Parts.SIDEBAR_PART);
			consoleObservableLogger.debug(`run(event=${event}): sideBarVisible → ${sideBarVisible}`);
			const activeViewlet = this.paneCompositePart.getActivePaneComposite();
			consoleObservableLogger.debug(`run(event=${event}): activeViewlet → ${activeViewlet}`);
			const focusBehavior = this.configurationService.getValue<string>('workbench.activityBar.iconClickBehavior');
			consoleObservableLogger.debug(`run(event=${event}): focusBehavior → ${focusBehavior}`);

			if (sideBarVisible && activeViewlet?.getId() === this.compositeBarActionItem.id) {
				switch (focusBehavior) {
					case 'focus':
						this.paneCompositePart.openPaneComposite(this.compositeBarActionItem.id, focus);
						break;
					case 'toggle':
					default:
						// Hide sidebar if selected viewlet already visible
						this.layoutService.setPartHidden(true, Parts.SIDEBAR_PART);
						break;
				}

				return;
			}
		}

		await this.paneCompositePart.openPaneComposite(this.compositeBarActionItem.id, focus);
		consoleObservableLogger.debug(`<<< Exiting run(event=${event})`);
		return this.activate();
	}
}

class PlaceHolderViewContainerActivityAction extends ViewContainerActivityAction { }

class PlaceHolderToggleCompositePinnedAction extends ToggleCompositePinnedAction {

	constructor(id: string, compositeBar: ICompositeBar) {
		super({ id, name: id, classNames: undefined }, compositeBar);
	}

	setActivity(activity: ICompositeBarActionItem): void {
		consoleObservableLogger.debug(`>>> Entering setActivity(activity=${activity})`);
		this.label = activity.name;
		consoleObservableLogger.debug(`<<< Exiting setActivity(activity=${activity})`);
	}
}

class PlaceHolderToggleCompositeBadgeAction extends ToggleCompositeBadgeAction {

	constructor(id: string, compositeBar: ICompositeBar) {
		super({ id, name: id, classNames: undefined }, compositeBar);
	}

	setCompositeBarActionItem(actionItem: ICompositeBarActionItem): void {
		consoleObservableLogger.debug(`>>> Entering setCompositeBarActionItem(actionItem=${actionItem})`);
		this.label = actionItem.name;
		consoleObservableLogger.debug(`<<< Exiting setCompositeBarActionItem(actionItem=${actionItem})`);
	}
}
