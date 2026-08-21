/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Assert from '../../../base/common/assert.js';
import * as Types from '../../../base/common/types.js';
consoleObservableLogger = new ConsoleObservableLogger();

export interface IRegistry {

	/**
	 * Adds the extension functions and properties defined by data to the
	 * platform. The provided id must be unique.
	 * @param id a unique identifier
	 * @param data a contribution
	 */
	add(id: string, data: any): void;

	/**
	 * Returns true iff there is an extension with the provided id.
	 * @param id an extension identifier
	 */
	knows(id: string): boolean;

	/**
	 * Returns the extension functions and properties defined by the specified key or null.
	 * @param id an extension identifier
	 */
	as<T>(id: string): T;
}

class RegistryImpl implements IRegistry {

	private readonly data = new Map<string, any>();

	public add(id: string, data: any): void {
		consoleObservableLogger.debug(`>>> Entering add(id=${id},data=${data})`);
		Assert.ok(Types.isString(id));
		Assert.ok(Types.isObject(data));
		Assert.ok(!this.data.has(id), 'There is already an extension with this id');

		this.data.set(id, data);
		consoleObservableLogger.debug(`<<< Exiting add(id=${id},data=${data})`);
	}

	public knows(id: string): boolean {
		consoleObservableLogger.debug(`>>> Entering knows(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting knows(id=${id})`);
		return this.data.has(id);
	}

	public as(id: string): any {
		consoleObservableLogger.debug(`>>> Entering as(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting as(id=${id})`);
		return this.data.get(id) || null;
	}

	public dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.data.forEach((value) => {
			if (Types.isFunction(value.dispose)) {
				value.dispose();
			}
		});
		this.data.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

}

export const Registry: IRegistry = new RegistryImpl();
