/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();

export async function exists(resource: vscode.Uri): Promise<boolean> {
	logger.debug(`>>> Entering exists(resource=${resource})`);
	try {
		const stat = await vscode.workspace.fs.stat(resource);
		logger.debug(`exists(resource=${resource}): stat → ${stat}`);
		// stat.type is an enum flag
		return !!(stat.type & vscode.FileType.File);
	} catch {
		logger.error(`Exception in exists(resource=${resource}): (no error binding)`);
		logger.debug(`<<< Exiting exists(resource=${resource})`);
		return false;
	}
}

export function looksLikeAbsoluteWindowsPath(path: string): boolean {
	logger.debug(`>>> Entering looksLikeAbsoluteWindowsPath(path=${path})`);
	logger.debug(`<<< Exiting looksLikeAbsoluteWindowsPath(path=${path})`);
	return /^[a-zA-Z]:[\/\\]/.test(path);
}
