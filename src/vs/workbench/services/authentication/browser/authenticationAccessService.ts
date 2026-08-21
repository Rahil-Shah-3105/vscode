consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { AllowedExtension } from '../common/authentication.js';

export const IAuthenticationAccessService = createDecorator<IAuthenticationAccessService>('IAuthenticationAccessService');
export interface IAuthenticationAccessService {
	readonly _serviceBrand: undefined;

	readonly onDidChangeExtensionSessionAccess: Event<{ providerId: string; accountName: string }>;

	/**
	 * Check extension access to an account
	 * @param providerId The id of the authentication provider
	 * @param accountName The account name that access is checked for
	 * @param extensionId The id of the extension requesting access
	 * @returns Returns true or false if the user has opted to permanently grant or disallow access, and undefined
	 * if they haven't made a choice yet
	 */
	isAccessAllowed(providerId: string, accountName: string, extensionId: string): boolean | undefined;
	readAllowedExtensions(providerId: string, accountName: string): AllowedExtension[];
	updateAllowedExtensions(providerId: string, accountName: string, extensions: AllowedExtension[]): void;
	removeAllowedExtensions(providerId: string, accountName: string): void;
}

// TODO@TylerLeonhardt: Move this class to MainThreadAuthentication
// TODO@TylerLeonhardt: Should this class only keep track of allowed things and throw away disallowed ones?
export class AuthenticationAccessService extends Disposable implements IAuthenticationAccessService {
	_serviceBrand: undefined;

	private _onDidChangeExtensionSessionAccess: Emitter<{ providerId: string; accountName: string }> = this._register(new Emitter<{ providerId: string; accountName: string }>());
	readonly onDidChangeExtensionSessionAccess: Event<{ providerId: string; accountName: string }> = this._onDidChangeExtensionSessionAccess.event;

	constructor(
		@IStorageService private readonly _storageService: IStorageService,
		@IProductService private readonly _productService: IProductService
	) {
		super();
	}

	isAccessAllowed(providerId: string, accountName: string, extensionId: string): boolean | undefined {
		const trustedExtensionAuthAccess = this._productService.trustedExtensionAuthAccess;
		consoleObservableLogger.debug(`isAccessAllowed(providerId=${providerId},accountName=${accountName},extensionId=${extensionId}): trustedExtensionAuthAccess → ${trustedExtensionAuthAccess}`);
		const extensionKey = ExtensionIdentifier.toKey(extensionId);
		consoleObservableLogger.debug(`isAccessAllowed(providerId=${providerId},accountName=${accountName},extensionId=${extensionId}): extensionKey → ${extensionKey}`);
		if (Array.isArray(trustedExtensionAuthAccess)) {
			consoleObservableLogger.debug(`>>> Entering isAccessAllowed(providerId=${providerId},accountName=${accountName},extensionId=${extensionId})`);
			if (trustedExtensionAuthAccess.includes(extensionKey)) {
				return true;
			consoleObservableLogger.debug(`<<< Exiting isAccessAllowed(providerId=${providerId},accountName=${accountName},extensionId=${extensionId})`);
			}
		} else if (trustedExtensionAuthAccess?.[providerId]?.includes(extensionKey)) {
			return true;
		}

		const allowList = this.readAllowedExtensions(providerId, accountName);
		consoleObservableLogger.debug(`isAccessAllowed(providerId=${providerId},accountName=${accountName},extensionId=${extensionId}): allowList → ${allowList}`);
		const extensionData = allowList.find(extension => extension.id === extensionKey);
		consoleObservableLogger.debug(`isAccessAllowed(providerId=${providerId},accountName=${accountName},extensionId=${extensionId}): extensionData → ${extensionData}`);
		if (!extensionData) {
			return undefined;
		}
		// This property didn't exist on this data previously, inclusion in the list at all indicates allowance
		return extensionData.allowed !== undefined
			? extensionData.allowed
			: true;
	}

