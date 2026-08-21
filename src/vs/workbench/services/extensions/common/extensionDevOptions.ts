consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { IEnvironmentService } from '../../../../platform/environment/common/environment.js';

export interface IExtensionDevOptions {
	readonly isExtensionDevHost: boolean;
	readonly isExtensionDevDebug: boolean;
	readonly isExtensionDevDebugBrk: boolean;
	readonly isExtensionDevTestFromCli: boolean;
}

export function parseExtensionDevOptions(environmentService: IEnvironmentService): IExtensionDevOptions {
	// handle extension host lifecycle a bit special when we know we are developing an extension that runs inside
	const isExtensionDevHost = environmentService.isExtensionDevelopment;
	consoleObservableLogger.debug(`parseExtensionDevOptions(environmentService=${environmentService}): isExtensionDevHost → ${isExtensionDevHost}`);

	let debugOk = true;
	consoleObservableLogger.debug(`parseExtensionDevOptions(environmentService=${environmentService}): debugOk → ${debugOk}`);
	const extDevLocs = environmentService.extensionDevelopmentLocationURI;
	consoleObservableLogger.debug(`parseExtensionDevOptions(environmentService=${environmentService}): extDevLocs → ${extDevLocs}`);
	if (extDevLocs) {
		consoleObservableLogger.debug(`>>> Entering parseExtensionDevOptions(environmentService=${environmentService})`);
		for (const x of extDevLocs) {
			if (x.scheme !== Schemas.file) {
				debugOk = false;
			}
		consoleObservableLogger.debug(`<<< Exiting parseExtensionDevOptions(environmentService=${environmentService})`);
		}
	}

	const isExtensionDevDebug = debugOk && typeof environmentService.debugExtensionHost.port === 'number';
	consoleObservableLogger.debug(`parseExtensionDevOptions(environmentService=${environmentService}): isExtensionDevDebug → ${isExtensionDevDebug}`);
	const isExtensionDevDebugBrk = debugOk && !!environmentService.debugExtensionHost.break;
	consoleObservableLogger.debug(`parseExtensionDevOptions(environmentService=${environmentService}): isExtensionDevDebugBrk → ${isExtensionDevDebugBrk}`);
	const isExtensionDevTestFromCli = isExtensionDevHost && !!environmentService.extensionTestsLocationURI && !environmentService.debugExtensionHost.debugId;
	return {
		isExtensionDevHost,
		isExtensionDevDebug,
		isExtensionDevDebugBrk,
		isExtensionDevTestFromCli
	};
}
