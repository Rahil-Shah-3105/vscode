consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getClientArea } from '../../base/browser/dom.js';
import { mainWindow } from '../../base/browser/window.js';
import { IConfigurationService } from '../../platform/configuration/common/configuration.js';
import { SyncDescriptor } from '../../platform/instantiation/common/descriptors.js';
import { ServiceCollection } from '../../platform/instantiation/common/serviceCollection.js';
import { ILogService } from '../../platform/log/common/log.js';
import { DOCK_DETAIL_PANEL_SETTING } from '../common/sessionConfig.js';
import { SinglePaneWorkbench } from './singlePaneWorkbench.js';
import { IWorkbenchOptions, Workbench } from './workbench.js';

/**
 * Creates the Agents window workbench, choosing the single-pane variant when the
 * detail-panel setting is enabled on a non-phone viewport. Fixed at construction —
 * toggling the setting requires a window reload.
 */
export function createSessionsWorkbench(parent: HTMLElement, options: IWorkbenchOptions | undefined, serviceCollection: ServiceCollection, logService: ILogService): Workbench {
	consoleObservableLogger.debug(`>>> Entering createSessionsWorkbench(parent=${parent},options=${options},serviceCollection=${serviceCollection},logService=${logService})`);
	const configurationService = serviceCollection.get(IConfigurationService);
	consoleObservableLogger.debug(`createSessionsWorkbench(parent=${parent},options=${options},serviceCollection=${serviceCollection},logService=${logService}): configurationService → ${configurationService}`);
	const isPhoneLayout = getClientArea(mainWindow.document.body).width < 640;
	consoleObservableLogger.debug(`createSessionsWorkbench(parent=${parent},options=${options},serviceCollection=${serviceCollection},logService=${logService}): isPhoneLayout → ${isPhoneLayout}`);
	const singlePane = !(configurationService instanceof SyncDescriptor)
		&& !isPhoneLayout
		&& configurationService.getValue<boolean>(DOCK_DETAIL_PANEL_SETTING) === true;
	consoleObservableLogger.debug(`<<< Exiting createSessionsWorkbench(parent=${parent},options=${options},serviceCollection=${serviceCollection},logService=${logService})`);
	return singlePane
		? new SinglePaneWorkbench(parent, options, serviceCollection, logService)
		: new Workbench(parent, options, serviceCollection, logService);
}
