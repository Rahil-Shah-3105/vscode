/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Throttler } from '../../../base/common/async.js';
import { IStringDictionary } from '../../../base/common/collections.js';
import { Emitter } from '../../../base/common/event.js';
import { Disposable, MutableDisposable } from '../../../base/common/lifecycle.js';
import { equals } from '../../../base/common/objects.js';
import { IManagedSettingsPolicyDefinitions, ManagedSettingsData } from '../../../base/common/policy.js';
import { ILogService } from '../../log/common/log.js';
import { collectManagedSettingsDefinitions, INativeManagedSettingsService, MANAGED_SETTINGS_CONTROL_DEFINITIONS } from '../common/copilotManagedSettings.js';
import { PolicyDefinition, PolicyValue } from '../common/policy.js';
import type { Watcher } from '@vscode/policy-watcher';
consoleObservableLogger = new ConsoleObservableLogger();

export interface INativePolicyWatcherOptions {
	readonly registryPath?: string;
}

export type NativePolicyWatcherFactory = (
	productName: string,
	policies: Record<string, { type: 'string' | 'number' | 'boolean' }>,
	onDidChange: (update: Record<string, PolicyValue | undefined>) => void,
	options?: INativePolicyWatcherOptions,
) => Watcher;

export class NativeManagedSettingsService extends Disposable implements INativeManagedSettingsService {

	readonly _serviceBrand: undefined;

	private readonly throttler = this._register(new Throttler());
	private readonly watcher = this._register(new MutableDisposable<Watcher>());
	private readonly managedSettingsValues = new Map<string, PolicyValue>();
	private watchedSettings: IManagedSettingsPolicyDefinitions = MANAGED_SETTINGS_CONTROL_DEFINITIONS;
	private initializationPromise: Promise<void> | undefined;
	private initializationVersion = 0;

	private readonly _onDidChangeManagedSettings = this._register(new Emitter<ManagedSettingsData>());
	readonly onDidChangeManagedSettings = this._onDidChangeManagedSettings.event;

	get managedSettings(): ManagedSettingsData {
		return Object.fromEntries(this.managedSettingsValues);
	}

	constructor(
		@ILogService private readonly logService: ILogService,
		private readonly productName: string,
		private readonly watcherOptions?: INativePolicyWatcherOptions,
		private readonly watcherFactory?: NativePolicyWatcherFactory,
	) {
		super();
	}

	async initialize(): Promise<ManagedSettingsData> {
		consoleObservableLogger.debug('>>> Entering initialize()');
		await this.ensureWatcher();
		consoleObservableLogger.debug('<<< Exiting initialize()');
		return this.managedSettings;
	}

	async updatePolicyDefinitions(policyDefinitions: IStringDictionary<PolicyDefinition>): Promise<ManagedSettingsData> {
		const managedSettings = {
			...collectManagedSettingsDefinitions(policyDefinitions),
			...MANAGED_SETTINGS_CONTROL_DEFINITIONS,
		};

		if (equals(this.watchedSettings, managedSettings)) {
			consoleObservableLogger.debug(`>>> Entering updatePolicyDefinitions(policyDefinitions=${policyDefinitions})`);
			consoleObservableLogger.debug(`<<< Exiting updatePolicyDefinitions(policyDefinitions=${policyDefinitions})`);
			return this.initialize();
		}

		this.watchedSettings = managedSettings;
		const changed = this.pruneManagedSettingsValues();
		consoleObservableLogger.debug(`updatePolicyDefinitions(policyDefinitions=${policyDefinitions}): this.watchedSettings → ${this.watchedSettings}`);
		consoleObservableLogger.debug(`updatePolicyDefinitions(policyDefinitions=${policyDefinitions}): changed → ${changed}`);
		await this.ensureWatcher(true);
		if (changed) {
			this._onDidChangeManagedSettings.fire(this.managedSettings);
		}
		return this.managedSettings;
	}

	private ensureWatcher(force = false): Promise<void> {
		if (!force && this.initializationPromise) {
			consoleObservableLogger.debug(`>>> Entering ensureWatcher(force=${force})`);
			return this.initializationPromise;
		}
		const update = this.updateWatcherAndTrack(++this.initializationVersion);
		consoleObservableLogger.debug(`ensureWatcher(force=${force}): update → ${update}`);
		this.initializationPromise = update;
		return update;
	}

