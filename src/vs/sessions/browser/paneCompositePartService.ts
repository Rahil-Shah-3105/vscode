consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../base/common/event.js';
import { assertReturnsDefined } from '../../base/common/types.js';
import { IInstantiationService } from '../../platform/instantiation/common/instantiation.js';
import { IProgressIndicator } from '../../platform/progress/common/progress.js';
import { IPaneComposite } from '../../workbench/common/panecomposite.js';
import { ViewContainerLocation } from '../../workbench/common/views.js';
import { IPaneCompositePartService } from '../../workbench/services/panecomposite/browser/panecomposite.js';
import { Disposable } from '../../base/common/lifecycle.js';
import { PaneCompositeDescriptor } from '../../workbench/browser/panecomposite.js';
import { IPaneCompositePart } from '../../workbench/browser/parts/paneCompositePart.js';
import { SINGLE_WINDOW_PARTS } from '../../workbench/services/layout/browser/layoutService.js';
import { PanelPart } from './parts/panelPart.js';
import { SidebarPart } from './parts/sidebarPart.js';
import { AuxiliaryBarPart } from './parts/auxiliaryBarPart.js';
import { MobilePanelPart } from './parts/mobile/mobilePanelPart.js';
import { MobileSidebarPart } from './parts/mobile/mobileSidebarPart.js';
import { MobileAuxiliaryBarPart } from './parts/mobile/mobileAuxiliaryBarPart.js';
import { getClientArea } from '../../base/browser/dom.js';
import { mainWindow } from '../../base/browser/window.js';
import { InstantiationType, registerSingleton } from '../../platform/instantiation/common/extensions.js';
import { IEditorGroupsService } from '../../workbench/services/editor/common/editorGroupsService.js';
import { IAgentWorkbenchLayoutService } from './workbench.js';
import { SinglePaneMainEditorPart } from './parts/singlePaneEditorPart.js';

