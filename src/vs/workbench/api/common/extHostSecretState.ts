consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtHostSecretStateShape, MainContext, MainThreadSecretStateShape } from './extHost.protocol.js';
import { Emitter } from '../../../base/common/event.js';
import { IExtHostRpcService } from './extHostRpcService.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';

export class ExtHostSecretState implements ExtHostSecretStateShape {
	private _proxy: MainThreadSecretStateShape;
	private _onDidChangePassword = new Emitter<{ extensionId: string; key: string }>();
	readonly onDidChangePassword = this._onDidChangePassword.event;

	constructor(mainContext: IExtHostRpcService) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext})`);
		this._proxy = mainContext.getProxy(MainContext.MainThreadSecretState);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext})`);
	}

	async $onDidChangePassword(e: { extensionId: string; key: string }): Promise<void> {
		this._onDidChangePassword.fire(e);
	}

	get(extensionId: string, key: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering get(extensionId=${extensionId},key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting get(extensionId=${extensionId},key=${key})`);
		return this._proxy.$getPassword(extensionId, key);
	}

	store(extensionId: string, key: string, value: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering store(extensionId=${extensionId},key=${key},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting store(extensionId=${extensionId},key=${key},value=${value})`);
		return this._proxy.$setPassword(extensionId, key, value);
	}

	delete(extensionId: string, key: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(extensionId=${extensionId},key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting delete(extensionId=${extensionId},key=${key})`);
		return this._proxy.$deletePassword(extensionId, key);
	}

	keys(extensionId: string): Promise<string[]> {
		consoleObservableLogger.debug(`>>> Entering keys(extensionId=${extensionId})`);
		consoleObservableLogger.debug(`<<< Exiting keys(extensionId=${extensionId})`);
		return this._proxy.$getKeys(extensionId);
	}
}

export interface IExtHostSecretState extends ExtHostSecretState { }
export const IExtHostSecretState = createDecorator<IExtHostSecretState>('IExtHostSecretState');
