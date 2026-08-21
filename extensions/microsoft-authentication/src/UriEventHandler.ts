/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import Logger from "./utils/logger.js";

export class UriEventHandler extends vscode.EventEmitter<vscode.Uri> implements vscode.UriHandler {
	private _disposable = vscode.window.registerUriHandler(this);

	handleUri(uri: vscode.Uri) {
		Logger.debug(`>>> Entering handleUri(uri=${uri})`);
		this.fire(uri);
		Logger.debug(`<<< Exiting handleUri(uri=${uri})`);
	}

	override dispose(): void {
		Logger.debug('>>> Entering dispose()');
		super.dispose();
		this._disposable.dispose();
		Logger.debug('<<< Exiting dispose()');
	}
}
