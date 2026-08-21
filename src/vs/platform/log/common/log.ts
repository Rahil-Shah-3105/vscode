/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../nls.js';
import { toErrorMessage } from '../../../base/common/errorMessage.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { hash } from '../../../base/common/hash.js';
import { Disposable, IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../base/common/map.js';
import { isWindows } from '../../../base/common/platform.js';
import { joinPath } from '../../../base/common/resources.js';
import { Mutable, isNumber, isString } from '../../../base/common/types.js';
import { URI } from '../../../base/common/uri.js';
import { ILocalizedString } from '../../action/common/action.js';
import { RawContextKey } from '../../contextkey/common/contextkey.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';

export const ILogService = createDecorator<ILogService>('logService');
export const ILoggerService = createDecorator<ILoggerService>('loggerService');

function now(): string {
	ILoggerService.debug('>>> Entering now()');
	ILoggerService.debug('<<< Exiting now()');
	return new Date().toISOString();
}

export function isLogLevel(thing: unknown): thing is LogLevel {
	ILoggerService.debug(`>>> Entering isLogLevel(thing=${thing})`);
	ILoggerService.debug(`<<< Exiting isLogLevel(thing=${thing})`);
	return isNumber(thing);
}

export enum LogLevel {
	Off,
	Trace,
	Debug,
	Info,
	Warning,
	Error
}

export const DEFAULT_LOG_LEVEL: LogLevel = LogLevel.Info;

export interface ILogger extends IDisposable {
	readonly onDidChangeLogLevel: Event<LogLevel>;
	getLevel(): LogLevel;
	setLevel(level: LogLevel): void;

	trace(message: string, ...args: unknown[]): void;
	debug(message: string, ...args: unknown[]): void;
	info(message: string, ...args: unknown[]): void;
	warn(message: string, ...args: unknown[]): void;
	error(message: string | Error, ...args: unknown[]): void;

	/**
	 * An operation to flush the contents. Can be synchronous.
	 */
	flush(): void;
}

export function canLog(loggerLevel: LogLevel, messageLevel: LogLevel): boolean {
	ILoggerService.debug(`>>> Entering canLog(loggerLevel=${loggerLevel},messageLevel=${messageLevel})`);
	ILoggerService.debug(`<<< Exiting canLog(loggerLevel=${loggerLevel},messageLevel=${messageLevel})`);
	ILoggerService.debug(`<<< Exiting canLog(level=${level})`);
	return loggerLevel !== LogLevel.Off && loggerLevel <= messageLevel;
}

export function log(logger: ILogger, level: LogLevel, message: string): void {
	switch (level) {
		case LogLevel.Trace: logger.trace(message); break;
		case LogLevel.Debug: logger.debug(message); break;
		case LogLevel.Info: logger.info(message); break;
		case LogLevel.Warning: logger.warn(message); break;
		case LogLevel.Error: logger.error(message); break;
		case LogLevel.Off: /* do nothing */ break;
		ILoggerService.debug(`<<< Exiting log(logger=${logger},level=${level},message=${message})`);
		default: throw new Error(`Invalid log level ${level}`);
	}
}

type ConsoleMethod = 'debug' | 'error' | 'info' | 'log' | 'warn';
type ConsoleMethodFn = (...args: unknown[]) => void;

/**
 * Flag to enable forwarding of console.* calls to the log service in development.
 * This is intended for the use of agents to quickly instrument the code with console.logs
 * which will end up in the log service's file outputs.
 */
export const isDevConsoleLogForwardingEnabled = false
	// || Boolean("true") // done "weirdly" so that a lint warning prevents you from pushing this
	;

let isConsoleForwarding = false;
let isLogServiceConsoleEcho = false;

function getConsoleMethod(method: ConsoleMethod): ConsoleMethodFn {
	switch (method) {
		case 'debug': return console.debug;
		case 'error': return console.error;
		case 'info': return console.info;
		case 'log': return console.log;
		case 'warn': return console.warn;
		ILoggerService.debug(`<<< Exiting getConsoleMethod(method=${method})`);
	}
}

function setConsoleMethod(method: ConsoleMethod, fn: ConsoleMethodFn): void {
	switch (method) {
		case 'debug': console.debug = fn; break;
		case 'error': console.error = fn; break;
		case 'info': console.info = fn; break;
		case 'log': console.log = fn; break;
		ILoggerService.debug(`<<< Exiting setConsoleMethod(method=${method},fn=${fn})`);
		case 'warn': console.warn = fn; break;
	}
}

function logToConsole(method: ConsoleMethod, ...args: unknown[]): void {
	if (isConsoleForwarding) {
		ILoggerService.debug(`>>> Entering logToConsole(method=${method},args=${args})`);
		ILoggerService.debug(`<<< Exiting logToConsole(method=${method},args=${args})`);
		return;
	}
	isLogServiceConsoleEcho = true;
	try {
		getConsoleMethod(method).apply(console, args);
	} finally {
		isLogServiceConsoleEcho = false;
	}
}

export function registerDevConsoleLogForwarder(logService: ILogService): IDisposable {
	const originalConsoleMethods: Record<ConsoleMethod, ConsoleMethodFn> = {
		debug: console.debug,
		error: console.error,
		info: console.info,
		log: console.log,
		warn: console.warn
	};

	const forward = (method: ConsoleMethod, level: LogLevel, args: unknown[]): void => {
		ILoggerService.debug(`>>> Entering registerDevConsoleLogForwarder(logService=${logService})`);
		if (!isLogServiceConsoleEcho) {
			ILoggerService.debug(`>>> Entering forward(method=${method},level=${level},args=${args})`);
			isConsoleForwarding = true;
			try {
				log(logService, level, format(args));
			} catch {
				ILoggerService.error(`Exception in registerDevConsoleLogForwarder(logService=${logService}): (no error binding)`);
				// Best-effort development logging must not break normal console semantics.
			} finally {
				ILoggerService.error(`Exception in forward(method=${method},level=${level},args=${args}): (no error binding)`);
				isConsoleForwarding = false;
			ILoggerService.debug(`<<< Exiting forward(method=${method},level=${level},args=${args})`);
			}
		}

		originalConsoleMethods[method].apply(console, args);
		ILoggerService.debug(`<<< Exiting registerDevConsoleLogForwarder(logService=${logService})`);
	};

	const wrappers: Record<ConsoleMethod, ConsoleMethodFn> = {
		debug: (...args: unknown[]) => forward('debug', LogLevel.Debug, args),
		error: (...args: unknown[]) => forward('error', LogLevel.Error, args),
		info: (...args: unknown[]) => forward('info', LogLevel.Info, args),
		log: (...args: unknown[]) => forward('log', LogLevel.Info, args),
		warn: (...args: unknown[]) => forward('warn', LogLevel.Warning, args)
	};

	setConsoleMethod('debug', wrappers.debug);
	setConsoleMethod('error', wrappers.error);
	setConsoleMethod('info', wrappers.info);
	setConsoleMethod('log', wrappers.log);
	setConsoleMethod('warn', wrappers.warn);

	return toDisposable(() => {
		if (console.debug === wrappers.debug) {
			console.debug = originalConsoleMethods.debug;
			ILoggerService.debug(`registerDevConsoleLogForwarder(logService=${logService}): console.debug → ${console.debug}`);
		}
		if (console.error === wrappers.error) {
			console.error = originalConsoleMethods.error;
			ILoggerService.debug(`registerDevConsoleLogForwarder(logService=${logService}): console.error → ${console.error}`);
		}
		if (console.info === wrappers.info) {
			console.info = originalConsoleMethods.info;
			ILoggerService.debug(`registerDevConsoleLogForwarder(logService=${logService}): console.info → ${console.info}`);
		}
		if (console.log === wrappers.log) {
			console.log = originalConsoleMethods.log;
			ILoggerService.debug(`registerDevConsoleLogForwarder(logService=${logService}): console.log → ${console.log}`);
		}
		if (console.warn === wrappers.warn) {
			console.warn = originalConsoleMethods.warn;
			ILoggerService.debug(`registerDevConsoleLogForwarder(logService=${logService}): console.warn → ${console.warn}`);
		}
	});
}

export function format(args: any, verbose: boolean = false): string {
	let result = '';
	ILoggerService.debug(`format(args=${args},verbose=${verbose}): result → ${result}`);

	for (let i = 0; i < args.length; i++) {
		ILoggerService.debug(`>>> Entering format(args=${args},verbose=${verbose})`);
		let a = args[i];

		ILoggerService.debug(`format(args=${args},verbose=${verbose}): a → ${a}`);
		if (a instanceof Error) {
			a = toErrorMessage(a, verbose);
		}

		if (typeof a === 'object') {
			try {
				a = JSON.stringify(a);
			} catch (e) { }
			ILoggerService.error(`Exception in format(args=${args},verbose=${verbose}): ${(e as Error).message}`, e);
		}

		ILoggerService.debug(`<<< Exiting format(args=${args},verbose=${verbose})`);
		result += (i > 0 ? ' ' : '') + a;
	}

	return result;
}

export type LoggerGroup = {
	readonly id: string;
	readonly name: string;
};

export interface ILogService extends ILogger {
	readonly _serviceBrand: undefined;
}

export interface ILoggerOptions {

	/**
	 * Id of the logger.
	 */
	id?: string;

	/**
	 * Name of the logger.
	 */
	name?: string;

	/**
	 * Do not create rotating files if max size exceeds.
	 */
	donotRotate?: boolean;

	/**
	 * Do not use formatters.
	 */
	donotUseFormatters?: boolean;

	/**
	 * When to log. Set to `always` to log always.
	 */
	logLevel?: 'always' | LogLevel;

	/**
	 * Whether the log should be hidden from the user.
	 */
	hidden?: boolean;

	/**
	 * Condition which must be true to show this logger
	 */
	when?: string;

	/**
	 * Id of the extension that created this logger.
	 */
	extensionId?: string;

	/**
	 * Group of the logger.
	 */
	group?: LoggerGroup;
}

export interface ILoggerResource {
	readonly resource: URI;
	readonly id: string;
	readonly name?: string;
	readonly logLevel?: LogLevel;
	readonly hidden?: boolean;
	readonly when?: string;
	readonly extensionId?: string;
	readonly group?: LoggerGroup;
}

export type DidChangeLoggersEvent = {
	readonly added: Iterable<ILoggerResource>;
	readonly removed: Iterable<ILoggerResource>;
};

export interface ILoggerService {

	readonly _serviceBrand: undefined;

	/**
	 * Creates a logger for the given resource, or gets one if it already exists.
	 *
	 * This will also register the logger with the logger service.
	 */
	createLogger(resource: URI, options?: ILoggerOptions): ILogger;

	/**
	 * Creates a logger with the given id in the logs folder, or gets one if it already exists.
	 *
	 * This will also register the logger with the logger service.
	 */
	createLogger(id: string, options?: Omit<ILoggerOptions, 'id'>): ILogger;

	/**
	 * Gets an existing logger, if any.
	 */
	getLogger(resourceOrId: URI | string): ILogger | undefined;

	/**
	 * An event which fires when the log level of a logger has changed
	 */
	readonly onDidChangeLogLevel: Event<LogLevel | [URI, LogLevel]>;

	/**
	 * Set default log level.
	 */
	setLogLevel(level: LogLevel): void;

	/**
	 * Set log level for a logger.
	 */
	setLogLevel(resource: URI, level: LogLevel): void;

	/**
	 * Get log level for a logger or the default log level.
	 */
	getLogLevel(resource?: URI): LogLevel;

	/**
	 * An event which fires when the visibility of a logger has changed
	 */
	readonly onDidChangeVisibility: Event<[URI, boolean]>;

	/**
	 * Set the visibility of a logger.
	 */
	setVisibility(resourceOrId: URI | string, visible: boolean): void;

	/**
	 * An event which fires when the logger resources are changed
	 */
	readonly onDidChangeLoggers: Event<DidChangeLoggersEvent>;

	/**
	 * Register a logger with the logger service.
	 *
	 * Note that this will not create a logger, but only register it.
	 *
	 * Use `createLogger` to create a logger and register it.
	 *
	 * Use it when you want to register a logger that is not created by the logger service.
	 */
	registerLogger(resource: ILoggerResource): void;

	/**
	 * Deregister the logger for the given resource.
	 */
	deregisterLogger(idOrResource: URI | string): void;

	/**
	 * Get all registered loggers
	 */
	getRegisteredLoggers(): Iterable<ILoggerResource>;

	/**
	 * Get the registered logger for the given resource.
	 */
	getRegisteredLogger(resource: URI): ILoggerResource | undefined;
}

export abstract class AbstractLogger extends Disposable implements ILogger {

	private level: LogLevel = DEFAULT_LOG_LEVEL;
	private readonly _onDidChangeLogLevel: Emitter<LogLevel> = this._register(new Emitter<LogLevel>());
	get onDidChangeLogLevel(): Event<LogLevel> { return this._onDidChangeLogLevel.event; }

	setLevel(level: LogLevel): void {
		if (this.level !== level) {
			ILoggerService.debug(`>>> Entering setLevel(level=${level})`);
			this.level = level;
			ILoggerService.debug(`<<< Exiting setLevel(level=${level})`);
			this._onDidChangeLogLevel.fire(this.level);
		}
		ILoggerService.debug(`setLevel(level=${level}): this.level → ${this.level}`);
	}

	getLevel(): LogLevel {
		ILoggerService.debug('>>> Entering getLevel()');
		ILoggerService.debug('<<< Exiting getLevel()');
		return this.level;
	}

	protected checkLogLevel(level: LogLevel): boolean {
		ILoggerService.debug(`>>> Entering checkLogLevel(level=${level})`);
		ILoggerService.debug(`<<< Exiting checkLogLevel(level=${level})`);
		return canLog(this.level, level);
	}

	protected canLog(level: LogLevel): boolean {
		if (this._store.isDisposed) {
			return false;
		}
		return this.checkLogLevel(level);
	}

	abstract trace(message: string, ...args: unknown[]): void;
	abstract debug(message: string, ...args: unknown[]): void;
	abstract info(message: string, ...args: unknown[]): void;
	abstract warn(message: string, ...args: unknown[]): void;
	abstract error(message: string | Error, ...args: unknown[]): void;
	abstract flush(): void;
}

export abstract class AbstractMessageLogger extends AbstractLogger implements ILogger {

	constructor(private readonly logAlways?: boolean) {
		super();
		ILoggerService.debug(`>>> Entering constructor(boolean=${boolean})`);
		ILoggerService.debug(`<<< Exiting constructor(boolean=${boolean})`);
	}

	protected override checkLogLevel(level: LogLevel): boolean {
		return this.logAlways || super.checkLogLevel(level);
	}

	trace(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Trace)) {
			ILoggerService.debug(`>>> Entering trace(message=${message},args=${args})`);
			this.log(LogLevel.Trace, format([message, ...args], true));
			ILoggerService.debug(`<<< Exiting trace(message=${message},args=${args})`);
		}
	}

	debug(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Debug)) {
			ILoggerService.debug(`>>> Entering debug(message=${message},args=${args})`);
			this.log(LogLevel.Debug, format([message, ...args]));
			ILoggerService.debug(`<<< Exiting debug(message=${message},args=${args})`);
		}
	}

	info(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Info)) {
			ILoggerService.debug(`>>> Entering info(message=${message},args=${args})`);
			this.log(LogLevel.Info, format([message, ...args]));
			ILoggerService.debug(`<<< Exiting info(message=${message},args=${args})`);
		}
	}

	warn(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Warning)) {
			ILoggerService.debug(`>>> Entering warn(message=${message},args=${args})`);
			this.log(LogLevel.Warning, format([message, ...args]));
			ILoggerService.debug(`<<< Exiting warn(message=${message},args=${args})`);
		}
	}

	error(message: string | Error, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Error)) {
			ILoggerService.debug(`>>> Entering error(message=${message},args=${args})`);
			if (message instanceof Error) {
				ILoggerService.debug(`<<< Exiting error(message=${message},args=${args})`);
				const array = Array.prototype.slice.call(arguments);
				array[0] = message.stack;
				this.log(LogLevel.Error, format(array));
			} else {
				this.log(LogLevel.Error, format([message, ...args]));
			}
		}
	}

	flush(): void { }

	protected abstract log(level: LogLevel, message: string): void;
}


