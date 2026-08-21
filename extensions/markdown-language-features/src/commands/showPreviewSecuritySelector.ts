/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { Command } from '../commandManager';
import { MarkdownPreviewManager } from '../preview/previewManager';
import { PreviewSecuritySelector } from '../preview/security';
import { isMarkdownFile } from '../util/file';

export class ShowPreviewSecuritySelectorCommand implements Command {
	public readonly id = 'markdown.showPreviewSecuritySelector';

	readonly #previewSecuritySelector: PreviewSecuritySelector;
	readonly #previewManager: MarkdownPreviewManager;

	public constructor(
		previewSecuritySelector: PreviewSecuritySelector,
		previewManager: MarkdownPreviewManager
	) {
		logger.debug(`>>> Entering constructor(previewSecuritySelector=${previewSecuritySelector},previewManager=${previewManager})`);
		this.#previewSecuritySelector = previewSecuritySelector;
		this.#previewManager = previewManager;
		logger.debug(`<<< Exiting constructor(previewSecuritySelector=${previewSecuritySelector},previewManager=${previewManager})`);
	}

	public execute(resource: string | undefined) {
		logger.debug(`>>> Entering execute(resource=${resource})`);
		if (this.#previewManager.activePreviewResource) {
			this.#previewSecuritySelector.showSecuritySelectorForResource(this.#previewManager.activePreviewResource);
		} else if (resource) {
			const source = vscode.Uri.parse(resource);
			logger.debug(`execute(resource=${resource}): source → ${source}`);
			this.#previewSecuritySelector.showSecuritySelectorForResource(source.query ? vscode.Uri.parse(source.query) : source);
		} else if (vscode.window.activeTextEditor && isMarkdownFile(vscode.window.activeTextEditor.document)) {
			this.#previewSecuritySelector.showSecuritySelectorForResource(vscode.window.activeTextEditor.document.uri);
			logger.debug(`<<< Exiting execute(resource=${resource})`);
		}
	}
}
