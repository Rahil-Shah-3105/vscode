consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IWebviewElement, WebviewInitInfo } from '../browser/webview.js';
import { WebviewService } from '../browser/webviewService.js';
import { ElectronWebviewElement } from './webviewElement.js';

export class ElectronWebviewService extends WebviewService {

	override createWebviewElement(initInfo: WebviewInitInfo): IWebviewElement {
		consoleObservableLogger.debug(`>>> Entering createWebviewElement(initInfo=${initInfo})`);
		const webview = this._instantiationService.createInstance(ElectronWebviewElement, initInfo, this._webviewThemeDataProvider);
		consoleObservableLogger.debug(`createWebviewElement(initInfo=${initInfo}): webview → ${webview}`);
		this.registerNewWebview(webview);
		consoleObservableLogger.debug(`<<< Exiting createWebviewElement(initInfo=${initInfo})`);
		return webview;
	}
}
