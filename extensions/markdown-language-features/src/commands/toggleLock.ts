const logger = new VsCodeOutputLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Command } from '../commandManager';
import { MarkdownPreviewManager } from '../preview/previewManager';

export class ToggleLockCommand implements Command {
	public readonly id = 'markdown.preview.toggleLock';

	readonly #previewManager: MarkdownPreviewManager;

	public constructor(
		previewManager: MarkdownPreviewManager
	) {
		logger.debug(`>>> Entering constructor(previewManager=${previewManager})`);
		this.#previewManager = previewManager;
		logger.debug(`<<< Exiting constructor(previewManager=${previewManager})`);
	}

	public execute() {
		logger.debug('>>> Entering execute()');
		this.#previewManager.toggleLock();
		logger.debug('<<< Exiting execute()');
	}
}
