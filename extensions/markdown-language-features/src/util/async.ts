const logger = new VsCodeOutputLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ITask<T> {
	(): T;
}

export class Delayer<T> {

	public defaultDelay: number;
	#timeout: ReturnType<typeof setTimeout> | null;
	#cancelTimeout: Promise<T | null> | null;
	#onSuccess: ((value: T | PromiseLike<T> | undefined) => void) | null;
	#task: ITask<T> | null;

	constructor(defaultDelay: number) {
		logger.debug(`>>> Entering constructor(defaultDelay=${defaultDelay})`);
		this.defaultDelay = defaultDelay;
		this.#timeout = null;
		logger.debug(`constructor(defaultDelay=${defaultDelay}): this.defaultDelay → ${this.defaultDelay}`);
		this.#cancelTimeout = null;
		this.#onSuccess = null;
		this.#task = null;
		logger.debug(`<<< Exiting constructor(defaultDelay=${defaultDelay})`);
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this.#doCancelTimeout();
		logger.debug('<<< Exiting dispose()');
	}

	public trigger(task: ITask<T>, delay: number = this.defaultDelay): Promise<T | null> {
		this.#task = task;
		if (delay >= 0) {
			logger.debug(`>>> Entering trigger(task=${task},delay=${delay})`);
			logger.debug(`<<< Exiting trigger(task=${task},delay=${delay})`);
			this.#doCancelTimeout();
		}

		if (!this.#cancelTimeout) {
			this.#cancelTimeout = new Promise<T | undefined>((resolve) => {
				this.#onSuccess = resolve;
			}).then(() => {
				this.#cancelTimeout = null;
				this.#onSuccess = null;
				const result = this.#task?.() ?? null;
				logger.debug(`trigger(task=${task},delay=${delay}): result → ${result}`);
				this.#task = null;
				return result;
			});
		}

		if (delay >= 0 || this.#timeout === null) {
			this.#timeout = setTimeout(() => {
				this.#timeout = null;
				this.#onSuccess?.(undefined);
			}, delay >= 0 ? delay : this.defaultDelay);
		}

		return this.#cancelTimeout;
	}

	#doCancelTimeout(): void {
		if (this.#timeout !== null) {
			logger.debug('>>> Entering doCancelTimeout()');
			clearTimeout(this.#timeout);
			this.#timeout = null;
			logger.debug('<<< Exiting doCancelTimeout()');
		}
	}
}
