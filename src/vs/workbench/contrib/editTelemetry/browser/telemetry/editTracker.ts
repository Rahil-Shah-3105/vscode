consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/


import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { observableSignal, runOnChange, IReader } from '../../../../../base/common/observable.js';
import { AnnotatedStringEdit } from '../../../../../editor/common/core/edits/stringEdit.js';
import { OffsetRange } from '../../../../../editor/common/core/ranges/offsetRange.js';
import { TextModelEditSource } from '../../../../../editor/common/textModelEditSource.js';
import { IDocumentWithAnnotatedEdits, EditKeySourceData, EditSource, EditSourceBase } from '../helpers/documentWithAnnotatedEdits.js';
import { IExternalEditCorrelation, IExternalEditCorrelationResolution } from './agentHostEditMarkerService.js';

const EXTERNAL_OBSERVATION_KEY_PREFIX = 'external-observation:';
export type ExternalEditCorrelationPolicy = 'suppress' | 'reattribute';

/**
 * Tracks a single document.
*/
export class DocumentEditSourceTracker<T = void> extends Disposable {
	private _edits: AnnotatedStringEdit<EditKeySourceData> = AnnotatedStringEdit.empty;
	private _pendingExternalEdits: AnnotatedStringEdit<EditKeySourceData> = AnnotatedStringEdit.empty;

	private readonly _update = observableSignal(this);
	private readonly _documentStore = this._register(new DisposableStore());
	private readonly _representativePerKey: Map<string, TextModelEditSource> = new Map();
	private readonly _sumAddedCharactersPerKey: Map</* key */string, number> = new Map();
	private readonly _externalObservationIds = new Set<string>();
	private readonly _ignoredInitialExternalObservationIds = new Set<string>();
	private readonly _suppressedExternalObservationIds = new Set<string>();
	private readonly _invalidatedExternalObservationIds = new Set<string>();
	private readonly _reattributedExternalObservations = new Map<string, TextModelEditSource>();

