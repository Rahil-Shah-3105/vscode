import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { extensions } from 'vscode';
import { API as GitBaseAPI, GitBaseExtension } from './typings/git-base';

export class GitBaseApi {

	private static _gitBaseApi: GitBaseAPI | undefined;

	static getAPI(): GitBaseAPI {
		if (!this._gitBaseApi) {
			logger.debug('>>> Entering getAPI()');
			const gitBaseExtension = extensions.getExtension<GitBaseExtension>('vscode.git-base')!.exports;
			logger.debug(`getAPI(): gitBaseExtension → ${gitBaseExtension}`);
			const onDidChangeGitBaseExtensionEnablement = (enabled: boolean) => {
				logger.debug(`>>> Entering onDidChangeGitBaseExtensionEnablement(enabled=${enabled})`);
				this._gitBaseApi = enabled ? gitBaseExtension.getAPI(1) : undefined;
				logger.debug(`<<< Exiting onDidChangeGitBaseExtensionEnablement(enabled=${enabled})`);
			};

			gitBaseExtension.onDidChangeEnablement(onDidChangeGitBaseExtensionEnablement);
			onDidChangeGitBaseExtensionEnablement(gitBaseExtension.enabled);

			if (!this._gitBaseApi) {
			logger.debug('<<< Exiting getAPI()');
				throw new Error('vscode.git-base extension is not enabled.');
			}
		}

		return this._gitBaseApi;
	}
}