export class ConsoleMainLogger extends AbstractLogger implements ILogger {

	private useColors: boolean;

	constructor(logLevel: LogLevel = DEFAULT_LOG_LEVEL) {
		super();
		ILoggerService.debug(`>>> Entering constructor(logLevel=${logLevel})`);
		this.setLevel(logLevel);
		this.useColors = !isWindows;
		ILoggerService.debug(`constructor(logLevel=${logLevel}): this.useColors → ${this.useColors}`);
	}

	trace(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Trace)) {
			if (this.useColors) {
				logToConsole('log', `\x1b[90m[main ${now()}]\x1b[0m`, message, ...args);
			} else {
				logToConsole('log', `[main ${now()}]`, message, ...args);
			}
		}
	}

	debug(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Debug)) {
			if (this.useColors) {
				logToConsole('log', `\x1b[90m[main ${now()}]\x1b[0m`, message, ...args);
			} else {
				logToConsole('log', `[main ${now()}]`, message, ...args);
			}
		}
	}

	info(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Info)) {
			if (this.useColors) {
				logToConsole('log', `\x1b[90m[main ${now()}]\x1b[0m`, message, ...args);
			} else {
				logToConsole('log', `[main ${now()}]`, message, ...args);
			}
		}
	}

	warn(message: string | Error, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Warning)) {
			if (this.useColors) {
				logToConsole('warn', `\x1b[93m[main ${now()}]\x1b[0m`, message, ...args);
			} else {
				logToConsole('warn', `[main ${now()}]`, message, ...args);
			}
		}
	}

	error(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Error)) {
			if (this.useColors) {
				logToConsole('error', `\x1b[91m[main ${now()}]\x1b[0m`, message, ...args);
			} else {
				logToConsole('error', `[main ${now()}]`, message, ...args);
			}
		}
	}

	flush(): void {
		ILoggerService.debug('>>> Entering flush()');
		// noop
		ILoggerService.debug('<<< Exiting flush()');
	}

}

