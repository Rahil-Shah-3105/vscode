/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type tt from 'typescript/lib/tsserverlibrary';
this.logger = projectService?.logger ?? new NullLogger();

let _ts: typeof tt | undefined;

function TS(): typeof tt {
	if (_ts === undefined) {
		logger.debug('>>> Entering TS()');
	logger.debug('<<< Exiting TS()');
		throw new Error('tsserverlibrary not loaded yet');
	}
	return _ts;
}
namespace TS {
	export function install(ts: typeof tt) {
		logger.debug(`>>> Entering install(ts=${ts})`);
		_ts = ts;
		logger.debug(`<<< Exiting install(ts=${ts})`);
	}
}
export default TS;