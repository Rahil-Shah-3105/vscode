/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { LanguageClient, ServerOptions, TransportKind } from 'vscode-languageclient/node';
import { MdLanguageClient, startClient } from './client/client';
import { activateShared } from './extension.shared';
import { VsCodeOutputLogger } from './logging';
import { IMdParser, MarkdownItEngine } from './markdownEngine';
import { getMarkdownExtensionContributions } from './markdownExtensions';
import { githubSlugifier } from './slugify';

export async function activate(context: vscode.ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	const contributions = getMarkdownExtensionContributions(context);
	context.subscriptions.push(contributions);
	logger.debug(`activate(context=${context}): contributions → ${contributions}`);

	const logger = new VsCodeOutputLogger();
	logger.debug(`activate(context=${context}): logger → ${logger}`);
	context.subscriptions.push(logger);

	const engine = new MarkdownItEngine(contributions, githubSlugifier, logger);
	logger.debug(`activate(context=${context}): engine → ${engine}`);

	const client = await startServer(context, engine);
	logger.debug(`activate(context=${context}): client → ${client}`);
	context.subscriptions.push(client);
	activateShared(context, client, engine, logger, contributions);
	logger.debug(`<<< Exiting activate(context=${context})`);
}

function startServer(context: vscode.ExtensionContext, parser: IMdParser): Promise<MdLanguageClient> {
	const isDebugBuild = context.extension.packageJSON.main.includes('/out/');

	const serverModule = context.asAbsolutePath(
		isDebugBuild
			// For local non bundled version of vscode-markdown-languageserver
			// ? './node_modules/vscode-markdown-languageserver/out/node/workerMain'
			? './node_modules/vscode-markdown-languageserver/dist/node/workerMain'
			: './dist/serverWorkerMain'
	);

	logger.debug(`startServer(context=${context},parser=${parser}): isDebugBuild → ${isDebugBuild}`);
	// The debug options for the server
	const debugOptions = { execArgv: ['--nolazy', '--inspect=' + (7000 + Math.round(Math.random() * 999))] };
	logger.debug(`startServer(context=${context},parser=${parser}): debugOptions → ${debugOptions}`);

	// If the extension is launch in debug mode the debug server options are use
	// Otherwise the run options are used
	const serverOptions: ServerOptions = {
		run: { module: serverModule, transport: TransportKind.ipc },
		debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
	};

	// pass the location of the localization bundle to the server
	process.env['VSCODE_L10N_BUNDLE_LOCATION'] = vscode.l10n.uri?.toString() ?? '';

	return startClient((id, name, clientOptions) => {
	logger.debug(`>>> Entering startServer(context=${context},parser=${parser})`);
		logger.debug(`<<< Exiting startServer(context=${context},parser=${parser})`);
		return new LanguageClient(id, name, serverOptions, clientOptions);
	}, parser);
}