export class AgenticPaneCompositePartService extends Disposable implements IPaneCompositePartService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidPaneCompositeOpen = this._register(new Emitter<{ composite: IPaneComposite; viewContainerLocation: ViewContainerLocation }>());
	readonly onDidPaneCompositeOpen = this._onDidPaneCompositeOpen.event;

	private readonly _onDidPaneCompositeClose = this._register(new Emitter<{ composite: IPaneComposite; viewContainerLocation: ViewContainerLocation }>());
	readonly onDidPaneCompositeClose = this._onDidPaneCompositeClose.event;

	private readonly paneCompositeParts = new Map<ViewContainerLocation, IPaneCompositePart>();

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IAgentWorkbenchLayoutService layoutService: IAgentWorkbenchLayoutService,
		@IEditorGroupsService editorGroupsService: IEditorGroupsService,
	) {
		super();

		const { width } = getClientArea(mainWindow.document.body);
		const isPhoneLayout = width < 640;

		this.registerPart(ViewContainerLocation.Panel, instantiationService.createInstance(isPhoneLayout ? MobilePanelPart : PanelPart));
		this.registerPart(ViewContainerLocation.Sidebar, instantiationService.createInstance(isPhoneLayout ? MobileSidebarPart : SidebarPart));

		// In the single-pane layout the auxiliary bar is owned by (docked inside)
		// the editor part; share that instance instead of creating a separate one.
		const auxiliaryBarPart = layoutService.isSinglePaneLayoutEnabled
			? (editorGroupsService.mainPart as SinglePaneMainEditorPart).auxiliaryBar
			: instantiationService.createInstance(isPhoneLayout ? MobileAuxiliaryBarPart : AuxiliaryBarPart);
		this.registerPart(ViewContainerLocation.AuxiliaryBar, auxiliaryBarPart);
	}

	private registerPart(location: ViewContainerLocation, part: IPaneCompositePart): void {
		consoleObservableLogger.debug(`>>> Entering registerPart(location=${location},part=${part})`);
		this.paneCompositeParts.set(location, part);
		this._register(part.onDidPaneCompositeOpen(composite => this._onDidPaneCompositeOpen.fire({ composite, viewContainerLocation: location })));
		this._register(part.onDidPaneCompositeClose(composite => this._onDidPaneCompositeClose.fire({ composite, viewContainerLocation: location })));
		consoleObservableLogger.debug(`<<< Exiting registerPart(location=${location},part=${part})`);
	}

	getRegistryId(viewContainerLocation: ViewContainerLocation): string {
		consoleObservableLogger.debug(`>>> Entering getRegistryId(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getRegistryId(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).registryId;
	}

	getPartId(viewContainerLocation: ViewContainerLocation): SINGLE_WINDOW_PARTS {
		consoleObservableLogger.debug(`>>> Entering getPartId(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getPartId(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).partId;
	}

	openPaneComposite(id: string | undefined, viewContainerLocation: ViewContainerLocation, focus?: boolean): Promise<IPaneComposite | undefined> {
		consoleObservableLogger.debug(`>>> Entering openPaneComposite(id=${id},viewContainerLocation=${viewContainerLocation},focus=${focus})`);
		consoleObservableLogger.debug(`<<< Exiting openPaneComposite(id=${id},viewContainerLocation=${viewContainerLocation},focus=${focus})`);
		return this.getPartByLocation(viewContainerLocation).openPaneComposite(id, focus);
	}

	getActivePaneComposite(viewContainerLocation: ViewContainerLocation): IPaneComposite | undefined {
		consoleObservableLogger.debug(`>>> Entering getActivePaneComposite(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getActivePaneComposite(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getActivePaneComposite();
	}

	getPaneComposite(id: string, viewContainerLocation: ViewContainerLocation): PaneCompositeDescriptor | undefined {
		consoleObservableLogger.debug(`>>> Entering getPaneComposite(id=${id},viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getPaneComposite(id=${id},viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getPaneComposite(id);
	}

	getPaneComposites(viewContainerLocation: ViewContainerLocation): PaneCompositeDescriptor[] {
		consoleObservableLogger.debug(`>>> Entering getPaneComposites(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getPaneComposites(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getPaneComposites();
	}

	getPinnedPaneCompositeIds(viewContainerLocation: ViewContainerLocation): string[] {
		consoleObservableLogger.debug(`>>> Entering getPinnedPaneCompositeIds(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getPinnedPaneCompositeIds(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getPinnedPaneCompositeIds();
	}

	getVisiblePaneCompositeIds(viewContainerLocation: ViewContainerLocation): string[] {
		consoleObservableLogger.debug(`>>> Entering getVisiblePaneCompositeIds(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getVisiblePaneCompositeIds(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getVisiblePaneCompositeIds();
	}

	getPaneCompositeIds(viewContainerLocation: ViewContainerLocation): string[] {
		consoleObservableLogger.debug(`>>> Entering getPaneCompositeIds(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getPaneCompositeIds(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getPaneCompositeIds();
	}

	getProgressIndicator(id: string, viewContainerLocation: ViewContainerLocation): IProgressIndicator | undefined {
		consoleObservableLogger.debug(`>>> Entering getProgressIndicator(id=${id},viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getProgressIndicator(id=${id},viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getProgressIndicator(id);
	}

	hideActivePaneComposite(viewContainerLocation: ViewContainerLocation): void {
		consoleObservableLogger.debug(`>>> Entering hideActivePaneComposite(viewContainerLocation=${viewContainerLocation})`);
		this.getPartByLocation(viewContainerLocation).hideActivePaneComposite();
		consoleObservableLogger.debug(`<<< Exiting hideActivePaneComposite(viewContainerLocation=${viewContainerLocation})`);
	}

	getLastActivePaneCompositeId(viewContainerLocation: ViewContainerLocation): string {
		consoleObservableLogger.debug(`>>> Entering getLastActivePaneCompositeId(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getLastActivePaneCompositeId(viewContainerLocation=${viewContainerLocation})`);
		return this.getPartByLocation(viewContainerLocation).getLastActivePaneCompositeId();
	}

	private getPartByLocation(viewContainerLocation: ViewContainerLocation): IPaneCompositePart {
		consoleObservableLogger.debug(`>>> Entering getPartByLocation(viewContainerLocation=${viewContainerLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getPartByLocation(viewContainerLocation=${viewContainerLocation})`);
		return assertReturnsDefined(this.paneCompositeParts.get(viewContainerLocation));
	}

}

registerSingleton(IPaneCompositePartService, AgenticPaneCompositePartService, InstantiationType.Delayed);
