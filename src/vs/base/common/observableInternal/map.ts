consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable, ITransaction } from '../observable.js';
import { observableValueOpts } from './observables/observableValueOpts.js';


export class ObservableMap<K, V> implements Map<K, V> {
	private readonly _data = new Map<K, V>();

	private readonly _obs = observableValueOpts({ equalsFn: () => false }, this);

	readonly observable: IObservable<Map<K, V>> = this._obs;

	get size(): number {
		return this._data.size;
	}

	has(key: K): boolean {
		consoleObservableLogger.debug(`>>> Entering has(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting has(key=${key})`);
		return this._data.has(key);
	}

	get(key: K): V | undefined {
		consoleObservableLogger.debug(`>>> Entering get(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting get(key=${key})`);
		return this._data.get(key);
	}

	set(key: K, value: V, tx?: ITransaction): this {
		const hadKey = this._data.has(key);
		consoleObservableLogger.debug(`set(key=${key},value=${value},tx=${tx}): hadKey → ${hadKey}`);
		const oldValue = this._data.get(key);
		consoleObservableLogger.debug(`set(key=${key},value=${value},tx=${tx}): oldValue → ${oldValue}`);
		if (!hadKey || oldValue !== value) {
			consoleObservableLogger.debug(`>>> Entering set(key=${key},value=${value},tx=${tx})`);
			this._data.set(key, value);
			consoleObservableLogger.debug(`<<< Exiting set(key=${key},value=${value},tx=${tx})`);
			this._obs.set(this, tx);
		}
		return this;
	}

	delete(key: K, tx?: ITransaction): boolean {
		const result = this._data.delete(key);
		if (result) {
			consoleObservableLogger.debug(`>>> Entering delete(key=${key},tx=${tx})`);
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

	forEach(callbackfn: (value: V, key: K, map: Map<K, V>) => void, thisArg?: unknown): void {
		this._data.forEach((value, key, _map) => {
			callbackfn.call(thisArg, value, key, this);
		});
	}

	*entries(): MapIterator<[K, V]> {
		consoleObservableLogger.debug('>>> Entering entries()');
		yield* this._data.entries();
		consoleObservableLogger.debug('<<< Exiting entries()');
	}

	*keys(): MapIterator<K> {
		consoleObservableLogger.debug('>>> Entering keys()');
		yield* this._data.keys();
		consoleObservableLogger.debug('<<< Exiting keys()');
	}

	*values(): MapIterator<V> {
		consoleObservableLogger.debug('>>> Entering values()');
		yield* this._data.values();
		consoleObservableLogger.debug('<<< Exiting values()');
	}

	[Symbol.iterator](): MapIterator<[K, V]> {
		return this.entries();
	}

	get [Symbol.toStringTag](): string {
		return 'ObservableMap';
	}
}
