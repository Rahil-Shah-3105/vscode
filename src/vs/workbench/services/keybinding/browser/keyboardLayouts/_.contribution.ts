consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IKeymapInfo } from '../../common/keymapInfo.js';

export class KeyboardLayoutContribution {
	public static readonly INSTANCE: KeyboardLayoutContribution = new KeyboardLayoutContribution();

	private _layoutInfos: IKeymapInfo[] = [];

	get layoutInfos() {
		consoleObservableLogger.debug('>>> Entering layoutInfos()');
		consoleObservableLogger.debug('<<< Exiting layoutInfos()');
		return this._layoutInfos;
	}

	private constructor() {
	consoleObservableLogger.debug('>>> Entering constructor()');
	}

	registerKeyboardLayout(layout: IKeymapInfo) {
		consoleObservableLogger.debug(`>>> Entering registerKeyboardLayout(layout=${layout})`);
		this._layoutInfos.push(layout);
		consoleObservableLogger.debug(`<<< Exiting registerKeyboardLayout(layout=${layout})`);
	}
}