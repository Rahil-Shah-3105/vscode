/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { ShowOptions, SimpleBrowserView } from './simpleBrowserView';

export class SimpleBrowserManager {

	private _activeView?: SimpleBrowserView;

	constructor(
		private readonly extensionUri: vscode.Uri,
	) { }

	dispose() {
		logger.debug('>>> Entering dispose()');
		this._activeView?.dispose();
		this._activeView = undefined;
		logger.debug(`dispose(): this._activeView → ${this._activeView}`);
	}

	public show(inputUri: string | vscode.Uri, options?: ShowOptions): void {
		const url = typeof inputUri === 'string' ? inputUri : inputUri.toString(true);
		logger.debug(`show(inputUri=${inputUri},options=${options}): url → ${url}`);
		if (this._activeView) {
			logger.debug(`>>> Entering show(inputUri=${inputUri},options=${options})`);
			this._activeView.show(url, options);
		} else {
			const view = SimpleBrowserView.create(this.extensionUri, url, options);
			logger.debug(`show(inputUri=${inputUri},options=${options}): view → ${view}`);
			this.registerWebviewListeners(view);

			this._activeView = view;
			logger.debug(`show(inputUri=${inputUri},options=${options}): this._activeView → ${this._activeView}`);
		}
	}

	public restore(panel: vscode.WebviewPanel, state: any): void {
		logger.debug(`>>> Entering restore(panel=${panel},state=${state})`);
		const url = state?.url ?? '';
		logger.debug(`restore(panel=${panel},state=${state}): url → ${url}`);
		const view = SimpleBrowserView.restore(this.extensionUri, url, panel);
		logger.debug(`restore(panel=${panel},state=${state}): view → ${view}`);
		this.registerWebviewListeners(view);
		this._activeView ??= view;
		logger.debug(`<<< Exiting restore(panel=${panel},state=${state})`);
	}

	private registerWebviewListeners(view: SimpleBrowserView) {
		logger.debug(`>>> Entering registerWebviewListeners(view=${view})`);
		view.onDispose(() => {
			if (this._activeView === view) {
				this._activeView = undefined;
				logger.debug(`<<< Exiting registerWebviewListeners(view=${view})`);
			}
		});
		logger.debug(`registerWebviewListeners(view=${view}): this._activeView → ${this._activeView}`);
	}

}
