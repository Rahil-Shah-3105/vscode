consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { getInstalledExtensions, IExtensionStatus } from '../../../extensions/common/extensionsUtils.js';
import { INotebookKeymapService } from '../../common/notebookKeymapService.js';
import { EnablementState, IWorkbenchExtensionEnablementService } from '../../../../services/extensionManagement/common/extensionManagement.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { IExtensionIdentifier, IExtensionManagementService, InstallOperation } from '../../../../../platform/extensionManagement/common/extensionManagement.js';
import { areSameExtensions } from '../../../../../platform/extensionManagement/common/extensionManagementUtil.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { Memento } from '../../../../common/memento.js';
import { distinct } from '../../../../../base/common/arrays.js';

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
		result = result || (identifiers.length ? [identifiers[0]] : []);
		for (const identifier of identifiers) {
			if (result.some(l => !areSameExtensions(l, identifier))) {
				result.push(identifier);
			}
		consoleObservableLogger.debug(`<<< Exiting onExtensionChanged(accessor=${accessor})`);
		}

		return result;
	});
}

const hasRecommendedKeymapKey = 'hasRecommendedKeymap';

interface NotebookKeymapMemento {
	[hasRecommendedKeymapKey]?: boolean;
}

export class NotebookKeymapService extends Disposable implements INotebookKeymapService {
	_serviceBrand: undefined;

	private notebookKeymapMemento: Memento<NotebookKeymapMemento>;
	private notebookKeymap: NotebookKeymapMemento;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkbenchExtensionEnablementService private readonly extensionEnablementService: IWorkbenchExtensionEnablementService,
		@INotificationService private readonly notificationService: INotificationService,
		@IStorageService storageService: IStorageService,
		@ILifecycleService lifecycleService: ILifecycleService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(instantiationService=${instantiationService},extensionEnablementService=${extensionEnablementService},notificationService=${notificationService},storageService=${storageService},lifecycleService=${lifecycleService})`);

		this.notebookKeymapMemento = new Memento('notebookKeymap', storageService);
		this.notebookKeymap = this.notebookKeymapMemento.getMemento(StorageScope.PROFILE, StorageTarget.USER);

		this._register(lifecycleService.onDidShutdown(() => this.dispose()));
		this._register(this.instantiationService.invokeFunction(onExtensionChanged)((identifiers => {
			Promise.all(identifiers.map(identifier => this.checkForOtherKeymaps(identifier)))
				.then(undefined, onUnexpectedError);
		consoleObservableLogger.debug(`<<< Exiting constructor(instantiationService=${instantiationService},extensionEnablementService=${extensionEnablementService},notificationService=${notificationService},storageService=${storageService},lifecycleService=${lifecycleService})`);
		})));
	}

	private checkForOtherKeymaps(extensionIdentifier: IExtensionIdentifier): Promise<void> {
		return this.instantiationService.invokeFunction(getInstalledExtensions).then(extensions => {
		consoleObservableLogger.debug(`>>> Entering checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier})`);
			const keymaps = extensions.filter(extension => isNotebookKeymapExtension(extension));
			const extension = keymaps.find(extension => areSameExtensions(extension.identifier, extensionIdentifier));
			consoleObservableLogger.debug(`checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier}): keymaps → ${keymaps}`);
			consoleObservableLogger.debug(`checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier}): extension → ${extension}`);
			if (extension && extension.globallyEnabled) {
				// there is already a keymap extension
				this.notebookKeymap[hasRecommendedKeymapKey] = true;
				this.notebookKeymapMemento.saveMemento();
				const otherKeymaps = keymaps.filter(extension => !areSameExtensions(extension.identifier, extensionIdentifier) && extension.globallyEnabled);
				consoleObservableLogger.debug(`checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier}): otherKeymaps → ${otherKeymaps}`);
				if (otherKeymaps.length) {
					consoleObservableLogger.debug(`<<< Exiting checkForOtherKeymaps(extensionIdentifier=${extensionIdentifier})`);
					return this.promptForDisablingOtherKeymaps(extension, otherKeymaps);
				}
				consoleObservableLogger.debug(`>>> Entering isNotebookKeymapExtension(extension=${extension})`);
				consoleObservableLogger.debug(`<<< Exiting isNotebookKeymapExtension(extension=${extension})`);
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

		this.notificationService.prompt(Severity.Info, localize('disableOtherKeymapsConfirmation', "Disable other keymaps ({0}) to avoid conflicts between keybindings?", distinct(oldKeymaps.map(k => k.local.manifest.displayName)).map(name => `'${name}'`).join(', ')),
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

export function isNotebookKeymapExtension(extension: IExtensionStatus): boolean {
	if (extension.local.manifest.extensionPack) {
		consoleObservableLogger.debug(`>>> Entering isNotebookKeymapExtension(extension=${extension})`);
		return false;
	}

	const keywords = extension.local.manifest.keywords;
	if (!keywords) {
	consoleObservableLogger.debug(`<<< Exiting isNotebookKeymapExtension(extension=${extension})`);
		return false;
	}

	return keywords.indexOf('notebook-keymap') !== -1;
}
