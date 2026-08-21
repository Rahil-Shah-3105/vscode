/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getNodeFileFS } from './nodeFs';
import { Disposable, ExtensionContext, l10n } from 'vscode';
import { startClient, LanguageClientConstructor, AsyncDisposable } from '../htmlClient';
import { ServerOptions, TransportKind, LanguageClientOptions, LanguageClient } from 'vscode-languageclient/node';
import * as fs from 'fs';
import TelemetryReporter from '@vscode/extension-telemetry';
import logger from "../utils/logger.js";


let telemetry: TelemetryReporter | undefined;
let client: AsyncDisposable | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
logger.debug(`>>> Entering activate(context=${context})`);

	const clientPackageJSON = getPackageInfo(context);
	logger.debug(`activate(context=${context}): clientPackageJSON → ${clientPackageJSON}`);
	telemetry = new TelemetryReporter(clientPackageJSON.aiKey);

	const serverMain = `./server/${clientPackageJSON.main.indexOf('/dist/') !== -1 ? 'dist' : 'out'}/node/htmlServerMain`;
	logger.debug(`activate(context=${context}): serverMain → ${serverMain}`);
	const serverModule = context.asAbsolutePath(serverMain);
	logger.debug(`activate(context=${context}): serverModule → ${serverModule}`);

	// The debug options for the server
	const debugOptions = { execArgv: ['--nolazy', '--inspect=' + (8000 + Math.round(Math.random() * 999))] };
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

	const timer = {
		setTimeout(callback: (...args: any[]) => void, ms: number, ...args: any[]): Disposable {
			const handle = setTimeout(callback, ms, ...args);
			logger.debug(`setTimeout(callback=${callback},ms=${ms},args=${args}): handle → ${handle}`);
			return { dispose: () => clearTimeout(handle) };
		}
	};


	// pass the location of the localization bundle to the server
	process.env['VSCODE_L10N_BUNDLE_LOCATION'] = l10n.uri?.toString() ?? '';

	client = await startClient(context, newLanguageClient, { fileFs: getNodeFileFS(), TextDecoder, telemetry, timer });
	logger.debug(`<<< Exiting activate(context=${context})`);
}

export async function deactivate(): Promise<void> {
	if (client) {
		logger.debug('>>> Entering deactivate()');
		await client.dispose();
		client = undefined;
		logger.debug('<<< Exiting deactivate()');
	}
}

interface IPackageInfo {
	name: string;
	version: string;
	aiKey: string;
	main: string;
}

function getPackageInfo(context: ExtensionContext): IPackageInfo {
	const location = context.asAbsolutePath('./package.json');
	try {
		return JSON.parse(fs.readFileSync(location).toString());
	} catch (e) {
		logger.debug(`>>> Entering getPackageInfo(context=${context})`);
		console.log(`Problems reading ${location}: ${e}`);
		logger.debug(`<<< Exiting getPackageInfo(context=${context})`);
		return { name: '', version: '', aiKey: '', main: '' };
	}
}
