consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Queue } from '../../../../base/common/async.js';
import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IAuthenticationService } from '../common/authentication.js';

export interface IAccountUsage {
	extensionId: string;
	extensionName: string;
	lastUsed: number;
	scopes?: string[];
}

export const IAuthenticationUsageService = createDecorator<IAuthenticationUsageService>('IAuthenticationUsageService');
export interface IAuthenticationUsageService {
	readonly _serviceBrand: undefined;
	/**
	 * Initializes the cache of extensions that use authentication. Ideally used in a contribution that can be run eventually after the workspace is loaded.
	 */
	initializeExtensionUsageCache(): Promise<void>;
	/**
	 * Checks if an extension uses authentication
	 * @param extensionId The id of the extension to check
	 */
	extensionUsesAuth(extensionId: string): Promise<boolean>;
	/**
	 * Reads the usages for an account
	 * @param providerId The id of the authentication provider to get usages for
	 * @param accountName The name of the account to get usages for
	 */
	readAccountUsages(providerId: string, accountName: string,): IAccountUsage[];
	/**
	 *
	 * @param providerId The id of the authentication provider to get usages for
	 * @param accountName The name of the account to get usages for
	 */
	removeAccountUsage(providerId: string, accountName: string): void;
	/**
	 * Adds a usage for an account
	 * @param providerId The id of the authentication provider to get usages for
	 * @param accountName The name of the account to get usages for
	 * @param extensionId The id of the extension to add a usage for
	 * @param extensionName The name of the extension to add a usage for
	 */
	addAccountUsage(providerId: string, accountName: string, scopes: ReadonlyArray<string> | undefined, extensionId: string, extensionName: string): void;
}

export class AuthenticationUsageService extends Disposable implements IAuthenticationUsageService {
	_serviceBrand: undefined;

	private _queue = this._register(new Queue());
	private _extensionsUsingAuth = new Set<string>();

	private _disposed = false;

	constructor(
		@IStorageService private readonly _storageService: IStorageService,
		@IAuthenticationService private readonly _authenticationService: IAuthenticationService,
		@ILogService private readonly _logService: ILogService,
		@IProductService productService: IProductService,
	) {
		super();
		this._register(toDisposable(() => this._disposed = true));
		// If an extension is listed in `trustedExtensionAuthAccess` we should consider it as using auth
		const trustedExtensionAuthAccess = productService.trustedExtensionAuthAccess;
		if (Array.isArray(trustedExtensionAuthAccess)) {
			consoleObservableLogger.debug(`constructor(_storageService=${_storageService},_authenticationService=${_authenticationService},_logService=${_logService},productService=${productService}): trustedExtensionAuthAccess → ${trustedExtensionAuthAccess}`);
			for (const extensionId of trustedExtensionAuthAccess) {
				this._extensionsUsingAuth.add(extensionId);
			}
		} else if (trustedExtensionAuthAccess) {
			for (const extensions of Object.values(trustedExtensionAuthAccess)) {
				for (const extensionId of extensions) {
					this._extensionsUsingAuth.add(extensionId);
				}
			}
		}

		this._register(this._authenticationService.onDidRegisterAuthenticationProvider(
			provider => this._queue.queue(
				() => this._addExtensionsToCache(provider.id)
			)
		));
	}

	async initializeExtensionUsageCache(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering initializeExtensionUsageCache()');
		await this._queue.queue(() => Promise.all(this._authenticationService.getProviderIds().map(providerId => this._addExtensionsToCache(providerId))));
		consoleObservableLogger.debug('<<< Exiting initializeExtensionUsageCache()');
	}

