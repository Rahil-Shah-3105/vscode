import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, ExtensionContext, Uri, l10n, window } from 'vscode';
import { LanguageClientOptions } from 'vscode-languageclient';
import { startClient, LanguageClientConstructor, SchemaRequestService, AsyncDisposable, languageServerDescription } from '../jsonClient';
import { LanguageClient } from 'vscode-languageclient/browser';

let client: AsyncDisposable | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	const serverMain = Uri.joinPath(context.extensionUri, 'server/dist/browser/jsonServerMain.js');
	try {
		logger.debug(`activate(context=${context}): serverMain → ${serverMain}`);
		const worker = new Worker(serverMain.toString());
		logger.debug(`activate(context=${context}): worker → ${worker}`);
		worker.postMessage({ i10lLocation: l10n.uri?.toString(false) ?? '' });

		const newLanguageClient: LanguageClientConstructor = (id: string, name: string, clientOptions: LanguageClientOptions) => {
			logger.debug(`>>> Entering newLanguageClient(id=${id},name=${name},clientOptions=${clientOptions})`);
			logger.debug(`<<< Exiting activate(context=${context})`);
			return new LanguageClient(id, name, worker, clientOptions);
		};

		const schemaRequests: SchemaRequestService = {
			getContent(uri: string) {
				logger.debug(`>>> Entering getContent(uri=${uri})`); const _start = Date.now();
				return fetch(uri, { mode: 'cors' })
					.then(function (response: any) {
						logger.debug('>>> Entering then()');
						return response.text();
					});
			}
		};

		const timer = {
			setTimeout(callback: (...args: any[]) => void, ms: number, ...args: any[]): Disposable {
				const handle = setTimeout(callback, ms, ...args);
				return { dispose: () => clearTimeout(handle) };
			}
		};

		const logOutputChannel = window.createOutputChannel(languageServerDescription, { log: true });
		context.subscriptions.push(logOutputChannel);

		client = await startClient(context, newLanguageClient, { schemaRequests, timer, logOutputChannel });

	} catch (e) {
		console.log(e);
	}
}

export async function deactivate(): Promise<void> {
	if (client) {
		logger.debug('>>> Entering deactivate()');
		await client.dispose();
		client = undefined;
		logger.debug('<<< Exiting deactivate()');
	}
}
