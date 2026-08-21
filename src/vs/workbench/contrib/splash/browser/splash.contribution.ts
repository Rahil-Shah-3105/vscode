consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WorkbenchPhase, registerWorkbenchContribution2 } from '../../../common/contributions.js';
import { ISplashStorageService } from './splash.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { PartsSplash } from './partsSplash.js';
import { IPartsSplash } from '../../../../platform/theme/common/themeService.js';

registerSingleton(ISplashStorageService, class SplashStorageService implements ISplashStorageService {

	declare readonly _serviceBrand: undefined;

	async saveWindowSplash(splash: IPartsSplash): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering saveWindowSplash(splash=${splash})`);
		const raw = JSON.stringify(splash);
		consoleObservableLogger.debug(`saveWindowSplash(splash=${splash}): raw → ${raw}`);
		localStorage.setItem('monaco-parts-splash', raw);
		consoleObservableLogger.debug(`<<< Exiting saveWindowSplash(splash=${splash})`);
	}

}, InstantiationType.Delayed);

registerWorkbenchContribution2(
	PartsSplash.ID,
	PartsSplash,
	WorkbenchPhase.BlockStartup
);
