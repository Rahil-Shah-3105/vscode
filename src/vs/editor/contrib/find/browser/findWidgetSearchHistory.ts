consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { IHistory } from '../../../../base/common/history.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

export class FindWidgetSearchHistory implements IHistory<string> {
	public static readonly FIND_HISTORY_KEY = 'workbench.find.history';
	private inMemoryValues: Set<string> = new Set();
	public onDidChange?: Event<string[]>;
	private _onDidChangeEmitter: Emitter<string[]>;

	private static _instance: FindWidgetSearchHistory | null = null;

	static getOrCreate(
		storageService: IStorageService,
	): FindWidgetSearchHistory {
		if (!FindWidgetSearchHistory._instance) {
			consoleObservableLogger.debug(`>>> Entering getOrCreate(storageService=${storageService})`);
			consoleObservableLogger.debug(`<<< Exiting getOrCreate(storageService=${storageService})`);
			FindWidgetSearchHistory._instance = new FindWidgetSearchHistory(storageService);
		}
		return FindWidgetSearchHistory._instance;
	}

	constructor(
		@IStorageService private readonly storageService: IStorageService,
	) {
		this._onDidChangeEmitter = new Emitter<string[]>();
		this.onDidChange = this._onDidChangeEmitter.event;
		this.load();
	}

	delete(t: string): boolean {
		consoleObservableLogger.debug(`>>> Entering delete(t=${t})`);
		const result = this.inMemoryValues.delete(t);
		consoleObservableLogger.debug(`delete(t=${t}): result → ${result}`);
		this.save();
		consoleObservableLogger.debug(`<<< Exiting delete(t=${t})`);
		return result;
	}

	add(t: string): this {
		consoleObservableLogger.debug(`>>> Entering add(t=${t})`);
		this.inMemoryValues.add(t);
		this.save();
		consoleObservableLogger.debug(`<<< Exiting add(t=${t})`);
		return this;
	}

	has(t: string): boolean {
		consoleObservableLogger.debug(`>>> Entering has(t=${t})`);
		consoleObservableLogger.debug(`<<< Exiting has(t=${t})`);
		return this.inMemoryValues.has(t);
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this.inMemoryValues.clear();
		this.save();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	forEach(callbackfn: (value: string, value2: string, set: Set<string>) => void, thisArg?: unknown): void {
		// fetch latest from storage
		this.load();
		return this.inMemoryValues.forEach(callbackfn);
	}
	replace?(t: string[]): void {
		consoleObservableLogger.debug(`>>> Entering replace(t=${t})`);
		this.inMemoryValues = new Set(t);
		this.save();
		consoleObservableLogger.debug(`<<< Exiting replace(t=${t})`);
	}

	load() {
		consoleObservableLogger.debug('>>> Entering load()'); const _start = Date.now();
		let result: [] | undefined;
		const raw = this.storageService.get(
			FindWidgetSearchHistory.FIND_HISTORY_KEY,
			StorageScope.WORKSPACE
		);

		consoleObservableLogger.info(`load(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug(`load(): raw → ${raw}`);
		if (raw) {
			try {
				result = JSON.parse(raw);
			} catch (e) {
				consoleObservableLogger.error('Exception in load():', (e as Error).message, e);
				// Invalid data
			}
		}

		this.inMemoryValues = new Set(result || []);
		consoleObservableLogger.debug('<<< Exiting load()');
	}

	// Run saves async
	save(): Promise<void> {
		const elements: string[] = [];
		this.inMemoryValues.forEach(e => elements.push(e));
		consoleObservableLogger.debug('>>> Entering save()');
		return new Promise<void>(resolve => {
			this.storageService.store(
				FindWidgetSearchHistory.FIND_HISTORY_KEY,
				JSON.stringify(elements),
				StorageScope.WORKSPACE,
				StorageTarget.USER,
			);
			this._onDidChangeEmitter.fire(elements);
			resolve();
		});
		consoleObservableLogger.debug('<<< Exiting save()');
	}
}
