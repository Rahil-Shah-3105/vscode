import logger from "./logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function startsWith(haystack: string, needle: string): boolean {
	if (haystack.length < needle.length) {
		logger.debug(`>>> Entering startsWith(haystack=${haystack},needle=${needle})`);
		logger.debug(`<<< Exiting startsWith(haystack=${haystack},needle=${needle})`);
		return false;
	}

	for (let i = 0; i < needle.length; i++) {
		if (haystack[i] !== needle[i]) {
			return false;
		}
	}

	return true;
}

/**
 * Determines if haystack ends with needle.
 */
export function endsWith(haystack: string, needle: string): boolean {
	const diff = haystack.length - needle.length;
	if (diff > 0) {
		logger.debug(`>>> Entering endsWith(haystack=${haystack},needle=${needle})`);
		logger.debug(`<<< Exiting endsWith(haystack=${haystack},needle=${needle})`);
		return haystack.lastIndexOf(needle) === diff;
	} else if (diff === 0) {
		return haystack === needle;
	} else {
		return false;
	}
}
