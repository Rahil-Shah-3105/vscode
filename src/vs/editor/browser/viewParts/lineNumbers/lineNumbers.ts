/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './lineNumbers.css';
import * as platform from '../../../../base/common/platform.js';
import { DynamicViewOverlay } from '../../view/dynamicViewOverlay.js';
import { RenderLineNumbersType, EditorOption } from '../../../common/config/editorOptions.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { RenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { registerThemingParticipant } from '../../../../platform/theme/common/themeService.js';
import { editorDimmedLineNumber, editorLineNumbers } from '../../../common/core/editorColorRegistry.js';

/**
 * Renders line numbers to the left of the main view lines content.
 */
export class LineNumbersOverlay extends DynamicViewOverlay {

	public static readonly CLASS_NAME = 'line-numbers';

	private readonly _context: ViewContext;

	private _lineHeight!: number;
	private _renderLineNumbers!: RenderLineNumbersType;
	private _renderCustomLineNumbers!: ((lineNumber: number) => string) | null;
	private _renderFinalNewline!: 'off' | 'on' | 'dimmed';
	private _lineNumbersLeft!: number;
	private _lineNumbersWidth!: number;
	private _lastCursorModelPosition: Position;
	private _renderResult: string[] | null;
	private _activeModelLineNumber: number;

	constructor(context: ViewContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._context = context;

		consoleObservableLogger.debug(`constructor(context=${context}): this._context → ${this._context}`);
		this._readConfig();

		this._lastCursorModelPosition = new Position(1, 1);
		this._renderResult = null;
		this._activeModelLineNumber = 1;
		this._context.addEventHandler(this);
		consoleObservableLogger.debug(`constructor(context=${context}): this._renderResult → ${this._renderResult}`);
	}

