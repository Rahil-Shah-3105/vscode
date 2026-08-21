consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerAction2 } from '../../platform/actions/common/actions.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../workbench/common/contributions.js';
import { OpenInVSCodeAction, OpenInVSCodeWidgetContribution } from './actions/vscodeActions.js';

// Actions
(function registerActions(): void {
	consoleObservableLogger.debug('>>> Entering registerActions()');
	registerAction2(OpenInVSCodeAction);
	consoleObservableLogger.debug('<<< Exiting registerActions()');
})();

(function registerWorkbenchContributions(): void {
	consoleObservableLogger.debug('>>> Entering registerWorkbenchContributions()');
	registerWorkbenchContribution2(OpenInVSCodeWidgetContribution.ID, OpenInVSCodeWidgetContribution, WorkbenchPhase.BlockRestore);
	consoleObservableLogger.debug('<<< Exiting registerWorkbenchContributions()');
})();
