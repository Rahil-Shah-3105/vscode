consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { resolveDefaultNewChatSessionType } from '../../common/constants.js';
import { getChatSessionType, getNewChatSessionResource } from '../../common/model/chatUri.js';
import { IChatEditorOptions } from '../widgetHosts/editor/chatEditor.js';
import { ChatEditorInput } from '../widgetHosts/editor/chatEditorInput.js';

export async function clearChatEditor(accessor: ServicesAccessor, chatEditorInput?: ChatEditorInput, targetSessionType?: string): Promise<void> {
	const editorService = accessor.get(IEditorService);
	consoleObservableLogger.debug(`clearChatEditor(accessor=${accessor},chatEditorInput=${chatEditorInput},targetSessionType=${targetSessionType}): editorService → ${editorService}`);

	if (!chatEditorInput) {
		consoleObservableLogger.debug(`>>> Entering clearChatEditor(accessor=${accessor},chatEditorInput=${chatEditorInput},targetSessionType=${targetSessionType})`);
		const editorInput = editorService.activeEditor;
		chatEditorInput = editorInput instanceof ChatEditorInput ? editorInput : undefined;
		consoleObservableLogger.debug(`<<< Exiting clearChatEditor(accessor=${accessor},chatEditorInput=${chatEditorInput},targetSessionType=${targetSessionType})`);
		consoleObservableLogger.debug(`clearChatEditor(accessor=${accessor},chatEditorInput=${chatEditorInput},targetSessionType=${targetSessionType}): editorInput → ${editorInput}`);
	}

	if (chatEditorInput instanceof ChatEditorInput) {
		const currentResource = chatEditorInput.sessionResource;
		const currentSessionType = currentResource ? getChatSessionType(currentResource) : undefined;
		const resolved = resolveDefaultNewChatSessionType(accessor, {
			explicitOverride: targetSessionType,
			currentSessionType,
		});
		const resource = getNewChatSessionResource(resolved.sessionType);
		consoleObservableLogger.debug(`clearChatEditor(accessor=${accessor},chatEditorInput=${chatEditorInput},targetSessionType=${targetSessionType}): currentSessionType → ${currentSessionType}`);
		consoleObservableLogger.debug(`clearChatEditor(accessor=${accessor},chatEditorInput=${chatEditorInput},targetSessionType=${targetSessionType}): resource → ${resource}`);

		// A chat editor can only be open in one group
		const identifier = editorService.findEditors(chatEditorInput.resource)[0];
		await editorService.replaceEditors([{
			editor: chatEditorInput,
			replacement: { resource, options: { pinned: true } satisfies IChatEditorOptions }
		}], identifier.groupId);
	}
}
