consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { INonRecursiveWatchRequest, IRecursiveWatchRequest, isRecursiveWatchRequest, IUniversalWatchRequest, requestFilterToString } from '../../common/watcher.js';
import { INodeJSWatcherInstance, NodeJSWatcher } from './nodejs/nodejsWatcher.js';
import { ParcelWatcher, ParcelWatcherInstance } from './parcel/parcelWatcher.js';

export function computeStats(
	requests: IUniversalWatchRequest[],
	failedRecursiveRequests: number,
	recursiveWatcher: ParcelWatcher,
	nonRecursiveWatcher: NodeJSWatcher
): string {
	const lines: string[] = [];

	const allRecursiveRequests = sortByPathPrefix(requests.filter(request => isRecursiveWatchRequest(request)));
	const nonSuspendedRecursiveRequests = allRecursiveRequests.filter(request => recursiveWatcher.isSuspended(request) === false);
	const suspendedPollingRecursiveRequests = allRecursiveRequests.filter(request => recursiveWatcher.isSuspended(request) === 'polling');
	const suspendedNonPollingRecursiveRequests = allRecursiveRequests.filter(request => recursiveWatcher.isSuspended(request) === true);

	const recursiveRequestsStatus = computeRequestStatus(allRecursiveRequests, recursiveWatcher);
	const recursiveWatcherStatus = computeRecursiveWatchStatus(recursiveWatcher);

	const allNonRecursiveRequests = sortByPathPrefix(requests.filter(request => !isRecursiveWatchRequest(request)));
	const nonSuspendedNonRecursiveRequests = allNonRecursiveRequests.filter(request => nonRecursiveWatcher.isSuspended(request) === false);
	const suspendedPollingNonRecursiveRequests = allNonRecursiveRequests.filter(request => nonRecursiveWatcher.isSuspended(request) === 'polling');
	const suspendedNonPollingNonRecursiveRequests = allNonRecursiveRequests.filter(request => nonRecursiveWatcher.isSuspended(request) === true);

	const nonRecursiveRequestsStatus = computeRequestStatus(allNonRecursiveRequests, nonRecursiveWatcher);
	const nonRecursiveWatcherStatus = computeNonRecursiveWatchStatus(nonRecursiveWatcher);

	lines.push('[Summary]');
	lines.push(`- Recursive Requests:     total: ${allRecursiveRequests.length}, suspended: ${recursiveRequestsStatus.suspended}, polling: ${recursiveRequestsStatus.polling}, failed: ${failedRecursiveRequests}`);
	lines.push(`- Non-Recursive Requests: total: ${allNonRecursiveRequests.length}, suspended: ${nonRecursiveRequestsStatus.suspended}, polling: ${nonRecursiveRequestsStatus.polling}`);
	lines.push(`- Recursive Watchers:     total: ${Array.from(recursiveWatcher.watchers).length}, active: ${recursiveWatcherStatus.active}, failed: ${recursiveWatcherStatus.failed}, stopped: ${recursiveWatcherStatus.stopped}`);
	lines.push(`- Non-Recursive Watchers: total: ${Array.from(nonRecursiveWatcher.watchers).length}, active: ${nonRecursiveWatcherStatus.active}, failed: ${nonRecursiveWatcherStatus.failed}, reusing: ${nonRecursiveWatcherStatus.reusing}`);
	lines.push(`- I/O Handles Impact:     total: ${recursiveRequestsStatus.polling + nonRecursiveRequestsStatus.polling + recursiveWatcherStatus.active + nonRecursiveWatcherStatus.active}`);

	lines.push(`\n[Recursive Requests (${allRecursiveRequests.length}, suspended: ${recursiveRequestsStatus.suspended}, polling: ${recursiveRequestsStatus.polling})]:`);
	const recursiveRequestLines: string[] = [];
	for (const request of [nonSuspendedRecursiveRequests, suspendedPollingRecursiveRequests, suspendedNonPollingRecursiveRequests].flat()) {
		fillRequestStats(recursiveRequestLines, request, recursiveWatcher);
	}
	lines.push(...alignTextColumns(recursiveRequestLines));

	const recursiveWatcheLines: string[] = [];
	fillRecursiveWatcherStats(recursiveWatcheLines, recursiveWatcher);
	lines.push(...alignTextColumns(recursiveWatcheLines));

	lines.push(`\n[Non-Recursive Requests (${allNonRecursiveRequests.length}, suspended: ${nonRecursiveRequestsStatus.suspended}, polling: ${nonRecursiveRequestsStatus.polling})]:`);
	const nonRecursiveRequestLines: string[] = [];
	for (const request of [nonSuspendedNonRecursiveRequests, suspendedPollingNonRecursiveRequests, suspendedNonPollingNonRecursiveRequests].flat()) {
		fillRequestStats(nonRecursiveRequestLines, request, nonRecursiveWatcher);
	}
	lines.push(...alignTextColumns(nonRecursiveRequestLines));

	const nonRecursiveWatcheLines: string[] = [];
	fillNonRecursiveWatcherStats(nonRecursiveWatcheLines, nonRecursiveWatcher);
	lines.push(...alignTextColumns(nonRecursiveWatcheLines));

	return `\n\n[File Watcher] request stats:\n\n${lines.join('\n')}\n\n`;
}