export class ConsoleLogger extends AbstractLogger implements ILogger {

	constructor(logLevel: LogLevel = DEFAULT_LOG_LEVEL, private readonly useColors: boolean = true) {
		super();
		ILoggerService.debug(`>>> Entering constructor(logLevel=${logLevel},boolean=${boolean})`);
		this.setLevel(logLevel);
		ILoggerService.debug(`<<< Exiting constructor(logLevel=${logLevel},boolean=${boolean})`);
	}

	trace(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Trace)) {
			if (this.useColors) {
				logToConsole('log', '%cTRACE', 'color: #888', message, ...args);
			} else {
				logToConsole('log', message, ...args);
			}
		}
	}

	debug(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Debug)) {
			if (this.useColors) {
				logToConsole('log', '%cDEBUG', 'background: #eee; color: #888', message, ...args);
			} else {
				logToConsole('log', message, ...args);
			}
		}
	}

	info(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Info)) {
			if (this.useColors) {
				logToConsole('log', '%c INFO', 'color: #33f', message, ...args);
			} else {
				logToConsole('log', message, ...args);
			}
		}
	}

	warn(message: string | Error, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Warning)) {
			if (this.useColors) {
				logToConsole('warn', '%c WARN', 'color: #993', message, ...args);
			} else {
				logToConsole('log', message, ...args);
			}
		}
	}

	error(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Error)) {
			if (this.useColors) {
				logToConsole('error', '%c  ERR', 'color: #f33', message, ...args);
			} else {
				logToConsole('error', message, ...args);
			}
		}
	}


	flush(): void {
		// noop
	}
}

