/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../base/common/lifecycle.js';
import { WrappingIndent } from '../config/editorOptions.js';
import { FontInfo } from '../config/fontInfo.js';
import { IPosition, Position } from '../core/position.js';
import { Range } from '../core/range.js';
import { IModelDecoration, IModelDeltaDecoration, ITextModel, PositionAffinity } from '../model.js';
import { IActiveIndentGuideInfo, BracketGuideOptions, IndentGuide, IndentGuideHorizontalLine } from '../textModelGuides.js';
import { ModelDecorationOptions } from '../model/textModel.js';
import * as viewEvents from '../viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { createModelLineProjection, IModelLineProjection } from './modelLineProjection.js';
import { ILineBreaksComputer, ModelLineProjectionData, InjectedText, ILineBreaksComputerFactory, ILineBreaksComputerContext } from '../modelLineProjectionData.js';
import { ConstantTimePrefixSumComputer } from '../model/prefixSumComputer.js';
import { ViewLineData } from '../viewModel.js';
import { ICoordinatesConverter, IdentityCoordinatesConverter } from '../coordinatesConverter.js';
import { LineInjectedText } from '../textModelEvents.js';

export interface IViewModelLines extends IDisposable {
	createCoordinatesConverter(): ICoordinatesConverter;

	setWrappingSettings(fontInfo: FontInfo, wrappingStrategy: 'simple' | 'advanced', wrappingColumn: number, wrappingIndent: WrappingIndent, wordBreak: 'normal' | 'keepAll'): boolean;
	setTabSize(newTabSize: number): boolean;
	getHiddenAreas(): Range[];
	setHiddenAreas(_ranges: readonly Range[]): boolean;

	createLineBreaksComputer(context?: ILineBreaksComputerContext): ILineBreaksComputer;
	onModelFlushed(): void;
	onModelLinesDeleted(versionId: number | null, fromLineNumber: number, toLineNumber: number): viewEvents.ViewLinesDeletedEvent | null;
	onModelLinesInserted(versionId: number | null, fromLineNumber: number, toLineNumber: number, lineBreaks: (ModelLineProjectionData | null)[]): viewEvents.ViewLinesInsertedEvent | null;
	onModelLineChanged(versionId: number | null, lineNumber: number, lineBreakData: ModelLineProjectionData | null): [boolean, viewEvents.ViewLinesChangedEvent | null, viewEvents.ViewLinesInsertedEvent | null, viewEvents.ViewLinesDeletedEvent | null];
	acceptVersionId(versionId: number): void;

	getViewLineCount(): number;
	getActiveIndentGuide(viewLineNumber: number, minLineNumber: number, maxLineNumber: number): IActiveIndentGuideInfo;
	getViewLinesIndentGuides(viewStartLineNumber: number, viewEndLineNumber: number): number[];
	getViewLinesBracketGuides(startLineNumber: number, endLineNumber: number, activePosition: IPosition | null, options: BracketGuideOptions): IndentGuide[][];
	getViewLineContent(viewLineNumber: number): string;
	getViewLineLength(viewLineNumber: number): number;
	getViewLineMinColumn(viewLineNumber: number): number;
	getViewLineMaxColumn(viewLineNumber: number): number;
	getViewLineData(viewLineNumber: number): ViewLineData;
	getViewLinesData(viewStartLineNumber: number, viewEndLineNumber: number, needed: boolean[]): Array<ViewLineData | null>;

	getDecorationsInRange(range: Range, ownerId: number, filterOutValidation: boolean, filterFontDecorations: boolean, onlyMinimapDecorations: boolean, onlyMarginDecorations: boolean): IModelDecoration[];

	getInjectedTextAt(viewPosition: Position): InjectedText | null;

	normalizePosition(position: Position, affinity: PositionAffinity): Position;
	/**
	 * Gets the column at which indentation stops at a given line.
	 * @internal
	*/
	getLineIndentColumn(lineNumber: number): number;
}

export class ViewModelLinesFromProjectedModel implements IViewModelLines {
	private readonly _editorId: number;
	private readonly model: ITextModel;
	private _validModelVersionId: number;

	private readonly _domLineBreaksComputerFactory: ILineBreaksComputerFactory;
	private readonly _monospaceLineBreaksComputerFactory: ILineBreaksComputerFactory;

	private fontInfo: FontInfo;
	private tabSize: number;
	private wrappingColumn: number;
	private wrappingIndent: WrappingIndent;
	private wordBreak: 'normal' | 'keepAll';
	private wrappingStrategy: 'simple' | 'advanced';
	private wrapOnEscapedLineFeeds: boolean;

	private modelLineProjections!: IModelLineProjection[];

	/**
	 * Reflects the sum of the line counts of all projected model lines.
	*/
	private projectedModelLineLineCounts!: ConstantTimePrefixSumComputer;

	private hiddenAreasDecorationIds!: string[];

	constructor(
		editorId: number,
		model: ITextModel,
		domLineBreaksComputerFactory: ILineBreaksComputerFactory,
		monospaceLineBreaksComputerFactory: ILineBreaksComputerFactory,
		fontInfo: FontInfo,
		tabSize: number,
		wrappingStrategy: 'simple' | 'advanced',
		wrappingColumn: number,
		wrappingIndent: WrappingIndent,
		wordBreak: 'normal' | 'keepAll',
		wrapOnEscapedLineFeeds: boolean
	) {
		this._editorId = editorId;
		this.model = model;
		this._validModelVersionId = -1;
		this._domLineBreaksComputerFactory = domLineBreaksComputerFactory;
		this._monospaceLineBreaksComputerFactory = monospaceLineBreaksComputerFactory;
		this.fontInfo = fontInfo;
		this.tabSize = tabSize;
		this.wrappingStrategy = wrappingStrategy;
		this.wrappingColumn = wrappingColumn;
		this.wrappingIndent = wrappingIndent;
		this.wordBreak = wordBreak;
		this.wrapOnEscapedLineFeeds = wrapOnEscapedLineFeeds;

		this._constructLines(/*resetHiddenAreas*/true, null);
	}

	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.hiddenAreasDecorationIds = this.model.deltaDecorations(this.hiddenAreasDecorationIds, []);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public createCoordinatesConverter(): ICoordinatesConverter {
		consoleObservableLogger.debug('>>> Entering createCoordinatesConverter()');
		consoleObservableLogger.debug('<<< Exiting createCoordinatesConverter()');
		return new CoordinatesConverter(this);
	}

