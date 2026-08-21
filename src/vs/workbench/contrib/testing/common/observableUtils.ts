consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../../base/common/lifecycle.js';
import { IObservableWithChange, IObserver } from '../../../../base/common/observable.js';

export function onObservableChange<T>(observable: IObservableWithChange<unknown, T>, callback: (value: T) => void): IDisposable {
	const o: IObserver = {
		beginUpdate() { },
		endUpdate() { },
		handlePossibleChange(observable) {
			consoleObservableLogger.debug(`>>> Entering handlePossibleChange(observable=${observable})`);
			observable.reportChanges();
			consoleObservableLogger.debug(`<<< Exiting handlePossibleChange(observable=${observable})`);
		},
		handleChange<T2, TChange>(_observable: IObservableWithChange<T2, TChange>, change: TChange) {
			callback(change as unknown as T);
		}
	};

	observable.addObserver(o);
	return {
		dispose() {
			consoleObservableLogger.debug('>>> Entering dispose()');
			observable.removeObserver(o);
			consoleObservableLogger.debug('<<< Exiting dispose()');
		}
	};
}
