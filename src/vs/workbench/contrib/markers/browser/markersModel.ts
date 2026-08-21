consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isNonEmptyArray } from '../../../../base/common/arrays.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { IMatch } from '../../../../base/common/filters.js';
import { hash } from '../../../../base/common/hash.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { basename, extUri } from '../../../../base/common/resources.js';
import { splitLines } from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { IRange, Range } from '../../../../editor/common/core/range.js';
import { IMarker, IMarkerData, IRelatedInformation, MarkerSeverity } from '../../../../platform/markers/common/markers.js';
import { unsupportedSchemas } from '../../../../platform/markers/common/markerService.js';

export type MarkerElement = ResourceMarkers | Marker | RelatedInformation;

export function compareMarkersByUri(a: IMarker, b: IMarker) {
	consoleObservableLogger.debug(`>>> Entering compareMarkersByUri(a=${a},b=${b})`);
	consoleObservableLogger.debug(`<<< Exiting compareMarkersByUri(a=${a},b=${b})`);
	return extUri.compare(a.resource, b.resource);
}

function compareResourceMarkers(a: ResourceMarkers, b: ResourceMarkers): number {
	const [firstMarkerOfA] = a.markers;
	const [firstMarkerOfB] = b.markers;
	let res = 0;
	if (firstMarkerOfA && firstMarkerOfB) {
		consoleObservableLogger.debug(`>>> Entering compareResourceMarkers(a=${a},b=${b})`);
		res = MarkerSeverity.compare(firstMarkerOfA.marker.severity, firstMarkerOfB.marker.severity);
	}
	if (res === 0) {
		res = a.path.localeCompare(b.path) || a.name.localeCompare(b.name);
	}
	consoleObservableLogger.debug(`compareResourceMarkers(a=${a},b=${b}): res → ${res}`);
	return res;
}


export class ResourceMarkers {

	readonly path: string;

	readonly name: string;

	private _markersMap = new ResourceMap<Marker[]>();
	private _cachedMarkers: Marker[] | undefined;
	private _total: number = 0;

	constructor(readonly id: string, readonly resource: URI) {
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string},URI=${URI})`);
		this.path = this.resource.fsPath;
		this.name = basename(this.resource);
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},URI=${URI})`);
	}

	get markers(): readonly Marker[] {
		if (!this._cachedMarkers) {
			this._cachedMarkers = [...this._markersMap.values()].flat().sort(ResourceMarkers._compareMarkers);
		}
		return this._cachedMarkers;
	}

	has(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering has(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting has(uri=${uri})`);
		return this._markersMap.has(uri);
	}

	set(uri: URI, marker: Marker[]) {
		consoleObservableLogger.debug(`>>> Entering set(uri=${uri},marker=${marker})`);
		this.delete(uri);
		if (isNonEmptyArray(marker)) {
			this._markersMap.set(uri, marker);
			this._total += marker.length;
			this._cachedMarkers = undefined;
			consoleObservableLogger.debug(`set(uri=${uri},marker=${marker}): this._cachedMarkers → ${this._cachedMarkers}`);
		}
	}

	delete(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering delete(uri=${uri})`);
		const array = this._markersMap.get(uri);
		if (array) {
			consoleObservableLogger.debug(`delete(uri=${uri}): array → ${array}`);
			this._total -= array.length;
			this._cachedMarkers = undefined;
			this._markersMap.delete(uri);
			consoleObservableLogger.debug(`delete(uri=${uri}): this._cachedMarkers → ${this._cachedMarkers}`);
		}
	}

	get total() {
		consoleObservableLogger.debug('>>> Entering total()');
		consoleObservableLogger.debug('<<< Exiting total()');
		return this._total;
	}

	private static _compareMarkers(a: Marker, b: Marker): number {
		consoleObservableLogger.debug(`>>> Entering _compareMarkers(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting _compareMarkers(a=${a},b=${b})`);
		return MarkerSeverity.compare(a.marker.severity, b.marker.severity)
			|| extUri.compare(a.resource, b.resource)
			|| Range.compareRangesUsingStarts(a.marker, b.marker);
	}
}

export class Marker {

	get resource(): URI { return this.marker.resource; }
	get range(): IRange { return this.marker; }

	private _lines: string[] | undefined;
	get lines(): string[] {
		if (!this._lines) {
			this._lines = splitLines(this.marker.message);
		}
		return this._lines;
	}

	constructor(
		readonly id: string,
		readonly marker: IMarker,
		readonly relatedInformation: RelatedInformation[] = []
	) { }

	toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return JSON.stringify({
			...this.marker,
			resource: this.marker.resource.path,
			relatedInformation: this.relatedInformation.length ? this.relatedInformation.map(r => ({ ...r.raw, resource: r.raw.resource.path })) : undefined
		}, null, '\t');
	}
}

export class MarkerTableItem extends Marker {
	constructor(
		marker: Marker,
		readonly sourceMatches?: IMatch[],
		readonly codeMatches?: IMatch[],
		readonly messageMatches?: IMatch[],
		readonly fileMatches?: IMatch[]
	) {
		super(marker.id, marker.marker, marker.relatedInformation);
		consoleObservableLogger.debug(`>>> Entering constructor(marker=${marker},sourceMatches=${sourceMatches},codeMatches=${codeMatches},messageMatches=${messageMatches},fileMatches=${fileMatches})`);
	}
}

export class RelatedInformation {

	constructor(
		readonly id: string,
		readonly marker: IMarker,
		readonly raw: IRelatedInformation
	) { }
}

