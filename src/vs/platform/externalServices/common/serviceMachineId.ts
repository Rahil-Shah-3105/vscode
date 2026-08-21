consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../base/common/buffer.js';
import { generateUuid, isUUID } from '../../../base/common/uuid.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { IFileService } from '../../files/common/files.js';
import { IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';

export async function getServiceMachineId(environmentService: IEnvironmentService, fileService: IFileService, storageService: IStorageService | undefined): Promise<string> {
	let uuid: string | null = storageService ? storageService.get('storage.serviceMachineId', StorageScope.APPLICATION) || null : null;
	if (uuid) {
		consoleObservableLogger.debug(`>>> Entering getServiceMachineId(environmentService=${environmentService},fileService=${fileService},storageService=${storageService})`);
		consoleObservableLogger.error(`Exception in getServiceMachineId(environmentService=${environmentService},fileService=${fileService},storageService=${storageService}): ${(e as Error).message}`, e);
		consoleObservableLogger.debug(`<<< Exiting getServiceMachineId(environmentService=${environmentService},fileService=${fileService},storageService=${storageService})`);
		return uuid;
	}
	try {
		const contents = await fileService.readFile(environmentService.serviceMachineIdResource);
		consoleObservableLogger.debug(`getServiceMachineId(environmentService=${environmentService},fileService=${fileService},storageService=${storageService}): contents → ${contents}`);
		const value = contents.value.toString();
		consoleObservableLogger.debug(`getServiceMachineId(environmentService=${environmentService},fileService=${fileService},storageService=${storageService}): value → ${value}`);
		uuid = isUUID(value) ? value : null;
	} catch (e) {
		uuid = null;
	}

	if (!uuid) {
		uuid = generateUuid();
		try {
			await fileService.writeFile(environmentService.serviceMachineIdResource, VSBuffer.fromString(uuid));
		} catch (error) {
			//noop
		}
	}

	storageService?.store('storage.serviceMachineId', uuid, StorageScope.APPLICATION, StorageTarget.MACHINE);

	return uuid;
}
