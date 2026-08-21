/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '../../../../base/common/resources.js';
import { localize } from '../../../../nls.js';
import { IEnvironmentService } from '../../../../platform/environment/common/environment.js';
import { AbstractLogger, ILogger, ILoggerService } from '../../../../platform/log/common/log.js';
import { windowLogGroup } from '../../../services/log/common/logConstants.js';
import { IEditSessionsLogService, editSessionsLogId } from './editSessions.js';

export class EditSessionsLogService extends AbstractLogger implements IEditSessionsLogService {

	declare readonly _serviceBrand: undefined;
	private readonly logger: ILogger;

	constructor(
		@ILoggerService loggerService: ILoggerService,
		@IEnvironmentService environmentService: IEnvironmentService
	) {
		super();
		this.logger = this._register(loggerService.createLogger(joinPath(environmentService.logsHome, `${editSessionsLogId}.log`), { id: editSessionsLogId, name: localize('cloudChangesLog', "Cloud Changes"), group: windowLogGroup }));
	}

	trace(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering trace(message=${message},args=${args})`);
		this.logger.trace(message, ...args);
		logger.debug(`<<< Exiting trace(message=${message},args=${args})`);
	}

	debug(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering debug(message=${message},args=${args})`);
		this.logger.debug(message, ...args);
		logger.debug(`<<< Exiting debug(message=${message},args=${args})`);
	}

	info(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering info(message=${message},args=${args})`);
		this.logger.info(message, ...args);
		logger.debug(`<<< Exiting info(message=${message},args=${args})`);
	}

	warn(message: string, ...args: unknown[]): void {
		logger.debug(`>>> Entering warn(message=${message},args=${args})`);
		this.logger.warn(message, ...args);
		logger.debug(`<<< Exiting warn(message=${message},args=${args})`);
	}

	error(message: string | Error, ...args: unknown[]): void {
		logger.debug(`>>> Entering error(message=${message},args=${args})`);
		this.logger.error(message, ...args);
		logger.debug(`<<< Exiting error(message=${message},args=${args})`);
	}

	flush(): void {
		logger.debug('>>> Entering flush()');
		this.logger.flush();
		logger.debug('<<< Exiting flush()');
	}
}
