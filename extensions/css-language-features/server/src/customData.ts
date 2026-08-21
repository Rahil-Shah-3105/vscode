import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICSSDataProvider, newCSSDataProvider } from 'vscode-css-languageservice';
import { RequestService } from './requests.js';

export function fetchDataProviders(dataPaths: string[], requestService: RequestService): Promise<ICSSDataProvider[]> {
	logger.debug(`>>> Entering fetchDataProviders(dataPaths=${dataPaths},requestService=${requestService})`);
	const providers = dataPaths.map(async p => {
		try {
			const content = await requestService.getContent(p);
			logger.debug(`fetchDataProviders(dataPaths=${dataPaths},requestService=${requestService}): content → ${content}`);
			return parseCSSData(content);
		} catch (e) {
			logger.error(`Exception in fetchDataProviders(dataPaths=${dataPaths},requestService=${requestService}): ${(e as Error).message}`, e);
			return newCSSDataProvider({ version: 1 });
		}
	});

	logger.debug(`<<< Exiting fetchDataProviders(dataPaths=${dataPaths},requestService=${requestService})`);
	return Promise.all(providers);
}

function parseCSSData(source: string): ICSSDataProvider {
	let rawData: any;

	try {
		rawData = JSON.parse(source);
	} catch (err) {
		logger.debug(`>>> Entering parseCSSData(source=${source})`);
		logger.debug(`<<< Exiting parseCSSData(source=${source})`);
		logger.error(`Exception in parseCSSData(source=${source}): ${(err as Error).message}`, err);
		return newCSSDataProvider({ version: 1 });
	}

	return newCSSDataProvider({
		version: rawData.version || 1,
		properties: rawData.properties || [],
		atDirectives: rawData.atDirectives || [],
		pseudoClasses: rawData.pseudoClasses || [],
		pseudoElements: rawData.pseudoElements || []
	});
}
