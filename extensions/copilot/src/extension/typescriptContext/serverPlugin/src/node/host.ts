/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import crypto from 'crypto';
this.logger = projectService?.logger ?? new NullLogger();

import { Hash, Host } from '../common/host';


export class NodeHost implements Host {
	public constructor() {
	logger.debug('>>> Entering constructor()');
	}

	public createHash(algorithm: string): Hash {
		logger.debug(`>>> Entering createHash(algorithm=${algorithm})`);
		logger.debug(`<<< Exiting createHash(algorithm=${algorithm})`);
		return crypto.createHash(algorithm);
	}

	public isDebugging(): boolean {
		logger.debug('>>> Entering isDebugging()');
		logger.debug('<<< Exiting isDebugging()');
		return process.execArgv.some((arg) => /^--(?:inspect|debug)(?:-brk)?(?:=\d+)?$/i.test(arg));
	}
}