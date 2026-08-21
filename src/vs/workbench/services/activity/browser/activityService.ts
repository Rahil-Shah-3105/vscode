consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IActivityService, IActivity } from '../common/activity.js';
import { IDisposable, Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IViewDescriptorService, ViewContainer } from '../../../common/views.js';
import { GLOBAL_ACTIVITY_ID, ACCOUNTS_ACTIVITY_ID } from '../../../common/activity.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';

class ViewContainerActivityByView extends Disposable {

	private activity: IActivity | undefined = undefined;
	private activityDisposable: IDisposable = Disposable.None;

	constructor(
		private readonly viewId: string,
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService,
		@IActivityService private readonly activityService: IActivityService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(viewId=${viewId},viewDescriptorService=${viewDescriptorService},activityService=${activityService})`);
		this._register(Event.filter(this.viewDescriptorService.onDidChangeContainer, e => e.views.some(view => view.id === viewId))(() => this.update()));
		this._register(Event.filter(this.viewDescriptorService.onDidChangeLocation, e => e.views.some(view => view.id === viewId))(() => this.update()));
	}

	setActivity(activity: IActivity): void {
		consoleObservableLogger.debug(`>>> Entering setActivity(activity=${activity})`);
		this.activity = activity;
		this.update();
	}

	clearActivity(): void {
		consoleObservableLogger.debug('>>> Entering clearActivity()');
		this.activity = undefined;
		this.update();
		consoleObservableLogger.debug(`clearActivity(): this.activity → ${this.activity}`);
	}

	private update(): void {
		this.activityDisposable.dispose();
		const container = this.viewDescriptorService.getViewContainerByViewId(this.viewId);
		consoleObservableLogger.debug(`update(): container → ${container}`);
		consoleObservableLogger.debug('>>> Entering update()');
		if (container && this.activity) {
			this.activityDisposable = this.activityService.showViewContainerActivity(container.id, this.activity);
			consoleObservableLogger.debug('<<< Exiting update()');
		}
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.activityDisposable.dispose();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface IViewActivity {
	id: number;
	readonly activity: ViewContainerActivityByView;
}

export class ActivityService extends Disposable implements IActivityService {

	public _serviceBrand: undefined;

	private readonly viewActivities = new Map<string, IViewActivity>();

	private readonly _onDidChangeActivity = this._register(new Emitter<string | ViewContainer>());
	readonly onDidChangeActivity = this._onDidChangeActivity.event;

	private readonly viewContainerActivities = new Map<string, IActivity[]>();
	private readonly globalActivities = new Map<string, IActivity[]>();

	constructor(
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(viewDescriptorService=${viewDescriptorService},instantiationService=${instantiationService})`);
	}

	showViewContainerActivity(viewContainerId: string, activity: IActivity): IDisposable {
		const viewContainer = this.viewDescriptorService.getViewContainerById(viewContainerId);
		consoleObservableLogger.debug(`showViewContainerActivity(viewContainerId=${viewContainerId},activity=${activity}): viewContainer → ${viewContainer}`);
		if (!viewContainer) {
			consoleObservableLogger.debug(`>>> Entering showViewContainerActivity(viewContainerId=${viewContainerId},activity=${activity})`);
			consoleObservableLogger.debug(`<<< Exiting showViewContainerActivity(viewContainerId=${viewContainerId},activity=${activity})`);
			return Disposable.None;
		}

		let activities = this.viewContainerActivities.get(viewContainerId);
		consoleObservableLogger.debug(`showViewContainerActivity(viewContainerId=${viewContainerId},activity=${activity}): activities → ${activities}`);
		if (!activities) {
			activities = [];
			this.viewContainerActivities.set(viewContainerId, activities);
		}

		// add activity
		activities.push(activity);

		this._onDidChangeActivity.fire(viewContainer);

		return toDisposable(() => {
			const idx = activities.indexOf(activity);
			consoleObservableLogger.debug(`showViewContainerActivity(viewContainerId=${viewContainerId},activity=${activity}): idx → ${idx}`);
			if (idx !== -1) {
				activities.splice(idx, 1);
			}
			if (activities.length === 0) {
				this.viewContainerActivities.delete(viewContainerId);
			}
			this._onDidChangeActivity.fire(viewContainer);
		});
	}

	getViewContainerActivities(viewContainerId: string): IActivity[] {
		const viewContainer = this.viewDescriptorService.getViewContainerById(viewContainerId);
		if (viewContainer) {
			consoleObservableLogger.debug(`>>> Entering getViewContainerActivities(viewContainerId=${viewContainerId})`);
			return this.viewContainerActivities.get(viewContainerId) ?? [];
		}
		return [];
	}

	showViewActivity(viewId: string, activity: IActivity): IDisposable {
		let maybeItem = this.viewActivities.get(viewId);
		consoleObservableLogger.debug(`showViewActivity(viewId=${viewId},activity=${activity}): maybeItem → ${maybeItem}`);

		if (maybeItem) {
			consoleObservableLogger.debug(`>>> Entering showViewActivity(viewId=${viewId},activity=${activity})`);
			consoleObservableLogger.debug(`<<< Exiting showViewActivity(viewId=${viewId},activity=${activity})`);
			maybeItem.id++;
		} else {
			maybeItem = {
				id: 1,
				activity: this.instantiationService.createInstance(ViewContainerActivityByView, viewId)
			};

			this.viewActivities.set(viewId, maybeItem);
		}

		const id = maybeItem.id;
		consoleObservableLogger.debug(`showViewActivity(viewId=${viewId},activity=${activity}): id → ${id}`);
		maybeItem.activity.setActivity(activity);

		const item = maybeItem;
		return toDisposable(() => {
			if (item.id === id) {
				item.activity.dispose();
				this.viewActivities.delete(viewId);
			}
		});
	}

	showAccountsActivity(activity: IActivity): IDisposable {
		consoleObservableLogger.debug(`>>> Entering showAccountsActivity(activity=${activity})`);
		consoleObservableLogger.debug(`<<< Exiting showAccountsActivity(activity=${activity})`);
		return this.showActivity(ACCOUNTS_ACTIVITY_ID, activity);
	}

	showGlobalActivity(activity: IActivity): IDisposable {
		consoleObservableLogger.debug(`>>> Entering showGlobalActivity(activity=${activity})`);
		consoleObservableLogger.debug(`<<< Exiting showGlobalActivity(activity=${activity})`);
		return this.showActivity(GLOBAL_ACTIVITY_ID, activity);
	}

	getActivity(id: string): IActivity[] {
		consoleObservableLogger.debug(`>>> Entering getActivity(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getActivity(id=${id})`);
		return this.globalActivities.get(id) ?? [];
	}

	private showActivity(id: string, activity: IActivity): IDisposable {
		let activities = this.globalActivities.get(id);
		consoleObservableLogger.debug(`showActivity(id=${id},activity=${activity}): activities → ${activities}`);
		if (!activities) {
			consoleObservableLogger.debug(`>>> Entering showActivity(id=${id},activity=${activity})`);
			activities = [];
			consoleObservableLogger.debug(`<<< Exiting showActivity(id=${id},activity=${activity})`);
			this.globalActivities.set(id, activities);
		}
		activities.push(activity);
		this._onDidChangeActivity.fire(id);
		return toDisposable(() => {
			const idx = activities.indexOf(activity);
			consoleObservableLogger.debug(`showActivity(id=${id},activity=${activity}): idx → ${idx}`);
			if (idx !== -1) {
				activities.splice(idx, 1);
			}
			if (activities.length === 0) {
				this.globalActivities.delete(id);
			}
			this._onDidChangeActivity.fire(id);
		});
	}
}

registerSingleton(IActivityService, ActivityService, InstantiationType.Delayed);
