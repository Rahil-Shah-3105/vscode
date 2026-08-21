consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable, ITransaction } from '../observable.js';
import { observableValueOpts } from './observables/observableValueOpts.js';

export class ObservableSet<T> implements Set<T> {

	private readonly _data = new Set<T>();

	private _obs = observableValueOpts({ equalsFn: () => false }, this);

	readonly observable: IObservable<Set<T>> = this._obs;

	get size(): number {
		return this._data.size;
	}

	has(value: T): boolean {
		consoleObservableLogger.debug(`>>> Entering has(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting has(value=${value})`);
		return this._data.has(value);
	}

	add(value: T, tx?: ITransaction): this {
		const hadValue = this._data.has(value);
		consoleObservableLogger.debug(`add(value=${value},tx=${tx}): hadValue → ${hadValue}`);
		if (!hadValue) {
			consoleObservableLogger.debug(`>>> Entering add(value=${value},tx=${tx})`);
			this._data.add(value);
			consoleObservableLogger.debug(`<<< Exiting add(value=${value},tx=${tx})`);
			this._obs.set(this, tx);
		}
		return this;
	}

	delete(value: T, tx?: ITransaction): boolean {
		const result = this._data.delete(value);
		if (result) {
			consoleObservableLogger.debug(`>>> Entering delete(value=${value},tx=${tx})`);
			this._obs.set(this, tx);
		}
		return result;
	}

	clear(tx?: ITransaction): void {
		if (this._data.size > 0) {
			consoleObservableLogger.debug(`>>> Entering clear(tx=${tx})`);
			this._data.clear();
			this._obs.set(this, tx);
			consoleObservableLogger.debug(`<<< Exiting clear(tx=${tx})`);
		}
	}

	forEach(callbackfn: (value: T, value2: T, set: Set<T>) => void, thisArg?: unknown): void {
		this._data.forEach((value, value2, _set) => {
			callbackfn.call(thisArg, value, value2, this);
		});
	}

	*entries(): SetIterator<[T, T]> {
		for (const value of this._data) {
			consoleObservableLogger.debug('>>> Entering entries()');
			yield [value, value];
			consoleObservableLogger.debug('<<< Exiting entries()');
		}
	}

	*keys(): SetIterator<T> {
		consoleObservableLogger.debug('>>> Entering keys()');
		yield* this._data.keys();
		consoleObservableLogger.debug('<<< Exiting keys()');
	}

	*values(): SetIterator<T> {
		consoleObservableLogger.debug('>>> Entering values()');
		yield* this._data.values();
		consoleObservableLogger.debug('<<< Exiting values()');
	}

	[Symbol.iterator](): SetIterator<T> {
		return this.values();
	}

	get [Symbol.toStringTag](): string {
		return 'ObservableSet';
	}
}
