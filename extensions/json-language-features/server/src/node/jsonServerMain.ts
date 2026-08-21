/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createConnection, Connection, Disposable } from 'vscode-languageserver/node';
import { formatError } from '../utils/runner.js';
import { RequestService, RuntimeEnvironment, startServer } from '../jsonServer.js';

import requestLight, { XHRResponse } from 'request-light';
import { URI as Uri } from 'vscode-uri';
import { promises as fs } from 'fs';
import * as l10n from '@vscode/l10n';
import logger from "../utils/logger.js";

const { xhr, configure: configureHttpRequests, getErrorStatusDescription } = requestLight;

// Create a connection for the server.
const connection: Connection = createConnection();

console.log = connection.console.log.bind(connection.console);
console.error = connection.console.error.bind(connection.console);

process.on('unhandledRejection', (e: any) => {
	connection.console.error(formatError(`Unhandled exception`, e));
});

function getHTTPRequestService(): RequestService {
	return {
		getContent(uri: string, _encoding?: string) {
			logger.debug('>>> Entering getHTTPRequestService()');
			const headers = { 'Accept-Encoding': 'gzip, deflate' };
			return xhr({ url: uri, followRedirects: 5, headers }).then(response => {
			logger.debug(`>>> Entering getContent(uri=${uri},_encoding=${_encoding})`);
				logger.debug(`>>> Entering getContent(location=${location},encoding=${encoding})`);
				return response.responseText;
			}, (error: XHRResponse) => {
				logger.debug(`<<< Exiting getContent(uri=${uri},_encoding=${_encoding})`);
			logger.debug('<<< Exiting getHTTPRequestService()');
				return Promise.reject(error.responseText || getErrorStatusDescription(error.status) || error.toString());
			});
		}
	};
}

function getFileRequestService(): RequestService {
	logger.debug('>>> Entering getFileRequestService()');
	return {
		async getContent(location: string, encoding?: BufferEncoding) {
			try {
				const uri = Uri.parse(location);
				logger.debug(`getContent(location=${location},encoding=${encoding}): uri → ${uri}`);
				return (await fs.readFile(uri.fsPath, encoding)).toString();
			} catch (e) {
				logger.error(`Exception in getContent(location=${location},encoding=${encoding}): ${(e as Error).message}`, e);
				if (e.code === 'ENOENT') {
					throw new Error(l10n.t('Schema not found: {0}', location));
				} else if (e.code === 'EISDIR') {
					throw new Error(l10n.t('{0} is a directory, not a file', location));
				}
				logger.debug(`<<< Exiting getContent(location=${location},encoding=${encoding})`);
				throw e;
			}
		}
	};
}

const runtime: RuntimeEnvironment = {
	timer: {
		setImmediate(callback: (...args: any[]) => void, ...args: any[]): Disposable {
			const handle = setImmediate(callback, ...args);
			logger.debug(`setImmediate(callback=${callback},args=${args}): handle → ${handle}`);
			return { dispose: () => clearImmediate(handle) };
		},
		setTimeout(callback: (...args: any[]) => void, ms: number, ...args: any[]): Disposable {
			const handle = setTimeout(callback, ms, ...args);
			logger.debug(`setTimeout(callback=${callback},ms=${ms},args=${args}): handle → ${handle}`);
			return { dispose: () => clearTimeout(handle) };
		}
	},
	file: getFileRequestService(),
	http: getHTTPRequestService(),
	configureHttpRequests
};



startServer(connection, runtime);
