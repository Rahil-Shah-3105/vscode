consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IModelDecoration, InjectedTextOptions, ITextModel, PositionAffinity } from '../model.js';
import { Range } from '../core/range.js';
import { Position } from '../core/position.js';
import { ICoordinatesConverter } from '../coordinatesConverter.js';
import { isModelDecorationVisible, ViewModelDecoration } from './viewModelDecoration.js';

export const enum InlineDecorationType {
	Regular = 0,
	Before = 1,
	After = 2,
	RegularAffectingLetterSpacing = 3
}

export class InlineDecoration {
	constructor(
		public readonly range: Range,
		public readonly inlineClassName: string,
		public readonly type: InlineDecorationType
	) { }
}

/**
 * A collection of decorations in a range of lines.
 */
export interface IViewDecorationsCollection {
	/**
	 * decorations in the range of lines (ungrouped).
	 */
	readonly decorations: ViewModelDecoration[];
	/**
	 * inline decorations (grouped by each line in the range of lines).
	 */
	readonly inlineDecorations: InlineDecoration[][];
	/**
	 * Whether the decorations affect the fonts.
	 */
	readonly hasVariableFonts: boolean[];
}

export interface IInlineDecorationsComputer {
	/**
	 * Get the inline decorations for a specific model line number, split by view line number
	 */
	getInlineDecorations(modelLineNumber: number): InlineDecoration[][];
}

export interface IInlineModelDecorationsComputerContext {
	/**
	 * Get model decorations for a view range
	 */
	getModelDecorations(viewRange: Range, onlyMinimapDecorations: boolean, onlyMarginDecorations: boolean): IModelDecoration[];
}

export class InlineModelDecorationsComputer implements IInlineDecorationsComputer {

	private _decorationsCache: { [decorationId: string]: ViewModelDecoration };

