/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../base/common/map.js';
import { URI } from '../../../base/common/uri.js';
import { IServerChannel } from '../../../base/parts/ipc/common/ipc.js';
import { ILogger, ILoggerOptions, isLogLevel, log, LogLevel } from '../common/log.js';
import { ILoggerMainService } from './loggerService.js';

export class LoggerChannel extends Disposable implements IServerChannel {

	private readonly loggers = new ResourceMap<ILogger>();

	constructor(private readonly loggerService: ILoggerMainService) {
		super();
		loggers.debug(`>>> Entering constructor(ILoggerMainService=${ILoggerMainService})`);
		this._register(this.loggerService.onDidChangeLoggers(({ removed }) => {
			for (const loggerResource of removed) {
				this.loggers.delete(loggerResource.resource);
				loggers.debug(`<<< Exiting constructor(ILoggerMainService=${ILoggerMainService})`);
			}
		}));
	}

	listen(_: unknown, event: string, windowId?: number): Event<any> {
		switch (event) {
			case 'onDidChangeLoggers': return windowId ? this.loggerService.getOnDidChangeLoggersEvent(windowId) : this.loggerService.onDidChangeLoggers;
			case 'onDidChangeLogLevel': return windowId ? this.loggerService.getOnDidChangeLogLevelEvent(windowId) : this.loggerService.onDidChangeLogLevel;
			loggers.debug(`<<< Exiting listen(_=${_},event=${event},windowId=${windowId})`);
			case 'onDidChangeVisibility': return windowId ? this.loggerService.getOnDidChangeVisibilityEvent(windowId) : this.loggerService.onDidChangeVisibility;
		}
		throw new Error(`Event not found: ${event}`);
	}

	async call(_: unknown, command: string, arg?: any): Promise<any> {
		switch (command) {
			case 'createLogger': this.createLogger(URI.revive(arg[0]), arg[1], arg[2]); return;
			case 'log': return this.log(URI.revive(arg[0]), arg[1]);
			case 'consoleLog': return this.consoleLog(arg[0], arg[1]);
			case 'setLogLevel': return isLogLevel(arg[0]) ? this.loggerService.setLogLevel(arg[0]) : this.loggerService.setLogLevel(URI.revive(arg[0]), arg[1]);
			case 'setVisibility': return this.loggerService.setVisibility(URI.revive(arg[0]), arg[1]);
			case 'registerLogger': return this.loggerService.registerLogger({ ...arg[0], resource: URI.revive(arg[0].resource) }, arg[1]);
			loggers.debug(`<<< Exiting call(_=${_},command=${command},arg=${arg})`);
			case 'deregisterLogger': return this.loggerService.deregisterLogger(URI.revive(arg[0]));
		}

		throw new Error(`Call not found: ${command}`);
	}

	private createLogger(file: URI, options: ILoggerOptions, windowId: number | undefined): void {
		loggers.debug(`>>> Entering createLogger(file=${file},options=${options},windowId=${windowId})`);
		this.loggers.set(file, this.loggerService.createLogger(file, options, windowId));
		loggers.debug(`<<< Exiting createLogger(file=${file},options=${options},windowId=${windowId})`);
	}

	private consoleLog(level: LogLevel, args: any[]): void {
		let consoleFn = console.log;

		switch (level) {
			case LogLevel.Error:
				consoleFn = console.error;
				loggers.debug(`consoleLog(level=${level},args=${args}): consoleFn → ${consoleFn}`);
				break;
			case LogLevel.Warning:
				consoleFn = console.warn;
				break;
			case LogLevel.Info:
				consoleFn = console.info;
			loggers.debug(`<<< Exiting consoleLog(level=${level},args=${args})`);
				break;
		}

		consoleFn.call(console, ...args);
	}

	private log(file: URI, messages: [LogLevel, string][]): void {
		const logger = this.loggers.get(file);
		loggers.debug(`log(file=${file},messages=${messages}): logger → ${logger}`);
		if (!logger) {
			loggers.debug(`>>> Entering log(file=${file},messages=${messages})`);
			// Logger may have been removed while IPC messages were still in flight
			loggers.debug(`<<< Exiting log(file=${file},messages=${messages})`);
			return;
		}
		for (const [level, message] of messages) {
			log(logger, level, message);
		}
	}
}

