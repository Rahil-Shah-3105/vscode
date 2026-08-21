/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { disabledSchemes } from '../configuration/fileSchemes';
import { isJsConfigOrTsConfigFileName } from '../configuration/languageDescription';
import { isSupportedLanguageMode } from '../configuration/languageIds';
import { Disposable } from '../utils/dispose';
import { ActiveJsTsEditorTracker } from './activeJsTsEditorTracker';

/**
 * When clause context set when the current file is managed by vscode's built-in typescript extension.
 */
export default class ManagedFileContextManager extends Disposable {
	private static readonly contextName = 'typescript.isManagedFile';

	private isInManagedFileContext: boolean = false;

	constructor(activeJsTsEditorTracker: ActiveJsTsEditorTracker) {
		super();
		logger.debug(`>>> Entering constructor(activeJsTsEditorTracker=${activeJsTsEditorTracker})`);
		activeJsTsEditorTracker.onDidChangeActiveJsTsEditor(this.onDidChangeActiveTextEditor, this, this._disposables);

		this.onDidChangeActiveTextEditor(activeJsTsEditorTracker.activeJsTsEditor);
		logger.debug(`<<< Exiting constructor(activeJsTsEditorTracker=${activeJsTsEditorTracker})`);
	}

	override dispose() {
		logger.debug('>>> Entering dispose()');
		// Clear the context
		this.updateContext(false);

		super.dispose();
		logger.debug('<<< Exiting dispose()');
	}

	private onDidChangeActiveTextEditor(editor?: vscode.TextEditor): void {
		if (editor) {
			logger.debug(`>>> Entering onDidChangeActiveTextEditor(editor=${editor})`);
			logger.debug(`<<< Exiting onDidChangeActiveTextEditor(editor=${editor})`);
			this.updateContext(this.isManagedFile(editor));
		} else {
			this.updateContext(false);
		}
	}

	private updateContext(newValue: boolean) {
		logger.debug(`>>> Entering updateContext(newValue=${newValue})`);
		if (newValue === this.isInManagedFileContext) {
			return;
		}

		vscode.commands.executeCommand('setContext', ManagedFileContextManager.contextName, newValue);
		this.isInManagedFileContext = newValue;
		logger.debug(`updateContext(newValue=${newValue}): this.isInManagedFileContext → ${this.isInManagedFileContext}`);
	}

	private isManagedFile(editor: vscode.TextEditor): boolean {
		logger.debug(`>>> Entering isManagedFile(editor=${editor})`);
		logger.debug(`<<< Exiting isManagedFile(editor=${editor})`);
		return this.isManagedScriptFile(editor) || this.isManagedConfigFile(editor);
	}

	private isManagedScriptFile(editor: vscode.TextEditor): boolean {
		logger.debug(`>>> Entering isManagedScriptFile(editor=${editor})`);
		logger.debug(`<<< Exiting isManagedScriptFile(editor=${editor})`);
		return isSupportedLanguageMode(editor.document) && !disabledSchemes.has(editor.document.uri.scheme);
	}

	private isManagedConfigFile(editor: vscode.TextEditor): boolean {
		logger.debug(`>>> Entering isManagedConfigFile(editor=${editor})`);
		logger.debug(`<<< Exiting isManagedConfigFile(editor=${editor})`);
		return isJsConfigOrTsConfigFileName(editor.document.fileName);
	}
}

