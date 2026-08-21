consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStringDictionary, INumberDictionary } from '../../../../base/common/collections.js';
import { URI } from '../../../../base/common/uri.js';
import { Event, Emitter } from '../../../../base/common/event.js';
import { IDisposable, DisposableStore, Disposable } from '../../../../base/common/lifecycle.js';

import { IModelService } from '../../../../editor/common/services/model.js';

import { ILineMatcher, createLineMatcher, ProblemMatcher, IProblemMatch, ApplyToKind, IWatchingPattern, getResource } from './problemMatcher.js';
import { IMarkerService, IMarkerData, MarkerSeverity, IMarker } from '../../../../platform/markers/common/markers.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { isWindows } from '../../../../base/common/platform.js';
import { ILogService } from '../../../../platform/log/common/log.js';

export const enum ProblemCollectorEventKind {
	BackgroundProcessingBegins = 'backgroundProcessingBegins',
	BackgroundProcessingEnds = 'backgroundProcessingEnds'
}

export interface IProblemCollectorEvent {
	kind: ProblemCollectorEventKind;
	capturedVariables?: ReadonlyMap<string, string>;
}

namespace IProblemCollectorEvent {
	export function create(kind: ProblemCollectorEventKind, capturedVariables?: ReadonlyMap<string, string>) {
		consoleObservableLogger.debug(`>>> Entering create(kind=${kind},capturedVariables=${capturedVariables})`);
		consoleObservableLogger.debug(`<<< Exiting create(kind=${kind},capturedVariables=${capturedVariables})`);
		return Object.freeze({ kind, capturedVariables });
	}
}

export interface IProblemMatcher {
	processLine(line: string): void;
}

export abstract class AbstractProblemCollector extends Disposable implements IDisposable {

	private matchers: INumberDictionary<ILineMatcher[]>;
	private activeMatcher: ILineMatcher | null;
	protected _numberOfMatches: number;
	private _maxMarkerSeverity?: MarkerSeverity;
	private buffer: string[];
	private bufferLength: number;
	private openModels: IStringDictionary<boolean>;
	protected readonly modelListeners = new DisposableStore();
	private tail: Promise<void> | undefined;

	// [owner] -> ApplyToKind
	protected applyToByOwner: Map<string, ApplyToKind>;
	// [owner] -> [resource] -> URI
	private resourcesToClean: Map<string, Map<string, URI>>;
	// [owner] -> [resource] -> [markerkey] -> markerData
	private markers: Map<string, Map<string, Map<string, IMarkerData>>>;
	// [owner] -> [resource] -> number;
	private deliveredMarkers: Map<string, Map<string, number>>;

	protected _onDidStateChange: Emitter<IProblemCollectorEvent>;

	protected readonly _onDidFindFirstMatch = this._register(new Emitter<void>());
	readonly onDidFindFirstMatch = this._onDidFindFirstMatch.event;

	protected readonly _onDidFindErrors = this._register(new Emitter<IMarker[]>());
	readonly onDidFindErrors = this._onDidFindErrors.event;

	protected readonly _onDidRequestInvalidateLastMarker = this._register(new Emitter<void>());
	readonly onDidRequestInvalidateLastMarker = this._onDidRequestInvalidateLastMarker.event;

