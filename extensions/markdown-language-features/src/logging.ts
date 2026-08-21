/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Disposable } from './util/dispose';


export interface ILogger {
	trace(title: string, message: string, data?: unknown): void;
}

export class VsCodeOutputLogger extends Disposable implements ILogger {
	#outputChannelValue?: vscode.LogOutputChannel;

	get #outputChannel() {
		logger.debug('>>> Entering outputChannel()');
		this.#outputChannelValue ??= this._register(vscode.window.createOutputChannel('Markdown', { log: true }));
		logger.debug('<<< Exiting outputChannel()');
		return this.#outputChannelValue;
	}

	constructor() {
		super();
		logger.debug('>>> Entering constructor()');
		logger.debug('<<< Exiting constructor()');
	}

	public trace(title: string, message: string, data?: unknown): void {
		logger.debug(`>>> Entering trace(title=${title},message=${message},data=${data})`);
		this.#outputChannel.trace(`${title}: ${message}`, ...(data ? [JSON.stringify(data, null, 4)] : []));
		logger.debug(`<<< Exiting trace(title=${title},message=${message},data=${data})`);
	}
}
