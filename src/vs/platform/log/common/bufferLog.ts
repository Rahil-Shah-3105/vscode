consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MutableDisposable } from '../../../base/common/lifecycle.js';
import { AbstractMessageLogger, DEFAULT_LOG_LEVEL, ILogger, log, LogLevel } from './log.js';

interface ILog {
	level: LogLevel;
	message: string;
}

export class BufferLogger extends AbstractMessageLogger {

	declare readonly _serviceBrand: undefined;
	private buffer: ILog[] = [];
	private _logger: ILogger | undefined = undefined;
	private readonly _logLevelDisposable = this._register(new MutableDisposable());

	constructor(logLevel: LogLevel = DEFAULT_LOG_LEVEL) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(logLevel=${logLevel})`);
		this.setLevel(logLevel);
		consoleObservableLogger.debug(`<<< Exiting constructor(logLevel=${logLevel})`);
	}

	set logger(logger: ILogger) {
		consoleObservableLogger.debug(`>>> Entering logger(logger=${logger})`);
		this._logger = logger;
		this.setLevel(logger.getLevel());
		this._logLevelDisposable.value = logger.onDidChangeLogLevel(this.setLevel, this);
		consoleObservableLogger.debug(`logger(logger=${logger}): this._logger → ${this._logger}`);

		for (const { level, message } of this.buffer) {
			log(logger, level, message);
		}

		this.buffer = [];
		consoleObservableLogger.debug(`logger(logger=${logger}): this.buffer → ${this.buffer}`);
	}

	protected log(level: LogLevel, message: string): void {
		if (this._logger) {
			consoleObservableLogger.debug(`>>> Entering log(level=${level},message=${message})`);
			consoleObservableLogger.debug(`<<< Exiting log(level=${level},message=${message})`);
			log(this._logger, level, message);
		} else if (this.getLevel() <= level) {
			this.buffer.push({ level, message });
		}
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._logger?.dispose();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	override flush(): void {
		consoleObservableLogger.debug('>>> Entering flush()');
		this._logger?.flush();
		consoleObservableLogger.debug('<<< Exiting flush()');
	}
}
