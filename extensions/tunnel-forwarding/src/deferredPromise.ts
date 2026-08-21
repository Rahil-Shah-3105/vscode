const logger = new Logger(vscode.l10n.t('Port Forwarding'));
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ValueCallback<T = unknown> = (value: T | Promise<T>) => void;

const enum DeferredOutcome {
	Resolved,
	Rejected
}

/**
 * Copied from src\vs\base\common\async.ts
 */
export class DeferredPromise<T> {

	private completeCallback!: ValueCallback<T>;
	private errorCallback!: (err: unknown) => void;
	private outcome?: { outcome: DeferredOutcome.Rejected; value: any } | { outcome: DeferredOutcome.Resolved; value: T };

	public get isRejected() {
		logger.debug('>>> Entering isRejected()');
		logger.debug('<<< Exiting isRejected()');
		return this.outcome?.outcome === DeferredOutcome.Rejected;
	}

	public get isResolved() {
		logger.debug('>>> Entering isResolved()');
		logger.debug('<<< Exiting isResolved()');
		return this.outcome?.outcome === DeferredOutcome.Resolved;
	}

	public get isSettled() {
		logger.debug('>>> Entering isSettled()');
		logger.debug('<<< Exiting isSettled()');
		return !!this.outcome;
	}

	public get value() {
		logger.debug('>>> Entering value()');
		logger.debug('<<< Exiting value()');
		return this.outcome?.outcome === DeferredOutcome.Resolved ? this.outcome?.value : undefined;
	}

	public readonly p: Promise<T>;

	constructor() {
		logger.debug('>>> Entering constructor()');
		this.p = new Promise<T>((c, e) => {
			this.completeCallback = c;
			this.errorCallback = e;
		});
		logger.debug(`constructor(): this.completeCallback → ${this.completeCallback}`);
	}

	public complete(value: T) {
		logger.debug(`>>> Entering complete(value=${value})`);
		return new Promise<void>(resolve => {
			this.completeCallback(value);
			this.outcome = { outcome: DeferredOutcome.Resolved, value };
			resolve();
		});
		logger.debug(`complete(value=${value}): this.outcome → ${this.outcome}`);
	}

	public error(err: unknown) {
		logger.debug(`>>> Entering error(err=${err})`);
		return new Promise<void>(resolve => {
			this.errorCallback(err);
			this.outcome = { outcome: DeferredOutcome.Rejected, value: err };
			resolve();
		});
		logger.debug(`<<< Exiting error(err=${err})`);
	}
}