	private _constructLines(resetHiddenAreas: boolean, previousLineBreaks: ((ModelLineProjectionData | null)[]) | null): void {
		this.modelLineProjections = [];

		if (resetHiddenAreas) {
			consoleObservableLogger.debug(`>>> Entering _constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks})`);
			consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): this.modelLineProjections → ${this.modelLineProjections}`);
			consoleObservableLogger.debug(`<<< Exiting _constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks})`);
			this.hiddenAreasDecorationIds = this.model.deltaDecorations(this.hiddenAreasDecorationIds, []);
		}

		const linesContent = this.model.getLinesContent();
		consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): linesContent → ${linesContent}`);
		const lineCount = linesContent.length;
		const lineBreaksComputer = this.createLineBreaksComputer();
		consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): lineBreaksComputer → ${lineBreaksComputer}`);

		for (let i = 0; i < lineCount; i++) {
			lineBreaksComputer.addRequest(i + 1, previousLineBreaks ? previousLineBreaks[i] : null);
		}
		const linesBreaks = lineBreaksComputer.finalize();
		consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): linesBreaks → ${linesBreaks}`);

		const values: number[] = [];

		const hiddenAreas = this.hiddenAreasDecorationIds.map((areaId) => this.model.getDecorationRange(areaId)!).sort(Range.compareRangesUsingStarts);
		consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): hiddenAreas → ${hiddenAreas}`);
		let hiddenAreaStart = 1, hiddenAreaEnd = 0;
		consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): hiddenAreaStart → ${hiddenAreaStart}`);
		let hiddenAreaIdx = -1;
		let nextLineNumberToUpdateHiddenArea = (hiddenAreaIdx + 1 < hiddenAreas.length) ? hiddenAreaEnd + 1 : lineCount + 2;
		consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): nextLineNumberToUpdateHiddenArea → ${nextLineNumberToUpdateHiddenArea}`);

		for (let i = 0; i < lineCount; i++) {
			const lineNumber = i + 1;

			if (lineNumber === nextLineNumberToUpdateHiddenArea) {
				hiddenAreaIdx++;
				hiddenAreaStart = hiddenAreas[hiddenAreaIdx].startLineNumber;
				hiddenAreaEnd = hiddenAreas[hiddenAreaIdx].endLineNumber;
				nextLineNumberToUpdateHiddenArea = (hiddenAreaIdx + 1 < hiddenAreas.length) ? hiddenAreaEnd + 1 : lineCount + 2;
			}

			const isInHiddenArea = (lineNumber >= hiddenAreaStart && lineNumber <= hiddenAreaEnd);
			consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): isInHiddenArea → ${isInHiddenArea}`);
			const line = createModelLineProjection(linesBreaks[i], !isInHiddenArea);
			consoleObservableLogger.debug(`_constructLines(resetHiddenAreas=${resetHiddenAreas},previousLineBreaks=${previousLineBreaks}): line → ${line}`);
			values[i] = line.getViewLineCount();
			this.modelLineProjections[i] = line;
		}

		this._validModelVersionId = this.model.getVersionId();

		this.projectedModelLineLineCounts = new ConstantTimePrefixSumComputer(values);

		this._ensureAtLeastOneVisibleLine();
	}

	public getHiddenAreas(): Range[] {
		consoleObservableLogger.debug('>>> Entering getHiddenAreas()');
		consoleObservableLogger.debug('<<< Exiting getHiddenAreas()');
		return this.hiddenAreasDecorationIds.map(
			(decId) => this.model.getDecorationRange(decId)!
		);
	}

	public setHiddenAreas(_ranges: Range[]): boolean {
		const validatedRanges = _ranges.map(r => this.model.validateRange(r));
		consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): validatedRanges → ${validatedRanges}`);
		const newRanges = normalizeLineRanges(validatedRanges);
		consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): newRanges → ${newRanges}`);

		// TODO@Martin: Please stop calling this method on each model change!

		// This checks if there really was a change
		const oldRanges = this.hiddenAreasDecorationIds.map((areaId) => this.model.getDecorationRange(areaId)!).sort(Range.compareRangesUsingStarts);
		consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): oldRanges → ${oldRanges}`);
		if (newRanges.length === oldRanges.length) {
			consoleObservableLogger.debug(`>>> Entering setHiddenAreas(_ranges=${_ranges})`);
			let hasDifference = false;
			for (let i = 0; i < newRanges.length; i++) {
				consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): hasDifference → ${hasDifference}`);
				if (!newRanges[i].equalsRange(oldRanges[i])) {
					hasDifference = true;
					break;
				}
			}
			if (!hasDifference) {
				return false;
			consoleObservableLogger.debug(`<<< Exiting setHiddenAreas(_ranges=${_ranges})`);
			}
		}

		const newDecorations = newRanges.map<IModelDeltaDecoration>(
			(r) =>
			({
				range: r,
				options: ModelDecorationOptions.EMPTY,
			})
		);

		this.hiddenAreasDecorationIds = this.model.deltaDecorations(this.hiddenAreasDecorationIds, newDecorations);

		const hiddenAreas = newRanges;
		let hiddenAreaStart = 1, hiddenAreaEnd = 0;
		consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): hiddenAreaStart → ${hiddenAreaStart}`);
		let hiddenAreaIdx = -1;
		let nextLineNumberToUpdateHiddenArea = (hiddenAreaIdx + 1 < hiddenAreas.length) ? hiddenAreaEnd + 1 : this.modelLineProjections.length + 2;
		consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): nextLineNumberToUpdateHiddenArea → ${nextLineNumberToUpdateHiddenArea}`);

		let hasVisibleLine = false;
		consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): hasVisibleLine → ${hasVisibleLine}`);
		for (let i = 0; i < this.modelLineProjections.length; i++) {
			const lineNumber = i + 1;

			if (lineNumber === nextLineNumberToUpdateHiddenArea) {
				hiddenAreaIdx++;
				hiddenAreaStart = hiddenAreas[hiddenAreaIdx].startLineNumber;
				hiddenAreaEnd = hiddenAreas[hiddenAreaIdx].endLineNumber;
				nextLineNumberToUpdateHiddenArea = (hiddenAreaIdx + 1 < hiddenAreas.length) ? hiddenAreaEnd + 1 : this.modelLineProjections.length + 2;
			}

			let lineChanged = false;
			consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): lineChanged → ${lineChanged}`);
			if (lineNumber >= hiddenAreaStart && lineNumber <= hiddenAreaEnd) {
				// Line should be hidden
				if (this.modelLineProjections[i].isVisible()) {
					this.modelLineProjections[i] = this.modelLineProjections[i].setVisible(false);
					lineChanged = true;
				}
			} else {
				hasVisibleLine = true;
				// Line should be visible
				if (!this.modelLineProjections[i].isVisible()) {
					this.modelLineProjections[i] = this.modelLineProjections[i].setVisible(true);
					lineChanged = true;
				}
			}
			if (lineChanged) {
				const newOutputLineCount = this.modelLineProjections[i].getViewLineCount();
				consoleObservableLogger.debug(`setHiddenAreas(_ranges=${_ranges}): newOutputLineCount → ${newOutputLineCount}`);
				this.projectedModelLineLineCounts.setValue(i, newOutputLineCount);
			}
		}

		if (!hasVisibleLine) {
			// Cannot have everything be hidden => reveal everything!
			this.setHiddenAreas([]);
		}

		return true;
	}

	public modelPositionIsVisible(modelLineNumber: number, _modelColumn: number): boolean {
		if (modelLineNumber < 1 || modelLineNumber > this.modelLineProjections.length) {
			consoleObservableLogger.debug(`>>> Entering modelPositionIsVisible(modelLineNumber=${modelLineNumber},_modelColumn=${_modelColumn})`);
			consoleObservableLogger.debug(`<<< Exiting modelPositionIsVisible(modelLineNumber=${modelLineNumber},_modelColumn=${_modelColumn})`);
			consoleObservableLogger.debug(`<<< Exiting modelPositionIsVisible(modelPosition=${modelPosition})`);
			// invalid arguments
			return false;
		}
		return this.modelLineProjections[modelLineNumber - 1].isVisible();
	}

	public getModelLineViewLineCount(modelLineNumber: number): number {
		if (modelLineNumber < 1 || modelLineNumber > this.modelLineProjections.length) {
			consoleObservableLogger.debug(`>>> Entering getModelLineViewLineCount(modelLineNumber=${modelLineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting getModelLineViewLineCount(modelLineNumber=${modelLineNumber})`);
			// invalid arguments
			return 1;
		}
		return this.modelLineProjections[modelLineNumber - 1].getViewLineCount();
	}

	public setTabSize(newTabSize: number): boolean {
		if (this.tabSize === newTabSize) {
			consoleObservableLogger.debug(`>>> Entering setTabSize(newTabSize=${newTabSize})`);
			consoleObservableLogger.debug(`<<< Exiting setTabSize(newTabSize=${newTabSize})`);
			consoleObservableLogger.debug(`<<< Exiting setTabSize(_newTabSize=${_newTabSize})`);
			return false;
		}
		this.tabSize = newTabSize;

		consoleObservableLogger.debug(`setTabSize(newTabSize=${newTabSize}): this.tabSize → ${this.tabSize}`);
		this._constructLines(/*resetHiddenAreas*/false, null);

		return true;
	}

	public setWrappingSettings(fontInfo: FontInfo, wrappingStrategy: 'simple' | 'advanced', wrappingColumn: number, wrappingIndent: WrappingIndent, wordBreak: 'normal' | 'keepAll'): boolean {
		const equalFontInfo = this.fontInfo.equals(fontInfo);
		const equalWrappingStrategy = (this.wrappingStrategy === wrappingStrategy);
		const equalWrappingColumn = (this.wrappingColumn === wrappingColumn);
		const equalWrappingIndent = (this.wrappingIndent === wrappingIndent);
		const equalWordBreak = (this.wordBreak === wordBreak);
		if (equalFontInfo && equalWrappingStrategy && equalWrappingColumn && equalWrappingIndent && equalWordBreak) {
			return false;
		}

		const onlyWrappingColumnChanged = (equalFontInfo && equalWrappingStrategy && !equalWrappingColumn && equalWrappingIndent && equalWordBreak);

		this.fontInfo = fontInfo;
		this.wrappingStrategy = wrappingStrategy;
		this.wrappingColumn = wrappingColumn;
		this.wrappingIndent = wrappingIndent;
		this.wordBreak = wordBreak;

		let previousLineBreaks: ((ModelLineProjectionData | null)[]) | null = null;
		if (onlyWrappingColumnChanged) {
			previousLineBreaks = [];
			for (let i = 0, len = this.modelLineProjections.length; i < len; i++) {
				previousLineBreaks[i] = this.modelLineProjections[i].getProjectionData();
			}
		}

		this._constructLines(/*resetHiddenAreas*/false, previousLineBreaks);

		return true;
	}

	public createLineBreaksComputer(_context?: ILineBreaksComputerContext): ILineBreaksComputer {
		const lineBreaksComputerFactory = (
			this.wrappingStrategy === 'advanced'
				? this._domLineBreaksComputerFactory
				: this._monospaceLineBreaksComputerFactory
		);
		const context: ILineBreaksComputerContext = _context ?? {
			getLineContent: (lineNumber: number): string => {
				consoleObservableLogger.debug(`>>> Entering createLineBreaksComputer(_context=${_context})`);
				consoleObservableLogger.debug(`<<< Exiting createLineBreaksComputer(_context=${_context})`);
				return this.model.getLineContent(lineNumber);
			},
			getLineInjectedText: (lineNumber: number): LineInjectedText[] => {
				return this.model.getLineInjectedText(lineNumber, this._editorId);
			}
		};
		return lineBreaksComputerFactory.createLineBreaksComputer(context, this.fontInfo, this.tabSize, this.wrappingColumn, this.wrappingIndent, this.wordBreak, this.wrapOnEscapedLineFeeds);
	}

	public onModelFlushed(): void {
		consoleObservableLogger.debug('>>> Entering onModelFlushed()');
		this._constructLines(/*resetHiddenAreas*/true, null);
		consoleObservableLogger.debug('<<< Exiting onModelFlushed()');
	}

	public onModelLinesDeleted(versionId: number | null, fromLineNumber: number, toLineNumber: number): viewEvents.ViewLinesDeletedEvent | null {
		if (!versionId || versionId <= this._validModelVersionId) {
			consoleObservableLogger.debug(`>>> Entering onModelLinesDeleted(versionId=${versionId},fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			// Here we check for versionId in case the lines were reconstructed in the meantime.
			// We don't want to apply stale change events on top of a newer read model state.
			consoleObservableLogger.debug(`<<< Exiting onModelLinesDeleted(versionId=${versionId},fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting onModelLinesDeleted(_versionId=${_versionId},fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber})`);
			return null;
		}

		const outputFromLineNumber = (fromLineNumber === 1 ? 1 : this.projectedModelLineLineCounts.getPrefixSum(fromLineNumber - 1) + 1);
		consoleObservableLogger.debug(`onModelLinesDeleted(versionId=${versionId},fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): outputFromLineNumber → ${outputFromLineNumber}`);
		const outputToLineNumber = this.projectedModelLineLineCounts.getPrefixSum(toLineNumber);
		consoleObservableLogger.debug(`onModelLinesDeleted(versionId=${versionId},fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber}): outputToLineNumber → ${outputToLineNumber}`);

		this.modelLineProjections.splice(fromLineNumber - 1, toLineNumber - fromLineNumber + 1);
		this.projectedModelLineLineCounts.removeValues(fromLineNumber - 1, toLineNumber - fromLineNumber + 1);

		return new viewEvents.ViewLinesDeletedEvent(outputFromLineNumber, outputToLineNumber);
	}

	public onModelLinesInserted(versionId: number | null, fromLineNumber: number, _toLineNumber: number, lineBreaks: (ModelLineProjectionData | null)[]): viewEvents.ViewLinesInsertedEvent | null {
		if (!versionId || versionId <= this._validModelVersionId) {
			consoleObservableLogger.debug(`>>> Entering onModelLinesInserted(versionId=${versionId},fromLineNumber=${fromLineNumber},_toLineNumber=${_toLineNumber},lineBreaks=${lineBreaks})`);
			// Here we check for versionId in case the lines were reconstructed in the meantime.
			// We don't want to apply stale change events on top of a newer read model state.
			consoleObservableLogger.debug(`<<< Exiting onModelLinesInserted(versionId=${versionId},fromLineNumber=${fromLineNumber},_toLineNumber=${_toLineNumber},lineBreaks=${lineBreaks})`);
			consoleObservableLogger.debug(`<<< Exiting onModelLinesInserted(_versionId=${_versionId},fromLineNumber=${fromLineNumber},toLineNumber=${toLineNumber},lineBreaks=${lineBreaks})`);
			return null;
		}

		// cannot use this.getHiddenAreas() because those decorations have already seen the effect of this model change
		const isInHiddenArea = (fromLineNumber > 2 && !this.modelLineProjections[fromLineNumber - 2].isVisible());
		consoleObservableLogger.debug(`onModelLinesInserted(versionId=${versionId},fromLineNumber=${fromLineNumber},_toLineNumber=${_toLineNumber},lineBreaks=${lineBreaks}): isInHiddenArea → ${isInHiddenArea}`);

		const outputFromLineNumber = (fromLineNumber === 1 ? 1 : this.projectedModelLineLineCounts.getPrefixSum(fromLineNumber - 1) + 1);
		consoleObservableLogger.debug(`onModelLinesInserted(versionId=${versionId},fromLineNumber=${fromLineNumber},_toLineNumber=${_toLineNumber},lineBreaks=${lineBreaks}): outputFromLineNumber → ${outputFromLineNumber}`);

		let totalOutputLineCount = 0;
		const insertLines: IModelLineProjection[] = [];
		const insertPrefixSumValues: number[] = [];

		for (let i = 0, len = lineBreaks.length; i < len; i++) {
			const line = createModelLineProjection(lineBreaks[i], !isInHiddenArea);
			consoleObservableLogger.debug(`onModelLinesInserted(versionId=${versionId},fromLineNumber=${fromLineNumber},_toLineNumber=${_toLineNumber},lineBreaks=${lineBreaks}): line → ${line}`);
			insertLines.push(line);

			const outputLineCount = line.getViewLineCount();
			consoleObservableLogger.debug(`onModelLinesInserted(versionId=${versionId},fromLineNumber=${fromLineNumber},_toLineNumber=${_toLineNumber},lineBreaks=${lineBreaks}): outputLineCount → ${outputLineCount}`);
			totalOutputLineCount += outputLineCount;
			insertPrefixSumValues[i] = outputLineCount;
		}

		// TODO@Alex: use arrays.arrayInsert
		this.modelLineProjections =
			this.modelLineProjections.slice(0, fromLineNumber - 1)
				.concat(insertLines)
				.concat(this.modelLineProjections.slice(fromLineNumber - 1));

		this.projectedModelLineLineCounts.insertValues(fromLineNumber - 1, insertPrefixSumValues);

		return new viewEvents.ViewLinesInsertedEvent(outputFromLineNumber, outputFromLineNumber + totalOutputLineCount - 1);
	}

	public onModelLineChanged(versionId: number | null, lineNumber: number, lineBreakData: ModelLineProjectionData | null): [boolean, viewEvents.ViewLinesChangedEvent | null, viewEvents.ViewLinesInsertedEvent | null, viewEvents.ViewLinesDeletedEvent | null] {
		if (versionId !== null && versionId <= this._validModelVersionId) {
			consoleObservableLogger.debug(`>>> Entering onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData})`);
			// Here we check for versionId in case the lines were reconstructed in the meantime.
			// We don't want to apply stale change events on top of a newer read model state.
			consoleObservableLogger.debug(`<<< Exiting onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData})`);
			consoleObservableLogger.debug(`<<< Exiting onModelLineChanged(_versionId=${_versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData})`);
			return [false, null, null, null];
		}

		const lineIndex = lineNumber - 1;

		const oldOutputLineCount = this.modelLineProjections[lineIndex].getViewLineCount();
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): oldOutputLineCount → ${oldOutputLineCount}`);
		const isVisible = this.modelLineProjections[lineIndex].isVisible();
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): isVisible → ${isVisible}`);
		const line = createModelLineProjection(lineBreakData, isVisible);
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): line → ${line}`);
		this.modelLineProjections[lineIndex] = line;
		const newOutputLineCount = this.modelLineProjections[lineIndex].getViewLineCount();
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): newOutputLineCount → ${newOutputLineCount}`);

		let lineMappingChanged = false;
		let changeFrom = 0;
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): changeFrom → ${changeFrom}`);
		let changeTo = -1;
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): changeTo → ${changeTo}`);
		let insertFrom = 0;
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): insertFrom → ${insertFrom}`);
		let insertTo = -1;
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): insertTo → ${insertTo}`);
		let deleteFrom = 0;
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): deleteFrom → ${deleteFrom}`);
		let deleteTo = -1;
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): deleteTo → ${deleteTo}`);

		if (oldOutputLineCount > newOutputLineCount) {
			changeFrom = this.projectedModelLineLineCounts.getPrefixSum(lineNumber - 1) + 1;
			changeTo = changeFrom + newOutputLineCount - 1;
			deleteFrom = changeTo + 1;
			deleteTo = deleteFrom + (oldOutputLineCount - newOutputLineCount) - 1;
			lineMappingChanged = true;
		} else if (oldOutputLineCount < newOutputLineCount) {
			changeFrom = this.projectedModelLineLineCounts.getPrefixSum(lineNumber - 1) + 1;
			changeTo = changeFrom + oldOutputLineCount - 1;
			insertFrom = changeTo + 1;
			insertTo = insertFrom + (newOutputLineCount - oldOutputLineCount) - 1;
			lineMappingChanged = true;
		} else {
			changeFrom = this.projectedModelLineLineCounts.getPrefixSum(lineNumber - 1) + 1;
			changeTo = changeFrom + newOutputLineCount - 1;
		}

		this.projectedModelLineLineCounts.setValue(lineIndex, newOutputLineCount);

		const viewLinesChangedEvent = (changeFrom <= changeTo ? new viewEvents.ViewLinesChangedEvent(changeFrom, changeTo - changeFrom + 1) : null);
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): viewLinesChangedEvent → ${viewLinesChangedEvent}`);
		const viewLinesInsertedEvent = (insertFrom <= insertTo ? new viewEvents.ViewLinesInsertedEvent(insertFrom, insertTo) : null);
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): viewLinesInsertedEvent → ${viewLinesInsertedEvent}`);
		const viewLinesDeletedEvent = (deleteFrom <= deleteTo ? new viewEvents.ViewLinesDeletedEvent(deleteFrom, deleteTo) : null);
		consoleObservableLogger.debug(`onModelLineChanged(versionId=${versionId},lineNumber=${lineNumber},lineBreakData=${lineBreakData}): viewLinesDeletedEvent → ${viewLinesDeletedEvent}`);

		return [lineMappingChanged, viewLinesChangedEvent, viewLinesInsertedEvent, viewLinesDeletedEvent];
	}

	public acceptVersionId(versionId: number): void {
		consoleObservableLogger.debug(`>>> Entering acceptVersionId(versionId=${versionId})`);
		consoleObservableLogger.debug(`acceptVersionId(versionId=${versionId}): this._validModelVersionId → ${this._validModelVersionId}`);
		this._validModelVersionId = versionId;
		consoleObservableLogger.debug(`<<< Exiting acceptVersionId(_versionId=${_versionId})`);
		this._ensureAtLeastOneVisibleLine();
		consoleObservableLogger.debug(`>>> Entering acceptVersionId(_versionId=${_versionId})`);
	}

	private _ensureAtLeastOneVisibleLine(): void {
		if (this.getViewLineCount() === 0 && this.modelLineProjections.length > 0) {
			consoleObservableLogger.debug('>>> Entering _ensureAtLeastOneVisibleLine()');
			this.modelLineProjections[0] = this.modelLineProjections[0].setVisible(true);
			this.projectedModelLineLineCounts.setValue(0, this.modelLineProjections[0].getViewLineCount());
			consoleObservableLogger.debug('<<< Exiting _ensureAtLeastOneVisibleLine()');
		}
	}

	public getViewLineCount(): number {
		consoleObservableLogger.debug('>>> Entering getViewLineCount()');
		consoleObservableLogger.debug('<<< Exiting getViewLineCount()');
		return this.projectedModelLineLineCounts.getTotalSum();
	}

	private _toValidViewLineNumber(viewLineNumber: number): number {
		if (viewLineNumber < 1) {
			consoleObservableLogger.debug(`>>> Entering _toValidViewLineNumber(viewLineNumber=${viewLineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting _toValidViewLineNumber(viewLineNumber=${viewLineNumber})`);
			return 1;
		}
		const viewLineCount = this.getViewLineCount();
		consoleObservableLogger.debug(`_toValidViewLineNumber(viewLineNumber=${viewLineNumber}): viewLineCount → ${viewLineCount}`);
		if (viewLineNumber > viewLineCount) {
			return viewLineCount;
		}
		return viewLineNumber | 0;
	}

	public getActiveIndentGuide(viewLineNumber: number, minLineNumber: number, maxLineNumber: number): IActiveIndentGuideInfo {
		consoleObservableLogger.debug(`>>> Entering getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber})`);
		viewLineNumber = this._toValidViewLineNumber(viewLineNumber);
		minLineNumber = this._toValidViewLineNumber(minLineNumber);
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): viewLineNumber → ${viewLineNumber}`);
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): minLineNumber → ${minLineNumber}`);
		maxLineNumber = this._toValidViewLineNumber(maxLineNumber);

		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): maxLineNumber → ${maxLineNumber}`);
		const modelPosition = this.convertViewPositionToModelPosition(viewLineNumber, this.getViewLineMinColumn(viewLineNumber));
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): modelPosition → ${modelPosition}`);
		const modelMinPosition = this.convertViewPositionToModelPosition(minLineNumber, this.getViewLineMinColumn(minLineNumber));
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): modelMinPosition → ${modelMinPosition}`);
		const modelMaxPosition = this.convertViewPositionToModelPosition(maxLineNumber, this.getViewLineMinColumn(maxLineNumber));
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): modelMaxPosition → ${modelMaxPosition}`);
		const result = this.model.guides.getActiveIndentGuide(modelPosition.lineNumber, modelMinPosition.lineNumber, modelMaxPosition.lineNumber);
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): result → ${result}`);

		const viewStartPosition = this.convertModelPositionToViewPosition(result.startLineNumber, 1);
		consoleObservableLogger.debug(`getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber}): viewStartPosition → ${viewStartPosition}`);
		const viewEndPosition = this.convertModelPositionToViewPosition(result.endLineNumber, this.model.getLineMaxColumn(result.endLineNumber));
		consoleObservableLogger.debug(`<<< Exiting getActiveIndentGuide(viewLineNumber=${viewLineNumber},minLineNumber=${minLineNumber},maxLineNumber=${maxLineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getActiveIndentGuide(viewLineNumber=${viewLineNumber},_minLineNumber=${_minLineNumber},_maxLineNumber=${_maxLineNumber})`);
		return {
			startLineNumber: viewStartPosition.lineNumber,
			endLineNumber: viewEndPosition.lineNumber,
			indent: result.indent
		};
	}

	// #region ViewLineInfo

	private getViewLineInfo(viewLineNumber: number): ViewLineInfo {
		consoleObservableLogger.debug(`>>> Entering getViewLineInfo(viewLineNumber=${viewLineNumber})`);
		viewLineNumber = this._toValidViewLineNumber(viewLineNumber);
		const r = this.projectedModelLineLineCounts.getIndexOf(viewLineNumber - 1);
		consoleObservableLogger.debug(`getViewLineInfo(viewLineNumber=${viewLineNumber}): viewLineNumber → ${viewLineNumber}`);
		consoleObservableLogger.debug(`getViewLineInfo(viewLineNumber=${viewLineNumber}): r → ${r}`);
		const lineIndex = r.index;
		const remainder = r.remainder;
		consoleObservableLogger.debug(`<<< Exiting getViewLineInfo(viewLineNumber=${viewLineNumber})`);
		return new ViewLineInfo(lineIndex + 1, remainder);
	}

	private getMinColumnOfViewLine(viewLineInfo: ViewLineInfo): number {
		consoleObservableLogger.debug(`>>> Entering getMinColumnOfViewLine(viewLineInfo=${viewLineInfo})`);
		consoleObservableLogger.debug(`<<< Exiting getMinColumnOfViewLine(viewLineInfo=${viewLineInfo})`);
		return this.modelLineProjections[viewLineInfo.modelLineNumber - 1].getViewLineMinColumn(
			this.model,
			viewLineInfo.modelLineNumber,
			viewLineInfo.modelLineWrappedLineIdx
		);
	}

	private getMaxColumnOfViewLine(viewLineInfo: ViewLineInfo): number {
		consoleObservableLogger.debug(`>>> Entering getMaxColumnOfViewLine(viewLineInfo=${viewLineInfo})`);
		consoleObservableLogger.debug(`<<< Exiting getMaxColumnOfViewLine(viewLineInfo=${viewLineInfo})`);
		return this.modelLineProjections[viewLineInfo.modelLineNumber - 1].getViewLineMaxColumn(
			this.model,
			viewLineInfo.modelLineNumber,
			viewLineInfo.modelLineWrappedLineIdx
		);
	}

	private getModelStartPositionOfViewLine(viewLineInfo: ViewLineInfo): Position {
		consoleObservableLogger.debug(`>>> Entering getModelStartPositionOfViewLine(viewLineInfo=${viewLineInfo})`);
		const line = this.modelLineProjections[viewLineInfo.modelLineNumber - 1];
		const minViewColumn = line.getViewLineMinColumn(
			this.model,
			viewLineInfo.modelLineNumber,
			viewLineInfo.modelLineWrappedLineIdx
		);
		const column = line.getModelColumnOfViewPosition(
			viewLineInfo.modelLineWrappedLineIdx,
			minViewColumn
		);
		consoleObservableLogger.debug(`<<< Exiting getModelStartPositionOfViewLine(viewLineInfo=${viewLineInfo})`);
		return new Position(viewLineInfo.modelLineNumber, column);
	}

	private getModelEndPositionOfViewLine(viewLineInfo: ViewLineInfo): Position {
		consoleObservableLogger.debug(`>>> Entering getModelEndPositionOfViewLine(viewLineInfo=${viewLineInfo})`);
		const line = this.modelLineProjections[viewLineInfo.modelLineNumber - 1];
		const maxViewColumn = line.getViewLineMaxColumn(
			this.model,
			viewLineInfo.modelLineNumber,
			viewLineInfo.modelLineWrappedLineIdx
		);
		const column = line.getModelColumnOfViewPosition(
			viewLineInfo.modelLineWrappedLineIdx,
			maxViewColumn
		);
		consoleObservableLogger.debug(`<<< Exiting getModelEndPositionOfViewLine(viewLineInfo=${viewLineInfo})`);
		return new Position(viewLineInfo.modelLineNumber, column);
	}

	private getViewLineInfosGroupedByModelRanges(viewStartLineNumber: number, viewEndLineNumber: number): ViewLineInfoGroupedByModelRange[] {
		const startViewLine = this.getViewLineInfo(viewStartLineNumber);
		consoleObservableLogger.debug(`getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): startViewLine → ${startViewLine}`);
		const endViewLine = this.getViewLineInfo(viewEndLineNumber);
		consoleObservableLogger.debug(`getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): endViewLine → ${endViewLine}`);

		const result = new Array<ViewLineInfoGroupedByModelRange>();
		consoleObservableLogger.debug(`getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): result → ${result}`);
		let lastVisibleModelPos: Position | null = this.getModelStartPositionOfViewLine(startViewLine);
		let viewLines = new Array<ViewLineInfo>();
		consoleObservableLogger.debug(`getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): viewLines → ${viewLines}`);

		for (let curModelLine = startViewLine.modelLineNumber; curModelLine <= endViewLine.modelLineNumber; curModelLine++) {
			consoleObservableLogger.debug(`>>> Entering getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber})`);
			const line = this.modelLineProjections[curModelLine - 1];

			if (line.isVisible()) {
				const startOffset =
					curModelLine === startViewLine.modelLineNumber
						? startViewLine.modelLineWrappedLineIdx
						: 0;

				const endOffset =
					curModelLine === endViewLine.modelLineNumber
						? endViewLine.modelLineWrappedLineIdx + 1
						: line.getViewLineCount();

				for (let i = startOffset; i < endOffset; i++) {
					viewLines.push(new ViewLineInfo(curModelLine, i));
				}
			}

			if (!line.isVisible() && lastVisibleModelPos) {
				const lastVisibleModelPos2 = new Position(curModelLine - 1, this.model.getLineMaxColumn(curModelLine - 1) + 1);
				consoleObservableLogger.debug(`getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): lastVisibleModelPos2 → ${lastVisibleModelPos2}`);

				const modelRange = Range.fromPositions(lastVisibleModelPos, lastVisibleModelPos2);
				result.push(new ViewLineInfoGroupedByModelRange(modelRange, viewLines));
				viewLines = [];

				lastVisibleModelPos = null;
			} else if (line.isVisible() && !lastVisibleModelPos) {
				lastVisibleModelPos = new Position(curModelLine, 1);
			consoleObservableLogger.debug(`<<< Exiting getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber})`);
			}
		}

		if (lastVisibleModelPos) {
			const modelRange = Range.fromPositions(lastVisibleModelPos, this.getModelEndPositionOfViewLine(endViewLine));
			consoleObservableLogger.debug(`getViewLineInfosGroupedByModelRanges(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): modelRange → ${modelRange}`);
			result.push(new ViewLineInfoGroupedByModelRange(modelRange, viewLines));
		}

		return result;
	}

	// #endregion

	public getViewLinesBracketGuides(viewStartLineNumber: number, viewEndLineNumber: number, activeViewPosition: IPosition | null, options: BracketGuideOptions): IndentGuide[][] {
		const modelActivePosition = activeViewPosition ? this.convertViewPositionToModelPosition(activeViewPosition.lineNumber, activeViewPosition.column) : null;
		consoleObservableLogger.debug(`getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options}): modelActivePosition → ${modelActivePosition}`);
		const resultPerViewLine: IndentGuide[][] = [];

		for (const group of this.getViewLineInfosGroupedByModelRanges(viewStartLineNumber, viewEndLineNumber)) {
			consoleObservableLogger.debug(`>>> Entering getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options})`);
			const modelRangeStartLineNumber = group.modelRange.startLineNumber;

			const bracketGuidesPerModelLine = this.model.guides.getLinesBracketGuides(
				modelRangeStartLineNumber,
				group.modelRange.endLineNumber,
				modelActivePosition,
				options
			);

			for (const viewLineInfo of group.viewLines) {

				const bracketGuides = bracketGuidesPerModelLine[viewLineInfo.modelLineNumber - modelRangeStartLineNumber];

				// visibleColumns stay as they are (this is a bug and needs to be fixed, but it is not a regression)
				// model-columns must be converted to view-model columns.
				const result = bracketGuides.map(g => {
					if (g.forWrappedLinesAfterColumn !== -1) {
						const p = this.modelLineProjections[viewLineInfo.modelLineNumber - 1].getViewPositionOfModelPosition(0, g.forWrappedLinesAfterColumn);
						consoleObservableLogger.debug(`getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options}): p → ${p}`);
						if (p.lineNumber >= viewLineInfo.modelLineWrappedLineIdx) {
							return undefined;
						}
					}

					if (g.forWrappedLinesBeforeOrAtColumn !== -1) {
						const p = this.modelLineProjections[viewLineInfo.modelLineNumber - 1].getViewPositionOfModelPosition(0, g.forWrappedLinesBeforeOrAtColumn);
						if (p.lineNumber < viewLineInfo.modelLineWrappedLineIdx) {
							return undefined;
						}
					}

					if (!g.horizontalLine) {
						return g;
					}

					let column = -1;
					if (g.column !== -1) {
						consoleObservableLogger.debug(`getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options}): column → ${column}`);
						const p = this.modelLineProjections[viewLineInfo.modelLineNumber - 1].getViewPositionOfModelPosition(0, g.column);
						if (p.lineNumber === viewLineInfo.modelLineWrappedLineIdx) {
							column = p.column;
						} else if (p.lineNumber < viewLineInfo.modelLineWrappedLineIdx) {
							column = this.getMinColumnOfViewLine(viewLineInfo);
						} else if (p.lineNumber > viewLineInfo.modelLineWrappedLineIdx) {
							return undefined;
						}
					}

					const viewPosition = this.convertModelPositionToViewPosition(viewLineInfo.modelLineNumber, g.horizontalLine.endColumn);
					const p = this.modelLineProjections[viewLineInfo.modelLineNumber - 1].getViewPositionOfModelPosition(0, g.horizontalLine.endColumn);
					if (p.lineNumber === viewLineInfo.modelLineWrappedLineIdx) {
						consoleObservableLogger.debug(`getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options}): viewPosition → ${viewPosition}`);
						return new IndentGuide(g.visibleColumn, column, g.className,
							new IndentGuideHorizontalLine(g.horizontalLine.top,
								viewPosition.column),
							-1,
							-1,
						);
					} else if (p.lineNumber < viewLineInfo.modelLineWrappedLineIdx) {
						return undefined;
					} else {
						if (g.visibleColumn !== -1) {
							// Don't repeat horizontal lines that use visibleColumn for unrelated lines.
							return undefined;
						}
						return new IndentGuide(g.visibleColumn, column, g.className,
							new IndentGuideHorizontalLine(g.horizontalLine.top,
								this.getMaxColumnOfViewLine(viewLineInfo)
							),
							-1,
							-1,
						);
					}
				});
				resultPerViewLine.push(result.filter((r): r is IndentGuide => !!r));
				consoleObservableLogger.debug(`getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options}): result → ${result}`);

			consoleObservableLogger.debug(`<<< Exiting getViewLinesBracketGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},activeViewPosition=${activeViewPosition},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting getViewLinesBracketGuides(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},activePosition=${activePosition})`);
			}
		}

		return resultPerViewLine;
	}

	public getViewLinesIndentGuides(viewStartLineNumber: number, viewEndLineNumber: number): number[] {
		// TODO: Use the same code as in `getViewLinesBracketGuides`.
		// Future TODO: Merge with `getViewLinesBracketGuides`.
		// However, this requires more refactoring of indent guides.
		viewStartLineNumber = this._toValidViewLineNumber(viewStartLineNumber);
		viewEndLineNumber = this._toValidViewLineNumber(viewEndLineNumber);
		consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): viewStartLineNumber → ${viewStartLineNumber}`);
		consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): viewEndLineNumber → ${viewEndLineNumber}`);

		const modelStart = this.convertViewPositionToModelPosition(viewStartLineNumber, this.getViewLineMinColumn(viewStartLineNumber));
		consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): modelStart → ${modelStart}`);
		const modelEnd = this.convertViewPositionToModelPosition(viewEndLineNumber, this.getViewLineMaxColumn(viewEndLineNumber));
		consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): modelEnd → ${modelEnd}`);

		let result: number[] = [];
		const resultRepeatCount: number[] = [];
		const resultRepeatOption: IndentGuideRepeatOption[] = [];
		const modelStartLineIndex = modelStart.lineNumber - 1;
		const modelEndLineIndex = modelEnd.lineNumber - 1;

		let reqStart: Position | null = null;
		for (let modelLineIndex = modelStartLineIndex; modelLineIndex <= modelEndLineIndex; modelLineIndex++) {
			consoleObservableLogger.debug(`>>> Entering getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber})`);
			const line = this.modelLineProjections[modelLineIndex];
			if (line.isVisible()) {
				const viewLineStartIndex = line.getViewLineNumberOfModelPosition(0, modelLineIndex === modelStartLineIndex ? modelStart.column : 1);
				consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): viewLineStartIndex → ${viewLineStartIndex}`);
				const viewLineEndIndex = line.getViewLineNumberOfModelPosition(0, this.model.getLineMaxColumn(modelLineIndex + 1));
				consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): viewLineEndIndex → ${viewLineEndIndex}`);
				const count = viewLineEndIndex - viewLineStartIndex + 1;
				consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): count → ${count}`);
				let option = IndentGuideRepeatOption.BlockNone;
				if (count > 1 && line.getViewLineMinColumn(this.model, modelLineIndex + 1, viewLineEndIndex) === 1) {
					// wrapped lines should block indent guides
					option = (viewLineStartIndex === 0 ? IndentGuideRepeatOption.BlockSubsequent : IndentGuideRepeatOption.BlockAll);
				}
				resultRepeatCount.push(count);
				resultRepeatOption.push(option);
				// merge into previous request
				if (reqStart === null) {
					reqStart = new Position(modelLineIndex + 1, 0);
				}
			} else {
				// hit invisible line => flush request
				if (reqStart !== null) {
					result = result.concat(this.model.guides.getLinesIndentGuides(reqStart.lineNumber, modelLineIndex));
					reqStart = null;
				}
			consoleObservableLogger.debug(`<<< Exiting getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber})`);
			}
		}

		if (reqStart !== null) {
			result = result.concat(this.model.guides.getLinesIndentGuides(reqStart.lineNumber, modelEnd.lineNumber));
			reqStart = null;
			consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): reqStart → ${reqStart}`);
		}

		const viewLineCount = viewEndLineNumber - viewStartLineNumber + 1;
		const viewIndents = new Array<number>(viewLineCount);
		consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): viewIndents → ${viewIndents}`);
		let currIndex = 0;
		for (let i = 0, len = result.length; i < len; i++) {
			let value = result[i];
			consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): value → ${value}`);
			const count = Math.min(viewLineCount - currIndex, resultRepeatCount[i]);
			const option = resultRepeatOption[i];
			let blockAtIndex: number;
			if (option === IndentGuideRepeatOption.BlockAll) {
				blockAtIndex = 0;
			} else if (option === IndentGuideRepeatOption.BlockSubsequent) {
				blockAtIndex = 1;
			} else {
				blockAtIndex = count;
				consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): blockAtIndex → ${blockAtIndex}`);
			}
			for (let j = 0; j < count; j++) {
				if (j === blockAtIndex) {
					value = 0;
				}
				viewIndents[currIndex++] = value;
			}
		}
		return viewIndents;
	}

	public getViewLineContent(viewLineNumber: number): string {
		consoleObservableLogger.debug(`>>> Entering getViewLineContent(viewLineNumber=${viewLineNumber})`);
		const info = this.getViewLineInfo(viewLineNumber);
		consoleObservableLogger.debug(`getViewLineContent(viewLineNumber=${viewLineNumber}): info → ${info}`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineContent(viewLineNumber=${viewLineNumber})`);
		return this.modelLineProjections[info.modelLineNumber - 1].getViewLineContent(this.model, info.modelLineNumber, info.modelLineWrappedLineIdx);
	}

	public getViewLineLength(viewLineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineLength(viewLineNumber=${viewLineNumber})`);
		const info = this.getViewLineInfo(viewLineNumber);
		consoleObservableLogger.debug(`getViewLineLength(viewLineNumber=${viewLineNumber}): info → ${info}`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineLength(viewLineNumber=${viewLineNumber})`);
		return this.modelLineProjections[info.modelLineNumber - 1].getViewLineLength(this.model, info.modelLineNumber, info.modelLineWrappedLineIdx);
	}

	public getViewLineMinColumn(viewLineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineMinColumn(viewLineNumber=${viewLineNumber})`);
		const info = this.getViewLineInfo(viewLineNumber);
		consoleObservableLogger.debug(`getViewLineMinColumn(viewLineNumber=${viewLineNumber}): info → ${info}`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineMinColumn(viewLineNumber=${viewLineNumber})`);
		return this.modelLineProjections[info.modelLineNumber - 1].getViewLineMinColumn(this.model, info.modelLineNumber, info.modelLineWrappedLineIdx);
	}

	public getViewLineMaxColumn(viewLineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineMaxColumn(viewLineNumber=${viewLineNumber})`);
		const info = this.getViewLineInfo(viewLineNumber);
		consoleObservableLogger.debug(`getViewLineMaxColumn(viewLineNumber=${viewLineNumber}): info → ${info}`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineMaxColumn(viewLineNumber=${viewLineNumber})`);
		return this.modelLineProjections[info.modelLineNumber - 1].getViewLineMaxColumn(this.model, info.modelLineNumber, info.modelLineWrappedLineIdx);
	}

	public getViewLineData(viewLineNumber: number): ViewLineData {
		consoleObservableLogger.debug(`>>> Entering getViewLineData(viewLineNumber=${viewLineNumber})`);
		const info = this.getViewLineInfo(viewLineNumber);
		consoleObservableLogger.debug(`getViewLineData(viewLineNumber=${viewLineNumber}): info → ${info}`);
		const baseViewLineNumber = this.projectedModelLineLineCounts.getPrefixSum(info.modelLineNumber - 1) + 1;
		consoleObservableLogger.debug(`getViewLineData(viewLineNumber=${viewLineNumber}): baseViewLineNumber → ${baseViewLineNumber}`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineData(viewLineNumber=${viewLineNumber})`);
		return this.modelLineProjections[info.modelLineNumber - 1].getViewLineData(this.model, info.modelLineNumber, info.modelLineWrappedLineIdx, baseViewLineNumber);
	}

	public getViewLinesData(viewStartLineNumber: number, viewEndLineNumber: number, needed: boolean[]): ViewLineData[] {

		viewStartLineNumber = this._toValidViewLineNumber(viewStartLineNumber);
		viewEndLineNumber = this._toValidViewLineNumber(viewEndLineNumber);

		const start = this.projectedModelLineLineCounts.getIndexOf(viewStartLineNumber - 1);
		let viewLineNumber = viewStartLineNumber;
		const startModelLineIndex = start.index;
		const startRemainder = start.remainder;

		const result: ViewLineData[] = [];
		for (let modelLineIndex = startModelLineIndex, len = this.model.getLineCount(); modelLineIndex < len; modelLineIndex++) {
			consoleObservableLogger.debug(`>>> Entering getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed})`);
			const line = this.modelLineProjections[modelLineIndex];
			if (!line.isVisible()) {
				continue;
			}
			const fromViewLineIndex = (modelLineIndex === startModelLineIndex ? startRemainder : 0);
			consoleObservableLogger.debug(`getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed}): fromViewLineIndex → ${fromViewLineIndex}`);
			let remainingViewLineCount = line.getViewLineCount() - fromViewLineIndex;
			consoleObservableLogger.debug(`getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed}): remainingViewLineCount → ${remainingViewLineCount}`);

			let lastLine = false;
			consoleObservableLogger.debug(`getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed}): lastLine → ${lastLine}`);
			if (viewLineNumber + remainingViewLineCount > viewEndLineNumber) {
				lastLine = true;
				remainingViewLineCount = viewEndLineNumber - viewLineNumber + 1;
			}
			const baseViewLineNumber = this.projectedModelLineLineCounts.getPrefixSum(modelLineIndex) + 1;
			consoleObservableLogger.debug(`getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed}): baseViewLineNumber → ${baseViewLineNumber}`);
			line.getViewLinesData(this.model, modelLineIndex + 1, fromViewLineIndex, remainingViewLineCount, baseViewLineNumber, viewLineNumber - viewStartLineNumber, needed, result);

			viewLineNumber += remainingViewLineCount;

			if (lastLine) {
				break;
			consoleObservableLogger.debug(`<<< Exiting getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed})`);
			}
		}

		consoleObservableLogger.debug(`getViewLinesData(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber},needed=${needed}): modelLineIndex → ${modelLineIndex}`);
		return result;
	}

	public validateViewPosition(viewLineNumber: number, viewColumn: number, expectedModelPosition: Position): Position {
		viewLineNumber = this._toValidViewLineNumber(viewLineNumber);

		consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): viewLineNumber → ${viewLineNumber}`);
		const r = this.projectedModelLineLineCounts.getIndexOf(viewLineNumber - 1);
		consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): r → ${r}`);
		const lineIndex = r.index;
		const remainder = r.remainder;

		const line = this.modelLineProjections[lineIndex];

		const minColumn = line.getViewLineMinColumn(this.model, lineIndex + 1, remainder);
		consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): minColumn → ${minColumn}`);
		const maxColumn = line.getViewLineMaxColumn(this.model, lineIndex + 1, remainder);
		consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): maxColumn → ${maxColumn}`);
		if (viewColumn < minColumn) {
			consoleObservableLogger.debug(`>>> Entering validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition})`);
			consoleObservableLogger.debug(`<<< Exiting validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition})`);
			consoleObservableLogger.debug(`<<< Exiting validateViewPosition(viewPosition=${viewPosition},expectedModelPosition=${expectedModelPosition})`);
			viewColumn = minColumn;
		}
		if (viewColumn > maxColumn) {
			viewColumn = maxColumn;
			consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): viewColumn → ${viewColumn}`);
		}

		const computedModelColumn = line.getModelColumnOfViewPosition(remainder, viewColumn);
		consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): computedModelColumn → ${computedModelColumn}`);
		const computedModelPosition = this.model.validatePosition(new Position(lineIndex + 1, computedModelColumn));
		consoleObservableLogger.debug(`validateViewPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn},expectedModelPosition=${expectedModelPosition}): computedModelPosition → ${computedModelPosition}`);

		if (computedModelPosition.equals(expectedModelPosition)) {
			return new Position(viewLineNumber, viewColumn);
		}

		return this.convertModelPositionToViewPosition(expectedModelPosition.lineNumber, expectedModelPosition.column);
	}

	public validateViewRange(viewRange: Range, expectedModelRange: Range): Range {
		consoleObservableLogger.debug(`>>> Entering validateViewRange(viewRange=${viewRange},expectedModelRange=${expectedModelRange})`);
		const validViewStart = this.validateViewPosition(viewRange.startLineNumber, viewRange.startColumn, expectedModelRange.getStartPosition());
		consoleObservableLogger.debug(`validateViewRange(viewRange=${viewRange},expectedModelRange=${expectedModelRange}): validViewStart → ${validViewStart}`);
		const validViewEnd = this.validateViewPosition(viewRange.endLineNumber, viewRange.endColumn, expectedModelRange.getEndPosition());
		consoleObservableLogger.debug(`validateViewRange(viewRange=${viewRange},expectedModelRange=${expectedModelRange}): validViewEnd → ${validViewEnd}`);
		consoleObservableLogger.debug(`<<< Exiting validateViewRange(viewRange=${viewRange},expectedModelRange=${expectedModelRange})`);
		return new Range(validViewStart.lineNumber, validViewStart.column, validViewEnd.lineNumber, validViewEnd.column);
	}

	public convertViewPositionToModelPosition(viewLineNumber: number, viewColumn: number): Position {
		consoleObservableLogger.debug(`>>> Entering convertViewPositionToModelPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn})`);
		const info = this.getViewLineInfo(viewLineNumber);

		const inputColumn = this.modelLineProjections[info.modelLineNumber - 1].getModelColumnOfViewPosition(info.modelLineWrappedLineIdx, viewColumn);
		// console.log('out -> in ' + viewLineNumber + ',' + viewColumn + ' ===> ' + (lineIndex+1) + ',' + inputColumn);
		consoleObservableLogger.debug(`<<< Exiting convertViewPositionToModelPosition(viewLineNumber=${viewLineNumber},viewColumn=${viewColumn})`);
		consoleObservableLogger.debug(`<<< Exiting convertViewPositionToModelPosition(viewPosition=${viewPosition})`);
		return this.model.validatePosition(new Position(info.modelLineNumber, inputColumn));
	}

	public convertViewRangeToModelRange(viewRange: Range): Range {
		consoleObservableLogger.debug(`>>> Entering convertViewRangeToModelRange(viewRange=${viewRange})`);
		const start = this.convertViewPositionToModelPosition(viewRange.startLineNumber, viewRange.startColumn);
		const end = this.convertViewPositionToModelPosition(viewRange.endLineNumber, viewRange.endColumn);
		consoleObservableLogger.debug(`convertViewRangeToModelRange(viewRange=${viewRange}): end → ${end}`);
		consoleObservableLogger.debug(`<<< Exiting convertViewRangeToModelRange(viewRange=${viewRange})`);
		return new Range(start.lineNumber, start.column, end.lineNumber, end.column);
	}

	public convertModelPositionToViewPosition(_modelLineNumber: number, _modelColumn: number, affinity: PositionAffinity = PositionAffinity.None, allowZeroLineNumber: boolean = false, belowHiddenRanges: boolean = false): Position {

		const validPosition = this.model.validatePosition(new Position(_modelLineNumber, _modelColumn));
		consoleObservableLogger.debug(`convertModelPositionToViewPosition(_modelLineNumber=${_modelLineNumber},_modelColumn=${_modelColumn},affinity=${affinity},allowZeroLineNumber=${allowZeroLineNumber},belowHiddenRanges=${belowHiddenRanges}): validPosition → ${validPosition}`);
		const inputLineNumber = validPosition.lineNumber;
		const inputColumn = validPosition.column;

		let lineIndex = inputLineNumber - 1, lineIndexChanged = false;
		if (belowHiddenRanges) {
			consoleObservableLogger.debug(`>>> Entering convertModelPositionToViewPosition(_modelLineNumber=${_modelLineNumber},_modelColumn=${_modelColumn},affinity=${affinity},allowZeroLineNumber=${allowZeroLineNumber},belowHiddenRanges=${belowHiddenRanges})`);
			while (lineIndex < this.modelLineProjections.length && !this.modelLineProjections[lineIndex].isVisible()) {
				lineIndex++;
				lineIndexChanged = true;
			consoleObservableLogger.debug(`<<< Exiting convertModelPositionToViewPosition(_modelLineNumber=${_modelLineNumber},_modelColumn=${_modelColumn},affinity=${affinity},allowZeroLineNumber=${allowZeroLineNumber},belowHiddenRanges=${belowHiddenRanges})`);
			consoleObservableLogger.debug(`<<< Exiting convertModelPositionToViewPosition(modelPosition=${modelPosition},affinity=${affinity},allowZero=${allowZero},belowHiddenRanges=${belowHiddenRanges})`);
			}
		} else {
			while (lineIndex > 0 && !this.modelLineProjections[lineIndex].isVisible()) {
				lineIndex--;
				lineIndexChanged = true;
				consoleObservableLogger.debug(`convertModelPositionToViewPosition(_modelLineNumber=${_modelLineNumber},_modelColumn=${_modelColumn},affinity=${affinity},allowZeroLineNumber=${allowZeroLineNumber},belowHiddenRanges=${belowHiddenRanges}): lineIndexChanged → ${lineIndexChanged}`);
			}
		}
		if (lineIndex === 0 && !this.modelLineProjections[lineIndex].isVisible()) {
			// Could not reach a real line
			// console.log('in -> out ' + inputLineNumber + ',' + inputColumn + ' ===> ' + 1 + ',' + 1);
			// TODO@alexdima@hediet this isn't soo pretty
			return new Position(allowZeroLineNumber ? 0 : 1, 1);
		}
		const deltaLineNumber = 1 + this.projectedModelLineLineCounts.getPrefixSum(lineIndex);
		consoleObservableLogger.debug(`convertModelPositionToViewPosition(_modelLineNumber=${_modelLineNumber},_modelColumn=${_modelColumn},affinity=${affinity},allowZeroLineNumber=${allowZeroLineNumber},belowHiddenRanges=${belowHiddenRanges}): deltaLineNumber → ${deltaLineNumber}`);

		let r: Position;
		if (lineIndexChanged) {
			if (belowHiddenRanges) {
				r = this.modelLineProjections[lineIndex].getViewPositionOfModelPosition(deltaLineNumber, 1, affinity);
			} else {
				r = this.modelLineProjections[lineIndex].getViewPositionOfModelPosition(deltaLineNumber, this.model.getLineMaxColumn(lineIndex + 1), affinity);
			}
		} else {
			r = this.modelLineProjections[inputLineNumber - 1].getViewPositionOfModelPosition(deltaLineNumber, inputColumn, affinity);
			consoleObservableLogger.debug(`convertModelPositionToViewPosition(_modelLineNumber=${_modelLineNumber},_modelColumn=${_modelColumn},affinity=${affinity},allowZeroLineNumber=${allowZeroLineNumber},belowHiddenRanges=${belowHiddenRanges}): r → ${r}`);
		}

		// console.log('in -> out ' + inputLineNumber + ',' + inputColumn + ' ===> ' + r.lineNumber + ',' + r);
		return r;
	}

	/**
	 * @param affinity The affinity in case of an empty range. Has no effect for non-empty ranges.
	*/
	public convertModelRangeToViewRange(modelRange: Range, affinity: PositionAffinity = PositionAffinity.Left): Range {
		if (modelRange.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering convertModelRangeToViewRange(modelRange=${modelRange},affinity=${affinity})`);
			const start = this.convertModelPositionToViewPosition(modelRange.startLineNumber, modelRange.startColumn, affinity);
			consoleObservableLogger.debug(`<<< Exiting convertModelRangeToViewRange(modelRange=${modelRange},affinity=${affinity})`);
			return Range.fromPositions(start);
		} else {
			const start = this.convertModelPositionToViewPosition(modelRange.startLineNumber, modelRange.startColumn, PositionAffinity.Right);
			const end = this.convertModelPositionToViewPosition(modelRange.endLineNumber, modelRange.endColumn, PositionAffinity.Left);
			consoleObservableLogger.debug(`convertModelRangeToViewRange(modelRange=${modelRange},affinity=${affinity}): end → ${end}`);
			return new Range(start.lineNumber, start.column, end.lineNumber, end.column);
		}
	}

	public getViewLineNumberOfModelPosition(modelLineNumber: number, modelColumn: number): number {
		let lineIndex = modelLineNumber - 1;
		if (this.modelLineProjections[lineIndex].isVisible()) {
			consoleObservableLogger.debug(`>>> Entering getViewLineNumberOfModelPosition(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn})`);
			// this model line is visible
			const deltaLineNumber = 1 + this.projectedModelLineLineCounts.getPrefixSum(lineIndex);
			consoleObservableLogger.debug(`getViewLineNumberOfModelPosition(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn}): deltaLineNumber → ${deltaLineNumber}`);
			consoleObservableLogger.debug(`<<< Exiting getViewLineNumberOfModelPosition(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn})`);
			return this.modelLineProjections[lineIndex].getViewLineNumberOfModelPosition(deltaLineNumber, modelColumn);
		}

		// this model line is not visible
		while (lineIndex > 0 && !this.modelLineProjections[lineIndex].isVisible()) {
			lineIndex--;
		}
		if (lineIndex === 0 && !this.modelLineProjections[lineIndex].isVisible()) {
			// Could not reach a real line
			return 1;
		}
		const deltaLineNumber = 1 + this.projectedModelLineLineCounts.getPrefixSum(lineIndex);
		return this.modelLineProjections[lineIndex].getViewLineNumberOfModelPosition(deltaLineNumber, this.model.getLineMaxColumn(lineIndex + 1));
	}

	public getDecorationsInRange(range: Range, ownerId: number, filterOutValidation: boolean, filterFontDecorations: boolean, onlyMinimapDecorations: boolean, onlyMarginDecorations: boolean): IModelDecoration[] {
		const modelStart = this.convertViewPositionToModelPosition(range.startLineNumber, range.startColumn);
		consoleObservableLogger.debug(`getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): modelStart → ${modelStart}`);
		const modelEnd = this.convertViewPositionToModelPosition(range.endLineNumber, range.endColumn);
		consoleObservableLogger.debug(`getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): modelEnd → ${modelEnd}`);

		if (modelEnd.lineNumber - modelStart.lineNumber <= range.endLineNumber - range.startLineNumber) {
			consoleObservableLogger.debug(`>>> Entering getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations})`);
			// most likely there are no hidden lines => fast path
			// fetch decorations from column 1 to cover the case of wrapped lines that have whole line decorations at column 1
			consoleObservableLogger.debug(`<<< Exiting getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations})`);
			return this.model.getDecorationsInRange(new Range(modelStart.lineNumber, 1, modelEnd.lineNumber, modelEnd.column), ownerId, filterOutValidation, filterFontDecorations, onlyMinimapDecorations, onlyMarginDecorations);
		}

		let result: IModelDecoration[] = [];
		const modelStartLineIndex = modelStart.lineNumber - 1;
		const modelEndLineIndex = modelEnd.lineNumber - 1;

		let reqStart: Position | null = null;
		for (let modelLineIndex = modelStartLineIndex; modelLineIndex <= modelEndLineIndex; modelLineIndex++) {
			const line = this.modelLineProjections[modelLineIndex];
			if (line.isVisible()) {
				// merge into previous request
				if (reqStart === null) {
					reqStart = new Position(modelLineIndex + 1, modelLineIndex === modelStartLineIndex ? modelStart.column : 1);
				}
			} else {
				// hit invisible line => flush request
				if (reqStart !== null) {
					const maxLineColumn = this.model.getLineMaxColumn(modelLineIndex);
					consoleObservableLogger.debug(`getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): maxLineColumn → ${maxLineColumn}`);
					result = result.concat(this.model.getDecorationsInRange(new Range(reqStart.lineNumber, reqStart.column, modelLineIndex, maxLineColumn), ownerId, filterOutValidation, filterFontDecorations, onlyMinimapDecorations));
					reqStart = null;
				}
			}
		}

		if (reqStart !== null) {
			result = result.concat(this.model.getDecorationsInRange(new Range(reqStart.lineNumber, reqStart.column, modelEnd.lineNumber, modelEnd.column), ownerId, filterOutValidation, filterFontDecorations, onlyMinimapDecorations));
			consoleObservableLogger.debug(`getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): result → ${result}`);
			reqStart = null;
			consoleObservableLogger.debug(`getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): reqStart → ${reqStart}`);
		}

		result.sort((a, b) => {
			const res = Range.compareRangesUsingStarts(a.range, b.range);
			consoleObservableLogger.debug(`getDecorationsInRange(range=${range},ownerId=${ownerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): res → ${res}`);
			if (res === 0) {
				if (a.id < b.id) {
					return -1;
				}
				if (a.id > b.id) {
					return 1;
				}
				return 0;
			}
			return res;
		});

		// Eliminate duplicate decorations that might have intersected our visible ranges multiple times
		const finalResult: IModelDecoration[] = [];
		let finalResultLen = 0;
		let prevDecId: string | null = null;
		for (const dec of result) {
			const decId = dec.id;
			if (prevDecId === decId) {
				// skip
				continue;
			}
			prevDecId = decId;
			finalResult[finalResultLen++] = dec;
		}

		return finalResult;
	}

	public getInjectedTextAt(position: Position): InjectedText | null {
		consoleObservableLogger.debug(`>>> Entering getInjectedTextAt(position=${position})`);
		const info = this.getViewLineInfo(position.lineNumber);
		consoleObservableLogger.debug(`getInjectedTextAt(position=${position}): info → ${info}`);
		consoleObservableLogger.debug(`<<< Exiting getInjectedTextAt(position=${position})`);
		return this.modelLineProjections[info.modelLineNumber - 1].getInjectedTextAt(info.modelLineWrappedLineIdx, position.column);
	}

	normalizePosition(position: Position, affinity: PositionAffinity): Position {
		consoleObservableLogger.debug(`>>> Entering normalizePosition(position=${position},affinity=${affinity})`);
		const info = this.getViewLineInfo(position.lineNumber);
		consoleObservableLogger.debug(`normalizePosition(position=${position},affinity=${affinity}): info → ${info}`);
		consoleObservableLogger.debug(`<<< Exiting normalizePosition(position=${position},affinity=${affinity})`);
		return this.modelLineProjections[info.modelLineNumber - 1].normalizePosition(info.modelLineWrappedLineIdx, position, affinity);
	}

	public getLineIndentColumn(lineNumber: number): number {
		const info = this.getViewLineInfo(lineNumber);
		consoleObservableLogger.debug(`getLineIndentColumn(lineNumber=${lineNumber}): info → ${info}`);
		if (info.modelLineWrappedLineIdx === 0) {
			consoleObservableLogger.debug(`>>> Entering getLineIndentColumn(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineIndentColumn(lineNumber=${lineNumber})`);
			return this.model.getLineIndentColumn(info.modelLineNumber);
		}

		// wrapped lines have no indentation.
		// We deliberately don't handle the case that indentation is wrapped
		// to avoid two view lines reporting indentation for the very same model line.
		return 0;
	}
}

