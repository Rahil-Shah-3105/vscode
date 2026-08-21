consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { addDisposableListener, getActiveWindow, isHTMLElement } from '../../../../../base/browser/dom.js';
import { FastDomNode } from '../../../../../base/browser/fastDomNode.js';
import { createTrustedTypesPolicy } from '../../../../../base/browser/trustedTypes.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { EditorFontLigatures, EditorOption, FindComputedEditorOptionValueById, IComputedEditorOptions } from '../../../../common/config/editorOptions.js';
import { Range } from '../../../../common/core/range.js';
import { Selection } from '../../../../common/core/selection.js';
import { StringBuilder } from '../../../../common/core/stringBuilder.js';
import { LineDecoration } from '../../../../common/viewLayout/lineDecorations.js';
import { CharacterMapping, RenderLineInput, renderViewLine } from '../../../../common/viewLayout/viewLineRenderer.js';
import { ViewContext } from '../../../../common/viewModel/viewContext.js';
import { IPagedScreenReaderStrategy } from '../screenReaderUtils.js';
import { ISimpleModel } from '../../../../common/viewModel/screenReaderSimpleModel.js';
import { Disposable, IDisposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IME } from '../../../../../base/common/ime.js';
import { ViewController } from '../../../view/viewController.js';
import { IScreenReaderContent } from './screenReaderUtils.js';
import { getColumnOfNodeOffset } from '../../../viewParts/viewLines/viewLine.js';

const ttPolicy = createTrustedTypesPolicy('richScreenReaderContent', { createHTML: value => value });

const LINE_NUMBER_ATTRIBUTE = 'data-line-number';

export class RichScreenReaderContent extends Disposable implements IScreenReaderContent {

	private readonly _selectionChangeListener = this._register(new MutableDisposable());

	private _accessibilityPageSize: number = 1;
	private _ignoreSelectionChangeTime: number = 0;

	private _state: RichScreenReaderState = RichScreenReaderState.NULL;
	private _strategy: RichPagedScreenReaderStrategy = new RichPagedScreenReaderStrategy();

	private _renderedLines: Map<number, RichRenderedScreenReaderLine> = new Map();
	private _renderedSelection: Selection = new Selection(1, 1, 1, 1);

