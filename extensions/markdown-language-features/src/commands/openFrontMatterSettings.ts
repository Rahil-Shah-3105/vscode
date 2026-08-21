/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Command } from '../commandManager';

export class OpenFrontMatterSettingsCommand implements Command {
	public readonly id = '_markdown.openFrontMatterSettings';

	public async execute() {
		logger.debug('>>> Entering execute()');
		await vscode.commands.executeCommand('workbench.action.openSettings', '@id:markdown.preview.frontMatter');
		logger.debug('<<< Exiting execute()');
	}
}