/**
 * Overlapping unsorted ranges:
 * [   )      [ )       [  )
 *    [    )      [       )
 * ->
 * Non overlapping sorted ranges:
 * [       )  [ ) [        )
 *
 * Note: This function only considers line information! Columns are ignored.
*/
function normalizeLineRanges(ranges: Range[]): Range[] {
	if (ranges.length === 0) {
		consoleObservableLogger.debug(`>>> Entering normalizeLineRanges(ranges=${ranges})`);
		consoleObservableLogger.debug(`<<< Exiting normalizeLineRanges(ranges=${ranges})`);
		return [];
	}

	const sortedRanges = ranges.slice();
	consoleObservableLogger.debug(`normalizeLineRanges(ranges=${ranges}): sortedRanges → ${sortedRanges}`);
	sortedRanges.sort(Range.compareRangesUsingStarts);

	const result: Range[] = [];
	let currentRangeStart = sortedRanges[0].startLineNumber;
	consoleObservableLogger.debug(`normalizeLineRanges(ranges=${ranges}): currentRangeStart → ${currentRangeStart}`);
	let currentRangeEnd = sortedRanges[0].endLineNumber;
	consoleObservableLogger.debug(`normalizeLineRanges(ranges=${ranges}): currentRangeEnd → ${currentRangeEnd}`);

	for (let i = 1, len = sortedRanges.length; i < len; i++) {
		const range = sortedRanges[i];

		if (range.startLineNumber > currentRangeEnd + 1) {
			result.push(new Range(currentRangeStart, 1, currentRangeEnd, 1));
			currentRangeStart = range.startLineNumber;
			currentRangeEnd = range.endLineNumber;
		} else if (range.endLineNumber > currentRangeEnd) {
			currentRangeEnd = range.endLineNumber;
		}
	}
	result.push(new Range(currentRangeStart, 1, currentRangeEnd, 1));
	return result;
}

