/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../../nls.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { INotebookLoggingService } from '../../common/notebookLoggingService.js';
import { ILogger, ILoggerService } from '../../../../../platform/log/common/log.js';
import { windowLogGroup } from '../../../../services/log/common/logConstants.js';

const logChannelId = 'notebook.rendering';

export class NotebookLoggingService extends Disposable implements INotebookLoggingService {
	_serviceBrand: undefined;

	static ID: string = 'notebook';
	private readonly _logger: ILogger;

	constructor(
		@ILoggerService loggerService: ILoggerService,
	) {
		super();
		this._logger = this._register(loggerService.createLogger(logChannelId, { name: nls.localize('renderChannelName', "Notebook"), group: windowLogGroup }));
	}

	trace(category: string, output: string): void {
		_logger.debug(`>>> Entering trace(category=${category},output=${output})`);
		this._logger.trace(`[${category}] ${output}`);
		_logger.debug(`<<< Exiting trace(category=${category},output=${output})`);
	}

	debug(category: string, output: string): void {
		_logger.debug(`>>> Entering debug(category=${category},output=${output})`);
		this._logger.debug(`[${category}] ${output}`);
		_logger.debug(`<<< Exiting debug(category=${category},output=${output})`);
	}

	info(category: string, output: string): void {
		_logger.debug(`>>> Entering info(category=${category},output=${output})`);
		this._logger.info(`[${category}] ${output}`);
		_logger.debug(`<<< Exiting info(category=${category},output=${output})`);
	}

	warn(category: string, output: string): void {
		_logger.debug(`>>> Entering warn(category=${category},output=${output})`);
		this._logger.warn(`[${category}] ${output}`);
		_logger.debug(`<<< Exiting warn(category=${category},output=${output})`);
	}

	error(category: string, output: string): void {
		_logger.debug(`>>> Entering error(category=${category},output=${output})`);
		this._logger.error(`[${category}] ${output}`);
		_logger.debug(`<<< Exiting error(category=${category},output=${output})`);
	}
}

