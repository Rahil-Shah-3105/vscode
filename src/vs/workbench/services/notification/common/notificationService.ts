consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { INotificationService, INotification, INotificationHandle, Severity, NotificationMessage, INotificationActions, IPromptChoice, IPromptOptions, IStatusMessageOptions, NoOpNotification, NeverShowAgainScope, NotificationsFilter, INeverShowAgainOptions, INotificationSource, INotificationSourceFilter, isNotificationSource, IStatusHandle } from '../../../../platform/notification/common/notification.js';
import { NotificationsModel, ChoiceAction, NotificationChangeType } from '../../../common/notifications.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IAction, Action } from '../../../../base/common/actions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

export class NotificationService extends Disposable implements INotificationService {

	declare readonly _serviceBrand: undefined;

	readonly model = this._register(new NotificationsModel());

	constructor(
		@IStorageService private readonly storageService: IStorageService
	) {
		super();

		this.mapSourceToFilter = (() => {
			const map = new Map<string, INotificationSourceFilter>();
			consoleObservableLogger.debug(`constructor(storageService=${storageService}): map → ${map}`);

			for (const sourceFilter of this.storageService.getObject<INotificationSourceFilter[]>(NotificationService.PER_SOURCE_FILTER_SETTINGS_KEY, StorageScope.APPLICATION, [])) {
				map.set(sourceFilter.id, sourceFilter);
			}

			return map;
		})();

		this.globalFilterEnabled = this.storageService.getBoolean(NotificationService.GLOBAL_FILTER_SETTINGS_KEY, StorageScope.APPLICATION, false);

		this.updateFilters();
		this.registerListeners();
	}

