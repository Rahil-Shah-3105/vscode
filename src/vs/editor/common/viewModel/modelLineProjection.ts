consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LineTokens } from '../tokens/lineTokens.js';
import { Position } from '../core/position.js';
import { IRange } from '../core/range.js';
import { EndOfLinePreference, ITextModel, PositionAffinity } from '../model.js';
import { LineInjectedText } from '../textModelEvents.js';
import { InjectedText, ModelLineProjectionData } from '../modelLineProjectionData.js';
import { ViewLineData } from '../viewModel.js';
import { IInjectedTextInlineDecorationsComputerContext, InjectedTextInlineDecorationsComputer, InlineDecoration } from './inlineDecorations.js';
import { getLineTokensWithInjections } from '../model/textModel.js';

export interface IModelLineProjection {
	isVisible(): boolean;

	/**
	 * This invalidates the current instance (potentially reuses and returns it again).
	*/
	setVisible(isVisible: boolean): IModelLineProjection;

	getProjectionData(): ModelLineProjectionData | null;
	getViewLineCount(): number;
	getViewLineContent(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): string;
	getViewLineLength(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): number;
	getViewLineMinColumn(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): number;
	getViewLineMaxColumn(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): number;
	getViewLineData(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number, baseViewLineNumber: number): ViewLineData;
	getViewLinesData(model: ISimpleModel, modelLineNumber: number, outputLineIdx: number, lineCount: number, baseViewLineNumber: number, globalStartIndex: number, needed: boolean[], result: Array<ViewLineData | null>): void;

	getModelColumnOfViewPosition(outputLineIndex: number, outputColumn: number): number;
	getViewPositionOfModelPosition(deltaLineNumber: number, inputColumn: number, affinity?: PositionAffinity): Position;
	getViewLineNumberOfModelPosition(deltaLineNumber: number, inputColumn: number): number;
	normalizePosition(outputLineIndex: number, outputPosition: Position, affinity: PositionAffinity): Position;

	getInjectedTextAt(outputLineIndex: number, column: number): InjectedText | null;
}

export interface ISimpleModel {
	tokenization: {
		getLineTokens(lineNumber: number): LineTokens;
	};
	getLineContent(lineNumber: number): string;
	getLineLength(lineNumber: number): number;
	getLineMinColumn(lineNumber: number): number;
	getLineMaxColumn(lineNumber: number): number;
	getValueInRange(range: IRange, eol?: EndOfLinePreference): string;
}

export function createModelLineProjection(lineBreakData: ModelLineProjectionData | null, isVisible: boolean): IModelLineProjection {
	if (lineBreakData === null) {
		consoleObservableLogger.debug(`>>> Entering createModelLineProjection(lineBreakData=${lineBreakData},isVisible=${isVisible})`);
		// No mapping needed
		if (isVisible) {
			return IdentityModelLineProjection.INSTANCE;
		}
		consoleObservableLogger.debug(`<<< Exiting createModelLineProjection(lineBreakData=${lineBreakData},isVisible=${isVisible})`);
		return HiddenModelLineProjection.INSTANCE;
	} else {
		return new ModelLineProjection(lineBreakData, isVisible);
	}
}

/**
 * This projection is used to
 * * wrap model lines
 * * inject text
 */
class ModelLineProjection implements IModelLineProjection {
	private readonly _projectionData: ModelLineProjectionData;
	private _isVisible: boolean;

	constructor(lineBreakData: ModelLineProjectionData, isVisible: boolean) {
		consoleObservableLogger.debug(`>>> Entering constructor(lineBreakData=${lineBreakData},isVisible=${isVisible})`);
		consoleObservableLogger.debug(`constructor(lineBreakData=${lineBreakData},isVisible=${isVisible}): this._projectionData → ${this._projectionData}`);
		this._projectionData = lineBreakData;
		consoleObservableLogger.debug('<<< Exiting constructor()');
		this._isVisible = isVisible;
	}

	public isVisible(): boolean {
		consoleObservableLogger.debug('>>> Entering isVisible()');
		consoleObservableLogger.debug('<<< Exiting isVisible()');
		return this._isVisible;
	}

	public setVisible(isVisible: boolean): IModelLineProjection {
		consoleObservableLogger.debug(`>>> Entering setVisible(isVisible=${isVisible})`);
		this._isVisible = isVisible;
		consoleObservableLogger.debug(`setVisible(isVisible=${isVisible}): this._isVisible → ${this._isVisible}`);
		return this;
	}