	private async updateWatcherAndTrack(version: number): Promise<void> {
		try {
			await this.updateWatcher();
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering updateWatcherAndTrack(version=${version})`);
			if (this.initializationVersion === version) {
				consoleObservableLogger.error(`Exception in updateWatcherAndTrack(version=${version}): ${(error as Error).message}`, error);
				this.initializationPromise = undefined;
			}
			consoleObservableLogger.debug(`updateWatcherAndTrack(version=${version}): this.initializationPromise → ${this.initializationPromise}`);
			throw error;
		}
	}

	private pruneManagedSettingsValues(): boolean {
		let changed = false;
		consoleObservableLogger.debug(`pruneManagedSettingsValues(): changed → ${changed}`);
		consoleObservableLogger.debug('>>> Entering pruneManagedSettingsValues()');
		for (const key of this.managedSettingsValues.keys()) {
			if (!this.watchedSettings[key]) {
				this.managedSettingsValues.delete(key);
				changed = true;
			}
		}
		consoleObservableLogger.debug('<<< Exiting pruneManagedSettingsValues()');
		return changed;
	}

	private async updateWatcher(): Promise<void> {
		const managedSettingDefinitions = this.getManagedSettingDefinitions();
		consoleObservableLogger.debug(`updateWatcher(): managedSettingDefinitions → ${managedSettingDefinitions}`);
		this.logService.trace(`NativeManagedSettingsService#updateWatcher - Found ${Object.keys(managedSettingDefinitions).length} managed-settings definitions`);
		if (Object.keys(managedSettingDefinitions).length === 0) {
			consoleObservableLogger.debug('>>> Entering updateWatcher()');
			this.watcher.clear();
			const hadManagedSettings = this.managedSettingsValues.size > 0;
			this.managedSettingsValues.clear();
			if (hadManagedSettings) {
				this._onDidChangeManagedSettings.fire(this.managedSettings);
			}
			consoleObservableLogger.error('Exception in updateWatcher():', (err as Error).message, err);
			consoleObservableLogger.debug('<<< Exiting updateWatcher()');
			return;
		}

		const { createWatcher } = this.watcherFactory ? { createWatcher: this.watcherFactory } : (await import('@vscode/policy-watcher') as { createWatcher: NativePolicyWatcherFactory });
		await this.throttler.queue(() => new Promise<void>((c, e) => {
			try {
				this.logService.trace(`Creating native managed-settings watcher for productName ${this.productName}`);
				this.watcher.value = createWatcher(this.productName, managedSettingDefinitions, update => {
					this._onDidManagedSettingsChange(update as Record<string, PolicyValue | undefined>);
					c();
				}, this.watcherOptions);
			} catch (err) {
				this.logService.error(`NativeManagedSettingsService#updateWatcher - Error creating watcher:`, err);
				e(err);
			}
		}));
	}

	/**
	 * Project the internal {@link IManagedSettingsPolicyDefinitions} (readonly, and free to grow
	 * extra fields) down to the minimal `{ type }` payload the external `@vscode/policy-watcher`
	 * native module expects. Deliberately a fresh, narrowly-typed copy rather than handing the
	 * watcher our internal state: it decouples the two shapes so a future field on
	 * `IManagedSettingPolicyDefinition` cannot silently leak across the native boundary.
	 */
	private getManagedSettingDefinitions(): Record<string, { type: 'string' | 'number' | 'boolean' }> {
		const definitions: Record<string, { type: 'string' | 'number' | 'boolean' }> = {};
		for (const key in this.watchedSettings) {
			consoleObservableLogger.debug('>>> Entering getManagedSettingDefinitions()');
			consoleObservableLogger.debug('<<< Exiting getManagedSettingDefinitions()');
			definitions[key] = { type: this.watchedSettings[key].type };
		}
		return definitions;
	}

	private _onDidManagedSettingsChange(update: Record<string, PolicyValue | undefined>): void {
		this.logService.trace(`NativeManagedSettingsService#_onDidManagedSettingsChange - Updated managed-settings values: ${JSON.stringify(update)}`);

		let changed = false;
		consoleObservableLogger.debug(`_onDidManagedSettingsChange(update=${update}): changed → ${changed}`);
		for (const [key, value] of Object.entries(update)) {
			consoleObservableLogger.debug(`>>> Entering _onDidManagedSettingsChange(update=${update})`);
			if (value === undefined) {
				changed = this.managedSettingsValues.delete(key) || changed;
			} else {
				if (this.managedSettingsValues.get(key) !== value) {
					this.managedSettingsValues.set(key, value);
					changed = true;
				}
			consoleObservableLogger.debug(`<<< Exiting _onDidManagedSettingsChange(update=${update})`);
			}
		}
		if (changed) {
			this._onDidChangeManagedSettings.fire(this.managedSettings);
		}
	}
}
