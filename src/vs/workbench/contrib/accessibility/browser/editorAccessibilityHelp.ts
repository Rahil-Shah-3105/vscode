consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { AccessibilityHelpNLS } from '../../../../editor/common/standaloneStrings.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { AccessibilityHelpAction } from './accessibleViewActions.js';
import { ChatContextKeys } from '../../chat/common/actions/chatContextKeys.js';
import { HasSpeechProvider } from '../../speech/common/speechService.js';
import { CommentAccessibilityHelpNLS } from '../../comments/browser/commentsAccessibility.js';
import { CommentContextKeys } from '../../comments/common/commentContextKeys.js';
import { NEW_UNTITLED_FILE_COMMAND_ID } from '../../files/browser/fileConstants.js';
import { IAccessibleViewService, IAccessibleViewContentProvider, AccessibleViewProviderId, IAccessibleViewOptions, AccessibleViewType } from '../../../../platform/accessibility/browser/accessibleView.js';
import { AccessibilityVerbositySettingId } from './accessibilityConfiguration.js';
import { ctxHasEditorModification, ctxHasRequestInProgress } from '../../chat/browser/chatEditing/chatEditingEditorContextKeys.js';
import { IAccessibilityService } from '../../../../platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';

export class EditorAccessibilityHelpContribution extends Disposable {
	static ID: 'editorAccessibilityHelpContribution';
	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._register(AccessibilityHelpAction.addImplementation(90, 'editor', async accessor => {
			const codeEditorService = accessor.get(ICodeEditorService);
			consoleObservableLogger.debug(`constructor(): codeEditorService → ${codeEditorService}`);
			const accessibleViewService = accessor.get(IAccessibleViewService);
			consoleObservableLogger.debug(`constructor(): accessibleViewService → ${accessibleViewService}`);
			const instantiationService = accessor.get(IInstantiationService);
			consoleObservableLogger.debug(`constructor(): instantiationService → ${instantiationService}`);
			const commandService = accessor.get(ICommandService);
			consoleObservableLogger.debug(`constructor(): commandService → ${commandService}`);
			let codeEditor = codeEditorService.getActiveCodeEditor() || codeEditorService.getFocusedCodeEditor();
			consoleObservableLogger.debug(`constructor(): codeEditor → ${codeEditor}`);
			if (!codeEditor) {
				await commandService.executeCommand(NEW_UNTITLED_FILE_COMMAND_ID);
				codeEditor = codeEditorService.getActiveCodeEditor()!;
			}
			accessibleViewService.show(instantiationService.createInstance(EditorAccessibilityHelpProvider, codeEditor));
			consoleObservableLogger.debug('<<< Exiting constructor()');
		}));
	}
}

