import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtensionContext, Uri, l10n } from 'vscode';
import { BaseLanguageClient, LanguageClientOptions } from 'vscode-languageclient';
import { startClient, LanguageClientConstructor } from '../cssClient';
import { LanguageClient } from 'vscode-languageclient/browser';
import { registerDropOrPasteResourceSupport } from '../dropOrPaste/dropOrPasteResource';

let client: BaseLanguageClient | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	const serverMain = Uri.joinPath(context.extensionUri, 'server/dist/browser/cssServerMain.js');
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

		client = await startClient(context, newLanguageClient, { TextDecoder });

		context.subscriptions.push(registerDropOrPasteResourceSupport({ language: 'css', scheme: '*' }));
	} catch (e) {
		console.log(e);
		logger.debug(`<<< Exiting activate(context=${context})`);
	}
}

export async function deactivate(): Promise<void> {
	if (client) {
		logger.debug('>>> Entering deactivate()');
		await client.stop();
		client = undefined;
		logger.debug('<<< Exiting deactivate()');
	}
}

