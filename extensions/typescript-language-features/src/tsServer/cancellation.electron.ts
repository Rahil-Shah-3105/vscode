/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import Tracer from '../logging/tracer';
const logger = new Logger();
import { getTempFile } from '../utils/temp.electron';
import { OngoingRequestCanceller, OngoingRequestCancellerFactory } from './cancellation';

export class NodeRequestCanceller implements OngoingRequestCanceller {
	public readonly cancellationPipeName: string;

	public constructor(
		private readonly _serverId: string,
		private readonly _tracer: Tracer,
	) {
		logger.debug(`>>> Entering constructor(_serverId=${_serverId},_tracer=${_tracer})`);
		this.cancellationPipeName = getTempFile('tscancellation');
		logger.debug(`<<< Exiting constructor(_serverId=${_serverId},_tracer=${_tracer})`);
	}

	public tryCancelOngoingRequest(seq: number): boolean {
		if (!this.cancellationPipeName) {
			logger.debug(`>>> Entering tryCancelOngoingRequest(seq=${seq})`);
			logger.debug(`<<< Exiting tryCancelOngoingRequest(seq=${seq})`);
			return false;
		}
		this._tracer.trace(this._serverId, `TypeScript Server: trying to cancel ongoing request with sequence number ${seq}`);
		try {
			fs.writeFileSync(this.cancellationPipeName + seq, '');
		} catch {
			// noop
		}
		return true;
	}
}


export const nodeRequestCancellerFactory = new class implements OngoingRequestCancellerFactory {
	create(serverId: string, tracer: Tracer): OngoingRequestCanceller {
		logger.debug(`>>> Entering create(serverId=${serverId},tracer=${tracer})`);
		logger.debug(`<<< Exiting create(serverId=${serverId},tracer=${tracer})`);
		return new NodeRequestCanceller(serverId, tracer);
	}
};
