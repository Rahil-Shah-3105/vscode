import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ITask<T> {
	(): T;
}

export class Delayer<T> {

	public defaultDelay: number;
	private timeout: any; // Timer
	private completionPromise: Promise<T> | null;
	private onSuccess: ((value: T | PromiseLike<T> | undefined) => void) | null;
	private task: ITask<T> | null;

	constructor(defaultDelay: number) {
		logger.debug(`>>> Entering constructor(defaultDelay=${defaultDelay})`);
		this.defaultDelay = defaultDelay;
		this.timeout = null;
		logger.debug(`constructor(defaultDelay=${defaultDelay}): this.defaultDelay → ${this.defaultDelay}`);
		this.completionPromise = null;
		this.onSuccess = null;
		this.task = null;
		logger.debug(`constructor(defaultDelay=${defaultDelay}): this.timeout → ${this.timeout}`);
	}

	public trigger(task: ITask<T>, delay: number = this.defaultDelay): Promise<T> {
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
				const result = this.task!();
				this.task = null;
				logger.debug(`trigger(task=${task},delay=${delay}): result → ${result}`);
				return result;
			});
		}

		if (delay >= 0 || this.timeout === null) {
			this.timeout = setTimeout(() => {
				this.timeout = null;
				this.onSuccess!(undefined);
				logger.debug(`trigger(task=${task},delay=${delay}): this.timeout → ${this.timeout}`);
			}, delay >= 0 ? delay : this.defaultDelay);
		}

		return this.completionPromise;
	}

	public forceDelivery(): Promise<T> | null {
		if (!this.completionPromise) {
			logger.debug('>>> Entering forceDelivery()');
			logger.debug('<<< Exiting forceDelivery()');
			return null;
		}
		this.cancelTimeout();
		const result = this.completionPromise;
		logger.debug(`forceDelivery(): result → ${result}`);
		this.onSuccess!(undefined);
		return result;
	}

	public isTriggered(): boolean {
		logger.debug('>>> Entering isTriggered()');
		logger.debug('<<< Exiting isTriggered()');
		return this.timeout !== null;
	}

	public cancel(): void {
		logger.debug('>>> Entering cancel()');
		this.cancelTimeout();
		this.completionPromise = null;
		logger.debug(`cancel(): this.completionPromise → ${this.completionPromise}`);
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