	public getProjectionData(): ModelLineProjectionData | null {
		consoleObservableLogger.debug('>>> Entering getProjectionData()');
		consoleObservableLogger.debug('<<< Exiting getProjectionData()');
		return this._projectionData;
	}

	public getViewLineCount(): number {
		if (!this._isVisible) {
			consoleObservableLogger.debug('>>> Entering getViewLineCount()');
		consoleObservableLogger.debug('<<< Exiting getViewLineCount()');
			return 0;
		}
		return this._projectionData.getOutputLineCount();
	}

	public getViewLineContent(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): string {
		this._assertVisible();

		const startOffsetInInputWithInjections = outputLineIndex > 0 ? this._projectionData.breakOffsets[outputLineIndex - 1] : 0;
		const endOffsetInInputWithInjections = this._projectionData.breakOffsets[outputLineIndex];

		let r: string;
		if (this._projectionData.injectionOffsets !== null) {
			consoleObservableLogger.debug(`>>> Entering getViewLineContent(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex})`);
			const injectedTexts = this._projectionData.injectionOffsets.map(
				(offset, idx) => new LineInjectedText(
					0,
					0,
					offset + 1,
					this._projectionData.injectionOptions![idx],
					0
				)
			);
			const lineWithInjections = LineInjectedText.applyInjectedText(
				model.getLineContent(modelLineNumber),
				injectedTexts
			);
			consoleObservableLogger.debug(`<<< Exiting getViewLineContent(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex})`);
			consoleObservableLogger.debug(`<<< Exiting getViewLineContent(model=${model},modelLineNumber=${modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
			consoleObservableLogger.debug(`<<< Exiting getViewLineContent(_model=${_model},_modelLineNumber=${_modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
			r = lineWithInjections.substring(startOffsetInInputWithInjections, endOffsetInInputWithInjections);
		} else {
			r = model.getValueInRange({
				startLineNumber: modelLineNumber,
				startColumn: startOffsetInInputWithInjections + 1,
				endLineNumber: modelLineNumber,
				endColumn: endOffsetInInputWithInjections + 1
			});
		}

		if (outputLineIndex > 0) {
			r = spaces(this._projectionData.wrappedTextIndentLength) + r;
			consoleObservableLogger.debug(`getViewLineContent(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex}): r → ${r}`);
		}

		return r;
	}

	public getViewLineLength(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineLength(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex})`);
		this._assertVisible();
		consoleObservableLogger.debug(`<<< Exiting getViewLineLength(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineLength(model=${model},modelLineNumber=${modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineLength(_model=${_model},_modelLineNumber=${_modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
		return this._projectionData.getLineLength(outputLineIndex);
	}

	public getViewLineMinColumn(_model: ITextModel, _modelLineNumber: number, outputLineIndex: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineMinColumn(_model=${_model},_modelLineNumber=${_modelLineNumber},outputLineIndex=${outputLineIndex})`);
		this._assertVisible();
		consoleObservableLogger.debug(`<<< Exiting getViewLineMinColumn(_model=${_model},_modelLineNumber=${_modelLineNumber},outputLineIndex=${outputLineIndex})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineMinColumn(model=${model},modelLineNumber=${modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineMinColumn(_model=${_model},_modelLineNumber=${_modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
		return this._projectionData.getMinOutputOffset(outputLineIndex) + 1;
	}

	public getViewLineMaxColumn(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineMaxColumn(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex})`);
		this._assertVisible();
		consoleObservableLogger.debug(`<<< Exiting getViewLineMaxColumn(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineMaxColumn(model=${model},modelLineNumber=${modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineMaxColumn(_model=${_model},_modelLineNumber=${_modelLineNumber},_outputLineIndex=${_outputLineIndex})`);
		return this._projectionData.getMaxOutputOffset(outputLineIndex) + 1;
	}

	/**
	 * Try using {@link getViewLinesData} instead.
	*/
	public getViewLineData(model: ISimpleModel, modelLineNumber: number, outputLineIndex: number, baseViewLineNumber: number): ViewLineData {
		consoleObservableLogger.debug(`>>> Entering getViewLineData(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex},baseViewLineNumber=${baseViewLineNumber})`);
		const arr = new Array<ViewLineData>();
		consoleObservableLogger.debug(`getViewLineData(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex},baseViewLineNumber=${baseViewLineNumber}): arr → ${arr}`);
		this.getViewLinesData(model, modelLineNumber, outputLineIndex, 1, baseViewLineNumber, 0, [true], arr);
		consoleObservableLogger.debug(`<<< Exiting getViewLineData(model=${model},modelLineNumber=${modelLineNumber},outputLineIndex=${outputLineIndex},baseViewLineNumber=${baseViewLineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineData(model=${model},modelLineNumber=${modelLineNumber},_outputLineIndex=${_outputLineIndex},_baseViewLineNumber=${_baseViewLineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineData(_model=${_model},_modelLineNumber=${_modelLineNumber},_outputLineIndex=${_outputLineIndex},_baseViewLineNumber=${_baseViewLineNumber})`);
		return arr[0];
	}

	public getViewLinesData(model: ISimpleModel, modelLineNumber: number, outputLineIdx: number, lineCount: number, baseViewLineNumber: number, globalStartIndex: number, needed: boolean[], result: Array<ViewLineData | null>): void {
		this._assertVisible();

		const lineBreakData = this._projectionData;

		const injectionOffsets = lineBreakData.injectionOffsets;
		const injectionOptions = lineBreakData.injectionOptions;

		const context: IInjectedTextInlineDecorationsComputerContext = {
			getInjectionOptions: () => injectionOptions,
			getInjectionOffsets: () => injectionOffsets,
			getBreakOffsets: () => lineBreakData.breakOffsets,
			getWrappedTextIndentLength: () => lineBreakData.wrappedTextIndentLength,
			getBaseViewLineNumber: () => baseViewLineNumber
		};
		const computer = new InjectedTextInlineDecorationsComputer(context);
		consoleObservableLogger.debug(`getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},outputLineIdx=${outputLineIdx},lineCount=${lineCount},baseViewLineNumber=${baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result}): computer → ${computer}`);
		const lineInlineDecorations = computer.getInlineDecorations(modelLineNumber);
		consoleObservableLogger.debug(`getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},outputLineIdx=${outputLineIdx},lineCount=${lineCount},baseViewLineNumber=${baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result}): lineInlineDecorations → ${lineInlineDecorations}`);
		const lineTokens = model.tokenization.getLineTokens(modelLineNumber);
		const lineWithInjections = getLineTokensWithInjections(lineTokens, injectionOptions, injectionOffsets);
		consoleObservableLogger.debug(`getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},outputLineIdx=${outputLineIdx},lineCount=${lineCount},baseViewLineNumber=${baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result}): lineWithInjections → ${lineWithInjections}`);

		for (let outputLineIndex = outputLineIdx; outputLineIndex < outputLineIdx + lineCount; outputLineIndex++) {
			consoleObservableLogger.debug(`>>> Entering getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},outputLineIdx=${outputLineIdx},lineCount=${lineCount},baseViewLineNumber=${baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result})`);
			const globalIndex = globalStartIndex + outputLineIndex - outputLineIdx;
			if (!needed[globalIndex]) {
				result[globalIndex] = null;
				continue;
			}
			result[globalIndex] = this._getViewLineData(lineWithInjections, lineInlineDecorations ? lineInlineDecorations[outputLineIndex] : null, outputLineIndex);
			consoleObservableLogger.debug(`<<< Exiting getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},outputLineIdx=${outputLineIdx},lineCount=${lineCount},baseViewLineNumber=${baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result})`);
		}
		consoleObservableLogger.debug(`>>> Entering getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},_fromOuputLineIndex=${_fromOuputLineIndex},_toOutputLineIndex=${_toOutputLineIndex},_baseViewLineNumber=${_baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},_fromOuputLineIndex=${_fromOuputLineIndex},_toOutputLineIndex=${_toOutputLineIndex},_baseViewLineNumber=${_baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result})`);
	}

	private _getViewLineData(lineWithInjections: LineTokens, inlineDecorations: null | InlineDecoration[], outputLineIndex: number): ViewLineData {
		this._assertVisible();
		const lineBreakData = this._projectionData;
		const deltaStartIndex = (outputLineIndex > 0 ? lineBreakData.wrappedTextIndentLength : 0);
		consoleObservableLogger.debug(`_getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex}): deltaStartIndex → ${deltaStartIndex}`);

		const lineStartOffsetInInputWithInjections = outputLineIndex > 0 ? lineBreakData.breakOffsets[outputLineIndex - 1] : 0;
		const lineEndOffsetInInputWithInjections = lineBreakData.breakOffsets[outputLineIndex];
		const tokens = lineWithInjections.sliceAndInflate(lineStartOffsetInInputWithInjections, lineEndOffsetInInputWithInjections, deltaStartIndex);

		let lineContent = tokens.getLineContent();
		consoleObservableLogger.debug(`_getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex}): lineContent → ${lineContent}`);
		if (outputLineIndex > 0) {
			consoleObservableLogger.debug(`>>> Entering _getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex})`);
			consoleObservableLogger.debug(`<<< Exiting _getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex})`);
			lineContent = spaces(lineBreakData.wrappedTextIndentLength) + lineContent;
		}

		const minColumn = this._projectionData.getMinOutputOffset(outputLineIndex) + 1;
		consoleObservableLogger.debug(`_getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex}): minColumn → ${minColumn}`);
		const maxColumn = lineContent.length + 1;
		const continuesWithWrappedLine = (outputLineIndex + 1 < this.getViewLineCount());
		consoleObservableLogger.debug(`_getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex}): continuesWithWrappedLine → ${continuesWithWrappedLine}`);
		const startVisibleColumn = (outputLineIndex === 0 ? 0 : lineBreakData.breakOffsetsVisibleColumn[outputLineIndex - 1]);
		consoleObservableLogger.debug(`_getViewLineData(lineWithInjections=${lineWithInjections},inlineDecorations=${inlineDecorations},outputLineIndex=${outputLineIndex}): startVisibleColumn → ${startVisibleColumn}`);

		return new ViewLineData(
			lineContent,
			continuesWithWrappedLine,
			minColumn,
			maxColumn,
			startVisibleColumn,
			tokens,
			inlineDecorations
		);
	}

	public getModelColumnOfViewPosition(outputLineIndex: number, outputColumn: number): number {
		consoleObservableLogger.debug(`>>> Entering getModelColumnOfViewPosition(outputLineIndex=${outputLineIndex},outputColumn=${outputColumn})`);
		this._assertVisible();
		consoleObservableLogger.debug(`<<< Exiting getModelColumnOfViewPosition(outputLineIndex=${outputLineIndex},outputColumn=${outputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getModelColumnOfViewPosition(_outputLineIndex=${_outputLineIndex},outputColumn=${outputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getModelColumnOfViewPosition(_outputLineIndex=${_outputLineIndex},_outputColumn=${_outputColumn})`);
		return this._projectionData.translateToInputOffset(outputLineIndex, outputColumn - 1) + 1;
	}

	public getViewPositionOfModelPosition(deltaLineNumber: number, inputColumn: number, affinity: PositionAffinity = PositionAffinity.None): Position {
		consoleObservableLogger.debug(`>>> Entering getViewPositionOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn},affinity=${affinity})`);
		this._assertVisible();
		const r = this._projectionData.translateToOutputPosition(inputColumn - 1, affinity);
		consoleObservableLogger.debug(`getViewPositionOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn},affinity=${affinity}): r → ${r}`);
		consoleObservableLogger.debug(`<<< Exiting getViewPositionOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn},affinity=${affinity})`);
		consoleObservableLogger.debug(`<<< Exiting getViewPositionOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getViewPositionOfModelPosition(_deltaLineNumber=${_deltaLineNumber},_inputColumn=${_inputColumn})`);
		return r.toPosition(deltaLineNumber);
	}

	public getViewLineNumberOfModelPosition(deltaLineNumber: number, inputColumn: number): number {
		consoleObservableLogger.debug(`>>> Entering getViewLineNumberOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn})`);
		this._assertVisible();
		const r = this._projectionData.translateToOutputPosition(inputColumn - 1);
		consoleObservableLogger.debug(`getViewLineNumberOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn}): r → ${r}`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineNumberOfModelPosition(deltaLineNumber=${deltaLineNumber},inputColumn=${inputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineNumberOfModelPosition(deltaLineNumber=${deltaLineNumber},_inputColumn=${_inputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getViewLineNumberOfModelPosition(_deltaLineNumber=${_deltaLineNumber},_inputColumn=${_inputColumn})`);
		return deltaLineNumber + r.outputLineIndex;
	}

	public normalizePosition(outputLineIndex: number, outputPosition: Position, affinity: PositionAffinity): Position {
		consoleObservableLogger.debug(`>>> Entering normalizePosition(outputLineIndex=${outputLineIndex},outputPosition=${outputPosition},affinity=${affinity})`);
		const baseViewLineNumber = outputPosition.lineNumber - outputLineIndex;
		const normalizedOutputPosition = this._projectionData.normalizeOutputPosition(outputLineIndex, outputPosition.column - 1, affinity);
		consoleObservableLogger.debug(`normalizePosition(outputLineIndex=${outputLineIndex},outputPosition=${outputPosition},affinity=${affinity}): normalizedOutputPosition → ${normalizedOutputPosition}`);
		const result = normalizedOutputPosition.toPosition(baseViewLineNumber);
		consoleObservableLogger.debug(`normalizePosition(outputLineIndex=${outputLineIndex},outputPosition=${outputPosition},affinity=${affinity}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting normalizePosition(outputLineIndex=${outputLineIndex},outputPosition=${outputPosition},affinity=${affinity})`);
		return result;
	}

	public getInjectedTextAt(outputLineIndex: number, outputColumn: number): InjectedText | null {
		consoleObservableLogger.debug(`>>> Entering getInjectedTextAt(outputLineIndex=${outputLineIndex},outputColumn=${outputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getInjectedTextAt(outputLineIndex=${outputLineIndex},outputColumn=${outputColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getInjectedTextAt(_outputLineIndex=${_outputLineIndex},_outputColumn=${_outputColumn})`);
		return this._projectionData.getInjectedText(outputLineIndex, outputColumn - 1);
	}

	private _assertVisible() {
		consoleObservableLogger.debug('>>> Entering _assertVisible()');
		if (!this._isVisible) {
			consoleObservableLogger.debug('<<< Exiting _assertVisible()');
			throw new Error('Not supported');
		}
	}
}

