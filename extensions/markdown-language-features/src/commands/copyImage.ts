/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Command } from '../commandManager';
import { MarkdownPreviewManager } from '../preview/previewManager';

export class CopyImageCommand implements Command {
	public readonly id = '_markdown.copyImage';

	readonly #webviewManager: MarkdownPreviewManager;

	public constructor(
		webviewManager: MarkdownPreviewManager,
	) {
		logger.debug(`>>> Entering constructor(webviewManager=${webviewManager})`);
		this.#webviewManager = webviewManager;
		logger.debug(`<<< Exiting constructor(webviewManager=${webviewManager})`);
	}

	public execute(args: { id: string; resource: string }) {
		logger.debug(`>>> Entering execute(args=${args})`);
		const source = vscode.Uri.parse(args.resource);
		this.#webviewManager.findPreview(source)?.copyImage(args.id);
		logger.debug(`execute(args=${args}): source → ${source}`);
	}
}
