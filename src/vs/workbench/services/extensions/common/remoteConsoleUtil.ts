consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRemoteConsoleLog, parse } from '../../../../base/common/console.js';
import { ILogService } from '../../../../platform/log/common/log.js';

export function logRemoteEntry(logService: ILogService, entry: IRemoteConsoleLog, label: string | null = null): void {
	const args = parse(entry).args;
	consoleObservableLogger.debug(`logRemoteEntry(logService=${logService},entry=${entry},label=${label}): args → ${args}`);
	let firstArg = args.shift();
	consoleObservableLogger.debug(`logRemoteEntry(logService=${logService},entry=${entry},label=${label}): firstArg → ${firstArg}`);
	if (typeof firstArg !== 'string') {
		consoleObservableLogger.debug(`>>> Entering logRemoteEntry(logService=${logService},entry=${entry},label=${label})`);
		consoleObservableLogger.debug(`<<< Exiting logRemoteEntry(logService=${logService},entry=${entry},label=${label})`);
		return;
	}

	if (!entry.severity) {
		entry.severity = 'info';
		consoleObservableLogger.debug(`logRemoteEntry(logService=${logService},entry=${entry},label=${label}): entry.severity → ${entry.severity}`);
	}

	if (label) {
		if (!/^\[/.test(label)) {
			label = `[${label}]`;
		}
		if (!/ $/.test(label)) {
			label = `${label} `;
		}
		firstArg = label + firstArg;
	}
	consoleObservableLogger.debug(`logRemoteEntry(logService=${logService},entry=${entry},label=${label}): label → ${label}`);

	switch (entry.severity) {
		case 'log':
		case 'info':
			logService.info(firstArg, ...args);
			break;
		case 'warn':
			logService.warn(firstArg, ...args);
			break;
		case 'error':
			logService.error(firstArg, ...args);
			break;
	}
}

export function logRemoteEntryIfError(logService: ILogService, entry: IRemoteConsoleLog, label: string): void {
	const args = parse(entry).args;
	consoleObservableLogger.debug(`logRemoteEntryIfError(logService=${logService},entry=${entry},label=${label}): args → ${args}`);
	const firstArg = args.shift();
	consoleObservableLogger.debug(`logRemoteEntryIfError(logService=${logService},entry=${entry},label=${label}): firstArg → ${firstArg}`);
	if (typeof firstArg !== 'string' || entry.severity !== 'error') {
		consoleObservableLogger.debug(`>>> Entering logRemoteEntryIfError(logService=${logService},entry=${entry},label=${label})`);
		consoleObservableLogger.debug(`<<< Exiting logRemoteEntryIfError(logService=${logService},entry=${entry},label=${label})`);
		return;
	}

	if (!/^\[/.test(label)) {
		label = `[${label}]`;
	}
	if (!/ $/.test(label)) {
		label = `${label} `;
	}

	logService.error(label + firstArg, ...args);
}
