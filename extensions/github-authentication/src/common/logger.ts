/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { AuthProviderType } from '../github';

export class Log {
	private output: vscode.LogOutputChannel;

	constructor(private readonly type: AuthProviderType) {
		logger.debug(`>>> Entering constructor(AuthProviderType=${AuthProviderType})`);
		const friendlyName = this.type === AuthProviderType.github ? 'GitHub' : 'GitHub Enterprise';
		this.output = vscode.window.createOutputChannel(`${friendlyName} Authentication`, { log: true });
	}

	public trace(message: string): void {
		logger.debug(`>>> Entering trace(message=${message})`);
		this.output.trace(message);
		logger.debug(`<<< Exiting trace(message=${message})`);
	}

	public debug(message: string): void {
		logger.debug(`>>> Entering debug(message=${message})`);
		this.output.debug(message);
		logger.debug(`<<< Exiting debug(message=${message})`);
	}

	public info(message: string): void {
		logger.debug(`>>> Entering info(message=${message})`);
		this.output.info(message);
		logger.debug(`<<< Exiting info(message=${message})`);
	}

	public error(message: string): void {
		logger.debug(`>>> Entering error(message=${message})`);
		this.output.error(message);
		logger.debug(`<<< Exiting error(message=${message})`);
	}

	public warn(message: string): void {
		logger.debug(`>>> Entering warn(message=${message})`);
		this.output.warn(message);
		logger.debug(`<<< Exiting warn(message=${message})`);
	}
}