	constructor(
		private readonly _domNode: FastDomNode<HTMLElement>,
		private readonly _context: ViewContext,
		private readonly _viewController: ViewController,
		@IAccessibilityService private readonly _accessibilityService: IAccessibilityService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_domNode=${_domNode},_context=${_context},_viewController=${_viewController},_accessibilityService=${_accessibilityService})`);
		this.onConfigurationChanged(this._context.configuration.options);
		consoleObservableLogger.debug(`<<< Exiting constructor(_domNode=${_domNode},_context=${_context},_viewController=${_viewController},_accessibilityService=${_accessibilityService})`);
	}

	public updateScreenReaderContent(primarySelection: Selection): void {
		const focusedElement = getActiveWindow().document.activeElement;
		consoleObservableLogger.debug(`updateScreenReaderContent(primarySelection=${primarySelection}): focusedElement → ${focusedElement}`);
		if (!focusedElement || focusedElement !== this._domNode.domNode) {
			consoleObservableLogger.debug(`>>> Entering updateScreenReaderContent(primarySelection=${primarySelection})`);
			consoleObservableLogger.debug(`<<< Exiting updateScreenReaderContent(primarySelection=${primarySelection})`);
			return;
		}
		const isScreenReaderOptimized = this._accessibilityService.isScreenReaderOptimized();
		consoleObservableLogger.debug(`updateScreenReaderContent(primarySelection=${primarySelection}): isScreenReaderOptimized → ${isScreenReaderOptimized}`);
		if (isScreenReaderOptimized) {
			const state = this._getScreenReaderContentLineIntervals(primarySelection);
			if (!this._state.equals(state)) {
				this._state = state;
				this._renderedLines = this._renderScreenReaderContent(state);
				consoleObservableLogger.debug(`updateScreenReaderContent(primarySelection=${primarySelection}): this._state → ${this._state}`);
			}
			if (!this._renderedSelection.equalsSelection(primarySelection)) {
				this._renderedSelection = primarySelection;
				this._setSelectionOnScreenReaderContent(this._context, this._renderedLines, primarySelection);
				consoleObservableLogger.debug(`updateScreenReaderContent(primarySelection=${primarySelection}): this._renderedSelection → ${this._renderedSelection}`);
			}
		} else {
			this._state = RichScreenReaderState.NULL;
			this._setIgnoreSelectionChangeTime('setValue');
			this._domNode.domNode.textContent = '';
		}
	}

	public updateScrollTop(primarySelection: Selection): void {
		const intervals = this._state.intervals;
		if (!intervals.length) {
			consoleObservableLogger.debug(`>>> Entering updateScrollTop(primarySelection=${primarySelection})`);
			return;
		}
		const viewLayout = this._context.viewModel.viewLayout;
		const stateStartLineNumber = intervals[0].startLine;
		const verticalOffsetOfStateStartLineNumber = viewLayout.getVerticalOffsetForLineNumber(stateStartLineNumber);
		consoleObservableLogger.debug(`updateScrollTop(primarySelection=${primarySelection}): verticalOffsetOfStateStartLineNumber → ${verticalOffsetOfStateStartLineNumber}`);
		const verticalOffsetOfPositionLineNumber = viewLayout.getVerticalOffsetForLineNumber(primarySelection.positionLineNumber);
		this._domNode.domNode.scrollTop = verticalOffsetOfPositionLineNumber - verticalOffsetOfStateStartLineNumber;
		consoleObservableLogger.debug(`updateScrollTop(primarySelection=${primarySelection}): verticalOffsetOfPositionLineNumber → ${verticalOffsetOfPositionLineNumber}`);
	}

	public onFocusChange(newFocusValue: boolean): void {
		if (newFocusValue) {
			consoleObservableLogger.debug(`>>> Entering onFocusChange(newFocusValue=${newFocusValue})`);
			consoleObservableLogger.debug(`<<< Exiting onFocusChange(newFocusValue=${newFocusValue})`);
			this._selectionChangeListener.value = this._setSelectionChangeListener();
		} else {
			this._selectionChangeListener.value = undefined;
		}
	}

	public onConfigurationChanged(options: IComputedEditorOptions): void {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(options=${options})`);
		this._accessibilityPageSize = options.get(EditorOption.accessibilityPageSize);
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(options=${options})`);
	}

	public onWillCut(): void {
		consoleObservableLogger.debug('>>> Entering onWillCut()');
		this._setIgnoreSelectionChangeTime('onCut');
		consoleObservableLogger.debug('<<< Exiting onWillCut()');
	}

	public onWillPaste(): void {
		consoleObservableLogger.debug('>>> Entering onWillPaste()');
		this._setIgnoreSelectionChangeTime('onWillPaste');
		consoleObservableLogger.debug('<<< Exiting onWillPaste()');
	}

	// --- private methods

	private _setIgnoreSelectionChangeTime(reason: string): void {
		consoleObservableLogger.debug(`>>> Entering _setIgnoreSelectionChangeTime(reason=${reason})`);
		this._ignoreSelectionChangeTime = Date.now();
		consoleObservableLogger.debug(`<<< Exiting _setIgnoreSelectionChangeTime(reason=${reason})`);
	}

	private _setSelectionChangeListener(): IDisposable {
		// See https://github.com/microsoft/vscode/issues/27216 and https://github.com/microsoft/vscode/issues/98256
		// When using a Braille display or NVDA for example, it is possible for users to reposition the
		// system caret. This is reflected in Chrome as a `selectionchange` event and needs to be reflected within the editor.

		// `selectionchange` events often come multiple times for a single logical change
		// so throttle multiple `selectionchange` events that burst in a short period of time.
		let previousSelectionChangeEventTime = 0;
		consoleObservableLogger.debug(`_setSelectionChangeListener(): previousSelectionChangeEventTime → ${previousSelectionChangeEventTime}`);
		consoleObservableLogger.debug('>>> Entering _setSelectionChangeListener()');
		return addDisposableListener(this._domNode.domNode.ownerDocument, 'selectionchange', () => {
			const activeElement = getActiveWindow().document.activeElement;
			const isFocused = activeElement === this._domNode.domNode;
			consoleObservableLogger.debug(`_setSelectionChangeListener(): activeElement → ${activeElement}`);
			if (!isFocused) {
				return;
			}
			const isScreenReaderOptimized = this._accessibilityService.isScreenReaderOptimized();
			consoleObservableLogger.debug(`_setSelectionChangeListener(): isScreenReaderOptimized → ${isScreenReaderOptimized}`);
			if (!isScreenReaderOptimized || !IME.enabled) {
				return;
			}
			const now = Date.now();
			consoleObservableLogger.debug(`_setSelectionChangeListener(): now → ${now}`);
			const delta1 = now - previousSelectionChangeEventTime;
			previousSelectionChangeEventTime = now;
			if (delta1 < 5) {
				// received another `selectionchange` event within 5ms of the previous `selectionchange` event
				// => ignore it
				return;
			}
			const delta2 = now - this._ignoreSelectionChangeTime;
			this._ignoreSelectionChangeTime = 0;
			if (delta2 < 100) {
				consoleObservableLogger.debug(`_setSelectionChangeListener(): this._ignoreSelectionChangeTime → ${this._ignoreSelectionChangeTime}`);
				// received a `selectionchange` event within 100ms since we touched the hidden div
				// => ignore it, since we caused it
				return;
			}
			const selection = this._getEditorSelectionFromDomRange();
			if (!selection) {
				consoleObservableLogger.debug(`_setSelectionChangeListener(): selection → ${selection}`);
				return;
			}
			this._viewController.setSelection(selection);
		});
		consoleObservableLogger.debug('<<< Exiting _setSelectionChangeListener()');
	}

	private _renderScreenReaderContent(state: RichScreenReaderState): Map<number, RichRenderedScreenReaderLine> {
		const nodes: HTMLDivElement[] = [];
		const renderedLines = new Map<number, RichRenderedScreenReaderLine>();
		consoleObservableLogger.debug(`_renderScreenReaderContent(state=${state}): renderedLines → ${renderedLines}`);
		for (const interval of state.intervals) {
			consoleObservableLogger.debug(`>>> Entering _renderScreenReaderContent(state=${state})`);
			for (let lineNumber = interval.startLine; lineNumber <= interval.endLine; lineNumber++) {
				const renderedLine = this._renderLine(lineNumber);
				consoleObservableLogger.debug(`_renderScreenReaderContent(state=${state}): renderedLine → ${renderedLine}`);
				renderedLines.set(lineNumber, renderedLine);
				nodes.push(renderedLine.domNode);
			consoleObservableLogger.debug(`<<< Exiting _renderScreenReaderContent(state=${state})`);
			}
		}
		this._setIgnoreSelectionChangeTime('setValue');
		this._domNode.domNode.replaceChildren(...nodes);
		return renderedLines;
	}

	private _renderLine(viewLineNumber: number): RichRenderedScreenReaderLine {
		const viewModel = this._context.viewModel;
		const positionLineData = viewModel.getViewLineRenderingData(viewLineNumber);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): positionLineData → ${positionLineData}`);
		const options = this._context.configuration.options;
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): fontInfo → ${fontInfo}`);
		const stopRenderingLineAfter = options.get(EditorOption.stopRenderingLineAfter);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): stopRenderingLineAfter → ${stopRenderingLineAfter}`);
		const renderControlCharacters = options.get(EditorOption.renderControlCharacters);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): renderControlCharacters → ${renderControlCharacters}`);
		const fontLigatures = options.get(EditorOption.fontLigatures);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): fontLigatures → ${fontLigatures}`);
		const disableMonospaceOptimizations = options.get(EditorOption.disableMonospaceOptimizations);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): disableMonospaceOptimizations → ${disableMonospaceOptimizations}`);
		const lineDecorations = LineDecoration.filter(positionLineData.inlineDecorations, viewLineNumber, positionLineData.minColumn, positionLineData.maxColumn);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): lineDecorations → ${lineDecorations}`);
		const useMonospaceOptimizations = fontInfo.isMonospace && !disableMonospaceOptimizations;
		const useFontLigatures = fontLigatures !== EditorFontLigatures.OFF;
		let renderWhitespace: FindComputedEditorOptionValueById<EditorOption.renderWhitespace>;
		const experimentalWhitespaceRendering = options.get(EditorOption.experimentalWhitespaceRendering);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): experimentalWhitespaceRendering → ${experimentalWhitespaceRendering}`);
		if (experimentalWhitespaceRendering === 'off') {
			consoleObservableLogger.debug(`>>> Entering _renderLine(viewLineNumber=${viewLineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting _renderLine(viewLineNumber=${viewLineNumber})`);
			renderWhitespace = options.get(EditorOption.renderWhitespace);
		} else {
			renderWhitespace = 'none';
		}
		const renderLineInput = new RenderLineInput(
			useMonospaceOptimizations,
			fontInfo.canUseHalfwidthRightwardsArrow,
			positionLineData.content,
			positionLineData.continuesWithWrappedLine,
			positionLineData.isBasicASCII,
			positionLineData.containsRTL,
			positionLineData.minColumn - 1,
			positionLineData.tokens,
			lineDecorations,
			positionLineData.tabSize,
			positionLineData.startVisibleColumn,
			fontInfo.spaceWidth,
			fontInfo.middotWidth,
			fontInfo.wsmiddotWidth,
			stopRenderingLineAfter,
			renderWhitespace,
			renderControlCharacters,
			useFontLigatures,
			null,
			null,
			0,
			true
		);
		const htmlBuilder = new StringBuilder(10000);
		const renderOutput = renderViewLine(renderLineInput, htmlBuilder);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): renderLineInput → ${renderLineInput}`);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): htmlBuilder → ${htmlBuilder}`);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): renderOutput → ${renderOutput}`);
		const html = htmlBuilder.build();
		const trustedhtml = ttPolicy?.createHTML(html) ?? html;
		const lineHeight = viewModel.viewLayout.getLineHeightForLineNumber(viewLineNumber) + 'px';
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): html → ${html}`);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): trustedhtml → ${trustedhtml}`);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): lineHeight → ${lineHeight}`);
		const domNode = document.createElement('div');
		domNode.innerHTML = trustedhtml as string;
		domNode.style.lineHeight = lineHeight;
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): domNode → ${domNode}`);
		consoleObservableLogger.debug(`_renderLine(viewLineNumber=${viewLineNumber}): domNode.innerHTML → ${domNode.innerHTML}`);
		domNode.style.height = lineHeight;
		domNode.setAttribute(LINE_NUMBER_ATTRIBUTE, viewLineNumber.toString());
		return new RichRenderedScreenReaderLine(domNode, renderOutput.characterMapping);
	}

	private _setSelectionOnScreenReaderContent(context: ViewContext, renderedLines: Map<number, RichRenderedScreenReaderLine>, viewSelection: Selection): void {
		const activeDocument = getActiveWindow().document;
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): activeDocument → ${activeDocument}`);
		const activeDocumentSelection = activeDocument.getSelection();
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): activeDocumentSelection → ${activeDocumentSelection}`);
		if (!activeDocumentSelection) {
			consoleObservableLogger.debug(`>>> Entering _setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection})`);
			consoleObservableLogger.debug(`<<< Exiting _setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection})`);
			return;
		}
		const startLineNumber = viewSelection.startLineNumber;
		const endLineNumber = viewSelection.endLineNumber;
		const startRenderedLine = renderedLines.get(startLineNumber);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): startRenderedLine → ${startRenderedLine}`);
		const endRenderedLine = renderedLines.get(endLineNumber);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): endRenderedLine → ${endRenderedLine}`);
		if (!startRenderedLine || !endRenderedLine) {
			return;
		}
		const viewModel = context.viewModel;
		const model = viewModel.model;
		const coordinatesConverter = viewModel.coordinatesConverter;
		const startRange = new Range(startLineNumber, 1, startLineNumber, viewSelection.selectionStartColumn);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): startRange → ${startRange}`);
		const modelStartRange = coordinatesConverter.convertViewRangeToModelRange(startRange);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): modelStartRange → ${modelStartRange}`);
		const characterCountForStart = model.getCharacterCountInRange(modelStartRange);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): characterCountForStart → ${characterCountForStart}`);
		const endRange = new Range(endLineNumber, 1, endLineNumber, viewSelection.positionColumn);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): endRange → ${endRange}`);
		const modelEndRange = coordinatesConverter.convertViewRangeToModelRange(endRange);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): modelEndRange → ${modelEndRange}`);
		const characterCountForEnd = model.getCharacterCountInRange(modelEndRange);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): characterCountForEnd → ${characterCountForEnd}`);
		const startDomPosition = startRenderedLine.characterMapping.getDomPosition(characterCountForStart);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): startDomPosition → ${startDomPosition}`);
		const endDomPosition = endRenderedLine.characterMapping.getDomPosition(characterCountForEnd);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): endDomPosition → ${endDomPosition}`);
		const startDomNode = startRenderedLine.domNode.firstChild!;
		const endDomNode = endRenderedLine.domNode.firstChild!;
		const startChildren = startDomNode.childNodes;
		const endChildren = endDomNode.childNodes;
		const startNode = startChildren.item(startDomPosition.partIndex);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): startNode → ${startNode}`);
		const endNode = endChildren.item(endDomPosition.partIndex);
		consoleObservableLogger.debug(`_setSelectionOnScreenReaderContent(context=${context},renderedLines=${renderedLines},viewSelection=${viewSelection}): endNode → ${endNode}`);
		if (!startNode.firstChild || !endNode.firstChild) {
			return;
		}
		this._setIgnoreSelectionChangeTime('setRange');
		activeDocumentSelection.setBaseAndExtent(
			startNode.firstChild,
			viewSelection.startColumn === 1 ? 0 : startDomPosition.charIndex + 1,
			endNode.firstChild,
			viewSelection.endColumn === 1 ? 0 : endDomPosition.charIndex + 1
		);
	}

	private _getScreenReaderContentLineIntervals(primarySelection: Selection): RichScreenReaderState {
		consoleObservableLogger.debug(`>>> Entering _getScreenReaderContentLineIntervals(primarySelection=${primarySelection})`);
		consoleObservableLogger.debug(`<<< Exiting _getScreenReaderContentLineIntervals(primarySelection=${primarySelection})`);
		return this._strategy.fromEditorSelection(this._context.viewModel, primarySelection, this._accessibilityPageSize);
	}

	private _getEditorSelectionFromDomRange(): Selection | undefined {
		if (!this._renderedLines) {
			consoleObservableLogger.debug('>>> Entering _getEditorSelectionFromDomRange()');
			consoleObservableLogger.debug('<<< Exiting _getEditorSelectionFromDomRange()');
			return;
		}
		const selection = getActiveWindow().document.getSelection();
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): selection → ${selection}`);
		if (!selection) {
			return;
		}
		const rangeCount = selection.rangeCount;
		if (rangeCount === 0) {
			return;
		}
		const range = selection.getRangeAt(0);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): range → ${range}`);
		const startContainer = range.startContainer;
		const endContainer = range.endContainer;
		const startSpanElement = startContainer.parentElement;
		const endSpanElement = endContainer.parentElement;
		if (!startSpanElement || !isHTMLElement(startSpanElement) || !endSpanElement || !isHTMLElement(endSpanElement)) {
			return;
		}
		const startLineDomNode = startSpanElement.parentElement?.parentElement;
		const endLineDomNode = endSpanElement.parentElement?.parentElement;
		if (!startLineDomNode || !endLineDomNode) {
			return;
		}
		const startLineNumberAttribute = startLineDomNode.getAttribute(LINE_NUMBER_ATTRIBUTE);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): startLineNumberAttribute → ${startLineNumberAttribute}`);
		const endLineNumberAttribute = endLineDomNode.getAttribute(LINE_NUMBER_ATTRIBUTE);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): endLineNumberAttribute → ${endLineNumberAttribute}`);
		if (!startLineNumberAttribute || !endLineNumberAttribute) {
			return;
		}
		const startLineNumber = parseInt(startLineNumberAttribute);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): startLineNumber → ${startLineNumber}`);
		const endLineNumber = parseInt(endLineNumberAttribute);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): endLineNumber → ${endLineNumber}`);
		const startMapping = this._renderedLines.get(startLineNumber)?.characterMapping;
		const endMapping = this._renderedLines.get(endLineNumber)?.characterMapping;
		if (!startMapping || !endMapping) {
			return;
		}
		const startColumn = getColumnOfNodeOffset(startMapping, startSpanElement, range.startOffset);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): startColumn → ${startColumn}`);
		const endColumn = getColumnOfNodeOffset(endMapping, endSpanElement, range.endOffset);
		consoleObservableLogger.debug(`_getEditorSelectionFromDomRange(): endColumn → ${endColumn}`);
		if (selection.direction === 'forward') {
			return new Selection(
				startLineNumber,
				startColumn,
				endLineNumber,
				endColumn
			);
		} else {
			return new Selection(
				endLineNumber,
				endColumn,
				startLineNumber,
				startColumn
			);
		}
	}
}

