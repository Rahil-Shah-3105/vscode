import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { IPCClient } from './ipc/ipcClient';

function fatal(err: unknown): void {
	logger.debug(`>>> Entering fatal(err=${err})`);
	console.error(err);
	logger.debug(`<<< Exiting fatal(err=${err})`);
	process.exit(1);
}

function main(argv: string[]): void {
	const ipcClient = new IPCClient('git-editor');
	logger.debug(`main(argv=${argv}): ipcClient → ${ipcClient}`);
	const commitMessagePath = argv[argv.length - 1];

	ipcClient.call({ commitMessagePath }).then(() => {
		logger.debug(`>>> Entering main(argv=${argv})`);
		logger.error(`Exception in main(argv=${argv}): (no error binding)`);
		setTimeout(() => process.exit(0), 0);
	}).catch(err => fatal(err));
}

main(process.argv);