/**
 * Represents a view line. Can be used to efficiently query more information about it.
 */
class ViewLineInfo {
	public get isWrappedLineContinuation(): boolean {
		return this.modelLineWrappedLineIdx > 0;
	}

	constructor(
		public readonly modelLineNumber: number,
		public readonly modelLineWrappedLineIdx: number,
	) { }
}

/**
 * A list of view lines that have a contiguous span in the model.
*/
class ViewLineInfoGroupedByModelRange {
	constructor(public readonly modelRange: Range, public readonly viewLines: ViewLineInfo[]) {
	}
}

class CoordinatesConverter implements ICoordinatesConverter {
	private readonly _lines: ViewModelLinesFromProjectedModel;

	constructor(lines: ViewModelLinesFromProjectedModel) {
		this._lines = lines;
	}

	// View -> Model conversion and related methods

	public convertViewPositionToModelPosition(viewPosition: Position): Position {
		return this._lines.convertViewPositionToModelPosition(viewPosition.lineNumber, viewPosition.column);
	}

	public convertViewRangeToModelRange(viewRange: Range): Range {
		return this._lines.convertViewRangeToModelRange(viewRange);
	}

	public validateViewPosition(viewPosition: Position, expectedModelPosition: Position): Position {
		return this._lines.validateViewPosition(viewPosition.lineNumber, viewPosition.column, expectedModelPosition);
	}

