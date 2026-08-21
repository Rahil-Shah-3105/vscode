const logger = require('../../microsoft-authentication/src/logger');
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

let y = 0;
let z = 1;
hello();

function hello() {
	logger.debug('>>> Entering hello()');
	console.log('hello');
	logger.debug('<<< Exiting hello()');
}
