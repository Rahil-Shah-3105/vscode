consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { binarySearch2, equals } from '../../../../base/common/arrays.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { DisposableStore, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { LinkedList } from '../../../../base/common/linkedList.js';
import { compare } from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { ITextModel } from '../../../common/model.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IMarker, IMarkerService, MarkerSeverity } from '../../../../platform/markers/common/markers.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { isEqual } from '../../../../base/common/resources.js';

export class MarkerCoordinate {
	constructor(
		readonly marker: IMarker,
		readonly index: number,
		readonly total: number
	) { }
}

export class MarkerList {

	private readonly _onDidChange = new Emitter<void>();
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly _resourceFilter?: (uri: URI) => boolean;
	private readonly _dispoables = new DisposableStore();

	private _markers: IMarker[] = [];
	private _nextIdx: number = -1;

	constructor(
		resourceFilter: URI | ((uri: URI) => boolean) | undefined,
		@IMarkerService private readonly _markerService: IMarkerService,
		@IConfigurationService private readonly _configService: IConfigurationService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(resourceFilter=${resourceFilter},_markerService=${_markerService},_configService=${_configService})`);
		if (URI.isUri(resourceFilter)) {
			this._resourceFilter = uri => uri.toString() === resourceFilter.toString();
		} else if (resourceFilter) {
			this._resourceFilter = resourceFilter;
		}

		consoleObservableLogger.debug(`constructor(resourceFilter=${resourceFilter},_markerService=${_markerService},_configService=${_configService}): this._resourceFilter → ${this._resourceFilter}`);
		const compareOrder = this._configService.getValue<string>('problems.sortOrder');
		consoleObservableLogger.debug(`constructor(resourceFilter=${resourceFilter},_markerService=${_markerService},_configService=${_configService}): compareOrder → ${compareOrder}`);
		const compareMarker = (a: IMarker, b: IMarker): number => {
			consoleObservableLogger.debug(`>>> Entering compareMarker(a=${a},b=${b})`);
			let res = compare(a.resource.toString(), b.resource.toString());
			if (res === 0) {
				if (compareOrder === 'position') {
					res = Range.compareRangesUsingStarts(a, b) || MarkerSeverity.compare(a.severity, b.severity);
				} else {
					res = MarkerSeverity.compare(a.severity, b.severity) || Range.compareRangesUsingStarts(a, b);
				}
			}
			consoleObservableLogger.debug(`compareMarker(a=${a},b=${b}): res → ${res}`);
			return res;
		};

		const updateMarker = () => {
			consoleObservableLogger.debug('>>> Entering updateMarker()');
			let newMarkers = this._markerService.read({
				resource: URI.isUri(resourceFilter) ? resourceFilter : undefined,
				severities: MarkerSeverity.Error | MarkerSeverity.Warning | MarkerSeverity.Info
			});
			if (typeof resourceFilter === 'function') {
				consoleObservableLogger.debug(`updateMarker(): newMarkers → ${newMarkers}`);
				newMarkers = newMarkers.filter(m => this._resourceFilter!(m.resource));
			}
			newMarkers.sort(compareMarker);

			if (equals(newMarkers, this._markers, (a, b) =>
				a.resource.toString() === b.resource.toString()
				&& a.startLineNumber === b.startLineNumber
				&& a.startColumn === b.startColumn
				&& a.endLineNumber === b.endLineNumber
				&& a.endColumn === b.endColumn
				&& a.severity === b.severity
				&& a.message === b.message
			)) {
				return false;
			}

			this._markers = newMarkers;
		consoleObservableLogger.debug(`constructor(resourceFilter=${resourceFilter},_markerService=${_markerService},_configService=${_configService}): this._markers → ${this._markers}`);
			return true;
		};

		updateMarker();

		this._dispoables.add(_markerService.onMarkerChanged(uris => {
			if (!this._resourceFilter || uris.some(uri => this._resourceFilter!(uri))) {
				if (updateMarker()) {
					this._nextIdx = -1;
					this._onDidChange.fire();
					consoleObservableLogger.debug(`constructor(resourceFilter=${resourceFilter},_markerService=${_markerService},_configService=${_configService}): this._nextIdx → ${this._nextIdx}`);
				}
			}
		}));
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._dispoables.dispose();
		this._onDidChange.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	matches(uri: URI | undefined) {
		consoleObservableLogger.debug(`>>> Entering matches(uri=${uri})`);
		if (!this._resourceFilter && !uri) {
			return true;
		}
		if (!this._resourceFilter || !uri) {
		consoleObservableLogger.debug(`<<< Exiting matches(uri=${uri})`);
			return false;
		}
		return this._resourceFilter(uri);
	}

	get selected(): MarkerCoordinate | undefined {
		const marker = this._markers[this._nextIdx];
		return marker && new MarkerCoordinate(marker, this._nextIdx + 1, this._markers.length);
	}

	private _initIdx(model: ITextModel, position: Position, fwd: boolean): void {

		let idx = this._markers.findIndex(marker => isEqual(marker.resource, model.uri));
		consoleObservableLogger.debug(`_initIdx(model=${model},position=${position},fwd=${fwd}): idx → ${idx}`);
		if (idx < 0) {
			consoleObservableLogger.debug(`>>> Entering _initIdx(model=${model},position=${position},fwd=${fwd})`);
			// ignore model, position because this will be a different file
			idx = binarySearch2(this._markers.length, idx => compare(this._markers[idx].resource.toString(), model.uri.toString()));
			if (idx < 0) {
				idx = ~idx;
			}
			if (fwd) {
				this._nextIdx = idx;
			} else {
				consoleObservableLogger.debug(`_initIdx(model=${model},position=${position},fwd=${fwd}): this._nextIdx → ${this._nextIdx}`);
				this._nextIdx = (this._markers.length + idx - 1) % this._markers.length;
			consoleObservableLogger.debug(`<<< Exiting _initIdx(model=${model},position=${position},fwd=${fwd})`);
			}
		} else {
			// find marker for file
			let found = false;
			consoleObservableLogger.debug(`_initIdx(model=${model},position=${position},fwd=${fwd}): found → ${found}`);
			let wentPast = false;
			consoleObservableLogger.debug(`_initIdx(model=${model},position=${position},fwd=${fwd}): wentPast → ${wentPast}`);
			for (let i = idx; i < this._markers.length; i++) {
				let range = Range.lift(this._markers[i]);
				consoleObservableLogger.debug(`_initIdx(model=${model},position=${position},fwd=${fwd}): range → ${range}`);

				if (range.isEmpty()) {
					const word = model.getWordAtPosition(range.getStartPosition());
					consoleObservableLogger.debug(`_initIdx(model=${model},position=${position},fwd=${fwd}): word → ${word}`);
					if (word) {
						range = new Range(range.startLineNumber, word.startColumn, range.startLineNumber, word.endColumn);
					}
				}

				if (position && (range.containsPosition(position) || position.isBeforeOrEqual(range.getStartPosition()))) {
					this._nextIdx = i;
					found = true;
					wentPast = !range.containsPosition(position);
					break;
				}

				if (this._markers[i].resource.toString() !== model.uri.toString()) {
					break;
				}
			}

			if (!found) {
				// after the last change
				this._nextIdx = fwd ? 0 : this._markers.length - 1;
			} else if (wentPast && !fwd) {
				// we went past and have to go one back
				this._nextIdx -= 1;
			}
		}

		if (this._nextIdx < 0) {
			this._nextIdx = this._markers.length - 1;
		}
	}

	resetIndex() {
		consoleObservableLogger.debug('>>> Entering resetIndex()');
		consoleObservableLogger.debug(`resetIndex(): this._nextIdx → ${this._nextIdx}`);
		this._nextIdx = -1;
	}

	move(fwd: boolean, model: ITextModel, position: Position): boolean {
		if (this._markers.length === 0) {
			consoleObservableLogger.debug(`>>> Entering move(fwd=${fwd},model=${model},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting move(fwd=${fwd},model=${model},position=${position})`);
			return false;
		}

		const oldIdx = this._nextIdx;
		if (this._nextIdx === -1) {
			this._initIdx(model, position, fwd);
		} else if (fwd) {
			this._nextIdx = (this._nextIdx + 1) % this._markers.length;
		} else if (!fwd) {
			this._nextIdx = (this._nextIdx - 1 + this._markers.length) % this._markers.length;
		}

		if (oldIdx !== this._nextIdx) {
			return true;
		}
		return false;
	}

	find(uri: URI, position: Position): MarkerCoordinate | undefined {
		let idx = this._markers.findIndex(marker => marker.resource.toString() === uri.toString());
		consoleObservableLogger.debug(`find(uri=${uri},position=${position}): idx → ${idx}`);
		if (idx < 0) {
			consoleObservableLogger.debug(`>>> Entering find(uri=${uri},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting find(uri=${uri},position=${position})`);
			return undefined;
		}
		for (; idx < this._markers.length; idx++) {
			if (Range.containsPosition(this._markers[idx], position)) {
				return new MarkerCoordinate(this._markers[idx], idx + 1, this._markers.length);
			}
		}
		return undefined;
	}
}

export const IMarkerNavigationService = createDecorator<IMarkerNavigationService>('IMarkerNavigationService');

export interface IMarkerNavigationService {
	readonly _serviceBrand: undefined;
	registerProvider(provider: IMarkerListProvider): IDisposable;
	getMarkerList(resource: URI | undefined): MarkerList;
}

export interface IMarkerListProvider {
	getMarkerList(resource: URI | undefined): MarkerList | undefined;
}

class MarkerNavigationService implements IMarkerNavigationService, IMarkerListProvider {

	readonly _serviceBrand: undefined;

	private readonly _provider = new LinkedList<IMarkerListProvider>();

	constructor(
		@IMarkerService private readonly _markerService: IMarkerService,
		@IConfigurationService private readonly _configService: IConfigurationService,
	) { }

	registerProvider(provider: IMarkerListProvider): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerProvider(provider=${provider})`);
		const remove = this._provider.unshift(provider);
		consoleObservableLogger.debug(`registerProvider(provider=${provider}): remove → ${remove}`);
		consoleObservableLogger.debug(`<<< Exiting registerProvider(provider=${provider})`);
		return toDisposable(() => remove());
	}

	getMarkerList(resource: URI | undefined): MarkerList {
		for (const provider of this._provider) {
			consoleObservableLogger.debug(`>>> Entering getMarkerList(resource=${resource})`);
			const result = provider.getMarkerList(resource);
			if (result) {
				consoleObservableLogger.debug(`getMarkerList(resource=${resource}): result → ${result}`);
				return result;
			consoleObservableLogger.debug(`<<< Exiting getMarkerList(resource=${resource})`);
			}
		}
		// default
		return new MarkerList(resource, this._markerService, this._configService);
	}
}

registerSingleton(IMarkerNavigationService, MarkerNavigationService, InstantiationType.Delayed);