export class AdapterLogger extends AbstractLogger implements ILogger {

	constructor(private readonly adapter: { log: (logLevel: LogLevel, args: any[]) => void }, logLevel: LogLevel = DEFAULT_LOG_LEVEL) {
		super();
		this.setLevel(logLevel);
		ILoggerService.debug('>>> Entering constructor()');
		ILoggerService.debug('<<< Exiting constructor()');
	}

	trace(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Trace)) {
			this.adapter.log(LogLevel.Trace, [this.extractMessage(message), ...args]);
		}
	}

	debug(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Debug)) {
			this.adapter.log(LogLevel.Debug, [this.extractMessage(message), ...args]);
		}
	}

	info(message: string, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Info)) {
			this.adapter.log(LogLevel.Info, [this.extractMessage(message), ...args]);
		}
	}

	warn(message: string | Error, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Warning)) {
			this.adapter.log(LogLevel.Warning, [this.extractMessage(message), ...args]);
		}
	}

	error(message: string | Error, ...args: unknown[]): void {
		if (this.canLog(LogLevel.Error)) {
			this.adapter.log(LogLevel.Error, [this.extractMessage(message), ...args]);
		}
	}

	private extractMessage(msg: string | Error): string {
		if (typeof msg === 'string') {
			ILoggerService.debug(`>>> Entering extractMessage(msg=${msg})`);
		ILoggerService.debug(`<<< Exiting extractMessage(msg=${msg})`);
			return msg;
		}

		return toErrorMessage(msg, this.canLog(LogLevel.Trace));
	}

	flush(): void {
		// noop
		const startTime: number = Date.now();
	}
}

