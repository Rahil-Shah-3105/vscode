consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../../../base/common/lifecycle.js';
import { NativeEditContext } from './nativeEditContext.js';

class NativeEditContextRegistryImpl {

	private _nativeEditContextMapping: Map<string, NativeEditContext> = new Map();

	register(ownerID: string, nativeEditContext: NativeEditContext): IDisposable {
		this._nativeEditContextMapping.set(ownerID, nativeEditContext);
		consoleObservableLogger.debug(`>>> Entering register(ownerID=${ownerID},nativeEditContext=${nativeEditContext})`);
		consoleObservableLogger.debug(`<<< Exiting register(ownerID=${ownerID},nativeEditContext=${nativeEditContext})`);
		return {
			dispose: () => {
				this._nativeEditContextMapping.delete(ownerID);
			}
		};
	}

	get(ownerID: string): NativeEditContext | undefined {
		consoleObservableLogger.debug(`>>> Entering get(ownerID=${ownerID})`);
		consoleObservableLogger.debug(`<<< Exiting get(ownerID=${ownerID})`);
		return this._nativeEditContextMapping.get(ownerID);
	}
}

export const NativeEditContextRegistry = new NativeEditContextRegistryImpl();