	constructor(
		private readonly context: IInlineModelDecorationsComputerContext,
		private readonly model: ITextModel,
		private readonly coordinatesConverter: ICoordinatesConverter
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},model=${model},coordinatesConverter=${coordinatesConverter})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},model=${model},coordinatesConverter=${coordinatesConverter})`);
		this._decorationsCache = Object.create(null);
	}

	public getInlineDecorations(modelLineNumber: number): InlineDecoration[][] {
		consoleObservableLogger.debug(`>>> Entering getInlineDecorations(modelLineNumber=${modelLineNumber})`);
		const modelRange = new Range(modelLineNumber, 1, modelLineNumber, this.model.getLineMaxColumn(modelLineNumber));
		consoleObservableLogger.debug(`getInlineDecorations(modelLineNumber=${modelLineNumber}): modelRange → ${modelRange}`);
		const viewRange = this.coordinatesConverter.convertModelRangeToViewRange(modelRange);
		consoleObservableLogger.debug(`getInlineDecorations(modelLineNumber=${modelLineNumber}): viewRange → ${viewRange}`);
		const decorationsViewportData = this.getDecorations(viewRange, false, false);
		consoleObservableLogger.debug(`getInlineDecorations(modelLineNumber=${modelLineNumber}): decorationsViewportData → ${decorationsViewportData}`);
		consoleObservableLogger.debug(`<<< Exiting getInlineDecorations(modelLineNumber=${modelLineNumber})`);
		return decorationsViewportData.inlineDecorations;
	}

	public getDecorations(viewRange: Range, onlyMinimapDecorations: boolean, onlyMarginDecorations: boolean): IViewDecorationsCollection {
		const modelDecorations = this.context.getModelDecorations(viewRange, onlyMinimapDecorations, onlyMarginDecorations);
		consoleObservableLogger.debug(`getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): modelDecorations → ${modelDecorations}`);
		const startLineNumber = viewRange.startLineNumber;
		const endLineNumber = viewRange.endLineNumber;

		const decorationsInViewport: ViewModelDecoration[] = [];
		let decorationsInViewportLen = 0;
		const inlineDecorations: InlineDecoration[][] = [];
		const hasVariableFonts: boolean[] = [];
		for (let j = startLineNumber; j <= endLineNumber; j++) {
			consoleObservableLogger.debug(`>>> Entering getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations})`);
			inlineDecorations[j - startLineNumber] = [];
			consoleObservableLogger.debug(`<<< Exiting getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations})`);
			hasVariableFonts[j - startLineNumber] = false;
		}

		for (let i = 0, len = modelDecorations.length; i < len; i++) {
			const modelDecoration = modelDecorations[i];
			const decorationOptions = modelDecoration.options;

			if (!isModelDecorationVisible(this.model, modelDecoration)) {
				continue;
			}

			const viewModelDecoration = this._getOrCreateViewModelDecoration(modelDecoration);
			consoleObservableLogger.debug(`getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): viewModelDecoration → ${viewModelDecoration}`);
			const viewRange = viewModelDecoration.range;

			decorationsInViewport[decorationsInViewportLen++] = viewModelDecoration;

			if (decorationOptions.inlineClassName) {
				const inlineDecoration = new InlineDecoration(viewRange, decorationOptions.inlineClassName, decorationOptions.inlineClassNameAffectsLetterSpacing ? InlineDecorationType.RegularAffectingLetterSpacing : InlineDecorationType.Regular);
				const intersectedStartLineNumber = Math.max(startLineNumber, viewRange.startLineNumber);
				consoleObservableLogger.debug(`getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): intersectedStartLineNumber → ${intersectedStartLineNumber}`);
				const intersectedEndLineNumber = Math.min(endLineNumber, viewRange.endLineNumber);
				consoleObservableLogger.debug(`getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): intersectedEndLineNumber → ${intersectedEndLineNumber}`);
				for (let j = intersectedStartLineNumber; j <= intersectedEndLineNumber; j++) {
					inlineDecorations[j - startLineNumber].push(inlineDecoration);
					if (decorationOptions.affectsFont) {
						hasVariableFonts[j - startLineNumber] = true;
					}
				}
			}
			if (decorationOptions.beforeContentClassName) {
				if (startLineNumber <= viewRange.startLineNumber && viewRange.startLineNumber <= endLineNumber) {
					const inlineDecoration = new InlineDecoration(
						new Range(viewRange.startLineNumber, viewRange.startColumn, viewRange.startLineNumber, viewRange.startColumn),
						decorationOptions.beforeContentClassName,
						InlineDecorationType.Before
					);
					inlineDecorations[viewRange.startLineNumber - startLineNumber].push(inlineDecoration);
					if (decorationOptions.affectsFont) {
						hasVariableFonts[viewRange.startLineNumber - startLineNumber] = true;
					}
				}
			}
			if (decorationOptions.afterContentClassName) {
				if (startLineNumber <= viewRange.endLineNumber && viewRange.endLineNumber <= endLineNumber) {
					const inlineDecoration = new InlineDecoration(
						new Range(viewRange.endLineNumber, viewRange.endColumn, viewRange.endLineNumber, viewRange.endColumn),
						decorationOptions.afterContentClassName,
						InlineDecorationType.After
					);
					inlineDecorations[viewRange.endLineNumber - startLineNumber].push(inlineDecoration);
					consoleObservableLogger.debug(`getDecorations(viewRange=${viewRange},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): inlineDecoration → ${inlineDecoration}`);
					if (decorationOptions.affectsFont) {
						hasVariableFonts[viewRange.endLineNumber - startLineNumber] = true;
					}
				}
			}
		}

		return {
			decorations: decorationsInViewport,
			inlineDecorations: inlineDecorations,
			hasVariableFonts
		};
	}

	public reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._decorationsCache = Object.create(null);
		consoleObservableLogger.debug('<<< Exiting reset()');
	}

	public onModelDecorationsChanged(): void {
		consoleObservableLogger.debug('>>> Entering onModelDecorationsChanged()');
		this.reset();
		consoleObservableLogger.debug('<<< Exiting onModelDecorationsChanged()');
	}

	public onLineMappingChanged(): void {
		consoleObservableLogger.debug('>>> Entering onLineMappingChanged()');
		this.reset();
		consoleObservableLogger.debug('<<< Exiting onLineMappingChanged()');
	}

	private _getOrCreateViewModelDecoration(modelDecoration: IModelDecoration): ViewModelDecoration {
		const id = modelDecoration.id;
		consoleObservableLogger.debug(`_getOrCreateViewModelDecoration(modelDecoration=${modelDecoration}): id → ${id}`);
		let r = this._decorationsCache[id];
		if (!r) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateViewModelDecoration(modelDecoration=${modelDecoration})`);
			const modelRange = modelDecoration.range;
			const options = modelDecoration.options;
			let viewRange: Range;
			if (options.isWholeLine) {
				const start = this.coordinatesConverter.convertModelPositionToViewPosition(new Position(modelRange.startLineNumber, 1), PositionAffinity.Left, false, true);
				const end = this.coordinatesConverter.convertModelPositionToViewPosition(new Position(modelRange.endLineNumber, this.model.getLineMaxColumn(modelRange.endLineNumber)), PositionAffinity.Right);
				consoleObservableLogger.debug(`_getOrCreateViewModelDecoration(modelDecoration=${modelDecoration}): end → ${end}`);
				viewRange = new Range(start.lineNumber, start.column, end.lineNumber, end.column);
			} else {
				// For backwards compatibility reasons, we want injected text before any decoration.
				// Thus, move decorations to the right.
				viewRange = this.coordinatesConverter.convertModelRangeToViewRange(modelRange, PositionAffinity.Right);
			}
			r = new ViewModelDecoration(viewRange, options);
			this._decorationsCache[id] = r;
			consoleObservableLogger.debug(`_getOrCreateViewModelDecoration(modelDecoration=${modelDecoration}): r → ${r}`);
		}
		return r;
	}
}

