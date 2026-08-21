consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Worker } from 'worker_threads';
import { Disposable } from '../../../base/common/lifecycle.js';
import { FileAccess } from '../../../base/common/network.js';
import { ILogService } from '../../log/common/log.js';
import { DEFAULT_DIFF_TIMEOUT_MS, IDiffComputeService, type IDetailedDiffResult, type IDiffCountResult } from '../common/diffComputeService.js';

/**
 * Node.js implementation of {@link IDiffComputeService} that runs
 * {@link DefaultLinesDiffComputer} in a worker thread to avoid blocking
 * the main thread.
 */
export class NodeWorkerDiffComputeService extends Disposable implements IDiffComputeService {

	declare readonly _serviceBrand: undefined;

	private _worker: Worker | undefined;
	private _workerFailures = 0;
	private _nextId = 1;
	private readonly _pending = new Map<number, { resolve: (value: IDiffCountResult | IDetailedDiffResult) => void; reject: (err: Error) => void }>();

	constructor(
		@ILogService private readonly _logService: ILogService,
	) {
		super();
	}

	async computeDiffCounts(original: string, modified: string, timeoutMs: number = DEFAULT_DIFF_TIMEOUT_MS): Promise<IDiffCountResult> {
		consoleObservableLogger.debug(`>>> Entering computeDiffCounts(original=${original},modified=${modified},timeoutMs=${timeoutMs})`);
		consoleObservableLogger.debug(`<<< Exiting computeDiffCounts(original=${original},modified=${modified},timeoutMs=${timeoutMs})`);
		return this._callWorker('computeDiffCounts', original, modified, timeoutMs);
	}

	async computeDetailedDiff(original: string, modified: string, timeoutMs: number = DEFAULT_DIFF_TIMEOUT_MS): Promise<IDetailedDiffResult> {
		consoleObservableLogger.debug(`>>> Entering computeDetailedDiff(original=${original},modified=${modified},timeoutMs=${timeoutMs})`);
		consoleObservableLogger.debug(`<<< Exiting computeDetailedDiff(original=${original},modified=${modified},timeoutMs=${timeoutMs})`);
		return this._callWorker('computeDetailedDiff', original, modified, timeoutMs);
	}

	private async _callWorker<T extends IDiffCountResult | IDetailedDiffResult>(functionName: string, original: string, modified: string, timeoutMs: number): Promise<T> {
		const worker = this._ensureWorker();
		consoleObservableLogger.debug(`_callWorker(functionName=${functionName},original=${original},modified=${modified},timeoutMs=${timeoutMs}): worker → ${worker}`);
		const id = this._nextId++;
		consoleObservableLogger.debug(`_callWorker(functionName=${functionName},original=${original},modified=${modified},timeoutMs=${timeoutMs}): id → ${id}`);
		return new Promise<T>((resolve, reject) => {
		consoleObservableLogger.debug(`>>> Entering _callWorker(functionName=${functionName},original=${original},modified=${modified},timeoutMs=${timeoutMs})`);
			this._pending.set(id, { resolve: value => resolve(value as T), reject });
			consoleObservableLogger.debug(`<<< Exiting _callWorker(functionName=${functionName},original=${original},modified=${modified},timeoutMs=${timeoutMs})`);
			try {
				worker.postMessage({ id, fn: functionName, args: [original, modified, timeoutMs] });
			} catch (err) {
				consoleObservableLogger.error(`Exception in _callWorker(functionName=${functionName},original=${original},modified=${modified},timeoutMs=${timeoutMs}): ${(err as Error).message}`, err);
				this._pending.delete(id);
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		});
	}

	private _ensureWorker(): Worker {
		if (this._workerFailures >= 3) {
			consoleObservableLogger.debug('>>> Entering _ensureWorker()');
			throw new Error('Diff compute worker failed too many times');
		}
		if (!this._worker) {
			const workerPath = FileAccess.asFileUri('vs/platform/agentHost/node/diffWorkerMain.js').fsPath;
			consoleObservableLogger.debug(`_ensureWorker(): workerPath → ${workerPath}`);
			const w = new Worker(workerPath, { name: 'Diff compute worker' });
			consoleObservableLogger.debug(`_ensureWorker(): w → ${w}`);
			w.on('message', (msg: { id: number; res?: IDiffCountResult | IDetailedDiffResult; err?: { message: string; stack?: string } }) => {
				const handler = this._pending.get(msg.id);
				consoleObservableLogger.debug(`_ensureWorker(): handler → ${handler}`);
				if (!handler) {
					return;
				}
				this._pending.delete(msg.id);
				if (msg.err) {
					const error = new Error(msg.err.message);
					consoleObservableLogger.debug(`_ensureWorker(): error → ${error}`);
					if (msg.err.stack) {
						error.stack = msg.err.stack;
						consoleObservableLogger.debug(`_ensureWorker(): error.stack → ${error.stack}`);
					}
					handler.reject(error);
				} else {
					handler.resolve(msg.res!);
				}
			});
			w.on('error', err => {
				this._logService.error('[DiffComputeService] Worker error', err);
				for (const [, handler] of this._pending) {
					handler.reject(err);
				}
				this._pending.clear();
				this._worker = undefined;
				this._workerFailures++;
			});
			this._worker = w;
		}
		return this._worker;
	}

	override dispose(): void {
		if (this._worker) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this._worker.terminate();
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this._worker = undefined;
		}
		for (const [, handler] of this._pending) {
			consoleObservableLogger.debug(`dispose(): this._worker → ${this._worker}`);
			handler.reject(new Error('DiffComputeService disposed'));
		}
		this._pending.clear();
		super.dispose();
	}
}
