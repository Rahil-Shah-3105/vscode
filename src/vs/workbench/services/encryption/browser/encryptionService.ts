consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IEncryptionService, KnownStorageProvider } from '../../../../platform/encryption/common/encryptionService.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';

export class EncryptionService implements IEncryptionService {

	declare readonly _serviceBrand: undefined;

	encrypt(value: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering encrypt(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting encrypt(value=${value})`);
		return Promise.resolve(value);
	}

	decrypt(value: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering decrypt(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting decrypt(value=${value})`);
		return Promise.resolve(value);
	}

	isEncryptionAvailable(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering isEncryptionAvailable()');
		consoleObservableLogger.debug('<<< Exiting isEncryptionAvailable()');
		return Promise.resolve(false);
	}

	getKeyStorageProvider(): Promise<KnownStorageProvider> {
		consoleObservableLogger.debug('>>> Entering getKeyStorageProvider()');
		consoleObservableLogger.debug('<<< Exiting getKeyStorageProvider()');
		return Promise.resolve(KnownStorageProvider.basicText);
	}

	setUsePlainTextEncryption(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering setUsePlainTextEncryption()');
		consoleObservableLogger.debug('<<< Exiting setUsePlainTextEncryption()');
		return Promise.resolve(undefined);
	}
}

registerSingleton(IEncryptionService, EncryptionService, InstantiationType.Delayed);
