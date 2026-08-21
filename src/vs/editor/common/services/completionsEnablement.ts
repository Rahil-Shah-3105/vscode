/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import product from '../../../platform/product/common/product.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { isObject } from '../../../base/common/types.js';
import { IConfigurationService } from '../../../platform/configuration/common/configuration.js';
import { ITextResourceConfigurationService } from './textResourceConfiguration.js';
import { URI } from '../../../base/common/uri.js';

/**
 * Get the completions enablement setting name from product configuration.
 */
function getCompletionsEnablementSettingName(): string | undefined {
	consoleObservableLogger.debug('>>> Entering getCompletionsEnablementSettingName()');
	consoleObservableLogger.debug('<<< Exiting getCompletionsEnablementSettingName()');
	return product.defaultChatAgent?.completionsEnablementSetting;
}

/**
 * Checks if completions (e.g., Copilot) are enabled for a given language ID
 * using `IConfigurationService`.
 *
 * @param configurationService The configuration service to read settings from.
 * @param modeId The language ID to check. Defaults to '*' which checks the global setting.
 * @returns `true` if completions are enabled for the language, `false` otherwise.
 */
export function isCompletionsEnabled(configurationService: IConfigurationService, modeId: string = '*'): boolean {
	const settingName = getCompletionsEnablementSettingName();
	consoleObservableLogger.debug(`isCompletionsEnabled(configurationService=${configurationService},modeId=${modeId}): settingName → ${settingName}`);
	if (!settingName) {
		consoleObservableLogger.debug(`>>> Entering isCompletionsEnabled(configurationService=${configurationService},modeId=${modeId})`);
	consoleObservableLogger.debug(`<<< Exiting isCompletionsEnabled(configurationService=${configurationService},modeId=${modeId})`);
		return false;
	}

	return isCompletionsEnabledFromObject(
		configurationService.getValue<Record<string, boolean>>(settingName),
		modeId
	);
}

/**
 * Checks if completions (e.g., Copilot) are enabled for a given language ID
 * using `ITextResourceConfigurationService`.
 *
 * @param configurationService The text resource configuration service to read settings from.
 * @param modeId The language ID to check. Defaults to '*' which checks the global setting.
 * @returns `true` if completions are enabled for the language, `false` otherwise.
 */
export function isCompletionsEnabledWithTextResourceConfig(configurationService: ITextResourceConfigurationService, resource: URI, modeId: string = '*'): boolean {
	const settingName = getCompletionsEnablementSettingName();
	consoleObservableLogger.debug(`isCompletionsEnabledWithTextResourceConfig(configurationService=${configurationService},resource=${resource},modeId=${modeId}): settingName → ${settingName}`);
	if (!settingName) {
		consoleObservableLogger.debug(`>>> Entering isCompletionsEnabledWithTextResourceConfig(configurationService=${configurationService},resource=${resource},modeId=${modeId})`);
	consoleObservableLogger.debug(`<<< Exiting isCompletionsEnabledWithTextResourceConfig(configurationService=${configurationService},resource=${resource},modeId=${modeId})`);
		return false;
	}

	// Pass undefined as resource to get the global setting
	return isCompletionsEnabledFromObject(
		configurationService.getValue<Record<string, boolean>>(resource, settingName),
		modeId
	);
}

/**
 * Checks if completions are enabled for a given language ID using a pre-fetched
 * completions enablement object.
 *
 * @param completionsEnablementObject The object containing per-language enablement settings.
 * @param modeId The language ID to check. Defaults to '*' which checks the global setting.
 * @returns `true` if completions are enabled for the language, `false` otherwise.
 */
export function isCompletionsEnabledFromObject(completionsEnablementObject: Record<string, boolean> | undefined, modeId: string = '*'): boolean {
	if (!isObject(completionsEnablementObject)) {
		consoleObservableLogger.debug(`>>> Entering isCompletionsEnabledFromObject(completionsEnablementObject=${completionsEnablementObject},modeId=${modeId})`);
		consoleObservableLogger.debug(`<<< Exiting isCompletionsEnabledFromObject(completionsEnablementObject=${completionsEnablementObject},modeId=${modeId})`);
		return false; // default to disabled if setting is not available
	}

	if (typeof completionsEnablementObject[modeId] !== 'undefined') {
		return Boolean(completionsEnablementObject[modeId]); // go with setting if explicitly defined
	}

	return Boolean(completionsEnablementObject['*']); // fallback to global setting otherwise
}
