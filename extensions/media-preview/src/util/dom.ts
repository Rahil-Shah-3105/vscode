/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import logger from "../utils/logger.js";

export function escapeAttribute(value: string | vscode.Uri): string {
	logger.debug(`>>> Entering escapeAttribute(value=${value})`);
	logger.debug(`<<< Exiting escapeAttribute(value=${value})`);
	return value.toString().replace(/"/g, '&quot;');
}
