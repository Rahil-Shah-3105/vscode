consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SessionConfigKey } from '../../../../platform/agentHost/common/sessionConfigKeys.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ChatConfiguration, ChatPermissionLevel } from './constants.js';

export function isAutoApprovePolicyRestricted(configurationService: IConfigurationService): boolean {
	consoleObservableLogger.debug(`>>> Entering isAutoApprovePolicyRestricted(configurationService=${configurationService})`);
	consoleObservableLogger.debug(`<<< Exiting isAutoApprovePolicyRestricted(configurationService=${configurationService})`);
	return configurationService.inspect<boolean>(ChatConfiguration.GlobalAutoApprove).policyValue === false;
}

export function isAssistedPermissionsEnabled(configurationService: IConfigurationService): boolean {
	consoleObservableLogger.debug(`>>> Entering isAssistedPermissionsEnabled(configurationService=${configurationService})`);
	consoleObservableLogger.debug(`<<< Exiting isAssistedPermissionsEnabled(configurationService=${configurationService})`);
	return configurationService.getValue<boolean>(ChatConfiguration.AssistedPermissionsEnabled) === true;
}

export function isPermissionLevelVisible(value: unknown, assistedPermissionsEnabled: boolean): boolean {
	consoleObservableLogger.debug(`>>> Entering isPermissionLevelVisible(value=${value},assistedPermissionsEnabled=${assistedPermissionsEnabled})`);
	consoleObservableLogger.debug(`<<< Exiting isPermissionLevelVisible(value=${value},assistedPermissionsEnabled=${assistedPermissionsEnabled})`);
	return value !== ChatPermissionLevel.Assisted || assistedPermissionsEnabled;
}

export function isAutoApproveValuePolicyRestricted(value: unknown, policyRestricted: boolean): boolean {
	consoleObservableLogger.debug(`>>> Entering isAutoApproveValuePolicyRestricted(value=${value},policyRestricted=${policyRestricted})`);
	consoleObservableLogger.debug(`<<< Exiting isAutoApproveValuePolicyRestricted(value=${value},policyRestricted=${policyRestricted})`);
	return policyRestricted && value !== ChatPermissionLevel.Default;
}

export function normalizeSessionConfigValue(property: string, value: string, policyRestricted: boolean): string;
export function normalizeSessionConfigValue(property: string, value: unknown, policyRestricted: boolean): unknown;
export function normalizeSessionConfigValue(property: string, value: unknown, policyRestricted: boolean): unknown {
	if (property === SessionConfigKey.AutoApprove && isAutoApproveValuePolicyRestricted(value, policyRestricted)) {
		consoleObservableLogger.debug(`>>> Entering normalizeSessionConfigValue(property=${property},value=${value},policyRestricted=${policyRestricted})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeSessionConfigValue(property=${property},value=${value},policyRestricted=${policyRestricted})`);
		return ChatPermissionLevel.Default;
	}
	return value;
}
