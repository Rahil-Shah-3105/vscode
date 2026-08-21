/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { ArrayQueue } from '../../../../base/common/arrays.js';
import './glyphMargin.css';
import { IGlyphMarginWidget, IGlyphMarginWidgetPosition } from '../../editorBrowser.js';
import { DynamicViewOverlay } from '../../view/dynamicViewOverlay.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewPart } from '../../view/viewPart.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { GlyphMarginLane } from '../../../common/model.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ViewContext } from '../../../common/viewModel/viewContext.js';

/**
 * Represents a decoration that should be shown along the lines from `startLineNumber` to `endLineNumber`.
 * This can end up producing multiple `LineDecorationToRender`.
 */
export class DecorationToRender {
	public readonly _decorationToRenderBrand: void = undefined;

	public readonly zIndex: number;

	constructor(
		public readonly startLineNumber: number,
		public readonly endLineNumber: number,
		public readonly className: string,
		public readonly tooltip: string | null,
		zIndex: number | undefined,
	) {
		consoleObservableLogger.debug(`constructor(context=${context}): this._glyphMarginWidth → ${this._glyphMarginWidth}`);
		this.zIndex = zIndex ?? 0;
	}
}

/**
 * A decoration that should be shown along a line.
 */
export class LineDecorationToRender {
	constructor(
		public readonly className: string,
		public readonly zIndex: number,
		public readonly tooltip: string | null,
	) { }
}

/**
 * Decorations to render on a visible line.
 */
export class VisibleLineDecorationsToRender {

	private readonly decorations: LineDecorationToRender[] = [];

	public add(decoration: LineDecorationToRender) {
		consoleObservableLogger.debug(`>>> Entering add(decoration=${decoration})`);
		this.decorations.push(decoration);
		consoleObservableLogger.debug(`<<< Exiting add(decoration=${decoration})`);
	}

	public getDecorations(): LineDecorationToRender[] {
		consoleObservableLogger.debug('>>> Entering getDecorations()');
		consoleObservableLogger.debug('<<< Exiting getDecorations()');
		return this.decorations;
	}
}

export abstract class DedupOverlay extends DynamicViewOverlay {