	async extensionUsesAuth(extensionId: string): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering extensionUsesAuth(extensionId=${extensionId})`);
		await this._queue.whenIdle();
		consoleObservableLogger.debug(`<<< Exiting extensionUsesAuth(extensionId=${extensionId})`);
		return this._extensionsUsingAuth.has(extensionId);
	}

	readAccountUsages(providerId: string, accountName: string): IAccountUsage[] {
		const accountKey = `${providerId}-${accountName}-usages`;
		const storedUsages = this._storageService.get(accountKey, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`readAccountUsages(providerId=${providerId},accountName=${accountName}): storedUsages → ${storedUsages}`);
		let usages: IAccountUsage[] = [];
		if (storedUsages) {
			consoleObservableLogger.debug(`>>> Entering readAccountUsages(providerId=${providerId},accountName=${accountName})`); const _start = Date.now();
			try {
				usages = JSON.parse(storedUsages);
			} catch (e) {
				consoleObservableLogger.error(`Exception in readAccountUsages(providerId=${providerId},accountName=${accountName}): ${(e as Error).message}`, e);
				// ignore
			consoleObservableLogger.debug(`<<< Exiting readAccountUsages(providerId=${providerId},accountName=${accountName})`);
			}
		}

		consoleObservableLogger.info(`readAccountUsages(providerId=${providerId}, accountName=${accountName}): API call took ${Date.now() - _start} ms`);
		return usages;
	}

	removeAccountUsage(providerId: string, accountName: string): void {
		consoleObservableLogger.debug(`>>> Entering removeAccountUsage(providerId=${providerId},accountName=${accountName})`);
		const accountKey = `${providerId}-${accountName}-usages`;
		this._storageService.remove(accountKey, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`<<< Exiting removeAccountUsage(providerId=${providerId},accountName=${accountName})`);
	}

	addAccountUsage(providerId: string, accountName: string, scopes: string[] | undefined, extensionId: string, extensionName: string): void {
		const accountKey = `${providerId}-${accountName}-usages`;
		const usages = this.readAccountUsages(providerId, accountName);
		consoleObservableLogger.debug(`addAccountUsage(providerId=${providerId},accountName=${accountName},scopes=${scopes},extensionId=${extensionId},extensionName=${extensionName}): usages → ${usages}`);

		const existingUsageIndex = usages.findIndex(usage => usage.extensionId === extensionId);
		consoleObservableLogger.debug(`addAccountUsage(providerId=${providerId},accountName=${accountName},scopes=${scopes},extensionId=${extensionId},extensionName=${extensionName}): existingUsageIndex → ${existingUsageIndex}`);
		if (existingUsageIndex > -1) {
			consoleObservableLogger.debug(`>>> Entering addAccountUsage(providerId=${providerId},accountName=${accountName},scopes=${scopes},extensionId=${extensionId},extensionName=${extensionName})`);
			usages.splice(existingUsageIndex, 1, {
				extensionId,
				extensionName,
				scopes,
				lastUsed: Date.now()
			});
		} else {
			usages.push({
				extensionId,
				extensionName,
				scopes,
				lastUsed: Date.now()
			});
		}

		this._storageService.store(accountKey, JSON.stringify(usages), StorageScope.APPLICATION, StorageTarget.MACHINE);
		this._extensionsUsingAuth.add(extensionId);
	}

	private async _addExtensionsToCache(providerId: string) {
		consoleObservableLogger.debug(`>>> Entering _addExtensionsToCache(providerId=${providerId})`);
		if (this._disposed) {
			return;
		}
		try {
			const accounts = await this._authenticationService.getAccounts(providerId);
			consoleObservableLogger.debug(`_addExtensionsToCache(providerId=${providerId}): accounts → ${accounts}`);
			for (const account of accounts) {
				const usage = this.readAccountUsages(providerId, account.label);
				consoleObservableLogger.debug(`_addExtensionsToCache(providerId=${providerId}): usage → ${usage}`);
				for (const u of usage) {
					this._extensionsUsingAuth.add(u.extensionId);
				}
			}
		} catch (e) {
			consoleObservableLogger.error(`Exception in _addExtensionsToCache(providerId=${providerId}): ${(e as Error).message}`, e);
			this._logService.error(e);
		}
		consoleObservableLogger.debug(`<<< Exiting _addExtensionsToCache(providerId=${providerId})`);
	}
}

registerSingleton(IAuthenticationUsageService, AuthenticationUsageService, InstantiationType.Delayed);