/**
 * This projection does not change the model line.
*/
class IdentityModelLineProjection implements IModelLineProjection {
	public static readonly INSTANCE = new IdentityModelLineProjection();

	private constructor() { }

	public isVisible(): boolean {
		return true;
	}

	public setVisible(isVisible: boolean): IModelLineProjection {
		if (isVisible) {
			return this;
		}
		return HiddenModelLineProjection.INSTANCE;
	}

	public getProjectionData(): ModelLineProjectionData | null {
		return null;
	}

	public getViewLineCount(): number {
		return 1;
	}

	public getViewLineContent(model: ISimpleModel, modelLineNumber: number, _outputLineIndex: number): string {
		return model.getLineContent(modelLineNumber);
	}

	public getViewLineLength(model: ISimpleModel, modelLineNumber: number, _outputLineIndex: number): number {
		return model.getLineLength(modelLineNumber);
	}

	public getViewLineMinColumn(model: ISimpleModel, modelLineNumber: number, _outputLineIndex: number): number {
		return model.getLineMinColumn(modelLineNumber);
	}

	public getViewLineMaxColumn(model: ISimpleModel, modelLineNumber: number, _outputLineIndex: number): number {
		return model.getLineMaxColumn(modelLineNumber);
	}

	public getViewLineData(model: ISimpleModel, modelLineNumber: number, _outputLineIndex: number, _baseViewLineNumber: number): ViewLineData {
		const lineTokens = model.tokenization.getLineTokens(modelLineNumber);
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
		consoleObservableLogger.debug(`>>> Entering getViewLineData(_model=${_model},_modelLineNumber=${_modelLineNumber},_outputLineIndex=${_outputLineIndex},_baseViewLineNumber=${_baseViewLineNumber})`);
	}

