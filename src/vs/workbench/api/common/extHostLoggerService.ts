consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILogger, ILoggerOptions, AbstractMessageLogger, LogLevel, AbstractLoggerService } from '../../../platform/log/common/log.js';
import { MainThreadLoggerShape, MainContext, ExtHostLogLevelServiceShape } from './extHost.protocol.js';
import { IExtHostInitDataService } from './extHostInitDataService.js';
import { IExtHostRpcService } from './extHostRpcService.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { revive } from '../../../base/common/marshalling.js';

export class ExtHostLoggerService extends AbstractLoggerService implements ExtHostLogLevelServiceShape {

	declare readonly _serviceBrand: undefined;
	protected readonly _proxy: MainThreadLoggerShape;

	constructor(
		@IExtHostRpcService rpc: IExtHostRpcService,
		@IExtHostInitDataService initData: IExtHostInitDataService,
	) {
		super(initData.logLevel, initData.logsLocation, initData.loggers.map(logger => revive(logger)));
		consoleObservableLogger.debug(`>>> Entering constructor(rpc=${rpc},initData=${initData})`);
		this._proxy = rpc.getProxy(MainContext.MainThreadLogger);
	}

	$setLogLevel(logLevel: LogLevel, resource?: UriComponents): void {
		if (resource) {
			consoleObservableLogger.debug(`>>> Entering $setLogLevel(logLevel=${logLevel},resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting $setLogLevel(logLevel=${logLevel},resource=${resource})`);
			this.setLogLevel(URI.revive(resource), logLevel);
		} else {
			this.setLogLevel(logLevel);
		}
	}

	override setVisibility(resource: URI, visibility: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setVisibility(resource=${resource},visibility=${visibility})`);
		super.setVisibility(resource, visibility);
		this._proxy.$setVisibility(resource, visibility);
		consoleObservableLogger.debug(`<<< Exiting setVisibility(resource=${resource},visibility=${visibility})`);
	}

	protected doCreateLogger(resource: URI, logLevel: LogLevel, options?: ILoggerOptions): ILogger {
		consoleObservableLogger.debug(`>>> Entering doCreateLogger(resource=${resource},logLevel=${logLevel},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting doCreateLogger(resource=${resource},logLevel=${logLevel},options=${options})`);
		return new Logger(this._proxy, resource, logLevel, options);
	}
}

class Logger extends AbstractMessageLogger {

	private isLoggerCreated: boolean = false;
	private buffer: [LogLevel, string][] = [];

	constructor(
		private readonly proxy: MainThreadLoggerShape,
		private readonly file: URI,
		logLevel: LogLevel,
		loggerOptions?: ILoggerOptions,
	) {
		super(loggerOptions?.logLevel === 'always');
		consoleObservableLogger.debug(`>>> Entering constructor(proxy=${proxy},file=${file},logLevel=${logLevel},loggerOptions=${loggerOptions})`);
		this.setLevel(logLevel);
		this.proxy.$createLogger(file, loggerOptions)
			.then(() => {
				this.doLog(this.buffer);
				this.isLoggerCreated = true;
			});
			consoleObservableLogger.debug(`<<< Exiting constructor(proxy=${proxy},file=${file},logLevel=${logLevel},loggerOptions=${loggerOptions})`);
	}

	protected log(level: LogLevel, message: string) {
		consoleObservableLogger.debug(`>>> Entering log(level=${level},message=${message})`);
		const messages: [LogLevel, string][] = [[level, message]];
		if (this.isLoggerCreated) {
			this.doLog(messages);
		} else {
			this.buffer.push(...messages);
			consoleObservableLogger.debug(`<<< Exiting log(level=${level},message=${message})`);
		}
	}

	private doLog(messages: [LogLevel, string][]) {
		consoleObservableLogger.debug(`>>> Entering doLog(messages=${messages})`);
		this.proxy.$log(this.file, messages);
		consoleObservableLogger.debug(`<<< Exiting doLog(messages=${messages})`);
	}

	override flush(): void {
		consoleObservableLogger.debug('>>> Entering flush()');
		this.proxy.$flush(this.file);
		consoleObservableLogger.debug('<<< Exiting flush()');
	}
}
