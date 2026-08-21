const logger = new VsCodeOutputLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Command } from '../commandManager';
import { MarkdownItEngine } from '../markdownEngine';
import { MarkdownPreviewManager } from '../preview/previewManager';

export class ReloadPlugins implements Command {
	public readonly id = 'markdown.api.reloadPlugins';

	readonly #webviewManager: MarkdownPreviewManager;
	readonly #engine: MarkdownItEngine;

	public constructor(
		webviewManager: MarkdownPreviewManager,
		engine: MarkdownItEngine,
	) {
		logger.debug(`>>> Entering constructor(webviewManager=${webviewManager},engine=${engine})`);
		this.#webviewManager = webviewManager;
		this.#engine = engine;
		logger.debug(`<<< Exiting constructor(webviewManager=${webviewManager},engine=${engine})`);
	}

	public execute(): void {
		logger.debug('>>> Entering execute()');
		this.#engine.reloadPlugins();
		this.#engine.cleanCache();
		this.#webviewManager.refresh();
		logger.debug('<<< Exiting execute()');
	}
}