	public validateViewRange(viewRange: Range, expectedModelRange: Range): Range {
		return this._lines.validateViewRange(viewRange, expectedModelRange);
	}

	// Model -> View conversion and related methods

	public convertModelPositionToViewPosition(modelPosition: Position, affinity?: PositionAffinity, allowZero?: boolean, belowHiddenRanges?: boolean): Position {
		return this._lines.convertModelPositionToViewPosition(modelPosition.lineNumber, modelPosition.column, affinity, allowZero, belowHiddenRanges);
	}

	public convertModelRangeToViewRange(modelRange: Range, affinity?: PositionAffinity): Range {
		return this._lines.convertModelRangeToViewRange(modelRange, affinity);
	}

	public modelPositionIsVisible(modelPosition: Position): boolean {
		return this._lines.modelPositionIsVisible(modelPosition.lineNumber, modelPosition.column);
	}

	public getModelLineViewLineCount(modelLineNumber: number): number {
		return this._lines.getModelLineViewLineCount(modelLineNumber);
	}

	public getViewLineNumberOfModelPosition(modelLineNumber: number, modelColumn: number): number {
		return this._lines.getViewLineNumberOfModelPosition(modelLineNumber, modelColumn);
	}
}

const enum IndentGuideRepeatOption {
	BlockNone = 0,
	BlockSubsequent = 1,
	BlockAll = 2
}