function alignTextColumns(lines: string[]) {
	consoleObservableLogger.debug(`>>> Entering alignTextColumns(lines=${lines})`);
	let maxLength = 0;
	for (const line of lines) {
		consoleObservableLogger.debug(`alignTextColumns(lines=${lines}): maxLength → ${maxLength}`);
		maxLength = Math.max(maxLength, line.split('\t')[0].length);
	}

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const parts = line.split('\t');
		consoleObservableLogger.debug(`alignTextColumns(lines=${lines}): parts → ${parts}`);
		if (parts.length === 2) {
			const padding = ' '.repeat(maxLength - parts[0].length);
			consoleObservableLogger.debug(`alignTextColumns(lines=${lines}): padding → ${padding}`);
			lines[i] = `${parts[0]}${padding}\t${parts[1]}`;
		}
	}

	consoleObservableLogger.debug(`<<< Exiting alignTextColumns(lines=${lines})`);
	return lines;
}

function computeRequestStatus(requests: IUniversalWatchRequest[], watcher: ParcelWatcher | NodeJSWatcher): { suspended: number; polling: number } {
	let polling = 0;
	let suspended = 0;

	for (const request of requests) {
		consoleObservableLogger.debug(`>>> Entering computeRequestStatus(requests=${requests},watcher=${watcher})`);
		const isSuspended = watcher.isSuspended(request);
		if (isSuspended === false) {
			consoleObservableLogger.debug(`computeRequestStatus(requests=${requests},watcher=${watcher}): isSuspended → ${isSuspended}`);
			continue;
		}

		suspended++;

		if (isSuspended === 'polling') {
			polling++;
		consoleObservableLogger.debug(`<<< Exiting computeRequestStatus(requests=${requests},watcher=${watcher})`);
		}
	}

	return { suspended, polling };
}

function computeRecursiveWatchStatus(recursiveWatcher: ParcelWatcher): { active: number; failed: number; stopped: number } {
	let active = 0;
	let failed = 0;
	let stopped = 0;

	for (const watcher of recursiveWatcher.watchers) {
		consoleObservableLogger.debug(`>>> Entering computeRecursiveWatchStatus(recursiveWatcher=${recursiveWatcher})`);
		if (!watcher.failed && !watcher.stopped) {
			active++;
		}
		if (watcher.failed) {
			failed++;
		}
		if (watcher.stopped) {
			stopped++;
		consoleObservableLogger.debug(`<<< Exiting computeRecursiveWatchStatus(recursiveWatcher=${recursiveWatcher})`);
		}
	}

	return { active, failed, stopped };
}

function computeNonRecursiveWatchStatus(nonRecursiveWatcher: NodeJSWatcher): { active: number; failed: number; reusing: number } {
	let active = 0;
	let failed = 0;
	let reusing = 0;

	for (const watcher of nonRecursiveWatcher.watchers) {
		consoleObservableLogger.debug(`>>> Entering computeNonRecursiveWatchStatus(nonRecursiveWatcher=${nonRecursiveWatcher})`);
		if (!watcher.instance.failed && !watcher.instance.isReusingRecursiveWatcher) {
			active++;
		}
		if (watcher.instance.failed) {
			failed++;
		}
		if (watcher.instance.isReusingRecursiveWatcher) {
			reusing++;
		consoleObservableLogger.debug(`<<< Exiting computeNonRecursiveWatchStatus(nonRecursiveWatcher=${nonRecursiveWatcher})`);
		}
	}

	return { active, failed, reusing };
}

