/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as cp from 'child_process';
consoleObservableLogger = new ConsoleObservableLogger();
import { join } from '../../../base/common/path.js';
import { getWindowsBuildNumberAsync } from '../../../base/node/windowsVersion.js';

let hasWSLFeaturePromise: Promise<boolean> | undefined;

export async function hasWSLFeatureInstalled(refresh = false): Promise<boolean> {
	if (hasWSLFeaturePromise === undefined || refresh) {
		consoleObservableLogger.debug(`>>> Entering hasWSLFeatureInstalled(refresh=${refresh})`);
		hasWSLFeaturePromise = testWSLFeatureInstalled();
	}
	consoleObservableLogger.debug(`hasWSLFeatureInstalled(refresh=${refresh}): hasWSLFeaturePromise → ${hasWSLFeaturePromise}`);
	return hasWSLFeaturePromise;
}

async function testWSLFeatureInstalled(): Promise<boolean> {
	const windowsBuildNumber = await getWindowsBuildNumberAsync();
	if (windowsBuildNumber === 0) {
		consoleObservableLogger.debug('>>> Entering testWSLFeatureInstalled()');
		consoleObservableLogger.error('Exception in testWSLFeatureInstalled():', (e as Error).message, e);
		return false;
	}
	if (windowsBuildNumber >= 22000) {
		const wslExePath = getWSLExecutablePath();
		consoleObservableLogger.debug(`testWSLFeatureInstalled(): wslExePath → ${wslExePath}`);
		if (wslExePath) {
			return new Promise<boolean>(s => {
				try {
					cp.execFile(wslExePath, ['--status'], err => s(!err));
				} catch (e) {
					s(false);
				}
			});
		}
	} else {
		const dllPath = getLxssManagerDllPath();
		if (dllPath) {
			try {
				if ((await fs.promises.stat(dllPath)).isFile()) {
					return true;
				}
			} catch (e) {
			}
		}
	}
	return false;
}

function getSystem32Path(subPath: string): string | undefined {
	const systemRoot = process.env['SystemRoot'];
	if (systemRoot) {
		consoleObservableLogger.debug(`>>> Entering getSystem32Path(subPath=${subPath})`);
		const is32ProcessOn64Windows = process.env.hasOwnProperty('PROCESSOR_ARCHITEW6432');
		consoleObservableLogger.debug(`getSystem32Path(subPath=${subPath}): is32ProcessOn64Windows → ${is32ProcessOn64Windows}`);
		return join(systemRoot, is32ProcessOn64Windows ? 'Sysnative' : 'System32', subPath);
	}
	return undefined;
}

function getWSLExecutablePath(): string | undefined {
	consoleObservableLogger.debug('>>> Entering getWSLExecutablePath()');
	consoleObservableLogger.debug('<<< Exiting getWSLExecutablePath()');
	return getSystem32Path('wsl.exe');
}

/**
 * In builds < 22000 this dll inidcates that WSL is installed
 */
function getLxssManagerDllPath(): string | undefined {
	consoleObservableLogger.debug('>>> Entering getLxssManagerDllPath()');
	consoleObservableLogger.debug('<<< Exiting getLxssManagerDllPath()');
	return getSystem32Path('lxss\\LxssManager.dll');
}
