consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isMacintosh } from '../../../../base/common/platform.js';
import { ProxyChannel } from '../../../../base/parts/ipc/common/ipc.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IMainProcessService } from '../../../../platform/ipc/common/mainProcessService.js';
import { INativeHostService } from '../../../../platform/native/common/native.js';
import { IWebviewManagerService } from '../../../../platform/webview/common/webviewManagerService.js';
import { hasNativeTitlebar } from '../../../../platform/window/common/window.js';

export class WindowIgnoreMenuShortcutsManager {

	private readonly _isUsingNativeTitleBars: boolean;

	private readonly _webviewMainService: IWebviewManagerService;

	constructor(
		configurationService: IConfigurationService,
		mainProcessService: IMainProcessService,
		private readonly _nativeHostService: INativeHostService
	) {
		this._isUsingNativeTitleBars = hasNativeTitlebar(configurationService);

		this._webviewMainService = ProxyChannel.toService<IWebviewManagerService>(mainProcessService.getChannel('webview'));
	}

	public didFocus(): void {
		consoleObservableLogger.debug('>>> Entering didFocus()');
		this.setIgnoreMenuShortcuts(true);
		consoleObservableLogger.debug('<<< Exiting didFocus()');
	}

	public didBlur(): void {
		consoleObservableLogger.debug('>>> Entering didBlur()');
		this.setIgnoreMenuShortcuts(false);
		consoleObservableLogger.debug('<<< Exiting didBlur()');
	}

	private get _shouldToggleMenuShortcutsEnablement() {
		consoleObservableLogger.debug('>>> Entering _shouldToggleMenuShortcutsEnablement()');
		consoleObservableLogger.debug('<<< Exiting _shouldToggleMenuShortcutsEnablement()');
		return isMacintosh || this._isUsingNativeTitleBars;
	}

	protected setIgnoreMenuShortcuts(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering setIgnoreMenuShortcuts(value=${value})`);
		if (this._shouldToggleMenuShortcutsEnablement) {
			this._webviewMainService.setIgnoreMenuShortcuts({ windowId: this._nativeHostService.windowId }, value);
			consoleObservableLogger.debug(`<<< Exiting setIgnoreMenuShortcuts(value=${value})`);
		}
	}
}
