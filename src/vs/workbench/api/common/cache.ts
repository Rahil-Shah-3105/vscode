consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class Cache<T> {

	private static readonly enableDebugLogging = false;

	private readonly _data = new Map<number, readonly T[]>();
	private _idPool = 1;

	constructor(
		private readonly id: string
	) { }

	add(item: readonly T[]): number {
		consoleObservableLogger.debug(`>>> Entering add(item=${item})`);
		const id = this._idPool++;
		consoleObservableLogger.debug(`add(item=${item}): id → ${id}`);
		this._data.set(id, item);
		this.logDebugInfo();
		consoleObservableLogger.debug(`<<< Exiting add(item=${item})`);
		return id;
	}

	get(pid: number, id: number): T | undefined {
		consoleObservableLogger.debug(`>>> Entering get(pid=${pid},id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting get(pid=${pid},id=${id})`);
		return this._data.has(pid) ? this._data.get(pid)![id] : undefined;
	}

	delete(id: number) {
		consoleObservableLogger.debug(`>>> Entering delete(id=${id})`);
		this._data.delete(id);
		this.logDebugInfo();
		consoleObservableLogger.debug(`<<< Exiting delete(id=${id})`);
	}

	private logDebugInfo() {
		consoleObservableLogger.debug('>>> Entering logDebugInfo()');
		if (!Cache.enableDebugLogging) {
			return;
		}
		console.log(`${this.id} cache size - ${this._data.size}`);
		consoleObservableLogger.debug('<<< Exiting logDebugInfo()');
	}
}
