/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtHostTestItemEvent, InvalidTestItemError } from '../../contrib/testing/common/testItemCollection.js';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();

export interface IExtHostTestItemApi {
	controllerId: string;
	parent?: vscode.TestItem;
	listener?: (evt: ExtHostTestItemEvent) => void;
}

const eventPrivateApis = new WeakMap<vscode.TestItem, IExtHostTestItemApi>();

export const createPrivateApiFor = (impl: vscode.TestItem, controllerId: string) => {
	consoleObservableLogger.debug(`>>> Entering createPrivateApiFor(impl=${impl},controllerId=${controllerId})`);
	const api: IExtHostTestItemApi = { controllerId };
	eventPrivateApis.set(impl, api);
	consoleObservableLogger.debug(`<<< Exiting createPrivateApiFor(impl=${impl},controllerId=${controllerId})`);
	return api;
};

/**
 * Gets the private API for a test item implementation. This implementation
 * is a managed object, but we keep a weakmap to avoid exposing any of the
 * internals to extensions.
 */
export const getPrivateApiFor = (impl: vscode.TestItem) => {
	consoleObservableLogger.debug(`>>> Entering getPrivateApiFor(impl=${impl})`);
	const api = eventPrivateApis.get(impl);
	if (!api) {
		consoleObservableLogger.debug(`getPrivateApiFor(impl=${impl}): api → ${api}`);
	consoleObservableLogger.debug(`<<< Exiting getPrivateApiFor(impl=${impl})`);
		throw new InvalidTestItemError(impl?.id || '<unknown>');
	}

	return api;
};