export interface MarkerChangesEvent {
	readonly added: Set<ResourceMarkers>;
	readonly removed: Set<ResourceMarkers>;
	readonly updated: Set<ResourceMarkers>;
}

export class MarkersModel {

	private cachedSortedResources: ResourceMarkers[] | undefined = undefined;

	private readonly _onDidChange = new Emitter<MarkerChangesEvent>();
	readonly onDidChange: Event<MarkerChangesEvent> = this._onDidChange.event;

	get resourceMarkers(): ResourceMarkers[] {
		if (!this.cachedSortedResources) {
			this.cachedSortedResources = [...this.resourcesByUri.values()].sort(compareResourceMarkers);
		}
		return this.cachedSortedResources;
	}

	private resourcesByUri: Map<string, ResourceMarkers>;

	constructor() {
		this.resourcesByUri = new Map<string, ResourceMarkers>();
	}

	reset(): void {
		const removed = new Set<ResourceMarkers>();
		consoleObservableLogger.debug(`reset(): removed → ${removed}`);
		consoleObservableLogger.debug('>>> Entering reset()');
		for (const resourceMarker of this.resourcesByUri.values()) {
			removed.add(resourceMarker);
		}
		this.resourcesByUri.clear();
		this._total = 0;
		this._onDidChange.fire({ removed, added: new Set<ResourceMarkers>(), updated: new Set<ResourceMarkers>() });
	}

	private _total: number = 0;
	get total(): number {
		return this._total;
	}

	getResourceMarkers(resource: URI): ResourceMarkers | null {
		consoleObservableLogger.debug(`>>> Entering getResourceMarkers(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getResourceMarkers(resource=${resource})`);
		return this.resourcesByUri.get(extUri.getComparisonKey(resource, true)) ?? null;
	}

	setResourceMarkers(resourcesMarkers: [URI, IMarker[]][]): void {
		const change: MarkerChangesEvent = { added: new Set(), removed: new Set(), updated: new Set() };
		for (const [resource, rawMarkers] of resourcesMarkers) {
		consoleObservableLogger.debug(`>>> Entering setResourceMarkers(resourcesMarkers=${resourcesMarkers})`);

			if (unsupportedSchemas.has(resource.scheme)) {
				continue;
			}

			const key = extUri.getComparisonKey(resource, true);
			consoleObservableLogger.warn(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): key → ${key}`);
			let resourceMarkers = this.resourcesByUri.get(key);
			consoleObservableLogger.debug(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): resourceMarkers → ${resourceMarkers}`);

			if (isNonEmptyArray(rawMarkers)) {
				// update, add
				if (!resourceMarkers) {
					const resourceMarkersId = this.id(resource.toString());
					consoleObservableLogger.debug(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): resourceMarkersId → ${resourceMarkersId}`);
					resourceMarkers = new ResourceMarkers(resourceMarkersId, resource.with({ fragment: null }));
					this.resourcesByUri.set(key, resourceMarkers);
					change.added.add(resourceMarkers);
				} else {
					change.updated.add(resourceMarkers);
				}
				// Deduplicate markers with identical source, code, severity, message
				// and range so that a diagnostic reported by both a task problem
				// matcher and a language extension is only shown once (#244424).
				const processedMarkerKeys = new Set<string>();
				consoleObservableLogger.debug(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): processedMarkerKeys → ${processedMarkerKeys}`);
				const markers: Marker[] = [];
				for (const rawMarker of rawMarkers) {
					const markerKey = IMarkerData.makeKey(rawMarker) + rawMarker.resource.toString();
					consoleObservableLogger.debug(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): markerKey → ${markerKey}`);
					if (processedMarkerKeys.has(markerKey)) {
						continue;
					}
					processedMarkerKeys.add(markerKey);

					const markerId = this.id(resourceMarkers!.id, markerKey, 0, rawMarker.resource.toString());
					consoleObservableLogger.debug(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): markerId → ${markerId}`);

					let relatedInformation: RelatedInformation[] | undefined = undefined;
					if (rawMarker.relatedInformation) {
						relatedInformation = rawMarker.relatedInformation.map((r, index) => new RelatedInformation(this.id(markerId, r.resource.toString(), r.startLineNumber, r.startColumn, r.endLineNumber, r.endColumn, index), rawMarker, r));
					}

					markers.push(new Marker(markerId, rawMarker, relatedInformation));
				}

				this._total -= resourceMarkers.total;
				resourceMarkers.set(resource, markers);
				this._total += resourceMarkers.total;

			} else if (resourceMarkers) {
				// clear
				this._total -= resourceMarkers.total;
				resourceMarkers.delete(resource);
				this._total += resourceMarkers.total;
				if (resourceMarkers.total === 0) {
					this.resourcesByUri.delete(key);
					change.removed.add(resourceMarkers);
				} else {
					change.updated.add(resourceMarkers);
				}
			}
		}

		this.cachedSortedResources = undefined;
		if (change.added.size || change.removed.size || change.updated.size) {
			consoleObservableLogger.debug(`setResourceMarkers(resourcesMarkers=${resourcesMarkers}): this.cachedSortedResources → ${this.cachedSortedResources}`);
			this._onDidChange.fire(change);
			consoleObservableLogger.debug(`<<< Exiting setResourceMarkers(resourcesMarkers=${resourcesMarkers})`);
		}
	}

	private id(...values: (string | number)[]): string {
		consoleObservableLogger.debug(`>>> Entering id(values=${values})`);
		consoleObservableLogger.debug(`<<< Exiting id(values=${values})`);
		return `${hash(values)}`;
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._onDidChange.dispose();
		this.resourcesByUri.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