class RichRenderedScreenReaderLine {
	constructor(
		public readonly domNode: HTMLDivElement,
		public readonly characterMapping: CharacterMapping
	) { }
}

class LineInterval {
	constructor(
		public readonly startLine: number,
		public readonly endLine: number
	) { }
}

class RichScreenReaderState {

	public readonly value: string;

	constructor(model: ISimpleModel, public readonly intervals: LineInterval[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},LineInterval=${LineInterval})`);
		let value = '';
		for (const interval of intervals) {
			for (let lineNumber = interval.startLine; lineNumber <= interval.endLine; lineNumber++) {
				value += model.getLineContent(lineNumber) + '\n';
			}
		}
		this.value = value;
		consoleObservableLogger.debug(`constructor(model=${model},LineInterval=${LineInterval}): this.value → ${this.value}`);
	}

	equals(other: RichScreenReaderState): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.value === other.value;
	}

	static get NULL(): RichScreenReaderState {
		const nullModel: ISimpleModel = {
			getLineContent: () => '',
			getLineCount: () => 1,
			getLineMaxColumn: () => 1,
			getValueInRange: () => '',
			getValueLengthInRange: () => 0,
			modifyPosition: (position, offset) => position
		};
		return new RichScreenReaderState(nullModel, []);
	}
}

class RichPagedScreenReaderStrategy implements IPagedScreenReaderStrategy<RichScreenReaderState> {

	constructor() { }

	private _getPageOfLine(lineNumber: number, linesPerPage: number): number {
		consoleObservableLogger.debug(`>>> Entering _getPageOfLine(lineNumber=${lineNumber},linesPerPage=${linesPerPage})`);
		consoleObservableLogger.debug(`<<< Exiting _getPageOfLine(lineNumber=${lineNumber},linesPerPage=${linesPerPage})`);
		return Math.floor((lineNumber - 1) / linesPerPage);
	}

	private _getRangeForPage(context: ISimpleModel, page: number, linesPerPage: number): LineInterval {
		consoleObservableLogger.debug(`>>> Entering _getRangeForPage(context=${context},page=${page},linesPerPage=${linesPerPage})`);
		const offset = page * linesPerPage;
		const startLineNumber = offset + 1;
		const endLineNumber = Math.min(offset + linesPerPage, context.getLineCount());
		consoleObservableLogger.debug(`_getRangeForPage(context=${context},page=${page},linesPerPage=${linesPerPage}): endLineNumber → ${endLineNumber}`);
		consoleObservableLogger.debug(`<<< Exiting _getRangeForPage(context=${context},page=${page},linesPerPage=${linesPerPage})`);
		return new LineInterval(startLineNumber, endLineNumber);
	}

	public fromEditorSelection(context: ISimpleModel, viewSelection: Selection, linesPerPage: number): RichScreenReaderState {
		const selectionStartPage = this._getPageOfLine(viewSelection.startLineNumber, linesPerPage);
		consoleObservableLogger.debug(`fromEditorSelection(context=${context},viewSelection=${viewSelection},linesPerPage=${linesPerPage}): selectionStartPage → ${selectionStartPage}`);
		const selectionStartPageRange = this._getRangeForPage(context, selectionStartPage, linesPerPage);
		consoleObservableLogger.debug(`fromEditorSelection(context=${context},viewSelection=${viewSelection},linesPerPage=${linesPerPage}): selectionStartPageRange → ${selectionStartPageRange}`);
		const selectionEndPage = this._getPageOfLine(viewSelection.endLineNumber, linesPerPage);
		consoleObservableLogger.debug(`fromEditorSelection(context=${context},viewSelection=${viewSelection},linesPerPage=${linesPerPage}): selectionEndPage → ${selectionEndPage}`);
		const selectionEndPageRange = this._getRangeForPage(context, selectionEndPage, linesPerPage);
		consoleObservableLogger.debug(`fromEditorSelection(context=${context},viewSelection=${viewSelection},linesPerPage=${linesPerPage}): selectionEndPageRange → ${selectionEndPageRange}`);
		const lineIntervals: LineInterval[] = [{ startLine: selectionStartPageRange.startLine, endLine: selectionStartPageRange.endLine }];
		if (selectionStartPage + 1 < selectionEndPage) {
			consoleObservableLogger.debug(`>>> Entering fromEditorSelection(context=${context},viewSelection=${viewSelection},linesPerPage=${linesPerPage})`);
			consoleObservableLogger.debug(`<<< Exiting fromEditorSelection(context=${context},viewSelection=${viewSelection},linesPerPage=${linesPerPage})`);
			lineIntervals.push({ startLine: selectionEndPageRange.startLine, endLine: selectionEndPageRange.endLine });
		}
		return new RichScreenReaderState(context, lineIntervals);
	}
}