	/**
	 * Returns an array with an element for each visible line number.
	 */
	protected _render(visibleStartLineNumber: number, visibleEndLineNumber: number, decorations: DecorationToRender[]): VisibleLineDecorationsToRender[] {

		const output: VisibleLineDecorationsToRender[] = [];
		for (let lineNumber = visibleStartLineNumber; lineNumber <= visibleEndLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering _render(visibleStartLineNumber=${visibleStartLineNumber},visibleEndLineNumber=${visibleEndLineNumber},decorations=${decorations})`);
			const lineIndex = lineNumber - visibleStartLineNumber;
			consoleObservableLogger.debug(`<<< Exiting _render(visibleStartLineNumber=${visibleStartLineNumber},visibleEndLineNumber=${visibleEndLineNumber},decorations=${decorations})`);
			output[lineIndex] = new VisibleLineDecorationsToRender();
		}

		if (decorations.length === 0) {
			return output;
		}

		// Sort decorations by className, then by startLineNumber and then by endLineNumber
		decorations.sort((a, b) => {
			if (a.className === b.className) {
				if (a.startLineNumber === b.startLineNumber) {
					return a.endLineNumber - b.endLineNumber;
				}
				return a.startLineNumber - b.startLineNumber;
			}
			return (a.className < b.className ? -1 : 1);
		});

		let prevClassName: string | null = null;
		let prevEndLineIndex = 0;
		for (const d of decorations) {
			const className = d.className;
			const zIndex = d.zIndex;
			let startLineIndex = Math.max(d.startLineNumber, visibleStartLineNumber) - visibleStartLineNumber;
			const endLineIndex = Math.min(d.endLineNumber, visibleEndLineNumber) - visibleStartLineNumber;

			if (prevClassName === className) {
				// Here we avoid rendering the same className multiple times on the same line
				startLineIndex = Math.max(prevEndLineIndex + 1, startLineIndex);
				prevEndLineIndex = Math.max(prevEndLineIndex, endLineIndex);
			} else {
				prevClassName = className;
				prevEndLineIndex = endLineIndex;
			}

			for (let lineIndex = startLineIndex; lineIndex <= prevEndLineIndex; lineIndex++) {
				output[lineIndex].add(new LineDecorationToRender(className, zIndex, d.tooltip));
			}
		}

		consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
		return output;
	}
}

export class GlyphMarginWidgets extends ViewPart {

	public domNode: FastDomNode<HTMLElement>;

	private _lineHeight: number;
	private _glyphMargin: boolean;
	private _glyphMarginLeft: number;
	private _glyphMarginWidth: number;
	private _glyphMarginDecorationLaneCount: number;

	private _managedDomNodes: FastDomNode<HTMLElement>[];
	private _decorationGlyphsToRender: DecorationBasedGlyph[];

	private _widgets: { [key: string]: IWidgetData } = {};

	constructor(context: ViewContext) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._context = context;

		consoleObservableLogger.debug(`constructor(context=${context}): this._context → ${this._context}`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context}): layoutInfo → ${layoutInfo}`);

		this.domNode = createFastDomNode(document.createElement('div'));
		this.domNode.setClassName('glyph-margin-widgets');
		this.domNode.setPosition('absolute');
		this.domNode.setTop(0);

		this._lineHeight = options.get(EditorOption.lineHeight);
		this._glyphMargin = options.get(EditorOption.glyphMargin);
		this._glyphMarginLeft = layoutInfo.glyphMarginLeft;
		this._glyphMarginWidth = layoutInfo.glyphMarginWidth;
		this._glyphMarginDecorationLaneCount = layoutInfo.glyphMarginDecorationLaneCount;
		this._managedDomNodes = [];
		consoleObservableLogger.debug(`constructor(context=${context}): this._glyphMarginLeft → ${this._glyphMarginLeft}`);
		consoleObservableLogger.debug(`constructor(context=${context}): this._decorationGlyphsToRender → ${this._decorationGlyphsToRender}`);
		this._decorationGlyphsToRender = [];
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._managedDomNodes = [];
		this._decorationGlyphsToRender = [];
		this._widgets = {};
		super.dispose();
		consoleObservableLogger.debug(`dispose(): this._decorationGlyphsToRender → ${this._decorationGlyphsToRender}`);
	}

	public getWidgets(): IWidgetData[] {
		consoleObservableLogger.debug('>>> Entering getWidgets()');
		consoleObservableLogger.debug('<<< Exiting getWidgets()');
		return Object.values(this._widgets);
	}

