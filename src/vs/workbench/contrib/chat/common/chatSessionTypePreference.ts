consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

export const CHAT_USER_SELECTED_SESSION_TYPE_STORAGE_KEY = 'chat.userSelectedSessionType';

export function getRememberedSessionType(storageService: IStorageService): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getRememberedSessionType(storageService=${storageService})`);
	consoleObservableLogger.debug(`<<< Exiting getRememberedSessionType(storageService=${storageService})`);
	return storageService.get(CHAT_USER_SELECTED_SESSION_TYPE_STORAGE_KEY, StorageScope.PROFILE);
}

export function storeUserSelectedSessionType(storageService: IStorageService, sessionType: string): void {
	consoleObservableLogger.debug(`>>> Entering storeUserSelectedSessionType(storageService=${storageService},sessionType=${sessionType})`);
	storageService.store(CHAT_USER_SELECTED_SESSION_TYPE_STORAGE_KEY, sessionType, StorageScope.PROFILE, StorageTarget.MACHINE);
	consoleObservableLogger.debug(`<<< Exiting storeUserSelectedSessionType(storageService=${storageService},sessionType=${sessionType})`);
}

export function clearUserSelectedSessionType(storageService: IStorageService): void {
	consoleObservableLogger.debug(`>>> Entering clearUserSelectedSessionType(storageService=${storageService})`);
	storageService.remove(CHAT_USER_SELECTED_SESSION_TYPE_STORAGE_KEY, StorageScope.PROFILE);
	consoleObservableLogger.debug(`<<< Exiting clearUserSelectedSessionType(storageService=${storageService})`);
}
