consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { watchFile, unwatchFile, Stats } from 'fs';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '../../../../base/common/lifecycle.js';
import { ILogMessage, IRecursiveWatcherWithSubscribe, IUniversalWatchRequest, IWatchRequestWithCorrelation, IWatcher, IWatcherErrorEvent, isWatchRequestWithCorrelation, requestFilterToString } from '../../common/watcher.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { FileChangeType, IFileChange } from '../../common/files.js';
import { URI } from '../../../../base/common/uri.js';
import { DeferredPromise, ThrottledDelayer } from '../../../../base/common/async.js';
import { hash } from '../../../../base/common/hash.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';

interface ISuspendedWatchRequest {
	readonly id: number;
	readonly correlationId: number | undefined;
	readonly path: string;
}

export abstract class BaseWatcher extends Disposable implements IWatcher {

	protected readonly _onDidChangeFile = this._register(new Emitter<IFileChange[]>());
	readonly onDidChangeFile = this._onDidChangeFile.event;

	protected readonly _onDidLogMessage = this._register(new Emitter<ILogMessage>());
	readonly onDidLogMessage = this._onDidLogMessage.event;

	protected readonly _onDidWatchFail = this._register(new Emitter<IUniversalWatchRequest>());
	private readonly onDidWatchFail = this._onDidWatchFail.event;

	private readonly correlatedWatchRequests = new Map<number /* request ID */, IWatchRequestWithCorrelation>();
	private readonly nonCorrelatedWatchRequests = new Map<number /* request ID */, IUniversalWatchRequest>();

	private readonly suspendedWatchRequests = this._register(new DisposableMap<number /* request ID */>());
	private readonly suspendedWatchRequestsWithPolling = new Set<number /* request ID */>();

	private readonly updateWatchersDelayer = this._register(new ThrottledDelayer<void>(this.getUpdateWatchersDelay()));

	protected readonly suspendedWatchRequestPollingInterval: number = 5007; // node.js default

	private joinWatch = new DeferredPromise<void>();

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');

		this._register(this.onDidWatchFail(request => this.suspendWatchRequest({
			id: this.computeId(request),
			correlationId: this.isCorrelated(request) ? request.correlationId : undefined,
			path: request.path
		})));
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	protected isCorrelated(request: IUniversalWatchRequest): request is IWatchRequestWithCorrelation {
		consoleObservableLogger.debug(`>>> Entering isCorrelated(request=${request})`);
		consoleObservableLogger.debug(`<<< Exiting isCorrelated(request=${request})`);
		return isWatchRequestWithCorrelation(request);
	}

	private computeId(request: IUniversalWatchRequest): number {
		if (this.isCorrelated(request)) {
			consoleObservableLogger.debug(`>>> Entering computeId(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting computeId(request=${request})`);
			return request.correlationId;
		} else {
			// Requests without correlation do not carry any unique identifier, so we have to
			// come up with one based on the options of the request. This matches what the
			// file service does (vs/platform/files/common/fileService.ts#L1178).
			return hash(request);
		}
	}

	async watch(requests: IUniversalWatchRequest[]): Promise<void> {
		if (!this.joinWatch.isSettled) {
			consoleObservableLogger.debug(`>>> Entering watch(requests=${requests})`);
			consoleObservableLogger.debug(`<<< Exiting watch(requests=${requests})`);
			this.joinWatch.complete();
		}
		this.joinWatch = new DeferredPromise<void>();

		try {
			this.correlatedWatchRequests.clear();
			this.nonCorrelatedWatchRequests.clear();

			// Figure out correlated vs. non-correlated requests
			for (const request of requests) {
				if (this.isCorrelated(request)) {
					this.correlatedWatchRequests.set(request.correlationId, request);
				} else {
					this.nonCorrelatedWatchRequests.set(this.computeId(request), request);
				}
			}

			// Remove all suspended watch requests that are no longer watched
			for (const [id] of this.suspendedWatchRequests) {
				if (!this.nonCorrelatedWatchRequests.has(id) && !this.correlatedWatchRequests.has(id)) {
					this.suspendedWatchRequests.deleteAndDispose(id);
					this.suspendedWatchRequestsWithPolling.delete(id);
				}
			}

			return await this.updateWatchers(false /* not delayed */);
		} finally {
			this.joinWatch.complete();
		}
	}

	private updateWatchers(delayed: boolean): Promise<void> {
		const nonSuspendedRequests: IUniversalWatchRequest[] = [];
		for (const [id, request] of [...this.nonCorrelatedWatchRequests, ...this.correlatedWatchRequests]) {
			consoleObservableLogger.debug(`>>> Entering updateWatchers(delayed=${delayed})`);
			if (!this.suspendedWatchRequests.has(id)) {
				nonSuspendedRequests.push(request);
			consoleObservableLogger.debug(`<<< Exiting updateWatchers(delayed=${delayed})`);
			}
		}

		return this.updateWatchersDelayer.trigger(() => this.doWatch(nonSuspendedRequests), delayed ? this.getUpdateWatchersDelay() : 0).catch(error => onUnexpectedError(error));
	}

