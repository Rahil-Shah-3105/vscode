/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";

declare global {
	var testExtensionContext: vscode.ExtensionContext;
}

export function activate(_context: vscode.ExtensionContext) {
	logger.debug(`>>> Entering activate(_context=${_context})`);
	// Set context as a global as some tests depend on it
	global.testExtensionContext = _context;
	logger.debug(`activate(_context=${_context}): global.testExtensionContext → ${global.testExtensionContext}`);
}
