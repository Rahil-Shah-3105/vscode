consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from './event.js';

export class IMEImpl {

	private readonly _onDidChange = new Emitter<void>();
	public readonly onDidChange = this._onDidChange.event;

	private _enabled = true;

	public get enabled() {
		consoleObservableLogger.debug('>>> Entering enabled()');
		consoleObservableLogger.debug('<<< Exiting enabled()');
		return this._enabled;
	}

	/**
	 * Enable IME
	 */
	public enable(): void {
		consoleObservableLogger.debug('>>> Entering enable()');
		this._enabled = true;
		this._onDidChange.fire();
		consoleObservableLogger.debug(`enable(): this._enabled → ${this._enabled}`);
	}

	/**
	 * Disable IME
	 */
	public disable(): void {
		consoleObservableLogger.debug('>>> Entering disable()');
		this._enabled = false;
		this._onDidChange.fire();
		consoleObservableLogger.debug('<<< Exiting disable()');
	}
}

export const IME = new IMEImpl();
