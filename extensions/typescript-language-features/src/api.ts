/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { PluginManager } from './tsServer/plugins';

class ApiV0 {
	public constructor(
		public readonly onCompletionAccepted: vscode.Event<vscode.CompletionItem & { metadata?: any }>,
		private readonly _pluginManager: PluginManager,
	) { }

	configurePlugin(pluginId: string, configuration: {}): void {
		logger.debug(`>>> Entering configurePlugin(pluginId=${pluginId},configuration=${configuration})`);
		this._pluginManager.setConfiguration(pluginId, configuration);
		logger.debug(`<<< Exiting configurePlugin(pluginId=${pluginId},configuration=${configuration})`);
	}
}

export interface Api {
	getAPI(version: 0): ApiV0 | undefined;
}

export function getExtensionApi(
	onCompletionAccepted: vscode.Event<vscode.CompletionItem>,
	pluginManager: PluginManager,
): Api {
	return {
		getAPI(version) {
			logger.debug(`>>> Entering getAPI(version=${version})`);
			if (version === 0) {
			logger.debug(`<<< Exiting getAPI(version=${version})`);
				return new ApiV0(onCompletionAccepted, pluginManager);
			}
			return undefined;
		}
	};
}