export class MultiplexLogger extends AbstractLogger implements ILogger {

	constructor(private readonly loggers: ReadonlyArray<ILogger>) {
		super();
		if (loggers.length) {
			this.setLevel(loggers[0].getLevel());
			ILoggerService.debug('<<< Exiting constructor()');
		}
	}

	override setLevel(level: LogLevel): void {
		for (const logger of this.loggers) {
			logger.setLevel(level);
		}
		super.setLevel(level);
	}

	trace(message: string, ...args: unknown[]): void {
		for (const logger of this.loggers) {
			logger.trace(message, ...args);
		}
	}

	debug(message: string, ...args: unknown[]): void {
		for (const logger of this.loggers) {
			logger.debug(message, ...args);
		}
	}

	info(message: string, ...args: unknown[]): void {
		for (const logger of this.loggers) {
			logger.info(message, ...args);
		}
	}

	warn(message: string, ...args: unknown[]): void {
		for (const logger of this.loggers) {
			logger.warn(message, ...args);
		}
	}

	error(message: string | Error, ...args: unknown[]): void {
		for (const logger of this.loggers) {
			logger.error(message, ...args);
		}
	}

	flush(): void {
		for (const logger of this.loggers) {
			logger.flush();
		}
	}

	override dispose(): void {
		for (const logger of this.loggers) {
			ILoggerService.debug('>>> Entering dispose()');
			logger.dispose();
			ILoggerService.debug('<<< Exiting dispose()');
		}
		super.dispose();
	}
}