class EditorAccessibilityHelpProvider extends Disposable implements IAccessibleViewContentProvider {
	id = AccessibleViewProviderId.Editor;
	onClose() {
		consoleObservableLogger.debug('>>> Entering onClose()');
		this._editor.focus();
		consoleObservableLogger.debug('<<< Exiting onClose()');
	}
	options: IAccessibleViewOptions = { type: AccessibleViewType.Help, readMoreUrl: 'https://go.microsoft.com/fwlink/?linkid=851010' };
	verbositySettingKey = AccessibilityVerbositySettingId.Editor;
	constructor(
		private readonly _editor: ICodeEditor,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_keybindingService=${_keybindingService},_contextKeyService=${_contextKeyService},accessibilityService=${accessibilityService},_configurationService=${_configurationService})`);
	}

	provideContent(): string {
		const options = this._editor.getOptions();
		consoleObservableLogger.debug(`provideContent(): options → ${options}`);
		const content = [];

		if (options.get(EditorOption.inDiffEditor)) {
			consoleObservableLogger.debug('>>> Entering provideContent()');
			if (options.get(EditorOption.readOnly)) {
				content.push(AccessibilityHelpNLS.readonlyDiffEditor);
			} else {
				content.push(AccessibilityHelpNLS.editableDiffEditor);
			consoleObservableLogger.debug('<<< Exiting provideContent()');
			}
		} else {
			if (options.get(EditorOption.readOnly)) {
				content.push(AccessibilityHelpNLS.readonlyEditor);
			} else {
				content.push(AccessibilityHelpNLS.editableEditor);
			}
		}
		if (this.accessibilityService.isScreenReaderOptimized() && this._configurationService.getValue('accessibility.windowTitleOptimized')) {
			content.push(AccessibilityHelpNLS.defaultWindowTitleIncludesEditorState);
		} else {
			content.push(AccessibilityHelpNLS.defaultWindowTitleExcludingEditorState);
		}
		content.push(AccessibilityHelpNLS.toolbar);

		const chatEditInfo = getChatEditInfo(this._keybindingService, this._contextKeyService, this._editor);
		consoleObservableLogger.debug(`provideContent(): chatEditInfo → ${chatEditInfo}`);
		if (chatEditInfo) {
			content.push(chatEditInfo);
		}

		content.push(AccessibilityHelpNLS.listSignalSounds);
		content.push(AccessibilityHelpNLS.listAlerts);
		content.push(AccessibilityHelpNLS.announceCursorPosition);
		content.push(AccessibilityHelpNLS.focusNotifications);


		const chatCommandInfo = getChatCommandInfo(this._keybindingService, this._contextKeyService);
		consoleObservableLogger.debug(`provideContent(): chatCommandInfo → ${chatCommandInfo}`);
		if (chatCommandInfo) {
			content.push(chatCommandInfo);
		}

		const commentCommandInfo = getCommentCommandInfo(this._keybindingService, this._contextKeyService, this._editor);
		consoleObservableLogger.debug(`provideContent(): commentCommandInfo → ${commentCommandInfo}`);
		if (commentCommandInfo) {
			content.push(commentCommandInfo);
		}

		content.push(AccessibilityHelpNLS.suggestActions);
		content.push(AccessibilityHelpNLS.acceptSuggestAction);
		content.push(AccessibilityHelpNLS.toggleSuggestionFocus);

		if (!options.get(EditorOption.readOnly)) {
			const dictationInfo = getDictationInfo(this._contextKeyService);
			consoleObservableLogger.debug(`provideContent(): dictationInfo → ${dictationInfo}`);
			if (dictationInfo) {
				content.push(dictationInfo);
			}
		}

		if (options.get(EditorOption.stickyScroll).enabled) {
			content.push(AccessibilityHelpNLS.stickScroll);
		}

		if (options.get(EditorOption.tabFocusMode)) {
			content.push(AccessibilityHelpNLS.tabFocusModeOnMsg);
		} else {
			content.push(AccessibilityHelpNLS.tabFocusModeOffMsg);
		}
		content.push(AccessibilityHelpNLS.codeFolding);
		content.push(AccessibilityHelpNLS.intellisense);
		content.push(AccessibilityHelpNLS.showOrFocusHover);
		content.push(AccessibilityHelpNLS.goToSymbol);
		content.push(AccessibilityHelpNLS.startDebugging);
		content.push(AccessibilityHelpNLS.setBreakpoint);
		content.push(AccessibilityHelpNLS.debugExecuteSelection);
		content.push(AccessibilityHelpNLS.addToWatch);
		return content.join('\n');
	}
}

export function getCommentCommandInfo(keybindingService: IKeybindingService, contextKeyService: IContextKeyService, editor: ICodeEditor): string | undefined {
	const editorContext = contextKeyService.getContext(editor.getDomNode()!);
	consoleObservableLogger.debug(`getCommentCommandInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService},editor=${editor}): editorContext → ${editorContext}`);
	if (editorContext.getValue<boolean>(CommentContextKeys.activeEditorHasCommentingRange.key)) {
		consoleObservableLogger.debug(`>>> Entering getCommentCommandInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService},editor=${editor})`);
	consoleObservableLogger.debug(`<<< Exiting getCommentCommandInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService},editor=${editor})`);
		return [CommentAccessibilityHelpNLS.intro, CommentAccessibilityHelpNLS.addComment, CommentAccessibilityHelpNLS.nextCommentThread, CommentAccessibilityHelpNLS.previousCommentThread, CommentAccessibilityHelpNLS.nextRange, CommentAccessibilityHelpNLS.previousRange].join('\n');
	}
	return;
}

export function getChatCommandInfo(keybindingService: IKeybindingService, contextKeyService: IContextKeyService): string | undefined {
	if (ChatContextKeys.enabled.getValue(contextKeyService)) {
		consoleObservableLogger.debug(`>>> Entering getChatCommandInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService})`);
	consoleObservableLogger.debug(`<<< Exiting getChatCommandInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService})`);
		return [AccessibilityHelpNLS.quickChat, AccessibilityHelpNLS.startInlineChat].join('\n');
	}
	return;
}

export function getChatEditInfo(keybindingService: IKeybindingService, contextKeyService: IContextKeyService, editor: ICodeEditor): string | undefined {
	const editorContext = contextKeyService.getContext(editor.getDomNode()!);
	consoleObservableLogger.debug(`getChatEditInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService},editor=${editor}): editorContext → ${editorContext}`);
	if (editorContext.getValue<boolean>(ctxHasEditorModification.key)) {
		consoleObservableLogger.debug(`>>> Entering getChatEditInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService},editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting getChatEditInfo(keybindingService=${keybindingService},contextKeyService=${contextKeyService},editor=${editor})`);
		return AccessibilityHelpNLS.chatEditorModification + '\n' + AccessibilityHelpNLS.chatEditActions;
	} else if (editorContext.getValue<boolean>(ctxHasRequestInProgress.key)) {
		return AccessibilityHelpNLS.chatEditorRequestInProgress;
	}
	return;
}

export function getDictationInfo(contextKeyService: IContextKeyService): string | undefined {
	if (HasSpeechProvider.getValue(contextKeyService) ||
		(ChatContextKeys.enabled.getValue(contextKeyService) && ChatContextKeys.speechToTextConfigured.getValue(contextKeyService))) {
		consoleObservableLogger.debug(`>>> Entering getDictationInfo(contextKeyService=${contextKeyService})`);
	consoleObservableLogger.debug(`<<< Exiting getDictationInfo(contextKeyService=${contextKeyService})`);
		return AccessibilityHelpNLS.editorDictation;
	}
	return;
}
