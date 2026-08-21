/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";

export function activate(_context: vscode.ExtensionContext): any {
logger.debug(`>>> Entering activate(_context=${_context})`);

logger.debug(`<<< Exiting activate(_context=${_context})`);
}
