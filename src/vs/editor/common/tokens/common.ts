consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class RateLimiter {
	private _lastRun: number;
	private readonly _minimumTimeBetweenRuns: number;

	constructor(public readonly timesPerSecond: number = 5) {
		consoleObservableLogger.debug(`>>> Entering constructor(number=${number})`);
		this._lastRun = 0;
		this._minimumTimeBetweenRuns = 1000 / timesPerSecond;
		consoleObservableLogger.debug(`constructor(number=${number}): this._lastRun → ${this._lastRun}`);
	}

	public runIfNotLimited(callback: () => void): void {
		const now = Date.now();
		consoleObservableLogger.debug(`runIfNotLimited(callback=${callback}): now → ${now}`);
		if (now - this._lastRun >= this._minimumTimeBetweenRuns) {
			this._lastRun = now;
			callback();
			consoleObservableLogger.debug(`runIfNotLimited(callback=${callback}): this._lastRun → ${this._lastRun}`);
		}
	}
}