	public getViewLinesData(model: ISimpleModel, modelLineNumber: number, _fromOuputLineIndex: number, _toOutputLineIndex: number, _baseViewLineNumber: number, globalStartIndex: number, needed: boolean[], result: Array<ViewLineData | null>): void {
		if (!needed[globalStartIndex]) {
			consoleObservableLogger.debug(`>>> Entering getViewLinesData(model=${model},modelLineNumber=${modelLineNumber},_fromOuputLineIndex=${_fromOuputLineIndex},_toOutputLineIndex=${_toOutputLineIndex},_baseViewLineNumber=${_baseViewLineNumber},globalStartIndex=${globalStartIndex},needed=${needed},result=${result})`);
			result[globalStartIndex] = null;
			return;
		}
		result[globalStartIndex] = this.getViewLineData(model, modelLineNumber, 0, _baseViewLineNumber);
		consoleObservableLogger.debug(`<<< Exiting getViewLinesData(_model=${_model},_modelLineNumber=${_modelLineNumber},_fromOuputLineIndex=${_fromOuputLineIndex},_toOutputLineIndex=${_toOutputLineIndex},_baseViewLineNumber=${_baseViewLineNumber},_globalStartIndex=${_globalStartIndex},_needed=${_needed},_result=${_result})`);
	}