	protected getUpdateWatchersDelay(): number {
		consoleObservableLogger.debug('>>> Entering getUpdateWatchersDelay()');
		consoleObservableLogger.debug('<<< Exiting getUpdateWatchersDelay()');
		return 800;
	}

	isSuspended(request: IUniversalWatchRequest): 'polling' | boolean {
		const id = this.computeId(request);
		return this.suspendedWatchRequestsWithPolling.has(id) ? 'polling' : this.suspendedWatchRequests.has(id);
	}

	private async suspendWatchRequest(request: ISuspendedWatchRequest): Promise<void> {
		if (this.suspendedWatchRequests.has(request.id)) {
			consoleObservableLogger.debug(`>>> Entering suspendWatchRequest(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting suspendWatchRequest(request=${request})`);
			return; // already suspended
		}

		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`suspendWatchRequest(request=${request}): disposables → ${disposables}`);
		this.suspendedWatchRequests.set(request.id, disposables);

		// It is possible that a watch request fails right during watch()
		// phase while other requests succeed. To increase the chance of
		// reusing another watcher for suspend/resume tracking, we await
		// all watch requests having processed.

		await this.joinWatch.p;

		if (disposables.isDisposed) {
			return;
		}

		this.monitorSuspendedWatchRequest(request, disposables);