export interface IInjectedTextInlineDecorationsComputerContext {
	/**
	 * Get the injections options for a model line number
	 */
	getInjectionOptions(modelLineNumber: number): InjectedTextOptions[] | null;
	/**
	 * Get the injection offsets for a model line number
	 */
	getInjectionOffsets(modelLineNumber: number): number[] | null;
	/**
	 * Get the break offets for a model line number
	 */
	getBreakOffsets(modelLineNumber: number): number[];
	/**
	 * Get the wrapped text indent length for a model line number
	 */
	getWrappedTextIndentLength(modelLineNumber: number): number;
	/**
	 * Get the view line number for the first output line of a model line
	 */
	getBaseViewLineNumber(modelLineNumber: number): number;
}

export class InjectedTextInlineDecorationsComputer implements IInlineDecorationsComputer {

	constructor(private readonly context: IInjectedTextInlineDecorationsComputerContext) { }

	public getInlineDecorations(modelLineNumber: number): InlineDecoration[][] {
		const injectionOffsets = this.context.getInjectionOffsets(modelLineNumber);
		if (!injectionOffsets) {
			return [];
		}
		const lineInlineDecorations = [];
		let totalInjectedTextLengthBefore = 0;
		let currentInjectedOffset = 0;

		const injectionOptions = this.context.getInjectionOptions(modelLineNumber);
		const breakOffsets = this.context.getBreakOffsets(modelLineNumber);

		for (let outputLineIndex = 0; outputLineIndex < breakOffsets.length; outputLineIndex++) {
			const inlineDecorations = new Array<InlineDecoration>();
			lineInlineDecorations[outputLineIndex] = inlineDecorations;

			const lineStartOffsetInInputWithInjections = outputLineIndex > 0 ? breakOffsets[outputLineIndex - 1] : 0;
			const lineEndOffsetInInputWithInjections = breakOffsets[outputLineIndex];

			while (currentInjectedOffset < injectionOffsets.length) {
				const length = injectionOptions![currentInjectedOffset].content.length;
				const injectedTextStartOffsetInInputWithInjections = injectionOffsets[currentInjectedOffset] + totalInjectedTextLengthBefore;
				const injectedTextEndOffsetInInputWithInjections = injectedTextStartOffsetInInputWithInjections + length;

				if (injectedTextStartOffsetInInputWithInjections > lineEndOffsetInInputWithInjections) {
					// Injected text only starts in later wrapped lines.
					break;
				}

				if (lineStartOffsetInInputWithInjections < injectedTextEndOffsetInInputWithInjections) {
					// Injected text ends after or in this line (but also starts in or before this line).
					const options = injectionOptions![currentInjectedOffset];
					if (options.inlineClassName) {
						const wrappedTextIndentLength = this.context.getWrappedTextIndentLength(modelLineNumber);
						const offset = (outputLineIndex > 0 ? wrappedTextIndentLength : 0);
						const start = offset + Math.max(injectedTextStartOffsetInInputWithInjections - lineStartOffsetInInputWithInjections, 0);
						const end = offset + Math.min(injectedTextEndOffsetInInputWithInjections - lineStartOffsetInInputWithInjections, lineEndOffsetInInputWithInjections - lineStartOffsetInInputWithInjections);
						if (start !== end) {
							const viewLineNumber = this.context.getBaseViewLineNumber(modelLineNumber) + outputLineIndex;
							const range = new Range(viewLineNumber, start + 1, viewLineNumber, end + 1);
							const type: InlineDecorationType = options.inlineClassNameAffectsLetterSpacing ? InlineDecorationType.RegularAffectingLetterSpacing : InlineDecorationType.Regular;
							inlineDecorations.push(new InlineDecoration(range, options.inlineClassName, type));
						}
					}
				}
				if (injectedTextEndOffsetInInputWithInjections <= lineEndOffsetInInputWithInjections) {
					totalInjectedTextLengthBefore += length;
					currentInjectedOffset++;
				} else {
					// injected text breaks into next line, process it again
					break;
				}
			}
		}
		return lineInlineDecorations;
	}
}
