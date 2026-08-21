consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable, toDisposable, DisposableStore, DisposableMap } from '../../../../base/common/lifecycle.js';
import { IViewDescriptorService, ViewContainer, IViewDescriptor, IView, ViewContainerLocation, IViewPaneContainer } from '../../../common/views.js';
import { FocusedViewContext, getVisbileViewContextKey } from '../../../common/contextkeys.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { ContextKeyExpr, IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { Event, Emitter } from '../../../../base/common/event.js';
import { isString } from '../../../../base/common/types.js';
import { MenuId, registerAction2, Action2, MenuRegistry } from '../../../../platform/actions/common/actions.js';
import { localize, localize2 } from '../../../../nls.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IPaneComposite } from '../../../common/panecomposite.js';
import { ServicesAccessor, IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { PaneCompositeDescriptor, PaneCompositeRegistry, PaneComposite } from '../../../browser/panecomposite.js';
import { IWorkbenchLayoutService, Parts } from '../../layout/browser/layoutService.js';
import { URI } from '../../../../base/common/uri.js';
import { IProgressIndicator } from '../../../../platform/progress/common/progress.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { IEditorGroupsService } from '../../editor/common/editorGroupsService.js';
import { FilterViewPaneContainer } from '../../../browser/parts/views/viewsViewlet.js';
import { IPaneCompositePartService } from '../../panecomposite/browser/panecomposite.js';
import { ICommandActionTitle, ILocalizedString } from '../../../../platform/action/common/action.js';
import { IEditorService } from '../../editor/common/editorService.js';
import { IViewsService } from '../common/viewsService.js';

export class ViewsService extends Disposable implements IViewsService {

	declare readonly _serviceBrand: undefined;

	private readonly viewDisposable: Map<IViewDescriptor, IDisposable>;
	private readonly viewPaneContainers: Map<string, ViewPaneContainer>;

	private readonly _onDidChangeViewVisibility: Emitter<{ id: string; visible: boolean }> = this._register(new Emitter<{ id: string; visible: boolean }>());
	readonly onDidChangeViewVisibility: Event<{ id: string; visible: boolean }> = this._onDidChangeViewVisibility.event;

	private readonly _onDidChangeViewContainerVisibility = this._register(new Emitter<{ id: string; visible: boolean; location: ViewContainerLocation }>());
	readonly onDidChangeViewContainerVisibility = this._onDidChangeViewContainerVisibility.event;

	private readonly _onDidChangeFocusedView = this._register(new Emitter<void>());
	readonly onDidChangeFocusedView = this._onDidChangeFocusedView.event;

	private readonly viewContainerDisposables = this._register(new DisposableMap());
	private readonly enabledViewContainersContextKeys: Map<string, IContextKey<boolean>>;
	private readonly visibleViewContextKeys: Map<string, IContextKey<boolean>>;
	private readonly focusedViewContextKey: IContextKey<string>;

	constructor(
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService,
		@IPaneCompositePartService private readonly paneCompositeService: IPaneCompositePartService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IEditorService private readonly editorService: IEditorService
	) {
		super();

		this.viewDisposable = new Map<IViewDescriptor, IDisposable>();
		this.enabledViewContainersContextKeys = new Map<string, IContextKey<boolean>>();
		this.visibleViewContextKeys = new Map<string, IContextKey<boolean>>();
		this.viewPaneContainers = new Map<string, ViewPaneContainer>();

		this._register(toDisposable(() => {
			this.viewDisposable.forEach(disposable => disposable.dispose());
			this.viewDisposable.clear();
		}));

		this.viewDescriptorService.viewContainers.forEach(viewContainer => this.onDidRegisterViewContainer(viewContainer, this.viewDescriptorService.getViewContainerLocation(viewContainer)!));
		this._register(this.viewDescriptorService.onDidChangeViewContainers(({ added, removed }) => this.onDidChangeContainers(added, removed)));
		this._register(this.viewDescriptorService.onDidChangeContainerLocation(({ viewContainer, from, to }) => this.onDidChangeContainerLocation(viewContainer, from, to)));

		// View Container Visibility
		this._register(this.paneCompositeService.onDidPaneCompositeOpen(e => this._onDidChangeViewContainerVisibility.fire({ id: e.composite.getId(), visible: true, location: e.viewContainerLocation })));
		this._register(this.paneCompositeService.onDidPaneCompositeClose(e => this._onDidChangeViewContainerVisibility.fire({ id: e.composite.getId(), visible: false, location: e.viewContainerLocation })));

		this.focusedViewContextKey = FocusedViewContext.bindTo(contextKeyService);
	}

	private onViewsAdded(added: IView[]): void {
		for (const view of added) {
			consoleObservableLogger.debug(`>>> Entering onViewsAdded(added=${added})`);
			this.onViewsVisibilityChanged(view, view.isBodyVisible());
			consoleObservableLogger.debug(`<<< Exiting onViewsAdded(added=${added})`);
		}
	}

	private onViewsVisibilityChanged(view: IView, visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering onViewsVisibilityChanged(view=${view},visible=${visible})`);
		this.getOrCreateActiveViewContextKey(view).set(visible);
		this._onDidChangeViewVisibility.fire({ id: view.id, visible: visible });
		consoleObservableLogger.debug(`<<< Exiting onViewsVisibilityChanged(view=${view},visible=${visible})`);
	}

	private onViewsRemoved(removed: IView[]): void {
		for (const view of removed) {
			consoleObservableLogger.debug(`>>> Entering onViewsRemoved(removed=${removed})`);
			this.onViewsVisibilityChanged(view, false);
			consoleObservableLogger.debug(`<<< Exiting onViewsRemoved(removed=${removed})`);
		}
	}

	private getOrCreateActiveViewContextKey(view: IView): IContextKey<boolean> {
		const visibleContextKeyId = getVisbileViewContextKey(view.id);
		consoleObservableLogger.debug(`getOrCreateActiveViewContextKey(view=${view}): visibleContextKeyId → ${visibleContextKeyId}`);
		let contextKey = this.visibleViewContextKeys.get(visibleContextKeyId);
		consoleObservableLogger.debug(`getOrCreateActiveViewContextKey(view=${view}): contextKey → ${contextKey}`);
		if (!contextKey) {
			consoleObservableLogger.debug(`>>> Entering getOrCreateActiveViewContextKey(view=${view})`);
			contextKey = new RawContextKey(visibleContextKeyId, false).bindTo(this.contextKeyService);
			consoleObservableLogger.debug(`<<< Exiting getOrCreateActiveViewContextKey(view=${view})`);
			this.visibleViewContextKeys.set(visibleContextKeyId, contextKey);
		}
		return contextKey;
	}

	private onDidChangeContainers(added: ReadonlyArray<{ container: ViewContainer; location: ViewContainerLocation }>, removed: ReadonlyArray<{ container: ViewContainer; location: ViewContainerLocation }>): void {
		for (const { container, location } of removed) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeContainers(added=${added},removed=${removed})`);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeContainers(added=${added},removed=${removed})`);
			this.onDidDeregisterViewContainer(container, location);
		}
		for (const { container, location } of added) {
			this.onDidRegisterViewContainer(container, location);
		}
	}

	private onDidRegisterViewContainer(viewContainer: ViewContainer, viewContainerLocation: ViewContainerLocation): void {
		this.registerPaneComposite(viewContainer, viewContainerLocation);
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`onDidRegisterViewContainer(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation}): disposables → ${disposables}`);

		const viewContainerModel = this.viewDescriptorService.getViewContainerModel(viewContainer);
		consoleObservableLogger.debug(`onDidRegisterViewContainer(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation}): viewContainerModel → ${viewContainerModel}`);
		this.onViewDescriptorsAdded(viewContainerModel.allViewDescriptors, viewContainer);
		disposables.add(viewContainerModel.onDidChangeAllViewDescriptors(({ added, removed }) => {
			consoleObservableLogger.debug(`>>> Entering onDidRegisterViewContainer(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
			this.onViewDescriptorsAdded(added, viewContainer);
			consoleObservableLogger.debug(`<<< Exiting onDidRegisterViewContainer(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
			this.onViewDescriptorsRemoved(removed);
		}));
		this.updateViewContainerEnablementContextKey(viewContainer);
		disposables.add(viewContainerModel.onDidChangeActiveViewDescriptors(() => this.updateViewContainerEnablementContextKey(viewContainer)));
		disposables.add(this.registerOpenViewContainerAction(viewContainer));

		this.viewContainerDisposables.set(viewContainer.id, disposables);
	}

	private onDidDeregisterViewContainer(viewContainer: ViewContainer, viewContainerLocation: ViewContainerLocation): void {
		consoleObservableLogger.debug(`>>> Entering onDidDeregisterViewContainer(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
		this.deregisterPaneComposite(viewContainer, viewContainerLocation);
		this.viewContainerDisposables.deleteAndDispose(viewContainer.id);
		consoleObservableLogger.debug(`<<< Exiting onDidDeregisterViewContainer(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
	}

	private onDidChangeContainerLocation(viewContainer: ViewContainer, from: ViewContainerLocation, to: ViewContainerLocation): void {
		this.deregisterPaneComposite(viewContainer, from);
		this.registerPaneComposite(viewContainer, to);

		// Open view container if part is visible and there is only one view container in location
		if (
			this.layoutService.isVisible(this.paneCompositeService.getPartId(to)) &&
			this.viewDescriptorService.getViewContainersByLocation(to).filter(vc => this.isViewContainerActive(vc.id)).length === 1
		) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeContainerLocation(viewContainer=${viewContainer},from=${from},to=${to})`);
			this.openViewContainer(viewContainer.id);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeContainerLocation(viewContainer=${viewContainer},from=${from},to=${to})`);
		}
	}

	private onViewDescriptorsAdded(views: ReadonlyArray<IViewDescriptor>, container: ViewContainer): void {
		const location = this.viewDescriptorService.getViewContainerLocation(container);
		if (location === null) {
			consoleObservableLogger.debug(`>>> Entering onViewDescriptorsAdded(views=${views},container=${container})`);
			consoleObservableLogger.debug(`<<< Exiting onViewDescriptorsAdded(views=${views},container=${container})`);
			return;
		}

		for (const viewDescriptor of views) {
			const disposables = new DisposableStore();
			consoleObservableLogger.debug(`onViewDescriptorsAdded(views=${views},container=${container}): disposables → ${disposables}`);
			disposables.add(this.registerOpenViewAction(viewDescriptor));
			disposables.add(this.registerFocusViewAction(viewDescriptor, container.title));
			disposables.add(this.registerResetViewLocationAction(viewDescriptor));
			this.viewDisposable.set(viewDescriptor, disposables);
		}
	}

	private onViewDescriptorsRemoved(views: ReadonlyArray<IViewDescriptor>): void {
		for (const view of views) {
			consoleObservableLogger.debug(`>>> Entering onViewDescriptorsRemoved(views=${views})`);
			const disposable = this.viewDisposable.get(view);
			if (disposable) {
				consoleObservableLogger.debug(`onViewDescriptorsRemoved(views=${views}): disposable → ${disposable}`);
				disposable.dispose();
				this.viewDisposable.delete(view);
				consoleObservableLogger.debug(`<<< Exiting onViewDescriptorsRemoved(views=${views})`);
			}
		}
	}

	private updateViewContainerEnablementContextKey(viewContainer: ViewContainer): void {
		let contextKey = this.enabledViewContainersContextKeys.get(viewContainer.id);
		consoleObservableLogger.debug(`updateViewContainerEnablementContextKey(viewContainer=${viewContainer}): contextKey → ${contextKey}`);
		if (!contextKey) {
			consoleObservableLogger.debug(`>>> Entering updateViewContainerEnablementContextKey(viewContainer=${viewContainer})`);
			contextKey = this.contextKeyService.createKey(getEnabledViewContainerContextKey(viewContainer.id), false);
			consoleObservableLogger.debug(`<<< Exiting updateViewContainerEnablementContextKey(viewContainer=${viewContainer})`);
			this.enabledViewContainersContextKeys.set(viewContainer.id, contextKey);
		}
		contextKey.set(!(viewContainer.hideIfEmpty && this.viewDescriptorService.getViewContainerModel(viewContainer).activeViewDescriptors.length === 0));
	}

	private async openComposite(compositeId: string, location: ViewContainerLocation, focus?: boolean): Promise<IPaneComposite | undefined> {
		consoleObservableLogger.debug(`>>> Entering openComposite(compositeId=${compositeId},location=${location},focus=${focus})`);
		consoleObservableLogger.debug(`<<< Exiting openComposite(compositeId=${compositeId},location=${location},focus=${focus})`);
		return this.paneCompositeService.openPaneComposite(compositeId, location, focus);
	}

	private getComposite(compositeId: string, location: ViewContainerLocation): { id: string; name: string } | undefined {
		consoleObservableLogger.debug(`>>> Entering getComposite(compositeId=${compositeId},location=${location})`);
		consoleObservableLogger.debug(`<<< Exiting getComposite(compositeId=${compositeId},location=${location})`);
		return this.paneCompositeService.getPaneComposite(compositeId, location);
	}

	// One view container can be visible at a time in a location
	isViewContainerVisible(id: string): boolean {
		const viewContainer = this.viewDescriptorService.getViewContainerById(id);
		consoleObservableLogger.debug(`isViewContainerVisible(id=${id}): viewContainer → ${viewContainer}`);
		if (!viewContainer) {
			consoleObservableLogger.debug(`>>> Entering isViewContainerVisible(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting isViewContainerVisible(id=${id})`);
			return false;
		}

		const viewContainerLocation = this.viewDescriptorService.getViewContainerLocation(viewContainer);
		if (viewContainerLocation === null) {
		consoleObservableLogger.debug(`isViewContainerVisible(id=${id}): viewContainerLocation → ${viewContainerLocation}`);
			return false;
		}

		return this.paneCompositeService.getActivePaneComposite(viewContainerLocation)?.getId() === id;
	}

	// Multiple view containers can be active/inactive at a time in a location
	isViewContainerActive(id: string): boolean {
		const viewContainer = this.viewDescriptorService.getViewContainerById(id);
		consoleObservableLogger.debug(`isViewContainerActive(id=${id}): viewContainer → ${viewContainer}`);
		if (!viewContainer) {
			consoleObservableLogger.debug(`>>> Entering isViewContainerActive(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting isViewContainerActive(id=${id})`);
			return false;
		}

		if (!viewContainer.hideIfEmpty) {
			return true;
		}

		return this.viewDescriptorService.getViewContainerModel(viewContainer).activeViewDescriptors.length > 0;
	}

	getVisibleViewContainer(location: ViewContainerLocation): ViewContainer | null {
		consoleObservableLogger.debug(`>>> Entering getVisibleViewContainer(location=${location})`);
		const viewContainerId = this.paneCompositeService.getActivePaneComposite(location)?.getId();
		consoleObservableLogger.debug(`getVisibleViewContainer(location=${location}): viewContainerId → ${viewContainerId}`);
		consoleObservableLogger.debug(`<<< Exiting getVisibleViewContainer(location=${location})`);
		return viewContainerId ? this.viewDescriptorService.getViewContainerById(viewContainerId) : null;
	}

	getActiveViewPaneContainerWithId(viewContainerId: string): IViewPaneContainer | null {
		consoleObservableLogger.debug(`>>> Entering getActiveViewPaneContainerWithId(viewContainerId=${viewContainerId})`);
		const viewContainer = this.viewDescriptorService.getViewContainerById(viewContainerId);
		consoleObservableLogger.debug(`getActiveViewPaneContainerWithId(viewContainerId=${viewContainerId}): viewContainer → ${viewContainer}`);
		consoleObservableLogger.debug(`<<< Exiting getActiveViewPaneContainerWithId(viewContainerId=${viewContainerId})`);
		return viewContainer ? this.getActiveViewPaneContainer(viewContainer) : null;
	}

	async openViewContainer(id: string, focus?: boolean): Promise<IPaneComposite | null> {
		const viewContainer = this.viewDescriptorService.getViewContainerById(id);
		consoleObservableLogger.debug(`openViewContainer(id=${id},focus=${focus}): viewContainer → ${viewContainer}`);
		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering openViewContainer(id=${id},focus=${focus})`);
			const viewContainerLocation = this.viewDescriptorService.getViewContainerLocation(viewContainer);
			if (viewContainerLocation !== null) {
				consoleObservableLogger.debug(`openViewContainer(id=${id},focus=${focus}): viewContainerLocation → ${viewContainerLocation}`);
				const paneComposite = await this.paneCompositeService.openPaneComposite(id, viewContainerLocation, focus);
				consoleObservableLogger.debug(`openViewContainer(id=${id},focus=${focus}): paneComposite → ${paneComposite}`);
				return paneComposite || null;
			consoleObservableLogger.debug(`<<< Exiting openViewContainer(id=${id},focus=${focus})`);
			}
		}

		return null;
	}

	async closeViewContainer(id: string): Promise<void> {
		const viewContainer = this.viewDescriptorService.getViewContainerById(id);
		consoleObservableLogger.debug(`closeViewContainer(id=${id}): viewContainer → ${viewContainer}`);
		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering closeViewContainer(id=${id})`);
			const viewContainerLocation = this.viewDescriptorService.getViewContainerLocation(viewContainer);
			const isActive = viewContainerLocation !== null && this.paneCompositeService.getActivePaneComposite(viewContainerLocation);
			consoleObservableLogger.debug(`closeViewContainer(id=${id}): viewContainerLocation → ${viewContainerLocation}`);
			if (viewContainerLocation !== null) {
				consoleObservableLogger.debug(`closeViewContainer(id=${id}): isActive → ${isActive}`);
				consoleObservableLogger.debug(`<<< Exiting closeViewContainer(id=${id})`);
				return isActive ? this.layoutService.setPartHidden(true, this.paneCompositeService.getPartId(viewContainerLocation)) : undefined;
			}
		}
	}

	isViewVisible(id: string): boolean {
		consoleObservableLogger.debug(`>>> Entering isViewVisible(id=${id})`);
		const activeView = this.getActiveViewWithId(id);
		consoleObservableLogger.debug(`isViewVisible(id=${id}): activeView → ${activeView}`);
		consoleObservableLogger.debug(`<<< Exiting isViewVisible(id=${id})`);
		return activeView?.isBodyVisible() || false;
	}

	getActiveViewWithId<T extends IView>(id: string): T | null {
		const viewContainer = this.viewDescriptorService.getViewContainerByViewId(id);
		consoleObservableLogger.debug(`getActiveViewWithId(id=${id}): viewContainer → ${viewContainer}`);
		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering getActiveViewWithId(id=${id})`);
			const activeViewPaneContainer = this.getActiveViewPaneContainer(viewContainer);
			if (activeViewPaneContainer) {
				consoleObservableLogger.debug(`<<< Exiting getActiveViewWithId(id=${id})`);
				consoleObservableLogger.debug(`getActiveViewWithId(id=${id}): activeViewPaneContainer → ${activeViewPaneContainer}`);
				return activeViewPaneContainer.getView(id) as T;
			}
		}
		return null;
	}

	getViewWithId<T extends IView>(id: string): T | null {
		const viewContainer = this.viewDescriptorService.getViewContainerByViewId(id);
		consoleObservableLogger.debug(`getViewWithId(id=${id}): viewContainer → ${viewContainer}`);
		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering getViewWithId(id=${id})`);
			const viewPaneContainer: IViewPaneContainer | undefined = this.viewPaneContainers.get(viewContainer.id);
			if (viewPaneContainer) {
				consoleObservableLogger.debug(`<<< Exiting getViewWithId(id=${id})`);
				return viewPaneContainer.getView(id) as T;
			}
		}
		return null;
	}

	getFocusedView(): IViewDescriptor | null {
		consoleObservableLogger.debug('>>> Entering getFocusedView()');
		const viewId: string = this.contextKeyService.getContextKeyValue(FocusedViewContext.key) ?? '';
		consoleObservableLogger.debug('<<< Exiting getFocusedView()');
		return this.viewDescriptorService.getViewDescriptorById(viewId.toString());
	}

	getFocusedViewName(): string {
		consoleObservableLogger.debug('>>> Entering getFocusedViewName()');
		const textEditorFocused = this.editorService.activeTextEditorControl?.hasTextFocus() ? localize('editor', "Text Editor") : undefined;
		consoleObservableLogger.debug(`getFocusedViewName(): textEditorFocused → ${textEditorFocused}`);
		consoleObservableLogger.debug('<<< Exiting getFocusedViewName()');
		return this.getFocusedView()?.name?.value ?? textEditorFocused ?? '';
	}

	async openView<T extends IView>(id: string, focus?: boolean): Promise<T | null> {
		const viewContainer = this.viewDescriptorService.getViewContainerByViewId(id);
		consoleObservableLogger.debug(`openView(id=${id},focus=${focus}): viewContainer → ${viewContainer}`);
		if (!viewContainer) {
			consoleObservableLogger.debug(`>>> Entering openView(id=${id},focus=${focus})`);
			consoleObservableLogger.debug(`<<< Exiting openView(id=${id},focus=${focus})`);
			return null;
		}

		if (!this.viewDescriptorService.getViewContainerModel(viewContainer).activeViewDescriptors.some(viewDescriptor => viewDescriptor.id === id)) {
			return null;
		}

		const location = this.viewDescriptorService.getViewContainerLocation(viewContainer);
		const compositeDescriptor = this.getComposite(viewContainer.id, location!);
		consoleObservableLogger.debug(`openView(id=${id},focus=${focus}): compositeDescriptor → ${compositeDescriptor}`);
		if (compositeDescriptor) {
			const paneComposite = await this.openComposite(compositeDescriptor.id, location!) as IPaneComposite | undefined;
			consoleObservableLogger.debug(`openView(id=${id},focus=${focus}): paneComposite → ${paneComposite}`);
			if (paneComposite?.openView) {
				return paneComposite.openView<T>(id, focus) || null;
			} else if (focus) {
				paneComposite?.focus();
			}
		}

		return null;
	}

	closeView(id: string): void {
		const viewContainer = this.viewDescriptorService.getViewContainerByViewId(id);
		consoleObservableLogger.debug(`closeView(id=${id}): viewContainer → ${viewContainer}`);
		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering closeView(id=${id})`);
			const activeViewPaneContainer = this.getActiveViewPaneContainer(viewContainer);
			if (activeViewPaneContainer) {
				consoleObservableLogger.debug(`closeView(id=${id}): activeViewPaneContainer → ${activeViewPaneContainer}`);
				const view = activeViewPaneContainer.getView(id);
				consoleObservableLogger.debug(`closeView(id=${id}): view → ${view}`);
				if (view) {
					if (activeViewPaneContainer.views.length === 1) {
						const location = this.viewDescriptorService.getViewContainerLocation(viewContainer);
						if (location === ViewContainerLocation.Sidebar) {
							this.layoutService.setPartHidden(true, Parts.SIDEBAR_PART);
						} else if (location === ViewContainerLocation.Panel || location === ViewContainerLocation.AuxiliaryBar) {
							this.paneCompositeService.hideActivePaneComposite(location);
						}

						// The blur event doesn't fire on WebKit when the focused element is hidden,
						// so the context key needs to be forced here too otherwise a view may still
						// think it's showing, breaking toggle commands.
						if (this.focusedViewContextKey.get() === id) {
							this.focusedViewContextKey.reset();
						}
					} else {
						view.setExpanded(false);
						consoleObservableLogger.debug(`<<< Exiting closeView(id=${id})`);
					}
				}
			}
		}
	}

	private getActiveViewPaneContainer(viewContainer: ViewContainer): IViewPaneContainer | null {
		const location = this.viewDescriptorService.getViewContainerLocation(viewContainer);
		if (location === null) {
			consoleObservableLogger.debug(`>>> Entering getActiveViewPaneContainer(viewContainer=${viewContainer})`);
			consoleObservableLogger.debug(`<<< Exiting getActiveViewPaneContainer(viewContainer=${viewContainer})`);
			return null;
		}

		const activePaneComposite = this.paneCompositeService.getActivePaneComposite(location);
		if (activePaneComposite?.getId() === viewContainer.id) {
		consoleObservableLogger.debug(`getActiveViewPaneContainer(viewContainer=${viewContainer}): activePaneComposite → ${activePaneComposite}`);
			return activePaneComposite.getViewPaneContainer() || null;
		}

		return null;
	}

	getViewProgressIndicator(viewId: string): IProgressIndicator | undefined {
		const viewContainer = this.viewDescriptorService.getViewContainerByViewId(viewId);
		consoleObservableLogger.debug(`getViewProgressIndicator(viewId=${viewId}): viewContainer → ${viewContainer}`);
		if (!viewContainer) {
			consoleObservableLogger.debug(`>>> Entering getViewProgressIndicator(viewId=${viewId})`);
			consoleObservableLogger.debug(`<<< Exiting getViewProgressIndicator(viewId=${viewId})`);
			return undefined;
		}

		const viewPaneContainer = this.viewPaneContainers.get(viewContainer.id);
		consoleObservableLogger.debug(`getViewProgressIndicator(viewId=${viewId}): viewPaneContainer → ${viewPaneContainer}`);
		if (!viewPaneContainer) {
			return undefined;
		}

		const view = viewPaneContainer.getView(viewId);
		consoleObservableLogger.debug(`getViewProgressIndicator(viewId=${viewId}): view → ${view}`);
		if (!view) {
			return undefined;
		}

		if (viewPaneContainer.isViewMergedWithContainer()) {
			return this.getViewContainerProgressIndicator(viewContainer);
		}

		return view.getProgressIndicator();
	}

	private getViewContainerProgressIndicator(viewContainer: ViewContainer): IProgressIndicator | undefined {
		const viewContainerLocation = this.viewDescriptorService.getViewContainerLocation(viewContainer);
		if (viewContainerLocation === null) {
			consoleObservableLogger.debug(`>>> Entering getViewContainerProgressIndicator(viewContainer=${viewContainer})`);
		consoleObservableLogger.debug(`<<< Exiting getViewContainerProgressIndicator(viewContainer=${viewContainer})`);
			return undefined;
		}

		return this.paneCompositeService.getProgressIndicator(viewContainer.id, viewContainerLocation);
	}

	private registerOpenViewContainerAction(viewContainer: ViewContainer): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`registerOpenViewContainerAction(viewContainer=${viewContainer}): disposables → ${disposables}`);
		if (viewContainer.openCommandActionDescriptor) {
			consoleObservableLogger.debug(`>>> Entering registerOpenViewContainerAction(viewContainer=${viewContainer})`);
			const { id, mnemonicTitle, keybindings, order } = viewContainer.openCommandActionDescriptor ?? { id: viewContainer.id };
			const title = viewContainer.openCommandActionDescriptor.title ?? viewContainer.title;
			const that = this;
			disposables.add(registerAction2(class OpenViewContainerAction extends Action2 {
				constructor() {
					super({
						id,
						get title(): ICommandActionTitle {
							const viewContainerLocation = that.viewDescriptorService.getViewContainerLocation(viewContainer);
							consoleObservableLogger.debug(`constructor(): viewContainerLocation → ${viewContainerLocation}`);
							const localizedTitle = typeof title === 'string' ? title : title.value;
							consoleObservableLogger.debug(`constructor(): localizedTitle → ${localizedTitle}`);
							const originalTitle = typeof title === 'string' ? title : title.original;
							consoleObservableLogger.debug(`constructor(): originalTitle → ${originalTitle}`);
							if (viewContainerLocation === ViewContainerLocation.Sidebar) {
								return { value: localize('show view', "Show {0}", localizedTitle), original: `Show ${originalTitle}` };
							} else {
								return { value: localize('toggle view', "Toggle {0}", localizedTitle), original: `Toggle ${originalTitle}` };
							}
						},
						category: Categories.View,
						precondition: ContextKeyExpr.has(getEnabledViewContainerContextKey(viewContainer.id)),
						keybinding: keybindings ? { ...keybindings, weight: KeybindingWeight.WorkbenchContrib } : undefined,
						f1: true
					});
				}
				public async run(serviceAccessor: ServicesAccessor): Promise<void> {
					const editorGroupService = serviceAccessor.get(IEditorGroupsService);
					consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): editorGroupService → ${editorGroupService}`);
					const viewDescriptorService = serviceAccessor.get(IViewDescriptorService);
					const layoutService = serviceAccessor.get(IWorkbenchLayoutService);
					consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): layoutService → ${layoutService}`);
					const viewsService = serviceAccessor.get(IViewsService);
					consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): viewsService → ${viewsService}`);
					const viewContainerLocation = viewDescriptorService.getViewContainerLocation(viewContainer);
					switch (viewContainerLocation) {
						case ViewContainerLocation.AuxiliaryBar:
						case ViewContainerLocation.Sidebar: {
							const part = viewContainerLocation === ViewContainerLocation.Sidebar ? Parts.SIDEBAR_PART : Parts.AUXILIARYBAR_PART;
							if (!viewsService.isViewContainerVisible(viewContainer.id) || !layoutService.hasFocus(part)) {
								await viewsService.openViewContainer(viewContainer.id, true);
							} else {
								editorGroupService.activeGroup.focus();
							}
							break;
						}
						case ViewContainerLocation.Panel:
							if (!viewsService.isViewContainerVisible(viewContainer.id) || !layoutService.hasFocus(Parts.PANEL_PART)) {
								await viewsService.openViewContainer(viewContainer.id, true);
							} else {
								viewsService.closeViewContainer(viewContainer.id);
							}
							consoleObservableLogger.debug(`<<< Exiting run(serviceAccessor=${serviceAccessor})`);
							break;
					}
					consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},options=${options})`);
					consoleObservableLogger.debug(`>>> Entering run(serviceAccessor=${serviceAccessor},options=${options})`);
					consoleObservableLogger.debug(`<<< Exiting run(serviceAccessor=${serviceAccessor},options=${options})`);
				}
			}));

			if (mnemonicTitle) {
				const defaultLocation = this.viewDescriptorService.getDefaultViewContainerLocation(viewContainer);
				disposables.add(MenuRegistry.appendMenuItem(MenuId.MenubarViewMenu, {
					command: {
						id,
						title: mnemonicTitle,
					},
					group: defaultLocation === ViewContainerLocation.Sidebar ? '3_sidebar' : defaultLocation === ViewContainerLocation.AuxiliaryBar ? '4_auxbar' : '5_panel',
					when: ContextKeyExpr.has(getEnabledViewContainerContextKey(viewContainer.id)),
					order: order ?? Number.MAX_VALUE
				}));
			consoleObservableLogger.debug(`<<< Exiting registerOpenViewContainerAction(viewContainer=${viewContainer})`);
			}
		}

		return disposables;
	}

	private registerOpenViewAction(viewDescriptor: IViewDescriptor): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`registerOpenViewAction(viewDescriptor=${viewDescriptor}): disposables → ${disposables}`);
		const title = viewDescriptor.openCommandActionDescriptor?.title ?? viewDescriptor.name;
		const commandId = viewDescriptor.openCommandActionDescriptor?.id ?? `${viewDescriptor.id}.open`;
		const that = this;
		disposables.add(registerAction2(class OpenViewAction extends Action2 {
			constructor() {
				super({
					id: commandId,
					get title(): ICommandActionTitle {
						const viewContainerLocation = that.viewDescriptorService.getViewLocationById(viewDescriptor.id);
						const localizedTitle = typeof title === 'string' ? title : title.value;
						const originalTitle = typeof title === 'string' ? title : title.original;
						if (viewContainerLocation === ViewContainerLocation.Sidebar) {
							return { value: localize('show view', "Show {0}", localizedTitle), original: `Show ${originalTitle}` };
						} else {
							return { value: localize('toggle view', "Toggle {0}", localizedTitle), original: `Toggle ${originalTitle}` };
						}
					},
					category: Categories.View,
					precondition: ContextKeyExpr.has(`${viewDescriptor.id}.active`),
					keybinding: viewDescriptor.openCommandActionDescriptor?.keybindings ? { ...viewDescriptor.openCommandActionDescriptor.keybindings, weight: KeybindingWeight.WorkbenchContrib } : undefined,
					f1: viewDescriptor.openCommandActionDescriptor ? true : undefined,
					metadata: {
						description: localize('open view', "Opens view {0}", viewDescriptor.name.value),
						args: [
							{
								name: 'options',
								schema: {
									type: 'object',
									properties: {
										'preserveFocus': {
											type: 'boolean',
											default: false,
											description: localize('preserveFocus', "Whether to preserve the existing focus when opening the view.")
										}
									},
								}
							}
						]
					}
				});
			}
			public async run(serviceAccessor: ServicesAccessor, options?: { preserveFocus?: boolean }): Promise<void> {
				const editorGroupService = serviceAccessor.get(IEditorGroupsService);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): editorGroupService → ${editorGroupService}`);
				const viewDescriptorService = serviceAccessor.get(IViewDescriptorService);
				const layoutService = serviceAccessor.get(IWorkbenchLayoutService);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): layoutService → ${layoutService}`);
				const viewsService = serviceAccessor.get(IViewsService);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): viewsService → ${viewsService}`);
				const contextKeyService = serviceAccessor.get(IContextKeyService);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): contextKeyService → ${contextKeyService}`);

				const focusedViewId = FocusedViewContext.getValue(contextKeyService);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): focusedViewId → ${focusedViewId}`);
				if (focusedViewId === viewDescriptor.id && !options?.preserveFocus) {
				consoleObservableLogger.debug(`>>> Entering run(serviceAccessor=${serviceAccessor},options=${options})`);

					const viewLocation = viewDescriptorService.getViewLocationById(viewDescriptor.id);
					consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): viewLocation → ${viewLocation}`);
					if (viewDescriptorService.getViewLocationById(viewDescriptor.id) === ViewContainerLocation.Sidebar) {
						// focus the editor if the view is focused and in the side bar
						editorGroupService.activeGroup.focus();
					} else if (viewLocation !== null) {
						// otherwise hide the part where the view lives if focused
						layoutService.setPartHidden(true, that.paneCompositeService.getPartId(viewLocation));
					}
				} else {
					await viewsService.openView(viewDescriptor.id, !options?.preserveFocus);
				}
				consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},options=${options})`);
			}
		}));

		if (viewDescriptor.openCommandActionDescriptor?.mnemonicTitle) {
			const defaultViewContainer = this.viewDescriptorService.getDefaultContainerById(viewDescriptor.id);
			if (defaultViewContainer) {
				const defaultLocation = this.viewDescriptorService.getDefaultViewContainerLocation(defaultViewContainer);
				disposables.add(MenuRegistry.appendMenuItem(MenuId.MenubarViewMenu, {
					command: {
						id: commandId,
						title: viewDescriptor.openCommandActionDescriptor.mnemonicTitle,
					},
					group: defaultLocation === ViewContainerLocation.Sidebar ? '3_sidebar' : defaultLocation === ViewContainerLocation.AuxiliaryBar ? '4_auxbar' : '5_panel',
					when: ContextKeyExpr.has(`${viewDescriptor.id}.active`),
					order: viewDescriptor.openCommandActionDescriptor.order ?? Number.MAX_VALUE
				}));
			}
		}
		return disposables;
	}

	private registerFocusViewAction(viewDescriptor: IViewDescriptor, category?: string | ILocalizedString): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerFocusViewAction(viewDescriptor=${viewDescriptor},category=${category})`);
		consoleObservableLogger.debug(`<<< Exiting registerFocusViewAction(viewDescriptor=${viewDescriptor},category=${category})`);
		return registerAction2(class FocusViewAction extends Action2 {
			constructor() {
				const title = localize2({ key: 'focus view', comment: ['{0} indicates the name of the view to be focused.'] }, "Focus on {0} View", viewDescriptor.name.value);
				super({
					id: viewDescriptor.focusCommand ? viewDescriptor.focusCommand.id : `${viewDescriptor.id}.focus`,
					title,
					category,
					menu: [{
						id: MenuId.CommandPalette,
						when: viewDescriptor.when,
					}],
					keybinding: {
						when: ContextKeyExpr.has(`${viewDescriptor.id}.active`),
						weight: KeybindingWeight.WorkbenchContrib,
						primary: viewDescriptor.focusCommand?.keybindings?.primary,
						secondary: viewDescriptor.focusCommand?.keybindings?.secondary,
						linux: viewDescriptor.focusCommand?.keybindings?.linux,
						mac: viewDescriptor.focusCommand?.keybindings?.mac,
						win: viewDescriptor.focusCommand?.keybindings?.win
					},
					metadata: {
						description: title.value,
						args: [
							{
								name: 'focusOptions',
								description: 'Focus Options',
								schema: {
									type: 'object',
									properties: {
										'preserveFocus': {
											type: 'boolean',
											default: false
										}
									},
								}
							}
						]
					}
				});
			}
			run(accessor: ServicesAccessor, options?: { preserveFocus?: boolean }): void {
				accessor.get(IViewsService).openView(viewDescriptor.id, !options?.preserveFocus);
				consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			}
		});
	}

	private registerResetViewLocationAction(viewDescriptor: IViewDescriptor): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerResetViewLocationAction(viewDescriptor=${viewDescriptor})`);
		consoleObservableLogger.debug(`<<< Exiting registerResetViewLocationAction(viewDescriptor=${viewDescriptor})`);
		return registerAction2(class ResetViewLocationAction extends Action2 {
			constructor() {
				super({
					id: `${viewDescriptor.id}.resetViewLocation`,
					title: localize2('resetViewLocation', "Reset Location"),
					menu: [{
						id: MenuId.ViewTitleContext,
						when: ContextKeyExpr.or(
							ContextKeyExpr.and(
								ContextKeyExpr.equals('view', viewDescriptor.id),
								ContextKeyExpr.equals(`${viewDescriptor.id}.defaultViewLocation`, false)
							)
						),
						group: '1_hide',
						order: 2
					}],
				});
			}
			run(accessor: ServicesAccessor): void {
				const viewDescriptorService = accessor.get(IViewDescriptorService);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): viewDescriptorService → ${viewDescriptorService}`);
				consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor},options=${options}): viewDescriptorService → ${viewDescriptorService}`);
				consoleObservableLogger.debug(`run(accessor=${accessor}): viewDescriptorService → ${viewDescriptorService}`);
				const defaultContainer = viewDescriptorService.getDefaultContainerById(viewDescriptor.id)!;
				const containerModel = viewDescriptorService.getViewContainerModel(defaultContainer)!;

				consoleObservableLogger.debug(`run(accessor=${accessor}): defaultContainer → ${defaultContainer}`);
				// The default container is hidden so we should try to reset its location first
				if (defaultContainer.hideIfEmpty && containerModel.visibleViewDescriptors.length === 0) {
					consoleObservableLogger.debug(`run(accessor=${accessor}): containerModel → ${containerModel}`);
					const defaultLocation = viewDescriptorService.getDefaultViewContainerLocation(defaultContainer)!;
					viewDescriptorService.moveViewContainerToLocation(defaultContainer, defaultLocation, undefined, this.desc.id);
					consoleObservableLogger.debug(`run(accessor=${accessor}): defaultLocation → ${defaultLocation}`);
				}

				viewDescriptorService.moveViewsToContainer([viewDescriptor], defaultContainer, undefined, this.desc.id);
				accessor.get(IViewsService).openView(viewDescriptor.id, true);
			}
		});
	}

	private registerPaneComposite(viewContainer: ViewContainer, viewContainerLocation: ViewContainerLocation): void {
		const that = this;
		class PaneContainer extends PaneComposite {
			constructor(
				@ITelemetryService telemetryService: ITelemetryService,
				@IWorkspaceContextService contextService: IWorkspaceContextService,
				@IStorageService storageService: IStorageService,
				@IInstantiationService instantiationService: IInstantiationService,
				@IThemeService themeService: IThemeService,
				@IContextMenuService contextMenuService: IContextMenuService,
				@IExtensionService extensionService: IExtensionService,
			) {
				super(viewContainer.id, telemetryService, storageService, instantiationService, themeService, contextMenuService, extensionService, contextService);
				consoleObservableLogger.debug(`>>> Entering registerPaneComposite(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
			}

			protected createViewPaneContainer(element: HTMLElement): ViewPaneContainer {
				const viewPaneContainerDisposables = this._register(new DisposableStore());
				consoleObservableLogger.debug(`createViewPaneContainer(element=${element}): viewPaneContainerDisposables → ${viewPaneContainerDisposables}`);

				// Use composite's instantiation service to get the editor progress service for any editors instantiated within the composite
				const viewPaneContainer = that.createViewPaneContainer(element, viewContainer, viewContainerLocation, viewPaneContainerDisposables, this.instantiationService);
				consoleObservableLogger.debug(`createViewPaneContainer(element=${element}): viewPaneContainer → ${viewPaneContainer}`);

				// Only updateTitleArea for non-filter views: microsoft/vscode-remote-release#3676
				if (!(viewPaneContainer instanceof FilterViewPaneContainer)) {
					consoleObservableLogger.debug(`>>> Entering createViewPaneContainer(element=${element})`);
					viewPaneContainerDisposables.add(Event.any(viewPaneContainer.onDidAddViews, viewPaneContainer.onDidRemoveViews, viewPaneContainer.onTitleAreaUpdate)(() => {
						// Update title area since there is no better way to update secondary actions
						this.updateTitleArea();
					consoleObservableLogger.debug(`<<< Exiting createViewPaneContainer(element=${element})`);
					consoleObservableLogger.debug(`<<< Exiting createViewPaneContainer(element=${element},viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation},disposables=${disposables},instantiationService=${instantiationService})`);
					}));
				}

				return viewPaneContainer;
			}
		}

		Registry.as<PaneCompositeRegistry>(this.paneCompositeService.getRegistryId(viewContainerLocation)).registerPaneComposite(PaneCompositeDescriptor.create(
			PaneContainer,
			viewContainer.id,
			typeof viewContainer.title === 'string' ? viewContainer.title : viewContainer.title.value,
			isString(viewContainer.icon) ? viewContainer.icon : undefined,
			viewContainer.order,
			viewContainer.requestedIndex,
			viewContainer.icon instanceof URI ? viewContainer.icon : undefined
		));
		consoleObservableLogger.debug(`<<< Exiting registerPaneComposite(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
	}

	private deregisterPaneComposite(viewContainer: ViewContainer, viewContainerLocation: ViewContainerLocation): void {
		consoleObservableLogger.debug(`>>> Entering deregisterPaneComposite(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
		Registry.as<PaneCompositeRegistry>(this.paneCompositeService.getRegistryId(viewContainerLocation)).deregisterPaneComposite(viewContainer.id);
		consoleObservableLogger.debug(`<<< Exiting deregisterPaneComposite(viewContainer=${viewContainer},viewContainerLocation=${viewContainerLocation})`);
	}

	private createViewPaneContainer(element: HTMLElement, viewContainer: ViewContainer, viewContainerLocation: ViewContainerLocation, disposables: DisposableStore, instantiationService: IInstantiationService): ViewPaneContainer {
		const viewPaneContainer: ViewPaneContainer = instantiationService.createInstance(viewContainer.ctorDescriptor.ctor, ...(viewContainer.ctorDescriptor.staticArguments || []));

		this.viewPaneContainers.set(viewPaneContainer.getId(), viewPaneContainer);
		disposables.add(toDisposable(() => this.viewPaneContainers.delete(viewPaneContainer.getId())));
		disposables.add(viewPaneContainer.onDidAddViews(views => this.onViewsAdded(views)));
		disposables.add(viewPaneContainer.onDidChangeViewVisibility(view => this.onViewsVisibilityChanged(view, view.isBodyVisible())));
		disposables.add(viewPaneContainer.onDidRemoveViews(views => this.onViewsRemoved(views)));
		disposables.add(viewPaneContainer.onDidFocusView(view => {
			if (this.focusedViewContextKey.get() !== view.id) {
				this.focusedViewContextKey.set(view.id);
				this._onDidChangeFocusedView.fire();
			}
		}));
		disposables.add(viewPaneContainer.onDidBlurView(view => {
			if (this.focusedViewContextKey.get() === view.id) {
				this.focusedViewContextKey.reset();
				this._onDidChangeFocusedView.fire();
			}
		}));

		return viewPaneContainer;
	}
}

function getEnabledViewContainerContextKey(viewContainerId: string): string { return `viewContainer.${viewContainerId}.enabled`; }

registerSingleton(IViewsService, ViewsService, InstantiationType.Eager /* Eager because it registers viewlets and panels in the constructor which are required during workbench layout */);
