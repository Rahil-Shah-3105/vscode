consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { IChannel, IServerChannel } from '../../../base/parts/ipc/common/ipc.js';
import { ISandboxDependencyStatus, ISandboxHelperService, type IWindowsMxcConfig, IWindowsMxcFilesystemPolicy, type IWindowsMxcPolicyContainment, type IWindowsMxcSandboxPolicy } from './sandboxHelperService.js';

interface IBuildWindowsMxcSandboxPayloadArgs {
	commandLine: string;
	policy: IWindowsMxcSandboxPolicy;
	workingDirectory?: string;
	containerName?: string;
	containment?: IWindowsMxcPolicyContainment;
}

export const SANDBOX_HELPER_CHANNEL_NAME = 'sandboxHelper';

export class SandboxHelperChannel implements IServerChannel {

	constructor(private readonly service: ISandboxHelperService) { }

	listen<T>(_context: unknown, _event: string): Event<T> {
		consoleObservableLogger.debug(`>>> Entering listen(_context=${_context},_event=${_event})`);
		consoleObservableLogger.debug(`<<< Exiting listen(_context=${_context},_event=${_event})`);
		throw new Error('Invalid listen');
	}

	call<T>(_context: unknown, command: string, _arg?: unknown, _cancellationToken?: CancellationToken): Promise<T> {
		switch (command) {
			case 'checkSandboxDependencies':
				return this.service.checkSandboxDependencies() as Promise<T>;
			case 'getWindowsMxcFilesystemPolicy':
				return this.service.getWindowsMxcFilesystemPolicy() as Promise<T>;
			case 'getWindowsMxcEnvironment':
				return this.service.getWindowsMxcEnvironment() as Promise<T>;
			case 'buildWindowsMxcSandboxPayload': {
				const { commandLine, policy, workingDirectory, containerName, containment } = _arg as IBuildWindowsMxcSandboxPayloadArgs;
				return this.service.buildWindowsMxcSandboxPayload(commandLine, policy, workingDirectory, containerName, containment) as Promise<T>;
			}
		}

		consoleObservableLogger.debug(`<<< Exiting call(_context=${_context},command=${command},_arg=${_arg},_cancellationToken=<redacted>)`);
		throw new Error('Invalid call');
	}
}

export class SandboxHelperChannelClient implements ISandboxHelperService {
	declare readonly _serviceBrand: undefined;

	constructor(private readonly channel: IChannel) { }

	checkSandboxDependencies(): Promise<ISandboxDependencyStatus | undefined> {
		consoleObservableLogger.debug('>>> Entering checkSandboxDependencies()');
		consoleObservableLogger.debug('<<< Exiting checkSandboxDependencies()');
		return this.channel.call<ISandboxDependencyStatus | undefined>('checkSandboxDependencies');
	}

	getWindowsMxcFilesystemPolicy(): Promise<IWindowsMxcFilesystemPolicy | undefined> {
		consoleObservableLogger.debug('>>> Entering getWindowsMxcFilesystemPolicy()');
		consoleObservableLogger.debug('<<< Exiting getWindowsMxcFilesystemPolicy()');
		return this.channel.call<IWindowsMxcFilesystemPolicy | undefined>('getWindowsMxcFilesystemPolicy');
	}

	getWindowsMxcEnvironment(): Promise<string[] | undefined> {
		consoleObservableLogger.debug('>>> Entering getWindowsMxcEnvironment()');
		consoleObservableLogger.debug('<<< Exiting getWindowsMxcEnvironment()');
		return this.channel.call<string[] | undefined>('getWindowsMxcEnvironment');
	}

	buildWindowsMxcSandboxPayload(commandLine: string, policy: IWindowsMxcSandboxPolicy, workingDirectory?: string, containerName?: string, containment?: IWindowsMxcPolicyContainment): Promise<IWindowsMxcConfig | undefined> {
		consoleObservableLogger.debug(`>>> Entering buildWindowsMxcSandboxPayload(commandLine=${commandLine},policy=${policy},workingDirectory=${workingDirectory},containerName=${containerName},containment=${containment})`);
		consoleObservableLogger.debug(`<<< Exiting buildWindowsMxcSandboxPayload(commandLine=${commandLine},policy=${policy},workingDirectory=${workingDirectory},containerName=${containerName},containment=${containment})`);
		return this.channel.call<IWindowsMxcConfig | undefined>('buildWindowsMxcSandboxPayload', { commandLine, policy, workingDirectory, containerName, containment } satisfies IBuildWindowsMxcSandboxPayloadArgs);
	}
}
