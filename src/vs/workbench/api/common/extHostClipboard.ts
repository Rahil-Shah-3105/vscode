/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IMainContext, MainContext } from './extHost.protocol.js';
import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();

export class ExtHostClipboard {

	readonly value: vscode.Clipboard;

	constructor(mainContext: IMainContext) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext})`);
		const proxy = mainContext.getProxy(MainContext.MainThreadClipboard);
		this.value = Object.freeze({
			readText() {
				consoleObservableLogger.debug('>>> Entering readText()');
				consoleObservableLogger.debug('<<< Exiting readText()');
				return proxy.$readText();
			},
			writeText(value: string) {
				consoleObservableLogger.debug(`>>> Entering writeText(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting writeText(value=${value})`);
				return proxy.$writeText(value);
			}
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext})`);
	}
}
