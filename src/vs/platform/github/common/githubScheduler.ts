consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable, toDisposable } from '../../../base/common/lifecycle.js';

export interface IGitHubScheduler {
	now(): number;
	schedule(callback: () => void, delay: number): IDisposable;
	jitter(maximum: number): number;
}

export const systemGitHubScheduler: IGitHubScheduler = {
	now: () => Date.now(),
	schedule: (callback, delay) => {
		const handle = setTimeout(callback, delay);
		return toDisposable(() => clearTimeout(handle));
	},
	jitter: maximum => Math.floor(Math.random() * (Math.max(0, maximum) + 1)),
};

export function schedulerDelay(scheduler: IGitHubScheduler, delay: number, signal: AbortSignal): Promise<void> {
	if (signal.aborted) {
		consoleObservableLogger.debug(`>>> Entering schedulerDelay(scheduler=${scheduler},delay=${delay},signal=${signal})`);
		consoleObservableLogger.debug(`<<< Exiting schedulerDelay(scheduler=${scheduler},delay=${delay},signal=${signal})`);
		return Promise.reject(signal.reason);
	}
	return new Promise<void>((resolve, reject) => {
		const scheduled: { value?: IDisposable } = {};
		let completedSynchronously = false;
		consoleObservableLogger.debug(`schedulerDelay(scheduler=${scheduler},delay=${delay},signal=${signal}): completedSynchronously → ${completedSynchronously}`);
		const onAbort = () => {
			consoleObservableLogger.debug('>>> Entering onAbort()');
			scheduled.value?.dispose();
			abortListener.dispose();
			reject(signal.reason);
			consoleObservableLogger.debug('<<< Exiting onAbort()');
		};
		const abortListener = toDisposable(() => signal.removeEventListener('abort', onAbort));
		consoleObservableLogger.debug(`schedulerDelay(scheduler=${scheduler},delay=${delay},signal=${signal}): abortListener → ${abortListener}`);
		signal.addEventListener('abort', onAbort, { once: true });
		scheduled.value = scheduler.schedule(() => {
			completedSynchronously = true;
			scheduled.value?.dispose();
			abortListener.dispose();
			resolve();
		}, Math.max(0, delay));
		if (completedSynchronously) {
			scheduled.value.dispose();
		}
	});
}