	constructor(public readonly problemMatchers: ProblemMatcher[], protected markerService: IMarkerService, protected modelService: IModelService, fileService?: IFileService, protected readonly logService?: ILogService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService})`);
		this.matchers = Object.create(null);
		this.bufferLength = 1;
		problemMatchers.map(elem => createLineMatcher(elem, fileService, logService)).forEach((matcher) => {
			const length = matcher.matchLength;
			consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): this.bufferLength → ${this.bufferLength}`);
			if (length > this.bufferLength) {
				this.bufferLength = length;
			}
			let value = this.matchers[length];
			consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): value → ${value}`);
			if (!value) {
				value = [];
				this.matchers[length] = value;
			}
			value.push(matcher);
		});
		this.buffer = [];
		this.activeMatcher = null;
		consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): this.buffer → ${this.buffer}`);
		this._numberOfMatches = 0;
		this._maxMarkerSeverity = undefined;
		consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): this.activeMatcher → ${this.activeMatcher}`);
		this.openModels = Object.create(null);
		this.applyToByOwner = new Map<string, ApplyToKind>();
		for (const problemMatcher of problemMatchers) {
			const current = this.applyToByOwner.get(problemMatcher.owner);
			consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): current → ${current}`);
			consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): this._numberOfMatches → ${this._numberOfMatches}`);
			if (current === undefined) {
				this.applyToByOwner.set(problemMatcher.owner, problemMatcher.applyTo);
			} else {
				consoleObservableLogger.debug(`constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService}): this._maxMarkerSeverity → ${this._maxMarkerSeverity}`);
				this.applyToByOwner.set(problemMatcher.owner, this.mergeApplyTo(current, problemMatcher.applyTo));
			}
		}
		this.resourcesToClean = new Map<string, Map<string, URI>>();
		this.markers = new Map<string, Map<string, Map<string, IMarkerData>>>();
		this.deliveredMarkers = new Map<string, Map<string, number>>();
		this._register(this.modelService.onModelAdded((model) => {
			this.openModels[model.uri.toString()] = true;
		}, this, this.modelListeners));
		this._register(this.modelService.onModelRemoved((model) => {
			delete this.openModels[model.uri.toString()];
		}, this, this.modelListeners));
		this.modelService.getModels().forEach(model => this.openModels[model.uri.toString()] = true);

		this._onDidStateChange = this._register(new Emitter());
		consoleObservableLogger.debug(`<<< Exiting constructor(ProblemMatcher=${ProblemMatcher},IMarkerService=${IMarkerService},IModelService=${IModelService},fileService=${fileService},ILogService=${ILogService})`);
	}

	public get onDidStateChange(): Event<IProblemCollectorEvent> {
		return this._onDidStateChange.event;
	}

	public processLine(line: string) {
		consoleObservableLogger.debug(`>>> Entering processLine(line=${line})`);
		if (this.tail) {
			const oldTail = this.tail;
			this.tail = oldTail.then(() => {
				return this.processLineInternal(line);
			});
		} else {
			this.tail = this.processLineInternal(line);
			consoleObservableLogger.debug(`<<< Exiting processLine(line=${line})`);
		}
	}

	protected abstract processLineInternal(line: string): Promise<void>;

	public override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this.modelListeners.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
		consoleObservableLogger.debug(`>>> Entering processLineInternal(line=${line})`);
		consoleObservableLogger.debug(`processLineInternal(line=${line}): this._hasStarted → ${this._hasStarted}`);
		consoleObservableLogger.debug(`processLineInternal(line=${line}): this.currentOwner → ${this.currentOwner}`);
		consoleObservableLogger.debug(`processLineInternal(line=${line},recordLine=${recordLine}): this.currentResource → ${this.currentResource}`);
	}

	public get numberOfMatches(): number {
		return this._numberOfMatches;
	}

	public get maxMarkerSeverity(): MarkerSeverity | undefined {
		return this._maxMarkerSeverity;
	}

	protected tryFindMarker(line: string): IProblemMatch | null {
		let result: IProblemMatch | null = null;
		if (this.activeMatcher) {
			consoleObservableLogger.debug(`>>> Entering tryFindMarker(line=${line})`);
			result = this.activeMatcher.next(line);
			if (result) {
				this.captureMatch(result);
				return result;
			}
			this.clearBuffer();
			consoleObservableLogger.debug(`<<< Exiting tryFindMarker(line=${line})`);
			this.activeMatcher = null;
		}
		if (this.buffer.length < this.bufferLength) {
			consoleObservableLogger.debug(`tryFindMarker(line=${line}): this.activeMatcher → ${this.activeMatcher}`);
			this.buffer.push(line);
		} else {
			const end = this.buffer.length - 1;
			for (let i = 0; i < end; i++) {
				this.buffer[i] = this.buffer[i + 1];
			}
			this.buffer[end] = line;
		}

		result = this.tryMatchers();
		if (result) {
			this.clearBuffer();
		}
		return result;
	}

	protected async shouldApplyMatch(result: IProblemMatch): Promise<boolean> {
		switch (result.description.applyTo) {
			case ApplyToKind.allDocuments:
				return true;
			case ApplyToKind.openDocuments:
				return !!this.openModels[(await result.resource).toString()];
			case ApplyToKind.closedDocuments:
				return !this.openModels[(await result.resource).toString()];
			default:
				consoleObservableLogger.debug(`<<< Exiting shouldApplyMatch(result=${result})`);
				return true;
		}
	}

	private mergeApplyTo(current: ApplyToKind, value: ApplyToKind): ApplyToKind {
		if (current === value || current === ApplyToKind.allDocuments) {
			consoleObservableLogger.debug(`>>> Entering mergeApplyTo(current=${current},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting mergeApplyTo(current=${current},value=${value})`);
			return current;
		}
		return ApplyToKind.allDocuments;
	}

	private tryMatchers(): IProblemMatch | null {
		this.activeMatcher = null;
		const length = this.buffer.length;
		for (let startIndex = 0; startIndex < length; startIndex++) {
			consoleObservableLogger.debug('>>> Entering tryMatchers()');
			consoleObservableLogger.debug(`tryMatchers(): this.activeMatcher → ${this.activeMatcher}`);
			const candidates = this.matchers[length - startIndex];
			if (!candidates) {
				continue;
			}
			for (const matcher of candidates) {
				const result = matcher.handle(this.buffer, startIndex);
				consoleObservableLogger.debug(`tryMatchers(): result → ${result}`);
				if (result.match) {
					this.captureMatch(result.match);
					if (result.continue) {
						this.activeMatcher = matcher;
					}
					return result.match;
				}
			consoleObservableLogger.debug('<<< Exiting tryMatchers()');
			}
		}
		return null;
	}

	private captureMatch(match: IProblemMatch): void {
		this._numberOfMatches++;
		if (this._maxMarkerSeverity === undefined || match.marker.severity > this._maxMarkerSeverity) {
			consoleObservableLogger.debug(`>>> Entering captureMatch(match=${match})`);
			consoleObservableLogger.debug(`captureMatch(match=${match}): this._maxMarkerSeverity → ${this._maxMarkerSeverity}`);
			this._maxMarkerSeverity = match.marker.severity;
			consoleObservableLogger.debug(`<<< Exiting captureMatch(match=${match})`);
		}
	}

	private clearBuffer(): void {
		if (this.buffer.length > 0) {
			consoleObservableLogger.debug('>>> Entering clearBuffer()');
			consoleObservableLogger.debug(`clearBuffer(): this.buffer → ${this.buffer}`);
			this.buffer = [];
			consoleObservableLogger.debug('<<< Exiting clearBuffer()');
		}
	}

	protected recordResourcesToClean(owner: string): void {
		consoleObservableLogger.debug(`>>> Entering recordResourcesToClean(owner=${owner})`);
		const resourceSetToClean = this.getResourceSetToClean(owner);
		consoleObservableLogger.debug(`recordResourcesToClean(owner=${owner}): resourceSetToClean → ${resourceSetToClean}`);
		this.markerService.read({ owner: owner }).forEach(marker => resourceSetToClean.set(marker.resource.toString(), marker.resource));
		consoleObservableLogger.debug(`<<< Exiting recordResourcesToClean(owner=${owner})`);
	}

	protected recordResourceToClean(owner: string, resource: URI): void {
		consoleObservableLogger.debug(`>>> Entering recordResourceToClean(owner=${owner},resource=${resource})`);
		this.getResourceSetToClean(owner).set(resource.toString(), resource);
		consoleObservableLogger.debug(`<<< Exiting recordResourceToClean(owner=${owner},resource=${resource})`);
	}

	protected removeResourceToClean(owner: string, resource: string): void {
		consoleObservableLogger.debug(`>>> Entering removeResourceToClean(owner=${owner},resource=${resource})`);
		const resourceSet = this.resourcesToClean.get(owner);
		consoleObservableLogger.debug(`removeResourceToClean(owner=${owner},resource=${resource}): resourceSet → ${resourceSet}`);
		resourceSet?.delete(resource);
		consoleObservableLogger.debug(`<<< Exiting removeResourceToClean(owner=${owner},resource=${resource})`);
	}

	private getResourceSetToClean(owner: string): Map<string, URI> {
		let result = this.resourcesToClean.get(owner);
		consoleObservableLogger.debug(`getResourceSetToClean(owner=${owner}): result → ${result}`);
		if (!result) {
			consoleObservableLogger.debug(`>>> Entering getResourceSetToClean(owner=${owner})`);
			result = new Map<string, URI>();
			consoleObservableLogger.debug(`<<< Exiting getResourceSetToClean(owner=${owner})`);
			this.resourcesToClean.set(owner, result);
		}
		return result;
	}

	protected cleanAllMarkers(): void {
		this.resourcesToClean.forEach((value, owner) => {
			consoleObservableLogger.debug('>>> Entering cleanAllMarkers()');
			consoleObservableLogger.debug('<<< Exiting cleanAllMarkers()');
			this._cleanMarkers(owner, value);
		});
		this.resourcesToClean = new Map<string, Map<string, URI>>();
	}

	protected cleanMarkers(owner: string): void {
		const toClean = this.resourcesToClean.get(owner);
		consoleObservableLogger.debug(`cleanMarkers(owner=${owner}): toClean → ${toClean}`);
		if (toClean) {
			consoleObservableLogger.debug(`>>> Entering cleanMarkers(owner=${owner})`);
			this._cleanMarkers(owner, toClean);
			this.resourcesToClean.delete(owner);
			consoleObservableLogger.debug(`<<< Exiting cleanMarkers(owner=${owner})`);
		}
	}

	private _cleanMarkers(owner: string, toClean: Map<string, URI>): void {
		const uris: URI[] = [];
		const applyTo = this.applyToByOwner.get(owner);
		toClean.forEach((uri, uriAsString) => {
			consoleObservableLogger.debug(`>>> Entering _cleanMarkers(owner=${owner},toClean=${toClean})`);
			if (
				applyTo === ApplyToKind.allDocuments ||
				(applyTo === ApplyToKind.openDocuments && this.openModels[uriAsString]) ||
				(applyTo === ApplyToKind.closedDocuments && !this.openModels[uriAsString])
			) {
				uris.push(uri);
			}
		});
		this.markerService.remove(owner, uris);
	}

	protected recordMarker(marker: IMarkerData, owner: string, resourceAsString: string): void {
		let markersPerOwner = this.markers.get(owner);
		consoleObservableLogger.debug(`recordMarker(marker=${marker},owner=${owner},resourceAsString=${resourceAsString}): markersPerOwner → ${markersPerOwner}`);
		if (!markersPerOwner) {
			consoleObservableLogger.debug(`>>> Entering recordMarker(marker=${marker},owner=${owner},resourceAsString=${resourceAsString})`);
			markersPerOwner = new Map<string, Map<string, IMarkerData>>();
			consoleObservableLogger.debug(`<<< Exiting recordMarker(marker=${marker},owner=${owner},resourceAsString=${resourceAsString})`);
			this.markers.set(owner, markersPerOwner);
		}
		let markersPerResource = markersPerOwner.get(resourceAsString);
		consoleObservableLogger.debug(`recordMarker(marker=${marker},owner=${owner},resourceAsString=${resourceAsString}): markersPerResource → ${markersPerResource}`);
		if (!markersPerResource) {
			markersPerResource = new Map<string, IMarkerData>();
			markersPerOwner.set(resourceAsString, markersPerResource);
		}
		const key = IMarkerData.makeKeyOptionalMessage(marker, false);
		consoleObservableLogger.warn(`recordMarker(marker=${marker},owner=${owner},resourceAsString=${resourceAsString}): key → ${key}`);
		let existingMarker;
		if (!markersPerResource.has(key)) {
			markersPerResource.set(key, marker);
		} else if (((existingMarker = markersPerResource.get(key)) !== undefined) && (existingMarker.message.length < marker.message.length) && isWindows) {
			// Most likely https://github.com/microsoft/vscode/issues/77475
			// Heuristic dictates that when the key is the same and message is smaller, we have hit this limitation.
			markersPerResource.set(key, marker);
		}
	}

	protected reportMarkers(): void {
		this.markers.forEach((markersPerOwner, owner) => {
			consoleObservableLogger.debug('>>> Entering reportMarkers()');
			const deliveredMarkersPerOwner = this.getDeliveredMarkersPerOwner(owner);
			markersPerOwner.forEach((markers, resource) => {
				consoleObservableLogger.debug(`reportMarkers(): deliveredMarkersPerOwner → ${deliveredMarkersPerOwner}`);
				this.deliverMarkersPerOwnerAndResourceResolved(owner, resource, markers, deliveredMarkersPerOwner);
			});
		});
	}

	protected deliverMarkersPerOwnerAndResource(owner: string, resource: string): void {
		const markersPerOwner = this.markers.get(owner);
		consoleObservableLogger.debug(`deliverMarkersPerOwnerAndResource(owner=${owner},resource=${resource}): markersPerOwner → ${markersPerOwner}`);
		if (!markersPerOwner) {
			consoleObservableLogger.debug(`>>> Entering deliverMarkersPerOwnerAndResource(owner=${owner},resource=${resource})`);
			return;
		}
		const deliveredMarkersPerOwner = this.getDeliveredMarkersPerOwner(owner);
		consoleObservableLogger.debug(`deliverMarkersPerOwnerAndResource(owner=${owner},resource=${resource}): deliveredMarkersPerOwner → ${deliveredMarkersPerOwner}`);
		const markersPerResource = markersPerOwner.get(resource);
		if (!markersPerResource) {
			return;
		}
		this.deliverMarkersPerOwnerAndResourceResolved(owner, resource, markersPerResource, deliveredMarkersPerOwner);
		consoleObservableLogger.debug(`deliverMarkersPerOwnerAndResource(owner=${owner},resource=${resource}): markersPerResource → ${markersPerResource}`);
	}

	private deliverMarkersPerOwnerAndResourceResolved(owner: string, resource: string, markers: Map<string, IMarkerData>, reported: Map<string, number>): void {
		if (markers.size !== reported.get(resource)) {
			consoleObservableLogger.debug(`>>> Entering deliverMarkersPerOwnerAndResourceResolved(owner=${owner},resource=${resource},markers=${markers},reported=${reported})`);
			const toSet: IMarkerData[] = [];
			markers.forEach(value => toSet.push(value));
			this.markerService.changeOne(owner, URI.parse(resource), toSet);
			reported.set(resource, markers.size);
			consoleObservableLogger.debug(`<<< Exiting deliverMarkersPerOwnerAndResourceResolved(owner=${owner},resource=${resource},markers=${markers},reported=${reported})`);
		}
	}

	private getDeliveredMarkersPerOwner(owner: string): Map<string, number> {
		let result = this.deliveredMarkers.get(owner);
		consoleObservableLogger.debug(`getDeliveredMarkersPerOwner(owner=${owner}): result → ${result}`);
		if (!result) {
			consoleObservableLogger.debug(`>>> Entering getDeliveredMarkersPerOwner(owner=${owner})`);
			result = new Map<string, number>();
			consoleObservableLogger.debug(`<<< Exiting getDeliveredMarkersPerOwner(owner=${owner})`);
			this.deliveredMarkers.set(owner, result);
		}
		return result;
	}

	protected cleanMarkerCaches(): void {
		consoleObservableLogger.debug('>>> Entering cleanMarkerCaches()');
		this._numberOfMatches = 0;
		this._maxMarkerSeverity = undefined;
		this.markers.clear();
		consoleObservableLogger.debug(`cleanMarkerCaches(): this._numberOfMatches → ${this._numberOfMatches}`);
		consoleObservableLogger.debug(`cleanMarkerCaches(): this._maxMarkerSeverity → ${this._maxMarkerSeverity}`);
		this.deliveredMarkers.clear();
	}

	public done(): void {
		consoleObservableLogger.debug('>>> Entering done()');
		this.reportMarkers();
		this.cleanAllMarkers();
		consoleObservableLogger.debug('<<< Exiting done()');
	}
}

export const enum ProblemHandlingStrategy {
	Clean
}

export class StartStopProblemCollector extends AbstractProblemCollector implements IProblemMatcher {
	private owners: string[];

	private currentOwner: string | undefined;
	private currentResource: string | undefined;

	private _hasStarted: boolean = false;

	constructor(problemMatchers: ProblemMatcher[], markerService: IMarkerService, modelService: IModelService, _strategy: ProblemHandlingStrategy = ProblemHandlingStrategy.Clean, fileService?: IFileService, logService?: ILogService) {
		super(problemMatchers, markerService, modelService, fileService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(problemMatchers=${problemMatchers},markerService=${markerService},modelService=${modelService},_strategy=${_strategy},fileService=${fileService},logService=${logService})`);
		const ownerSet: { [key: string]: boolean } = Object.create(null);
		problemMatchers.forEach(description => ownerSet[description.owner] = true);
		this.owners = Object.keys(ownerSet);
		this.owners.forEach((owner) => {
			this.recordResourcesToClean(owner);
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(problemMatchers=${problemMatchers},markerService=${markerService},modelService=${modelService},_strategy=${_strategy},fileService=${fileService},logService=${logService})`);
	}

	protected async processLineInternal(line: string): Promise<void> {
		if (!this._hasStarted) {
			consoleObservableLogger.debug(`>>> Entering processLineInternal(line=${line})`);
			this._hasStarted = true;
			this._onDidStateChange.fire(IProblemCollectorEvent.create(ProblemCollectorEventKind.BackgroundProcessingBegins));
		}
		const markerMatch = this.tryFindMarker(line);
		if (!markerMatch) {
			return;
		}

		const owner = markerMatch.description.owner;
		const resource = await markerMatch.resource;
		const resourceAsString = resource.toString();
		this.removeResourceToClean(owner, resourceAsString);
		const shouldApplyMatch = await this.shouldApplyMatch(markerMatch);
		if (shouldApplyMatch) {
			this.recordMarker(markerMatch.marker, owner, resourceAsString);
			if (this.currentOwner !== owner || this.currentResource !== resourceAsString) {
				if (this.currentOwner && this.currentResource) {
					this.deliverMarkersPerOwnerAndResource(this.currentOwner, this.currentResource);
				}
				this.currentOwner = owner;
				this.currentResource = resourceAsString;
			}
		}
		consoleObservableLogger.debug(`>>> Entering processLineInternal(line=${line},recordLine=${recordLine})`);
		consoleObservableLogger.debug(`processLineInternal(line=${line},recordLine=${recordLine}): this.currentOwner → ${this.currentOwner}`);
	}
}

interface IBackgroundPatterns {
	key: string;
	matcher: ProblemMatcher;
	begin: IWatchingPattern;
	end: IWatchingPattern;
}

export class WatchingProblemCollector extends AbstractProblemCollector implements IProblemMatcher {

	private backgroundPatterns: IBackgroundPatterns[];

	// workaround for https://github.com/microsoft/vscode/issues/44018
	private _activeBackgroundMatchers: Set<string>;

	// Current State
	private currentOwner: string | undefined;
	private currentResource: string | undefined;

	private lines: string[] = [];
	public beginPatterns: RegExp[] = [];
	constructor(problemMatchers: ProblemMatcher[], markerService: IMarkerService, modelService: IModelService, fileService?: IFileService, logService?: ILogService) {
		super(problemMatchers, markerService, modelService, fileService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(problemMatchers=${problemMatchers},markerService=${markerService},modelService=${modelService},fileService=${fileService},logService=${logService})`);
		this.resetCurrentResource();
		this.backgroundPatterns = [];
		this._activeBackgroundMatchers = new Set<string>();
		consoleObservableLogger.debug(`constructor(problemMatchers=${problemMatchers},markerService=${markerService},modelService=${modelService},fileService=${fileService},logService=${logService}): this.backgroundPatterns → ${this.backgroundPatterns}`);
		this.problemMatchers.forEach(matcher => {
			if (matcher.watching) {
				const key: string = generateUuid();
				this.backgroundPatterns.push({
					key,
					matcher: matcher,
					begin: matcher.watching.beginsPattern,
					end: matcher.watching.endsPattern
				});
				this.beginPatterns.push(matcher.watching.beginsPattern.regexp);
			}
		});

		this.modelListeners.add(this.modelService.onModelRemoved(modelEvent => {
			let markerChanged: IDisposable | undefined = Event.debounce(
				this.markerService.onMarkerChanged,
				(last: readonly URI[] | undefined, e: readonly URI[]) => (last ?? []).concat(e),
				500,
				false,
				true
			)(async (markerEvent: readonly URI[]) => {
				if (markerEvent.length === 0) {
					return;
				}
				const modelEventUriStr = modelEvent.uri.toString();
				if ((!markerEvent.some(uri => uri.toString() === modelEventUriStr)) || (this.markerService.read({ resource: modelEvent.uri }).length !== 0)) {
					return;
				}
				const oldLines = Array.from(this.lines);
				for (const line of oldLines) {
					await this.processLineInternal(line, false);
				}
			});

			// Dispose the debounced listener after timeout - no need to register it since
			// it's only used temporarily and will be disposed below
			setTimeout(() => {
				if (markerChanged) {
					const _markerChanged = markerChanged;
					markerChanged = undefined;
					_markerChanged.dispose();
				}
			}, 600);
			consoleObservableLogger.debug(`<<< Exiting constructor(problemMatchers=${problemMatchers},markerService=${markerService},modelService=${modelService},fileService=${fileService},logService=${logService})`);
		}));
	}

	public aboutToStart(): void {
		for (const background of this.backgroundPatterns) {
			consoleObservableLogger.debug('>>> Entering aboutToStart()');
			if (background.matcher.watching && background.matcher.watching.activeOnStart) {
				this._activeBackgroundMatchers.add(background.key);
				this._onDidStateChange.fire(IProblemCollectorEvent.create(ProblemCollectorEventKind.BackgroundProcessingBegins));
				this.recordResourcesToClean(background.matcher.owner);
				consoleObservableLogger.debug('<<< Exiting aboutToStart()');
			}
		}
	}

	protected async processLineInternal(line: string, recordLine = true): Promise<void> {
		if (await this.tryBegin(line, recordLine) || this.tryFinish(line, recordLine)) {
			return;
		}
		if (recordLine) {
			this.lines.push(line);
		}
		const markerMatch = this.tryFindMarker(line);
		consoleObservableLogger.debug(`processLineInternal(line=${line}): markerMatch → ${markerMatch}`);
		consoleObservableLogger.debug(`processLineInternal(line=${line},recordLine=${recordLine}): markerMatch → ${markerMatch}`);
		if (!markerMatch) {
			return;
		}
		const resource = await markerMatch.resource;
		const owner = markerMatch.description.owner;
		const resourceAsString = resource.toString();
		consoleObservableLogger.debug(`processLineInternal(line=${line}): resourceAsString → ${resourceAsString}`);
		consoleObservableLogger.debug(`processLineInternal(line=${line},recordLine=${recordLine}): resourceAsString → ${resourceAsString}`);
		this.removeResourceToClean(owner, resourceAsString);
		const shouldApplyMatch = await this.shouldApplyMatch(markerMatch);
		if (shouldApplyMatch) {
			this.recordMarker(markerMatch.marker, owner, resourceAsString);
			if (this.currentOwner !== owner || this.currentResource !== resourceAsString) {
				this.reportMarkersForCurrentResource();
				this.currentOwner = owner;
				this.currentResource = resourceAsString;
			}
		}
	}

	public forceDelivery(): void {
		consoleObservableLogger.debug('>>> Entering forceDelivery()');
		this.reportMarkersForCurrentResource();
		consoleObservableLogger.debug('<<< Exiting forceDelivery()');
	}

	private async tryBegin(line: string, recordLine: boolean): Promise<boolean> {
		let result = false;
		consoleObservableLogger.debug(`tryBegin(line=${line},recordLine=${recordLine}): result → ${result}`);
		for (const background of this.backgroundPatterns) {
			consoleObservableLogger.debug(`>>> Entering tryBegin(line=${line},recordLine=${recordLine})`);
			const start = Date.now();
			const matches = background.begin.regexp.exec(line);
			consoleObservableLogger.debug(`tryBegin(line=${line},recordLine=${recordLine}): matches → ${matches}`);
			const elapsed = Date.now() - start;
			if (elapsed > 5) {
				this.logService?.trace(`ProblemMatcher: slow begin regexp took ${elapsed}ms to execute`, background.begin.regexp.source);
			}
			if (matches) {
				if (this._activeBackgroundMatchers.has(background.key)) {
					continue;
				}
				this._activeBackgroundMatchers.add(background.key);
				result = true;
				this._onDidFindFirstMatch.fire();
				if (recordLine) {
					this.lines = [];
					this.lines.push(line);
					consoleObservableLogger.debug(`tryBegin(line=${line},recordLine=${recordLine}): this.lines → ${this.lines}`);
				}
				this._onDidStateChange.fire(IProblemCollectorEvent.create(ProblemCollectorEventKind.BackgroundProcessingBegins));
				this.cleanMarkerCaches();
				this.resetCurrentResource();
				const owner = background.matcher.owner;
				const file = matches[background.begin.file!];
				if (file) {
					const resource = getResource(file, background.matcher);
					consoleObservableLogger.debug(`tryBegin(line=${line},recordLine=${recordLine}): resource → ${resource}`);
					this.recordResourceToClean(owner, await resource);
				} else {
					this.recordResourcesToClean(owner);
				}
			}
		}
		return result;
	}

	private tryFinish(line: string, recordLine: boolean): boolean {
		let result = false;
		consoleObservableLogger.debug(`tryFinish(line=${line},recordLine=${recordLine}): result → ${result}`);
		for (const background of this.backgroundPatterns) {
			consoleObservableLogger.debug(`>>> Entering tryFinish(line=${line},recordLine=${recordLine})`);
			const start = Date.now();
			const matches = background.end.regexp.exec(line);
			consoleObservableLogger.debug(`tryFinish(line=${line},recordLine=${recordLine}): matches → ${matches}`);
			const elapsed = Date.now() - start;
			consoleObservableLogger.debug(`tryFinish(line=${line},recordLine=${recordLine}): elapsed → ${elapsed}`);
			if (elapsed > 5) {
				this.logService?.trace(`ProblemMatcher: slow end regexp took ${elapsed}ms to execute`, background.end.regexp.source);
			}
			if (matches) {
				if (this._numberOfMatches > 0) {
					this._onDidFindErrors.fire(this.markerService.read({ owner: background.matcher.owner }));
				} else {
					this._onDidRequestInvalidateLastMarker.fire();
				}
				if (this._activeBackgroundMatchers.delete(background.key)) {
					this.resetCurrentResource();
					const capturedVariables = matches.groups ? new Map(Object.entries(matches.groups)) : undefined;
					consoleObservableLogger.debug(`tryFinish(line=${line},recordLine=${recordLine}): capturedVariables → ${capturedVariables}`);
					this._onDidStateChange.fire(IProblemCollectorEvent.create(ProblemCollectorEventKind.BackgroundProcessingEnds, capturedVariables));
					result = true;
					if (recordLine) {
						this.lines.push(line);
					}
					const owner = background.matcher.owner;
					this.cleanMarkers(owner);
					this.cleanMarkerCaches();
				}
			consoleObservableLogger.debug(`<<< Exiting tryFinish(line=${line},recordLine=${recordLine})`);
			}
		}
		return result;
	}

	private resetCurrentResource(): void {
		consoleObservableLogger.debug('>>> Entering resetCurrentResource()');
		this.reportMarkersForCurrentResource();
		this.currentOwner = undefined;
		this.currentResource = undefined;
		consoleObservableLogger.debug(`resetCurrentResource(): this.currentResource → ${this.currentResource}`);
	}

	private reportMarkersForCurrentResource(): void {
		if (this.currentOwner && this.currentResource) {
			consoleObservableLogger.debug('>>> Entering reportMarkersForCurrentResource()');
			this.deliverMarkersPerOwnerAndResource(this.currentOwner, this.currentResource);
			consoleObservableLogger.debug('<<< Exiting reportMarkersForCurrentResource()');
		}
	}

	public override done(): void {
		[...this.applyToByOwner.keys()].forEach(owner => {
			this.recordResourcesToClean(owner);
		});
		super.done();
	}

	public isWatching(): boolean {
		consoleObservableLogger.debug('>>> Entering isWatching()');
		consoleObservableLogger.debug('<<< Exiting isWatching()');
		return this.backgroundPatterns.length > 0;
	}
}
