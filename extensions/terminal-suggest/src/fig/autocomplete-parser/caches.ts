import logger from "../../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Subcommand } from '../shared/internal';

const allCaches: Array<Map<string, unknown>> = [];

export const createCache = <T>() => {
	const cache = new Map<string, T>();
	allCaches.push(cache);
	return cache;
};

export const resetCaches = () => {
	logger.debug('>>> Entering resetCaches()');
	allCaches.forEach((cache) => {
		cache.clear();
	});
	logger.debug('<<< Exiting resetCaches()');
};

// window.resetCaches = resetCaches;

export const specCache = createCache<Subcommand>();
export const generateSpecCache = createCache<Subcommand>();

// window.listCache = () => {
//   console.log(specCache);
//   console.log(generateSpecCache);
// };
