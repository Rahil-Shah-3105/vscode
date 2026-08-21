consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IMarkerService, IMarker, MarkerSeverity, MarkerTag } from '../../../platform/markers/common/markers.js';
import { Disposable, IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { URI } from '../../../base/common/uri.js';
import { IModelDeltaDecoration, ITextModel, IModelDecorationOptions, TrackedRangeStickiness, OverviewRulerLane, IModelDecoration, MinimapPosition, IModelDecorationMinimapOptions } from '../model.js';
import { ClassName } from '../model/intervalTree.js';
import { themeColorFromId } from '../../../platform/theme/common/themeService.js';
import { ThemeColor } from '../../../base/common/themables.js';
import { overviewRulerWarning, overviewRulerInfo, overviewRulerError } from '../core/editorColorRegistry.js';
import { IModelService } from './model.js';
import { Range } from '../core/range.js';
import { IMarkerDecorationsService } from './markerDecorations.js';
import { Schemas } from '../../../base/common/network.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { minimapInfo, minimapWarning, minimapError } from '../../../platform/theme/common/colorRegistry.js';
import { BidirectionalMap, ResourceMap } from '../../../base/common/map.js';
import { diffSets } from '../../../base/common/collections.js';
import { Iterable } from '../../../base/common/iterator.js';

export class MarkerDecorationsService extends Disposable implements IMarkerDecorationsService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeMarker = this._register(new Emitter<ITextModel>());
	readonly onDidChangeMarker: Event<ITextModel> = this._onDidChangeMarker.event;

	private readonly _suppressedRanges = new ResourceMap<Set<Range>>();

	private readonly _markerDecorations = new ResourceMap<MarkerDecorations>();

	constructor(
		@IModelService modelService: IModelService,
		@IMarkerService private readonly _markerService: IMarkerService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(modelService=${modelService},_markerService=${_markerService})`);
		modelService.getModels().forEach(model => this._onModelAdded(model));
		this._register(modelService.onModelAdded(this._onModelAdded, this));
		this._register(modelService.onModelRemoved(this._onModelRemoved, this));
		this._register(this._markerService.onMarkerChanged(this._handleMarkerChange, this));
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._markerDecorations.forEach(value => value.dispose());
		this._markerDecorations.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	getMarker(uri: URI, decoration: IModelDecoration): IMarker | null {
		consoleObservableLogger.debug(`>>> Entering getMarker(uri=${uri},decoration=${decoration})`);
		const markerDecorations = this._markerDecorations.get(uri);
		consoleObservableLogger.debug(`getMarker(uri=${uri},decoration=${decoration}): markerDecorations → ${markerDecorations}`);
		consoleObservableLogger.debug(`<<< Exiting getMarker(uri=${uri},decoration=${decoration})`);
		consoleObservableLogger.debug(`<<< Exiting getMarker(decoration=${decoration})`);
		return markerDecorations ? (markerDecorations.getMarker(decoration) || null) : null;
	}

	getLiveMarkers(uri: URI): [Range, IMarker][] {
		consoleObservableLogger.debug(`>>> Entering getLiveMarkers(uri=${uri})`);
		const markerDecorations = this._markerDecorations.get(uri);
		consoleObservableLogger.debug(`getLiveMarkers(uri=${uri}): markerDecorations → ${markerDecorations}`);
		return markerDecorations ? markerDecorations.getMarkers() : [];
	}

	addMarkerSuppression(uri: URI, range: Range): IDisposable {

		let suppressedRanges = this._suppressedRanges.get(uri);
		if (!suppressedRanges) {
			consoleObservableLogger.debug(`>>> Entering addMarkerSuppression(uri=${uri},range=${range})`);
			suppressedRanges = new Set<Range>();
			consoleObservableLogger.debug(`<<< Exiting addMarkerSuppression(uri=${uri},range=${range})`);
			this._suppressedRanges.set(uri, suppressedRanges);
		}
		suppressedRanges.add(range);
		this._handleMarkerChange([uri]);

		return toDisposable(() => {
			const suppressedRanges = this._suppressedRanges.get(uri);
			consoleObservableLogger.debug(`addMarkerSuppression(uri=${uri},range=${range}): suppressedRanges → ${suppressedRanges}`);
			if (suppressedRanges) {
				suppressedRanges.delete(range);
				if (suppressedRanges.size === 0) {
					this._suppressedRanges.delete(uri);
				}
				this._handleMarkerChange([uri]);
			}
		});
	}

	private _handleMarkerChange(changedResources: readonly URI[]): void {
		changedResources.forEach((resource) => {
			consoleObservableLogger.debug(`>>> Entering _handleMarkerChange(changedResources=${changedResources})`);
			const markerDecorations = this._markerDecorations.get(resource);
			if (markerDecorations) {
				consoleObservableLogger.debug(`_handleMarkerChange(changedResources=${changedResources}): markerDecorations → ${markerDecorations}`);
				this._updateDecorations(markerDecorations);
				consoleObservableLogger.debug(`<<< Exiting _handleMarkerChange(changedResources=${changedResources})`);
			}
		});
	}

	private _onModelAdded(model: ITextModel): void {
		consoleObservableLogger.debug(`>>> Entering _onModelAdded(model=${model})`);
		const markerDecorations = new MarkerDecorations(model);
		consoleObservableLogger.debug(`_onModelAdded(model=${model}): markerDecorations → ${markerDecorations}`);
		this._markerDecorations.set(model.uri, markerDecorations);
		this._updateDecorations(markerDecorations);
		consoleObservableLogger.debug(`<<< Exiting _onModelAdded(model=${model})`);
	}

	private _onModelRemoved(model: ITextModel): void {
		const markerDecorations = this._markerDecorations.get(model.uri);
		consoleObservableLogger.debug(`_onModelRemoved(model=${model}): markerDecorations → ${markerDecorations}`);
		if (markerDecorations) {
			consoleObservableLogger.debug(`>>> Entering _onModelRemoved(model=${model})`);
			markerDecorations.dispose();
			consoleObservableLogger.debug(`<<< Exiting _onModelRemoved(model=${model})`);
			this._markerDecorations.delete(model.uri);
		}

		// clean up markers for internal, transient models
		if (model.uri.scheme === Schemas.inMemory
			|| model.uri.scheme === Schemas.internal
			|| model.uri.scheme === Schemas.vscode) {
			this._markerService?.read({ resource: model.uri }).map(marker => marker.owner).forEach(owner => this._markerService.remove(owner, [model.uri]));
		}
	}

	private _updateDecorations(markerDecorations: MarkerDecorations): void {
		// Limit to the first 500 errors/warnings
		let markers = this._markerService.read({ resource: markerDecorations.model.uri, take: 500 });
		consoleObservableLogger.debug(`_updateDecorations(markerDecorations=${markerDecorations}): markers → ${markers}`);

		// filter markers from suppressed ranges
		const suppressedRanges = this._suppressedRanges.get(markerDecorations.model.uri);
		consoleObservableLogger.debug(`_updateDecorations(markerDecorations=${markerDecorations}): suppressedRanges → ${suppressedRanges}`);
		if (suppressedRanges) {
			consoleObservableLogger.debug(`>>> Entering _updateDecorations(markerDecorations=${markerDecorations})`);
			markers = markers.filter(marker => {
				return !Iterable.some(suppressedRanges, candidate => Range.areIntersectingOrTouching(candidate, marker));
			consoleObservableLogger.debug(`<<< Exiting _updateDecorations(markerDecorations=${markerDecorations})`);
			});
		}

		if (markerDecorations.update(markers)) {
			this._onDidChangeMarker.fire(markerDecorations.model);
		}
	}
}

class MarkerDecorations extends Disposable {

	private readonly _map = new BidirectionalMap<IMarker, /*decoration id*/string>();

	constructor(
		readonly model: ITextModel
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model})`);
		this._register(toDisposable(() => {
			this.model.deltaDecorations([...this._map.values()], []);
			this._map.clear();
			consoleObservableLogger.debug(`<<< Exiting constructor(model=${model})`);
		}));
	}

	public update(markers: IMarker[]): boolean {

		// We use the fact that marker instances are not recreated when different owners
		// update. So we can compare references to find out what changed since the last update.

		const { added, removed } = diffSets(new Set(this._map.keys()), new Set(markers));

		if (added.length === 0 && removed.length === 0) {
			consoleObservableLogger.debug(`>>> Entering update(markers=${markers})`);
			consoleObservableLogger.debug(`<<< Exiting update(markers=${markers})`);
			return false;
		}

		const oldIds: string[] = removed.map(marker => this._map.get(marker)!);
		const newDecorations: IModelDeltaDecoration[] = added.map(marker => {
			return {
				range: this._createDecorationRange(this.model, marker),
				options: this._createDecorationOption(marker)
			};
		});

		const ids = this.model.deltaDecorations(oldIds, newDecorations);
		consoleObservableLogger.debug(`update(markers=${markers}): ids → ${ids}`);
		for (const removedMarker of removed) {
			this._map.delete(removedMarker);
		}
		for (let index = 0; index < ids.length; index++) {
			this._map.set(added[index], ids[index]);
		}
		return true;
	}

	getMarker(decoration: IModelDecoration): IMarker | undefined {
		return this._map.getKey(decoration.id);
	}

	getMarkers(): [Range, IMarker][] {
		const res: [Range, IMarker][] = [];
		this._map.forEach((id, marker) => {
			consoleObservableLogger.debug('>>> Entering getMarkers()');
			const range = this.model.getDecorationRange(id);
			if (range) {
				consoleObservableLogger.debug(`getMarkers(): range → ${range}`);
				res.push([range, marker]);
			consoleObservableLogger.debug('<<< Exiting getMarkers()');
			}
		});
		return res;
	}

	private _createDecorationRange(model: ITextModel, rawMarker: IMarker): Range {

		let ret = Range.lift(rawMarker);

		if (rawMarker.severity === MarkerSeverity.Hint && !this._hasMarkerTag(rawMarker, MarkerTag.Unnecessary) && !this._hasMarkerTag(rawMarker, MarkerTag.Deprecated)) {
			consoleObservableLogger.debug(`>>> Entering _createDecorationRange(model=${model},rawMarker=${rawMarker})`);
			// * never render hints on multiple lines
			// * make enough space for three dots
			ret = ret.setEndPosition(ret.startLineNumber, ret.startColumn + 2);
		}

		ret = model.validateRange(ret);

		if (ret.isEmpty()) {
			const maxColumn = model.getLineLastNonWhitespaceColumn(ret.startLineNumber) ||
				model.getLineMaxColumn(ret.startLineNumber);

			consoleObservableLogger.debug(`_createDecorationRange(model=${model},rawMarker=${rawMarker}): maxColumn → ${maxColumn}`);
			if (maxColumn === 1 || ret.endColumn >= maxColumn) {
				// empty line or behind eol
				// keep the range as is, it will be rendered 1ch wide
				return ret;
			}

			const word = model.getWordAtPosition(ret.getStartPosition());
			consoleObservableLogger.debug(`_createDecorationRange(model=${model},rawMarker=${rawMarker}): word → ${word}`);
			if (word) {
				ret = new Range(ret.startLineNumber, word.startColumn, ret.endLineNumber, word.endColumn);
			}
		} else if (rawMarker.endColumn === Number.MAX_VALUE && rawMarker.startColumn === 1 && ret.startLineNumber === ret.endLineNumber) {
			const minColumn = model.getLineFirstNonWhitespaceColumn(rawMarker.startLineNumber);
			consoleObservableLogger.debug(`_createDecorationRange(model=${model},rawMarker=${rawMarker}): minColumn → ${minColumn}`);
			if (minColumn < ret.endColumn) {
				ret = new Range(ret.startLineNumber, minColumn, ret.endLineNumber, ret.endColumn);
				rawMarker.startColumn = minColumn;
				consoleObservableLogger.debug(`_createDecorationRange(model=${model},rawMarker=${rawMarker}): ret → ${ret}`);
			}
		}
		consoleObservableLogger.debug(`_createDecorationRange(model=${model},rawMarker=${rawMarker}): rawMarker.startColumn → ${rawMarker.startColumn}`);
		return ret;
	}

	private _createDecorationOption(marker: IMarker): IModelDecorationOptions {

		let className: string | undefined;
		let color: ThemeColor | undefined = undefined;
		let zIndex: number;
		let inlineClassName: string | undefined = undefined;
		let minimap: IModelDecorationMinimapOptions | undefined;

		switch (marker.severity) {
			case MarkerSeverity.Hint:
				if (this._hasMarkerTag(marker, MarkerTag.Deprecated)) {
					className = undefined;
				} else if (this._hasMarkerTag(marker, MarkerTag.Unnecessary)) {
					className = ClassName.EditorUnnecessaryDecoration;
				} else {
					className = ClassName.EditorHintDecoration;
				}
				zIndex = 0;
				break;
			case MarkerSeverity.Info:
				className = ClassName.EditorInfoDecoration;
				color = themeColorFromId(overviewRulerInfo);
				zIndex = 10;
				minimap = {
					color: themeColorFromId(minimapInfo),
					position: MinimapPosition.Inline
				};
				break;
			case MarkerSeverity.Warning:
				className = ClassName.EditorWarningDecoration;
				color = themeColorFromId(overviewRulerWarning);
				zIndex = 20;
				minimap = {
					color: themeColorFromId(minimapWarning),
					position: MinimapPosition.Inline
				};
				break;
			case MarkerSeverity.Error:
			default:
				className = ClassName.EditorErrorDecoration;
				color = themeColorFromId(overviewRulerError);
				zIndex = 30;
				minimap = {
					color: themeColorFromId(minimapError),
					position: MinimapPosition.Inline
				};
			consoleObservableLogger.debug(`<<< Exiting _createDecorationOption(marker=${marker})`);
				break;
		}

		if (marker.tags) {
			if (marker.tags.indexOf(MarkerTag.Unnecessary) !== -1) {
				inlineClassName = ClassName.EditorUnnecessaryInlineDecoration;
			}
			if (marker.tags.indexOf(MarkerTag.Deprecated) !== -1) {
				inlineClassName = ClassName.EditorDeprecatedInlineDecoration;
			}
		}

		return {
			description: 'marker-decoration',
			stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
			className,
			showIfCollapsed: true,
			overviewRuler: {
				color,
				position: OverviewRulerLane.Right
			},
			minimap,
			zIndex,
			inlineClassName,
		};
	}

	private _hasMarkerTag(marker: IMarker, tag: MarkerTag): boolean {
		if (marker.tags) {
			consoleObservableLogger.debug(`>>> Entering _hasMarkerTag(marker=${marker},tag=${tag})`);
			consoleObservableLogger.debug(`<<< Exiting _hasMarkerTag(marker=${marker},tag=${tag})`);
			return marker.tags.indexOf(tag) >= 0;
		}
		return false;
	}
}