	private _readConfig(): void {
		consoleObservableLogger.debug('>>> Entering _readConfig()');
		const options = this._context.configuration.options;
		this._lineHeight = options.get(EditorOption.lineHeight);
		const lineNumbers = options.get(EditorOption.lineNumbers);
		this._renderLineNumbers = lineNumbers.renderType;
		consoleObservableLogger.debug(`_readConfig(): lineNumbers → ${lineNumbers}`);
		this._renderCustomLineNumbers = lineNumbers.renderFn;
		this._renderFinalNewline = options.get(EditorOption.renderFinalNewline);
		consoleObservableLogger.debug(`_readConfig(): this._renderLineNumbers → ${this._renderLineNumbers}`);
		const layoutInfo = options.get(EditorOption.layoutInfo);
		this._lineNumbersLeft = layoutInfo.lineNumbersLeft;
		consoleObservableLogger.debug(`_readConfig(): layoutInfo → ${layoutInfo}`);
		consoleObservableLogger.debug(`_readConfig(): this._lineNumbersWidth → ${this._lineNumbersWidth}`);
		this._lineNumbersWidth = layoutInfo.lineNumbersWidth;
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
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		this._readConfig();
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return true;
	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		const primaryViewPosition = e.selections[0].getPosition();
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): primaryViewPosition → ${primaryViewPosition}`);
		this._lastCursorModelPosition = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(primaryViewPosition);

		let shouldRender = false;
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): shouldRender → ${shouldRender}`);
		if (this._activeModelLineNumber !== this._lastCursorModelPosition.lineNumber) {
			consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
			this._activeModelLineNumber = this._lastCursorModelPosition.lineNumber;
			shouldRender = true;
			consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
			consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): this._activeModelLineNumber → ${this._activeModelLineNumber}`);
		}
		if (this._renderLineNumbers === RenderLineNumbersType.Relative || this._renderLineNumbers === RenderLineNumbersType.Interval) {
			shouldRender = true;
		}
		return shouldRender;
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
	public override onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
		return e.affectsLineNumber;
	}

	// --- end event handlers

	private _getLineRenderLineNumber(viewLineNumber: number): string {
		const modelPosition = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(viewLineNumber, 1));
		consoleObservableLogger.debug(`_getLineRenderLineNumber(viewLineNumber=${viewLineNumber}): modelPosition → ${modelPosition}`);
		if (modelPosition.column !== 1) {
			consoleObservableLogger.debug(`>>> Entering _getLineRenderLineNumber(viewLineNumber=${viewLineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting _getLineRenderLineNumber(viewLineNumber=${viewLineNumber})`);
			return '';
		}
		const modelLineNumber = modelPosition.lineNumber;

		if (this._renderCustomLineNumbers) {
			return this._renderCustomLineNumbers(modelLineNumber);
		}

		if (this._renderLineNumbers === RenderLineNumbersType.Relative) {
			const diff = Math.abs(this._lastCursorModelPosition.lineNumber - modelLineNumber);
			consoleObservableLogger.debug(`_getLineRenderLineNumber(viewLineNumber=${viewLineNumber}): diff → ${diff}`);
			if (diff === 0) {
				return '<span class="relative-current-line-number">' + modelLineNumber + '</span>';
			}
			return String(diff);
		}

		if (this._renderLineNumbers === RenderLineNumbersType.Interval) {
			if (this._lastCursorModelPosition.lineNumber === modelLineNumber) {
				return String(modelLineNumber);
			}
			if (modelLineNumber % 10 === 0) {
				return String(modelLineNumber);
			}
			const finalLineNumber = this._context.viewModel.getLineCount();
			consoleObservableLogger.debug(`_getLineRenderLineNumber(viewLineNumber=${viewLineNumber}): finalLineNumber → ${finalLineNumber}`);
			if (modelLineNumber === finalLineNumber) {
				return String(modelLineNumber);
			}
			return '';
		}

		return String(modelLineNumber);
	}

	public prepareRender(ctx: RenderingContext): void {
		if (this._renderLineNumbers === RenderLineNumbersType.Off) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
			this._renderResult = null;
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): this._renderResult → ${this._renderResult}`);
			return;
		}

		const lineHeightClassName = (platform.isLinux ? (this._lineHeight % 2 === 0 ? ' lh-even' : ' lh-odd') : '');
		const visibleStartLineNumber = ctx.visibleRange.startLineNumber;
		const visibleEndLineNumber = ctx.visibleRange.endLineNumber;

		const lineNoDecorations = this._context.viewModel.getDecorationsInViewport(ctx.visibleRange).filter(d => !!d.options.lineNumberClassName);
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): lineNoDecorations → ${lineNoDecorations}`);
		lineNoDecorations.sort((a, b) => Range.compareRangesUsingEnds(a.range, b.range));
		let decorationStartIndex = 0;

		const lineCount = this._context.viewModel.getLineCount();
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): lineCount → ${lineCount}`);
		const output: string[] = [];
		for (let lineNumber = visibleStartLineNumber; lineNumber <= visibleEndLineNumber; lineNumber++) {
			const lineIndex = lineNumber - visibleStartLineNumber;
			const modelLineNumber: number = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(lineNumber, 1)).lineNumber;

			let renderLineNumber = this._getLineRenderLineNumber(lineNumber);
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): renderLineNumber → ${renderLineNumber}`);
			let extraClassNames = '';

			// skip decorations whose end positions we've already passed
			while (decorationStartIndex < lineNoDecorations.length && lineNoDecorations[decorationStartIndex].range.endLineNumber < lineNumber) {
				decorationStartIndex++;
			}
			for (let i = decorationStartIndex; i < lineNoDecorations.length; i++) {
				const { range, options } = lineNoDecorations[i];
				if (range.startLineNumber <= lineNumber) {
					extraClassNames += ' ' + options.lineNumberClassName;
				}
			}

			if (!renderLineNumber && !extraClassNames) {
				output[lineIndex] = '';
				continue;
			}

			if (lineNumber === lineCount && this._context.viewModel.getLineLength(lineNumber) === 0) {
				// this is the last line
				if (this._renderFinalNewline === 'off') {
					renderLineNumber = '';
				}
				if (this._renderFinalNewline === 'dimmed') {
					extraClassNames += ' dimmed-line-number';
				}
			}
			if (modelLineNumber === this._activeModelLineNumber) {
				extraClassNames += ' active-line-number';
			}


			output[lineIndex] = (
				`<div class="${LineNumbersOverlay.CLASS_NAME}${lineHeightClassName}${extraClassNames}" style="left:${this._lineNumbersLeft}px;width:${this._lineNumbersWidth}px;">${renderLineNumber}</div>`
			);
		}

		this._renderResult = output;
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

registerThemingParticipant((theme, collector) => {
	const editorLineNumbersColor = theme.getColor(editorLineNumbers);
	const editorDimmedLineNumberColor = theme.getColor(editorDimmedLineNumber);
	if (editorDimmedLineNumberColor) {
		collector.addRule(`.monaco-editor .line-numbers.dimmed-line-number { color: ${editorDimmedLineNumberColor}; }`);
	} else if (editorLineNumbersColor) {
		collector.addRule(`.monaco-editor .line-numbers.dimmed-line-number { color: ${editorLineNumbersColor.transparent(0.4)}; }`);
	}
});
