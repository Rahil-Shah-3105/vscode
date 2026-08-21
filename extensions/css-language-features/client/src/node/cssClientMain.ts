import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtensionContext, extensions, l10n } from 'vscode';
import { BaseLanguageClient, LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node';
import { LanguageClientConstructor, startClient } from '../cssClient';
import { getNodeFSRequestService } from './nodeFs';
import { registerDropOrPasteResourceSupport } from '../dropOrPaste/dropOrPasteResource';

let client: BaseLanguageClient | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	const clientMain = extensions.getExtension('vscode.css-language-features')?.packageJSON?.main || '';

	logger.debug(`activate(context=${context}): clientMain → ${clientMain}`);
	const serverMain = `./server/${clientMain.indexOf('/dist/') !== -1 ? 'dist' : 'out'}/node/cssServerMain`;
	logger.debug(`activate(context=${context}): serverMain → ${serverMain}`);
	const serverModule = context.asAbsolutePath(serverMain);
	logger.debug(`activate(context=${context}): serverModule → ${serverModule}`);

	// The debug options for the server
	const debugOptions = { execArgv: ['--nolazy', '--inspect=' + (7000 + Math.round(Math.random() * 999))] };
	logger.debug(`activate(context=${context}): debugOptions → ${debugOptions}`);

	// If the extension is launch in debug mode the debug server options are use
	// Otherwise the run options are used
	const serverOptions: ServerOptions = {
		run: { module: serverModule, transport: TransportKind.ipc },
		debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
	};

	const newLanguageClient: LanguageClientConstructor = (id: string, name: string, clientOptions: LanguageClientOptions) => {
		logger.debug(`>>> Entering newLanguageClient(id=${id},name=${name},clientOptions=${clientOptions})`);
		logger.debug(`<<< Exiting newLanguageClient(id=${id},name=${name},clientOptions=${clientOptions})`);
		return new LanguageClient(id, name, serverOptions, clientOptions);
	};

	// pass the location of the localization bundle to the server
	process.env['VSCODE_L10N_BUNDLE_LOCATION'] = l10n.uri?.toString() ?? '';

	client = await startClient(context, newLanguageClient, { fs: getNodeFSRequestService(), TextDecoder });

	context.subscriptions.push(registerDropOrPasteResourceSupport({ language: 'css', scheme: '*' }));
	logger.debug(`<<< Exiting activate(context=${context})`);
}

export async function deactivate(): Promise<void> {
	if (client) {
		logger.debug('>>> Entering deactivate()');
		await client.stop();
		client = undefined;
		logger.debug('<<< Exiting deactivate()');
	}
}

