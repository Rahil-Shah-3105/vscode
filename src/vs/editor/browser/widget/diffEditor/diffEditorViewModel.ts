consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rejectIfNotCanceled, RunOnceScheduler } from '../../../../base/common/async.js';
import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable, IReader, ISettableObservable, ITransaction, autorun, derived, observableSignal, observableSignalFromEvent, observableValue, transaction, waitForState } from '../../../../base/common/observable.js';
import { IDiffProviderFactoryService } from './diffProviderFactoryService.js';
import { filterWithPrevious } from './utils.js';
import { readHotReloadableExport } from '../../../../base/common/hotReloadHelpers.js';
import { ISerializedLineRange, LineRange, LineRangeSet } from '../../../common/core/ranges/lineRange.js';
import { DefaultLinesDiffComputer } from '../../../common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.js';
import { IDocumentDiff } from '../../../common/diff/documentDiffProvider.js';
import { MovedText } from '../../../common/diff/linesDiffComputer.js';
import { DetailedLineRangeMapping, LineRangeMapping, RangeMapping } from '../../../common/diff/rangeMapping.js';
import { IDiffEditorModel, IDiffEditorViewModel } from '../../../common/editorCommon.js';
import { ITextModel } from '../../../common/model.js';
import { TextEditInfo } from '../../../common/model/bracketPairsTextModelPart/bracketPairsTree/beforeEditPositionMapper.js';
import { combineTextEditInfos } from '../../../common/model/bracketPairsTextModelPart/bracketPairsTree/combineTextEditInfos.js';
import { DiffEditorOptions } from './diffEditorOptions.js';
import { optimizeSequenceDiffs } from '../../../common/diff/defaultLinesDiffComputer/heuristicSequenceOptimizations.js';
import { isDefined } from '../../../../base/common/types.js';
import { groupAdjacentBy } from '../../../../base/common/arrays.js';
import { softAssert } from '../../../../base/common/assert.js';

export class DiffEditorViewModel extends Disposable implements IDiffEditorViewModel {
	private readonly _isDiffUpToDate = observableValue<boolean>(this, false);
	public readonly isDiffUpToDate: IObservable<boolean> = this._isDiffUpToDate;

	private _lastDiff: IDocumentDiff | undefined;
	private readonly _diff = observableValue<DiffState | undefined>(this, undefined);
	public readonly diff: IObservable<DiffState | undefined> = this._diff;

	private readonly _unchangedRegions = observableValue<{ regions: UnchangedRegion[]; originalDecorationIds: string[]; modifiedDecorationIds: string[] } | undefined>(this, undefined);
	public readonly unchangedRegions: IObservable<UnchangedRegion[]> = derived(this, r => {
		if (this._options.hideUnchangedRegions.read(r)) {
			return this._unchangedRegions.read(r)?.regions ?? [];
		} else {
			// Reset state
			transaction(tx => {
				for (const r of this._unchangedRegions.read(undefined)?.regions || []) {
					r.collapseAll(tx);
				}
			});
			return [];
		}
	}
	);

	public readonly movedTextToCompare = observableValue<MovedText | undefined>(this, undefined);

	private readonly _activeMovedText = observableValue<MovedText | undefined>(this, undefined);
	private readonly _hoveredMovedText = observableValue<MovedText | undefined>(this, undefined);


	public readonly activeMovedText = derived(this, r => this.movedTextToCompare.read(r) ?? this._hoveredMovedText.read(r) ?? this._activeMovedText.read(r));

