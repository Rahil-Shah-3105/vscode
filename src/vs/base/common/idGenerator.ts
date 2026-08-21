consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class IdGenerator {

	private _prefix: string;
	private _lastId: number;

	constructor(prefix: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(prefix=${prefix})`);
		this._prefix = prefix;
		this._lastId = 0;
		consoleObservableLogger.debug(`constructor(prefix=${prefix}): this._prefix → ${this._prefix}`);
	}

	public nextId(): string {
		consoleObservableLogger.debug('>>> Entering nextId()');
		consoleObservableLogger.debug('<<< Exiting nextId()');
		return this._prefix + (++this._lastId);
	}
}

export const defaultGenerator = new IdGenerator('id#');