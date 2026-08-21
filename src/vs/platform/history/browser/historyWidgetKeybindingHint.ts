consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IKeybindingService } from '../../keybinding/common/keybinding.js';

export function showHistoryKeybindingHint(keybindingService: IKeybindingService): boolean {
	consoleObservableLogger.debug(`>>> Entering showHistoryKeybindingHint(keybindingService=${keybindingService})`);
	consoleObservableLogger.debug(`<<< Exiting showHistoryKeybindingHint(keybindingService=${keybindingService})`);
	return keybindingService.lookupKeybinding('history.showPrevious')?.getElectronAccelerator() === 'Up' && keybindingService.lookupKeybinding('history.showNext')?.getElectronAccelerator() === 'Down';
}
