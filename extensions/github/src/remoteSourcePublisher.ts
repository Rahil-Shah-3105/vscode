/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { publishRepository } from './publish.js';
import type { API as GitAPI, RemoteSourcePublisher, Repository } from './typings/git.d.ts';
import logger from "./utils/logger.js";

export class GithubRemoteSourcePublisher implements RemoteSourcePublisher {
	readonly name = 'GitHub';
	readonly icon = 'github';

	constructor(private gitAPI: GitAPI) { }

	publishRepository(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering publishRepository(repository=${repository})`);
		logger.debug(`<<< Exiting publishRepository(repository=${repository})`);
		return publishRepository(this.gitAPI, repository);
	}
}
