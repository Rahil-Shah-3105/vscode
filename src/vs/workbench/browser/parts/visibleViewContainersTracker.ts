consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../common/views.js';

/**
 * Tracks the number of visible view containers at a given location.
 * A view container is considered visible if it has active views (activeViewDescriptors.length > 0).
 * Fires an event when the number of visible containers changes.
 */
export class VisibleViewContainersTracker extends Disposable {

	private readonly viewContainerModelListeners = this._register(new DisposableMap<string>());

	private readonly _onDidChange = this._register(new Emitter<{ before: number; after: number }>());
	readonly onDidChange: Event<{ before: number; after: number }> = this._onDidChange.event;

	private _visibleCount: number = 0;

	constructor(
		private readonly location: ViewContainerLocation,
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService
	) {
		super();

		this.registerListeners();
		this.initializeViewContainerListeners();
		this.updateVisibleCount();
	}

	/**
	 * Returns the current number of visible view containers at this location.
	 */
	get visibleCount(): number {
		return this._visibleCount;
	}

	private registerListeners(): void {
		// Track view container additions/removals
		this._register(this.viewDescriptorService.onDidChangeViewContainers(({ added, removed }) => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			// Add listeners for new view containers
			for (const { container, location } of added) {
				if (location === this.location) {
					this.addViewContainerModelListener(container.id);
				}
			}
			// Remove listeners for removed view containers
			for (const { container, location } of removed) {
				if (location === this.location) {
					this.viewContainerModelListeners.deleteAndDispose(container.id);
				}
			}

			const relevantChange = [...added, ...removed].some(({ location }) => location === this.location);
			consoleObservableLogger.debug(`registerListeners(): relevantChange → ${relevantChange}`);
			if (relevantChange) {
				this.updateVisibleCount();
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));

		// Track container location changes
		this._register(this.viewDescriptorService.onDidChangeContainerLocation(({ viewContainer, from, to }) => {
			// Update listeners when container moves
			if (from === this.location) {
				this.viewContainerModelListeners.deleteAndDispose(viewContainer.id);
			}
			if (to === this.location) {
				this.addViewContainerModelListener(viewContainer.id);
			}

			if (from === this.location || to === this.location) {
				this.updateVisibleCount();
			}
		}));
	}

	private initializeViewContainerListeners(): void {
		// Initialize listeners for existing view containers
		for (const container of this.viewDescriptorService.getViewContainersByLocation(this.location)) {
			consoleObservableLogger.debug('>>> Entering initializeViewContainerListeners()');
			this.addViewContainerModelListener(container.id);
			consoleObservableLogger.debug('<<< Exiting initializeViewContainerListeners()');
		}
	}

	private addViewContainerModelListener(containerId: string): void {
		const container = this.viewDescriptorService.getViewContainerById(containerId);
		consoleObservableLogger.debug(`addViewContainerModelListener(containerId=${containerId}): container → ${container}`);
		if (container) {
			consoleObservableLogger.debug(`>>> Entering addViewContainerModelListener(containerId=${containerId})`);
			const model = this.viewDescriptorService.getViewContainerModel(container);
			const listener = model.onDidChangeActiveViewDescriptors(() => this.updateVisibleCount());
			consoleObservableLogger.debug(`addViewContainerModelListener(containerId=${containerId}): model → ${model}`);
			consoleObservableLogger.debug(`addViewContainerModelListener(containerId=${containerId}): listener → ${listener}`);
			this.viewContainerModelListeners.set(containerId, listener);
		}
	}

	private updateVisibleCount(): void {
		const viewContainers = this.viewDescriptorService.getViewContainersByLocation(this.location);
		const visibleViewContainers = viewContainers.filter(container =>
			this.viewDescriptorService.getViewContainerModel(container).activeViewDescriptors.length > 0
		);
		consoleObservableLogger.debug(`updateVisibleCount(): viewContainers → ${viewContainers}`);

		const newCount = visibleViewContainers.length;
		if (this._visibleCount !== newCount) {
			consoleObservableLogger.debug('>>> Entering updateVisibleCount()');
			const before = this._visibleCount;
			this._visibleCount = newCount;
			this._onDidChange.fire({ before, after: newCount });
		}
	}
}
