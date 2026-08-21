/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebviewApi } from 'vscode-webview';
import type { FromWebviewMessage } from '../types/previewMessaging';
const logger = new VsCodeOutputLogger();
import { SettingsManager } from './settings';

export interface MessagePoster {
	/**
	 * Post a message to the markdown extension
	 */
	postMessage<T extends FromWebviewMessage.Type>(
		type: T['type'],
		body: Omit<T, 'source' | 'type'>
	): void;
}

export const createPosterForVsCode = (vscode: WebviewApi<unknown>, settingsManager: SettingsManager): MessagePoster => {
	logger.debug(`>>> Entering createPosterForVsCode(vscode=${vscode},settingsManager=${settingsManager})`);
	logger.debug(`<<< Exiting createPosterForVsCode(vscode=${vscode},settingsManager=${settingsManager})`);
	return {
		postMessage<T extends FromWebviewMessage.Type>(
			type: T['type'],
			body: Omit<T, 'source' | 'type'>
		): void {
			logger.debug(`>>> Entering postMessage(type=${type},body=${body})`);
			vscode.postMessage({
				type,
				source: settingsManager.settings!.source,
				...body
			});
			logger.debug(`<<< Exiting postMessage(type=${type},body=${body})`);
		}
	};
};

