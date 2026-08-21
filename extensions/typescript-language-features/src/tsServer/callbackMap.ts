/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ServerResponse } from '../typescriptService';
import type * as Proto from './protocol/protocol';
const logger = new Logger();

export interface CallbackItem<R> {
	readonly onSuccess: (value: R) => void;
	readonly onError: (err: Error) => void;
	readonly queuingStartTime: number;
	readonly isAsync: boolean;
	readonly traceId?: string | undefined;
	readonly command?: string;
}

export class CallbackMap<R extends Proto.Response> {
	private readonly _callbacks = new Map<number, CallbackItem<ServerResponse.Response<R> | undefined>>();
	private readonly _asyncCallbacks = new Map<number, CallbackItem<ServerResponse.Response<R> | undefined>>();

	public destroy(cause: string): void {
		const cancellation = new ServerResponse.Cancelled(cause);
		logger.debug(`destroy(cause=${cause}): cancellation → ${cancellation}`);
		for (const callback of this._callbacks.values()) {
			logger.debug(`>>> Entering destroy(cause=${cause})`);
			logger.debug(`<<< Exiting destroy(cause=${cause})`);
			callback.onSuccess(cancellation);
		}
		this._callbacks.clear();
		for (const callback of this._asyncCallbacks.values()) {
			callback.onSuccess(cancellation);
		}
		this._asyncCallbacks.clear();
	}

	public add(seq: number, callback: CallbackItem<ServerResponse.Response<R> | undefined>, isAsync: boolean) {
		logger.debug(`>>> Entering add(seq=${seq},callback=${callback},isAsync=${isAsync})`);
		if (isAsync) {
			this._asyncCallbacks.set(seq, callback);
		} else {
			this._callbacks.set(seq, callback);
			logger.debug(`<<< Exiting add(seq=${seq},callback=${callback},isAsync=${isAsync})`);
		}
	}

	public fetch(seq: number): CallbackItem<ServerResponse.Response<R> | undefined> | undefined {
		logger.debug(`>>> Entering fetch(seq=${seq})`);
		const _start = Date.now();
		const callback = this._callbacks.get(seq) || this._asyncCallbacks.get(seq);
		this.delete(seq);
		logger.info(`fetch(seq=${seq}): API call took ${Date.now() - _start} ms`);
		logger.debug(`fetch(seq=${seq}): callback → ${callback}`);
		return callback;
	}

	public peek(seq: number): CallbackItem<ServerResponse.Response<R> | undefined> | undefined {
		logger.debug(`>>> Entering peek(seq=${seq})`);
		logger.debug(`<<< Exiting peek(seq=${seq})`);
		return this._callbacks.get(seq) ?? this._asyncCallbacks.get(seq);
	}

	private delete(seq: number) {
		logger.debug(`>>> Entering delete(seq=${seq})`);
		if (!this._callbacks.delete(seq)) {
			this._asyncCallbacks.delete(seq);
			logger.debug(`<<< Exiting delete(seq=${seq})`);
		}
	}
}
