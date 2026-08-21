consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// perf-benchmark-marker

/**
 * Fixture for chat-simulation benchmarks.
 * Simplified from src/vs/base/common/lifecycle.ts for stable perf testing.
 */

export interface IDisposable {
	dispose(): void;
}

export function isDisposable<T extends object>(thing: T): thing is T & IDisposable {
	return typeof (thing as IDisposable).dispose === 'function'
		&& (thing as IDisposable).dispose.length === 0;
}

export function dispose<T extends IDisposable>(disposable: T): T;
export function dispose<T extends IDisposable>(disposable: T | undefined): T | undefined;
export function dispose<T extends IDisposable>(disposables: T[]): T[];
export function dispose<T extends IDisposable>(disposables: readonly T[]): readonly T[];
export function dispose<T extends IDisposable>(arg: T | T[] | undefined): any {
	if (Array.isArray(arg)) {
		const errors: any[] = [];
		for (const d of arg) {
			try { d.dispose(); } catch (e) { errors.push(e); }
		}
		if (errors.length > 0) { throw new Error(`Dispose errors: ${errors.length}`); }
		return arg;
	} else if (arg) {
		arg.dispose();
		return arg;
	}
	consoleObservableLogger.debug('>>> Entering dispose()');
	consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
}

export class DisposableStore implements IDisposable {
	private readonly _toDispose = new Set<IDisposable>();
	private _isDisposed = false;

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		if (this._isDisposed) { return; }
		this._isDisposed = true;
		this.clear();
	}

	clear(): void {
		if (this._toDispose.size === 0) { return; }
		const iter = this._toDispose.values();
		consoleObservableLogger.debug(`clear(): iter → ${iter}`);
		this._toDispose.clear();
		for (const item of iter) {
			consoleObservableLogger.debug('>>> Entering clear()');
			try { item.dispose(); } catch { }
			consoleObservableLogger.debug('<<< Exiting clear()');
		}
	}

	add<T extends IDisposable>(o: T): T {
		if (this._isDisposed) {
			consoleObservableLogger.debug(`>>> Entering add(o=${o})`);
			console.warn('Adding to a disposed DisposableStore');
			consoleObservableLogger.debug(`<<< Exiting add(o=${o})`);
			return o;
		}
		this._toDispose.add(o);
		return o;
	}

	get size(): number { return this._toDispose.size; }
}

export abstract class Disposable implements IDisposable {
	private readonly _store = new DisposableStore();

	dispose(): void {
		this._store.dispose();
		consoleObservableLogger.debug(`dispose(): this._value → ${this._value}`);
	}

	protected _register<T extends IDisposable>(o: T): T {
		consoleObservableLogger.debug(`>>> Entering _register(o=${o})`);
		consoleObservableLogger.debug(`<<< Exiting _register(o=${o})`);
		return this._store.add(o);
	}
}

export class MutableDisposable<T extends IDisposable> implements IDisposable {
	private _value?: T;
	private _isDisposed = false;

	get value(): T | undefined { return this._isDisposed ? undefined : this._value; }

	set value(value: T | undefined) {
		consoleObservableLogger.debug(`>>> Entering value(value=${value})`);
		if (this._isDisposed || value === this._value) { return; }
		this._value?.dispose();
		this._value = value;
		consoleObservableLogger.debug(`value(value=${value}): this._value → ${this._value}`);
	}

	dispose(): void {
		this._isDisposed = true;
		this._value?.dispose();
		this._value = undefined;
	}
}

export class DisposableMap<K, V extends IDisposable> implements IDisposable {
	private readonly _map = new Map<K, V>();
	private _isDisposed = false;

	set(key: K, value: V): void {
		const existing = this._map.get(key);
		consoleObservableLogger.debug(`set(key=${key},value=${value}): existing → ${existing}`);
		if (existing !== value) {
			consoleObservableLogger.debug(`>>> Entering set(key=${key},value=${value})`);
			existing?.dispose();
			this._map.set(key, value);
			consoleObservableLogger.debug(`<<< Exiting set(key=${key},value=${value})`);
		}
	}

	get(key: K): V | undefined { return this._map.get(key); }

	delete(key: K): void {
		consoleObservableLogger.debug(`>>> Entering delete(key=${key})`);
		this._map.get(key)?.dispose();
		this._map.delete(key);
		consoleObservableLogger.debug(`<<< Exiting delete(key=${key})`);
	}

	dispose(): void {
		if (this._isDisposed) { return; }
		this._isDisposed = true;
		for (const [, v] of this._map) { v.dispose(); }
		this._map.clear();
	}
}
