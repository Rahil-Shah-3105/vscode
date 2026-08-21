consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ServiceIdentifier } from './instantiation.js';
import { SyncDescriptor } from './descriptors.js';

export class ServiceCollection {

	private _entries = new Map<ServiceIdentifier<any>, any>();

	constructor(...entries: [ServiceIdentifier<any>, any][]) {
		consoleObservableLogger.debug(`>>> Entering constructor(entries=${entries})`);
		for (const [id, service] of entries) {
			this.set(id, service);
			consoleObservableLogger.debug(`<<< Exiting constructor(entries=${entries})`);
		}
	}

	set<T>(id: ServiceIdentifier<T>, instanceOrDescriptor: T | SyncDescriptor<T>): T | SyncDescriptor<T> {
		consoleObservableLogger.debug(`>>> Entering set(id=${id},instanceOrDescriptor=${instanceOrDescriptor})`);
		const result = this._entries.get(id);
		consoleObservableLogger.debug(`set(id=${id},instanceOrDescriptor=${instanceOrDescriptor}): result → ${result}`);
		this._entries.set(id, instanceOrDescriptor);
		consoleObservableLogger.debug(`<<< Exiting set(id=${id},instanceOrDescriptor=${instanceOrDescriptor})`);
		return result;
	}

	has(id: ServiceIdentifier<any>): boolean {
		consoleObservableLogger.debug(`>>> Entering has(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting has(id=${id})`);
		return this._entries.has(id);
	}

	get<T>(id: ServiceIdentifier<T>): T | SyncDescriptor<T> {
		consoleObservableLogger.debug(`>>> Entering get(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting get(id=${id})`);
		return this._entries.get(id);
	}
}
