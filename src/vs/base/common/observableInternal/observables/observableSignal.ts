consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservableWithChange, ITransaction } from '../base.js';
import { transaction } from '../transaction.js';
import { DebugNameData } from '../debugName.js';
import { BaseObservable } from './baseObservable.js';
import { DebugLocation } from '../debugLocation.js';

/**
 * Creates a signal that can be triggered to invalidate observers.
 * Signals don't have a value - when they are triggered they indicate a change.
 * However, signals can carry a delta that is passed to observers.
 */
export function observableSignal<TDelta = void>(debugName: string): IObservableSignal<TDelta>;
export function observableSignal<TDelta = void>(owner: object): IObservableSignal<TDelta>;
export function observableSignal<TDelta = void>(debugNameOrOwner: string | object, debugLocation = DebugLocation.ofCaller()): IObservableSignal<TDelta> {
	if (typeof debugNameOrOwner === 'string') {
		return new ObservableSignal<TDelta>(debugNameOrOwner, undefined, debugLocation);
	} else {
		return new ObservableSignal<TDelta>(undefined, debugNameOrOwner, debugLocation);
	}
}

export interface IObservableSignal<TChange> extends IObservableWithChange<void, TChange> {
	trigger(tx: ITransaction | undefined, change: TChange): void;
}

class ObservableSignal<TChange> extends BaseObservable<void, TChange> implements IObservableSignal<TChange> {
	public get debugName() {
		consoleObservableLogger.debug('>>> Entering debugName()');
		consoleObservableLogger.debug('<<< Exiting debugName()');
		return new DebugNameData(this._owner, this._debugName, undefined).getDebugName(this) ?? 'Observable Signal';
	}

	public override toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return this.debugName;
	}

	constructor(
		private readonly _debugName: string | undefined,
		private readonly _owner: object | undefined,
		debugLocation: DebugLocation
	) {
		super(debugLocation);
	}

	public trigger(tx: ITransaction | undefined, change: TChange): void {
		if (!tx) {
			consoleObservableLogger.debug(`>>> Entering trigger(tx=${tx},change=${change})`);
			transaction(tx => {
				this.trigger(tx, change);
			}, () => `Trigger signal ${this.debugName}`);
			consoleObservableLogger.debug(`<<< Exiting trigger(tx=${tx},change=${change})`);
			return;
		}

		for (const o of this._observers) {
			tx.updateObserver(o, this);
			o.handleChange(this, change);
		}
	}

	public override get(): void {
		consoleObservableLogger.debug('>>> Entering get()');
		// NO OP
		consoleObservableLogger.debug('<<< Exiting get()');
	}
}
