consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { distinct } from '../../../base/common/arrays.js';
import { ConfigurationTarget, IConfigurationService } from '../../configuration/common/configuration.js';
import { ILocalExtension } from '../../extensionManagement/common/extensionManagement.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';

export const IIgnoredExtensionsManagementService = createDecorator<IIgnoredExtensionsManagementService>('IIgnoredExtensionsManagementService');
export interface IIgnoredExtensionsManagementService {
	readonly _serviceBrand: undefined;

	getIgnoredExtensions(installed: ILocalExtension[]): string[];

	hasToNeverSyncExtension(extensionId: string): boolean;
	hasToAlwaysSyncExtension(extensionId: string): boolean;
	updateIgnoredExtensions(ignoredExtensionId: string, ignore: boolean): Promise<void>;
	updateSynchronizedExtensions(ignoredExtensionId: string, sync: boolean): Promise<void>;
}

export class IgnoredExtensionsManagementService implements IIgnoredExtensionsManagementService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
	}

	hasToNeverSyncExtension(extensionId: string): boolean {
		consoleObservableLogger.debug(`>>> Entering hasToNeverSyncExtension(extensionId=${extensionId})`);
		const configuredIgnoredExtensions = this.getConfiguredIgnoredExtensions();
		consoleObservableLogger.debug(`hasToNeverSyncExtension(extensionId=${extensionId}): configuredIgnoredExtensions → ${configuredIgnoredExtensions}`);
		consoleObservableLogger.debug(`<<< Exiting hasToNeverSyncExtension(extensionId=${extensionId})`);
		return configuredIgnoredExtensions.includes(extensionId.toLowerCase());
	}

	hasToAlwaysSyncExtension(extensionId: string): boolean {
		consoleObservableLogger.debug(`>>> Entering hasToAlwaysSyncExtension(extensionId=${extensionId})`);
		const configuredIgnoredExtensions = this.getConfiguredIgnoredExtensions();
		consoleObservableLogger.debug(`hasToAlwaysSyncExtension(extensionId=${extensionId}): configuredIgnoredExtensions → ${configuredIgnoredExtensions}`);
		consoleObservableLogger.debug(`<<< Exiting hasToAlwaysSyncExtension(extensionId=${extensionId})`);
		return configuredIgnoredExtensions.includes(`-${extensionId.toLowerCase()}`);
	}

	updateIgnoredExtensions(ignoredExtensionId: string, ignore: boolean): Promise<void> {
		// first remove the extension completely from ignored extensions
		let currentValue = [...this.configurationService.getValue<string[]>('settingsSync.ignoredExtensions')].map(id => id.toLowerCase());
		consoleObservableLogger.debug(`updateIgnoredExtensions(ignoredExtensionId=${ignoredExtensionId},ignore=${ignore}): currentValue → ${currentValue}`);
		currentValue = currentValue.filter(v => v !== ignoredExtensionId && v !== `-${ignoredExtensionId}`);

		// Add only if ignored
		if (ignore) {
			consoleObservableLogger.debug(`>>> Entering updateIgnoredExtensions(ignoredExtensionId=${ignoredExtensionId},ignore=${ignore})`);
			consoleObservableLogger.debug(`<<< Exiting updateIgnoredExtensions(ignoredExtensionId=${ignoredExtensionId},ignore=${ignore})`);
			currentValue.push(ignoredExtensionId.toLowerCase());
		}

		return this.configurationService.updateValue('settingsSync.ignoredExtensions', currentValue.length ? currentValue : undefined, ConfigurationTarget.USER);
	}

	updateSynchronizedExtensions(extensionId: string, sync: boolean): Promise<void> {
		// first remove the extension completely from ignored extensions
		let currentValue = [...this.configurationService.getValue<string[]>('settingsSync.ignoredExtensions')].map(id => id.toLowerCase());
		consoleObservableLogger.debug(`updateSynchronizedExtensions(extensionId=${extensionId},sync=${sync}): currentValue → ${currentValue}`);
		currentValue = currentValue.filter(v => v !== extensionId && v !== `-${extensionId}`);

		// Add only if synced
		if (sync) {
			consoleObservableLogger.debug(`>>> Entering updateSynchronizedExtensions(extensionId=${extensionId},sync=${sync})`);
			consoleObservableLogger.debug(`<<< Exiting updateSynchronizedExtensions(extensionId=${extensionId},sync=${sync})`);
			currentValue.push(`-${extensionId.toLowerCase()}`);
		}

		return this.configurationService.updateValue('settingsSync.ignoredExtensions', currentValue.length ? currentValue : undefined, ConfigurationTarget.USER);
	}

	getIgnoredExtensions(installed: ILocalExtension[]): string[] {
		const defaultIgnoredExtensions = installed.filter(i => i.isMachineScoped).map(i => i.identifier.id.toLowerCase());
		consoleObservableLogger.debug(`getIgnoredExtensions(installed=${installed}): defaultIgnoredExtensions → ${defaultIgnoredExtensions}`);
		const value = this.getConfiguredIgnoredExtensions().map(id => id.toLowerCase());
		consoleObservableLogger.debug(`getIgnoredExtensions(installed=${installed}): value → ${value}`);
		const added: string[] = [], removed: string[] = [];
		if (Array.isArray(value)) {
			consoleObservableLogger.debug(`>>> Entering getIgnoredExtensions(installed=${installed})`);
			for (const key of value) {
				if (key.startsWith('-')) {
					removed.push(key.substring(1));
				} else {
					added.push(key);
				}
			consoleObservableLogger.debug(`<<< Exiting getIgnoredExtensions(installed=${installed})`);
			}
		}
		return distinct([...defaultIgnoredExtensions, ...added,].filter(setting => !removed.includes(setting)));
	}

	private getConfiguredIgnoredExtensions(): ReadonlyArray<string> {
		consoleObservableLogger.debug('>>> Entering getConfiguredIgnoredExtensions()');
		consoleObservableLogger.debug('<<< Exiting getConfiguredIgnoredExtensions()');
		return (this.configurationService.getValue<string[]>('settingsSync.ignoredExtensions') || []).map(id => id.toLowerCase());
	}
}
