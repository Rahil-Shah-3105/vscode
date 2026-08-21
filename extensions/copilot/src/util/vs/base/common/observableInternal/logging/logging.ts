//!!! DO NOT modify, this file was COPIED from 'microsoft/vscode'

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AutorunObserver } from '../reactions/autorunImpl';
import { IObservable } from '../base';
import { TransactionImpl } from '../transaction';
import type { Derived } from '../observables/derivedImpl';
import { DebugLocation } from '../debugLocation';

let globalObservableLogger: IObservableLogger | undefined;

export function addLogger(logger: IObservableLogger): void {
	if (!globalObservableLogger) {
		globalObservableLogger.debug(`>>> Entering addLogger(logger=${logger})`);
		globalObservableLogger.debug(`<<< Exiting addLogger(logger=${logger})`);
		globalObservableLogger = logger;
	} else if (globalObservableLogger instanceof ComposedLogger) {
		globalObservableLogger.loggers.push(logger);
	} else {
		globalObservableLogger = new ComposedLogger([globalObservableLogger, logger]);
	}
}

export function getLogger(): IObservableLogger | undefined {
	globalObservableLogger.debug('>>> Entering getLogger()');
	globalObservableLogger.debug('<<< Exiting getLogger()');
	return globalObservableLogger;
}

let globalObservableLoggerFn: ((obs: IObservable<any>) => void) | undefined = undefined;
export function setLogObservableFn(fn: (obs: IObservable<any>) => void): void {
	globalObservableLoggerFn = fn;
}

export function logObservable(obs: IObservable<any>): void {
	if (globalObservableLoggerFn) {
		globalObservableLogger.debug(`>>> Entering logObservable(obs=${obs})`);
		globalObservableLoggerFn(obs);
		globalObservableLogger.debug(`<<< Exiting logObservable(obs=${obs})`);
	}
}

export interface IChangeInformation {
	oldValue: unknown;
	newValue: unknown;
	change: unknown;
	didChange: boolean;
	hadValue: boolean;
}

export interface IObservableLogger {
	handleObservableCreated(observable: IObservable<any>, location: DebugLocation): void;
	handleOnListenerCountChanged(observable: IObservable<any>, newCount: number): void;

	handleObservableUpdated(observable: IObservable<any>, info: IChangeInformation): void;

	handleAutorunCreated(autorun: AutorunObserver, location: DebugLocation): void;
	handleAutorunDisposed(autorun: AutorunObserver): void;
	handleAutorunDependencyChanged(autorun: AutorunObserver, observable: IObservable<any>, change: unknown): void;
	handleAutorunStarted(autorun: AutorunObserver): void;
	handleAutorunFinished(autorun: AutorunObserver): void;

	handleDerivedDependencyChanged(derived: Derived<any, any, any>, observable: IObservable<any>, change: unknown): void;
	handleDerivedCleared(observable: Derived<any, any, any>): void;

	handleBeginTransaction(transaction: TransactionImpl): void;
	handleEndTransaction(transaction: TransactionImpl): void;
}

class ComposedLogger implements IObservableLogger {
	constructor(
		public readonly loggers: IObservableLogger[],
	) { }

	handleObservableCreated(observable: IObservable<any>, location: DebugLocation): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleObservableCreated(observable=${observable},location=${location})`);
			logger.handleObservableCreated(observable, location);
			globalObservableLogger.debug(`<<< Exiting handleObservableCreated(observable=${observable},location=${location})`);
		}
	}
	handleOnListenerCountChanged(observable: IObservable<any>, newCount: number): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleOnListenerCountChanged(observable=${observable},newCount=${newCount})`);
			logger.handleOnListenerCountChanged(observable, newCount);
			globalObservableLogger.debug(`<<< Exiting handleOnListenerCountChanged(observable=${observable},newCount=${newCount})`);
		}
	}
	handleObservableUpdated(observable: IObservable<any>, info: IChangeInformation): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleObservableUpdated(observable=${observable},info=${info})`);
			logger.handleObservableUpdated(observable, info);
			globalObservableLogger.debug(`<<< Exiting handleObservableUpdated(observable=${observable},info=${info})`);
		}
	}
	handleAutorunCreated(autorun: AutorunObserver, location: DebugLocation): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleAutorunCreated(autorun=${autorun},location=${location})`);
			logger.handleAutorunCreated(autorun, location);
			globalObservableLogger.debug(`<<< Exiting handleAutorunCreated(autorun=${autorun},location=${location})`);
		}
	}
	handleAutorunDisposed(autorun: AutorunObserver): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleAutorunDisposed(autorun=${autorun})`);
			logger.handleAutorunDisposed(autorun);
			globalObservableLogger.debug(`<<< Exiting handleAutorunDisposed(autorun=${autorun})`);
		}
	}
	handleAutorunDependencyChanged(autorun: AutorunObserver, observable: IObservable<any>, change: unknown): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change})`);
			logger.handleAutorunDependencyChanged(autorun, observable, change);
			globalObservableLogger.debug(`<<< Exiting handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change})`);
		}
	}
	handleAutorunStarted(autorun: AutorunObserver): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleAutorunStarted(autorun=${autorun})`);
			logger.handleAutorunStarted(autorun);
			globalObservableLogger.debug(`<<< Exiting handleAutorunStarted(autorun=${autorun})`);
		}
	}
	handleAutorunFinished(autorun: AutorunObserver): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleAutorunFinished(autorun=${autorun})`);
			logger.handleAutorunFinished(autorun);
			globalObservableLogger.debug(`<<< Exiting handleAutorunFinished(autorun=${autorun})`);
		}
	}
	handleDerivedDependencyChanged(derived: Derived<any>, observable: IObservable<any>, change: unknown): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleDerivedDependencyChanged(derived=${derived},observable=${observable},change=${change})`);
			logger.handleDerivedDependencyChanged(derived, observable, change);
			globalObservableLogger.debug(`<<< Exiting handleDerivedDependencyChanged(derived=${derived},observable=${observable},change=${change})`);
		}
	}
	handleDerivedCleared(observable: Derived<any>): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleDerivedCleared(observable=${observable})`);
			logger.handleDerivedCleared(observable);
			globalObservableLogger.debug(`<<< Exiting handleDerivedCleared(observable=${observable})`);
		}
	}
	handleBeginTransaction(transaction: TransactionImpl): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleBeginTransaction(transaction=${transaction})`);
			logger.handleBeginTransaction(transaction);
			globalObservableLogger.debug(`<<< Exiting handleBeginTransaction(transaction=${transaction})`);
		}
	}
	handleEndTransaction(transaction: TransactionImpl): void {
		for (const logger of this.loggers) {
			globalObservableLogger.debug(`>>> Entering handleEndTransaction(transaction=${transaction})`);
			logger.handleEndTransaction(transaction);
			globalObservableLogger.debug(`<<< Exiting handleEndTransaction(transaction=${transaction})`);
		}
	}
}
