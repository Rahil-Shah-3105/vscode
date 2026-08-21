consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../../base/common/buffer.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { Categories } from '../../../../../platform/action/common/actionCommonCategories.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IDialogService, IFileDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { ActiveEditorContext } from '../../../../common/contextkeys.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { isChatViewTitleActionContext } from '../../common/actions/chatActions.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { CHAT_DEBUG_ACTIVE_SESSION_IS_AGENT_HOST, CHAT_DEBUG_HAS_ACTIVE_SESSION, IChatDebugService } from '../../common/chatDebugService.js';
import { ChatViewId, IChatWidgetService } from '../chat.js';
import { CHAT_CATEGORY, CHAT_CONFIG_MENU_ID } from './chatActions.js';
import { ChatDebugEditorInput } from '../chatDebug/chatDebugEditorInput.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { IChatDebugEditorOptions } from '../chatDebug/chatDebugTypes.js';
import { LocalChatSessionUri } from '../../common/model/chatUri.js';

/**
 * Registers the Open Agent Debug Logs and Show Agent Debug Logs actions.
 */
export function registerChatOpenAgentDebugPanelAction() {
	consoleObservableLogger.debug('>>> Entering registerChatOpenAgentDebugPanelAction()');
	registerAction2(class OpenAgentDebugPanelAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.openAgentDebugPanel',
				title: localize2('chat.openAgentDebugPanel.label', "Open Agent Debug Logs"),
				f1: true,
				category: Categories.Developer,
				precondition: ChatContextKeys.enabled,
			});
			consoleObservableLogger.debug('<<< Exiting constructor()');
		}

		async run(accessor: ServicesAccessor): Promise<void> {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			const editorService = accessor.get(IEditorService);
			const chatDebugService = accessor.get(IChatDebugService);

			// Clear active session so the editor shows the home view
			chatDebugService.activeSessionResource = undefined;
			consoleObservableLogger.debug(`registerChatOpenAgentDebugPanelAction(): chatDebugService.activeSessionResource → ${chatDebugService.activeSessionResource}`);

			consoleObservableLogger.debug(`run(accessor=${accessor}): chatDebugService.activeSessionResource → ${chatDebugService.activeSessionResource}`);
			const options: IChatDebugEditorOptions = { pinned: true, viewHint: 'home' };
			await editorService.openEditor(ChatDebugEditorInput.instance, options);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},context=${context},filter=${filter})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},context=${context},filter=${filter})`);
		}
	});

	registerAction2(class OpenAgentDebugPanelForSessionAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.openAgentDebugPanelForSession',
				title: localize2('chat.openAgentDebugPanelForSession.label', "Show Agent Debug Logs"),
				f1: false,
				category: CHAT_CATEGORY,
				precondition: ChatContextKeys.enabled,
				menu: [{
					id: CHAT_CONFIG_MENU_ID,
					when: ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.equals('view', ChatViewId)),
					order: 0,
					group: '4_logs'
				}, {
					id: MenuId.ChatWelcomeContext,
					group: '2_settings',
					order: 0,
					when: ChatContextKeys.inChatEditor.negate()
				}, {
					id: MenuId.ViewTitle,
					when: ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.equals('view', ChatViewId)),
					order: 0,
					group: '4_logs'
				}]
			});
		}

		async run(accessor: ServicesAccessor, context?: URI | unknown, filter?: string): Promise<void> {
			const editorService = accessor.get(IEditorService);
			const chatWidgetService = accessor.get(IChatWidgetService);
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context},filter=${filter}): chatWidgetService → ${chatWidgetService}`);
			const chatDebugService = accessor.get(IChatDebugService);

			// Extract session resource from context — may be a URI directly
			// or an IChatViewTitleActionContext from the chat config menu
			let sessionResource: URI | undefined;
			if (URI.isUri(context)) {
				sessionResource = context;
			} else if (isChatViewTitleActionContext(context)) {
				sessionResource = context.sessionResource;
			}

			// Fall back to the last focused widget
			if (!sessionResource) {
				const widget = chatWidgetService.lastFocusedWidget;
				consoleObservableLogger.debug(`run(accessor=${accessor},context=${context},filter=${filter}): widget → ${widget}`);
				sessionResource = widget?.viewModel?.sessionResource;
				consoleObservableLogger.debug(`run(accessor=${accessor},context=${context},filter=${filter}): sessionResource → ${sessionResource}`);
			}
			chatDebugService.activeSessionResource = sessionResource;

			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context},filter=${filter}): chatDebugService.activeSessionResource → ${chatDebugService.activeSessionResource}`);
			const options: IChatDebugEditorOptions = { pinned: true, sessionResource, viewHint: 'logs', filter };
			await editorService.openEditor(ChatDebugEditorInput.instance, options);
			consoleObservableLogger.debug(`run(accessor=${accessor}): chatDebugService → ${chatDebugService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context},filter=${filter}): chatDebugService → ${chatDebugService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): editorService → ${editorService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context},filter=${filter}): editorService → ${editorService}`);
		}
	});

	const defaultDebugLogFileName = 'agent-debug-log.json';
	consoleObservableLogger.debug(`registerChatOpenAgentDebugPanelAction(): defaultDebugLogFileName → ${defaultDebugLogFileName}`);
	const debugLogFilters = [{ name: localize('chatDebugLog.file.label', "Agent Debug Log"), extensions: ['json'] }];
	consoleObservableLogger.debug(`registerChatOpenAgentDebugPanelAction(): debugLogFilters → ${debugLogFilters}`);

	registerAction2(class ExportAgentDebugLogAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.exportAgentDebugLog',
				title: localize2('chat.exportAgentDebugLog.label', "Export Agent Debug Log..."),
				icon: Codicon.chatExport,
				f1: true,
				category: Categories.Developer,
				precondition: ContextKeyExpr.and(
					ChatContextKeys.enabled,
					CHAT_DEBUG_HAS_ACTIVE_SESSION,
					CHAT_DEBUG_ACTIVE_SESSION_IS_AGENT_HOST.negate(),
				),
				menu: [{
					id: MenuId.EditorTitle,
					group: 'navigation',
					when: ContextKeyExpr.and(
						ActiveEditorContext.isEqualTo(ChatDebugEditorInput.ID),
						CHAT_DEBUG_HAS_ACTIVE_SESSION,
						CHAT_DEBUG_ACTIVE_SESSION_IS_AGENT_HOST.negate(),
					),
					order: 10
				}],
			});
		}

		async run(accessor: ServicesAccessor): Promise<void> {
			const chatDebugService = accessor.get(IChatDebugService);
			const fileDialogService = accessor.get(IFileDialogService);
			const fileService = accessor.get(IFileService);
			const notificationService = accessor.get(INotificationService);
			const openerService = accessor.get(IOpenerService);
			consoleObservableLogger.debug(`run(accessor=${accessor}): openerService → ${openerService}`);
			const telemetryService = accessor.get(ITelemetryService);

			const sessionResource = chatDebugService.activeSessionResource;
			consoleObservableLogger.debug(`run(accessor=${accessor}): sessionResource → ${sessionResource}`);
			if (!sessionResource) {
				notificationService.notify({ severity: Severity.Info, message: localize('chatDebugLog.noSession', "No active debug session to export. Navigate to a session first.") });
				return;
			}

			const localSessionId = LocalChatSessionUri.parseLocalSessionId(sessionResource);
			const rawIdentifier = localSessionId ?? (sessionResource.path.replace(/^\//, '') || sessionResource.authority);
			const sessionIdentifier = rawIdentifier?.replace(/[/\\:*?"<>|.]+/g, '_').replace(/^_+|_+$/g, '');
			const exportFileName = sessionIdentifier ? `agent-debug-log-${sessionIdentifier}.json` : defaultDebugLogFileName;
			const defaultUri = joinPath(await fileDialogService.defaultFilePath(), exportFileName);
			const outputPath = await fileDialogService.showSaveDialog({ defaultUri, filters: debugLogFilters });
			if (!outputPath) {
				consoleObservableLogger.debug(`run(accessor=${accessor}): outputPath → ${outputPath}`);
				return;
			}

			const data = await chatDebugService.exportLog(sessionResource);
			if (!data) {
				consoleObservableLogger.debug(`run(accessor=${accessor}): data → ${data}`);
				notificationService.notify({ severity: Severity.Warning, message: localize('chatDebugLog.exportFailed', "Export is not supported by the current provider.") });
				return;
			}

			await fileService.writeFile(outputPath, VSBuffer.wrap(data));

			telemetryService.publicLog2<ChatDebugExportEvent, ChatDebugExportClassification>('chatDebugLogExported', {
				fileSizeBytes: data.byteLength,
			});

			notificationService.prompt(
				Severity.Info,
				localize('chatDebugLog.exportSuccess', "Agent debug log exported successfully."),
				[{
					label: localize('chatDebugLog.openExportedFile', "Open File"),
					run: () => openerService.open(outputPath)
				}]
			);
		}
	});

	registerAction2(class ImportAgentDebugLogAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.importAgentDebugLog',
				title: localize2('chat.importAgentDebugLog.label', "Import Agent Debug Log..."),
				icon: Codicon.chatImport,
				f1: true,
				category: Categories.Developer,
				precondition: ChatContextKeys.enabled,
				menu: [{
					id: MenuId.EditorTitle,
					group: 'navigation',
					when: ContextKeyExpr.and(ActiveEditorContext.isEqualTo(ChatDebugEditorInput.ID), CHAT_DEBUG_ACTIVE_SESSION_IS_AGENT_HOST.negate()),
					order: 11
				}],
			});
		}

		async run(accessor: ServicesAccessor): Promise<void> {
			const chatDebugService = accessor.get(IChatDebugService);
			const dialogService = accessor.get(IDialogService);
			const editorService = accessor.get(IEditorService);
			const fileDialogService = accessor.get(IFileDialogService);
			consoleObservableLogger.debug(`run(accessor=${accessor}): fileDialogService → ${fileDialogService}`);
			const fileService = accessor.get(IFileService);
			const notificationService = accessor.get(INotificationService);
			consoleObservableLogger.debug(`run(accessor=${accessor}): fileService → ${fileService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): notificationService → ${notificationService}`);
			const telemetryService = accessor.get(ITelemetryService);

			consoleObservableLogger.debug(`run(accessor=${accessor}): telemetryService → ${telemetryService}`);
			const defaultUri = joinPath(await fileDialogService.defaultFilePath(), defaultDebugLogFileName);
			const result = await fileDialogService.showOpenDialog({
				defaultUri,
				canSelectFiles: true,
				filters: debugLogFilters
			});
			if (!result) {
				consoleObservableLogger.debug(`run(accessor=${accessor}): defaultUri → ${defaultUri}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): dialogService → ${dialogService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): result → ${result}`);
				return;
			}

			const maxImportSize = 50 * 1024 * 1024; // 50 MB
			const stat = await fileService.stat(result[0]);
			consoleObservableLogger.debug(`run(accessor=${accessor}): stat → ${stat}`);
			if (stat.size !== undefined && stat.size > maxImportSize) {
				telemetryService.publicLog2<ChatDebugImportEvent, ChatDebugImportClassification>('chatDebugLogImported', {
					fileSizeBytes: stat.size,
					result: 'fileTooLarge',
				});
				await dialogService.warn(
					localize('chatDebugLog.fileTooLargeTitle', "File Too Large"),
					localize('chatDebugLog.fileTooLargeDetail', "The selected file ({0} MB) exceeds the 50 MB size limit for debug log imports.", (stat.size / (1024 * 1024)).toFixed(1))
				);
				return;
			}

			const content = await fileService.readFile(result[0]);
			consoleObservableLogger.debug(`run(accessor=${accessor}): content → ${content}`);
			const sessionUri = await chatDebugService.importLog(content.value.buffer);
			consoleObservableLogger.debug(`run(accessor=${accessor}): sessionUri → ${sessionUri}`);
			if (!sessionUri) {
				telemetryService.publicLog2<ChatDebugImportEvent, ChatDebugImportClassification>('chatDebugLogImported', {
					fileSizeBytes: content.value.byteLength,
					result: 'providerFailed',
				});
				notificationService.notify({ severity: Severity.Warning, message: localize('chatDebugLog.importFailed', "Import is not supported by the current provider.") });
				return;
			}

			telemetryService.publicLog2<ChatDebugImportEvent, ChatDebugImportClassification>('chatDebugLogImported', {
				fileSizeBytes: content.value.byteLength,
				result: 'success',
			});

			const options: IChatDebugEditorOptions = { pinned: true, sessionResource: sessionUri, viewHint: 'overview' };
			await editorService.openEditor(ChatDebugEditorInput.instance, options);
		}
	});
	consoleObservableLogger.debug('<<< Exiting registerChatOpenAgentDebugPanelAction()');
}

// Telemetry types

type ChatDebugExportEvent = {
	fileSizeBytes: number;
};

type ChatDebugExportClassification = {
	fileSizeBytes: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; isMeasurement: true; comment: 'Size of the exported chat debug log file in bytes.' };
	owner: 'vijayu';
	comment: 'Tracks usage of the Agent Debug Logs export feature.';
};

type ChatDebugImportEvent = {
	fileSizeBytes: number;
	result: 'success' | 'fileTooLarge' | 'providerFailed';
};

type ChatDebugImportClassification = {
	fileSizeBytes: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; isMeasurement: true; comment: 'Size of the imported chat debug log file in bytes.' };
	result: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Outcome of the chat debug file import: success, fileTooLarge, or providerFailed.' };
	owner: 'vijayu';
	comment: 'Tracks usage of the Agent Debug Logs import feature and failure modes.';
};
