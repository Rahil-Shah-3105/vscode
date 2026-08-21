consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Categories } from '../../../../../platform/action/common/actionCommonCategories.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { AGENT_HOST_ENABLED_CONTEXT_KEY } from '../../../../../platform/agentHost/common/agentHostEnablementService.js';
import { IAgentHostService } from '../../../../../platform/agentHost/common/agentService.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { INativeHostService } from '../../../../../platform/native/common/native.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';

export class DebugAgentHostInDevToolsAction extends Action2 {
	static readonly ID = 'workbench.action.chat.debugAgentHostInDevTools';

	constructor() {
		super({
			id: DebugAgentHostInDevToolsAction.ID,
			title: localize2('debugAgentHostInDevTools', "Debug Local Agent Host Process In Dev Tools"),
			category: Categories.Developer,
			f1: true,
			icon: Codicon.debugStart,
			precondition: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				AGENT_HOST_ENABLED_CONTEXT_KEY,
			),
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const agentHostService = accessor.get(IAgentHostService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): agentHostService → ${agentHostService}`);
		const nativeHostService = accessor.get(INativeHostService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): nativeHostService → ${nativeHostService}`);
		const notificationService = accessor.get(INotificationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): notificationService → ${notificationService}`);

		const info = await agentHostService.getInspectInfo(true);
		consoleObservableLogger.debug(`run(accessor=${accessor}): info → ${info}`);
		if (!info) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			notificationService.warn(localize('debugAgentHost.noInspectPort', "Could not enable the Node.js inspector for the agent host process."));
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return;
		}

		nativeHostService.openDevToolsWindow(info.devtoolsUrl);
	}
}
