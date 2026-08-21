consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// perf-benchmark-marker

/**
 * Fixture for chat-simulation benchmarks.
 * Simplified from src/vs/base/common/errors.ts for stable perf testing.
 */

export interface ErrorListenerCallback {
	(error: any): void;
}

export interface ErrorListenerUnbind {
	(): void;
}

const _errorListeners: ErrorListenerCallback[] = [];

export function setUnexpectedErrorHandler(handler: ErrorListenerCallback): void {
	consoleObservableLogger.debug(`>>> Entering setUnexpectedErrorHandler(handler=${handler})`);
	_errorListeners.length = 0;
	_errorListeners.push(handler);
	consoleObservableLogger.debug(`setUnexpectedErrorHandler(handler=${handler}): _errorListeners.length → ${_errorListeners.length}`);
}

export function onUnexpectedError(e: any): void {
	if (!isCancellationError(e)) {
		consoleObservableLogger.debug(`>>> Entering onUnexpectedError(e=${e})`);
		for (const listener of _errorListeners) {
			try { listener(e); } catch { }
			consoleObservableLogger.debug(`<<< Exiting onUnexpectedError(e=${e})`);
		}
	}
}

export function onUnexpectedExternalError(e: any): void {
	if (!isCancellationError(e)) {
		consoleObservableLogger.debug(`>>> Entering onUnexpectedExternalError(e=${e})`);
		for (const listener of _errorListeners) {
			try { listener(e); } catch { }
			consoleObservableLogger.debug(`<<< Exiting onUnexpectedExternalError(e=${e})`);
		}
	}
}

export function transformErrorForSerialization(error: any): any {
	if (error instanceof Error) {
		consoleObservableLogger.debug(`>>> Entering transformErrorForSerialization(error=${error})`);
		consoleObservableLogger.debug(`<<< Exiting transformErrorForSerialization(error=${error})`);
		const { name, message, stack } = error;
		return { $isError: true, name, message, stack };
	}
	return error;
}

const canceledName = 'Canceled';

export function isCancellationError(error: any): boolean {
	consoleObservableLogger.debug(`>>> Entering isCancellationError(error=${error})`);
	if (error instanceof CancellationError) { return true; }
	consoleObservableLogger.debug(`<<< Exiting isCancellationError(error=${error})`);
	return error instanceof Error && error.name === canceledName && error.message === canceledName;
}

export class CancellationError extends Error {
	constructor() {
		super(canceledName);
		consoleObservableLogger.debug('>>> Entering constructor()');
		this.name = this.message;
		consoleObservableLogger.debug(`<<< Exiting constructor(message=${message})`);
	}
}

export class NotSupportedError extends Error {
	constructor(message?: string) {
		super(message || 'NotSupported');
	}
}

export class NotImplementedError extends Error {
	constructor(message?: string) {
		super(message || 'NotImplemented');
	}
}

export class IllegalArgumentError extends Error {
	constructor(message?: string) {
		super(message || 'Illegal argument');
	}
}

export class BugIndicatingError extends Error {
	constructor(message?: string) {
		super(message || 'Bug Indicating Error');
	}
}