	public getModelColumnOfViewPosition(_outputLineIndex: number, outputColumn: number): number {
		return outputColumn;
	}

	public getViewPositionOfModelPosition(deltaLineNumber: number, inputColumn: number): Position {
		return new Position(deltaLineNumber, inputColumn);
	}

	public getViewLineNumberOfModelPosition(deltaLineNumber: number, _inputColumn: number): number {
		return deltaLineNumber;
	}

	public normalizePosition(outputLineIndex: number, outputPosition: Position, affinity: PositionAffinity): Position {
		return outputPosition;
	}

	public getInjectedTextAt(_outputLineIndex: number, _outputColumn: number): InjectedText | null {
		return null;
	}
}

/**
 * This projection hides the model line.
 */
class HiddenModelLineProjection implements IModelLineProjection {
	public static readonly INSTANCE = new HiddenModelLineProjection();

	private constructor() { }

	public isVisible(): boolean {
		return false;
	}

	public setVisible(isVisible: boolean): IModelLineProjection {
		if (!isVisible) {
			return this;
		}
		return IdentityModelLineProjection.INSTANCE;
	}

	public getProjectionData(): ModelLineProjectionData | null {
		return null;
	}

	public getViewLineCount(): number {
		return 0;
	}

	public getViewLineContent(_model: ISimpleModel, _modelLineNumber: number, _outputLineIndex: number): string {
		throw new Error('Not supported');
	}

