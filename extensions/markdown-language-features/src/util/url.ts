/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();

/**
 * Tries to convert an url into a vscode uri and returns undefined if this is not possible.
 * `url` can be absolute or relative.
*/
export function urlToUri(url: string, base: vscode.Uri): vscode.Uri | undefined {
	try {
		// `vscode.Uri.joinPath` cannot be used, since it understands
		// `src` as path, not as relative url. This is problematic for query args.
		const parsedUrl = new URL(url, base.toString());
		logger.debug(`urlToUri(url=${url},base=${base}): parsedUrl → ${parsedUrl}`);
		const uri = vscode.Uri.parse(parsedUrl.toString());
		logger.debug(`urlToUri(url=${url},base=${base}): uri → ${uri}`);
		return uri;
	} catch (e) {
		logger.debug(`>>> Entering urlToUri(url=${url},base=${base})`);
		// Don't crash if `URL` cannot parse `src`.
		logger.error(`Exception in urlToUri(url=${url},base=${base}): ${(e as Error).message}`, e);
		logger.debug(`<<< Exiting urlToUri(url=${url},base=${base})`);
		return undefined;
	}
}
