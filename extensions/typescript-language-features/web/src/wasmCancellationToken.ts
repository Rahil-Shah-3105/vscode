/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type * as ts from 'typescript/lib/tsserverlibrary';
const logger = new Logger();

export class WasmCancellationToken implements ts.server.ServerCancellationToken {
	shouldCancel: (() => boolean) | undefined;
	currentRequestId: number | undefined = undefined;

	setRequest(requestId: number) {
		logger.debug(`>>> Entering setRequest(requestId=${requestId})`);
		this.currentRequestId = requestId;
		logger.debug(`setRequest(requestId=${requestId}): this.currentRequestId → ${this.currentRequestId}`);
	}

	resetRequest(requestId: number) {
		logger.debug(`>>> Entering resetRequest(requestId=${requestId})`);
		if (requestId === this.currentRequestId) {
			this.currentRequestId = undefined;
		} else {
			logger.debug(`resetRequest(requestId=${requestId}): this.currentRequestId → ${this.currentRequestId}`);
			logger.debug(`<<< Exiting resetRequest(requestId=${requestId})`);
			throw new Error(`Mismatched request id, expected ${this.currentRequestId} but got ${requestId}`);
		}
	}

	isCancellationRequested(): boolean {
		logger.debug('>>> Entering isCancellationRequested()');
		logger.debug('<<< Exiting isCancellationRequested()');
		return this.currentRequestId !== undefined && !!this.shouldCancel && this.shouldCancel();
	}
}