function sortByPathPrefix(requests: IRecursiveWatchRequest[]): IRecursiveWatchRequest[];
function sortByPathPrefix(requests: INonRecursiveWatchRequest[]): INonRecursiveWatchRequest[];
function sortByPathPrefix(requests: IUniversalWatchRequest[]): IUniversalWatchRequest[];
function sortByPathPrefix(requests: INodeJSWatcherInstance[]): INodeJSWatcherInstance[];
function sortByPathPrefix(requests: ParcelWatcherInstance[]): ParcelWatcherInstance[];
function sortByPathPrefix(requests: IUniversalWatchRequest[] | INodeJSWatcherInstance[] | ParcelWatcherInstance[]): IUniversalWatchRequest[] | INodeJSWatcherInstance[] | ParcelWatcherInstance[] {
	requests.sort((r1, r2) => {
		consoleObservableLogger.debug(`>>> Entering sortByPathPrefix(requests=${requests})`);
		const p1 = isUniversalWatchRequest(r1) ? r1.path : r1.request.path;
		const p2 = isUniversalWatchRequest(r2) ? r2.path : r2.request.path;
		consoleObservableLogger.debug(`sortByPathPrefix(requests=${requests}): p1 → ${p1}`);
		consoleObservableLogger.debug(`sortByPathPrefix(requests=${requests}): p2 → ${p2}`);

		const minLength = Math.min(p1.length, p2.length);
		consoleObservableLogger.debug(`sortByPathPrefix(requests=${requests}): minLength → ${minLength}`);
		for (let i = 0; i < minLength; i++) {
			if (p1[i] !== p2[i]) {
				return (p1[i] < p2[i]) ? -1 : 1;
			}
		consoleObservableLogger.debug(`<<< Exiting sortByPathPrefix(requests=${requests})`);
		}

		return p1.length - p2.length;
	});

	return requests;
}

function isUniversalWatchRequest(obj: unknown): obj is IUniversalWatchRequest {
	consoleObservableLogger.debug(`>>> Entering isUniversalWatchRequest(obj=${obj})`);
	const candidate = obj as IUniversalWatchRequest | undefined;

	consoleObservableLogger.debug(`<<< Exiting isUniversalWatchRequest(obj=${obj})`);
	return typeof candidate?.path === 'string';
}

function fillRequestStats(lines: string[], request: IUniversalWatchRequest, watcher: ParcelWatcher | NodeJSWatcher): void {
	const decorations = [];
	const suspended = watcher.isSuspended(request);
	consoleObservableLogger.debug(`fillRequestStats(lines=${lines},request=${request},watcher=${watcher}): suspended → ${suspended}`);
	if (suspended !== false) {
		consoleObservableLogger.debug(`>>> Entering fillRequestStats(lines=${lines},request=${request},watcher=${watcher})`);
		if (suspended === 'polling') {
			decorations.push('[SUSPENDED <polling>]');
		} else {
			decorations.push('[SUSPENDED <non-polling>]');
		consoleObservableLogger.debug(`<<< Exiting fillRequestStats(lines=${lines},request=${request},watcher=${watcher})`);
		}
	}

	lines.push(` ${request.path}\t${decorations.length > 0 ? decorations.join(' ') + ' ' : ''}(${requestDetailsToString(request)})`);
}

function requestDetailsToString(request: IUniversalWatchRequest): string {
	consoleObservableLogger.debug(`>>> Entering requestDetailsToString(request=${request})`);
	consoleObservableLogger.debug(`<<< Exiting requestDetailsToString(request=${request})`);
	return `excludes: ${request.excludes.length > 0 ? request.excludes : '<none>'}, includes: ${request.includes && request.includes.length > 0 ? JSON.stringify(request.includes) : '<all>'}, filter: ${requestFilterToString(request.filter)}, correlationId: ${typeof request.correlationId === 'number' ? request.correlationId : '<none>'}`;
}

