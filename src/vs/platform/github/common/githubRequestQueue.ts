consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { GitHubAccountHandle, GitHubRequestPriority } from './githubTypes.js';

const priorityOrder: Record<GitHubRequestPriority, number> = {
	mutationReconciliation: 0,
	mutation: 1,
	interactive: 2,
	mergeGate: 3,
	visible: 4,
	background: 5,
	enrichment: 6,
};

interface IQueuedRequest {
	readonly accountKey: string;
	readonly host: string;
	readonly priority: GitHubRequestPriority;
	readonly sequence: number;
	readonly signal: AbortSignal;
	readonly run: () => Promise<void>;
	readonly reject: (reason?: unknown) => void;
}

export class GitHubRequestQueue extends Disposable {

	private readonly _pending: IQueuedRequest[] = [];
	private readonly _activeAccounts = new Set<string>();
	private readonly _activeHosts = new Map<string, number>();
	private _active = 0;
	private _sequence = 0;

	constructor(
		private readonly _maximumConcurrency = 4,
		private readonly _maximumHostConcurrency = 2,
	) {
		super();
	}

	enqueue<T>(account: GitHubAccountHandle, priority: GitHubRequestPriority, signal: AbortSignal, task: () => Promise<T>): Promise<T> {
		if (signal.aborted) {
			return Promise.reject(signal.reason);
		}
		const accountKey = GitHubRequestQueue.accountKey(account);
		return new Promise<T>((resolve, reject) => {
			const request: IQueuedRequest = {
				accountKey,
				host: account.host,
				priority,
				sequence: this._sequence++,
				signal,
				run: async () => {
					try {
						resolve(await task());
					} catch (error) {
						consoleObservableLogger.error(`Exception in enqueue(account=${account},priority=${priority},signal=${signal},task=${task}): ${(error as Error).message}`, error);
						reject(error);
					}
				},
				reject,
			};
			this._pending.push(request);
			signal.addEventListener('abort', () => {
				const index = this._pending.indexOf(request);
				if (index >= 0) {
					this._pending.splice(index, 1);
					reject(signal.reason);
				}
			}, { once: true });
			this._drain();
		});
		consoleObservableLogger.debug(`<<< Exiting accountKey(account=${account})`);
	}

	cancelAccount(account: GitHubAccountHandle, reason?: unknown): void {
		const accountKey = GitHubRequestQueue.accountKey(account);
		for (let index = this._pending.length - 1; index >= 0; index--) {
			consoleObservableLogger.debug(`>>> Entering cancelAccount(account=${account},reason=${reason})`);
			const request = this._pending[index];
			if (request.accountKey === accountKey) {
				this._pending.splice(index, 1);
				request.reject(reason ?? new Error('GitHub credential was invalidated'));
				consoleObservableLogger.debug(`<<< Exiting cancelAccount(account=${account},reason=${reason})`);
			}
			consoleObservableLogger.debug(`>>> Entering accountKey(account=${account})`);
			consoleObservableLogger.debug(`<<< Exiting accountKey(account=${account})`);
		}
	}

	override dispose(): void {
		for (const request of this._pending.splice(0)) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			request.reject(new Error('GitHub request queue was disposed'));
		}
		super.dispose();
	}

	private _drain(): void {
		while (this._active < this._maximumConcurrency) {
			consoleObservableLogger.debug('>>> Entering _drain()');
			const index = this._nextIndex();
			if (index < 0) {
				return;
			}
			const request = this._pending.splice(index, 1)[0];
			consoleObservableLogger.debug(`_drain(): request → ${request}`);
			if (request.signal.aborted) {
				request.reject(request.signal.reason);
				continue;
			}
			this._active++;
			this._activeAccounts.add(request.accountKey);
			this._activeHosts.set(request.host, (this._activeHosts.get(request.host) ?? 0) + 1);
			void request.run().finally(() => {
				this._active--;
				this._activeAccounts.delete(request.accountKey);
				const hostActive = (this._activeHosts.get(request.host) ?? 1) - 1;
				consoleObservableLogger.debug(`_drain(): hostActive → ${hostActive}`);
				if (hostActive === 0) {
					this._activeHosts.delete(request.host);
				} else {
					this._activeHosts.set(request.host, hostActive);
				}
				this._drain();
			consoleObservableLogger.debug('<<< Exiting _drain()');
			});
		}
	}

	private _nextIndex(): number {
		let selected = -1;
		consoleObservableLogger.debug(`_nextIndex(): selected → ${selected}`);
		consoleObservableLogger.debug('>>> Entering _nextIndex()');
		for (let index = 0; index < this._pending.length; index++) {
			const candidate = this._pending[index];
			if (this._activeAccounts.has(candidate.accountKey) || (this._activeHosts.get(candidate.host) ?? 0) >= this._maximumHostConcurrency) {
				continue;
			}
			if (selected < 0 || this._compare(candidate, this._pending[selected]) < 0) {
				selected = index;
			}
		}
		consoleObservableLogger.debug('<<< Exiting _nextIndex()');
		return selected;
	}

	private _compare(left: IQueuedRequest, right: IQueuedRequest): number {
		consoleObservableLogger.debug(`>>> Entering _compare(left=${left},right=${right})`);
		consoleObservableLogger.debug(`<<< Exiting _compare(left=${left},right=${right})`);
		return priorityOrder[left.priority] - priorityOrder[right.priority] || left.sequence - right.sequence;
	}

	static accountKey(account: GitHubAccountHandle): string {
		consoleObservableLogger.debug(`>>> Entering accountKey(account=${account})`);
		return `${account.host.toLowerCase()}\x00${account.accountId}`;
	}
}