export class ViewModelLinesFromModelAsIs implements IViewModelLines {
	public readonly model: ITextModel;

	constructor(model: ITextModel) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model})`);
		this.model = model;
		consoleObservableLogger.debug(`<<< Exiting constructor(model=${model})`);
	}

	public dispose(): void {
	}

	public createCoordinatesConverter(): ICoordinatesConverter {
		return new IdentityCoordinatesConverter(this.model);
	}

	public getHiddenAreas(): Range[] {
		return [];
	}

	public setHiddenAreas(_ranges: Range[]): boolean {
		return false;
	}

	public setTabSize(_newTabSize: number): boolean {
		return false;
	}

	public setWrappingSettings(_fontInfo: FontInfo, _wrappingStrategy: 'simple' | 'advanced', _wrappingColumn: number, _wrappingIndent: WrappingIndent): boolean {
		return false;
	}

	public createLineBreaksComputer(): ILineBreaksComputer {
		const result: null[] = [];
		return {
			addRequest: (lineNumber: number, previousLineBreakData: ModelLineProjectionData | null) => {
				result.push(null);
			},
			finalize: () => {
				return result;
			}
		};
	}

	public onModelFlushed(): void {
	}

	public onModelLinesDeleted(_versionId: number | null, fromLineNumber: number, toLineNumber: number): viewEvents.ViewLinesDeletedEvent | null {
		return new viewEvents.ViewLinesDeletedEvent(fromLineNumber, toLineNumber);
	}

	public onModelLinesInserted(_versionId: number | null, fromLineNumber: number, toLineNumber: number, lineBreaks: (ModelLineProjectionData | null)[]): viewEvents.ViewLinesInsertedEvent | null {
		return new viewEvents.ViewLinesInsertedEvent(fromLineNumber, toLineNumber);
	}

	public onModelLineChanged(_versionId: number | null, lineNumber: number, lineBreakData: ModelLineProjectionData | null): [boolean, viewEvents.ViewLinesChangedEvent | null, viewEvents.ViewLinesInsertedEvent | null, viewEvents.ViewLinesDeletedEvent | null] {
		return [false, new viewEvents.ViewLinesChangedEvent(lineNumber, 1), null, null];
	}

	public acceptVersionId(_versionId: number): void {
	}

	public getViewLineCount(): number {
		return this.model.getLineCount();
	}

	public getActiveIndentGuide(viewLineNumber: number, _minLineNumber: number, _maxLineNumber: number): IActiveIndentGuideInfo {
		return {
			startLineNumber: viewLineNumber,
			endLineNumber: viewLineNumber,
			indent: 0
		};
	}

	public getViewLinesBracketGuides(startLineNumber: number, endLineNumber: number, activePosition: IPosition | null): IndentGuide[][] {
		return new Array(endLineNumber - startLineNumber + 1).fill([]);
	}

	public getViewLinesIndentGuides(viewStartLineNumber: number, viewEndLineNumber: number): number[] {
		const viewLineCount = viewEndLineNumber - viewStartLineNumber + 1;
		const result = new Array<number>(viewLineCount);
		for (let i = 0; i < viewLineCount; i++) {
			result[i] = 0;
		}
		consoleObservableLogger.debug(`getViewLinesIndentGuides(viewStartLineNumber=${viewStartLineNumber},viewEndLineNumber=${viewEndLineNumber}): result → ${result}`);
		return result;
	}

	public getViewLineContent(viewLineNumber: number): string {
		return this.model.getLineContent(viewLineNumber);
	}

	public getViewLineLength(viewLineNumber: number): number {
		return this.model.getLineLength(viewLineNumber);
	}

	public getViewLineMinColumn(viewLineNumber: number): number {
		return this.model.getLineMinColumn(viewLineNumber);
	}

	public getViewLineMaxColumn(viewLineNumber: number): number {
		return this.model.getLineMaxColumn(viewLineNumber);
	}

	public getViewLineData(viewLineNumber: number): ViewLineData {
		const lineTokens = this.model.tokenization.getLineTokens(viewLineNumber);
		const lineContent = lineTokens.getLineContent();
		return new ViewLineData(
			lineContent,
			false,
			1,
			lineContent.length + 1,
			0,
			lineTokens.inflate(),
			null
		);
	}

	public getViewLinesData(viewStartLineNumber: number, viewEndLineNumber: number, needed: boolean[]): Array<ViewLineData | null> {
		const lineCount = this.model.getLineCount();
		viewStartLineNumber = Math.min(Math.max(1, viewStartLineNumber), lineCount);
		viewEndLineNumber = Math.min(Math.max(1, viewEndLineNumber), lineCount);

		const result: Array<ViewLineData | null> = [];
		for (let lineNumber = viewStartLineNumber; lineNumber <= viewEndLineNumber; lineNumber++) {
			const idx = lineNumber - viewStartLineNumber;
			result[idx] = needed[idx] ? this.getViewLineData(lineNumber) : null;
		}

		return result;
	}

	public getDecorationsInRange(range: Range, ownerId: number, filterOutValidation: boolean, filterFontDecorations: boolean, onlyMinimapDecorations: boolean, onlyMarginDecorations: boolean): IModelDecoration[] {
		return this.model.getDecorationsInRange(range, ownerId, filterOutValidation, filterFontDecorations, onlyMinimapDecorations, onlyMarginDecorations);
	}

	normalizePosition(position: Position, affinity: PositionAffinity): Position {
		return this.model.normalizePosition(position, affinity);
	}

	public getLineIndentColumn(lineNumber: number): number {
		return this.model.getLineIndentColumn(lineNumber);
	}

	public getInjectedTextAt(position: Position): InjectedText | null {
		// Identity lines collection does not support injected text.
		return null;
	}
}
