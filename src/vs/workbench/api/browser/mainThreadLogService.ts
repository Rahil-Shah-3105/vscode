/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { ILoggerOptions, ILoggerResource, ILoggerService, ILogService, isLogLevel, log, LogLevel, LogLevelToString, parseLogLevel } from '../../../platform/log/common/log.js';
import { DisposableStore } from '../../../base/common/lifecycle.js';
import { ExtHostContext, MainThreadLoggerShape, MainContext } from '../common/extHost.protocol.js';
import { UriComponents, URI, UriDto } from '../../../base/common/uri.js';
import { ServicesAccessor } from '../../../platform/instantiation/common/instantiation.js';
import { CommandsRegistry } from '../../../platform/commands/common/commands.js';
import { IEnvironmentService } from '../../../platform/environment/common/environment.js';

@extHostNamedCustomer(MainContext.MainThreadLogger)
export class MainThreadLoggerService implements MainThreadLoggerShape {

	private readonly disposables = new DisposableStore();

	constructor(
		extHostContext: IExtHostContext,
		@ILoggerService private readonly loggerService: ILoggerService,
	) {
		logger.debug(`>>> Entering constructor(extHostContext=${extHostContext},loggerService=${loggerService})`);
		const proxy = extHostContext.getProxy(ExtHostContext.ExtHostLogLevelServiceShape);
		this.disposables.add(loggerService.onDidChangeLogLevel(arg => {
			logger.debug(`constructor(extHostContext=${extHostContext},loggerService=${loggerService}): proxy → ${proxy}`);
			if (isLogLevel(arg)) {
				proxy.$setLogLevel(arg);
			} else {
				proxy.$setLogLevel(arg[1], arg[0]);
			}
		logger.debug(`<<< Exiting constructor(extHostContext=${extHostContext},loggerService=${loggerService})`);
		}));
	}

	$log(file: UriComponents, messages: [LogLevel, string][]): void {
		const logger = this.loggerService.getLogger(URI.revive(file));
		logger.debug(`$log(file=${file},messages=${messages}): logger → ${logger}`);
		if (!logger) {
			logger.debug(`>>> Entering $log(file=${file},messages=${messages})`);
			logger.debug(`<<< Exiting $log(file=${file},messages=${messages})`);
			throw new Error('Create the logger before logging');
		}
		for (const [level, message] of messages) {
			log(logger, level, message);
		}
	}

	async $createLogger(file: UriComponents, options?: ILoggerOptions): Promise<void> {
		logger.debug(`>>> Entering $createLogger(file=${file},options=${options})`);
		this.loggerService.createLogger(URI.revive(file), options);
		logger.debug(`<<< Exiting $createLogger(file=${file},options=${options})`);
	}

	async $registerLogger(logResource: UriDto<ILoggerResource>): Promise<void> {
		logger.debug(`>>> Entering $registerLogger(logResource=${logResource})`);
		this.loggerService.registerLogger({
			...logResource,
			resource: URI.revive(logResource.resource)
		});
		logger.debug(`<<< Exiting $registerLogger(logResource=${logResource})`);
	}

	async $deregisterLogger(resource: UriComponents): Promise<void> {
		logger.debug(`>>> Entering $deregisterLogger(resource=${resource})`);
		this.loggerService.deregisterLogger(URI.revive(resource));
		logger.debug(`<<< Exiting $deregisterLogger(resource=${resource})`);
	}

	async $setVisibility(resource: UriComponents, visible: boolean): Promise<void> {
		logger.debug(`>>> Entering $setVisibility(resource=${resource},visible=${visible})`);
		this.loggerService.setVisibility(URI.revive(resource), visible);
		logger.debug(`<<< Exiting $setVisibility(resource=${resource},visible=${visible})`);
	}

	$flush(file: UriComponents): void {
		const logger = this.loggerService.getLogger(URI.revive(file));
		if (!logger) {
			logger.debug(`>>> Entering $flush(file=${file})`);
			throw new Error('Create the logger before flushing');
		}
		logger.flush();
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.disposables.dispose();
		logger.debug('<<< Exiting dispose()');
	}
}

// --- Internal commands to improve extension test runs

CommandsRegistry.registerCommand('_extensionTests.setLogLevel', function (accessor: ServicesAccessor, level: string) {
	const loggerService = accessor.get(ILoggerService);
	const environmentService = accessor.get(IEnvironmentService);

	logger.debug(`registerCommand(loggerService=${loggerService}): loggerService → ${loggerService}`);
	logger.debug(`registerCommand(loggerService=${loggerService}): environmentService → ${environmentService}`);
	if (environmentService.isExtensionDevelopment && !!environmentService.extensionTestsLocationURI) {
		const logLevel = parseLogLevel(level);
		logger.debug(`registerCommand(loggerService=${loggerService}): logLevel → ${logLevel}`);
		if (logLevel !== undefined) {
			loggerService.setLogLevel(logLevel);
			logger.debug(`<<< Exiting registerCommand(loggerService=${loggerService})`);
		}
	}
});

CommandsRegistry.registerCommand('_extensionTests.getLogLevel', function (accessor: ServicesAccessor) {
	const logService = accessor.get(ILogService);
	logger.debug(`registerCommand(logService=${logService}): logService → ${logService}`);

	return LogLevelToString(logService.getLevel());
});
