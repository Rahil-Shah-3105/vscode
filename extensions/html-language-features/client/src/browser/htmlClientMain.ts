import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, ExtensionContext, Uri, l10n } from 'vscode';
import { LanguageClientOptions } from 'vscode-languageclient';
import { startClient, LanguageClientConstructor, AsyncDisposable } from '../htmlClient';
import { LanguageClient } from 'vscode-languageclient/browser';

let client: AsyncDisposable | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	const serverMain = Uri.joinPath(context.extensionUri, 'server/dist/browser/htmlServerMain.js');
	try {
		logger.debug(`activate(context=${context}): serverMain → ${serverMain}`);
		const worker = new Worker(serverMain.toString());
		logger.debug(`activate(context=${context}): worker → ${worker}`);
		worker.postMessage({ i10lLocation: l10n.uri?.toString(false) ?? '' });

		const newLanguageClient: LanguageClientConstructor = (id: string, name: string, clientOptions: LanguageClientOptions) => {
			logger.debug(`>>> Entering newLanguageClient(id=${id},name=${name},clientOptions=${clientOptions})`);
			logger.debug(`<<< Exiting newLanguageClient(id=${id},name=${name},clientOptions=${clientOptions})`);
			return new LanguageClient(id, name, worker, clientOptions);
		};

		const timer = {
			setTimeout(callback: (...args: any[]) => void, ms: number, ...args: any[]): Disposable {
				const handle = setTimeout(callback, ms, ...args);
				logger.debug(`setTimeout(callback=${callback},ms=${ms},args=${args}): handle → ${handle}`);
				return { dispose: () => clearTimeout(handle) };
			}
		};

		client = await startClient(context, newLanguageClient, { TextDecoder, timer });

	} catch (e) {
		console.log(e);
		logger.debug(`<<< Exiting activate(context=${context})`);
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