	private registerListeners(): void {
		this._register(this.model.onDidChangeNotification(e => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			switch (e.kind) {
				case NotificationChangeType.ADD: {
					const source = typeof e.item.sourceId === 'string' && typeof e.item.source === 'string' ? { id: e.item.sourceId, label: e.item.source } : e.item.source;

					// Make sure to track sources for notifications by registering
					// them with our do not disturb system which is backed by storage

					if (isNotificationSource(source)) {
						if (!this.mapSourceToFilter.has(source.id)) {
							consoleObservableLogger.debug(`registerListeners(): source → ${source}`);
							this.setFilter({ ...source, filter: NotificationsFilter.OFF });
						} else {
							this.updateSourceFilter(source);
						}
					}

					break;
				}
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));
	}

	//#region Filters

	private static readonly GLOBAL_FILTER_SETTINGS_KEY = 'notifications.doNotDisturbMode';
	private static readonly PER_SOURCE_FILTER_SETTINGS_KEY = 'notifications.perSourceDoNotDisturbMode';

	private readonly _onDidChangeFilter = this._register(new Emitter<void>());
	readonly onDidChangeFilter = this._onDidChangeFilter.event;

	private globalFilterEnabled: boolean;

	private readonly mapSourceToFilter: Map<string /** source id */, INotificationSourceFilter>;

	setFilter(filter: NotificationsFilter | INotificationSourceFilter): void {
		if (typeof filter === 'number') {
			consoleObservableLogger.debug(`>>> Entering setFilter(filter=${filter})`);
			if (this.globalFilterEnabled === (filter === NotificationsFilter.ERROR)) {
				return; // no change
			}

			// Store into model and persist
			this.globalFilterEnabled = filter === NotificationsFilter.ERROR;
			this.storageService.store(NotificationService.GLOBAL_FILTER_SETTINGS_KEY, this.globalFilterEnabled, StorageScope.APPLICATION, StorageTarget.MACHINE);

			// Update model
			this.updateFilters();

			// Events
			consoleObservableLogger.debug(`<<< Exiting setFilter(filter=${filter})`);
			this._onDidChangeFilter.fire();
		} else {
			const existing = this.mapSourceToFilter.get(filter.id);
			consoleObservableLogger.debug(`setFilter(filter=${filter}): existing → ${existing}`);
			if (existing?.filter === filter.filter && existing.label === filter.label) {
				return; // no change
			}

			// Store into model and persist
			this.mapSourceToFilter.set(filter.id, { id: filter.id, label: filter.label, filter: filter.filter });
			this.saveSourceFilters();

			// Update model
			this.updateFilters();
		}
	}

	getFilter(source?: INotificationSource): NotificationsFilter {
		if (source) {
			consoleObservableLogger.debug(`>>> Entering getFilter(source=${source})`);
		consoleObservableLogger.debug(`<<< Exiting getFilter(source=${source})`);
			return this.mapSourceToFilter.get(source.id)?.filter ?? NotificationsFilter.OFF;
		}

		return this.globalFilterEnabled ? NotificationsFilter.ERROR : NotificationsFilter.OFF;
	}

	private updateSourceFilter(source: INotificationSource): void {
		const existing = this.mapSourceToFilter.get(source.id);
		consoleObservableLogger.debug(`updateSourceFilter(source=${source}): existing → ${existing}`);
		if (!existing) {
			consoleObservableLogger.debug(`>>> Entering updateSourceFilter(source=${source})`);
			consoleObservableLogger.debug(`<<< Exiting updateSourceFilter(source=${source})`);
			return; // nothing to do
		}

		// Store into model and persist
		if (existing.label !== source.label) {
			this.mapSourceToFilter.set(source.id, { id: source.id, label: source.label, filter: existing.filter });
			this.saveSourceFilters();
		}
	}

	private saveSourceFilters(): void {
		consoleObservableLogger.debug('>>> Entering saveSourceFilters()');
		this.storageService.store(NotificationService.PER_SOURCE_FILTER_SETTINGS_KEY, JSON.stringify([...this.mapSourceToFilter.values()]), StorageScope.APPLICATION, StorageTarget.MACHINE);
		consoleObservableLogger.debug('<<< Exiting saveSourceFilters()');
	}

	getFilters(): INotificationSourceFilter[] {
		consoleObservableLogger.debug('>>> Entering getFilters()');
		consoleObservableLogger.debug('<<< Exiting getFilters()');
		return [...this.mapSourceToFilter.values()];
	}

	private updateFilters(): void {
		consoleObservableLogger.debug('>>> Entering updateFilters()');
		this.model.setFilter({
			global: this.globalFilterEnabled ? NotificationsFilter.ERROR : NotificationsFilter.OFF,
			sources: new Map([...this.mapSourceToFilter.values()].map(source => [source.id, source.filter]))
		});
		consoleObservableLogger.debug('<<< Exiting updateFilters()');
	}

	removeFilter(sourceId: string): void {
		if (this.mapSourceToFilter.delete(sourceId)) {
		consoleObservableLogger.debug(`>>> Entering removeFilter(sourceId=${sourceId})`);

			// Persist
			this.saveSourceFilters();

			// Update model
			this.updateFilters();
			consoleObservableLogger.debug(`<<< Exiting removeFilter(sourceId=${sourceId})`);
		}
	}

	//#endregion

	info(message: NotificationMessage | NotificationMessage[]): void {
		if (Array.isArray(message)) {
			consoleObservableLogger.debug(`>>> Entering info(message=${message})`);
			for (const messageEntry of message) {
				this.info(messageEntry);
			}

			consoleObservableLogger.debug(`<<< Exiting info(message=${message})`);
			return;
		}

		this.model.addNotification({ severity: Severity.Info, message });
	}

	warn(message: NotificationMessage | NotificationMessage[]): void {
		if (Array.isArray(message)) {
			consoleObservableLogger.debug(`>>> Entering warn(message=${message})`);
			for (const messageEntry of message) {
				this.warn(messageEntry);
			}

			consoleObservableLogger.debug(`<<< Exiting warn(message=${message})`);
			return;
		}

		this.model.addNotification({ severity: Severity.Warning, message });
	}

	error(message: NotificationMessage | NotificationMessage[]): void {
		if (Array.isArray(message)) {
			consoleObservableLogger.debug(`>>> Entering error(message=${message})`);
			for (const messageEntry of message) {
				this.error(messageEntry);
			}

			consoleObservableLogger.debug(`<<< Exiting error(message=${message})`);
			return;
		}

		this.model.addNotification({ severity: Severity.Error, message });
	}

	notify(notification: INotification): INotificationHandle {
		const toDispose = new DisposableStore();
		consoleObservableLogger.debug(`notify(notification=${notification}): toDispose → ${toDispose}`);

		// Handle neverShowAgain option accordingly

		if (notification.neverShowAgain) {
			consoleObservableLogger.debug(`>>> Entering notify(notification=${notification})`);
			const scope = this.toStorageScope(notification.neverShowAgain);
			const id = notification.neverShowAgain.id;
			consoleObservableLogger.debug(`notify(notification=${notification}): scope → ${scope}`);
			consoleObservableLogger.debug(`notify(notification=${notification}): id → ${id}`);

			// If the user already picked to not show the notification
			// again, we return with a no-op notification here
			if (this.storageService.getBoolean(id, scope)) {
				return new NoOpNotification();
			}

			const neverShowAgainAction = toDispose.add(new Action(
				'workbench.notification.neverShowAgain',
				localize('neverShowAgain', "Don't Show Again"),
				undefined, true, async () => {

					// Close notification
					handle.close();

					// Remember choice
					this.storageService.store(id, true, scope, StorageTarget.USER);
				}));

			consoleObservableLogger.debug(`notify(notification=${notification}): neverShowAgainAction → ${neverShowAgainAction}`);
			// Insert as primary or secondary action
			const actions = {
				primary: notification.actions?.primary || [],
				secondary: notification.actions?.secondary || []
			};
			if (!notification.neverShowAgain.isSecondary) {
				actions.primary = [neverShowAgainAction, ...actions.primary]; // action comes first
			} else {
				actions.secondary = [...actions.secondary, neverShowAgainAction]; // actions comes last
				consoleObservableLogger.debug(`notify(notification=${notification}): actions.secondary → ${actions.secondary}`);
			}

			notification.actions = actions;
			consoleObservableLogger.debug(`<<< Exiting notify(notification=${notification})`);
			consoleObservableLogger.debug(`notify(notification=${notification}): notification.actions → ${notification.actions}`);
		}

		// Show notification
		const handle = this.model.addNotification(notification);
		consoleObservableLogger.debug(`notify(notification=${notification}): handle → ${handle}`);

		// Cleanup when notification gets disposed
		Event.once(handle.onDidClose)(() => toDispose.dispose());

		return handle;
	}

	private toStorageScope(options: INeverShowAgainOptions): StorageScope {
		switch (options.scope) {
			case NeverShowAgainScope.APPLICATION:
				return StorageScope.APPLICATION;
			case NeverShowAgainScope.PROFILE:
				return StorageScope.PROFILE;
			case NeverShowAgainScope.WORKSPACE:
				return StorageScope.WORKSPACE;
			default:
				consoleObservableLogger.debug(`<<< Exiting toStorageScope(options=${options})`);
				return StorageScope.APPLICATION;
		}
	}

	prompt(severity: Severity, message: string, choices: IPromptChoice[], options?: IPromptOptions): INotificationHandle {

		// Handle neverShowAgain option accordingly
		if (options?.neverShowAgain) {
			consoleObservableLogger.debug(`>>> Entering prompt(severity=${severity},message=${message},choices=${choices},options=${options})`);
			const scope = this.toStorageScope(options.neverShowAgain);
			const id = options.neverShowAgain.id;
			consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): scope → ${scope}`);
			consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): id → ${id}`);

			// If the user already picked to not show the notification
			// again, we return with a no-op notification here
			if (this.storageService.getBoolean(id, scope)) {
				return new NoOpNotification();
			}

			const neverShowAgainChoice = {
				label: localize('neverShowAgain', "Don't Show Again"),
				run: () => this.storageService.store(id, true, scope, StorageTarget.USER),
				isSecondary: options.neverShowAgain.isSecondary
			};

			// Insert as primary or secondary action
			if (!options.neverShowAgain.isSecondary) {
				choices = [neverShowAgainChoice, ...choices]; // action comes first
			} else {
				choices = [...choices, neverShowAgainChoice]; // actions comes last
			consoleObservableLogger.debug(`<<< Exiting prompt(severity=${severity},message=${message},choices=${choices},options=${options})`);
			}
		}

		consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): choices → ${choices}`);
		let choiceClicked = false;
		consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): choiceClicked → ${choiceClicked}`);
		const toDispose = new DisposableStore();
		consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): toDispose → ${toDispose}`);


		// Convert choices into primary/secondary actions
		const primaryActions: IAction[] = [];
		const secondaryActions: IAction[] = [];
		choices.forEach((choice, index) => {
			const action = new ChoiceAction(`workbench.dialog.choice.${index}`, choice);
			consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): action → ${action}`);
			if (!choice.isSecondary) {
				primaryActions.push(action);
			} else {
				secondaryActions.push(action);
			}

			// React to action being clicked
			toDispose.add(action.onDidRun(() => {
				choiceClicked = true;

				// Close notification unless we are told to keep open
				if (!choice.keepOpen) {
					handle.close();
				}
			}));

			toDispose.add(action);
		});

		// Show notification with actions
		const actions: INotificationActions = { primary: primaryActions, secondary: secondaryActions };
		const handle = this.notify({ severity, message, actions, sticky: options?.sticky, priority: options?.priority });
		consoleObservableLogger.debug(`prompt(severity=${severity},message=${message},choices=${choices},options=${options}): handle → ${handle}`);

		Event.once(handle.onDidClose)(() => {

			// Cleanup when notification gets disposed
			toDispose.dispose();

			// Indicate cancellation to the outside if no action was executed
			if (options && typeof options.onCancel === 'function' && !choiceClicked) {
				options.onCancel();
			}
		});

		return handle;
	}

	status(message: NotificationMessage, options?: IStatusMessageOptions): IStatusHandle {
		consoleObservableLogger.debug(`>>> Entering status(message=${message},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting status(message=${message},options=${options})`);
		return this.model.showStatusMessage(message, options);
	}
}

registerSingleton(INotificationService, NotificationService, InstantiationType.Delayed);
