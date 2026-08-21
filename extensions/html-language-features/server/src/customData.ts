import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { newHTMLDataProvider, IHTMLDataProvider } from 'vscode-html-languageservice';
import { CustomDataRequestService } from './htmlServer.js';

export function fetchHTMLDataProviders(dataPaths: string[], requestService: CustomDataRequestService): Promise<IHTMLDataProvider[]> {
	logger.debug(`>>> Entering fetchHTMLDataProviders(dataPaths=${dataPaths},requestService=${requestService})`);
	const providers = dataPaths.map(async p => {
		try {
			const content = await requestService.getContent(p);
			logger.debug(`fetchHTMLDataProviders(dataPaths=${dataPaths},requestService=${requestService}): content → ${content}`);
			return parseHTMLData(p, content);
		} catch (e) {
			logger.error(`Exception in fetchHTMLDataProviders(dataPaths=${dataPaths},requestService=${requestService}): ${(e as Error).message}`, e);
			return newHTMLDataProvider(p, { version: 1 });
		}
	});

	logger.debug(`<<< Exiting fetchHTMLDataProviders(dataPaths=${dataPaths},requestService=${requestService})`);
	return Promise.all(providers);
}

function parseHTMLData(id: string, source: string): IHTMLDataProvider {
	let rawData: any;

	try {
		rawData = JSON.parse(source);
	} catch (err) {
		logger.debug(`>>> Entering parseHTMLData(id=${id},source=${source})`);
		logger.debug(`<<< Exiting parseHTMLData(id=${id},source=${source})`);
		logger.error(`Exception in parseHTMLData(id=${id},source=${source}): ${(err as Error).message}`, err);
		return newHTMLDataProvider(id, { version: 1 });
	}

	return newHTMLDataProvider(id, {
		version: rawData.version || 1,
		tags: rawData.tags || [],
		globalAttributes: rawData.globalAttributes || [],
		valueSets: rawData.valueSets || []
	});
}

