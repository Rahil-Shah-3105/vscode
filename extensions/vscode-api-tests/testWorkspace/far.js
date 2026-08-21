const logger = require('../../microsoft-authentication/src/logger');
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

function farboo() {
	logger.debug('>>> Entering farboo()');
	logger.debug('<<< Exiting farboo()');
	return 42;
}