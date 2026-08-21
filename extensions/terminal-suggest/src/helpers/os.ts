/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as os from 'os';
import logger from "../utils/logger.js";

export function osIsWindows(): boolean {
	logger.debug('>>> Entering osIsWindows()');
	logger.debug('<<< Exiting osIsWindows()');
	return os.platform() === 'win32';
}
