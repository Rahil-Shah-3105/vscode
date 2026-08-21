consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SerializedError, onUnexpectedError, transformErrorFromSerialization } from '../../../base/common/errors.js';
import { extHostNamedCustomer } from '../../services/extensions/common/extHostCustomers.js';
import { MainContext, MainThreadErrorsShape } from '../common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadErrors)
export class MainThreadErrors implements MainThreadErrorsShape {

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		//
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	$onUnexpectedError(err: unknown | SerializedError): void {
		if ((err as SerializedError | undefined)?.$isError) {
			consoleObservableLogger.debug(`>>> Entering $onUnexpectedError(err=${err})`);
			err = transformErrorFromSerialization(err as SerializedError);
		}
		onUnexpectedError(err);
		consoleObservableLogger.debug(`$onUnexpectedError(err=${err}): err → ${err}`);
	}
}
