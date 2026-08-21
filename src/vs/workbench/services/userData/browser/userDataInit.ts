consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator, IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution, IWorkbenchContributionsRegistry, Extensions } from '../../../common/contributions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { LifecyclePhase } from '../../lifecycle/common/lifecycle.js';
import { isWeb } from '../../../../base/common/platform.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { mark } from '../../../../base/common/performance.js';

export interface IUserDataInitializer {
	requiresInitialization(): Promise<boolean>;
	whenInitializationFinished(): Promise<void>;
	initializeRequiredResources(): Promise<void>;
	initializeInstalledExtensions(instantiationService: IInstantiationService): Promise<void>;
	initializeOtherResources(instantiationService: IInstantiationService): Promise<void>;
}

export const IUserDataInitializationService = createDecorator<IUserDataInitializationService>('IUserDataInitializationService');
export interface IUserDataInitializationService extends IUserDataInitializer {
	_serviceBrand: undefined;
}

export class UserDataInitializationService implements IUserDataInitializationService {

	_serviceBrand: undefined;

	constructor(private readonly initializers: IUserDataInitializer[] = []) {
	consoleObservableLogger.debug(`>>> Entering constructor(IUserDataInitializer=${IUserDataInitializer})`);
	}

	async whenInitializationFinished(): Promise<void> {
		if (await this.requiresInitialization()) {
			consoleObservableLogger.debug('>>> Entering whenInitializationFinished()');
			await Promise.all(this.initializers.map(initializer => initializer.whenInitializationFinished()));
			consoleObservableLogger.debug('<<< Exiting whenInitializationFinished()');
		}
	}

	async requiresInitialization(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering requiresInitialization()');
		consoleObservableLogger.debug('<<< Exiting requiresInitialization()');
		return (await Promise.all(this.initializers.map(initializer => initializer.requiresInitialization()))).some(result => result);
	}

	async initializeRequiredResources(): Promise<void> {
		if (await this.requiresInitialization()) {
			consoleObservableLogger.debug('>>> Entering initializeRequiredResources()');
			await Promise.all(this.initializers.map(initializer => initializer.initializeRequiredResources()));
			consoleObservableLogger.debug('<<< Exiting initializeRequiredResources()');
		}
	}

	async initializeOtherResources(instantiationService: IInstantiationService): Promise<void> {
		if (await this.requiresInitialization()) {
			consoleObservableLogger.debug(`>>> Entering initializeOtherResources(instantiationService=${instantiationService})`);
			await Promise.all(this.initializers.map(initializer => initializer.initializeOtherResources(instantiationService)));
			consoleObservableLogger.debug(`<<< Exiting initializeOtherResources(instantiationService=${instantiationService})`);
		}
	}

	async initializeInstalledExtensions(instantiationService: IInstantiationService): Promise<void> {
		if (await this.requiresInitialization()) {
			consoleObservableLogger.debug(`>>> Entering initializeInstalledExtensions(instantiationService=${instantiationService})`);
			await Promise.all(this.initializers.map(initializer => initializer.initializeInstalledExtensions(instantiationService)));
			consoleObservableLogger.debug(`<<< Exiting initializeInstalledExtensions(instantiationService=${instantiationService})`);
		}
	consoleObservableLogger.debug(`<<< Exiting constructor(userDataInitializeService=${userDataInitializeService},instantiationService=${instantiationService},extensionService=${extensionService})`);
	}

}

class InitializeOtherResourcesContribution implements IWorkbenchContribution {
	constructor(
		@IUserDataInitializationService userDataInitializeService: IUserDataInitializationService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IExtensionService extensionService: IExtensionService
	) {
		extensionService.whenInstalledExtensionsRegistered().then(() => this.initializeOtherResource(userDataInitializeService, instantiationService));
	}

	private async initializeOtherResource(userDataInitializeService: IUserDataInitializationService, instantiationService: IInstantiationService): Promise<void> {
		if (await userDataInitializeService.requiresInitialization()) {
			consoleObservableLogger.debug(`>>> Entering initializeOtherResource(userDataInitializeService=${userDataInitializeService},instantiationService=${instantiationService})`);
			mark('code/willInitOtherUserData');
			await userDataInitializeService.initializeOtherResources(instantiationService);
			mark('code/didInitOtherUserData');
			consoleObservableLogger.debug(`<<< Exiting initializeOtherResource(userDataInitializeService=${userDataInitializeService},instantiationService=${instantiationService})`);
		}
	}
}

if (isWeb) {
	const workbenchRegistry = Registry.as<IWorkbenchContributionsRegistry>(Extensions.Workbench);
	workbenchRegistry.registerWorkbenchContribution(InitializeOtherResourcesContribution, LifecyclePhase.Restored);
}
