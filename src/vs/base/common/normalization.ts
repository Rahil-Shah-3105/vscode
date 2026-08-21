consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from './map.js';

const nfcCache = new LRUCache<string, string>(10000); // bounded to 10000 elements
export function normalizeNFC(str: string): string {
	consoleObservableLogger.debug(`>>> Entering normalizeNFC(str=${str})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeNFC(str=${str})`);
	return normalize(str, 'NFC', nfcCache);
}

const nfdCache = new LRUCache<string, string>(10000); // bounded to 10000 elements
export function normalizeNFD(str: string): string {
	consoleObservableLogger.debug(`>>> Entering normalizeNFD(str=${str})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeNFD(str=${str})`);
	return normalize(str, 'NFD', nfdCache);
}

const nonAsciiCharactersPattern = /[^\u0000-\u0080]/;
function normalize(str: string, form: string, normalizedCache: LRUCache<string, string>): string {
	if (!str) {
		consoleObservableLogger.debug(`>>> Entering normalize(str=${str},form=${form},normalizedCache=${normalizedCache})`);
		consoleObservableLogger.debug(`<<< Exiting normalize(str=${str},form=${form},normalizedCache=${normalizedCache})`);
		return str;
	}

	const cached = normalizedCache.get(str);
	consoleObservableLogger.debug(`normalize(str=${str},form=${form},normalizedCache=${normalizedCache}): cached → ${cached}`);
	if (cached) {
		return cached;
	}

	let res: string;
	if (nonAsciiCharactersPattern.test(str)) {
		res = str.normalize(form);
	} else {
		res = str;
	}

	// Use the cache for fast lookup
	normalizedCache.set(str, res);

	return res;
}

/**
 * Attempts to normalize the string to Unicode base format (NFD -> remove accents -> lower case).
 * When original string contains accent characters directly, only lower casing will be performed.
 * This is done so as to keep the string length the same and not affect indices.
 *
 * @see https://stackoverflow.com/questions/990904/remove-accents-diacritics-in-a-string-in-javascript/37511463#37511463
 */
export const tryNormalizeToBase: (str: string) => string = function () {
	const cache = new LRUCache<string, string>(10000); // bounded to 10000 elements
	consoleObservableLogger.debug(`function(str=${str}): cache → ${cache}`);
	const accentsRegex = /[\u0300-\u036f]/g;
	return function (str: string): string {
		const cached = cache.get(str);
		consoleObservableLogger.debug(`function(str=${str}): cached → ${cached}`);
		if (cached) {
			return cached;
		}

		const noAccents = normalizeNFD(str).replace(accentsRegex, '');
		consoleObservableLogger.debug(`function(str=${str}): noAccents → ${noAccents}`);
		const result = (noAccents.length === str.length ? noAccents : str).toLowerCase();
		consoleObservableLogger.debug(`function(str=${str}): result → ${result}`);
		cache.set(str, result);
		return result;
	};
}();
