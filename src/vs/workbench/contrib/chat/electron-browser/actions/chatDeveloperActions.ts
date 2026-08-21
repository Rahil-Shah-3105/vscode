/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Codicon } from '../../../../../base/common/codicons.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { localize2 } from '../../../../../nls.js';
import { Categories } from '../../../../../platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { INativeHostService } from '../../../../../platform/native/common/native.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { IChatService } from '../../common/chatService/chatService.js';
import { DebugAgentHostInDevToolsAction } from './debugAgentHostAction.js';
import './exportAgentHostDebugLogsService.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ProfileAgentHostAction, StopAgentHostProfileAction } from './profileAgentHostAction.js';
import { registerNetworkDiagnosticsAction } from './networkDiagnosticsAction.js';
import { RestartLocalAgentHostAction } from './restartAgentHostAction.js';

export function registerChatDeveloperActions() {
	consoleObservableLogger.debug('>>> Entering registerChatDeveloperActions()');
	registerAction2(OpenChatStorageFolderAction);
	registerAction2(DebugAgentHostInDevToolsAction);
	registerAction2(RestartLocalAgentHostAction);
	registerAction2(ProfileAgentHostAction);
	registerAction2(StopAgentHostProfileAction);
	registerNetworkDiagnosticsAction();
	consoleObservableLogger.debug('<<< Exiting registerChatDeveloperActions()');
}

class OpenChatStorageFolderAction extends Action2 {
	static readonly ID = 'workbench.action.chat.openStorageFolder';

	constructor() {
		super({
			id: OpenChatStorageFolderAction.ID,
			title: localize2('workbench.action.chat.openStorageFolder.label', "Open Chat Storage Folder"),
			icon: Codicon.attach,
			category: Categories.Developer,
			f1: true,
			precondition: ChatContextKeys.enabled
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor, ...args: unknown[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
		const chatService = accessor.get(IChatService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatService → ${chatService}`);
		const nativeHostService = accessor.get(INativeHostService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): nativeHostService → ${nativeHostService}`);
		const storagePath = chatService.getChatStorageFolder();
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): storagePath → ${storagePath}`);
		nativeHostService.showItemInFolder(storagePath.fsPath);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
	}
}