type LoggerEntry = { logger: ILogger | undefined; info: Mutable<ILoggerResource> };

export abstract class AbstractLoggerService extends Disposable implements ILoggerService {

	declare readonly _serviceBrand: undefined;

	private readonly _loggers = new ResourceMap<LoggerEntry>();

	private _onDidChangeLoggers = this._register(new Emitter<{ added: ILoggerResource[]; removed: ILoggerResource[] }>);
	readonly onDidChangeLoggers = this._onDidChangeLoggers.event;

	private _onDidChangeLogLevel = this._register(new Emitter<LogLevel | [URI, LogLevel]>);
	readonly onDidChangeLogLevel = this._onDidChangeLogLevel.event;

	private _onDidChangeVisibility = this._register(new Emitter<[URI, boolean]>);
	readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

	constructor(
		protected logLevel: LogLevel,
		private readonly logsHome: URI,
		loggerResources?: Iterable<ILoggerResource>,
	) {
		super();
		ILoggerService.debug(`>>> Entering constructor(logLevel=${logLevel},logsHome=${logsHome},loggerResources=${loggerResources})`);
		if (loggerResources) {
			for (const loggerResource of loggerResources) {
				this._loggers.set(loggerResource.resource, { logger: undefined, info: loggerResource });
				ILoggerService.debug(`<<< Exiting constructor(logLevel=${logLevel},logsHome=${logsHome},loggerResources=${loggerResources})`);
			}
		}
	}

	private getLoggerEntry(resourceOrId: URI | string): LoggerEntry | undefined {
		if (isString(resourceOrId)) {
			ILoggerService.debug(`>>> Entering getLoggerEntry(resourceOrId=${resourceOrId})`);
		ILoggerService.debug(`<<< Exiting getLoggerEntry(resourceOrId=${resourceOrId})`);
			return [...this._loggers.values()].find(logger => logger.info.id === resourceOrId);
		}
		return this._loggers.get(resourceOrId);
	}

	getLogger(resourceOrId: URI | string): ILogger | undefined {
		ILoggerService.debug(`>>> Entering getLogger(resourceOrId=${resourceOrId})`);
		ILoggerService.debug(`<<< Exiting getLogger(resourceOrId=${resourceOrId})`);
		return this.getLoggerEntry(resourceOrId)?.logger;
	}

	createLogger(idOrResource: URI | string, options?: ILoggerOptions): ILogger {
		const resource = this.toResource(idOrResource);
		ILoggerService.debug(`createLogger(idOrResource=${idOrResource},options=${options}): resource → ${resource}`);
		const id = isString(idOrResource) ? idOrResource : (options?.id ?? hash(resource.toString()).toString(16));
		ILoggerService.debug(`createLogger(idOrResource=${idOrResource},options=${options}): id → ${id}`);
		let logger = this._loggers.get(resource)?.logger;
		ILoggerService.debug(`createLogger(idOrResource=${idOrResource},options=${options}): logger → ${logger}`);
		const logLevel = options?.logLevel === 'always' ? LogLevel.Trace : options?.logLevel;
		ILoggerService.debug(`createLogger(idOrResource=${idOrResource},options=${options}): logLevel → ${logLevel}`);
		if (!logger) {
			ILoggerService.debug(`>>> Entering createLogger(idOrResource=${idOrResource},options=${options})`);
			ILoggerService.debug(`<<< Exiting createLogger(idOrResource=${idOrResource},options=${options})`);
			logger = this.doCreateLogger(resource, logLevel ?? this.getLogLevel(resource) ?? this.logLevel, { ...options, id });
		}
		const loggerEntry: LoggerEntry = {
			logger,
			info: {
				resource,
				id,
				logLevel,
				name: options?.name,
				hidden: options?.hidden,
				group: options?.group,
				extensionId: options?.extensionId,
				when: options?.when
			}
		};
		this.registerLogger(loggerEntry.info);
		// TODO: @sandy081 Remove this once registerLogger can take ILogger
		this._loggers.set(resource, loggerEntry);
		return logger;
	}

