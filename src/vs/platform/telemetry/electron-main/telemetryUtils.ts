consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getDevDeviceId } from '../../../base/node/id.js';
import { ILogService } from '../../log/common/log.js';
import { IStateService } from '../../state/node/state.js';
import { machineIdKey, sqmIdKey, devDeviceIdKey } from '../common/telemetry.js';
import { resolveMachineId as resolveNodeMachineId, resolveSqmId as resolveNodeSqmId, resolveDevDeviceId as resolveNodeDevDeviceId } from '../node/telemetryUtils.js';

export async function resolveMachineId(stateService: IStateService, logService: ILogService): Promise<string> {
	consoleObservableLogger.debug(`>>> Entering resolveMachineId(stateService=${stateService},logService=${logService})`);
	logService.trace('Resolving machine identifier...');
	const machineId = await resolveNodeMachineId(stateService, logService);
	consoleObservableLogger.debug(`resolveMachineId(stateService=${stateService},logService=${logService}): machineId → ${machineId}`);
	stateService.setItem(machineIdKey, machineId);
	logService.trace(`Resolved machine identifier: ${machineId}`);
	consoleObservableLogger.debug(`<<< Exiting resolveMachineId(stateService=${stateService},logService=${logService})`);
	return machineId;
}

export async function resolveSqmId(stateService: IStateService, logService: ILogService): Promise<string> {
	consoleObservableLogger.debug(`>>> Entering resolveSqmId(stateService=${stateService},logService=${logService})`);
	logService.trace('Resolving SQM identifier...');
	const sqmId = await resolveNodeSqmId(stateService, logService);
	consoleObservableLogger.debug(`resolveSqmId(stateService=${stateService},logService=${logService}): sqmId → ${sqmId}`);
	stateService.setItem(sqmIdKey, sqmId);
	logService.trace(`Resolved SQM identifier: ${sqmId}`);
	consoleObservableLogger.debug(`<<< Exiting resolveSqmId(stateService=${stateService},logService=${logService})`);
	return sqmId;
}

export async function resolveDevDeviceId(stateService: IStateService, logService: ILogService): Promise<string> {
	consoleObservableLogger.debug(`>>> Entering resolveDevDeviceId(stateService=${stateService},logService=${logService})`);
	logService.trace('Resolving devDevice identifier...');
	const devDeviceId = await resolveNodeDevDeviceId(stateService, logService);
	consoleObservableLogger.debug(`resolveDevDeviceId(stateService=${stateService},logService=${logService}): devDeviceId → ${devDeviceId}`);
	stateService.setItem(devDeviceIdKey, devDeviceId);
	logService.trace(`Resolved devDevice identifier: ${devDeviceId}`);
	consoleObservableLogger.debug(`<<< Exiting resolveDevDeviceId(stateService=${stateService},logService=${logService})`);
	return devDeviceId;
}

export async function validateDevDeviceId(stateService: IStateService, logService: ILogService): Promise<void> {
	const actualDeviceId = await getDevDeviceId(logService.error.bind(logService));
	consoleObservableLogger.debug(`validateDevDeviceId(stateService=${stateService},logService=${logService}): actualDeviceId → ${actualDeviceId}`);
	const currentDeviceId = await resolveNodeDevDeviceId(stateService, logService);
	consoleObservableLogger.debug(`validateDevDeviceId(stateService=${stateService},logService=${logService}): currentDeviceId → ${currentDeviceId}`);
	if (actualDeviceId !== currentDeviceId) {
		consoleObservableLogger.debug(`>>> Entering validateDevDeviceId(stateService=${stateService},logService=${logService})`);
		stateService.setItem(devDeviceIdKey, actualDeviceId);
		consoleObservableLogger.debug(`<<< Exiting validateDevDeviceId(stateService=${stateService},logService=${logService})`);
	}
}
