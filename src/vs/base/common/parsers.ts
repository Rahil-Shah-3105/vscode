consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const enum ValidationState {
	OK = 0,
	Info = 1,
	Warning = 2,
	Error = 3,
	Fatal = 4
}

export class ValidationStatus {
	private _state: ValidationState;

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._state = ValidationState.OK;
		consoleObservableLogger.debug(`constructor(): this._state → ${this._state}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(problemReporter=${problemReporter})`);
	}

	public get state(): ValidationState {
		consoleObservableLogger.debug(`>>> Entering state(value=${value})`);
		return this._state;
	}

	public set state(value: ValidationState) {
		if (value > this._state) {
			this._state = value;
		}
	}

	public isOK(): boolean {
		consoleObservableLogger.debug('>>> Entering isOK()');
		consoleObservableLogger.debug('<<< Exiting isOK()');
		return this._state === ValidationState.OK;
	}

	public isFatal(): boolean {
		consoleObservableLogger.debug('>>> Entering isFatal()');
		consoleObservableLogger.debug('<<< Exiting isFatal()');
		return this._state === ValidationState.Fatal;
	}
}

export interface IProblemReporter {
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
	fatal(message: string): void;
	status: ValidationStatus;
}

export abstract class Parser {

	private _problemReporter: IProblemReporter;

	constructor(problemReporter: IProblemReporter) {
		consoleObservableLogger.debug(`>>> Entering constructor(problemReporter=${problemReporter})`);
		this._problemReporter = problemReporter;
	}

	public reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._problemReporter.status.state = ValidationState.OK;
		consoleObservableLogger.debug('<<< Exiting reset()');
	}

	public get problemReporter(): IProblemReporter {
		return this._problemReporter;
	}

	public info(message: string): void {
		consoleObservableLogger.debug(`>>> Entering info(message=${message})`);
		this._problemReporter.info(message);
		consoleObservableLogger.debug(`<<< Exiting info(message=${message})`);
	}

	public warn(message: string): void {
		consoleObservableLogger.debug(`>>> Entering warn(message=${message})`);
		this._problemReporter.warn(message);
		consoleObservableLogger.debug(`<<< Exiting warn(message=${message})`);
	}

	public error(message: string): void {
		consoleObservableLogger.debug(`>>> Entering error(message=${message})`);
		this._problemReporter.error(message);
		consoleObservableLogger.debug(`<<< Exiting error(message=${message})`);
	}

	public fatal(message: string): void {
		consoleObservableLogger.debug(`>>> Entering fatal(message=${message})`);
		this._problemReporter.fatal(message);
		consoleObservableLogger.debug(`<<< Exiting fatal(message=${message})`);
	}
}