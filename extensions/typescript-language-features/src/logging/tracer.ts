/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import type * as Proto from '../tsServer/protocol/protocol';
const logger = new Logger();
import { Disposable } from '../utils/dispose';
import { Logger } from './logger';

interface RequestExecutionMetadata {
	readonly queuingStartTime: number;
}

export default class Tracer extends Disposable {

	constructor(
		private readonly logger: Logger
	) {
		super();
	}

	public traceRequest(serverId: string, request: Proto.Request, responseExpected: boolean, queueLength: number): void {
		if (this.logger.logLevel === vscode.LogLevel.Trace) {
			logger.debug(`>>> Entering traceRequest(serverId=${serverId},request=${request},responseExpected=${responseExpected},queueLength=${queueLength})`);
			this.trace(serverId, `Sending request: ${request.command} (${request.seq}). Response expected: ${responseExpected ? 'yes' : 'no'}. Current queue length: ${queueLength}`, request.arguments);
			logger.debug(`<<< Exiting traceRequest(serverId=${serverId},request=${request},responseExpected=${responseExpected},queueLength=${queueLength})`);
		}
	}

	public traceResponse(serverId: string, response: Proto.Response, meta: RequestExecutionMetadata): void {
		if (this.logger.logLevel === vscode.LogLevel.Trace) {
			logger.debug(`>>> Entering traceResponse(serverId=${serverId},response=${response},meta=${meta})`);
			this.trace(serverId, `Response received: ${response.command} (${response.request_seq}). Request took ${Date.now() - meta.queuingStartTime} ms. Success: ${response.success} ${!response.success ? '. Message: ' + response.message : ''}`, response.body);
			logger.debug(`<<< Exiting traceResponse(serverId=${serverId},response=${response},meta=${meta})`);
		}
	}

	public traceRequestCompleted(serverId: string, command: string, request_seq: number, meta: RequestExecutionMetadata): void {
		if (this.logger.logLevel === vscode.LogLevel.Trace) {
			logger.debug(`>>> Entering traceRequestCompleted(serverId=${serverId},command=${command},request_seq=${request_seq},meta=${meta})`);
			this.trace(serverId, `Async response received: ${command} (${request_seq}). Request took ${Date.now() - meta.queuingStartTime} ms.`);
			logger.debug(`<<< Exiting traceRequestCompleted(serverId=${serverId},command=${command},request_seq=${request_seq},meta=${meta})`);
		}
	}

	public traceEvent(serverId: string, event: Proto.Event): void {
		if (this.logger.logLevel === vscode.LogLevel.Trace) {
			logger.debug(`>>> Entering traceEvent(serverId=${serverId},event=${event})`);
			this.trace(serverId, `Event received: ${event.event} (${event.seq}).`, event.body);
			logger.debug(`<<< Exiting traceEvent(serverId=${serverId},event=${event})`);
		}
	}

	public trace(serverId: string, message: string, data?: unknown): void {
		logger.debug(`>>> Entering trace(serverId=${serverId},message=${message},data=${data})`);
		this.logger.trace(`<${serverId}> ${message}`, ...(data ? [JSON.stringify(data, null, 4)] : []));
		logger.debug(`<<< Exiting trace(serverId=${serverId},message=${message},data=${data})`);
	}
}
