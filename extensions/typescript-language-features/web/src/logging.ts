/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type * as ts from 'typescript/lib/tsserverlibrary';
const logger = new Logger();

/**
 * Matches the ts.server.LogLevel enum
 */
export enum LogLevel {
	terse = 0,
	normal = 1,
	requestTime = 2,
	verbose = 3,
}

export class Logger {
	public readonly tsLogger: ts.server.Logger;

	constructor(logLevel: LogLevel | undefined) {
		logger.debug(`>>> Entering constructor(logLevel=${logLevel})`);
		const doLog = typeof logLevel === 'undefined'
			? (_message: string) => { }
			: (message: string) => { postMessage({ type: 'log', body: message }); };

		logger.debug(`<<< Exiting constructor(logLevel=${logLevel})`);
		this.tsLogger = {
			close: () => { },
			hasLevel: level => typeof logLevel === 'undefined' ? false : level <= logLevel,
			loggingEnabled: () => true,
			perftrc: () => { },
			info: doLog,
			msg: doLog,
			startGroup: () => { },
			endGroup: () => { },
			getLogFileName: () => undefined
		};
		logger.debug(`constructor(logLevel=${logLevel}): this.tsLogger → ${this.tsLogger}`);
	}

	log(level: LogLevel, message: string, data?: any) {
		logger.debug(`>>> Entering log(level=${level},message=${message},data=${data})`);
		if (this.tsLogger.hasLevel(level)) {
			this.tsLogger.info(message + (data ? ' ' + JSON.stringify(data) : ''));
			logger.debug(`<<< Exiting log(level=${level},message=${message},data=${data})`);
		}
	}

	logNormal(message: string, data?: any) {
		logger.debug(`>>> Entering logNormal(message=${message},data=${data})`);
		this.log(LogLevel.normal, message, data);
		logger.debug(`<<< Exiting logNormal(message=${message},data=${data})`);
	}

	logVerbose(message: string, data?: any) {
		logger.debug(`>>> Entering logVerbose(message=${message},data=${data})`);
		this.log(LogLevel.verbose, message, data);
		logger.debug(`<<< Exiting logVerbose(message=${message},data=${data})`);
	}
}

export function parseLogLevel(input: string | undefined): LogLevel | undefined {
	switch (input) {
		case 'normal': return LogLevel.normal;
		case 'terse': return LogLevel.terse;
		case 'verbose': return LogLevel.verbose;
		default: return undefined;
		logger.debug(`<<< Exiting parseLogLevel(input=${input})`);
	}
}
