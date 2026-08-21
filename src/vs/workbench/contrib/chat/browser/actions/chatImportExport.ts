consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../../base/common/buffer.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { IFileDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { CHAT_CATEGORY } from './chatActions.js';
import { ChatViewPaneTarget, IChatWidgetService } from '../chat.js';
import { IChatEditorOptions } from '../widgetHosts/editor/chatEditor.js';
import { ChatEditorInput } from '../widgetHosts/editor/chatEditorInput.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { extractExportableSessionData, isExportableSessionData } from '../../common/model/chatModel.js';
import { IChatService } from '../../common/chatService/chatService.js';
import { URI } from '../../../../../base/common/uri.js';
import { revive } from '../../../../../base/common/marshalling.js';
import { ACTIVE_GROUP, PreferredGroup } from '../../../../services/editor/common/editorService.js';

const defaultFileName = 'chat.json';
const filters = [{ name: localize('chat.file.label', "Chat Session"), extensions: ['json'] }];

/**
 * Target location for importing a chat session.
 * - 'chatViewPane': Opens in the chat view pane (sidebar/panel)
 * - 'default': Opens in the active editor group
 */
export type ChatImportTarget = 'chatViewPane' | 'default';

export interface ChatImportOptions {
	inputPath?: URI;
	target?: ChatImportTarget;
}

export function registerChatExportActions() {
	consoleObservableLogger.debug('>>> Entering registerChatExportActions()');
	registerAction2(class ExportChatAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.export',
				category: CHAT_CATEGORY,
				title: localize2('chat.export.label', "Export Chat..."),
				precondition: ChatContextKeys.enabled,
				f1: true,
			});
		}
		async run(accessor: ServicesAccessor, outputPath?: URI) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},outputPath=${outputPath})`);
			const widgetService = accessor.get(IChatWidgetService);
			const fileDialogService = accessor.get(IFileDialogService);
			const fileService = accessor.get(IFileService);
			const chatService = accessor.get(IChatService);

			const widget = widgetService.lastFocusedWidget;
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): widget → ${widget}`);
			if (!widget || !widget.viewModel) {
				return;
			}

			if (!outputPath) {
				const defaultUri = joinPath(await fileDialogService.defaultFilePath(), defaultFileName);
				const result = await fileDialogService.showSaveDialog({
					defaultUri,
					filters
				});
				if (!result) {
					return;
				}
				outputPath = result;
			}

			const model = chatService.getSession(widget.viewModel.sessionResource);
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): model → ${model}`);
			if (!model) {
				return;
			}

			// Using toJSON on the model
			const content = VSBuffer.fromString(JSON.stringify(model.toExport(), undefined, 2));
			await fileService.writeFile(outputPath, content);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},outputPath=${outputPath})`);
		}
	});

	registerAction2(class ImportChatAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.import',
				title: localize2('chat.import.label', "Import Chat..."),
				category: CHAT_CATEGORY,
				precondition: ChatContextKeys.enabled,
				f1: true,
			});
		}
		async run(accessor: ServicesAccessor, opts?: ChatImportOptions) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},opts=${opts})`);
			const fileService = accessor.get(IFileService);
			const widgetService = accessor.get(IChatWidgetService);
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): widgetService → ${widgetService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): fileService → ${fileService}`);
			const chatService = accessor.get(IChatService);
			const fileDialogService = accessor.get(IFileDialogService);
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): fileDialogService → ${fileDialogService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): chatService → ${chatService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): fileService → ${fileService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): widgetService → ${widgetService}`);

			let inputPath = opts?.inputPath;
			if (!inputPath) {
				const defaultUri = joinPath(await fileDialogService.defaultFilePath(), defaultFileName);
				const result = await fileDialogService.showOpenDialog({
					defaultUri,
					canSelectFiles: true,
					filters
				});
				if (!result) {
					consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): defaultUri → ${defaultUri}`);
					return;
				}
				inputPath = result[0];
				consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): result → ${result}`);
			}

			consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): chatService → ${chatService}`);
			const content = await fileService.readFile(inputPath);
			consoleObservableLogger.debug(`run(accessor=${accessor},outputPath=${outputPath}): content → ${content}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): fileDialogService → ${fileDialogService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): inputPath → ${inputPath}`);
			try {
				const data = revive(JSON.parse(content.value.toString()));
				if (!isExportableSessionData(data)) {
					throw new Error('Invalid chat session data');
				}
				const importedData = extractExportableSessionData(data);
				consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): content → ${content}`);
				consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): data → ${data}`);
				consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): importedData → ${importedData}`);

				let sessionResource: URI;
				let resolvedTarget: typeof ChatViewPaneTarget | PreferredGroup;
				let options: IChatEditorOptions;

				if (opts?.target === 'chatViewPane') {
					const modelRef = chatService.loadSessionFromData(importedData, 'ChatImportExport#importToChatView');
					consoleObservableLogger.debug(`run(accessor=${accessor},opts=${opts}): modelRef → ${modelRef}`);
					try {
						sessionResource = modelRef.object.sessionResource;
						resolvedTarget = ChatViewPaneTarget;
						options = { pinned: true };
						await widgetService.openSession(sessionResource, resolvedTarget, options);
					} finally {
						modelRef.dispose();
					}
				} else {
					sessionResource = ChatEditorInput.getNewEditorUri();
					resolvedTarget = ACTIVE_GROUP;
					options = { target: { data: importedData }, pinned: true };
					await widgetService.openSession(sessionResource, resolvedTarget, options);
				}
			} catch (err) {
				consoleObservableLogger.error(`Exception in run(accessor=${accessor},opts=${opts}): ${(err as Error).message}`, err);
				consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},opts=${opts})`);
				throw err;
			}
		}
	});
	consoleObservableLogger.debug('<<< Exiting registerChatExportActions()');
}
