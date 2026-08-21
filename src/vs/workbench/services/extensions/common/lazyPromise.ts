consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationError, onUnexpectedError } from '../../../../base/common/errors.js';

export class LazyPromise implements Promise<any> {

	private _actual: Promise<any> | null;
	private _actualOk: ((value?: any) => any) | null;
	private _actualErr: ((err?: any) => any) | null;

	private _hasValue: boolean;
	private _value: any;

	protected _hasErr: boolean;
	protected _err: any;

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._actual = null;
		this._actualOk = null;
		this._actualErr = null;
		consoleObservableLogger.debug(`constructor(): this._actual → ${this._actual}`);
		this._hasValue = false;
		this._value = null;
		consoleObservableLogger.debug(`constructor(): this._actualOk → ${this._actualOk}`);
		this._hasErr = false;
		this._err = null;
		consoleObservableLogger.debug(`constructor(): this._err → ${this._err}`);
	}

	get [Symbol.toStringTag](): string {
		return this.toString();
	}

	private _ensureActual(): Promise<any> {
		if (!this._actual) {
			consoleObservableLogger.debug('>>> Entering _ensureActual()');
			this._actual = new Promise<any>((c, e) => {
				this._actualOk = c;
				this._actualErr = e;
				consoleObservableLogger.debug(`_ensureActual(): this._actualOk → ${this._actualOk}`);

				if (this._hasValue) {
					consoleObservableLogger.debug(`_ensureActual(): this._actualErr → ${this._actualErr}`);
					this._actualOk(this._value);
				}

				if (this._hasErr) {
					this._actualErr(this._err);
				}
			consoleObservableLogger.debug('<<< Exiting _ensureActual()');
			});
		}
		return this._actual;
	}

	public resolveOk(value: any): void {
		if (this._hasValue || this._hasErr) {
			consoleObservableLogger.debug(`>>> Entering resolveOk(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting resolveOk(value=${value})`);
			return;
		}

		this._hasValue = true;
		this._value = value;
		consoleObservableLogger.debug(`resolveOk(value=${value}): this._hasValue → ${this._hasValue}`);

		if (this._actual) {
			consoleObservableLogger.debug(`resolveOk(value=${value}): this._value → ${this._value}`);
			this._actualOk!(value);
		}
	}

	public resolveErr(err: any): void {
		if (this._hasValue || this._hasErr) {
			consoleObservableLogger.debug(`>>> Entering resolveErr(err=${err})`);
			consoleObservableLogger.debug(`<<< Exiting resolveErr(err=${err})`);
			return;
		}

		this._hasErr = true;
		this._err = err;
		consoleObservableLogger.debug(`resolveErr(err=${err}): this._hasErr → ${this._hasErr}`);

		if (this._actual) {
			consoleObservableLogger.debug(`resolveErr(err=${err}): this._err → ${this._err}`);
			this._actualErr!(err);
		} else {
			// If nobody's listening at this point, it is safe to assume they never will,
			// since resolving this promise is always "async"
			onUnexpectedError(err);
		}
	}

	public then(success: any, error: any): any {
		consoleObservableLogger.debug(`>>> Entering then(success=${success},error=${error})`);
		consoleObservableLogger.debug(`<<< Exiting then(success=${success},error=${error})`);
		return this._ensureActual().then(success, error);
	}

	public catch(error: any): any {
		consoleObservableLogger.debug(`>>> Entering catch(error=${error})`);
		return this._ensureActual().then(undefined, error);
	}

	public finally(callback: () => void): any {
		return this._ensureActual().finally(callback);
	}
}

export class CanceledLazyPromise extends LazyPromise {
	constructor() {
		super();
		this._hasErr = true;
		this._err = new CancellationError();
	}
}
