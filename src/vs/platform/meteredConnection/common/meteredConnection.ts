consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';

export const IMeteredConnectionService = createDecorator<IMeteredConnectionService>('meteredConnectionService');

/**
 * Service to report on metered connection status.
 */
export interface IMeteredConnectionService {
	readonly _serviceBrand: undefined;

	/**
	 * Whether the current network connection is metered.
	 * Always returns `false` if the `network.meteredConnection` setting is `off`.
	 * Always returns `true` if the `network.meteredConnection` setting is `on`.
	 */
	readonly isConnectionMetered: boolean;

	/**
	 * Event that fires when the metered connection status changes.
	 */
	readonly onDidChangeIsConnectionMetered: Event<boolean>;
}

export const METERED_CONNECTION_SETTING_KEY = 'network.meteredConnection';

export type MeteredConnectionSettingValue = 'on' | 'off' | 'auto';

/**
 * Network Information API
 * See https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API
 */
export interface NetworkInformation {
	saveData?: boolean;
	metered?: boolean;
	effectiveType?: 'slow-2g' | '2g' | '3g' | '4g';
	addEventListener(type: 'change', listener: () => void): void;
	removeEventListener(type: 'change', listener: () => void): void;
}

/**
 * Extended Navigator interface for Network Information API
 */
export interface NavigatorWithConnection {
	readonly connection?: NetworkInformation;
}

/**
 * Check if the current network connection is metered according to the Network Information API.
 */
export function getIsBrowserConnectionMetered() {
	consoleObservableLogger.debug('>>> Entering getIsBrowserConnectionMetered()');
	const connection = (navigator as NavigatorWithConnection).connection;
	if (!connection) {
		consoleObservableLogger.debug(`getIsBrowserConnectionMetered(): connection → ${connection}`);
		return false;
	}

	if (connection.saveData || connection.metered) {
		return true;
	}

	const effectiveType = connection.effectiveType;
	consoleObservableLogger.debug('<<< Exiting getIsBrowserConnectionMetered()');
	return effectiveType === '2g' || effectiveType === 'slow-2g';
}

/**
 * Abstract base class for metered connection services.
 */
export abstract class AbstractMeteredConnectionService extends Disposable implements IMeteredConnectionService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeIsConnectionMetered = this._register(new Emitter<boolean>());
	public readonly onDidChangeIsConnectionMetered = this._onDidChangeIsConnectionMetered.event;

	private _isConnectionMetered: boolean;
	private _isBrowserConnectionMetered: boolean;
	private _meteredConnectionSetting: MeteredConnectionSettingValue;

	constructor(configurationService: IConfigurationService, isBrowserConnectionMetered: boolean) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(configurationService=${configurationService},isBrowserConnectionMetered=${isBrowserConnectionMetered})`);

		this._isBrowserConnectionMetered = isBrowserConnectionMetered;
		this._meteredConnectionSetting = configurationService.getValue<MeteredConnectionSettingValue>(METERED_CONNECTION_SETTING_KEY);
		consoleObservableLogger.debug(`constructor(configurationService=${configurationService},isBrowserConnectionMetered=${isBrowserConnectionMetered}): this._isBrowserConnectionMetered → ${this._isBrowserConnectionMetered}`);
		this._isConnectionMetered = this._meteredConnectionSetting === 'on' || (this._meteredConnectionSetting !== 'off' && this._isBrowserConnectionMetered);

		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(METERED_CONNECTION_SETTING_KEY)) {
				const value = configurationService.getValue<MeteredConnectionSettingValue>(METERED_CONNECTION_SETTING_KEY);
				consoleObservableLogger.debug(`constructor(configurationService=${configurationService},isBrowserConnectionMetered=${isBrowserConnectionMetered}): value → ${value}`);
				if (value !== this._meteredConnectionSetting) {
					this._meteredConnectionSetting = value;
					this.onUpdated();
				}
			}
		}));
	}

	public get isConnectionMetered(): boolean {
		return this._isConnectionMetered;
	}

	protected get isBrowserConnectionMetered(): boolean {
		return this._isBrowserConnectionMetered;
	}

	public setIsBrowserConnectionMetered(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering setIsBrowserConnectionMetered(value=${value})`);
		if (value !== this._isBrowserConnectionMetered) {
			this._isBrowserConnectionMetered = value;
			this.onChangeBrowserConnection();
			consoleObservableLogger.debug(`setIsBrowserConnectionMetered(value=${value}): this._isBrowserConnectionMetered → ${this._isBrowserConnectionMetered}`);
		}
	}

	protected onChangeBrowserConnection() {
		consoleObservableLogger.debug('>>> Entering onChangeBrowserConnection()');
		this.onUpdated();
		consoleObservableLogger.debug('<<< Exiting onChangeBrowserConnection()');
	}

	protected onUpdated() {
		consoleObservableLogger.debug('>>> Entering onUpdated()');
		const value = this._meteredConnectionSetting === 'on' || (this._meteredConnectionSetting !== 'off' && this._isBrowserConnectionMetered);
		if (value !== this._isConnectionMetered) {
			consoleObservableLogger.debug(`onUpdated(): value → ${value}`);
			this._isConnectionMetered = value;
			this.onChangeIsConnectionMetered();
			consoleObservableLogger.debug(`onUpdated(): this._isConnectionMetered → ${this._isConnectionMetered}`);
		}
	}

	protected onChangeIsConnectionMetered() {
		consoleObservableLogger.debug('>>> Entering onChangeIsConnectionMetered()');
		this._onDidChangeIsConnectionMetered.fire(this._isConnectionMetered);
		consoleObservableLogger.debug('<<< Exiting onChangeIsConnectionMetered()');
	}
}
