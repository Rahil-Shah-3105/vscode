/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '../../../browser/editorExtensions.js';
import { InsertFinalNewLineCommand } from './insertFinalNewLineCommand.js';
import { EditorContextKeys } from '../../../common/editorContextKeys.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();

export class InsertFinalNewLineAction extends EditorAction {

	public static readonly ID = 'editor.action.insertFinalNewLine';

	constructor() {
		super({
			id: InsertFinalNewLineAction.ID,
			label: nls.localize2('insertFinalNewLine', "Insert Final New Line"),
			precondition: EditorContextKeys.writable
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public run(_accessor: ServicesAccessor, editor: ICodeEditor, args: unknown): void {
		const selection = editor.getSelection();
		consoleObservableLogger.debug(`run(_accessor=${_accessor},editor=${editor},args=${args}): selection → ${selection}`);
		if (selection === null) {
			consoleObservableLogger.debug(`>>> Entering run(_accessor=${_accessor},editor=${editor},args=${args})`);
			consoleObservableLogger.debug(`<<< Exiting run(_accessor=${_accessor},editor=${editor},args=${args})`);
			return;
		}

		const command = new InsertFinalNewLineCommand(selection);
		consoleObservableLogger.debug(`run(_accessor=${_accessor},editor=${editor},args=${args}): command → ${command}`);

		editor.pushUndoStop();
		editor.executeCommands(this.id, [command]);
		editor.pushUndoStop();
	}
}

registerEditorAction(InsertFinalNewLineAction);