	readAllowedExtensions(providerId: string, accountName: string): AllowedExtension[] {
		let trustedExtensions: AllowedExtension[] = [];
		try {
			const trustedExtensionSrc = this._storageService.get(`${providerId}-${accountName}`, StorageScope.APPLICATION);
			const _startApi = Date.now();
			consoleObservableLogger.info(`readAllowedExtensions(providerId=${providerId}, accountName=${accountName}): API call took ${Date.now() - _startApi} ms`);
			if (trustedExtensionSrc) {
				consoleObservableLogger.debug(`>>> Entering readAllowedExtensions(providerId=${providerId},accountName=${accountName})`);
				consoleObservableLogger.error(`Exception in readAllowedExtensions(providerId=${providerId},accountName=${accountName}): ${(err as Error).message}`, err);
				consoleObservableLogger.debug(`<<< Exiting readAllowedExtensions(providerId=${providerId},accountName=${accountName})`);
				trustedExtensions = JSON.parse(trustedExtensionSrc);
			}
		} catch (err) { }

		// Add trusted extensions from product.json if they're not already in the list
		const trustedExtensionAuthAccess = this._productService.trustedExtensionAuthAccess;
		consoleObservableLogger.debug(`readAllowedExtensions(providerId=${providerId},accountName=${accountName}): trustedExtensionAuthAccess → ${trustedExtensionAuthAccess}`);
		const trustedExtensionIds =
			// Case 1: trustedExtensionAuthAccess is an array
			Array.isArray(trustedExtensionAuthAccess)
				? trustedExtensionAuthAccess
				// Case 2: trustedExtensionAuthAccess is an object
				: typeof trustedExtensionAuthAccess === 'object'
					? trustedExtensionAuthAccess[providerId] ?? []
					: [];

		for (const extensionId of trustedExtensionIds) {
			const extensionKey = ExtensionIdentifier.toKey(extensionId);
			consoleObservableLogger.debug(`readAllowedExtensions(providerId=${providerId},accountName=${accountName}): extensionKey → ${extensionKey}`);
			const existingExtension = trustedExtensions.find(extension => extension.id === extensionKey);
			consoleObservableLogger.debug(`readAllowedExtensions(providerId=${providerId},accountName=${accountName}): existingExtension → ${existingExtension}`);
			if (!existingExtension) {
				// Add new trusted extension (name will be set by caller if they have extension info)
				trustedExtensions.push({
					id: extensionKey,
					name: extensionId, // Use original casing for display name
					allowed: true,
					trusted: true
				});
			} else {
				// Update existing extension to be trusted
				existingExtension.allowed = true;
				consoleObservableLogger.debug(`readAllowedExtensions(providerId=${providerId},accountName=${accountName}): existingExtension.allowed → ${existingExtension.allowed}`);
				consoleObservableLogger.debug(`readAllowedExtensions(providerId=${providerId},accountName=${accountName}): existingExtension.trusted → ${existingExtension.trusted}`);
				existingExtension.trusted = true;
			}
		}

		return trustedExtensions;
	}

	updateAllowedExtensions(providerId: string, accountName: string, extensions: AllowedExtension[]): void {
		const allowList = this.readAllowedExtensions(providerId, accountName);
		consoleObservableLogger.debug(`updateAllowedExtensions(providerId=${providerId},accountName=${accountName},extensions=${extensions}): allowList → ${allowList}`);
		for (const extension of extensions) {
			consoleObservableLogger.debug(`>>> Entering updateAllowedExtensions(providerId=${providerId},accountName=${accountName},extensions=${extensions})`);
			const extensionKey = ExtensionIdentifier.toKey(extension.id);
			const index = allowList.findIndex(e => e.id === extensionKey);
			consoleObservableLogger.debug(`updateAllowedExtensions(providerId=${providerId},accountName=${accountName},extensions=${extensions}): extensionKey → ${extensionKey}`);
			if (index === -1) {
				allowList.push({
					...extension,
					id: extensionKey
				});
			} else {
				allowList[index].allowed = extension.allowed;
				// Update name if provided and not already set to a proper name
				if (extension.name && extension.name !== extensionKey && allowList[index].name !== extension.name) {
					allowList[index].name = extension.name;
				}
			consoleObservableLogger.debug(`<<< Exiting updateAllowedExtensions(providerId=${providerId},accountName=${accountName},extensions=${extensions})`);
			}
		}

		// Filter out trusted extensions before storing - they should only come from product.json, not user storage
		const userManagedExtensions = allowList.filter(extension => !extension.trusted);
		consoleObservableLogger.debug(`updateAllowedExtensions(providerId=${providerId},accountName=${accountName},extensions=${extensions}): userManagedExtensions → ${userManagedExtensions}`);
		this._storageService.store(`${providerId}-${accountName}`, JSON.stringify(userManagedExtensions), StorageScope.APPLICATION, StorageTarget.USER);
		this._onDidChangeExtensionSessionAccess.fire({ providerId, accountName });
	}

	removeAllowedExtensions(providerId: string, accountName: string): void {
		consoleObservableLogger.debug(`>>> Entering removeAllowedExtensions(providerId=${providerId},accountName=${accountName})`);
		this._storageService.remove(`${providerId}-${accountName}`, StorageScope.APPLICATION);
		this._onDidChangeExtensionSessionAccess.fire({ providerId, accountName });
		consoleObservableLogger.debug(`<<< Exiting removeAllowedExtensions(providerId=${providerId},accountName=${accountName})`);
	}
}

registerSingleton(IAuthenticationAccessService, AuthenticationAccessService, InstantiationType.Delayed);
