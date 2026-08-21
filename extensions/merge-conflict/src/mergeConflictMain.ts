/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import MergeConflictServices from './services';
import logger from "./utils/logger.js";

export function activate(context: vscode.ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	// Register disposables
	const services = new MergeConflictServices(context);
	logger.debug(`activate(context=${context}): services → ${services}`);
	services.begin();
	context.subscriptions.push(services);
	logger.debug(`<<< Exiting activate(context=${context})`);
}

export function deactivate() {
logger.debug('>>> Entering deactivate()');
}

