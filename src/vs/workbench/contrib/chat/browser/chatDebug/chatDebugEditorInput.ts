consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { registerIcon } from '../../../../../platform/theme/common/iconRegistry.js';
import { EditorInputCapabilities, IEditorSerializer, IUntypedEditorInput } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';

const chatDebugEditorIcon = registerIcon('chat-debug-editor-label-icon', Codicon.bug, localize('chatDebugEditorLabelIcon', 'Icon of the chat debug editor label.'));

export class ChatDebugEditorInput extends EditorInput {

	static readonly ID = 'workbench.editor.chatDebug';

	static readonly RESOURCE = URI.from({
		scheme: 'chat-debug',
		path: 'default'
	});

	private static _instance: ChatDebugEditorInput;
	static get instance() {
		consoleObservableLogger.debug('>>> Entering instance()');
		if (!ChatDebugEditorInput._instance || ChatDebugEditorInput._instance.isDisposed()) {
			ChatDebugEditorInput._instance = new ChatDebugEditorInput();
		}

		consoleObservableLogger.debug('<<< Exiting instance()');
		return ChatDebugEditorInput._instance;
	}

	override get typeId(): string { return ChatDebugEditorInput.ID; }

	override get editorId(): string | undefined { return ChatDebugEditorInput.ID; }

	override get capabilities(): EditorInputCapabilities { return EditorInputCapabilities.Readonly | EditorInputCapabilities.Singleton; }

	readonly resource = ChatDebugEditorInput.RESOURCE;

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return localize('chatDebugInputName', "Agent Debug Logs");
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return chatDebugEditorIcon;
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		if (super.matches(other)) {
			consoleObservableLogger.debug(`>>> Entering matches(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting matches(other=${other})`);
			return true;
		}

		return other instanceof ChatDebugEditorInput;
	}
}

export class ChatDebugEditorInputSerializer implements IEditorSerializer {

	canSerialize(editorInput: EditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering canSerialize(editorInput=${editorInput})`);
		consoleObservableLogger.debug(`<<< Exiting canSerialize(editorInput=${editorInput})`);
		return true;
	}

	serialize(editorInput: EditorInput): string {
		consoleObservableLogger.debug(`>>> Entering serialize(editorInput=${editorInput})`);
		consoleObservableLogger.debug(`<<< Exiting serialize(editorInput=${editorInput})`);
		return '';
	}

	deserialize(instantiationService: IInstantiationService): EditorInput {
		consoleObservableLogger.debug(`>>> Entering deserialize(instantiationService=${instantiationService})`);
		consoleObservableLogger.debug(`<<< Exiting deserialize(instantiationService=${instantiationService})`);
		return ChatDebugEditorInput.instance;
	}
}
