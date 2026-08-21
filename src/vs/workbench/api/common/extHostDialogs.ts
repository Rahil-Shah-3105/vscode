/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../base/common/uri.js';
import { MainContext, MainThreadDiaglogsShape, IMainContext } from './extHost.protocol.js';

export class ExtHostDialogs {

	private readonly _proxy: MainThreadDiaglogsShape;

	constructor(mainContext: IMainContext) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext})`);
		this._proxy = mainContext.getProxy(MainContext.MainThreadDialogs);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext})`);
	}

	showOpenDialog(options?: vscode.OpenDialogOptions): Promise<URI[] | undefined> {
		return this._proxy.$showOpenDialog(options).then(filepaths => {
		consoleObservableLogger.debug(`>>> Entering showOpenDialog(options=${options})`);
			return filepaths ? filepaths.map(p => URI.revive(p)) : undefined;
		});
	}

	showSaveDialog(options?: vscode.SaveDialogOptions): Promise<URI | undefined> {
		return this._proxy.$showSaveDialog(options).then(filepath => {
		consoleObservableLogger.debug(`>>> Entering showSaveDialog(options=${options})`);
			return filepath ? URI.revive(filepath) : undefined;
		});
	}
}
