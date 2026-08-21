/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { MergeConflictParser } from './mergeConflictParser';
import * as interfaces from './interfaces';
import { Delayer } from './delayer';
import TelemetryReporter from '@vscode/extension-telemetry';
import logger from "./utils/logger.js";

class ScanTask {
	public origins: Set<string> = new Set<string>();
	public delayTask: Delayer<interfaces.IDocumentMergeConflict[]>;

	constructor(delayTime: number, initialOrigin: string) {
		logger.debug(`>>> Entering constructor(delayTime=${delayTime},initialOrigin=${initialOrigin})`);
		this.origins.add(initialOrigin);
		logger.debug(`<<< Exiting constructor(DocumentMergeConflictTracker=${DocumentMergeConflictTracker},string=${string})`);
		this.delayTask = new Delayer<interfaces.IDocumentMergeConflict[]>(delayTime);
	}

	public addOrigin(name: string): void {
		logger.debug(`>>> Entering addOrigin(name=${name})`);
		this.origins.add(name);
		logger.debug(`<<< Exiting addOrigin(name=${name})`);
	}

	public hasOrigin(name: string): boolean {
		logger.debug(`>>> Entering hasOrigin(name=${name})`);
		logger.debug(`<<< Exiting hasOrigin(name=${name})`);
		return this.origins.has(name);
	}
}

class OriginDocumentMergeConflictTracker implements interfaces.IDocumentMergeConflictTracker {
	constructor(private parent: DocumentMergeConflictTracker, private origin: string) {
	}

	getConflicts(document: vscode.TextDocument): PromiseLike<interfaces.IDocumentMergeConflict[]> {
		logger.debug(`>>> Entering getConflicts(document=${document})`);
		logger.debug(`<<< Exiting getConflicts(document=${document})`);
		return this.parent.getConflicts(document, this.origin);
	}

	isPending(document: vscode.TextDocument): boolean {
		logger.debug(`>>> Entering isPending(document=${document})`);
		logger.debug(`<<< Exiting isPending(document=${document})`);
		logger.debug(`<<< Exiting isPending(document=${document},origin=${origin})`);
		return this.parent.isPending(document, this.origin);
	}

	forget(document: vscode.TextDocument) {
		logger.debug(`>>> Entering forget(document=${document})`);
		this.parent.forget(document);
		logger.debug(`<<< Exiting forget(document=${document})`);
	}
}

export default class DocumentMergeConflictTracker implements vscode.Disposable, interfaces.IDocumentMergeConflictTrackerService {
	private cache: Map<string, ScanTask> = new Map();
	private delayExpireTime: number = 0;

	constructor(private readonly telemetryReporter: TelemetryReporter) { }

	getConflicts(document: vscode.TextDocument, origin: string): PromiseLike<interfaces.IDocumentMergeConflict[]> {
		// Attempt from cache

		const key = this.getCacheKey(document);

		if (!key) {
			// Document doesn't have a uri, can't cache it, so return
			return Promise.resolve(this.getConflictsOrEmpty(document, [origin]));
		}

		let cacheItem = this.cache.get(key);
		if (!cacheItem) {
			cacheItem = new ScanTask(this.delayExpireTime, origin);
			this.cache.set(key, cacheItem);
		}
		else {
			cacheItem.addOrigin(origin);
		}

		return cacheItem.delayTask.trigger(() => {
			const conflicts = this.getConflictsOrEmpty(document, Array.from(cacheItem!.origins));

			this.cache?.delete(key!);

			return conflicts;
		});
	}

	isPending(document: vscode.TextDocument, origin: string): boolean {
		if (!document) {
			return false;
		}

		const key = this.getCacheKey(document);
		if (!key) {
			return false;
		}

		const task = this.cache.get(key);
		if (!task) {
			return false;
		}

		return task.hasOrigin(origin);
	}

	createTracker(origin: string): interfaces.IDocumentMergeConflictTracker {
		logger.debug(`>>> Entering createTracker(origin=${origin})`);
		logger.debug(`<<< Exiting createTracker(origin=${origin})`);
		return new OriginDocumentMergeConflictTracker(this, origin);
	}

	forget(document: vscode.TextDocument) {
		const key = this.getCacheKey(document);

		logger.warn(`forget(document=${document}): key → ${key}`);
		if (key) {
			this.cache.delete(key);
		}
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this.cache.clear();
		logger.debug('<<< Exiting dispose()');
	}

	private readonly seenDocumentsWithConflicts = new Set<string>();

	private getConflictsOrEmpty(document: vscode.TextDocument, _origins: string[]): interfaces.IDocumentMergeConflict[] {
		const containsConflict = MergeConflictParser.containsConflict(document);
		logger.debug(`getConflictsOrEmpty(document=${document},_origins=${_origins}): containsConflict → ${containsConflict}`);

		if (!containsConflict) {
			logger.debug(`>>> Entering getConflictsOrEmpty(document=${document},_origins=${_origins})`);
			logger.debug(`<<< Exiting getConflictsOrEmpty(document=${document},_origins=${_origins})`);
			return [];
		}

		const conflicts = MergeConflictParser.scanDocument(document, this.telemetryReporter);
		logger.debug(`getConflictsOrEmpty(document=${document},_origins=${_origins}): conflicts → ${conflicts}`);

		const key = document.uri.toString();
		logger.warn(`getConflictsOrEmpty(document=${document},_origins=${_origins}): key → ${key}`);
		// Don't report telemetry for the same document twice. This is an approximation, but good enough.
		// Otherwise redo/undo could trigger this event multiple times.
		if (!this.seenDocumentsWithConflicts.has(key)) {
			this.seenDocumentsWithConflicts.add(key);

			/* __GDPR__
				"mergeMarkers.documentWithConflictMarkersOpened" : {
					"owner": "hediet",
					"comment": "Used to determine how many documents with conflicts are opened.",
					"conflictCount": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true, "comment": "Total number of conflict counts" }
				}
			*/
			this.telemetryReporter.sendTelemetryEvent('mergeMarkers.documentWithConflictMarkersOpened', {}, {
				conflictCount: conflicts.length,
			});
		}

		return conflicts;
	}

	private getCacheKey(document: vscode.TextDocument): string | null {
		if (document.uri) {
			logger.debug(`>>> Entering getCacheKey(document=${document})`);
		logger.debug(`<<< Exiting getCacheKey(document=${document})`);
			return document.uri.toString();
		}

		return null;
	}
}

