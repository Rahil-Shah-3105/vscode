/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './whitespace.css';
import { DynamicViewOverlay } from '../../view/dynamicViewOverlay.js';
import { Selection } from '../../../common/core/selection.js';
import { RenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
import { ViewLineRenderingData } from '../../../common/viewModel.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { IEditorConfiguration } from '../../../common/config/editorConfiguration.js';
import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CharCode } from '../../../../base/common/charCode.js';
import { Position } from '../../../common/core/position.js';
import { editorWhitespaces } from '../../../common/core/editorColorRegistry.js';
import { OffsetRange } from '../../../common/core/ranges/offsetRange.js';

/**
 * The whitespace overlay will visual certain whitespace depending on the
 * current editor configuration (boundary, selection, etc.).
 */
export class WhitespaceOverlay extends DynamicViewOverlay {

	private readonly _context: ViewContext;
	private _options: WhitespaceOptions;
	private _selection: Selection[];
	private _renderResult: string[] | null;

	constructor(context: ViewContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._context = context;
		this._options = new WhitespaceOptions(this._context.configuration);
		consoleObservableLogger.debug(`constructor(context=${context}): this._context → ${this._context}`);
		this._selection = [];
		this._renderResult = null;
		this._context.addEventHandler(this);
		consoleObservableLogger.debug(`constructor(context=${context}): this._selection → ${this._selection}`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._context.removeEventHandler(this);
		this._renderResult = null;
		super.dispose();
		consoleObservableLogger.debug(`dispose(): this._renderResult → ${this._renderResult}`);
	}

	// --- begin event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const newOptions = new WhitespaceOptions(this._context.configuration);
		if (this._options.equals(newOptions)) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			return e.hasChanged(EditorOption.layoutInfo);
		}
		this._options = newOptions;
		return true;
	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		this._selection = e.selections;
		if (this._options.renderWhitespace === 'selection') {
			consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): this._selection → ${this._selection}`);
		consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
			return true;
		}
		return false;
	}
	public override onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
		return true;
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return true;
	}
	public override onLinesChanged(e: viewEvents.ViewLinesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesChanged(e=${e})`);
		return true;
	}
	public override onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return true;
	}
	public override onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return e.scrollTopChanged;
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return true;
	}
	// --- end event handlers

	public prepareRender(ctx: RenderingContext): void {
		if (this._options.renderWhitespace === 'none') {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
			this._renderResult = null;
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): this._renderResult → ${this._renderResult}`);
			return;
		}

		this._renderResult = [];
		for (let lineNumber = ctx.viewportData.startLineNumber; lineNumber <= ctx.viewportData.endLineNumber; lineNumber++) {
			const lineIndex = lineNumber - ctx.viewportData.startLineNumber;
			const lineData = this._context.viewModel.getViewLineRenderingData(lineNumber);
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): lineData → ${lineData}`);

			let selectionsOnLine: OffsetRange[] | null = null;
			if (this._options.renderWhitespace === 'selection') {
				const selections = this._selection;
				for (const selection of selections) {

					if (selection.endLineNumber < lineNumber || selection.startLineNumber > lineNumber) {
						// Selection does not intersect line
						continue;
					}

					const startColumn = (selection.startLineNumber === lineNumber ? selection.startColumn : lineData.minColumn);
					consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): startColumn → ${startColumn}`);
					const endColumn = (selection.endLineNumber === lineNumber ? selection.endColumn : lineData.maxColumn);
					consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): endColumn → ${endColumn}`);

					if (startColumn < endColumn) {
						if (!selectionsOnLine) {
							selectionsOnLine = [];
						}
						selectionsOnLine.push(new OffsetRange(startColumn - 1, endColumn - 1));
					}
				}
			}

			this._renderResult[lineIndex] = this._applyRenderWhitespace(ctx, lineNumber, selectionsOnLine, lineData);
		}
	}

	private _applyRenderWhitespace(ctx: RenderingContext, lineNumber: number, selections: OffsetRange[] | null, lineData: ViewLineRenderingData): string {
		if (this._options.renderWhitespace === 'selection' && !selections) {
			consoleObservableLogger.debug(`>>> Entering _applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData})`);
			consoleObservableLogger.debug(`<<< Exiting _applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData})`);
			return '';
		}
		if (this._options.renderWhitespace === 'trailing' && lineData.continuesWithWrappedLine) {
			return '';
		}
		const color = this._context.theme.getColor(editorWhitespaces);
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): color → ${color}`);
		const USE_SVG = this._options.renderWithSVG;

		const lineContent = lineData.content;
		const len = (this._options.stopRenderingLineAfter === -1 ? lineContent.length : Math.min(this._options.stopRenderingLineAfter, lineContent.length));
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): len → ${len}`);
		const continuesWithWrappedLine = lineData.continuesWithWrappedLine;
		const fauxIndentLength = lineData.minColumn - 1;
		const onlyBoundary = (this._options.renderWhitespace === 'boundary');
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): onlyBoundary → ${onlyBoundary}`);
		const onlyTrailing = (this._options.renderWhitespace === 'trailing');
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): onlyTrailing → ${onlyTrailing}`);
		const lineHeight = ctx.getLineHeightForLineNumber(lineNumber);
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): lineHeight → ${lineHeight}`);
		const middotWidth = this._options.middotWidth;
		const wsmiddotWidth = this._options.wsmiddotWidth;
		const spaceWidth = this._options.spaceWidth;
		const wsmiddotDiff = Math.abs(wsmiddotWidth - spaceWidth);
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): wsmiddotDiff → ${wsmiddotDiff}`);
		const middotDiff = Math.abs(middotWidth - spaceWidth);
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): middotDiff → ${middotDiff}`);

		// U+2E31 - WORD SEPARATOR MIDDLE DOT
		// U+00B7 - MIDDLE DOT
		const renderSpaceCharCode = (wsmiddotDiff < middotDiff ? 0x2E31 : 0xB7);
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): renderSpaceCharCode → ${renderSpaceCharCode}`);

		const canUseHalfwidthRightwardsArrow = this._options.canUseHalfwidthRightwardsArrow;

		let result: string = '';

		let lineIsEmptyOrWhitespace = false;
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): lineIsEmptyOrWhitespace → ${lineIsEmptyOrWhitespace}`);
		let firstNonWhitespaceIndex = strings.firstNonWhitespaceIndex(lineContent);
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): firstNonWhitespaceIndex → ${firstNonWhitespaceIndex}`);
		let lastNonWhitespaceIndex: number;
		if (firstNonWhitespaceIndex === -1) {
			lineIsEmptyOrWhitespace = true;
			firstNonWhitespaceIndex = len;
			lastNonWhitespaceIndex = len;
		} else {
			lastNonWhitespaceIndex = strings.lastNonWhitespaceIndex(lineContent);
		}

		let currentSelectionIndex = 0;
		let currentSelection = selections && selections[currentSelectionIndex];
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): currentSelection → ${currentSelection}`);
		let maxLeft = 0;
		consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): maxLeft → ${maxLeft}`);

		for (let charIndex = fauxIndentLength; charIndex < len; charIndex++) {
			const chCode = lineContent.charCodeAt(charIndex);
			consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): chCode → ${chCode}`);

			if (currentSelection && currentSelection.endExclusive <= charIndex) {
				currentSelectionIndex++;
				currentSelection = selections && selections[currentSelectionIndex];
			}

			if (chCode !== CharCode.Tab && chCode !== CharCode.Space) {
				continue;
			}

			if (onlyTrailing && !lineIsEmptyOrWhitespace && charIndex <= lastNonWhitespaceIndex) {
				// If rendering only trailing whitespace, check that the charIndex points to trailing whitespace.
				continue;
			}

			if (onlyBoundary && charIndex >= firstNonWhitespaceIndex && charIndex <= lastNonWhitespaceIndex && chCode === CharCode.Space) {
				// rendering only boundary whitespace
				const prevChCode = (charIndex - 1 >= 0 ? lineContent.charCodeAt(charIndex - 1) : CharCode.Null);
				consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): prevChCode → ${prevChCode}`);
				const nextChCode = (charIndex + 1 < len ? lineContent.charCodeAt(charIndex + 1) : CharCode.Null);
				consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): nextChCode → ${nextChCode}`);
				if (prevChCode !== CharCode.Space && nextChCode !== CharCode.Space) {
					continue;
				}
			}

			if (onlyBoundary && continuesWithWrappedLine && charIndex === len - 1) {
				const prevCharCode = (charIndex - 1 >= 0 ? lineContent.charCodeAt(charIndex - 1) : CharCode.Null);
				consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): prevCharCode → ${prevCharCode}`);
				const isSingleTrailingSpace = (chCode === CharCode.Space && (prevCharCode !== CharCode.Space && prevCharCode !== CharCode.Tab));
				consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): isSingleTrailingSpace → ${isSingleTrailingSpace}`);
				if (isSingleTrailingSpace) {
					continue;
				}
			}

			if (selections && !(currentSelection && currentSelection.start <= charIndex && charIndex < currentSelection.endExclusive)) {
				// If rendering whitespace on selection, check that the charIndex falls within a selection
				continue;
			}

			const visibleRange = ctx.visibleRangeForPosition(new Position(lineNumber, charIndex + 1));
			consoleObservableLogger.debug(`_applyRenderWhitespace(ctx=${ctx},lineNumber=${lineNumber},selections=${selections},lineData=${lineData}): visibleRange → ${visibleRange}`);
			if (!visibleRange) {
				continue;
			}

			if (USE_SVG) {
				maxLeft = Math.max(maxLeft, visibleRange.left);
				if (chCode === CharCode.Tab) {
					result += this._renderArrow(lineHeight, spaceWidth, visibleRange.left);
				} else {
					result += `<circle cx="${(visibleRange.left + spaceWidth / 2).toFixed(2)}" cy="${(lineHeight / 2).toFixed(2)}" r="${(spaceWidth / 7).toFixed(2)}" />`;
				}
			} else {
				if (chCode === CharCode.Tab) {
					result += `<div class="mwh" style="left:${visibleRange.left}px;height:${lineHeight}px;">${canUseHalfwidthRightwardsArrow ? String.fromCharCode(0xFFEB) : String.fromCharCode(0x2192)}</div>`;
				} else {
					result += `<div class="mwh" style="left:${visibleRange.left}px;height:${lineHeight}px;">${String.fromCharCode(renderSpaceCharCode)}</div>`;
				}
			}
		}

		if (USE_SVG) {
			maxLeft = Math.round(maxLeft + spaceWidth);
			return (
				`<svg style="bottom:0;position:absolute;width:${maxLeft}px;height:${lineHeight}px" viewBox="0 0 ${maxLeft} ${lineHeight}" xmlns="http://www.w3.org/2000/svg" fill="${color}">`
				+ result
				+ `</svg>`
			);
		}

		return result;
	}

	private _renderArrow(lineHeight: number, spaceWidth: number, left: number): string {
		consoleObservableLogger.debug(`>>> Entering _renderArrow(lineHeight=${lineHeight},spaceWidth=${spaceWidth},left=${left})`);
		const strokeWidth = spaceWidth / 7;
		const width = spaceWidth;
		const dy = lineHeight / 2;
		const dx = left;

		const p1 = { x: 0, y: strokeWidth / 2 };
		const p2 = { x: 100 / 125 * width, y: p1.y };
		const p3 = { x: p2.x - 0.2 * p2.x, y: p2.y + 0.2 * p2.x };
		const p4 = { x: p3.x + 0.1 * p2.x, y: p3.y + 0.1 * p2.x };
		const p5 = { x: p4.x + 0.35 * p2.x, y: p4.y - 0.35 * p2.x };
		const p6 = { x: p5.x, y: -p5.y };
		const p7 = { x: p4.x, y: -p4.y };
		const p8 = { x: p3.x, y: -p3.y };
		const p9 = { x: p2.x, y: -p2.y };
		const p10 = { x: p1.x, y: -p1.y };

		const p = [p1, p2, p3, p4, p5, p6, p7, p8, p9, p10];
		const parts = p.map((p) => `${(dx + p.x).toFixed(2)} ${(dy + p.y).toFixed(2)}`).join(' L ');
		consoleObservableLogger.debug(`_renderArrow(lineHeight=${lineHeight},spaceWidth=${spaceWidth},left=${left}): parts → ${parts}`);
		consoleObservableLogger.debug(`<<< Exiting _renderArrow(lineHeight=${lineHeight},spaceWidth=${spaceWidth},left=${left})`);
		return `<path d="M ${parts}" />`;
	}

	public render(startLineNumber: number, lineNumber: number): string {
		if (!this._renderResult) {
			consoleObservableLogger.debug(`>>> Entering render(startLineNumber=${startLineNumber},lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting render(startLineNumber=${startLineNumber},lineNumber=${lineNumber})`);
			return '';
		}
		const lineIndex = lineNumber - startLineNumber;
		if (lineIndex < 0 || lineIndex >= this._renderResult.length) {
			return '';
		}
		return this._renderResult[lineIndex];
	}
}

class WhitespaceOptions {

	public readonly renderWhitespace: 'none' | 'boundary' | 'selection' | 'trailing' | 'all';
	public readonly renderWithSVG: boolean;
	public readonly spaceWidth: number;
	public readonly middotWidth: number;
	public readonly wsmiddotWidth: number;
	public readonly canUseHalfwidthRightwardsArrow: boolean;
	public readonly lineHeight: number;
	public readonly stopRenderingLineAfter: number;

	constructor(config: IEditorConfiguration) {
		consoleObservableLogger.debug(`>>> Entering constructor(config=${config})`);
		const options = config.options;
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`constructor(config=${config}): fontInfo → ${fontInfo}`);
		const experimentalWhitespaceRendering = options.get(EditorOption.experimentalWhitespaceRendering);
		consoleObservableLogger.debug(`constructor(config=${config}): experimentalWhitespaceRendering → ${experimentalWhitespaceRendering}`);
		if (experimentalWhitespaceRendering === 'off') {
			// whitespace is rendered in the view line
			this.renderWhitespace = 'none';
			this.renderWithSVG = false;
		} else if (experimentalWhitespaceRendering === 'svg') {
			consoleObservableLogger.debug(`constructor(config=${config}): this.renderWhitespace → ${this.renderWhitespace}`);
			this.renderWhitespace = options.get(EditorOption.renderWhitespace);
			this.renderWithSVG = true;
		} else {
			consoleObservableLogger.debug(`constructor(config=${config}): this.renderWithSVG → ${this.renderWithSVG}`);
			this.renderWhitespace = options.get(EditorOption.renderWhitespace);
			this.renderWithSVG = false;
		}
		this.spaceWidth = fontInfo.spaceWidth;
		this.middotWidth = fontInfo.middotWidth;
		this.wsmiddotWidth = fontInfo.wsmiddotWidth;
		this.canUseHalfwidthRightwardsArrow = fontInfo.canUseHalfwidthRightwardsArrow;
		this.lineHeight = options.get(EditorOption.lineHeight);
		this.stopRenderingLineAfter = options.get(EditorOption.stopRenderingLineAfter);
		consoleObservableLogger.debug(`constructor(config=${config}): lineHeight → ${lineHeight}`);
	}

	public equals(other: WhitespaceOptions): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return (
			this.renderWhitespace === other.renderWhitespace
			&& this.renderWithSVG === other.renderWithSVG
			&& this.spaceWidth === other.spaceWidth
			&& this.middotWidth === other.middotWidth
			&& this.wsmiddotWidth === other.wsmiddotWidth
			&& this.canUseHalfwidthRightwardsArrow === other.canUseHalfwidthRightwardsArrow
			&& this.lineHeight === other.lineHeight
			&& this.stopRenderingLineAfter === other.stopRenderingLineAfter
		);
	}
}
