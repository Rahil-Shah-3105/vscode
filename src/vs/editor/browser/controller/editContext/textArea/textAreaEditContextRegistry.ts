consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../../../base/common/lifecycle.js';
import { TextAreaEditContext } from './textAreaEditContext.js';

class TextAreaEditContextRegistryImpl {

	private _textAreaEditContextMapping: Map<string, TextAreaEditContext> = new Map();

	register(ownerID: string, textAreaEditContext: TextAreaEditContext): IDisposable {
		this._textAreaEditContextMapping.set(ownerID, textAreaEditContext);
		consoleObservableLogger.debug(`>>> Entering register(ownerID=${ownerID},textAreaEditContext=${textAreaEditContext})`);
		consoleObservableLogger.debug(`<<< Exiting register(ownerID=${ownerID},textAreaEditContext=${textAreaEditContext})`);
		return {
			dispose: () => {
				this._textAreaEditContextMapping.delete(ownerID);
			}
		};
	}

	get(ownerID: string): TextAreaEditContext | undefined {
		consoleObservableLogger.debug(`>>> Entering get(ownerID=${ownerID})`);
		consoleObservableLogger.debug(`<<< Exiting get(ownerID=${ownerID})`);
		return this._textAreaEditContextMapping.get(ownerID);
	}
}

export const TextAreaEditContextRegistry = new TextAreaEditContextRegistryImpl();
