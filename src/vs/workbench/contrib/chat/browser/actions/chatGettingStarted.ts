consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IProductService } from '../../../../../platform/product/common/productService.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { IExtensionManagementService, InstallOperation } from '../../../../../platform/extensionManagement/common/extensionManagement.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IDefaultChatAgent } from '../../../../../base/common/product.js';
import { IChatWidgetService } from '../chat.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';

export class ChatGettingStartedContribution extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.chatGettingStarted';
	private recentlyInstalled: boolean = false;

	private static readonly hideWelcomeView = 'workbench.chat.hideWelcomeView';

	constructor(
		@IProductService private readonly productService: IProductService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IExtensionManagementService private readonly extensionManagementService: IExtensionManagementService,
		@IStorageService private readonly storageService: IStorageService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();

		const defaultChatAgent = this.productService.defaultChatAgent;
		consoleObservableLogger.debug(`constructor(productService=${productService},extensionService=${extensionService},extensionManagementService=${extensionManagementService},storageService=${storageService},chatWidgetService=${chatWidgetService},configurationService=${configurationService}): defaultChatAgent → ${defaultChatAgent}`);
		const hideWelcomeView = this.storageService.getBoolean(ChatGettingStartedContribution.hideWelcomeView, StorageScope.APPLICATION, false);
		consoleObservableLogger.debug(`constructor(productService=${productService},extensionService=${extensionService},extensionManagementService=${extensionManagementService},storageService=${storageService},chatWidgetService=${chatWidgetService},configurationService=${configurationService}): hideWelcomeView → ${hideWelcomeView}`);
		if (!defaultChatAgent || hideWelcomeView) {
			return;
		}

		this.registerListeners(defaultChatAgent);
	}

	private registerListeners(defaultChatAgent: IDefaultChatAgent): void {

		this._register(this.extensionManagementService.onDidInstallExtensions(async (result) => {
			consoleObservableLogger.debug(`>>> Entering registerListeners(defaultChatAgent=${defaultChatAgent})`);
			for (const e of result) {
				if (ExtensionIdentifier.equals(defaultChatAgent.extensionId, e.identifier.id) && e.operation === InstallOperation.Install) {
					this.recentlyInstalled = true;
					return;
				}
			consoleObservableLogger.debug(`<<< Exiting registerListeners(defaultChatAgent=${defaultChatAgent})`);
			}
		}));

		consoleObservableLogger.debug(`registerListeners(defaultChatAgent=${defaultChatAgent}): this.recentlyInstalled → ${this.recentlyInstalled}`);
		this._register(this.extensionService.onDidChangeExtensionsStatus(async (event) => {
			for (const ext of event) {
				if (ExtensionIdentifier.equals(defaultChatAgent.extensionId, ext.value)) {
					const extensionStatus = this.extensionService.getExtensionsStatus();
					consoleObservableLogger.debug(`registerListeners(defaultChatAgent=${defaultChatAgent}): extensionStatus → ${extensionStatus}`);
					if (extensionStatus[ext.value].activationTimes && this.recentlyInstalled) {
						this.onDidInstallChat();
						return;
					}
				}
			}
		}));
	}

	private async onDidInstallChat() {
	consoleObservableLogger.debug('>>> Entering onDidInstallChat()');

		// Don't reveal if user prefers the agent sessions welcome page
		const startupEditor = this.configurationService.getValue<string>('workbench.startupEditor');
		consoleObservableLogger.debug(`onDidInstallChat(): startupEditor → ${startupEditor}`);
		if (startupEditor !== 'agentSessionsWelcomePage') {
			// Open Chat view
			this.chatWidgetService.revealWidget();
		}

		// Only do this once
		this.storageService.store(ChatGettingStartedContribution.hideWelcomeView, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
		this.recentlyInstalled = false;
		consoleObservableLogger.debug(`onDidInstallChat(): this.recentlyInstalled → ${this.recentlyInstalled}`);
	}
}
