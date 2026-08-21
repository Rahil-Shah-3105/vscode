/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { realpath, watch } from 'fs';
import { timeout } from '../../../base/common/async.js';
import { Emitter, Event } from '../../../base/common/event.js';
import * as path from '../../../base/common/path.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IEnvironmentMainService } from '../../environment/electron-main/environmentMainService.js';
import { ILifecycleMainService } from '../../lifecycle/electron-main/lifecycleMainService.js';
import { ILogService } from '../../log/common/log.js';
import { AvailableForDownload, IUpdateService, State, StateType, UpdateType } from '../common/update.js';
import { IMeteredConnectionService } from '../../meteredConnection/common/meteredConnection.js';

abstract class AbstractUpdateService implements IUpdateService {

	declare readonly _serviceBrand: undefined;

	private _state: State = State.Uninitialized;

	private readonly _onStateChange = new Emitter<State>();
	readonly onStateChange: Event<State> = this._onStateChange.event;

	get state(): State {
		return this._state;
	}

	protected setState(state: State): void {
		this.logService.info('update#setState', state.type);
		this._state = state;
		this._onStateChange.fire(state);

		consoleObservableLogger.debug(`setState(state=${state}): this._state → ${this._state}`);
		// Clear transient one-time properties from Idle state after delivering the event.
		// This prevents new windows from seeing stale error/notAvailable messages.
		if (state.type === StateType.Idle && (state.error || state.notAvailable)) {
			consoleObservableLogger.debug(`>>> Entering setState(state=${state})`);
			this._state = State.Idle(state.updateType);
			consoleObservableLogger.debug(`<<< Exiting setState(state=${state})`);
		}
	}

	constructor(
		@ILifecycleMainService private readonly lifecycleMainService: ILifecycleMainService,
		@IEnvironmentMainService environmentMainService: IEnvironmentMainService,
		@ILogService protected logService: ILogService,
		@IMeteredConnectionService protected readonly meteredConnectionService: IMeteredConnectionService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService})`);
		if (environmentMainService.disableUpdates) {
			this.logService.info('update#ctor - updates are disabled');
			return;
		}

		this.setState(State.Idle(this.getUpdateType()));

		// Start checking for updates after 30 seconds
		this.scheduleCheckForUpdates(30 * 1000).then(undefined, err => this.logService.error(err));
	}

	private scheduleCheckForUpdates(delay = 60 * 60 * 1000): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering scheduleCheckForUpdates(delay=${delay})`);
		consoleObservableLogger.debug(`<<< Exiting scheduleCheckForUpdates(delay=${delay})`);
		return timeout(delay)
			.then(() => this.checkForUpdates(false))
			.then(() => {
				// Check again after 1 hour
				return this.scheduleCheckForUpdates(60 * 60 * 1000);
			});
	}

	async checkForUpdates(explicit: boolean): Promise<void> {
		this.logService.trace('update#checkForUpdates, state = ', this.state.type);

		if (this.state.type !== StateType.Idle) {
			consoleObservableLogger.debug(`>>> Entering checkForUpdates(explicit=${explicit})`);
			consoleObservableLogger.debug(`<<< Exiting checkForUpdates(explicit=${explicit})`);
			return;
		}

		this.doCheckForUpdates(explicit);
	}

	async downloadUpdate(explicit: boolean): Promise<void> {
		this.logService.trace('update#downloadUpdate, state = ', this.state.type);

		if (this.state.type !== StateType.AvailableForDownload) {
			consoleObservableLogger.debug(`>>> Entering downloadUpdate(explicit=${explicit})`);
			consoleObservableLogger.debug(`<<< Exiting downloadUpdate(explicit=${explicit})`);
			return;
		}

		if (!explicit && this.meteredConnectionService.isConnectionMetered) {
			this.logService.info('update#downloadUpdate - skipping download because connection is metered');
			return;
		}

		await this.doDownloadUpdate(this.state);
	}

	protected doDownloadUpdate(state: AvailableForDownload): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering doDownloadUpdate(state=${state})`);
		consoleObservableLogger.debug(`<<< Exiting doDownloadUpdate(state=${state})`);
		return Promise.resolve(undefined);
	}

	async applyUpdate(): Promise<void> {
		this.logService.trace('update#applyUpdate, state = ', this.state.type);

		if (this.state.type !== StateType.Downloaded) {
			consoleObservableLogger.debug('>>> Entering applyUpdate()');
			consoleObservableLogger.debug('<<< Exiting applyUpdate()');
			return;
		}

		await this.doApplyUpdate();
	}

	protected doApplyUpdate(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering doApplyUpdate()');
		consoleObservableLogger.debug('<<< Exiting doApplyUpdate()');
		return Promise.resolve(undefined);
	}

	quitAndInstall(): Promise<void> {
		this.logService.trace('update#quitAndInstall, state = ', this.state.type);

		if (this.state.type !== StateType.Ready) {
			consoleObservableLogger.debug('>>> Entering quitAndInstall()');
			consoleObservableLogger.debug('<<< Exiting quitAndInstall()');
			return Promise.resolve(undefined);
		}

		// Remember the Ready state so we can restore it if the quit is vetoed
		const readyState = this.state;

		this.setState(State.Restarting(this.state.update));
		this.logService.trace('update#quitAndInstall(): before lifecycle quit()');

		this.lifecycleMainService.quit(true /* will restart */).then(vetod => {
			this.logService.trace(`update#quitAndInstall(): after lifecycle quit() with veto: ${vetod}`);
			if (vetod) {
				this.logService.info('update#quitAndInstall(): quit was vetoed, restoring Ready state');
				this.setState(readyState);
				return;
			}

			this.logService.trace('update#quitAndInstall(): running raw#quitAndInstall()');
			this.doQuitAndInstall();
		});

		return Promise.resolve(undefined);
	}


	protected getUpdateType(): UpdateType {
		consoleObservableLogger.debug('>>> Entering getUpdateType()');
		consoleObservableLogger.debug('<<< Exiting getUpdateType()');
		return UpdateType.Snap;
	}

	protected doQuitAndInstall(): void {
		consoleObservableLogger.debug('>>> Entering doQuitAndInstall()');
		// noop
		consoleObservableLogger.debug('<<< Exiting doQuitAndInstall()');
	}

	async setInternalOrg(_internalOrg: string | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setInternalOrg(_internalOrg=${_internalOrg})`);
		// noop - not applicable for snap
		consoleObservableLogger.debug(`<<< Exiting setInternalOrg(_internalOrg=${_internalOrg})`);
	}

	abstract isLatestVersion(): Promise<boolean | undefined>;

	async _applySpecificUpdate(packagePath: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _applySpecificUpdate(packagePath=${packagePath})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting _applySpecificUpdate(packagePath=${packagePath})`);
		consoleObservableLogger.debug('>>> Entering isLatestVersion()');
	}

	protected abstract doCheckForUpdates(context: any): void;
}

