consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';

export class TextModelPart extends Disposable {
	private _isDisposed = false;

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._isDisposed = true;
		consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
	}
	protected assertNotDisposed(): void {
		if (this._isDisposed) {
			consoleObservableLogger.debug('>>> Entering assertNotDisposed()');
			consoleObservableLogger.debug('<<< Exiting assertNotDisposed()');
			throw new Error('TextModelPart is disposed!');
		}
	}
}