	public setActiveMovedText(movedText: MovedText | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setActiveMovedText(movedText=${movedText})`);
		this._activeMovedText.set(movedText, undefined);
		consoleObservableLogger.debug(`<<< Exiting setActiveMovedText(movedText=${movedText})`);
	}

	public setHoveredMovedText(movedText: MovedText | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setHoveredMovedText(movedText=${movedText})`);
		this._hoveredMovedText.set(movedText, undefined);
		consoleObservableLogger.debug(`<<< Exiting setHoveredMovedText(movedText=${movedText})`);
	}

	private readonly _cancellationTokenSource = new CancellationTokenSource();

	private readonly _diffProvider = derived(this, reader => {
		const diffProvider = this._diffProviderFactoryService.createDiffProvider({
			diffAlgorithm: this._options.diffAlgorithm.read(reader)
		});
		const onChangeSignal = observableSignalFromEvent('onDidChange', diffProvider.onDidChange);
		return {
			diffProvider,
			onChangeSignal,
		};
	});

	constructor(
		public readonly model: IDiffEditorModel,
		private readonly _options: DiffEditorOptions,
		@IDiffProviderFactoryService private readonly _diffProviderFactoryService: IDiffProviderFactoryService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService})`);

		this._register(toDisposable(() => this._cancellationTokenSource.cancel()));

		const contentChangedSignal = observableSignal('contentChangedSignal');
		consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): contentChangedSignal → ${contentChangedSignal}`);
		const debouncer = this._register(new RunOnceScheduler(() => contentChangedSignal.trigger(undefined), 200));
		consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): debouncer → ${debouncer}`);

		this._register(autorun(reader => {
			/** @description collapse touching unchanged ranges */

			const lastUnchangedRegions = this._unchangedRegions.read(reader);
			consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): lastUnchangedRegions → ${lastUnchangedRegions}`);
			if (!lastUnchangedRegions || lastUnchangedRegions.regions.some(r => r.isDragged.read(reader))) {
				return;
			}

			const lastUnchangedRegionsOrigRanges = lastUnchangedRegions.originalDecorationIds
				.map(id => model.original.getDecorationRange(id))
				.map(r => r ? LineRange.fromRangeInclusive(r) : undefined);
			const lastUnchangedRegionsModRanges = lastUnchangedRegions.modifiedDecorationIds
				.map(id => model.modified.getDecorationRange(id))
				.map(r => r ? LineRange.fromRangeInclusive(r) : undefined);
			const updatedLastUnchangedRegions = lastUnchangedRegions.regions.map((r, idx) =>
				(!lastUnchangedRegionsOrigRanges[idx] || !lastUnchangedRegionsModRanges[idx]) ? undefined :
					new UnchangedRegion(
						lastUnchangedRegionsOrigRanges[idx].startLineNumber,
						lastUnchangedRegionsModRanges[idx].startLineNumber,
						lastUnchangedRegionsOrigRanges[idx].length,
						r.visibleLineCountTop.read(reader),
						r.visibleLineCountBottom.read(reader),
					)).filter(isDefined);

			const newRanges: UnchangedRegion[] = [];

			let didChange = false;
			consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): didChange → ${didChange}`);
			for (const touching of groupAdjacentBy(updatedLastUnchangedRegions, (a, b) => a.getHiddenModifiedRange(reader).endLineNumberExclusive === b.getHiddenModifiedRange(reader).startLineNumber)) {
				if (touching.length > 1) {
					didChange = true;
					const sumLineCount = touching.reduce((sum, r) => sum + r.lineCount, 0);
					consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): sumLineCount → ${sumLineCount}`);
					const r = new UnchangedRegion(touching[0].originalLineNumber, touching[0].modifiedLineNumber, sumLineCount, touching[0].visibleLineCountTop.read(undefined), touching[touching.length - 1].visibleLineCountBottom.read(undefined));
					consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): r → ${r}`);
					newRanges.push(r);
				} else {
					newRanges.push(touching[0]);
				}
			}
			if (didChange) {
				const originalDecorationIds = model.original.deltaDecorations(
					lastUnchangedRegions.originalDecorationIds,
					newRanges.map(r => ({ range: r.originalUnchangedRange.toInclusiveRange()!, options: { description: 'unchanged' } }))
				);
				const modifiedDecorationIds = model.modified.deltaDecorations(
					lastUnchangedRegions.modifiedDecorationIds,
					newRanges.map(r => ({ range: r.modifiedUnchangedRange.toInclusiveRange()!, options: { description: 'unchanged' } }))
				);

				transaction(tx => {
					this._unchangedRegions.set(
						{
							regions: newRanges,
							originalDecorationIds,
							modifiedDecorationIds
						},
						tx
					);
				});
			}
		}));

		const updateUnchangedRegions = (result: IDocumentDiff, tx: ITransaction, reader?: IReader) => {
			consoleObservableLogger.debug(`>>> Entering updateUnchangedRegions(result=${result},tx=${tx},reader=${reader})`);
			const newUnchangedRegions = UnchangedRegion.fromDiffs(
				result.changes,
				model.original.getLineCount(),
				model.modified.getLineCount(),
				this._options.hideUnchangedRegionsMinimumLineCount.read(reader),
				this._options.hideUnchangedRegionsContextLineCount.read(reader),
			);

			// Transfer state from cur state
			let visibleRegions: LineRangeMapping[] | undefined = undefined;

			const lastUnchangedRegions = this._unchangedRegions.get();
			consoleObservableLogger.debug(`updateUnchangedRegions(result=${result},tx=${tx},reader=${reader}): lastUnchangedRegions → ${lastUnchangedRegions}`);
			if (lastUnchangedRegions) {
				const lastUnchangedRegionsOrigRanges = lastUnchangedRegions.originalDecorationIds
					.map(id => model.original.getDecorationRange(id))
					.map(r => r ? LineRange.fromRangeInclusive(r) : undefined);
				const lastUnchangedRegionsModRanges = lastUnchangedRegions.modifiedDecorationIds
					.map(id => model.modified.getDecorationRange(id))
					.map(r => r ? LineRange.fromRangeInclusive(r) : undefined);
				const updatedLastUnchangedRegions = filterWithPrevious(
					lastUnchangedRegions.regions
						.map((r, idx) => {
							if (!lastUnchangedRegionsOrigRanges[idx] || !lastUnchangedRegionsModRanges[idx]) { return undefined; }
							const length = lastUnchangedRegionsOrigRanges[idx].length;
							return new UnchangedRegion(
								lastUnchangedRegionsOrigRanges[idx].startLineNumber,
								lastUnchangedRegionsModRanges[idx].startLineNumber,
								length,
								// The visible area can shrink by edits -> we have to account for this
								Math.min(r.visibleLineCountTop.get(), length),
								Math.min(r.visibleLineCountBottom.get(), length - r.visibleLineCountTop.get()),
							);
						}
						).filter(isDefined),
					(cur, prev) => !prev || (cur.modifiedLineNumber >= prev.modifiedLineNumber + prev.lineCount && cur.originalLineNumber >= prev.originalLineNumber + prev.lineCount)
				);

				let hiddenRegions = updatedLastUnchangedRegions.map(r => new LineRangeMapping(r.getHiddenOriginalRange(reader), r.getHiddenModifiedRange(reader)));
				consoleObservableLogger.debug(`updateUnchangedRegions(result=${result},tx=${tx},reader=${reader}): hiddenRegions → ${hiddenRegions}`);
				hiddenRegions = LineRangeMapping.clip(hiddenRegions, LineRange.ofLength(1, model.original.getLineCount()), LineRange.ofLength(1, model.modified.getLineCount()));
				visibleRegions = LineRangeMapping.inverse(hiddenRegions, model.original.getLineCount(), model.modified.getLineCount());
			}

			const newUnchangedRegions2 = [];
			if (visibleRegions) {
				for (const r of newUnchangedRegions) {
					const intersecting = visibleRegions.filter(f => f.original.intersectsStrict(r.originalUnchangedRange) && f.modified.intersectsStrict(r.modifiedUnchangedRange));
					consoleObservableLogger.debug(`updateUnchangedRegions(result=${result},tx=${tx},reader=${reader}): intersecting → ${intersecting}`);
					newUnchangedRegions2.push(...r.setVisibleRanges(intersecting, tx));
				}
			} else {
				newUnchangedRegions2.push(...newUnchangedRegions);
				consoleObservableLogger.debug(`<<< Exiting updateUnchangedRegions(result=${result},tx=${tx},reader=${reader})`);
			}

			const originalDecorationIds = model.original.deltaDecorations(
				lastUnchangedRegions?.originalDecorationIds || [],
				newUnchangedRegions2.map(r => ({ range: r.originalUnchangedRange.toInclusiveRange()!, options: { description: 'unchanged' } }))
			);
			const modifiedDecorationIds = model.modified.deltaDecorations(
				lastUnchangedRegions?.modifiedDecorationIds || [],
				newUnchangedRegions2.map(r => ({ range: r.modifiedUnchangedRange.toInclusiveRange()!, options: { description: 'unchanged' } }))
			);

			this._unchangedRegions.set(
				{
					regions: newUnchangedRegions2,
					originalDecorationIds,
					modifiedDecorationIds
				},
				tx
			);
		};

		this._register(model.modified.onDidChangeContent((e) => {
			const diff = this._diff.get();
			consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): diff → ${diff}`);
			if (diff) {
				const textEdits = TextEditInfo.fromModelContentChanges(e.changes);
				consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): textEdits → ${textEdits}`);
				const result = applyModifiedEdits(this._lastDiff!, textEdits, model.original, model.modified);
				consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): result → ${result}`);
				if (result) {
					this._lastDiff = result;
					transaction(tx => {
						consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): this._lastDiff → ${this._lastDiff}`);
						this._diff.set(DiffState.fromDiffResult(this._lastDiff!), tx);
						updateUnchangedRegions(result, tx);
						const currentSyncedMovedText = this.movedTextToCompare.get();
						this.movedTextToCompare.set(currentSyncedMovedText ? this._lastDiff!.moves.find(m => m.lineRangeMapping.modified.intersect(currentSyncedMovedText.lineRangeMapping.modified)) : undefined, tx);
					});
				}
			}

			this._isDiffUpToDate.set(false, undefined);
			debouncer.schedule();
		}));
		this._register(model.original.onDidChangeContent((e) => {
			const diff = this._diff.get();
			if (diff) {
				const textEdits = TextEditInfo.fromModelContentChanges(e.changes);
				const result = applyOriginalEdits(this._lastDiff!, textEdits, model.original, model.modified);
				if (result) {
					this._lastDiff = result;
					transaction(tx => {
						this._diff.set(DiffState.fromDiffResult(this._lastDiff!), tx);
						updateUnchangedRegions(result, tx);
						const currentSyncedMovedText = this.movedTextToCompare.get();
						this.movedTextToCompare.set(currentSyncedMovedText ? this._lastDiff!.moves.find(m => m.lineRangeMapping.modified.intersect(currentSyncedMovedText.lineRangeMapping.modified)) : undefined, tx);
					});
				}
			}

			this._isDiffUpToDate.set(false, undefined);
			debouncer.schedule();
		}));

		this._register(autorun(async (reader) => {
			/** @description compute diff */
			const store = reader.store;

			// So that they get recomputed when these settings change
			this._options.hideUnchangedRegionsMinimumLineCount.read(reader);
			this._options.hideUnchangedRegionsContextLineCount.read(reader);

			debouncer.cancel();
			contentChangedSignal.read(reader);
			const documentDiffProvider = this._diffProvider.read(reader);
			consoleObservableLogger.debug(`constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): documentDiffProvider → ${documentDiffProvider}`);
			documentDiffProvider.onChangeSignal.read(reader);

			readHotReloadableExport(DefaultLinesDiffComputer, reader);
			readHotReloadableExport(optimizeSequenceDiffs, reader);

			this._isDiffUpToDate.set(false, undefined);

			let originalTextEditInfos: TextEditInfo[] = [];
			store.add(model.original.onDidChangeContent((e) => {
				const edits = TextEditInfo.fromModelContentChanges(e.changes);
				originalTextEditInfos = combineTextEditInfos(originalTextEditInfos, edits);
			}));

			let modifiedTextEditInfos: TextEditInfo[] = [];
			store.add(model.modified.onDidChangeContent((e) => {
				const edits = TextEditInfo.fromModelContentChanges(e.changes);
				modifiedTextEditInfos = combineTextEditInfos(modifiedTextEditInfos, edits);
			}));

			let result = await documentDiffProvider.diffProvider.computeDiff(model.original, model.modified, {
				ignoreTrimWhitespace: this._options.ignoreTrimWhitespace.read(reader),
				maxComputationTimeMs: this._options.maxComputationTimeMs.read(reader),
				computeMoves: this._options.showMoves.read(reader),
			}, this._cancellationTokenSource.token).catch(rejectIfNotCanceled);

			if (!result || this._cancellationTokenSource.token.isCancellationRequested) {
				return;
			}
			if (model.original.isDisposed() || model.modified.isDisposed()) {
				consoleObservableLogger.error(`Exception in constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService}): ${(rejectIfNotCanceled as Error).message}`, rejectIfNotCanceled);
				// TODO@hediet fishy?
				return;
			}
			result = normalizeDocumentDiff(result, model.original, model.modified);
			result = applyOriginalEdits(result, originalTextEditInfos, model.original, model.modified) ?? result;
			result = applyModifiedEdits(result, modifiedTextEditInfos, model.original, model.modified) ?? result;

			transaction(tx => {
				/** @description write diff result */
				updateUnchangedRegions(result, tx);

				this._lastDiff = result;
				const state = DiffState.fromDiffResult(result);
				this._diff.set(state, tx);
				this._isDiffUpToDate.set(true, tx);
				const currentSyncedMovedText = this.movedTextToCompare.read(undefined);
				this.movedTextToCompare.set(currentSyncedMovedText ? this._lastDiff.moves.find(m => m.lineRangeMapping.modified.intersect(currentSyncedMovedText.lineRangeMapping.modified)) : undefined, tx);
			});
			consoleObservableLogger.debug(`<<< Exiting constructor(model=${model},_options=${_options},_diffProviderFactoryService=${_diffProviderFactoryService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(originalLineNumber=${originalLineNumber},modifiedLineNumber=${modifiedLineNumber},lineCount=${lineCount},visibleLineCountTop=${visibleLineCountTop},visibleLineCountBottom=${visibleLineCountBottom})`);
		}));
	}

	public ensureModifiedLineIsVisible(lineNumber: number, preference: RevealPreference, tx: ITransaction | undefined): void {
		if (this.diff.get()?.mappings.length === 0) {
			consoleObservableLogger.debug(`>>> Entering ensureModifiedLineIsVisible(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting ensureModifiedLineIsVisible(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			return;
		}
		const unchangedRegions = this._unchangedRegions.get()?.regions || [];
		consoleObservableLogger.debug(`ensureModifiedLineIsVisible(lineNumber=${lineNumber},preference=${preference},tx=${tx}): unchangedRegions → ${unchangedRegions}`);
		for (const r of unchangedRegions) {
			if (r.getHiddenModifiedRange(undefined).contains(lineNumber)) {
				r.showModifiedLine(lineNumber, preference, tx);
				return;
			}
		}
	}

	public ensureOriginalLineIsVisible(lineNumber: number, preference: RevealPreference, tx: ITransaction | undefined): void {
		if (this.diff.get()?.mappings.length === 0) {
			consoleObservableLogger.debug(`>>> Entering ensureOriginalLineIsVisible(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting ensureOriginalLineIsVisible(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			return;
		}
		const unchangedRegions = this._unchangedRegions.get()?.regions || [];
		consoleObservableLogger.debug(`ensureOriginalLineIsVisible(lineNumber=${lineNumber},preference=${preference},tx=${tx}): unchangedRegions → ${unchangedRegions}`);
		for (const r of unchangedRegions) {
			if (r.getHiddenOriginalRange(undefined).contains(lineNumber)) {
				r.showOriginalLine(lineNumber, preference, tx);
				return;
			}
		}
	}

	public async waitForDiff(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering waitForDiff()');
		await waitForState(this.isDiffUpToDate, s => s, undefined, this._cancellationTokenSource.token).catch(rejectIfNotCanceled);
		consoleObservableLogger.error('Exception in waitForDiff():', (rejectIfNotCanceled as Error).message, rejectIfNotCanceled);
	}

	public serializeState(): SerializedState {
		consoleObservableLogger.debug('>>> Entering serializeState()');
		const regions = this._unchangedRegions.get();
		consoleObservableLogger.debug('<<< Exiting serializeState()');
		return {
			collapsedRegions: regions?.regions.map(r => ({ range: r.getHiddenModifiedRange(undefined).serialize() }))
		};
	}

	public restoreSerializedState(state: SerializedState): void {
		const ranges = state.collapsedRegions?.map(r => LineRange.deserialize(r.range));
		consoleObservableLogger.debug(`restoreSerializedState(state=${state}): ranges → ${ranges}`);
		const regions = this._unchangedRegions.get();
		consoleObservableLogger.debug(`restoreSerializedState(state=${state}): regions → ${regions}`);
		if (!regions || !ranges) {
			consoleObservableLogger.debug(`>>> Entering restoreSerializedState(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting restoreSerializedState(state=${state})`);
			return;
		}
		transaction(tx => {
			for (const r of regions.regions) {
				for (const range of ranges) {
					if (r.modifiedUnchangedRange.intersect(range)) {
						r.setHiddenModifiedRange(range, tx);
						break;
					}
				}
			}
		});
	}
}

function normalizeDocumentDiff(diff: IDocumentDiff, original: ITextModel, modified: ITextModel): IDocumentDiff {
	consoleObservableLogger.debug(`>>> Entering normalizeDocumentDiff(diff=${diff},original=${original},modified=${modified})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeDocumentDiff(diff=${diff},original=${original},modified=${modified})`);
	return {
		changes: diff.changes.map(c => new DetailedLineRangeMapping(
			c.original,
			c.modified,
			c.innerChanges ? c.innerChanges.map(i => normalizeRangeMapping(i, original, modified)) : undefined
		)),
		moves: diff.moves,
		identical: diff.identical,
		quitEarly: diff.quitEarly,
	};
}

function normalizeRangeMapping(rangeMapping: RangeMapping, original: ITextModel, modified: ITextModel): RangeMapping {
	let originalRange = rangeMapping.originalRange;
	let modifiedRange = rangeMapping.modifiedRange;
	if (
		originalRange.startColumn === 1 && modifiedRange.startColumn === 1 &&
		(originalRange.endColumn !== 1 || modifiedRange.endColumn !== 1) &&
		originalRange.endColumn === original.getLineMaxColumn(originalRange.endLineNumber)
		&& modifiedRange.endColumn === modified.getLineMaxColumn(modifiedRange.endLineNumber)
		&& originalRange.endLineNumber < original.getLineCount()
		&& modifiedRange.endLineNumber < modified.getLineCount()
	) {
		originalRange = originalRange.setEndPosition(originalRange.endLineNumber + 1, 1);
		modifiedRange = modifiedRange.setEndPosition(modifiedRange.endLineNumber + 1, 1);
	}
	return new RangeMapping(originalRange, modifiedRange);
}

interface SerializedState {
	collapsedRegions: { range: ISerializedLineRange }[] | undefined;
}

export class DiffState {
	public static fromDiffResult(result: IDocumentDiff): DiffState {
		consoleObservableLogger.debug(`>>> Entering fromDiffResult(result=${result})`);
		consoleObservableLogger.debug(`<<< Exiting fromDiffResult(result=${result})`);
		return new DiffState(
			result.changes.map(c => new DiffMapping(c)),
			result.moves || [],
			result.identical,
			result.quitEarly,
		);
	}

	constructor(
		public readonly mappings: readonly DiffMapping[],
		public readonly movedTexts: readonly MovedText[],
		public readonly identical: boolean,
		public readonly quitEarly: boolean,
	) { }
}

export class DiffMapping {
	constructor(
		readonly lineRangeMapping: DetailedLineRangeMapping,
	) {
		/*
		readonly movedTo: MovedText | undefined,
		readonly movedFrom: MovedText | undefined,

		if (movedTo) {
			assertFn(() =>
				movedTo.lineRangeMapping.modifiedRange.equals(lineRangeMapping.modifiedRange)
				&& lineRangeMapping.originalRange.isEmpty
				&& !movedFrom
			);
		} else if (movedFrom) {
			assertFn(() =>
				movedFrom.lineRangeMapping.originalRange.equals(lineRangeMapping.originalRange)
				&& lineRangeMapping.modifiedRange.isEmpty
				&& !movedTo
			);
		}
		*/
	}
}

export class UnchangedRegion {
	public static fromDiffs(
		changes: readonly DetailedLineRangeMapping[],
		originalLineCount: number,
		modifiedLineCount: number,
		minHiddenLineCount: number,
		minContext: number,
	): UnchangedRegion[] {
		const inversedMappings = DetailedLineRangeMapping.inverse(changes, originalLineCount, modifiedLineCount);
		const result: UnchangedRegion[] = [];

		for (const mapping of inversedMappings) {
			let origStart = mapping.original.startLineNumber;
			let modStart = mapping.modified.startLineNumber;
			let length = mapping.original.length;

			const atStart = origStart === 1 && modStart === 1;
			const atEnd = origStart + length === originalLineCount + 1 && modStart + length === modifiedLineCount + 1;

			if ((atStart || atEnd) && length >= minContext + minHiddenLineCount) {
				if (atStart && !atEnd) {
					length -= minContext;
				}
				if (atEnd && !atStart) {
					origStart += minContext;
					modStart += minContext;
					length -= minContext;
				}
				result.push(new UnchangedRegion(origStart, modStart, length, 0, 0));
			} else if (length >= minContext * 2 + minHiddenLineCount) {
				origStart += minContext;
				modStart += minContext;
				length -= minContext * 2;
				result.push(new UnchangedRegion(origStart, modStart, length, 0, 0));
			}
		}

		consoleObservableLogger.debug(`<<< Exiting fromDiffs(changes=${changes},originalLineCount=${originalLineCount},modifiedLineCount=${modifiedLineCount},minHiddenLineCount=${minHiddenLineCount},minContext=${minContext})`);
		return result;
	}

	public get originalUnchangedRange(): LineRange {
		return LineRange.ofLength(this.originalLineNumber, this.lineCount);
	}

	public get modifiedUnchangedRange(): LineRange {
		return LineRange.ofLength(this.modifiedLineNumber, this.lineCount);
	}

	private readonly _visibleLineCountTop = observableValue<number>(this, 0);
	public readonly visibleLineCountTop: ISettableObservable<number> = this._visibleLineCountTop;

	private readonly _visibleLineCountBottom = observableValue<number>(this, 0);
	public readonly visibleLineCountBottom: ISettableObservable<number> = this._visibleLineCountBottom;

	private readonly _shouldHideControls = derived(this, reader => /** @description isVisible */
		this.visibleLineCountTop.read(reader) + this.visibleLineCountBottom.read(reader) === this.lineCount && !this.isDragged.read(reader));

	public readonly isDragged = observableValue<undefined | 'bottom' | 'top'>(this, undefined);

	constructor(
		public readonly originalLineNumber: number,
		public readonly modifiedLineNumber: number,
		public readonly lineCount: number,
		visibleLineCountTop: number,
		visibleLineCountBottom: number,
	) {
		const visibleLineCountTop2 = Math.max(Math.min(visibleLineCountTop, this.lineCount), 0);
		const visibleLineCountBottom2 = Math.max(Math.min(visibleLineCountBottom, this.lineCount - visibleLineCountTop), 0);

		softAssert(visibleLineCountTop === visibleLineCountTop2);
		softAssert(visibleLineCountBottom === visibleLineCountBottom2);

		this._visibleLineCountTop.set(visibleLineCountTop2, undefined);
		this._visibleLineCountBottom.set(visibleLineCountBottom2, undefined);
	}

	public setVisibleRanges(visibleRanges: LineRangeMapping[], tx: ITransaction): UnchangedRegion[] {
		const result: UnchangedRegion[] = [];

		const hiddenModified = new LineRangeSet(visibleRanges.map(r => r.modified)).subtractFrom(this.modifiedUnchangedRange);
		consoleObservableLogger.debug(`setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx}): hiddenModified → ${hiddenModified}`);

		let originalStartLineNumber = this.originalLineNumber;
		consoleObservableLogger.debug(`setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx}): originalStartLineNumber → ${originalStartLineNumber}`);
		let modifiedStartLineNumber = this.modifiedLineNumber;
		consoleObservableLogger.debug(`setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx}): modifiedStartLineNumber → ${modifiedStartLineNumber}`);
		const modifiedEndLineNumberEx = this.modifiedLineNumber + this.lineCount;
		if (hiddenModified.ranges.length === 0) {
			consoleObservableLogger.debug(`>>> Entering setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx})`);
			this.showAll(tx);
			consoleObservableLogger.debug(`<<< Exiting setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx})`);
			result.push(this);
		} else {
			let i = 0;
			for (const r of hiddenModified.ranges) {
				const isLast = i === hiddenModified.ranges.length - 1;
				i++;

				const length = (isLast ? modifiedEndLineNumberEx : r.endLineNumberExclusive) - modifiedStartLineNumber;
				consoleObservableLogger.debug(`setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx}): length → ${length}`);

				const newR = new UnchangedRegion(originalStartLineNumber, modifiedStartLineNumber, length, 0, 0);
				consoleObservableLogger.debug(`setVisibleRanges(visibleRanges=${visibleRanges},tx=${tx}): newR → ${newR}`);
				newR.setHiddenModifiedRange(r, tx);
				result.push(newR);

				originalStartLineNumber = newR.originalUnchangedRange.endLineNumberExclusive;
				modifiedStartLineNumber = newR.modifiedUnchangedRange.endLineNumberExclusive;
			}
		}

		return result;
	}

	public shouldHideControls(reader: IReader | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldHideControls(reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting shouldHideControls(reader=${reader})`);
		return this._shouldHideControls.read(reader);
	}

	public getHiddenOriginalRange(reader: IReader | undefined): LineRange {
		consoleObservableLogger.debug(`>>> Entering getHiddenOriginalRange(reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting getHiddenOriginalRange(reader=${reader})`);
		return LineRange.ofLength(
			this.originalLineNumber + this._visibleLineCountTop.read(reader),
			this.lineCount - this._visibleLineCountTop.read(reader) - this._visibleLineCountBottom.read(reader),
		);
	}

	public getHiddenModifiedRange(reader: IReader | undefined): LineRange {
		consoleObservableLogger.debug(`>>> Entering getHiddenModifiedRange(reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting getHiddenModifiedRange(reader=${reader})`);
		return LineRange.ofLength(
			this.modifiedLineNumber + this._visibleLineCountTop.read(reader),
			this.lineCount - this._visibleLineCountTop.read(reader) - this._visibleLineCountBottom.read(reader),
		);
	}

	public setHiddenModifiedRange(range: LineRange, tx: ITransaction) {
		consoleObservableLogger.debug(`>>> Entering setHiddenModifiedRange(range=${range},tx=${tx})`);
		const visibleLineCountTop = range.startLineNumber - this.modifiedLineNumber;
		const visibleLineCountBottom = (this.modifiedLineNumber + this.lineCount) - range.endLineNumberExclusive;
		this.setState(visibleLineCountTop, visibleLineCountBottom, tx);
		consoleObservableLogger.debug(`setHiddenModifiedRange(range=${range},tx=${tx}): visibleLineCountBottom → ${visibleLineCountBottom}`);
	}

	public getMaxVisibleLineCountTop() {
		consoleObservableLogger.debug('>>> Entering getMaxVisibleLineCountTop()');
		consoleObservableLogger.debug('<<< Exiting getMaxVisibleLineCountTop()');
		return this.lineCount - this._visibleLineCountBottom.get();
	}

	public getMaxVisibleLineCountBottom() {
		consoleObservableLogger.debug('>>> Entering getMaxVisibleLineCountBottom()');
		consoleObservableLogger.debug('<<< Exiting getMaxVisibleLineCountBottom()');
		return this.lineCount - this._visibleLineCountTop.get();
	}

	public showMoreAbove(count = 10, tx: ITransaction | undefined): void {
		consoleObservableLogger.debug(`>>> Entering showMoreAbove(count=${count},tx=${tx})`);
		const maxVisibleLineCountTop = this.getMaxVisibleLineCountTop();
		consoleObservableLogger.debug(`showMoreAbove(count=${count},tx=${tx}): maxVisibleLineCountTop → ${maxVisibleLineCountTop}`);
		this._visibleLineCountTop.set(Math.min(this._visibleLineCountTop.get() + count, maxVisibleLineCountTop), tx);
		consoleObservableLogger.debug(`<<< Exiting showMoreAbove(count=${count},tx=${tx})`);
	}

	public showMoreBelow(count = 10, tx: ITransaction | undefined): void {
		consoleObservableLogger.debug(`>>> Entering showMoreBelow(count=${count},tx=${tx})`);
		const maxVisibleLineCountBottom = this.lineCount - this._visibleLineCountTop.get();
		consoleObservableLogger.debug(`showMoreBelow(count=${count},tx=${tx}): maxVisibleLineCountBottom → ${maxVisibleLineCountBottom}`);
		this._visibleLineCountBottom.set(Math.min(this._visibleLineCountBottom.get() + count, maxVisibleLineCountBottom), tx);
		consoleObservableLogger.debug(`<<< Exiting showMoreBelow(count=${count},tx=${tx})`);
	}

	public showAll(tx: ITransaction | undefined): void {
		consoleObservableLogger.debug(`>>> Entering showAll(tx=${tx})`);
		this._visibleLineCountBottom.set(this.lineCount - this._visibleLineCountTop.get(), tx);
		consoleObservableLogger.debug(`<<< Exiting showAll(tx=${tx})`);
	}

	public showModifiedLine(lineNumber: number, preference: RevealPreference, tx: ITransaction | undefined): void {
		const top = lineNumber + 1 - (this.modifiedLineNumber + this._visibleLineCountTop.get());
		consoleObservableLogger.debug(`showModifiedLine(lineNumber=${lineNumber},preference=${preference},tx=${tx}): top → ${top}`);
		const bottom = (this.modifiedLineNumber - this._visibleLineCountBottom.get() + this.lineCount) - lineNumber;
		consoleObservableLogger.debug(`showModifiedLine(lineNumber=${lineNumber},preference=${preference},tx=${tx}): bottom → ${bottom}`);
		if (preference === RevealPreference.FromCloserSide && top < bottom || preference === RevealPreference.FromTop) {
			consoleObservableLogger.debug(`>>> Entering showModifiedLine(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting showModifiedLine(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			this._visibleLineCountTop.set(this._visibleLineCountTop.get() + top, tx);
		} else {
			this._visibleLineCountBottom.set(this._visibleLineCountBottom.get() + bottom, tx);
		}
	}

	public showOriginalLine(lineNumber: number, preference: RevealPreference, tx: ITransaction | undefined): void {
		const top = lineNumber - this.originalLineNumber;
		const bottom = (this.originalLineNumber + this.lineCount) - lineNumber;
		consoleObservableLogger.debug(`showOriginalLine(lineNumber=${lineNumber},preference=${preference},tx=${tx}): bottom → ${bottom}`);
		if (preference === RevealPreference.FromCloserSide && top < bottom || preference === RevealPreference.FromTop) {
			consoleObservableLogger.debug(`>>> Entering showOriginalLine(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting showOriginalLine(lineNumber=${lineNumber},preference=${preference},tx=${tx})`);
			this._visibleLineCountTop.set(Math.min(this._visibleLineCountTop.get() + bottom - top, this.getMaxVisibleLineCountTop()), tx);
		} else {
			this._visibleLineCountBottom.set(Math.min(this._visibleLineCountBottom.get() + top - bottom, this.getMaxVisibleLineCountBottom()), tx);
		}
	}

	public collapseAll(tx: ITransaction | undefined): void {
		consoleObservableLogger.debug(`>>> Entering collapseAll(tx=${tx})`);
		this._visibleLineCountTop.set(0, tx);
		this._visibleLineCountBottom.set(0, tx);
		consoleObservableLogger.debug(`<<< Exiting collapseAll(tx=${tx})`);
	}

	public setState(visibleLineCountTop: number, visibleLineCountBottom: number, tx: ITransaction | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setState(visibleLineCountTop=${visibleLineCountTop},visibleLineCountBottom=${visibleLineCountBottom},tx=${tx})`);
		visibleLineCountTop = Math.max(Math.min(visibleLineCountTop, this.lineCount), 0);
		visibleLineCountBottom = Math.max(Math.min(visibleLineCountBottom, this.lineCount - visibleLineCountTop), 0);
		consoleObservableLogger.debug(`setState(visibleLineCountTop=${visibleLineCountTop},visibleLineCountBottom=${visibleLineCountBottom},tx=${tx}): visibleLineCountTop → ${visibleLineCountTop}`);
		consoleObservableLogger.debug(`setState(visibleLineCountTop=${visibleLineCountTop},visibleLineCountBottom=${visibleLineCountBottom},tx=${tx}): visibleLineCountBottom → ${visibleLineCountBottom}`);

		this._visibleLineCountTop.set(visibleLineCountTop, tx);
		this._visibleLineCountBottom.set(visibleLineCountBottom, tx);
		consoleObservableLogger.debug(`<<< Exiting setState(visibleLineCountTop=${visibleLineCountTop},visibleLineCountBottom=${visibleLineCountBottom},tx=${tx})`);
	}
}

export const enum RevealPreference {
	FromCloserSide,
	FromTop,
	FromBottom,
}

function applyOriginalEdits(diff: IDocumentDiff, textEdits: TextEditInfo[], originalTextModel: ITextModel, modifiedTextModel: ITextModel): IDocumentDiff | undefined {
	return undefined;
	/*
	TODO@hediet
	if (textEdits.length === 0) {
		consoleObservableLogger.debug(`>>> Entering applyOriginalEdits(diff=${diff},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel})`);
		consoleObservableLogger.debug(`<<< Exiting applyOriginalEdits(diff=${diff},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel})`);
		return diff;
	}

	const diff2 = flip(diff);
	const diff3 = applyModifiedEdits(diff2, textEdits, modifiedTextModel, originalTextModel);
	if (!diff3) {
		return undefined;
	}
	return flip(diff3);*/
}
/*
function flip(diff: IDocumentDiff): IDocumentDiff {
	consoleObservableLogger.debug(`>>> Entering flip(diff=${diff})`);
	consoleObservableLogger.debug(`<<< Exiting flip(diff=${diff})`);
	return {
		changes: diff.changes.map(c => c.flip()),
		moves: diff.moves.map(m => m.flip()),
		identical: diff.identical,
		quitEarly: diff.quitEarly,
	};
}
*/
function applyModifiedEdits(diff: IDocumentDiff, textEdits: TextEditInfo[], originalTextModel: ITextModel, modifiedTextModel: ITextModel): IDocumentDiff | undefined {
	return undefined;
	/*
	TODO@hediet
	if (textEdits.length === 0) {
		consoleObservableLogger.debug(`>>> Entering applyModifiedEdits(diff=${diff},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel})`);
		consoleObservableLogger.debug(`<<< Exiting applyModifiedEdits(diff=${diff},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel})`);
		return diff;
	}
	if (diff.changes.some(c => !c.innerChanges) || diff.moves.length > 0) {
		// TODO support these cases
		return undefined;
	}

	const changes = applyModifiedEditsToLineRangeMappings(diff.changes, textEdits, originalTextModel, modifiedTextModel);

	const moves = diff.moves.map(m => {
		const newModifiedRange = applyEditToLineRange(m.lineRangeMapping.modified, textEdits);
		return newModifiedRange ? new MovedText(
			new SimpleLineRangeMapping(m.lineRangeMapping.original, newModifiedRange),
			applyModifiedEditsToLineRangeMappings(m.changes, textEdits, originalTextModel, modifiedTextModel),
		) : undefined;
	}).filter(isDefined);

	return {
		identical: false,
		quitEarly: false,
		changes,
		moves,
	};*/
}
/*
function applyEditToLineRange(range: LineRange, textEdits: TextEditInfo[]): LineRange | undefined {
	let rangeStartLineNumber = range.startLineNumber;
	consoleObservableLogger.debug(`applyEditToLineRange(range=${range},textEdits=${textEdits}): rangeStartLineNumber → ${rangeStartLineNumber}`);
	let rangeEndLineNumberEx = range.endLineNumberExclusive;
	consoleObservableLogger.debug(`applyEditToLineRange(range=${range},textEdits=${textEdits}): rangeEndLineNumberEx → ${rangeEndLineNumberEx}`);

	for (let i = textEdits.length - 1; i >= 0; i--) {
		consoleObservableLogger.debug(`>>> Entering applyEditToLineRange(range=${range},textEdits=${textEdits})`);
		const textEdit = textEdits[i];
		const textEditStartLineNumber = lengthGetLineCount(textEdit.startOffset) + 1;
		consoleObservableLogger.debug(`applyEditToLineRange(range=${range},textEdits=${textEdits}): textEditStartLineNumber → ${textEditStartLineNumber}`);
		const textEditEndLineNumber = lengthGetLineCount(textEdit.endOffset) + 1;
		consoleObservableLogger.debug(`applyEditToLineRange(range=${range},textEdits=${textEdits}): textEditEndLineNumber → ${textEditEndLineNumber}`);
		const newLengthLineCount = lengthGetLineCount(textEdit.newLength);
		consoleObservableLogger.debug(`applyEditToLineRange(range=${range},textEdits=${textEdits}): newLengthLineCount → ${newLengthLineCount}`);
		const delta = newLengthLineCount - (textEditEndLineNumber - textEditStartLineNumber);
		consoleObservableLogger.debug(`applyEditToLineRange(range=${range},textEdits=${textEdits}): delta → ${delta}`);

		if (textEditEndLineNumber < rangeStartLineNumber) {
			// the text edit is before us
			rangeStartLineNumber += delta;
			rangeEndLineNumberEx += delta;
		} else if (textEditStartLineNumber > rangeEndLineNumberEx) {
			// the text edit is after us
			// NOOP
		} else if (textEditStartLineNumber < rangeStartLineNumber && rangeEndLineNumberEx < textEditEndLineNumber) {
			// the range is fully contained in the text edit
			return undefined;
		} else if (textEditStartLineNumber < rangeStartLineNumber && textEditEndLineNumber <= rangeEndLineNumberEx) {
			// the text edit ends inside our range
			rangeStartLineNumber = textEditEndLineNumber + 1;
			rangeStartLineNumber += delta;
			rangeEndLineNumberEx += delta;
		} else if (rangeStartLineNumber <= textEditStartLineNumber && textEditEndLineNumber < rangeStartLineNumber) {
			// the text edit starts inside our range
			rangeEndLineNumberEx = textEditStartLineNumber;
		} else {
			rangeEndLineNumberEx += delta;
		consoleObservableLogger.debug(`<<< Exiting applyEditToLineRange(range=${range},textEdits=${textEdits})`);
		}
	}

	return new LineRange(rangeStartLineNumber, rangeEndLineNumberEx);
}

function applyModifiedEditsToLineRangeMappings(changes: readonly LineRangeMapping[], textEdits: TextEditInfo[], originalTextModel: ITextModel, modifiedTextModel: ITextModel): LineRangeMapping[] {
	const diffTextEdits = changes.flatMap(c => c.innerChanges!.map(c => new TextEditInfo(
		positionToLength(c.originalRange.getStartPosition()),
		positionToLength(c.originalRange.getEndPosition()),
		lengthOfRange(c.modifiedRange).toLength(),
	)));

	consoleObservableLogger.debug(`applyModifiedEditsToLineRangeMappings(changes=${changes},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel}): diffTextEdits → ${diffTextEdits}`);
	const combined = combineTextEditInfos(diffTextEdits, textEdits);
	consoleObservableLogger.debug(`applyModifiedEditsToLineRangeMappings(changes=${changes},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel}): combined → ${combined}`);

	let lastOriginalEndOffset = lengthZero;
	consoleObservableLogger.debug(`applyModifiedEditsToLineRangeMappings(changes=${changes},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel}): lastOriginalEndOffset → ${lastOriginalEndOffset}`);
	let lastModifiedEndOffset = lengthZero;
	consoleObservableLogger.debug(`>>> Entering applyModifiedEditsToLineRangeMappings(changes=${changes},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel})`);
	const rangeMappings = combined.map(c => {
		const modifiedStartOffset = lengthAdd(lastModifiedEndOffset, lengthDiffNonNegative(lastOriginalEndOffset, c.startOffset));
		lastOriginalEndOffset = c.endOffset;
		lastModifiedEndOffset = lengthAdd(modifiedStartOffset, c.newLength);

		return new RangeMapping(
			Range.fromPositions(lengthToPosition(c.startOffset), lengthToPosition(c.endOffset)),
			Range.fromPositions(lengthToPosition(modifiedStartOffset), lengthToPosition(lastModifiedEndOffset)),
		);
	});

	const newChanges = lineRangeMappingFromRangeMappings(
		rangeMappings,
		originalTextModel.getLinesContent(),
		modifiedTextModel.getLinesContent(),
	);
	consoleObservableLogger.debug(`<<< Exiting applyModifiedEditsToLineRangeMappings(changes=${changes},textEdits=${textEdits},originalTextModel=${originalTextModel},modifiedTextModel=${modifiedTextModel})`);
	return newChanges;
}
*/
