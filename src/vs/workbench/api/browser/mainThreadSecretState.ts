consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { ExtHostContext, ExtHostSecretStateShape, MainContext, MainThreadSecretStateShape } from '../common/extHost.protocol.js';
import { ILogService } from '../../../platform/log/common/log.js';
import { SequencerByKey } from '../../../base/common/async.js';
import { ISecretStorageService } from '../../../platform/secrets/common/secrets.js';
import { IBrowserWorkbenchEnvironmentService } from '../../services/environment/browser/environmentService.js';

@extHostNamedCustomer(MainContext.MainThreadSecretState)
export class MainThreadSecretState extends Disposable implements MainThreadSecretStateShape {
	private readonly _proxy: ExtHostSecretStateShape;

	private readonly _sequencer = new SequencerByKey<string>();

	constructor(
		extHostContext: IExtHostContext,
		@ISecretStorageService private readonly secretStorageService: ISecretStorageService,
		@ILogService private readonly logService: ILogService,
		@IBrowserWorkbenchEnvironmentService environmentService: IBrowserWorkbenchEnvironmentService
	) {
		super();

		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostSecretState);

		this._register(this.secretStorageService.onDidChangeSecret((e: string) => {
			const parsedKey = this.parseKey(e);
			if (parsedKey) {
				this._proxy.$onDidChangePassword(parsedKey);
			}
		}));
	}

	$getPassword(extensionId: string, key: string): Promise<string | undefined> {
		this.logService.trace(`[mainThreadSecretState] Getting password for ${extensionId} extension: `, key);
		return this._sequencer.queue(extensionId, () => this.doGetPassword(extensionId, key));
	}

	private async doGetPassword(extensionId: string, key: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering doGetPassword(extensionId=${extensionId},key=${key})`); const _start = Date.now();
		consoleObservableLogger.info(`doGetPassword(extensionId=${extensionId}, key=${key}): API call took ${Date.now() - _start} ms`);
		const fullKey = this.getKey(extensionId, key);
		consoleObservableLogger.debug(`doGetPassword(extensionId=${extensionId},key=${key}): fullKey → ${fullKey}`);
		const password = await this.secretStorageService.get(fullKey);
		this.logService.trace(`[mainThreadSecretState] ${password ? 'P' : 'No p'}assword found for: `, extensionId, key);
		consoleObservableLogger.debug(`<<< Exiting doGetPassword(extensionId=${extensionId},key=${key})`);
		return password;
	}

	$setPassword(extensionId: string, key: string, value: string): Promise<void> {
		this.logService.trace(`[mainThreadSecretState] Setting password for ${extensionId} extension: `, key);
		return this._sequencer.queue(extensionId, () => this.doSetPassword(extensionId, key, value));
	}

	private async doSetPassword(extensionId: string, key: string, value: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering doSetPassword(extensionId=${extensionId},key=${key},value=${value})`);
		const fullKey = this.getKey(extensionId, key);
		consoleObservableLogger.debug(`doSetPassword(extensionId=${extensionId},key=${key},value=${value}): fullKey → ${fullKey}`);
		await this.secretStorageService.set(fullKey, value);
		this.logService.trace('[mainThreadSecretState] Password set for: ', extensionId, key);
		consoleObservableLogger.debug(`<<< Exiting doSetPassword(extensionId=${extensionId},key=${key},value=${value})`);
	}

	$deletePassword(extensionId: string, key: string): Promise<void> {
		this.logService.trace(`[mainThreadSecretState] Deleting password for ${extensionId} extension: `, key);
		return this._sequencer.queue(extensionId, () => this.doDeletePassword(extensionId, key));
	}

	private async doDeletePassword(extensionId: string, key: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering doDeletePassword(extensionId=${extensionId},key=${key})`); const _start = Date.now();
		const fullKey = this.getKey(extensionId, key);
		consoleObservableLogger.debug(`doDeletePassword(extensionId=${extensionId},key=${key}): fullKey → ${fullKey}`);
		await this.secretStorageService.delete(fullKey);
		this.logService.trace('[mainThreadSecretState] Password deleted for: ', extensionId, key);
		consoleObservableLogger.info(`doDeletePassword(extensionId=${extensionId}, key=${key}): API call took ${Date.now() - _start} ms`);
	}

	$getKeys(extensionId: string): Promise<string[]> {
		consoleObservableLogger.debug(`>>> Entering $getKeys(extensionId=${extensionId})`);
		this.logService.trace(`[mainThreadSecretState] Getting keys for ${extensionId} extension: `);
		consoleObservableLogger.debug(`<<< Exiting $getKeys(extensionId=${extensionId})`);
		return this._sequencer.queue(extensionId, () => this.doGetKeys(extensionId));
	}

	private async doGetKeys(extensionId: string): Promise<string[]> {
		if (!this.secretStorageService.keys) {
			consoleObservableLogger.debug(`>>> Entering doGetKeys(extensionId=${extensionId})`);
			consoleObservableLogger.debug(`<<< Exiting doGetKeys(extensionId=${extensionId})`);
			throw new Error('Secret storage service does not support keys() method');
		}
		const allKeys = await this.secretStorageService.keys();
		consoleObservableLogger.debug(`doGetKeys(extensionId=${extensionId}): allKeys → ${allKeys}`);
		const keys = allKeys
			.map(key => this.parseKey(key))
			.filter((parsedKey): parsedKey is { extensionId: string; key: string } => parsedKey !== undefined && parsedKey.extensionId === extensionId)
			.map(({ key }) => key); // Return only my keys
		this.logService.trace(`[mainThreadSecretState] Got ${keys.length}key(s) for: `, extensionId);
		return keys;
	}

	private getKey(extensionId: string, key: string): string {
		consoleObservableLogger.debug(`>>> Entering getKey(extensionId=${extensionId},key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting getKey(extensionId=${extensionId},key=${key})`);
		return JSON.stringify({ extensionId, key });
	}

	private parseKey(key: string): { extensionId: string; key: string } | undefined {
		consoleObservableLogger.debug(`>>> Entering parseKey(key=${key})`);
		try {
			return JSON.parse(key);
		} catch {
			consoleObservableLogger.error(`Exception in parseKey(key=${key}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting parseKey(key=${key})`);
			return undefined;
		}
	}
}
