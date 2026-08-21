consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../base/common/lifecycle.js';
import { AccessibleViewType, AccessibleContentProvider, ExtensionContentProvider } from './accessibleView.js';
import { ContextKeyExpression } from '../../contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../instantiation/common/instantiation.js';

export interface IAccessibleViewImplementation {
	type: AccessibleViewType;
	priority: number;
	name: string;
	/**
	 * @returns the provider or undefined if the view should not be shown
	 */
	getProvider: (accessor: ServicesAccessor) => AccessibleContentProvider | ExtensionContentProvider | undefined;
	when?: ContextKeyExpression | undefined;
}

export const AccessibleViewRegistry = new class AccessibleViewRegistry {
	_implementations: IAccessibleViewImplementation[] = [];

	register(implementation: IAccessibleViewImplementation): IDisposable {
		this._implementations.push(implementation);
		return {
			dispose: () => {
				consoleObservableLogger.debug(`>>> Entering register(implementation=${implementation})`);
				const idx = this._implementations.indexOf(implementation);
				if (idx !== -1) {
					consoleObservableLogger.debug(`register(implementation=${implementation}): idx → ${idx}`);
					this._implementations.splice(idx, 1);
				consoleObservableLogger.debug(`<<< Exiting register(implementation=${implementation})`);
				}
			}
		};
	}

	getImplementations(): IAccessibleViewImplementation[] {
		consoleObservableLogger.debug('>>> Entering getImplementations()');
		consoleObservableLogger.debug('<<< Exiting getImplementations()');
		return this._implementations;
	}
};

