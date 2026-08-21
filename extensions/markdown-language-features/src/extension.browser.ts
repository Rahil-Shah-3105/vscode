/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { LanguageClient, LanguageClientOptions } from 'vscode-languageclient/browser';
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
	const serverMain = vscode.Uri.joinPath(context.extensionUri, 'dist', 'browser', 'serverWorkerMain.js');
	logger.debug(`startServer(context=${context},parser=${parser}): serverMain → ${serverMain}`);

	const worker = new Worker(serverMain.toString());
	logger.debug(`startServer(context=${context},parser=${parser}): worker → ${worker}`);
	worker.postMessage({ i10lLocation: vscode.l10n.uri?.toString() ?? '' });

	return startClient((id: string, name: string, clientOptions: LanguageClientOptions) => {
	logger.debug(`>>> Entering startServer(context=${context},parser=${parser})`);
		logger.debug(`<<< Exiting startServer(context=${context},parser=${parser})`);
		return new LanguageClient(id, name, clientOptions, worker);
	}, parser);
}
