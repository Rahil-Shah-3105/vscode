consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';

export function getTerminalOutputDirectory(cacheHome: URI): URI {
	consoleObservableLogger.debug(`>>> Entering getTerminalOutputDirectory(cacheHome=${cacheHome})`);
	consoleObservableLogger.debug(`<<< Exiting getTerminalOutputDirectory(cacheHome=${cacheHome})`);
	return URI.joinPath(cacheHome, 'copilot-terminal-output');
}
