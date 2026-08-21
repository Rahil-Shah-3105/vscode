consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, Emitter } from '../../../../base/common/event.js';
import { IUpdateService, State, UpdateType } from '../../../../platform/update/common/update.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IBrowserWorkbenchEnvironmentService } from '../../environment/browser/environmentService.js';
import { IHostService } from '../../host/browser/host.js';
import { Disposable } from '../../../../base/common/lifecycle.js';

export interface IUpdate {
	version: string;
}

export interface IUpdateProvider {

	/**
	 * Should return with the `IUpdate` object if an update is
	 * available or `null` otherwise to signal that there are
	 * no updates.
	 */
	checkForUpdate(): Promise<IUpdate | null>;
}

export class BrowserUpdateService extends Disposable implements IUpdateService {

	declare readonly _serviceBrand: undefined;

	private _onStateChange = this._register(new Emitter<State>());
	readonly onStateChange: Event<State> = this._onStateChange.event;

	private _state: State = State.Uninitialized;
	get state(): State { return this._state; }
	set state(state: State) {
		consoleObservableLogger.debug(`>>> Entering state(state=${state})`);
		this._state = state;
		this._onStateChange.fire(state);
	}

	constructor(
		@IBrowserWorkbenchEnvironmentService private readonly environmentService: IBrowserWorkbenchEnvironmentService,
		@IHostService private readonly hostService: IHostService
	) {
		super();

		this.checkForUpdates(false);
	}

	async isLatestVersion(): Promise<boolean | undefined> {
		const update = await this.doCheckForUpdates(false);
		consoleObservableLogger.debug(`isLatestVersion(): update → ${update}`);
		consoleObservableLogger.debug('>>> Entering isLatestVersion()');
		if (update === undefined) {
		consoleObservableLogger.debug('<<< Exiting isLatestVersion()');
			return undefined; // no update provider
		}

		return !!update;
	}

	async checkForUpdates(explicit: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering checkForUpdates(explicit=${explicit})`);
		await this.doCheckForUpdates(explicit);
		consoleObservableLogger.debug(`<<< Exiting checkForUpdates(explicit=${explicit})`);
	}

	private async doCheckForUpdates(explicit: boolean): Promise<IUpdate | null /* no update available */ | undefined /* no update provider */> {
		if (this.environmentService.options && this.environmentService.options.updateProvider) {
			const updateProvider = this.environmentService.options.updateProvider;

			// State -> Checking for Updates
			this.state = State.CheckingForUpdates(explicit);

			const update = await updateProvider.checkForUpdate();
			if (update) {
				// State -> Downloaded
				this.state = State.Ready({ version: update.version, productVersion: update.version }, explicit, false);
			} else {
				// State -> Idle
				this.state = State.Idle(UpdateType.Archive);
			}

			return update;
		}

		return undefined; // no update provider to ask
	}

	async downloadUpdate(_explicit: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering downloadUpdate(_explicit=${_explicit})`);
		// no-op
		consoleObservableLogger.debug(`<<< Exiting downloadUpdate(_explicit=${_explicit})`);
	}

	async applyUpdate(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering applyUpdate()');
		this.hostService.reload();
		consoleObservableLogger.debug('<<< Exiting applyUpdate()');
	}

	async quitAndInstall(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering quitAndInstall()');
		this.hostService.reload();
		consoleObservableLogger.debug('<<< Exiting quitAndInstall()');
	}

	async _applySpecificUpdate(packagePath: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _applySpecificUpdate(packagePath=${packagePath})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting _applySpecificUpdate(packagePath=${packagePath})`);
	}

	async setInternalOrg(_internalOrg: string | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setInternalOrg(_internalOrg=${_internalOrg})`);
		// noop - not applicable in browser
		consoleObservableLogger.debug(`<<< Exiting setInternalOrg(_internalOrg=${_internalOrg})`);
	}
}

registerSingleton(IUpdateService, BrowserUpdateService, InstantiationType.Eager);
