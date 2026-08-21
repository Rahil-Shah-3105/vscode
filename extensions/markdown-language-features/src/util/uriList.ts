/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { coalesce } from './arrays';
import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();

function splitUriList(str: string): string[] {
	logger.debug(`>>> Entering splitUriList(str=${str})`);
	logger.debug(`<<< Exiting splitUriList(str=${str})`);
	return str.split('\r\n');
}

function parseUriList(str: string): string[] {
	logger.debug(`>>> Entering parseUriList(str=${str})`);
	return splitUriList(str)
		.filter(value => !value.startsWith('#')) // Remove comments
		.map(value => value.trim());
}

export class UriList {

	static from(str: string): UriList {
		return new UriList(coalesce(parseUriList(str).map(line => {
		logger.debug(`>>> Entering from(str=${str})`);
			try {
				return { uri: vscode.Uri.parse(line), str: line };
			} catch {
				logger.debug(`<<< Exiting from(str=${str})`);
				// Uri parse failure
				logger.error(`Exception in from(str=${str}): (no error binding)`);
				return undefined;
			}
		})));
	}

	private constructor(
		public readonly entries: ReadonlyArray<{ readonly uri: vscode.Uri; readonly str: string }>
	) { }
}
