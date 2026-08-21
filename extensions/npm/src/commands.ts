/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";

import {
	detectNpmScriptsForFolder,
	findScriptAtPosition,
	runScript,
	IFolderTaskItem
} from './tasks';


export function runSelectedScript(context: vscode.ExtensionContext) {
	logger.debug(`>>> Entering runSelectedScript(context=${context})`);
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		return;
	}
	const document = editor.document;
	const contents = document.getText();
	logger.debug(`runSelectedScript(context=${context}): contents → ${contents}`);
	const script = findScriptAtPosition(editor.document, contents, editor.selection.anchor);
	logger.debug(`runSelectedScript(context=${context}): script → ${script}`);
	if (script) {
		runScript(context, script, document);
	} else {
		const message = vscode.l10n.t("Could not find a valid npm script at the selection.");
		vscode.window.showErrorMessage(message);
		logger.debug(`runSelectedScript(context=${context}): message → ${message}`);
	}
}

export async function selectAndRunScriptFromFolder(context: vscode.ExtensionContext, selectedFolders: vscode.Uri[]) {
	logger.debug(`>>> Entering selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders})`);
	if (selectedFolders.length === 0) {
		return;
	}
	const selectedFolder = selectedFolders[0];

	const taskList: IFolderTaskItem[] = await detectNpmScriptsForFolder(context, selectedFolder);

	if (taskList && taskList.length > 0) {
		const quickPick = vscode.window.createQuickPick<IFolderTaskItem>();
		logger.debug(`selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders}): quickPick → ${quickPick}`);
		quickPick.placeholder = 'Select an npm script to run in folder';
		quickPick.items = taskList;
		logger.debug(`selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders}): quickPick.placeholder → ${quickPick.placeholder}`);
		logger.debug(`selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders}): quickPick.items → ${quickPick.items}`);

		const toDispose: vscode.Disposable[] = [];

		const pickPromise = new Promise<IFolderTaskItem | undefined>((c) => {
			toDispose.push(quickPick.onDidAccept(() => {
				toDispose.forEach(d => d.dispose());
				c(quickPick.selectedItems[0]);
			}));
			toDispose.push(quickPick.onDidHide(() => {
				toDispose.forEach(d => d.dispose());
				c(undefined);
			}));
		});
		quickPick.show();
		logger.debug(`selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders}): pickPromise → ${pickPromise}`);
		const result = await pickPromise;
		logger.debug(`selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders}): result → ${result}`);
		quickPick.dispose();
		if (result) {
			vscode.tasks.executeTask(result.task);
		}
	}
	else {
		vscode.window.showInformationMessage(`No npm scripts found in ${selectedFolder.fsPath}`, { modal: true });
	}
	logger.debug(`<<< Exiting selectAndRunScriptFromFolder(context=${context},selectedFolders=${selectedFolders})`);
}