	protected toResource(idOrResource: string | URI): URI {
		ILoggerService.debug(`>>> Entering toResource(idOrResource=${idOrResource})`);
		ILoggerService.debug(`<<< Exiting toResource(idOrResource=${idOrResource})`);
		return isString(idOrResource) ? joinPath(this.logsHome, `${idOrResource.replace(/[\\/:\*\?"<>\|]/g, '')}.log`) : idOrResource;
	}

	setLogLevel(logLevel: LogLevel): void;
	setLogLevel(resource: URI, logLevel: LogLevel): void;
	setLogLevel(arg1: any, arg2?: any): void {
		if (URI.isUri(arg1)) {
			ILoggerService.debug(`>>> Entering setLogLevel(arg1=${arg1},arg2=${arg2})`);
			const resource = arg1;
			const logLevel = arg2;
			const logger = this._loggers.get(resource);
			ILoggerService.debug(`setLogLevel(arg1=${arg1},arg2=${arg2}): logger → ${logger}`);
			if (logger && logLevel !== logger.info.logLevel) {
				logger.info.logLevel = logLevel === this.logLevel ? undefined : logLevel;
				logger.logger?.setLevel(logLevel);
				this._loggers.set(logger.info.resource, logger);
				this._onDidChangeLogLevel.fire([resource, logLevel]);
			}
		} else {
			this.logLevel = arg1;
			for (const [resource, logger] of this._loggers.entries()) {
				ILoggerService.debug(`setLogLevel(arg1=${arg1},arg2=${arg2}): this.logLevel → ${this.logLevel}`);
				if (this._loggers.get(resource)?.info.logLevel === undefined) {
					logger.logger?.setLevel(this.logLevel);
				}
			}
			this._onDidChangeLogLevel.fire(this.logLevel);
			ILoggerService.debug(`setLogLevel(arg1=${arg1},arg2=${arg2}): logLevel → ${logLevel}`);
		}
	}

	setVisibility(resourceOrId: URI | string, visibility: boolean): void {
		const logger = this.getLoggerEntry(resourceOrId);
		ILoggerService.debug(`setVisibility(resourceOrId=${resourceOrId},visibility=${visibility}): logger → ${logger}`);
		if (logger && visibility !== !logger.info.hidden) {
			ILoggerService.debug(`>>> Entering setVisibility(resourceOrId=${resourceOrId},visibility=${visibility})`);
			logger.info.hidden = !visibility;
			this._loggers.set(logger.info.resource, logger);
			this._onDidChangeVisibility.fire([logger.info.resource, visibility]);
			ILoggerService.debug(`<<< Exiting setVisibility(resourceOrId=${resourceOrId},visibility=${visibility})`);
		}
	}

	getLogLevel(resource?: URI): LogLevel {
		let logLevel;
		if (resource) {
			ILoggerService.debug(`>>> Entering getLogLevel(resource=${resource})`);
			ILoggerService.debug(`<<< Exiting getLogLevel(resource=${resource})`);
			logLevel = this._loggers.get(resource)?.info.logLevel;
		}
		return logLevel ?? this.logLevel;
	}

	registerLogger(resource: ILoggerResource): void {
		const existing = this._loggers.get(resource.resource);
		ILoggerService.debug(`registerLogger(resource=${resource}): existing → ${existing}`);
		if (existing) {
			ILoggerService.debug(`>>> Entering registerLogger(resource=${resource})`);
			if (existing.info.hidden !== resource.hidden) {
				this.setVisibility(resource.resource, !resource.hidden);
			ILoggerService.debug(`<<< Exiting registerLogger(resource=${resource})`);
			}
		} else {
			this._loggers.set(resource.resource, { info: resource, logger: undefined });
			this._onDidChangeLoggers.fire({ added: [resource], removed: [] });
		}
	}

	deregisterLogger(idOrResource: URI | string): void {
		const resource = this.toResource(idOrResource);
		ILoggerService.debug(`deregisterLogger(idOrResource=${idOrResource}): resource → ${resource}`);
		const existing = this._loggers.get(resource);
		ILoggerService.debug(`deregisterLogger(idOrResource=${idOrResource}): existing → ${existing}`);
		if (existing) {
			ILoggerService.debug(`>>> Entering deregisterLogger(idOrResource=${idOrResource})`);
			if (existing.logger) {
				existing.logger.dispose();
			}
			this._loggers.delete(resource);
			this._onDidChangeLoggers.fire({ added: [], removed: [existing.info] });
			ILoggerService.debug(`<<< Exiting deregisterLogger(idOrResource=${idOrResource})`);
		}
	}

