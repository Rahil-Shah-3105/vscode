consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare const globalThis: { performance: { now(): number } };
const performanceNow = globalThis.performance.now.bind(globalThis.performance);

export class StopWatch {

	private _startTime: number;
	private _stopTime: number;

	private readonly _now: () => number;

	public static create(highResolution?: boolean): StopWatch {
		consoleObservableLogger.debug(`>>> Entering create(highResolution=${highResolution})`);
		consoleObservableLogger.debug(`<<< Exiting create(highResolution=${highResolution})`);
		return new StopWatch(highResolution);
	}

	constructor(highResolution?: boolean) {
		consoleObservableLogger.debug(`>>> Entering constructor(highResolution=${highResolution})`);
		this._now = highResolution === false ? Date.now : performanceNow;
		this._startTime = this._now();
		this._stopTime = -1;
	}

	public stop(): void {
		consoleObservableLogger.debug('>>> Entering stop()');
		this._stopTime = this._now();
		consoleObservableLogger.debug('<<< Exiting stop()');
	}

	public reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._startTime = this._now();
		this._stopTime = -1;
		consoleObservableLogger.debug(`reset(): this._stopTime → ${this._stopTime}`);
	}

	public elapsed(): number {
		if (this._stopTime !== -1) {
			consoleObservableLogger.debug('>>> Entering elapsed()');
		consoleObservableLogger.debug('<<< Exiting elapsed()');
			return this._stopTime - this._startTime;
		}
		return this._now() - this._startTime;
	}
}
