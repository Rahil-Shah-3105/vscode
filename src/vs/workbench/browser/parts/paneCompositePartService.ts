consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { assertReturnsDefined } from '../../../base/common/types.js';
import { InstantiationType, registerSingleton } from '../../../platform/instantiation/common/extensions.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { IProgressIndicator } from '../../../platform/progress/common/progress.js';
import { PaneCompositeDescriptor } from '../panecomposite.js';
import { AuxiliaryBarPart } from './auxiliarybar/auxiliaryBarPart.js';
import { PanelPart } from './panel/panelPart.js';
import { SidebarPart } from './sidebar/sidebarPart.js';
import { IPaneComposite } from '../../common/panecomposite.js';
import { ViewContainerLocation } from '../../common/views.js';
import { IPaneCompositePartService } from '../../services/panecomposite/browser/panecomposite.js';
import { Disposable, DisposableStore } from '../../../base/common/lifecycle.js';
import { IPaneCompositePart } from './paneCompositePart.js';
import { SINGLE_WINDOW_PARTS } from '../../services/layout/browser/layoutService.js';

export class PaneCompositePartService extends Disposable implements IPaneCompositePartService {

	declare readonly _serviceBrand: undefined;

	readonly onDidPaneCompositeOpen: Event<{ composite: IPaneComposite; viewContainerLocation: ViewContainerLocation }>;
	readonly onDidPaneCompositeClose: Event<{ composite: IPaneComposite; viewContainerLocation: ViewContainerLocation }>;

	private readonly paneCompositeParts = new Map<ViewContainerLocation, IPaneCompositePart>();

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();

		const panelPart = instantiationService.createInstance(PanelPart);
		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService}): panelPart → ${panelPart}`);
		const sideBarPart = instantiationService.createInstance(SidebarPart);
		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService}): sideBarPart → ${sideBarPart}`);
		const auxiliaryBarPart = instantiationService.createInstance(AuxiliaryBarPart);
		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService}): auxiliaryBarPart → ${auxiliaryBarPart}`);

		this.paneCompositeParts.set(ViewContainerLocation.Panel, panelPart);
		this.paneCompositeParts.set(ViewContainerLocation.Sidebar, sideBarPart);
		this.paneCompositeParts.set(ViewContainerLocation.AuxiliaryBar, auxiliaryBarPart);

		const viewContainerLocations = [ViewContainerLocation.Sidebar, ViewContainerLocation.Panel, ViewContainerLocation.AuxiliaryBar];

		const eventDisposables = this._register(new DisposableStore());
		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService}): eventDisposables → ${eventDisposables}`);
		this.onDidPaneCompositeOpen = Event.any(...viewContainerLocations.map(loc => Event.map(this.paneCompositeParts.get(loc)!.onDidPaneCompositeOpen, composite => { return { composite, viewContainerLocation: loc }; }, eventDisposables)));
		this.onDidPaneCompositeClose = Event.any(...viewContainerLocations.map(loc => Event.map(this.paneCompositeParts.get(loc)!.onDidPaneCompositeClose, composite => { return { composite, viewContainerLocation: loc }; }, eventDisposables)));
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

registerSingleton(IPaneCompositePartService, PaneCompositePartService, InstantiationType.Delayed);
