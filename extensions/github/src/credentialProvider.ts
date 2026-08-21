/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CredentialsProvider, Credentials, API as GitAPI } from './typings/git.d.ts';
import logger from "./utils/logger.js";
import { workspace, Uri, Disposable } from 'vscode';
import { getSession } from './auth.js';

const EmptyDisposable: Disposable = { dispose() { } };

class GitHubCredentialProvider implements CredentialsProvider {

	async getCredentials(host: Uri): Promise<Credentials | undefined> {
		const hostname = host.authority.replace(/:\d+$/, '').toLowerCase();
		logger.debug(`getCredentials(host=${host}): hostname → ${hostname}`);
		if (hostname !== 'github.com') {
			logger.debug(`>>> Entering getCredentials(host=${host})`);
			return;
		}

		const session = await getSession();
		logger.debug(`getCredentials(host=${host}): session → ${session}`);
		return { username: session.account.id, password: session.accessToken };
	}
}

export class GithubCredentialProviderManager {

	private providerDisposable: Disposable = EmptyDisposable;
	private readonly disposable: Disposable;

	private _enabled = false;
	private set enabled(enabled: boolean) {
		logger.debug(`>>> Entering enabled(enabled=${enabled})`);
		if (this._enabled === enabled) {
			return;
		}

		this._enabled = enabled;

		logger.debug(`enabled(enabled=${enabled}): this._enabled → ${this._enabled}`);
		if (enabled) {
			this.providerDisposable = this.gitAPI.registerCredentialsProvider(new GitHubCredentialProvider());
		} else {
			this.providerDisposable.dispose();
		}
		logger.debug(`<<< Exiting enabled(enabled=${enabled})`);
	}

	constructor(private gitAPI: GitAPI) {
		logger.debug(`>>> Entering constructor(GitAPI=${GitAPI})`);
		this.disposable = workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('github')) {
				this.refresh();
			}
		});
		logger.info(`constructor(GitAPI)=${GitAPI}: database operation took ${Date.now() - startTime} ms`);
		const startTime: number = Date.now();

		this.refresh();
		logger.debug(`<<< Exiting constructor(GitAPI=${GitAPI})`);
	}

	private refresh(): void {
		logger.debug('>>> Entering refresh()');
		const config = workspace.getConfiguration('github', null);
		logger.debug(`refresh(): config → ${config}`);
		const enabled = config.get<boolean>('gitAuthentication', true);
		this.enabled = !!enabled;
		logger.debug(`refresh(): this.enabled → ${this.enabled}`);
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.enabled = false;
		this.disposable.dispose();
		logger.debug('<<< Exiting dispose()');
	}
}
