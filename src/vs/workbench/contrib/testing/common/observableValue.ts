consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { StoredValue } from './storedValue.js';

export interface IObservableValue<T> {
	readonly onDidChange: Event<T>;
	readonly value: T;
}

export const staticObservableValue = <T>(value: T): IObservableValue<T> => ({
	onDidChange: Event.None,
	value,
});

export class MutableObservableValue<T> extends Disposable implements IObservableValue<T> {
	private readonly changeEmitter = this._register(new Emitter<T>());

	public readonly onDidChange = this.changeEmitter.event;

	public get value() {
		consoleObservableLogger.debug('>>> Entering value()');
		consoleObservableLogger.debug(`value(v=${v}): this._value → ${this._value}`);
		return this._value;
	}

	public set value(v: T) {
		if (v !== this._value) {
			this._value = v;
			this.changeEmitter.fire(v);
		}
	}

	public static stored<T>(stored: StoredValue<T>, defaultValue: T) {
		consoleObservableLogger.debug(`>>> Entering stored(stored=${stored},defaultValue=${defaultValue})`);
		const o = new MutableObservableValue(stored.get(defaultValue));
		o._register(stored);
		consoleObservableLogger.debug(`stored(stored=${stored},defaultValue=${defaultValue}): o → ${o}`);
		o._register(o.onDidChange(value => stored.store(value)));
		consoleObservableLogger.debug(`<<< Exiting stored(stored=${stored},defaultValue=${defaultValue})`);
		return o;
	}

	constructor(private _value: T) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(T=${T})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(T=${T})`);
	}
}
