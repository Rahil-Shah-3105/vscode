/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '../../../../editor/browser/editorExtensions.js';
import { EditorContextKeys } from '../../../../editor/common/editorContextKeys.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IExtensionsWorkbenchService } from '../../extensions/common/extensions.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { ILanguageFeaturesService } from '../../../../editor/common/services/languageFeatures.js';

registerEditorAction(class FormatDocumentMultipleAction extends EditorAction {

	constructor() {
		super({
			id: 'editor.action.formatDocument.none',
			label: nls.localize2('formatDocument.label.multiple', "Format Document"),
			precondition: ContextKeyExpr.and(EditorContextKeys.writable, EditorContextKeys.hasDocumentFormattingProvider.toNegated()),
			kbOpts: {
				kbExpr: EditorContextKeys.editorTextFocus,
				primary: KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF,
				linux: { primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyI },
				weight: KeybindingWeight.EditorContrib,
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor, editor: ICodeEditor): Promise<void> {
		if (!editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			return;
		}

		const commandService = accessor.get(ICommandService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): commandService → ${commandService}`);
		const extensionsWorkbenchService = accessor.get(IExtensionsWorkbenchService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): extensionsWorkbenchService → ${extensionsWorkbenchService}`);
		const notificationService = accessor.get(INotificationService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): notificationService → ${notificationService}`);
		const dialogService = accessor.get(IDialogService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): dialogService → ${dialogService}`);
		const languageFeaturesService = accessor.get(ILanguageFeaturesService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): languageFeaturesService → ${languageFeaturesService}`);

		const model = editor.getModel();
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): model → ${model}`);
		const formatterCount = languageFeaturesService.documentFormattingEditProvider.all(model).length;
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): formatterCount → ${formatterCount}`);

		if (formatterCount > 1) {
			return commandService.executeCommand('editor.action.formatDocument.multiple');
		} else if (formatterCount === 1) {
			return commandService.executeCommand('editor.action.formatDocument');
		} else if (model.isTooLargeForSyncing()) {
			notificationService.warn(nls.localize('too.large', "This file cannot be formatted because it is too large"));
		} else {
			const langName = model.getLanguageId();
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): langName → ${langName}`);
			const message = nls.localize('no.provider', "There is no formatter for '{0}' files installed.", langName);
			const { confirmed } = await dialogService.confirm({
				message,
				primaryButton: nls.localize({ key: 'install.formatter', comment: ['&& denotes a mnemonic'] }, "&&Install Formatter...")
			});
			if (confirmed) {
				consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): message → ${message}`);
				extensionsWorkbenchService.openSearch(`category:formatters ${langName}`);
			}
		}
	}
});
