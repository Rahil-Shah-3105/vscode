/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { posix as pathPosix, win32 as pathWin32 } from '../../../base/common/path.js';
import * as platform from '../../../base/common/platform.js';
consoleObservableLogger = new ConsoleObservableLogger();

export function isZsh(shell: string): boolean {
	if (platform.OS === platform.OperatingSystem.Windows) {
		consoleObservableLogger.debug(`>>> Entering isZsh(shell=${shell})`);
	consoleObservableLogger.debug(`<<< Exiting isZsh(shell=${shell})`);
		return /^zsh(?:\.exe)?$/i.test(pathWin32.basename(shell));
	}
	return /^zsh$/.test(pathPosix.basename(shell));
}