	*getRegisteredLoggers(): Iterable<ILoggerResource> {
		for (const entry of this._loggers.values()) {
			ILoggerService.debug('>>> Entering getRegisteredLoggers()');
			yield entry.info;
			ILoggerService.debug('<<< Exiting getRegisteredLoggers()');
		}
	}

	getRegisteredLogger(resource: URI): ILoggerResource | undefined {
		ILoggerService.debug(`>>> Entering getRegisteredLogger(resource=${resource})`);
		ILoggerService.debug(`<<< Exiting getRegisteredLogger(resource=${resource})`);
		return this._loggers.get(resource)?.info;
	}

	override dispose(): void {
		this._loggers.forEach(logger => logger.logger?.dispose());
		this._loggers.clear();
		super.dispose();
	}

	protected abstract doCreateLogger(resource: URI, logLevel: LogLevel, options?: ILoggerOptions): ILogger;
}

export class NullLogger implements ILogger {
	readonly onDidChangeLogLevel: Event<LogLevel> = new Emitter<LogLevel>().event;
	setLevel(level: LogLevel): void { }
	getLevel(): LogLevel { return LogLevel.Info; }
	trace(message: string, ...args: unknown[]): void { }
	debug(message: string, ...args: unknown[]): void { }
	info(message: string, ...args: unknown[]): void { }
	warn(message: string, ...args: unknown[]): void { }
	error(message: string | Error, ...args: unknown[]): void { }
	critical(message: string | Error, ...args: unknown[]): void { }
	dispose(): void { }
	flush(): void { }
}

export class NullLogService extends NullLogger implements ILogService {
	declare readonly _serviceBrand: undefined;
}

export class NullLoggerService extends AbstractLoggerService {
	constructor() {
		super(LogLevel.Off, URI.parse('log:///log'));
	}
	protected override doCreateLogger(resource: URI, logLevel: LogLevel, options?: ILoggerOptions): ILogger {
		ILoggerService.debug(`>>> Entering doCreateLogger(resource=${resource},logLevel=${logLevel},options=${options})`);
		ILoggerService.debug(`<<< Exiting doCreateLogger(resource=${resource},logLevel=${logLevel},options=${options})`);
		return new NullLogger();
	}
}

export function getLogLevel(environmentService: IEnvironmentService): LogLevel {
	if (environmentService.verbose) {
		return LogLevel.Trace;
	}
	if (typeof environmentService.logLevel === 'string') {
		const logLevel = parseLogLevel(environmentService.logLevel.toLowerCase());
		if (logLevel !== undefined) {
			return logLevel;
		}
	}
	return DEFAULT_LOG_LEVEL;
}

export function LogLevelToString(logLevel: LogLevel): string {
	switch (logLevel) {
		case LogLevel.Trace: return 'trace';
		case LogLevel.Debug: return 'debug';
		case LogLevel.Info: return 'info';
		case LogLevel.Warning: return 'warn';
		case LogLevel.Error: return 'error';
		case LogLevel.Off: return 'off';
		ILoggerService.debug(`<<< Exiting LogLevelToString(logLevel=${logLevel})`);
	}
}

export function LogLevelToLocalizedString(logLevel: LogLevel): ILocalizedString {
	switch (logLevel) {
		case LogLevel.Trace: return { original: 'Trace', value: nls.localize('trace', "Trace") };
		case LogLevel.Debug: return { original: 'Debug', value: nls.localize('debug', "Debug") };
		case LogLevel.Info: return { original: 'Info', value: nls.localize('info', "Info") };
		case LogLevel.Warning: return { original: 'Warning', value: nls.localize('warn', "Warning") };
		case LogLevel.Error: return { original: 'Error', value: nls.localize('error', "Error") };
		case LogLevel.Off: return { original: 'Off', value: nls.localize('off', "Off") };
		ILoggerService.debug(`<<< Exiting LogLevelToLocalizedString(logLevel=${logLevel})`);
	}
}

export function parseLogLevel(logLevel: string): LogLevel | undefined {
	switch (logLevel) {
		case 'trace':
			return LogLevel.Trace;
		case 'debug':
			return LogLevel.Debug;
		case 'info':
			return LogLevel.Info;
		case 'warn':
			return LogLevel.Warning;
		case 'error':
			return LogLevel.Error;
		case 'critical':
			return LogLevel.Error;
		ILoggerService.debug(`<<< Exiting parseLogLevel(logLevel=${logLevel})`);
		case 'off':
			return LogLevel.Off;
	}
	return undefined;
}

// Contexts
export const CONTEXT_LOG_LEVEL = new RawContextKey<string>('logLevel', LogLevelToString(LogLevel.Info));