export class SnapUpdateService extends AbstractUpdateService {

	constructor(
		private snap: string,
		private snapRevision: string,
		@ILifecycleMainService lifecycleMainService: ILifecycleMainService,
		@IEnvironmentMainService environmentMainService: IEnvironmentMainService,
		@ILogService logService: ILogService,
		@IMeteredConnectionService meteredConnectionService: IMeteredConnectionService,
	) {
		super(lifecycleMainService, environmentMainService, logService, meteredConnectionService);
		consoleObservableLogger.debug(`>>> Entering constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService})`);

		const watcher = watch(path.dirname(this.snap));
		consoleObservableLogger.debug(`constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService}): watcher → ${watcher}`);
		const onChange = Event.fromNodeEventEmitter(watcher, 'change', (_, fileName: string) => fileName);
		consoleObservableLogger.debug(`constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService}): onChange → ${onChange}`);
		const onCurrentChange = Event.filter(onChange, n => n === 'current');
		consoleObservableLogger.debug(`constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService}): onCurrentChange → ${onCurrentChange}`);
		const onDebouncedCurrentChange = Event.debounce(onCurrentChange, (_, e) => e, 2000);
		consoleObservableLogger.debug(`constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService}): onDebouncedCurrentChange → ${onDebouncedCurrentChange}`);
		const listener = onDebouncedCurrentChange(() => this.checkForUpdates(false));
		consoleObservableLogger.debug(`constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService}): listener → ${listener}`);

		Event.once(lifecycleMainService.onWillShutdown)(() => {
			listener.dispose();
			watcher.close();
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(snap=${snap},snapRevision=${snapRevision},lifecycleMainService=${lifecycleMainService},environmentMainService=${environmentMainService},logService=${logService},meteredConnectionService=${meteredConnectionService})`);
	}

	protected doCheckForUpdates(): void {
		this.setState(State.CheckingForUpdates(false));
		this.isUpdateAvailable().then(result => {
			consoleObservableLogger.debug('>>> Entering doCheckForUpdates()');
			if (result) {
				this.setState(State.Ready({ version: 'something' }, false, false));
			} else {
				this.setState(State.Idle(UpdateType.Snap, undefined, undefined));
			consoleObservableLogger.debug('<<< Exiting doCheckForUpdates()');
			}
		}, err => {
			this.logService.error(err);
			this.setState(State.Idle(UpdateType.Snap, err.message || err));
		});
	}

	protected override doQuitAndInstall(): void {
		this.logService.trace('update#quitAndInstall(): running raw#quitAndInstall()');

		// Allow 3 seconds for VS Code to close
		spawn('sleep 3 && ' + path.basename(process.argv[0]), {
			shell: true,
			detached: true,
			stdio: 'ignore',
		});
	}

	private async isUpdateAvailable(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering isUpdateAvailable()');
		const resolvedCurrentSnapPath = await new Promise<string>((c, e) => realpath(`${path.dirname(this.snap)}/current`, (err, r) => err ? e(err) : c(r)));
		consoleObservableLogger.debug(`isUpdateAvailable(): resolvedCurrentSnapPath → ${resolvedCurrentSnapPath}`);
		const currentRevision = path.basename(resolvedCurrentSnapPath);
		consoleObservableLogger.debug(`isUpdateAvailable(): currentRevision → ${currentRevision}`);
		return this.snapRevision !== currentRevision;
	}

	isLatestVersion(): Promise<boolean | undefined> {
		return this.isUpdateAvailable().then(undefined, err => {
			this.logService.error('update#checkForSnapUpdate(): Could not get realpath of application.');
			return undefined;
		});
	}
}
