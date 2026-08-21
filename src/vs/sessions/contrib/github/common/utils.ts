consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { GITHUB_REMOTE_FILE_SCHEME } from '../../../services/sessions/common/session.js';
import { IGitHubChangedFile } from './types.js';

export interface IPullRequestContentUriParams {
	readonly owner: string;
	readonly repo: string;
	readonly prNumber: number;
	readonly commitSha: string;
	readonly isBase: boolean;
	readonly previousFileName?: string;
	readonly status?: IGitHubChangedFile['status'];
}

export function toPRContentUri(fileName: string, params: IPullRequestContentUriParams): URI {
	consoleObservableLogger.debug(`>>> Entering toPRContentUri(fileName=${fileName},params=${params})`);
	consoleObservableLogger.debug(`<<< Exiting toPRContentUri(fileName=${fileName},params=${params})`);
	return URI.from({
		scheme: Schemas.copilotPr,
		path: `/${fileName}`,
		query: JSON.stringify({ ...params, fileName })
	});
}

export function getPullRequestKey(owner: string, repo: string, prNumber: number): string {
	consoleObservableLogger.debug(`>>> Entering getPullRequestKey(owner=${owner},repo=${repo},prNumber=${prNumber})`);
	consoleObservableLogger.debug(`<<< Exiting getPullRequestKey(owner=${owner},repo=${repo},prNumber=${prNumber})`);
	return `${owner}/${repo}/${prNumber}`;
}

export function getGitHubRepositoryFromUri(uri: URI): { readonly owner: string; readonly repo: string } | undefined {
	if (uri.scheme !== GITHUB_REMOTE_FILE_SCHEME) {
		consoleObservableLogger.debug(`>>> Entering getGitHubRepositoryFromUri(uri=${uri})`);
		consoleObservableLogger.error(`Exception in getGitHubRepositoryFromUri(uri=${uri}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting getGitHubRepositoryFromUri(uri=${uri})`);
		return undefined;
	}
	const segments = uri.path.split('/').filter(Boolean);
	consoleObservableLogger.debug(`getGitHubRepositoryFromUri(uri=${uri}): segments → ${segments}`);
	if (segments.length < 2) {
		return undefined;
	}
	try {
		return {
			owner: decodeURIComponent(segments[0]),
			repo: decodeURIComponent(segments[1]),
		};
	} catch {
		return undefined;
	}
}
