consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../../nls.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { IDynamicAuthenticationProviderStorageService, DynamicAuthenticationProviderInfo } from '../../../../services/authentication/common/dynamicAuthenticationProviderStorage.js';
import { IAuthenticationService } from '../../../../services/authentication/common/authentication.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';

interface IDynamicProviderQuickPickItem extends IQuickPickItem {
	provider: DynamicAuthenticationProviderInfo;
}

export class RemoveDynamicAuthenticationProvidersAction extends Action2 {

	static readonly ID = 'workbench.action.removeDynamicAuthenticationProviders';

	constructor() {
		super({
			id: RemoveDynamicAuthenticationProvidersAction.ID,
			title: localize2('removeDynamicAuthProviders', 'Remove Dynamic Authentication Providers'),
			category: localize2('authenticationCategory', 'Authentication'),
			f1: true
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): quickInputService → ${quickInputService}`);
		const dynamicAuthStorageService = accessor.get(IDynamicAuthenticationProviderStorageService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): dynamicAuthStorageService → ${dynamicAuthStorageService}`);
		const authenticationService = accessor.get(IAuthenticationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): authenticationService → ${authenticationService}`);
		const dialogService = accessor.get(IDialogService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): dialogService → ${dialogService}`);

		const interactedProviders = dynamicAuthStorageService.getInteractedProviders();
		consoleObservableLogger.debug(`run(accessor=${accessor}): interactedProviders → ${interactedProviders}`);

		if (interactedProviders.length === 0) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			await dialogService.info(
				localize('noDynamicProviders', 'No dynamic authentication providers'),
				localize('noDynamicProvidersDetail', 'No dynamic authentication providers have been used yet.')
			);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return;
		}

		const items: IDynamicProviderQuickPickItem[] = interactedProviders.map(provider => ({
			label: provider.label,
			description: localize('clientId', 'Client ID: {0}', provider.clientId),
			provider
		}));

		const selected = await quickInputService.pick(items, {
			placeHolder: localize('selectProviderToRemove', 'Select a dynamic authentication provider to remove'),
			canPickMany: true
		});

		consoleObservableLogger.debug(`run(accessor=${accessor}): selected → ${selected}`);
		if (!selected || selected.length === 0) {
			return;
		}

		// Confirm deletion
		const providerNames = selected.map(item => item.provider.label).join(', ');
		consoleObservableLogger.debug(`run(accessor=${accessor}): providerNames → ${providerNames}`);
		const message = selected.length === 1
			? localize('confirmDeleteSingleProvider', 'Are you sure you want to remove the dynamic authentication provider "{0}"?', providerNames)
			: localize('confirmDeleteMultipleProviders', 'Are you sure you want to remove {0} dynamic authentication providers: {1}?', selected.length, providerNames);

		const result = await dialogService.confirm({
			message,
			detail: localize('confirmDeleteDetail', 'This will remove all stored authentication data for the selected provider(s). You will need to re-authenticate if you use these providers again.'),
			primaryButton: localize('remove', 'Remove'),
			type: 'warning'
		});

		consoleObservableLogger.debug(`run(accessor=${accessor}): result → ${result}`);
		if (!result.confirmed) {
			return;
		}

		// Remove the selected providers
		for (const item of selected) {
			const providerId = item.provider.providerId;

			// Unregister from authentication service if still registered
			if (authenticationService.isAuthenticationProviderRegistered(providerId)) {
				authenticationService.unregisterAuthenticationProvider(providerId);
			}

			// Remove from dynamic storage service
			await dynamicAuthStorageService.removeDynamicProvider(providerId);
		}
	}
}
