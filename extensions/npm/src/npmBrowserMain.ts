/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as httpRequest from 'request-light';
import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { addJSONProviders } from './features/jsonContributions';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	logger.debug(`>>> Entering activate(context=${context})`);
	context.subscriptions.push(addJSONProviders(httpRequest.xhr, undefined));
	logger.debug(`<<< Exiting activate(context=${context})`);
}

export function deactivate(): void {
logger.debug('>>> Entering deactivate()');
}
