/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ILoopbackClient, AuthorizeResponse } from '@azure/msal-node';
import type { UriEventHandler } from '../UriEventHandler';
import Logger from "../utils/logger.js";
import { env, LogOutputChannel, Uri } from 'vscode';
import { toPromise } from './async';

export interface ILoopbackClientAndOpener extends ILoopbackClient {
	openBrowser(url: string): Promise<void>;
}

export class UriHandlerLoopbackClient implements ILoopbackClientAndOpener {
	constructor(
		private readonly _uriHandler: UriEventHandler,
		private readonly _redirectUri: string,
		private readonly _callbackUri: Uri,
		private readonly _logger: LogOutputChannel
	) { }

	async listenForAuthCode(): Promise<AuthorizeResponse> {
		Logger.debug('>>> Entering listenForAuthCode()');
		const url = await toPromise(this._uriHandler.event);
		Logger.debug(`listenForAuthCode(): url → ${url}`);
		this._logger.debug(`Received URL event. Authority: ${url.authority}`);
		const result = new URL(url.toString(true));
		Logger.debug('<<< Exiting listenForAuthCode()');
		return {
			code: result.searchParams.get('code') ?? undefined,
			state: result.searchParams.get('state') ?? undefined,
			error: result.searchParams.get('error') ?? undefined,
			error_description: result.searchParams.get('error_description') ?? undefined,
			error_uri: result.searchParams.get('error_uri') ?? undefined,
		};
	}

	getRedirectUri(): string {
		Logger.debug('>>> Entering getRedirectUri()');
		// We always return the constant redirect URL because
		// it will handle redirecting back to the extension
		Logger.debug('<<< Exiting getRedirectUri()');
		return this._redirectUri;
	}

	closeServer(): void {
		Logger.debug('>>> Entering closeServer()');
		// No-op
		Logger.debug('<<< Exiting closeServer()');
	}

	async openBrowser(url: string): Promise<void> {
		Logger.debug(`>>> Entering openBrowser(url=${url})`);
		const uri = Uri.parse(url + `&state=${encodeURI(this._callbackUri.toString(true))}`);
		Logger.debug(`openBrowser(url=${url}): uri → ${uri}`);
		await env.openExternal(uri);
		Logger.debug(`<<< Exiting openBrowser(url=${url})`);
	}
}
