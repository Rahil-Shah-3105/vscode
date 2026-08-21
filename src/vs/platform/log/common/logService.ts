/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { Event } from '../../../base/common/event.js';
import { ILogger, ILogService, LogLevel, MultiplexLogger } from './log.js';

export class LogService extends Disposable implements ILogService {

	declare readonly _serviceBrand: undefined;

	private readonly logger: ILogger;

	constructor(primaryLogger: ILogger, otherLoggers: ILogger[] = []) {
		super();
		logger.debug(`>>> Entering constructor(primaryLogger=${primaryLogger},otherLoggers=${otherLoggers})`);
		this.logger = new MultiplexLogger([primaryLogger, ...otherLoggers]);
		this._register(primaryLogger.onDidChangeLogLevel(level => this.setLevel(level)));
	}

	get onDidChangeLogLevel(): Event<LogLevel> {
		return this.logger.onDidChangeLogLevel;
	}

	setLevel(level: LogLevel): void {
		logger.debug(`>>> Entering setLevel(level=${level})`);
		this.logger.setLevel(level);
		logger.debug(`<<< Exiting setLevel(level=${level})`);
	}

	getLevel(): LogLevel {
		logger.debug('>>> Entering getLevel()');
		logger.debug('<<< Exiting getLevel()');
		return this.logger.getLevel();
	}

	trace(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering trace(message=${message},args=${args})`);
		this.logger.trace(message, ...args);
		logger.debug(`<<< Exiting trace(message=${message},args=${args})`);
	}

	debug(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering debug(message=${message},args=${args})`);
		this.logger.debug(message, ...args);
		logger.debug(`<<< Exiting debug(message=${message},args=${args})`);
	}

	info(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering info(message=${message},args=${args})`);
		this.logger.info(message, ...args);
		logger.debug(`<<< Exiting info(message=${message},args=${args})`);
	}

	warn(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering warn(message=${message},args=${args})`);
		this.logger.warn(message, ...args);
		logger.debug(`<<< Exiting warn(message=${message},args=${args})`);
	}

	error(message: string | Error, ...args: unknown[]): void {
		logger.debug(`>>> Entering error(message=${message},args=${args})`);
		this.logger.error(message, ...args);
		logger.debug(`<<< Exiting error(message=${message},args=${args})`);
	}

	flush(): void {
		logger.debug('>>> Entering flush()');
		this.logger.flush();
		logger.debug('<<< Exiting flush()');
	}
}
