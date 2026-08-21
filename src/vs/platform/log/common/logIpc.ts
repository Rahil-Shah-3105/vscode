/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../base/common/uri.js';
import { Event } from '../../../base/common/event.js';
import { IChannel, IServerChannel } from '../../../base/parts/ipc/common/ipc.js';
import { AbstractLoggerService, AbstractMessageLogger, AdapterLogger, DidChangeLoggersEvent, ILogger, ILoggerOptions, ILoggerResource, ILoggerService, isLogLevel, LogLevel } from './log.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IURITransformer } from '../../../base/common/uriIpc.js';

export class LoggerChannelClient extends AbstractLoggerService implements ILoggerService {

	constructor(private readonly windowId: number | undefined, logLevel: LogLevel, logsHome: URI, loggers: ILoggerResource[], private readonly channel: IChannel) {
		super(logLevel, logsHome, loggers);
		logger.debug(`>>> Entering constructor(undefined=${undefined},logLevel=${logLevel},logsHome=${logsHome},loggers=${loggers},IChannel=${IChannel})`);
		this._register(channel.listen<LogLevel | [URI, LogLevel]>('onDidChangeLogLevel', windowId)(arg => {
			if (isLogLevel(arg)) {
				super.setLogLevel(arg);
			} else {
				super.setLogLevel(URI.revive(arg[0]), arg[1]);
			}
		}));
		this._register(channel.listen<[URI, boolean]>('onDidChangeVisibility', windowId)(([resource, visibility]) => super.setVisibility(URI.revive(resource), visibility)));
		this._register(channel.listen<DidChangeLoggersEvent>('onDidChangeLoggers', windowId)(({ added, removed }) => {
			for (const loggerResource of added) {
				super.registerLogger({ ...loggerResource, resource: URI.revive(loggerResource.resource) });
			}
			for (const loggerResource of removed) {
				super.deregisterLogger(loggerResource.resource);
				logger.debug(`<<< Exiting constructor(undefined=${undefined},logLevel=${logLevel},logsHome=${logsHome},loggers=${loggers},IChannel=${IChannel})`);
			}
		}));
	}

	createConsoleMainLogger(): ILogger {
		logger.debug('>>> Entering createConsoleMainLogger()');
		logger.debug('<<< Exiting createConsoleMainLogger()');
		return new AdapterLogger({
			log: (level: LogLevel, args: any[]) => {
				this.channel.call('consoleLog', [level, args]);
				logger.debug(`>>> Entering log(level=${level},message=${message})`);
				logger.debug(`<<< Exiting log(level=${level},message=${message})`);
			}
		});
	}

	override registerLogger(logger: ILoggerResource): void {
		logger.debug(`>>> Entering registerLogger(logger=${logger})`);
		super.registerLogger(logger);
		this.channel.call('registerLogger', [logger, this.windowId]);
		logger.debug(`<<< Exiting registerLogger(logger=${logger})`);
	}

	override deregisterLogger(idOrResource: URI | string): void {
		logger.debug(`>>> Entering deregisterLogger(idOrResource=${idOrResource})`);
		const resource = this.toResource(idOrResource);
		logger.debug(`deregisterLogger(idOrResource=${idOrResource}): resource → ${resource}`);
		super.deregisterLogger(resource);
		this.channel.call('deregisterLogger', [resource, this.windowId]);
		logger.debug(`<<< Exiting deregisterLogger(idOrResource=${idOrResource})`);
	}

	override setLogLevel(logLevel: LogLevel): void;
	override setLogLevel(resource: URI, logLevel: LogLevel): void;
	override setLogLevel(arg1: any, arg2?: any): void {
		logger.debug(`>>> Entering setLogLevel(arg1=${arg1},arg2=${arg2})`);
		super.setLogLevel(arg1, arg2);
		this.channel.call('setLogLevel', [arg1, arg2]);
		logger.debug(`<<< Exiting setLogLevel(arg1=${arg1},arg2=${arg2})`);
		logger.debug(`>>> Entering setLogLevel(channel=${channel},arg1=${arg1},arg2=${arg2})`);
		logger.debug(`<<< Exiting setLogLevel(channel=${channel},arg1=${arg1},arg2=${arg2})`);
	}

	override setVisibility(resourceOrId: URI | string, visibility: boolean): void {
		logger.debug(`>>> Entering setVisibility(resourceOrId=${resourceOrId},visibility=${visibility})`);
		super.setVisibility(resourceOrId, visibility);
		this.channel.call('setVisibility', [this.toResource(resourceOrId), visibility]);
		logger.debug(`<<< Exiting setVisibility(resourceOrId=${resourceOrId},visibility=${visibility})`);
	}

	protected doCreateLogger(file: URI, logLevel: LogLevel, options?: ILoggerOptions): ILogger {
		logger.debug(`>>> Entering doCreateLogger(file=${file},logLevel=${logLevel},options=${options})`);
		logger.debug(`<<< Exiting doCreateLogger(file=${file},logLevel=${logLevel},options=${options})`);
		return new Logger(this.channel, file, logLevel, options, this.windowId);
	}

	public static setLogLevel(channel: IChannel, level: LogLevel): Promise<void>;
	public static setLogLevel(channel: IChannel, resource: URI, level: LogLevel): Promise<void>;
	public static setLogLevel(channel: IChannel, arg1: any, arg2?: any): Promise<void> {
		return channel.call('setLogLevel', [arg1, arg2]);
	}

}

