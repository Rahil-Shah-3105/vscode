consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { Event } from '../../../../base/common/event.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IExtensionManagementService, ILocalExtension, IExtensionIdentifier, InstallOperation } from '../../../../platform/extensionManagement/common/extensionManagement.js';
import { IWorkbenchExtensionEnablementService, EnablementState } from '../../../services/extensionManagement/common/extensionManagement.js';
import { IExtensionRecommendationsService } from '../../../services/extensionRecommendations/common/extensionRecommendations.js';
import { ILifecycleService } from '../../../services/lifecycle/common/lifecycle.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { ServicesAccessor, IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { areSameExtensions } from '../../../../platform/extensionManagement/common/extensionManagementUtil.js';
import { Severity, INotificationService } from '../../../../platform/notification/common/notification.js';

export interface IExtensionStatus {
	identifier: IExtensionIdentifier;
	local: ILocalExtension;
	globallyEnabled: boolean;
}

export class KeymapExtensions extends Disposable implements IWorkbenchContribution {

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkbenchExtensionEnablementService private readonly extensionEnablementService: IWorkbenchExtensionEnablementService,
		@IExtensionRecommendationsService private readonly tipsService: IExtensionRecommendationsService,
		@ILifecycleService lifecycleService: ILifecycleService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(instantiationService=${instantiationService},extensionEnablementService=${extensionEnablementService},tipsService=${tipsService},lifecycleService=${lifecycleService},notificationService=${notificationService})`);
		this._register(lifecycleService.onDidShutdown(() => this.dispose()));
		this._register(instantiationService.invokeFunction(onExtensionChanged)((identifiers => {
			Promise.all(identifiers.map(identifier => this.checkForOtherKeymaps(identifier)))
				.then(undefined, onUnexpectedError);
		consoleObservableLogger.debug(`<<< Exiting constructor(instantiationService=${instantiationService},extensionEnablementService=${extensionEnablementService},tipsService=${tipsService},lifecycleService=${lifecycleService},notificationService=${notificationService})`);
		})));
	}

	private checkForOtherKeymaps(extensionIdentifier: IExtensionIdentifier): Promise<void> {
		return this.instantiationService.invokeFunction(getInstalledExtensions).then(extensions => {
		consoleObservableLogger.debug(`>>> Entering checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier})`);
			const keymaps = extensions.filter(extension => isKeymapExtension(this.tipsService, extension));
			const extension = keymaps.find(extension => areSameExtensions(extension.identifier, extensionIdentifier));
			consoleObservableLogger.debug(`checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier}): keymaps → ${keymaps}`);
			consoleObservableLogger.debug(`checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier}): extension → ${extension}`);
			if (extension && extension.globallyEnabled) {
				const otherKeymaps = keymaps.filter(extension => !areSameExtensions(extension.identifier, extensionIdentifier) && extension.globallyEnabled);
				consoleObservableLogger.debug(`checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier}): otherKeymaps → ${otherKeymaps}`);
				if (otherKeymaps.length) {
					consoleObservableLogger.debug(`<<< Exiting checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier})`);
					return this.promptForDisablingOtherKeymaps(extension, otherKeymaps);
				}
				consoleObservableLogger.debug(`>>> Entering isKeymapExtension(tipsService=${tipsService},extension=${extension})`);
				consoleObservableLogger.debug(`<<< Exiting isKeymapExtension(tipsService=${tipsService},extension=${extension})`);
			}
			return undefined;
		});
	}

	private promptForDisablingOtherKeymaps(newKeymap: IExtensionStatus, oldKeymaps: IExtensionStatus[]): void {
		const onPrompt = (confirmed: boolean) => {
			consoleObservableLogger.debug(`>>> Entering promptForDisablingOtherKeymaps(newKeymap=${newKeymap},oldKeymaps=${oldKeymaps})`);
			if (confirmed) {
				consoleObservableLogger.debug(`>>> Entering onPrompt(confirmed=${confirmed})`);
				this.extensionEnablementService.setEnablement(oldKeymaps.map(keymap => keymap.local), EnablementState.DisabledGlobally);
				consoleObservableLogger.debug(`<<< Exiting onPrompt(confirmed=${confirmed})`);
			consoleObservableLogger.debug(`<<< Exiting promptForDisablingOtherKeymaps(newKeymap=${newKeymap},oldKeymaps=${oldKeymaps})`);
			}
		};

		this.notificationService.prompt(Severity.Info, localize('disableOtherKeymapsConfirmation', "Disable other keymaps ({0}) to avoid conflicts between keybindings?", oldKeymaps.map(k => `'${k.local.manifest.displayName}'`).join(', ')),
			[{
				label: localize('yes', "Yes"),
				run: () => onPrompt(true)
			}, {
				label: localize('no', "No"),
				run: () => onPrompt(false)
			}]
		);
	}
}

function onExtensionChanged(accessor: ServicesAccessor): Event<IExtensionIdentifier[]> {
	const extensionService = accessor.get(IExtensionManagementService);
	consoleObservableLogger.debug(`onExtensionChanged(accessor=${accessor}): extensionService → ${extensionService}`);
	const extensionEnablementService = accessor.get(IWorkbenchExtensionEnablementService);
	const onDidInstallExtensions = Event.chain(extensionService.onDidInstallExtensions, $ =>
		$.filter(e => e.some(({ operation }) => operation === InstallOperation.Install))
			.map(e => e.map(({ identifier }) => identifier))
	);
	return Event.debounce<IExtensionIdentifier[], IExtensionIdentifier[]>(Event.any(
		Event.any(onDidInstallExtensions, Event.map(extensionService.onDidUninstallExtension, e => [e.identifier])),
		Event.map(extensionEnablementService.onEnablementChanged, extensions => extensions.map(e => e.identifier))
	), (result: IExtensionIdentifier[] | undefined, identifiers: IExtensionIdentifier[]) => {
		consoleObservableLogger.debug(`>>> Entering onExtensionChanged(accessor=${accessor})`);
		result = result || [];
		for (const identifier of identifiers) {
			if (result.some(l => !areSameExtensions(l, identifier))) {
				result.push(identifier);
			}
		consoleObservableLogger.debug(`<<< Exiting onExtensionChanged(accessor=${accessor})`);
		}
		return result;
	});
}

export async function getInstalledExtensions(accessor: ServicesAccessor): Promise<IExtensionStatus[]> {
	const extensionService = accessor.get(IExtensionManagementService);
	consoleObservableLogger.debug(`getInstalledExtensions(accessor=${accessor}): extensionService → ${extensionService}`);
	const extensionEnablementService = accessor.get(IWorkbenchExtensionEnablementService);
	consoleObservableLogger.debug(`getInstalledExtensions(accessor=${accessor}): extensionEnablementService → ${extensionEnablementService}`);
	const extensions = await extensionService.getInstalled();
	consoleObservableLogger.debug(`>>> Entering getInstalledExtensions(accessor=${accessor})`);
	return extensions.map(extension => {
		return {
			identifier: extension.identifier,
			local: extension,
			globallyEnabled: extensionEnablementService.isEnabled(extension)
		};
	});
	consoleObservableLogger.debug(`<<< Exiting getInstalledExtensions(accessor=${accessor})`);
}

function isKeymapExtension(tipsService: IExtensionRecommendationsService, extension: IExtensionStatus): boolean {
	consoleObservableLogger.debug(`>>> Entering isKeymapExtension(tipsService=${tipsService},extension=${extension})`);
	const cats = extension.local.manifest.categories;
	return cats && cats.indexOf('Keymaps') !== -1 || tipsService.getKeymapRecommendations().some(extensionId => areSameExtensions({ id: extensionId }, extension.local.identifier));
}
