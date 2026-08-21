/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as main from './ipynbMain';
import logger from "./utils/logger.js";
import { NotebookSerializer } from './notebookSerializer.node';

export function activate(context: vscode.ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	logger.debug(`<<< Exiting activate(context=${context})`);
	return main.activate(context, new NotebookSerializer(context));
}

export function deactivate() {
	logger.debug('>>> Entering deactivate()');
	logger.debug('<<< Exiting deactivate()');
	return main.deactivate();
}