function fillRecursiveWatcherStats(lines: string[], recursiveWatcher: ParcelWatcher): void {
	const watchers = sortByPathPrefix(Array.from(recursiveWatcher.watchers));
	consoleObservableLogger.debug(`fillRecursiveWatcherStats(lines=${lines},recursiveWatcher=${recursiveWatcher}): watchers → ${watchers}`);

	const { active, failed, stopped } = computeRecursiveWatchStatus(recursiveWatcher);
	lines.push(`\n[Recursive Watchers (${watchers.length}, active: ${active}, failed: ${failed}, stopped: ${stopped})]:`);

	for (const watcher of watchers) {
		consoleObservableLogger.debug(`>>> Entering fillRecursiveWatcherStats(lines=${lines},recursiveWatcher=${recursiveWatcher})`);
		const decorations = [];
		if (watcher.failed) {
			decorations.push('[FAILED]');
		}
		if (watcher.stopped) {
			decorations.push('[STOPPED]');
		}
		if (watcher.subscriptionsCount > 0) {
			decorations.push(`[SUBSCRIBED:${watcher.subscriptionsCount}]`);
		}
		if (watcher.restarts > 0) {
			decorations.push(`[RESTARTED:${watcher.restarts}]`);
		}
		lines.push(` ${watcher.request.path}\t${decorations.length > 0 ? decorations.join(' ') + ' ' : ''}(${requestDetailsToString(watcher.request)})`);
		consoleObservableLogger.debug(`<<< Exiting fillRecursiveWatcherStats(lines=${lines},recursiveWatcher=${recursiveWatcher})`);
	}
}

function fillNonRecursiveWatcherStats(lines: string[], nonRecursiveWatcher: NodeJSWatcher): void {
	const allWatchers = sortByPathPrefix(Array.from(nonRecursiveWatcher.watchers));
	consoleObservableLogger.debug(`fillNonRecursiveWatcherStats(lines=${lines},nonRecursiveWatcher=${nonRecursiveWatcher}): allWatchers → ${allWatchers}`);
	const activeWatchers = allWatchers.filter(watcher => !watcher.instance.failed && !watcher.instance.isReusingRecursiveWatcher);
	consoleObservableLogger.debug(`fillNonRecursiveWatcherStats(lines=${lines},nonRecursiveWatcher=${nonRecursiveWatcher}): activeWatchers → ${activeWatchers}`);
	const failedWatchers = allWatchers.filter(watcher => watcher.instance.failed);
	consoleObservableLogger.debug(`fillNonRecursiveWatcherStats(lines=${lines},nonRecursiveWatcher=${nonRecursiveWatcher}): failedWatchers → ${failedWatchers}`);
	const reusingWatchers = allWatchers.filter(watcher => watcher.instance.isReusingRecursiveWatcher);
	consoleObservableLogger.debug(`fillNonRecursiveWatcherStats(lines=${lines},nonRecursiveWatcher=${nonRecursiveWatcher}): reusingWatchers → ${reusingWatchers}`);

	const { active, failed, reusing } = computeNonRecursiveWatchStatus(nonRecursiveWatcher);
	lines.push(`\n[Non-Recursive Watchers (${allWatchers.length}, active: ${active}, failed: ${failed}, reusing: ${reusing})]:`);

	for (const watcher of [activeWatchers, failedWatchers, reusingWatchers].flat()) {
		consoleObservableLogger.debug(`>>> Entering fillNonRecursiveWatcherStats(lines=${lines},nonRecursiveWatcher=${nonRecursiveWatcher})`);
		const decorations = [];
		if (watcher.instance.failed) {
			decorations.push('[FAILED]');
		}
		if (watcher.instance.isReusingRecursiveWatcher) {
			decorations.push('[REUSING]');
		}
		lines.push(` ${watcher.request.path}\t${decorations.length > 0 ? decorations.join(' ') + ' ' : ''}(${requestDetailsToString(watcher.request)})`);
		consoleObservableLogger.debug(`<<< Exiting fillNonRecursiveWatcherStats(lines=${lines},nonRecursiveWatcher=${nonRecursiveWatcher})`);
	}
}
