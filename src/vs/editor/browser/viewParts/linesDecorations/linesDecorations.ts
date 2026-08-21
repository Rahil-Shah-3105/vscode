/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './linesDecorations.css';
import { DecorationToRender, DedupOverlay } from '../glyphMargin/glyphMargin.js';
import { RenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { EditorOption } from '../../../common/config/editorOptions.js';


export class LinesDecorationsOverlay extends DedupOverlay {

	private readonly _context: ViewContext;

	private _decorationsLeft: number;
	private _decorationsWidth: number;
	private _renderResult: string[] | null;

	constructor(context: ViewContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._context = context;
		const options = this._context.configuration.options;
		consoleObservableLogger.debug(`constructor(context=${context}): this._context → ${this._context}`);
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context}): layoutInfo → ${layoutInfo}`);
		this._decorationsLeft = layoutInfo.decorationsLeft;
		this._decorationsWidth = layoutInfo.decorationsWidth;
		this._renderResult = null;
		consoleObservableLogger.debug(`constructor(context=${context}): this._decorationsLeft → ${this._decorationsLeft}`);
		this._context.addEventHandler(this);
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
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): layoutInfo → ${layoutInfo}`);
		this._decorationsLeft = layoutInfo.decorationsLeft;
		this._decorationsWidth = layoutInfo.decorationsWidth;
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return true;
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

	protected _getDecorations(ctx: RenderingContext): DecorationToRender[] {
		const decorations = ctx.getDecorationsInViewport();
		consoleObservableLogger.debug(`_getDecorations(ctx=${ctx}): decorations → ${decorations}`);
		const r: DecorationToRender[] = [];
		let rLen = 0;
		for (let i = 0, len = decorations.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _getDecorations(ctx=${ctx})`);
			const d = decorations[i];
			const linesDecorationsClassName = d.options.linesDecorationsClassName;
			const zIndex = d.options.zIndex;
			if (linesDecorationsClassName) {
				r[rLen++] = new DecorationToRender(d.range.startLineNumber, d.range.endLineNumber, linesDecorationsClassName, d.options.linesDecorationsTooltip ?? null, zIndex);
			}
			const firstLineDecorationClassName = d.options.firstLineDecorationClassName;
			if (firstLineDecorationClassName) {
				r[rLen++] = new DecorationToRender(d.range.startLineNumber, d.range.startLineNumber, firstLineDecorationClassName, d.options.linesDecorationsTooltip ?? null, zIndex);
			consoleObservableLogger.debug(`<<< Exiting _getDecorations(ctx=${ctx})`);
			}
		}
		return r;
	}

	public prepareRender(ctx: RenderingContext): void {
		const visibleStartLineNumber = ctx.visibleRange.startLineNumber;
		const visibleEndLineNumber = ctx.visibleRange.endLineNumber;
		const toRender = this._render(visibleStartLineNumber, visibleEndLineNumber, this._getDecorations(ctx));
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): toRender → ${toRender}`);

		const left = this._decorationsLeft.toString();
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): left → ${left}`);
		const width = this._decorationsWidth.toString();
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): width → ${width}`);
		const common = '" style="left:' + left + 'px;width:' + width + 'px;"></div>';
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): common → ${common}`);

		const output: string[] = [];
		for (let lineNumber = visibleStartLineNumber; lineNumber <= visibleEndLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			const lineIndex = lineNumber - visibleStartLineNumber;
			const decorations = toRender[lineIndex].getDecorations();
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): decorations → ${decorations}`);
			let lineOutput = '';
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): lineOutput → ${lineOutput}`);
			for (const decoration of decorations) {
				let addition = '<div class="cldr ' + decoration.className;
				if (decoration.tooltip !== null) {
					addition += '" title="' + decoration.tooltip; // The tooltip is already escaped.
				}
				addition += common;
				lineOutput += addition;
			}
			output[lineIndex] = lineOutput;
		}

		this._renderResult = output;
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): this._renderResult → ${this._renderResult}`);
	}

	public render(startLineNumber: number, lineNumber: number): string {
		if (!this._renderResult) {
			consoleObservableLogger.debug(`>>> Entering render(startLineNumber=${startLineNumber},lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting render(startLineNumber=${startLineNumber},lineNumber=${lineNumber})`);
			return '';
		}
		return this._renderResult[lineNumber - startLineNumber];
	}
}
