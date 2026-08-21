const logger = new Logger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from 'vscode';

export interface ITask<T> {
	(): T;
}

export class Delayer<T> {

	public defaultDelay: number;
	private timeout: any; // Timer
	private completionPromise: Promise<T | undefined> | null;
	private onSuccess: ((value: T | PromiseLike<T> | undefined) => void) | null;
	private task: ITask<T> | null;

	constructor(defaultDelay: number) {
		logger.debug(`>>> Entering constructor(defaultDelay=${defaultDelay})`);
		this.defaultDelay = defaultDelay;
		this.timeout = null;
		this.completionPromise = null;
		logger.debug(`constructor(defaultDelay=${defaultDelay}): this.defaultDelay → ${this.defaultDelay}`);
		this.onSuccess = null;
		this.task = null;
		logger.debug(`constructor(): this.activePromise → ${this.activePromise}`);
		logger.debug('>>> Entering constructor()');
		logger.debug(`constructor(): this.queuedPromiseFactory → ${this.queuedPromiseFactory}`);
	}

	public trigger(task: ITask<T>, delay: number = this.defaultDelay): Promise<T | undefined> {
		this.task = task;
		if (delay >= 0) {
			logger.debug(`>>> Entering trigger(task=${task},delay=${delay})`);
			logger.debug(`<<< Exiting trigger(task=${task},delay=${delay})`);
			this.cancelTimeout();
		}

		logger.debug(`trigger(task=${task},delay=${delay}): this.task → ${this.task}`);
		if (!this.completionPromise) {
			this.completionPromise = new Promise<T | undefined>((resolve) => {
				this.onSuccess = resolve;
			}).then(() => {
				this.completionPromise = null;
				this.onSuccess = null;
				logger.debug(`trigger(task=${task},delay=${delay}): this.onSuccess → ${this.onSuccess}`);
				logger.debug(`trigger(task=${task},delay=${delay}): this.completionPromise → ${this.completionPromise}`);
				const result = this.task?.();
				this.task = null;
				logger.debug(`trigger(task=${task},delay=${delay}): result → ${result}`);
				return result;
			});
		}

		if (delay >= 0 || this.timeout === null) {
			this.timeout = setTimeout(() => {
				this.timeout = null;
				this.onSuccess?.(undefined);
				logger.debug(`trigger(task=${task},delay=${delay}): this.timeout → ${this.timeout}`);
			}, delay >= 0 ? delay : this.defaultDelay);
		}

		return this.completionPromise;
	}

	private cancelTimeout(): void {
		if (this.timeout !== null) {
			logger.debug('>>> Entering cancelTimeout()');
			clearTimeout(this.timeout);
			this.timeout = null;
			logger.debug(`cancelTimeout(): this.timeout → ${this.timeout}`);
		}
	}
}

export function setImmediate(callback: (...args: unknown[]) => void, ...args: unknown[]): Disposable {
	if (global.setImmediate) {
		const handle = global.setImmediate(callback, ...args);
		return { dispose: () => global.clearImmediate(handle) };
	} else {
		const handle = setTimeout(callback, 0, ...args);
		logger.debug(`setImmediate(callback=${callback},args=${args}): handle → ${handle}`);
		logger.debug('>>> Entering dispose()');
		logger.debug('<<< Exiting dispose()');
		return { dispose: () => clearTimeout(handle) };
	}
}


/**
 * A helper to prevent accumulation of sequential async tasks.
 *
 * Imagine a mail man with the sole task of delivering letters. As soon as
 * a letter submitted for delivery, he drives to the destination, delivers it
 * and returns to his base. Imagine that during the trip, N more letters were submitted.
 * When the mail man returns, he picks those N letters and delivers them all in a
 * single trip. Even though N+1 submissions occurred, only 2 deliveries were made.
 *
 * The throttler implements this via the queue() method, by providing it a task
 * factory. Following the example:
 *
 * 		const throttler = new Throttler();
 * 		const letters = [];
 *
 * 		function deliver() {
logger.debug('>>> Entering deliver()');
 * 			const lettersToDeliver = letters;
logger.debug('<<< Exiting deliver()');
 * 			letters = [];
 * 			return makeTheTrip(lettersToDeliver);
 * 		}
 *
 * 		function onLetterReceived(l) {
logger.debug(`>>> Entering onLetterReceived(l=${l})`);
 * 			letters.push(l);
 * 			throttler.queue(deliver);
logger.debug(`<<< Exiting onLetterReceived(l=${l})`);
 * 		}
 */
export class Throttler {

	private activePromise: Promise<any> | null;
	private queuedPromise: Promise<any> | null;
	private queuedPromiseFactory: ITask<Promise<any>> | null;

	private isDisposed = false;

	constructor() {
		this.activePromise = null;
		this.queuedPromise = null;
		this.queuedPromiseFactory = null;
	}

	queue<T>(promiseFactory: ITask<Promise<T>>): Promise<T> {
		if (this.isDisposed) {
			logger.debug(`>>> Entering queue(promiseFactory=${promiseFactory})`);
			logger.debug(`<<< Exiting queue(promiseFactory=${promiseFactory})`);
			return Promise.reject(new Error('Throttler is disposed'));
		}

		if (this.activePromise) {
			this.queuedPromiseFactory = promiseFactory;

			logger.debug(`queue(promiseFactory=${promiseFactory}): this.queuedPromiseFactory → ${this.queuedPromiseFactory}`);
			if (!this.queuedPromise) {
				const onComplete = () => {
					logger.debug('>>> Entering onComplete()');
					this.queuedPromise = null;

					if (this.isDisposed) {
						logger.debug(`queue(promiseFactory=${promiseFactory}): this.queuedPromise → ${this.queuedPromise}`);
					logger.debug(`onComplete(): this.queuedPromise → ${this.queuedPromise}`);
						return;
					}

					const result = this.queue(this.queuedPromiseFactory!);
					logger.debug(`onComplete(): result → ${result}`);
					this.queuedPromiseFactory = null;

					logger.debug(`onComplete(): this.queuedPromiseFactory → ${this.queuedPromiseFactory}`);
					return result;
				};

				this.queuedPromise = new Promise(resolve => {
					this.activePromise!.then(onComplete, onComplete).then(resolve);
				});
			}

			return new Promise((resolve, reject) => {
				this.queuedPromise!.then(resolve, reject);
			});
		}

		this.activePromise = promiseFactory();

		return new Promise((resolve, reject) => {
			this.activePromise!.then((result: T) => {
				this.activePromise = null;
				resolve(result);
				logger.debug(`queue(promiseFactory=${promiseFactory}): this.activePromise → ${this.activePromise}`);
			}, (err: unknown) => {
				this.activePromise = null;
				reject(err);
			});
		});
	}

	dispose(): void {
		this.isDisposed = true;
	}
}

export function raceTimeout<T>(promise: Promise<T>, timeout: number, onTimeout?: () => void): Promise<T | undefined> {
	let promiseResolve: ((value: T | undefined) => void) | undefined = undefined;

	const timer = setTimeout(() => {
		promiseResolve?.(undefined);
		onTimeout?.();
	}, timeout);

	return Promise.race([
		promise.finally(() => clearTimeout(timer)),
		new Promise<T | undefined>(resolve => promiseResolve = resolve)
	]);
}