	// --- begin event handlers
	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): layoutInfo → ${layoutInfo}`);

		this._lineHeight = options.get(EditorOption.lineHeight);
		this._glyphMargin = options.get(EditorOption.glyphMargin);
		this._glyphMarginLeft = layoutInfo.glyphMarginLeft;
		this._glyphMarginWidth = layoutInfo.glyphMarginWidth;
		this._glyphMarginDecorationLaneCount = layoutInfo.glyphMarginDecorationLaneCount;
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

	// --- begin widget management

	public addWidget(widget: IGlyphMarginWidget): void {
		consoleObservableLogger.debug(`>>> Entering addWidget(widget=${widget})`);
		const domNode = createFastDomNode(widget.getDomNode());
		consoleObservableLogger.debug(`addWidget(widget=${widget}): domNode → ${domNode}`);

		this._widgets[widget.getId()] = {
			widget: widget,
			preference: widget.getPosition(),
			domNode: domNode,
			renderInfo: null
		};

		domNode.setPosition('absolute');
		domNode.setDisplay('none');
		domNode.setAttribute('widgetId', widget.getId());
		this.domNode.appendChild(domNode);

		this.setShouldRender();
		consoleObservableLogger.debug(`<<< Exiting addWidget(widget=${widget})`);
	}

	public setWidgetPosition(widget: IGlyphMarginWidget, preference: IGlyphMarginWidgetPosition): boolean {
		const myWidget = this._widgets[widget.getId()];
		consoleObservableLogger.debug(`setWidgetPosition(widget=${widget},preference=${preference}): myWidget → ${myWidget}`);
		if (myWidget.preference.lane === preference.lane
			&& myWidget.preference.zIndex === preference.zIndex
			&& Range.equalsRange(myWidget.preference.range, preference.range)) {
			consoleObservableLogger.debug(`>>> Entering setWidgetPosition(widget=${widget},preference=${preference})`);
			consoleObservableLogger.debug(`<<< Exiting setWidgetPosition(widget=${widget},preference=${preference})`);
			return false;
		}

		myWidget.preference = preference;
		this.setShouldRender();

		return true;
	}

	public removeWidget(widget: IGlyphMarginWidget): void {
		const widgetId = widget.getId();
		consoleObservableLogger.debug(`removeWidget(widget=${widget}): widgetId → ${widgetId}`);
		if (this._widgets[widgetId]) {
			consoleObservableLogger.debug(`>>> Entering removeWidget(widget=${widget})`);
			const widgetData = this._widgets[widgetId];
			const domNode = widgetData.domNode.domNode;
			delete this._widgets[widgetId];

			domNode.remove();
			this.setShouldRender();
			consoleObservableLogger.debug(`<<< Exiting removeWidget(widget=${widget})`);
		}
	}

	// --- end widget management

	private _collectDecorationBasedGlyphRenderRequest(ctx: RenderingContext, requests: GlyphRenderRequest[]): void {
		const visibleStartLineNumber = ctx.visibleRange.startLineNumber;
		const visibleEndLineNumber = ctx.visibleRange.endLineNumber;
		const decorations = ctx.getDecorationsInViewport();
		consoleObservableLogger.debug(`_collectDecorationBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): decorations → ${decorations}`);

		for (const d of decorations) {
			consoleObservableLogger.debug(`>>> Entering _collectDecorationBasedGlyphRenderRequest(ctx=${ctx},requests=${requests})`);
			const glyphMarginClassName = d.options.glyphMarginClassName;
			if (!glyphMarginClassName) {
				continue;
			}

			const startLineNumber = Math.max(d.range.startLineNumber, visibleStartLineNumber);
			consoleObservableLogger.debug(`_collectDecorationBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): startLineNumber → ${startLineNumber}`);
			const endLineNumber = Math.min(d.range.endLineNumber, visibleEndLineNumber);
			consoleObservableLogger.debug(`_collectDecorationBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): endLineNumber → ${endLineNumber}`);
			const lane = d.options.glyphMargin?.position ?? GlyphMarginLane.Center;
			const zIndex = d.options.zIndex ?? 0;

			for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
				const modelPosition = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(lineNumber, 0));
				consoleObservableLogger.debug(`_collectDecorationBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): modelPosition → ${modelPosition}`);
				const laneIndex = this._context.viewModel.glyphLanes.getLanesAtLine(modelPosition.lineNumber).indexOf(lane);
				requests.push(new DecorationBasedGlyphRenderRequest(lineNumber, laneIndex, zIndex, glyphMarginClassName));
				consoleObservableLogger.debug(`_collectDecorationBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): laneIndex → ${laneIndex}`);
			}
		}
	}

	private _collectWidgetBasedGlyphRenderRequest(ctx: RenderingContext, requests: GlyphRenderRequest[]): void {
		const visibleStartLineNumber = ctx.visibleRange.startLineNumber;
		const visibleEndLineNumber = ctx.visibleRange.endLineNumber;

		for (const widget of Object.values(this._widgets)) {
			consoleObservableLogger.debug(`>>> Entering _collectWidgetBasedGlyphRenderRequest(ctx=${ctx},requests=${requests})`);
			const range = widget.preference.range;
			const { startLineNumber, endLineNumber } = this._context.viewModel.coordinatesConverter.convertModelRangeToViewRange(Range.lift(range));
			if (!startLineNumber || !endLineNumber || endLineNumber < visibleStartLineNumber || startLineNumber > visibleEndLineNumber) {
				// The widget is not in the viewport
				continue;
			}

			// The widget is in the viewport, find a good line for it
			const widgetLineNumber = Math.max(startLineNumber, visibleStartLineNumber);
			consoleObservableLogger.debug(`_collectWidgetBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): widgetLineNumber → ${widgetLineNumber}`);
			const modelPosition = this._context.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(widgetLineNumber, 0));
			consoleObservableLogger.debug(`_collectWidgetBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): modelPosition → ${modelPosition}`);
			const laneIndex = this._context.viewModel.glyphLanes.getLanesAtLine(modelPosition.lineNumber).indexOf(widget.preference.lane);
			requests.push(new WidgetBasedGlyphRenderRequest(widgetLineNumber, laneIndex, widget.preference.zIndex, widget));
			consoleObservableLogger.debug(`_collectWidgetBasedGlyphRenderRequest(ctx=${ctx},requests=${requests}): laneIndex → ${laneIndex}`);
		}
	}

	private _collectSortedGlyphRenderRequests(ctx: RenderingContext): GlyphRenderRequest[] {

		const requests: GlyphRenderRequest[] = [];

		this._collectDecorationBasedGlyphRenderRequest(ctx, requests);
		this._collectWidgetBasedGlyphRenderRequest(ctx, requests);

		// sort requests by lineNumber ASC, lane  ASC, zIndex DESC, type DESC (widgets first), className ASC
		// don't change this sort unless you understand `prepareRender` below.
		requests.sort((a, b) => {
			consoleObservableLogger.debug(`>>> Entering _collectSortedGlyphRenderRequests(ctx=${ctx})`);
			if (a.lineNumber === b.lineNumber) {
				if (a.laneIndex === b.laneIndex) {
					if (a.zIndex === b.zIndex) {
						if (b.type === a.type) {
							if (a.type === GlyphRenderRequestType.Decoration && b.type === GlyphRenderRequestType.Decoration) {
								return (a.className < b.className ? -1 : 1);
							}
							return 0;
						}
						return b.type - a.type;
					}
					return b.zIndex - a.zIndex;
				}
				return a.laneIndex - b.laneIndex;
			consoleObservableLogger.debug(`<<< Exiting _collectSortedGlyphRenderRequests(ctx=${ctx})`);
			}
			return a.lineNumber - b.lineNumber;
		});

		return requests;
	}

	/**
	 * Will store render information in each widget's renderInfo and in `_decorationGlyphsToRender`.
	 */
	public prepareRender(ctx: RenderingContext): void {
		if (!this._glyphMargin) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
			this._decorationGlyphsToRender = [];
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): this._decorationGlyphsToRender → ${this._decorationGlyphsToRender}`);
			return;
		}

		for (const widget of Object.values(this._widgets)) {
			widget.renderInfo = null;
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): widget.renderInfo → ${widget.renderInfo}`);
		}

		const requests = new ArrayQueue<GlyphRenderRequest>(this._collectSortedGlyphRenderRequests(ctx));
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): requests → ${requests}`);
		const decorationGlyphsToRender: DecorationBasedGlyph[] = [];
		while (requests.length > 0) {
			const first = requests.peek();
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): first → ${first}`);
			if (!first) {
				// not possible
				break;
			}

			// Requests are sorted by lineNumber and lane, so we read all requests for this particular location
			const requestsAtLocation = requests.takeWhile((el) => el.lineNumber === first.lineNumber && el.laneIndex === first.laneIndex);
			consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): requestsAtLocation → ${requestsAtLocation}`);
			if (!requestsAtLocation || requestsAtLocation.length === 0) {
				// not possible
				break;
			}

			const winner = requestsAtLocation[0];
			if (winner.type === GlyphRenderRequestType.Decoration) {
				// combine all decorations with the same z-index

				const classNames: string[] = [];
				// requests are sorted by zIndex, type, and className so we can dedup className by looking at the previous one
				for (const request of requestsAtLocation) {
					if (request.zIndex !== winner.zIndex || request.type !== winner.type) {
						break;
					}
					if (classNames.length === 0 || classNames[classNames.length - 1] !== request.className) {
						classNames.push(request.className);
					}
				}

				decorationGlyphsToRender.push(winner.accept(classNames.join(' '))); // TODO@joyceerhl Implement overflow for remaining decorations
			} else {
				// widgets cannot be combined
				winner.widget.renderInfo = {
					lineNumber: winner.lineNumber,
					laneIndex: winner.laneIndex,
				};
			}
		}
		this._decorationGlyphsToRender = decorationGlyphsToRender;
	}

	public render(ctx: RestrictedRenderingContext): void {
		if (!this._glyphMargin) {
			for (const widget of Object.values(this._widgets)) {
				widget.domNode.setDisplay('none');
			}
			while (this._managedDomNodes.length > 0) {
				const domNode = this._managedDomNodes.pop();
				domNode?.domNode.remove();
			}
			return;
		}

		const width = (Math.round(this._glyphMarginWidth / this._glyphMarginDecorationLaneCount));

		// Render widgets
		for (const widget of Object.values(this._widgets)) {
			if (!widget.renderInfo) {
				// this widget is not visible
				widget.domNode.setDisplay('none');
			} else {
				const top = ctx.viewportData.relativeVerticalOffset[widget.renderInfo.lineNumber - ctx.viewportData.startLineNumber];
				const left = this._glyphMarginLeft + widget.renderInfo.laneIndex * this._lineHeight;

				widget.domNode.setDisplay('block');
				widget.domNode.setTop(top);
				widget.domNode.setLeft(left);
				widget.domNode.setWidth(width);
				widget.domNode.setHeight(this._lineHeight);
			}
		}

		// Render decorations, reusing previous dom nodes as possible
		for (let i = 0; i < this._decorationGlyphsToRender.length; i++) {
			const dec = this._decorationGlyphsToRender[i];
			const decLineNumber = dec.lineNumber;
			const top = ctx.viewportData.relativeVerticalOffset[decLineNumber - ctx.viewportData.startLineNumber];
			const left = this._glyphMarginLeft + dec.laneIndex * this._lineHeight;

			let domNode: FastDomNode<HTMLElement>;
			if (i < this._managedDomNodes.length) {
				domNode = this._managedDomNodes[i];
			} else {
				domNode = createFastDomNode(document.createElement('div'));
				this._managedDomNodes.push(domNode);
				this.domNode.appendChild(domNode);
			}
			const lineHeight = this._context.viewLayout.getLineHeightForLineNumber(decLineNumber);

			domNode.setClassName(`cgmr codicon ` + dec.combinedClassName);
			domNode.setPosition(`absolute`);
			domNode.setTop(top);
			domNode.setLeft(left);
			domNode.setWidth(width);
			domNode.setHeight(lineHeight);
		}

		// remove extra dom nodes
		while (this._managedDomNodes.length > this._decorationGlyphsToRender.length) {
			const domNode = this._managedDomNodes.pop();
			domNode?.domNode.remove();
		}
	}
}

