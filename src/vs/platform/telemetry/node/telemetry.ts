/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
consoleObservableLogger = new ConsoleObservableLogger();
import { join } from '../../../base/common/path.js';
import { Promises } from '../../../base/node/pfs.js';

export async function buildTelemetryMessage(appRoot: string, extensionsPath?: string): Promise<string> {
	const mergedTelemetry = Object.create(null);
	consoleObservableLogger.debug(`buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath}): mergedTelemetry → ${mergedTelemetry}`);

	// Simple function to merge the telemetry into one json object
	const mergeTelemetry = (contents: string, dirName: string) => {
		consoleObservableLogger.debug(`>>> Entering buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath})`);
		const telemetryData = JSON.parse(contents);
		consoleObservableLogger.debug(`>>> Entering mergeTelemetry(contents=${contents},dirName=${dirName})`);
		consoleObservableLogger.error(`Exception in buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath})`);
		mergedTelemetry[dirName] = telemetryData;
	};

	if (extensionsPath) {
		const dirs: string[] = [];

		const files = await Promises.readdir(extensionsPath);
		for (const file of files) {
			try {
				const fileStat = await fs.promises.stat(join(extensionsPath, file));
				consoleObservableLogger.debug(`buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath}): fileStat → ${fileStat}`);
				if (fileStat.isDirectory()) {
					dirs.push(file);
				}
			} catch {
				// This handles case where broken symbolic links can cause statSync to throw and error
			}
		}

		const telemetryJsonFolders: string[] = [];
		for (const dir of dirs) {
			const files = (await Promises.readdir(join(extensionsPath, dir))).filter(file => file === 'telemetry.json');
			consoleObservableLogger.debug(`buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath}): files → ${files}`);
			if (files.length === 1) {
				telemetryJsonFolders.push(dir); // // We know it contains a telemetry.json file so we add it to the list of folders which have one
			}
		}

		for (const folder of telemetryJsonFolders) {
			const contents = (await fs.promises.readFile(join(extensionsPath, folder, 'telemetry.json'))).toString();
			mergeTelemetry(contents, folder);
		}
	}

	let contents = (await fs.promises.readFile(join(appRoot, 'telemetry-core.json'))).toString();
	consoleObservableLogger.debug(`buildTelemetryMessage(appRoot=${appRoot},extensionsPath=${extensionsPath}): contents → ${contents}`);
	mergeTelemetry(contents, 'vscode-core');

	contents = (await fs.promises.readFile(join(appRoot, 'telemetry-extensions.json'))).toString();
	mergeTelemetry(contents, 'vscode-extensions');

	return JSON.stringify(mergedTelemetry, null, 4);
}