	constructor(
		private readonly _doc: IDocumentWithAnnotatedEdits,
		public readonly data: T,
		private readonly _externalEditCorrelation?: IExternalEditCorrelation,
		private readonly _externalEditCorrelationPolicy: ExternalEditCorrelationPolicy = 'suppress',
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy})`);

		this._documentStore.add(runOnChange(this._doc.value, (_val, _prevVal, edits) => {
			let eComposed = AnnotatedStringEdit.compose(edits.map(e => e.edit));
			consoleObservableLogger.debug(`constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy}): eComposed → ${eComposed}`);
			if (eComposed.replacements.every(e => e.data.source.category === 'external')) {
				if (this._edits.isEmpty() && !this._externalEditCorrelation) {
					// Ignore initial external edits
				} else {
					if (this._externalEditCorrelation) {
						const observationId = this._externalEditCorrelation.register(_prevVal.value, _val.value);
						consoleObservableLogger.debug(`constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy}): observationId → ${observationId}`);
						this._externalObservationIds.add(observationId);
						if (this._edits.isEmpty()) {
							this._ignoredInitialExternalObservationIds.add(observationId);
						}
						const resolution = this._externalEditCorrelation.getResolution?.(observationId);
						consoleObservableLogger.debug(`constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy}): resolution → ${resolution}`);
						if (resolution) {
							this._resolveExternalObservation(resolution);
						} else if (this._externalEditCorrelationPolicy === 'suppress' && this._externalEditCorrelation.isSuppressed(observationId)) {
							this._suppressedExternalObservationIds.add(observationId);
						}
						const key = `${EXTERNAL_OBSERVATION_KEY_PREFIX}${observationId}`;
						consoleObservableLogger.warn(`constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy}): key → ${key}`);
						eComposed = eComposed.mapData(replacement => new EditKeySourceData(key, replacement.data.source, replacement.data.representative));
					}
					// queue pending external edits
					this._pendingExternalEdits = this._pendingExternalEdits.compose(eComposed);
				}
			} else {
				if (!this._pendingExternalEdits.isEmpty()) {
					this._applyEdit(this._pendingExternalEdits);
					this._pendingExternalEdits = AnnotatedStringEdit.empty;
				}
				this._applyEdit(eComposed);
				consoleObservableLogger.debug(`constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy}): this._pendingExternalEdits → ${this._pendingExternalEdits}`);
			}

			this._update.trigger(undefined);
		}));
		if (this._externalEditCorrelation) {
			if (this._externalEditCorrelation.onDidResolve) {
				this._register(this._externalEditCorrelation.onDidResolve(resolution => this._resolveExternalObservation(resolution)));
			} else {
				this._register(this._externalEditCorrelation.onDidSuppress(observationId => {
					if (this._externalObservationIds.has(observationId) && this._externalEditCorrelationPolicy === 'suppress') {
						this._suppressedExternalObservationIds.add(observationId);
						this._update.trigger(undefined);
					}
				}));
			}
			this._register(this._externalEditCorrelation.onDidInvalidate(observationId => {
				if (this._externalObservationIds.has(observationId)) {
					this._suppressedExternalObservationIds.delete(observationId);
					this._reattributedExternalObservations.delete(observationId);
					this._invalidatedExternalObservationIds.add(observationId);
					this._update.trigger(undefined);
					consoleObservableLogger.debug(`<<< Exiting constructor(_doc=${_doc},data=${data},_externalEditCorrelation=${_externalEditCorrelation},_externalEditCorrelationPolicy=${_externalEditCorrelationPolicy})`);
				}
			}));
		}
	}

	public releaseExternalEditCorrelations(): void {
		for (const observationId of this._externalObservationIds) {
			consoleObservableLogger.debug('>>> Entering releaseExternalEditCorrelations()');
			consoleObservableLogger.debug('<<< Exiting releaseExternalEditCorrelations()');
			this._externalEditCorrelation?.release(observationId);
		}
		this._externalObservationIds.clear();
	}

	public stopTracking(): void {
		consoleObservableLogger.debug('>>> Entering stopTracking()');
		this._documentStore.clear();
		consoleObservableLogger.debug('<<< Exiting stopTracking()');
	}

	public async waitForExternalEditCorrelations(timeoutMs: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering waitForExternalEditCorrelations(timeoutMs=${timeoutMs})`);
		await this._externalEditCorrelation?.waitForResolution?.(Array.from(this._externalObservationIds), timeoutMs);
		consoleObservableLogger.debug(`<<< Exiting waitForExternalEditCorrelations(timeoutMs=${timeoutMs})`);
	}

	private _applyEdit(e: AnnotatedStringEdit<EditKeySourceData>): void {
		for (const r of e.replacements) {
			consoleObservableLogger.debug(`>>> Entering _applyEdit(e=${e})`);
			let existing = this._sumAddedCharactersPerKey.get(r.data.key);
			if (existing === undefined) {
				consoleObservableLogger.debug(`_applyEdit(e=${e}): existing → ${existing}`);
				existing = 0;
				this._representativePerKey.set(r.data.key, r.data.representative);
			}
			const newCount = existing + r.getNewLength();
			consoleObservableLogger.debug(`_applyEdit(e=${e}): newCount → ${newCount}`);
			consoleObservableLogger.debug(`<<< Exiting _applyEdit(e=${e})`);
			this._sumAddedCharactersPerKey.set(r.data.key, newCount);
		}

		this._edits = this._edits.compose(e);
	}

	async waitForQueue(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering waitForQueue()');
		await this._doc.waitForQueue();
		consoleObservableLogger.debug('<<< Exiting waitForQueue()');
	}

	public getTotalInsertedCharactersCount(key: string, includeSuppressed = false): number {
		if (!this._shouldIncludeKey(key, includeSuppressed)) {
			consoleObservableLogger.debug(`>>> Entering getTotalInsertedCharactersCount(key=${key},includeSuppressed=${includeSuppressed})`);
			consoleObservableLogger.debug(`<<< Exiting getTotalInsertedCharactersCount(key=${key},includeSuppressed=${includeSuppressed})`);
			return 0;
		}
		const val = this._sumAddedCharactersPerKey.get(key);
		consoleObservableLogger.debug(`getTotalInsertedCharactersCount(key=${key},includeSuppressed=${includeSuppressed}): val → ${val}`);
		return val ?? 0;
	}

	public getAllKeys(includeSuppressed = false): string[] {
		consoleObservableLogger.debug(`>>> Entering getAllKeys(includeSuppressed=${includeSuppressed})`);
		consoleObservableLogger.debug(`<<< Exiting getAllKeys(includeSuppressed=${includeSuppressed})`);
		return Array.from(this._sumAddedCharactersPerKey.keys()).filter(key => this._shouldIncludeKey(key, includeSuppressed));
	}

	public getRepresentative(key: string): TextModelEditSource | undefined {
		const observationId = getExternalObservationId(key);
		consoleObservableLogger.debug(`getRepresentative(key=${key}): observationId → ${observationId}`);
		if (observationId) {
			consoleObservableLogger.debug(`>>> Entering getRepresentative(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting getRepresentative(key=${key})`);
			return this._reattributedExternalObservations.get(observationId) ?? this._representativePerKey.get(key);
		}
		return this._representativePerKey.get(key);
	}

	public applyPendingExternalEdits(): void {
		if (this._pendingExternalEdits.isEmpty()) {
			consoleObservableLogger.debug('>>> Entering applyPendingExternalEdits()');
			return;
		}
		this._applyEdit(this._pendingExternalEdits);
		this._pendingExternalEdits = AnnotatedStringEdit.empty;
		this._update.trigger(undefined);
		consoleObservableLogger.debug(`applyPendingExternalEdits(): this._pendingExternalEdits → ${this._pendingExternalEdits}`);
	}

	public getTrackedRanges(reader?: IReader, includeSuppressed = false): TrackedEdit[] {
		this._update.read(reader);
		const ranges = this._edits.getNewRanges();
		consoleObservableLogger.debug(`getTrackedRanges(reader=${reader},includeSuppressed=${includeSuppressed}): ranges → ${ranges}`);
		return ranges.map((r, idx) => {
		consoleObservableLogger.debug(`>>> Entering getTrackedRanges(reader=${reader},includeSuppressed=${includeSuppressed})`);
			const e = this._edits.replacements[idx];
			consoleObservableLogger.debug(`<<< Exiting getTrackedRanges(reader=${reader},includeSuppressed=${includeSuppressed})`);
			const representative = this.getRepresentative(e.data.key) ?? e.data.representative;
			consoleObservableLogger.debug(`getTrackedRanges(reader=${reader},includeSuppressed=${includeSuppressed}): representative → ${representative}`);
			const source = representative === e.data.representative ? e.data.source : EditSourceBase.create(representative);
			consoleObservableLogger.debug(`getTrackedRanges(reader=${reader},includeSuppressed=${includeSuppressed}): source → ${source}`);
			const te = new TrackedEdit(e.replaceRange, r, e.data.key, source, representative);
			consoleObservableLogger.debug(`getTrackedRanges(reader=${reader},includeSuppressed=${includeSuppressed}): te → ${te}`);
			return te;
		}).filter(edit => this._shouldIncludeKey(edit.sourceKey, includeSuppressed));
	}

	public isEmpty(): boolean {
		consoleObservableLogger.debug('>>> Entering isEmpty()');
		consoleObservableLogger.debug('<<< Exiting isEmpty()');
		return this.getAllKeys().length === 0;
	}

	private _shouldIncludeKey(key: string, includeSuppressed: boolean): boolean {
		const observationId = getExternalObservationId(key);
		consoleObservableLogger.debug(`_shouldIncludeKey(key=${key},includeSuppressed=${includeSuppressed}): observationId → ${observationId}`);
		if (!observationId) {
			consoleObservableLogger.debug(`>>> Entering _shouldIncludeKey(key=${key},includeSuppressed=${includeSuppressed})`);
			consoleObservableLogger.debug(`<<< Exiting _shouldIncludeKey(key=${key},includeSuppressed=${includeSuppressed})`);
			return true;
		}
		if (this._reattributedExternalObservations.has(observationId)) {
			return true;
		}
		if (this._invalidatedExternalObservationIds.has(observationId)) {
			return true;
		}
		const isSuppressed = this._suppressedExternalObservationIds.has(observationId);
		consoleObservableLogger.debug(`_shouldIncludeKey(key=${key},includeSuppressed=${includeSuppressed}): isSuppressed → ${isSuppressed}`);
		if (this._ignoredInitialExternalObservationIds.has(observationId)) {
			if (this._externalEditCorrelationPolicy === 'reattribute') {
				return true;
			}
			return includeSuppressed && isSuppressed;
		}
		return includeSuppressed || !isSuppressed;
	}

	private _resolveExternalObservation(resolution: IExternalEditCorrelationResolution): void {
		if (!this._externalObservationIds.has(resolution.id)) {
			consoleObservableLogger.debug(`>>> Entering _resolveExternalObservation(resolution=${resolution})`);
			consoleObservableLogger.debug(`<<< Exiting _resolveExternalObservation(resolution=${resolution})`);
			return;
		}
		this._invalidatedExternalObservationIds.delete(resolution.id);
		if (this._externalEditCorrelationPolicy === 'suppress') {
			this._suppressedExternalObservationIds.add(resolution.id);
		} else if (resolution.source) {
			this._reattributedExternalObservations.set(resolution.id, resolution.source);
		}
		this._update.trigger(undefined);
	}

	public _getDebugVisualization() {
		consoleObservableLogger.debug('>>> Entering _getDebugVisualization()');
		const ranges = this.getTrackedRanges();
		const txt = this._doc.value.get().value;

		consoleObservableLogger.debug('<<< Exiting _getDebugVisualization()');
		return {
			...{ $fileExtension: 'text.w' },
			'value': txt,
			'decorations': ranges.map(r => {
				return {
					range: [r.range.start, r.range.endExclusive],
					color: r.source.getColor(),
				};
			})
		};
	}
}

function getExternalObservationId(key: string): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getExternalObservationId(key=${key})`);
	consoleObservableLogger.debug(`<<< Exiting getExternalObservationId(key=${key})`);
	return key.startsWith(EXTERNAL_OBSERVATION_KEY_PREFIX) ? key.substring(EXTERNAL_OBSERVATION_KEY_PREFIX.length) : undefined;
}

export class TrackedEdit {
	constructor(
		public readonly originalRange: OffsetRange,
		public readonly range: OffsetRange,
		public readonly sourceKey: string,
		public readonly source: EditSource,
		public readonly sourceRepresentative: TextModelEditSource,
	) { }
}
