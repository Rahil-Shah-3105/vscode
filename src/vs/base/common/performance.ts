/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { INodeProcess } from './platform.js';
consoleObservableLogger = new ConsoleObservableLogger();

function _definePolyfillMarks(timeOrigin?: number) {
	consoleObservableLogger.debug(`>>> Entering _definePolyfillMarks(timeOrigin=${timeOrigin})`);
	const _data: [string?, number?] = [];
	if (typeof timeOrigin === 'number') {
		_data.push('code/timeOrigin', timeOrigin);
	}

	function mark(name: string, markOptions?: { startTime?: number }) {
		consoleObservableLogger.debug(`>>> Entering mark(name=${name},markOptions=${markOptions})`);
		_data.push(name, markOptions?.startTime ?? Date.now());
		consoleObservableLogger.debug(`<<< Exiting mark(name=${name},markOptions=${markOptions})`);
	}
	function getMarks() {
		consoleObservableLogger.debug('>>> Entering getMarks()');
		const result = [];
		for (let i = 0; i < _data.length; i += 2) {
			result.push({
				name: _data[i],
				startTime: _data[i + 1],
			});
		}
		consoleObservableLogger.debug('<<< Exiting getMarks()');
		return result;
	}
	function clearMarks(name?: string) {
		consoleObservableLogger.debug(`>>> Entering clearMarks(name=${name})`);
		if (typeof name === 'undefined') {
			const hasTimeOrigin = _data.length >= 2 && _data[0] === 'code/timeOrigin';
			consoleObservableLogger.debug(`clearMarks(name=${name}): hasTimeOrigin → ${hasTimeOrigin}`);
			const timeOriginValue = hasTimeOrigin ? _data[1] : undefined;
			_data.length = 0;
			consoleObservableLogger.debug(`clearMarks(name=${name}): _data.length → ${_data.length}`);
			if (hasTimeOrigin) {
				_data.push('code/timeOrigin', timeOriginValue);
			}
		} else {
			for (let i = _data.length - 2; i >= 0; i -= 2) {
				if (_data[i] === name) {
					_data.splice(i, 2);
					consoleObservableLogger.debug(`<<< Exiting clearMarks(name=${name})`);
				}
			}
		}
	}
	consoleObservableLogger.debug(`<<< Exiting _definePolyfillMarks(timeOrigin=${timeOrigin})`);
	return { mark, getMarks, clearMarks };
}

declare const process: INodeProcess;

interface IPerformanceEntry {
	readonly name: string;
	readonly startTime: number;
}

interface IPerformanceTiming {
	readonly navigationStart?: number;
	readonly redirectStart?: number;
	readonly fetchStart?: number;
}

interface IPerformance {
	mark(name: string, markOptions?: { startTime?: number }): void;
	clearMarks(name?: string): void;
	getEntriesByType(type: string): IPerformanceEntry[];
	readonly timeOrigin: number;
	readonly timing: IPerformanceTiming;
	readonly nodeTiming?: any;
}

declare const performance: IPerformance;

function _define() {
consoleObservableLogger.debug('>>> Entering _define()');

	// Identify browser environment when following property is not present
	// https://nodejs.org/dist/latest-v16.x/docs/api/perf_hooks.html#performancenodetiming
	// @ts-ignore
	if (typeof performance === 'object' && typeof performance.mark === 'function' && !performance.nodeTiming) {
		// in a browser context, reuse performance-util

		if (typeof performance.timeOrigin !== 'number' && !performance.timing) {
			// safari & webworker: because there is no timeOrigin and no workaround
			// we use the `Date.now`-based polyfill.
			return _definePolyfillMarks();

		} else {
			// use "native" performance for mark and getMarks
			return {
				mark(name: string, markOptions?: { startTime?: number }) {
					performance.mark(name, markOptions);
				},
				clearMarks(name?: string) {
					performance.clearMarks(name);
				},
				getMarks() {
					let timeOrigin = performance.timeOrigin;
					if (typeof timeOrigin !== 'number') {
						// safari: there is no timerOrigin but in renderers there is the timing-property
						// see https://bugs.webkit.org/show_bug.cgi?id=174862
						timeOrigin = (performance.timing.navigationStart || performance.timing.redirectStart || performance.timing.fetchStart) ?? 0;
					}
					const result = [{ name: 'code/timeOrigin', startTime: Math.round(timeOrigin) }];
					for (const entry of performance.getEntriesByType('mark')) {
						result.push({
							name: entry.name,
							startTime: Math.round(timeOrigin + entry.startTime)
						});
					}
					consoleObservableLogger.debug(`getMarks(): result → ${result}`);
					return result;
				}
			};
		}

	} else if (typeof process === 'object') {
		// node.js: use the normal polyfill but add the timeOrigin
		// from the node perf_hooks API as very first mark
		const timeOrigin = performance?.timeOrigin;
		return _definePolyfillMarks(timeOrigin);

	} else {
		// unknown environment
		console.trace('perf-util loaded in UNKNOWN environment');
		return _definePolyfillMarks();
	}
}

function _factory(sharedObj: any) {
	consoleObservableLogger.debug(`>>> Entering _factory(sharedObj=${sharedObj})`);
	if (!sharedObj.MonacoPerformanceMarks) {
		sharedObj.MonacoPerformanceMarks = _define();
	}
	consoleObservableLogger.debug(`<<< Exiting _factory(sharedObj=${sharedObj})`);
	return sharedObj.MonacoPerformanceMarks;
}

const perf = _factory(globalThis);

export const mark: (name: string, markOptions?: { startTime?: number }) => void = perf.mark;

/**
 * Clears performance marks. If a name is given, only marks with that exact
 * name are removed. If no name is given, all marks are removed.
 */
export const clearMarks: (name?: string) => void = perf.clearMarks;

export interface PerformanceMark {
	readonly name: string;
	readonly startTime: number;
}

/**
 * Returns all marks, sorted by `startTime`.
 */
export const getMarks: () => PerformanceMark[] = perf.getMarks;