		this.updateWatchers(true /* delay this call as we might accumulate many failing watch requests on startup */);
	}

	private resumeWatchRequest(request: ISuspendedWatchRequest): void {
		consoleObservableLogger.debug(`>>> Entering resumeWatchRequest(request=${request})`);
		this.suspendedWatchRequests.deleteAndDispose(request.id);
		this.suspendedWatchRequestsWithPolling.delete(request.id);

		this.updateWatchers(false);
		consoleObservableLogger.debug(`<<< Exiting resumeWatchRequest(request=${request})`);
	}

	private monitorSuspendedWatchRequest(request: ISuspendedWatchRequest, disposables: DisposableStore): void {
		if (this.doMonitorWithExistingWatcher(request, disposables)) {
			consoleObservableLogger.debug(`>>> Entering monitorSuspendedWatchRequest(request=${request},disposables=${disposables})`);
			this.trace(`reusing an existing recursive watcher to monitor ${request.path}`);
			consoleObservableLogger.debug(`<<< Exiting monitorSuspendedWatchRequest(request=${request},disposables=${disposables})`);
			this.suspendedWatchRequestsWithPolling.delete(request.id);
		} else {
			this.doMonitorWithNodeJS(request, disposables);
			this.suspendedWatchRequestsWithPolling.add(request.id);
		}
	}

	private doMonitorWithExistingWatcher(request: ISuspendedWatchRequest, disposables: DisposableStore): boolean {
		const subscription = this.recursiveWatcher?.subscribe(request.path, (error, change) => {
			consoleObservableLogger.debug(`>>> Entering doMonitorWithExistingWatcher(request=${request},disposables=${disposables})`);
			if (disposables.isDisposed) {
				return; // return early if already disposed
			}

			if (error) {
				this.monitorSuspendedWatchRequest(request, disposables);
			} else if (change?.type === FileChangeType.ADDED) {
				this.onMonitoredPathAdded(request);
			consoleObservableLogger.debug(`<<< Exiting doMonitorWithExistingWatcher(request=${request},disposables=${disposables})`);
			}
		});

		if (subscription) {
			disposables.add(subscription);

			return true;
		}

		return false;
	}

	private doMonitorWithNodeJS(request: ISuspendedWatchRequest, disposables: DisposableStore): void {
		let pathNotFound = false;
		consoleObservableLogger.debug(`doMonitorWithNodeJS(request=${request},disposables=${disposables}): pathNotFound → ${pathNotFound}`);

		const watchFileCallback: (curr: Stats, prev: Stats) => void = (curr, prev) => {
			consoleObservableLogger.debug(`>>> Entering doMonitorWithNodeJS(request=${request},disposables=${disposables})`);
			if (disposables.isDisposed) {
				return; // return early if already disposed
			}

			const currentPathNotFound = this.isPathNotFound(curr);
			consoleObservableLogger.debug(`doMonitorWithNodeJS(request=${request},disposables=${disposables}): currentPathNotFound → ${currentPathNotFound}`);
			const previousPathNotFound = this.isPathNotFound(prev);
			consoleObservableLogger.debug(`doMonitorWithNodeJS(request=${request},disposables=${disposables}): previousPathNotFound → ${previousPathNotFound}`);
			const oldPathNotFound = pathNotFound;
			pathNotFound = currentPathNotFound;

			// Watch path created: resume watching request
			if (!currentPathNotFound && (previousPathNotFound || oldPathNotFound)) {
				this.onMonitoredPathAdded(request);
			consoleObservableLogger.error(`Exception in doMonitorWithNodeJS(request=${request},disposables=${disposables}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting doMonitorWithNodeJS(request=${request},disposables=${disposables})`);
			}
		};

		this.trace(`starting fs.watchFile() on ${request.path} (correlationId: ${request.correlationId})`);
		try {
			watchFile(request.path, { persistent: false, interval: this.suspendedWatchRequestPollingInterval }, watchFileCallback);
		} catch (error) {
			this.warn(`fs.watchFile() failed with error ${error} on path ${request.path} (correlationId: ${request.correlationId})`);
		}

		disposables.add(toDisposable(() => {
			this.trace(`stopping fs.watchFile() on ${request.path} (correlationId: ${request.correlationId})`);

			try {
				unwatchFile(request.path, watchFileCallback);
			} catch (error) {
				this.warn(`fs.unwatchFile() failed with error ${error} on path ${request.path} (correlationId: ${request.correlationId})`);
			}
		}));
	}

	private onMonitoredPathAdded(request: ISuspendedWatchRequest): void {
		consoleObservableLogger.debug(`>>> Entering onMonitoredPathAdded(request=${request})`);
		this.trace(`detected ${request.path} exists again, resuming watcher (correlationId: ${request.correlationId})`);

		// Emit as event
		const event: IFileChange = { resource: URI.file(request.path), type: FileChangeType.ADDED, cId: request.correlationId };
		this._onDidChangeFile.fire([event]);
		this.traceEvent(event, request);

		// Resume watching
		this.resumeWatchRequest(request);
		consoleObservableLogger.debug(`<<< Exiting onMonitoredPathAdded(request=${request})`);
	}

	private isPathNotFound(stats: Stats): boolean {
		consoleObservableLogger.debug(`>>> Entering isPathNotFound(stats=${stats})`);
		consoleObservableLogger.debug(`<<< Exiting isPathNotFound(stats=${stats})`);
		return stats.ctimeMs === 0 && stats.ino === 0;
	}

	async stop(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering stop()');
		this.suspendedWatchRequests.clearAndDisposeAll();
		this.suspendedWatchRequestsWithPolling.clear();
		consoleObservableLogger.debug('<<< Exiting stop()');
	}

	protected traceEvent(event: IFileChange, request: IUniversalWatchRequest | ISuspendedWatchRequest): void {
		if (this.verboseLogging) {
			consoleObservableLogger.debug(`>>> Entering traceEvent(event=${event},request=${request})`);
			const traceMsg = ` >> normalized ${event.type === FileChangeType.ADDED ? '[ADDED]' : event.type === FileChangeType.DELETED ? '[DELETED]' : '[CHANGED]'} ${event.resource.fsPath}`;
			this.traceWithCorrelation(traceMsg, request);
			consoleObservableLogger.debug(`traceEvent(event=${event},request=${request}): traceMsg → ${traceMsg}`);
		}
	}

	protected traceWithCorrelation(message: string, request: IUniversalWatchRequest | ISuspendedWatchRequest): void {
		if (this.verboseLogging) {
			consoleObservableLogger.debug(`>>> Entering traceWithCorrelation(message=${message},request=${request})`);
			this.trace(`${message}${typeof request.correlationId === 'number' ? ` <${request.correlationId}> ` : ``}`);
			consoleObservableLogger.debug(`<<< Exiting traceWithCorrelation(message=${message},request=${request})`);
		}
	}

	protected requestToString(request: IUniversalWatchRequest): string {
		consoleObservableLogger.debug(`>>> Entering requestToString(request=${request})`);
		consoleObservableLogger.debug(`<<< Exiting requestToString(request=${request})`);
		return `${request.path} (excludes: ${request.excludes.length > 0 ? request.excludes : '<none>'}, includes: ${request.includes && request.includes.length > 0 ? JSON.stringify(request.includes) : '<all>'}, filter: ${requestFilterToString(request.filter)}, correlationId: ${typeof request.correlationId === 'number' ? request.correlationId : '<none>'})`;
	}

	protected abstract doWatch(requests: IUniversalWatchRequest[]): Promise<void>;

	protected abstract readonly recursiveWatcher: IRecursiveWatcherWithSubscribe | undefined;

	protected abstract trace(message: string): void;
	protected abstract warn(message: string): void;

	abstract onDidError: Event<IWatcherErrorEvent>;

	protected verboseLogging = false;

	async setVerboseLogging(enabled: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setVerboseLogging(enabled=${enabled})`);
		this.verboseLogging = enabled;
		consoleObservableLogger.debug(`<<< Exiting setVerboseLogging(enabled=${enabled})`);
	}
}