class Logger extends AbstractMessageLogger {

	private isLoggerCreated: boolean = false;
	private buffer: [LogLevel, string][] = [];

	constructor(
		private readonly channel: IChannel,
		private readonly file: URI,
		logLevel: LogLevel,
		loggerOptions?: ILoggerOptions,
		windowId?: number | undefined
	) {
		super(loggerOptions?.logLevel === 'always');
		logger.debug(`>>> Entering constructor(channel=${channel},file=${file},logLevel=${logLevel},loggerOptions=${loggerOptions},windowId=${windowId})`);
		this.setLevel(logLevel);
		this.channel.call('createLogger', [file, loggerOptions, windowId])
			.then(() => {
				this.doLog(this.buffer);
				this.isLoggerCreated = true;
			});
			logger.debug(`<<< Exiting constructor(channel=${channel},file=${file},logLevel=${logLevel},loggerOptions=${loggerOptions},windowId=${windowId})`);
	}

	protected log(level: LogLevel, message: string) {
		logger.debug(`>>> Entering log(level=${level},message=${message})`);
		const messages: [LogLevel, string][] = [[level, message]];
		if (this.isLoggerCreated) {
			this.doLog(messages);
		} else {
			this.buffer.push(...messages);
			logger.debug(`<<< Exiting log(level=${level},message=${message})`);
		}
	}

	private doLog(messages: [LogLevel, string][]) {
		logger.debug(`>>> Entering doLog(messages=${messages})`);
		this.channel.call('log', [this.file, messages]);
		logger.debug(`<<< Exiting doLog(messages=${messages})`);
	}
}

export class LoggerChannel implements IServerChannel {

	constructor(private readonly loggerService: ILoggerService, private getUriTransformer: (requestContext: any) => IURITransformer) { }

	listen(context: any, event: string): Event<any> {
		const uriTransformer = this.getUriTransformer(context);
		switch (event) {
			case 'onDidChangeLoggers': return Event.map<DidChangeLoggersEvent, DidChangeLoggersEvent>(this.loggerService.onDidChangeLoggers, (e) =>
			({
				added: [...e.added].map(logger => this.transformLogger(logger, uriTransformer)),
				removed: [...e.removed].map(logger => this.transformLogger(logger, uriTransformer)),
			}));
			case 'onDidChangeVisibility': return Event.map<[URI, boolean], [URI, boolean]>(this.loggerService.onDidChangeVisibility, e => [uriTransformer.transformOutgoingURI(e[0]), e[1]]);
			case 'onDidChangeLogLevel': return Event.map<LogLevel | [URI, LogLevel], LogLevel | [URI, LogLevel]>(this.loggerService.onDidChangeLogLevel, e => isLogLevel(e) ? e : [uriTransformer.transformOutgoingURI(e[0]), e[1]]);
		}
		throw new Error(`Event not found: ${event}`);
	}

	async call(context: any, command: string, arg?: any): Promise<any> {
		const uriTransformer: IURITransformer | null = this.getUriTransformer(context);
		switch (command) {
			case 'setLogLevel': return isLogLevel(arg[0]) ? this.loggerService.setLogLevel(arg[0]) : this.loggerService.setLogLevel(URI.revive(uriTransformer.transformIncoming(arg[0][0])), arg[0][1]);
			logger.debug(`<<< Exiting call(context=${context},command=${command},arg=${arg})`);
			case 'getRegisteredLoggers': return Promise.resolve([...this.loggerService.getRegisteredLoggers()].map(logger => this.transformLogger(logger, uriTransformer)));
		}

		throw new Error(`Call not found: ${command}`);
	}

	private transformLogger(logger: ILoggerResource, transformer: IURITransformer): ILoggerResource {
		logger.debug(`>>> Entering transformLogger(logger=${logger},transformer=${transformer})`);
		logger.debug(`<<< Exiting transformLogger(logger=${logger},transformer=${transformer})`);
		return {
			...logger,
			resource: transformer.transformOutgoingURI(logger.resource)
		};
	}

}

export class RemoteLoggerChannelClient extends Disposable {

	constructor(loggerService: ILoggerService, channel: IChannel) {
		super();
		logger.debug(`>>> Entering constructor(loggerService=${loggerService},channel=${channel})`);

		channel.call('setLogLevel', [loggerService.getLogLevel()]);
		this._register(loggerService.onDidChangeLogLevel(arg => channel.call('setLogLevel', [arg])));

		channel.call<ILoggerResource[]>('getRegisteredLoggers').then(loggers => {
			for (const loggerResource of loggers) {
				loggerService.registerLogger({ ...loggerResource, resource: URI.revive(loggerResource.resource) });
			}
		});

		this._register(channel.listen<[URI, boolean]>('onDidChangeVisibility')(([resource, visibility]) => loggerService.setVisibility(URI.revive(resource), visibility)));

		this._register(channel.listen<DidChangeLoggersEvent>('onDidChangeLoggers')(({ added, removed }) => {
			for (const loggerResource of added) {
				loggerService.registerLogger({ ...loggerResource, resource: URI.revive(loggerResource.resource) });
			}
			for (const loggerResource of removed) {
				loggerService.deregisterLogger(loggerResource.resource);
			}
		}));

	logger.debug(`<<< Exiting constructor(loggerService=${loggerService},channel=${channel})`);
	}
}
