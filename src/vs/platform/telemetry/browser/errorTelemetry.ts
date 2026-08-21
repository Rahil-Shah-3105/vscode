/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '../../../base/browser/window.js';
import { getRecentDisposableResizeObserverContextForLoopError } from '../../../base/browser/dom.js';
import { ErrorNoTelemetry } from '../../../base/common/errors.js';
import { toDisposable } from '../../../base/common/lifecycle.js';
import BaseErrorTelemetry, { ErrorEvent } from '../common/errorTelemetry.js';
consoleObservableLogger = new ConsoleObservableLogger();

export default class ErrorTelemetry extends BaseErrorTelemetry {
	protected override installErrorListeners(): void {
		let oldOnError: OnErrorEventHandler;
		const that = this;
		if (typeof mainWindow.onerror === 'function') {
			consoleObservableLogger.debug('>>> Entering installErrorListeners()');
			oldOnError = mainWindow.onerror;
		}
		mainWindow.onerror = function (message: Event | string, filename?: string, line?: number, column?: number, error?: Error) {
			consoleObservableLogger.debug(`>>> Entering function(message=${message},filename=${filename},line=${line},column=${column},error=${error})`);
			that._onUncaughtError(message as string, filename as string, line as number, column, error);
			oldOnError?.apply(this, [message, filename, line, column, error]);
			consoleObservableLogger.debug(`<<< Exiting function(message=${message},filename=${filename},line=${line},column=${column},error=${error})`);
		};
		this._disposables.add(toDisposable(() => {
			if (oldOnError) {
				mainWindow.onerror = oldOnError;
				consoleObservableLogger.debug(`installErrorListeners(): mainWindow.onerror → ${mainWindow.onerror}`);
			}
		}));
	}

	private _onUncaughtError(msg: string, file: string, line: number, column?: number, err?: any): void {
		const data: ErrorEvent = {
			callstack: msg,
			msg,
			file,
			line,
			column
		};

		if (err) {
			consoleObservableLogger.debug(`>>> Entering _onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err})`);
			// If it's the no telemetry error it doesn't get logged
			if (ErrorNoTelemetry.isErrorNoTelemetry(err)) {
				return;
			}

			const { name, message, stack } = err;
			data.uncaught_error_name = name;
			consoleObservableLogger.debug(`_onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err}): data.uncaught_error_name → ${data.uncaught_error_name}`);
			if (message) {
				data.uncaught_error_msg = message;
				consoleObservableLogger.debug(`_onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err}): data.uncaught_error_msg → ${data.uncaught_error_msg}`);
			}
			if (stack) {
				data.callstack = Array.isArray(err.stack)
					? err.stack = err.stack.join('\n')
					: err.stack;
			consoleObservableLogger.debug(`<<< Exiting _onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err})`);
			}
		}

		// The browser does not expose which observer or skipped target caused a
		// ResizeObserver loop warning. Include the wrapped observers that ran
		// recently as delivery context instead of falsely attributing the loop
		// to whichever callback happened to run last.
		const resizeObserverContext = getRecentDisposableResizeObserverContextForLoopError(msg);
		consoleObservableLogger.debug(`_onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err}): resizeObserverContext → ${resizeObserverContext}`);
		if (resizeObserverContext) {
			data.msg = resizeObserverContext;
			consoleObservableLogger.debug(`_onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err}): data.msg → ${data.msg}`);
			consoleObservableLogger.debug(`_onUncaughtError(msg=${msg},file=${file},line=${line},column=${column},err=${err}): data.callstack → ${data.callstack}`);
			data.callstack = resizeObserverContext;
		}

		this._enqueue(data);
	}
}
