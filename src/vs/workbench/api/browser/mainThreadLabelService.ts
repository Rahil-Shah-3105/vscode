consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { ILabelService, ResourceLabelFormatter } from '../../../platform/label/common/label.js';
import { MainContext, MainThreadLabelServiceShape } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';

@extHostNamedCustomer(MainContext.MainThreadLabelService)
export class MainThreadLabelService extends Disposable implements MainThreadLabelServiceShape {

	private readonly _resourceLabelFormatters = this._register(new DisposableMap<number>());

	constructor(
		_: IExtHostContext,
		@ILabelService private readonly _labelService: ILabelService
	) {
		super();
	}

	$registerResourceLabelFormatter(handle: number, formatter: ResourceLabelFormatter): void {
		consoleObservableLogger.debug(`>>> Entering $registerResourceLabelFormatter(handle=${handle},formatter=${formatter})`);
		// Dynamicily registered formatters should have priority over those contributed via package.json
		formatter.priority = true;
		consoleObservableLogger.debug(`$registerResourceLabelFormatter(handle=${handle},formatter=${formatter}): formatter.priority → ${formatter.priority}`);
		const disposable = this._labelService.registerCachedFormatter(formatter);
		consoleObservableLogger.debug(`$registerResourceLabelFormatter(handle=${handle},formatter=${formatter}): disposable → ${disposable}`);
		this._resourceLabelFormatters.set(handle, disposable);
		consoleObservableLogger.debug(`<<< Exiting $registerResourceLabelFormatter(handle=${handle},formatter=${formatter})`);
	}

	$unregisterResourceLabelFormatter(handle: number): void {
		consoleObservableLogger.debug(`>>> Entering $unregisterResourceLabelFormatter(handle=${handle})`);
		this._resourceLabelFormatters.deleteAndDispose(handle);
		consoleObservableLogger.debug(`<<< Exiting $unregisterResourceLabelFormatter(handle=${handle})`);
	}
}