export interface IWidgetData {
	widget: IGlyphMarginWidget;
	preference: IGlyphMarginWidgetPosition;
	domNode: FastDomNode<HTMLElement>;
	/**
	 * it will contain the location where to render the widget
	 * or null if the widget is not visible
	 */
	renderInfo: IRenderInfo | null;
}

export interface IRenderInfo {
	lineNumber: number;
	laneIndex: number;
}

const enum GlyphRenderRequestType {
	Decoration = 0,
	Widget = 1
}

/**
 * A request to render a decoration in the glyph margin at a certain location.
 */
class DecorationBasedGlyphRenderRequest {
	public readonly type = GlyphRenderRequestType.Decoration;

	constructor(
		public readonly lineNumber: number,
		public readonly laneIndex: number,
		public readonly zIndex: number,
		public readonly className: string,
	) { }

	accept(combinedClassName: string): DecorationBasedGlyph {
		return new DecorationBasedGlyph(this.lineNumber, this.laneIndex, combinedClassName);
	}
}

/**
 * A request to render a widget in the glyph margin at a certain location.
 */
class WidgetBasedGlyphRenderRequest {
	public readonly type = GlyphRenderRequestType.Widget;

	constructor(
		public readonly lineNumber: number,
		public readonly laneIndex: number,
		public readonly zIndex: number,
		public readonly widget: IWidgetData,
	) { }
}

type GlyphRenderRequest = DecorationBasedGlyphRenderRequest | WidgetBasedGlyphRenderRequest;

class DecorationBasedGlyph {
	constructor(
		public readonly lineNumber: number,
		public readonly laneIndex: number,
		public readonly combinedClassName: string
	) { }
}