	public getViewLineLength(_model: ISimpleModel, _modelLineNumber: number, _outputLineIndex: number): number {
		throw new Error('Not supported');
	}

	public getViewLineMinColumn(_model: ISimpleModel, _modelLineNumber: number, _outputLineIndex: number): number {
		throw new Error('Not supported');
	}

	public getViewLineMaxColumn(_model: ISimpleModel, _modelLineNumber: number, _outputLineIndex: number): number {
		throw new Error('Not supported');
	}

	public getViewLineData(_model: ISimpleModel, _modelLineNumber: number, _outputLineIndex: number, _baseViewLineNumber: number): ViewLineData {
		throw new Error('Not supported');
	}

	public getViewLinesData(_model: ISimpleModel, _modelLineNumber: number, _fromOuputLineIndex: number, _toOutputLineIndex: number, _baseViewLineNumber: number, _globalStartIndex: number, _needed: boolean[], _result: ViewLineData[]): void {
		throw new Error('Not supported');
	}

	public getModelColumnOfViewPosition(_outputLineIndex: number, _outputColumn: number): number {
		throw new Error('Not supported');
	}

	public getViewPositionOfModelPosition(_deltaLineNumber: number, _inputColumn: number): Position {
		throw new Error('Not supported');
	}

	public getViewLineNumberOfModelPosition(_deltaLineNumber: number, _inputColumn: number): number {
		throw new Error('Not supported');
	}

	public normalizePosition(outputLineIndex: number, outputPosition: Position, affinity: PositionAffinity): Position {
		throw new Error('Not supported');
	}

	public getInjectedTextAt(_outputLineIndex: number, _outputColumn: number): InjectedText | null {
		throw new Error('Not supported');
	}
}

const _spaces: string[] = [''];
function spaces(count: number): string {
	if (count >= _spaces.length) {
		consoleObservableLogger.debug(`>>> Entering spaces(count=${count})`);
		for (let i = 1; i <= count; i++) {
			_spaces[i] = _makeSpaces(i);
		consoleObservableLogger.debug(`<<< Exiting spaces(count=${count})`);
		}
	}
	return _spaces[count];
}

function _makeSpaces(count: number): string {
	consoleObservableLogger.debug(`>>> Entering _makeSpaces(count=${count})`);
	consoleObservableLogger.debug(`<<< Exiting _makeSpaces(count=${count})`);
	return new Array(count + 1).join(' ');
}
