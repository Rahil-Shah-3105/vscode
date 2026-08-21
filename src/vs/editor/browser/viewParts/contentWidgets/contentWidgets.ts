/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { ContentWidgetPositionPreference, IContentWidget, IContentWidgetRenderedCoordinate } from '../../editorBrowser.js';
import { PartFingerprint, PartFingerprints, ViewPart } from '../../view/viewPart.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ViewportData } from '../../../common/viewLayout/viewLinesViewportData.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { IDimension } from '../../../common/core/2d/dimension.js';
import { PositionAffinity } from '../../../common/model.js';
import { IPosition, Position } from '../../../common/core/position.js';
import { IViewModel } from '../../../common/viewModel.js';

/**
 * This view part is responsible for rendering the content widgets, which are
 * used for rendering elements that are associated to an editor position,
 * such as suggestions or the parameter hints.
 */
export class ViewContentWidgets extends ViewPart {

	private readonly _viewDomNode: FastDomNode<HTMLElement>;
	private _widgets: { [key: string]: Widget };

	public domNode: FastDomNode<HTMLElement>;
	public overflowingContentWidgetsDomNode: FastDomNode<HTMLElement>;

	constructor(context: ViewContext, viewDomNode: FastDomNode<HTMLElement>) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},viewDomNode=${viewDomNode})`);
		this._viewDomNode = viewDomNode;
		this._widgets = {};
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._viewDomNode → ${this._viewDomNode}`);

		this.domNode = createFastDomNode(document.createElement('div'));
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._widgets → ${this._widgets}`);
		PartFingerprints.write(this.domNode, PartFingerprint.ContentWidgets);
		this.domNode.setClassName('contentWidgets');
		this.domNode.setPosition('absolute');
		this.domNode.setTop(0);

		this.overflowingContentWidgetsDomNode = createFastDomNode(document.createElement('div'));
		PartFingerprints.write(this.overflowingContentWidgetsDomNode, PartFingerprint.OverflowingContentWidgets);
		this.overflowingContentWidgetsDomNode.setClassName('overflowingContentWidgets');
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._cachedDomNodeOffsetWidth → ${this._cachedDomNodeOffsetWidth}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual})`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._widgets = {};
		consoleObservableLogger.debug(`dispose(): this._widgets → ${this._widgets}`);
	}

	// --- begin event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const keys = Object.keys(this._widgets);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): keys → ${keys}`);
		for (const widgetId of keys) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			this._widgets[widgetId].onConfigurationChanged(e);
		}
		return true;
	}
	public override onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
		// true for inline decorations that can end up relayouting text
		consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
		return true;
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return true;
	}
	public override onLineMappingChanged(e: viewEvents.ViewLineMappingChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLineMappingChanged(e=${e})`);
		this._updateAnchorsViewPositions();
		consoleObservableLogger.debug(`<<< Exiting onLineMappingChanged(e=${e})`);
		return true;
	}
	public override onLinesChanged(e: viewEvents.ViewLinesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesChanged(e=${e})`);
		this._updateAnchorsViewPositions();
		consoleObservableLogger.debug(`<<< Exiting onLinesChanged(e=${e})`);
		return true;
	}
	public override onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		this._updateAnchorsViewPositions();
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return true;
	}
	public override onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		this._updateAnchorsViewPositions();
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return true;
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return true;
	}

	// ---- end view event handlers

	private _updateAnchorsViewPositions(): void {
		const keys = Object.keys(this._widgets);
		consoleObservableLogger.debug(`_updateAnchorsViewPositions(): keys → ${keys}`);
		consoleObservableLogger.debug('>>> Entering _updateAnchorsViewPositions()');
		for (const widgetId of keys) {
			this._widgets[widgetId].updateAnchorViewPosition();
			consoleObservableLogger.debug('<<< Exiting _updateAnchorsViewPositions()');
		}
	}

	public addWidget(_widget: IContentWidget): void {
		const myWidget = new Widget(this._context, this._viewDomNode, _widget);
		consoleObservableLogger.debug(`addWidget(_widget=${_widget}): myWidget → ${myWidget}`);
		this._widgets[myWidget.id] = myWidget;

		if (myWidget.allowEditorOverflow) {
			consoleObservableLogger.debug(`>>> Entering addWidget(_widget=${_widget})`);
			consoleObservableLogger.debug(`<<< Exiting addWidget(_widget=${_widget})`);
			this.overflowingContentWidgetsDomNode.appendChild(myWidget.domNode);
		} else {
			this.domNode.appendChild(myWidget.domNode);
		}

		this.setShouldRender();
	}

	public setWidgetPosition(widget: IContentWidget, primaryAnchor: IPosition | null, secondaryAnchor: IPosition | null, preference: ContentWidgetPositionPreference[] | null, affinity: PositionAffinity | null): void {
		const myWidget = this._widgets[widget.getId()];
		consoleObservableLogger.debug(`setWidgetPosition(widget=${widget},primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor},preference=${preference},affinity=${affinity}): myWidget → ${myWidget}`);
		myWidget.setPosition(primaryAnchor, secondaryAnchor, preference, affinity);

		if (!myWidget.useDisplayNone) {
			consoleObservableLogger.debug(`>>> Entering setWidgetPosition(widget=${widget},primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor},preference=${preference},affinity=${affinity})`);
			this.setShouldRender();
			consoleObservableLogger.debug(`<<< Exiting setWidgetPosition(widget=${widget},primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor},preference=${preference},affinity=${affinity})`);
		}
	}

	public removeWidget(widget: IContentWidget): void {
		const widgetId = widget.getId();
		consoleObservableLogger.debug(`removeWidget(widget=${widget}): widgetId → ${widgetId}`);
		if (this._widgets.hasOwnProperty(widgetId)) {
			consoleObservableLogger.debug(`>>> Entering removeWidget(widget=${widget})`);
			const myWidget = this._widgets[widgetId];
			delete this._widgets[widgetId];

			const domNode = myWidget.domNode.domNode;
			domNode.remove();
			domNode.removeAttribute('monaco-visible-content-widget');

			this.setShouldRender();
			consoleObservableLogger.debug(`<<< Exiting removeWidget(widget=${widget})`);
		}
	}

	public shouldSuppressMouseDownOnWidget(widgetId: string): boolean {
		if (this._widgets.hasOwnProperty(widgetId)) {
			consoleObservableLogger.debug(`>>> Entering shouldSuppressMouseDownOnWidget(widgetId=${widgetId})`);
		consoleObservableLogger.debug(`<<< Exiting shouldSuppressMouseDownOnWidget(widgetId=${widgetId})`);
			return this._widgets[widgetId].suppressMouseDown;
		}
		return false;
	}

	public override onBeforeRender(viewportData: ViewportData): void {
		const keys = Object.keys(this._widgets);
		consoleObservableLogger.debug(`onBeforeRender(viewportData=${viewportData}): keys → ${keys}`);
		for (const widgetId of keys) {
			consoleObservableLogger.debug(`>>> Entering onBeforeRender(viewportData=${viewportData})`);
			this._widgets[widgetId].onBeforeRender(viewportData);
			consoleObservableLogger.debug(`<<< Exiting onBeforeRender(viewportData=${viewportData})`);
		}
	}

	public prepareRender(ctx: RenderingContext): void {
		const keys = Object.keys(this._widgets);
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): keys → ${keys}`);
		for (const widgetId of keys) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			this._widgets[widgetId].prepareRender(ctx);
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
		}
	}

	public render(ctx: RestrictedRenderingContext): void {
		const keys = Object.keys(this._widgets);
		consoleObservableLogger.debug(`render(ctx=${ctx}): keys → ${keys}`);
		for (const widgetId of keys) {
			consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
			this._widgets[widgetId].render(ctx);
			consoleObservableLogger.debug(`<<< Exiting render(ctx=${ctx})`);
		}
		consoleObservableLogger.debug(`render(ctx=${ctx}): this._isVisible → ${this._isVisible}`);
	}
}

interface IBoxLayoutResult {
	fitsAbove: boolean;
	aboveTop: number;

	fitsBelow: boolean;
	belowTop: number;

	left: number;
}

interface IOffViewportRenderData {
	kind: 'offViewport';
	preserveFocus: boolean;
}

interface IInViewportRenderData {
	kind: 'inViewport';
	coordinate: Coordinate;
	position: ContentWidgetPositionPreference;
}

type IRenderData = IInViewportRenderData | IOffViewportRenderData;

class Widget {
	private readonly _context: ViewContext;
	private readonly _viewDomNode: FastDomNode<HTMLElement>;
	private readonly _actual: IContentWidget;

	public readonly domNode: FastDomNode<HTMLElement>;
	public readonly id: string;
	public readonly allowEditorOverflow: boolean;
	public readonly suppressMouseDown: boolean;

	private readonly _fixedOverflowWidgets: boolean;
	private _contentWidth: number;
	private _contentLeft: number;

	private _primaryAnchor: PositionPair = new PositionPair(null, null);
	private _secondaryAnchor: PositionPair = new PositionPair(null, null);
	private _affinity: PositionAffinity | null;
	private _preference: ContentWidgetPositionPreference[] | null;
	private _cachedDomNodeOffsetWidth: number;
	private _cachedDomNodeOffsetHeight: number;
	private _maxWidth: number;
	private _isVisible: boolean;

	private _renderData: IRenderData | null;
	public readonly useDisplayNone: boolean;

	constructor(context: ViewContext, viewDomNode: FastDomNode<HTMLElement>, actual: IContentWidget) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual})`);
		this._context = context;
		this._viewDomNode = viewDomNode;
		this._actual = actual;
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._context → ${this._context}`);

		const options = this._context.configuration.options;
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._viewDomNode → ${this._viewDomNode}`);
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): layoutInfo → ${layoutInfo}`);
		const allowOverflow = options.get(EditorOption.allowOverflow);
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): allowOverflow → ${allowOverflow}`);

		this.domNode = createFastDomNode(this._actual.getDomNode());
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._actual → ${this._actual}`);
		this.id = this._actual.getId();
		this.allowEditorOverflow = (this._actual.allowEditorOverflow || false) && allowOverflow;
		this.suppressMouseDown = this._actual.suppressMouseDown || false;
		this.useDisplayNone = this._actual.useDisplayNone || false;

		this._fixedOverflowWidgets = options.get(EditorOption.fixedOverflowWidgets);
		this._contentWidth = layoutInfo.contentWidth;
		this._contentLeft = layoutInfo.contentLeft;

		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this.suppressMouseDown → ${this.suppressMouseDown}`);
		this._affinity = null;
		this._preference = [];
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this.useDisplayNone → ${this.useDisplayNone}`);
		this._cachedDomNodeOffsetWidth = -1;
		this._cachedDomNodeOffsetHeight = -1;
		this._maxWidth = this._getMaxWidth();
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._contentWidth → ${this._contentWidth}`);
		this._isVisible = false;
		this._renderData = null;

		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._contentLeft → ${this._contentLeft}`);
		this.domNode.setPosition((this._fixedOverflowWidgets && this.allowEditorOverflow) ? 'fixed' : 'absolute');
		this.domNode.setDisplay('none');
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._affinity → ${this._affinity}`);
		this.domNode.setVisibility('hidden');
		this.domNode.setAttribute('widgetId', this.id);
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode},actual=${actual}): this._preference → ${this._preference}`);
		this.domNode.setMaxWidth(this._maxWidth);
	}

	public onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): void {
		const options = this._context.configuration.options;
		if (e.hasChanged(EditorOption.layoutInfo)) {
			const layoutInfo = options.get(EditorOption.layoutInfo);
			this._contentLeft = layoutInfo.contentLeft;
			this._contentWidth = layoutInfo.contentWidth;
			this._maxWidth = this._getMaxWidth();
		}
	}

	public updateAnchorViewPosition(): void {
		consoleObservableLogger.debug('>>> Entering updateAnchorViewPosition()');
		this._setPosition(this._affinity, this._primaryAnchor.modelPosition, this._secondaryAnchor.modelPosition);
		consoleObservableLogger.debug('<<< Exiting updateAnchorViewPosition()');
	}

	private _setPosition(affinity: PositionAffinity | null, primaryAnchor: IPosition | null, secondaryAnchor: IPosition | null): void {
		this._affinity = affinity;
		this._primaryAnchor = getValidPositionPair(primaryAnchor, this._context.viewModel, this._affinity);
		this._secondaryAnchor = getValidPositionPair(secondaryAnchor, this._context.viewModel, this._affinity);

		function getValidPositionPair(position: IPosition | null, viewModel: IViewModel, affinity: PositionAffinity | null): PositionPair {
			consoleObservableLogger.debug(`_setPosition(affinity=${affinity},primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor}): this._affinity → ${this._affinity}`);
			if (!position) {
				consoleObservableLogger.debug(`>>> Entering _setPosition(affinity=${affinity},primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor})`);
				return new PositionPair(null, null);
			}
			// Do not trust that widgets give a valid position
			consoleObservableLogger.debug(`>>> Entering getValidPositionPair(position=${position},viewModel=${viewModel},affinity=${affinity})`);
			const validModelPosition = viewModel.model.validatePosition(position);
			if (viewModel.coordinatesConverter.modelPositionIsVisible(validModelPosition)) {
				const viewPosition = viewModel.coordinatesConverter.convertModelPositionToViewPosition(validModelPosition, affinity ?? undefined);
				consoleObservableLogger.debug(`getValidPositionPair(position=${position},viewModel=${viewModel},affinity=${affinity}): viewPosition → ${viewPosition}`);
				return new PositionPair(position, viewPosition);
			}
			consoleObservableLogger.debug(`>>> Entering setPosition(primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor},preference=${preference},affinity=${affinity})`);
			consoleObservableLogger.debug(`setPosition(primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor},preference=${preference},affinity=${affinity}): this._preference → ${this._preference}`);
			consoleObservableLogger.debug(`setPosition(primaryAnchor=${primaryAnchor},secondaryAnchor=${secondaryAnchor},preference=${preference},affinity=${affinity}): this._cachedDomNodeOffsetWidth → ${this._cachedDomNodeOffsetWidth}`);
			return new PositionPair(position, null);
		}
	}

	private _getMaxWidth(): number {
		consoleObservableLogger.debug('>>> Entering _getMaxWidth()');
		const elDocument = this.domNode.domNode.ownerDocument;
		const elWindow = elDocument.defaultView;
		consoleObservableLogger.debug('<<< Exiting _getMaxWidth()');
		return (
			this.allowEditorOverflow
				? elWindow?.innerWidth || elDocument.documentElement.offsetWidth || elDocument.body.offsetWidth
				: this._contentWidth
		);
	}

	public setPosition(primaryAnchor: IPosition | null, secondaryAnchor: IPosition | null, preference: ContentWidgetPositionPreference[] | null, affinity: PositionAffinity | null): void {
		this._setPosition(affinity, primaryAnchor, secondaryAnchor);
		this._preference = preference;
		if (!this.useDisplayNone && this._primaryAnchor.viewPosition && this._preference && this._preference.length > 0) {
			// this content widget would like to be visible if possible
			// we change it from `display:none` to `display:block` even if it
			// might be outside the viewport such that we can measure its size
			// in `prepareRender`
			this.domNode.setDisplay('block');
		} else {
			this.domNode.setDisplay('none');
		}
		this._cachedDomNodeOffsetWidth = -1;
		this._cachedDomNodeOffsetHeight = -1;
	}

	private _layoutBoxInViewport(anchor: AnchorCoordinate, width: number, height: number, ctx: RenderingContext): IBoxLayoutResult {
		// Our visible box is split horizontally by the current line => 2 boxes

		// a) the box above the line
		const aboveLineTop = anchor.top;
		const heightAvailableAboveLine = aboveLineTop;

		// b) the box under the line
		const underLineTop = anchor.top + anchor.height;
		const heightAvailableUnderLine = ctx.viewportHeight - underLineTop;

		const aboveTop = aboveLineTop - height;
		const fitsAbove = (heightAvailableAboveLine >= height);
		consoleObservableLogger.debug(`_layoutBoxInViewport(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): fitsAbove → ${fitsAbove}`);
		const belowTop = underLineTop;
		const fitsBelow = (heightAvailableUnderLine >= height);
		consoleObservableLogger.debug(`_layoutBoxInViewport(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): fitsBelow → ${fitsBelow}`);

		// And its left
		let left = anchor.left;
		if (left + width > ctx.scrollLeft + ctx.viewportWidth) {
			consoleObservableLogger.debug(`>>> Entering _layoutBoxInViewport(anchor=${anchor},width=${width},height=${height},ctx=${ctx})`);
			consoleObservableLogger.debug(`<<< Exiting _layoutBoxInViewport(anchor=${anchor},width=${width},height=${height},ctx=${ctx})`);
			left = ctx.scrollLeft + ctx.viewportWidth - width;
		}
		if (left < ctx.scrollLeft) {
			left = ctx.scrollLeft;
		}

		return { fitsAbove, aboveTop, fitsBelow, belowTop, left };
	}

	private _layoutHorizontalSegmentInPage(windowSize: dom.Dimension, domNodePosition: dom.IDomNodePagePosition, left: number, width: number): [number, number] {
		// Leave some clearance to the left/right
		const LEFT_PADDING = 15;
		const RIGHT_PADDING = 15;

		// Initially, the limits are defined as the dom node limits
		const MIN_LIMIT = Math.max(LEFT_PADDING, domNodePosition.left - width);
		consoleObservableLogger.debug(`_layoutHorizontalSegmentInPage(windowSize=${windowSize},domNodePosition=${domNodePosition},left=${left},width=${width}): MIN_LIMIT → ${MIN_LIMIT}`);
		const MAX_LIMIT = Math.min(domNodePosition.left + domNodePosition.width + width, windowSize.width - RIGHT_PADDING);
		consoleObservableLogger.debug(`_layoutHorizontalSegmentInPage(windowSize=${windowSize},domNodePosition=${domNodePosition},left=${left},width=${width}): MAX_LIMIT → ${MAX_LIMIT}`);

		const elDocument = this._viewDomNode.domNode.ownerDocument;
		const elWindow = elDocument.defaultView;
		let absoluteLeft = domNodePosition.left + left - (elWindow?.scrollX ?? 0);
		consoleObservableLogger.debug(`_layoutHorizontalSegmentInPage(windowSize=${windowSize},domNodePosition=${domNodePosition},left=${left},width=${width}): absoluteLeft → ${absoluteLeft}`);

		if (absoluteLeft + width > MAX_LIMIT) {
			consoleObservableLogger.debug(`>>> Entering _layoutHorizontalSegmentInPage(windowSize=${windowSize},domNodePosition=${domNodePosition},left=${left},width=${width})`);
			const delta = absoluteLeft - (MAX_LIMIT - width);
			absoluteLeft -= delta;
			consoleObservableLogger.debug(`<<< Exiting _layoutHorizontalSegmentInPage(windowSize=${windowSize},domNodePosition=${domNodePosition},left=${left},width=${width})`);
			left -= delta;
		}

		if (absoluteLeft < MIN_LIMIT) {
			const delta = absoluteLeft - MIN_LIMIT;
			absoluteLeft -= delta;
			left -= delta;
		}

		return [left, absoluteLeft];
	}

	private _layoutBoxInPage(anchor: AnchorCoordinate, width: number, height: number, ctx: RenderingContext): IBoxLayoutResult | null {
		const aboveTop = anchor.top - height;
		const belowTop = anchor.top + anchor.height;

		const domNodePosition = dom.getDomNodePagePosition(this._viewDomNode.domNode);
		consoleObservableLogger.debug(`_layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): domNodePosition → ${domNodePosition}`);
		const elDocument = this._viewDomNode.domNode.ownerDocument;
		const elWindow = elDocument.defaultView;
		const absoluteAboveTop = domNodePosition.top + aboveTop - (elWindow?.scrollY ?? 0);
		consoleObservableLogger.debug(`_layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): absoluteAboveTop → ${absoluteAboveTop}`);
		const absoluteBelowTop = domNodePosition.top + belowTop - (elWindow?.scrollY ?? 0);
		consoleObservableLogger.debug(`_layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): absoluteBelowTop → ${absoluteBelowTop}`);

		const windowSize = dom.getClientArea(elDocument.body);
		consoleObservableLogger.debug(`_layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): windowSize → ${windowSize}`);
		const [left, absoluteAboveLeft] = this._layoutHorizontalSegmentInPage(windowSize, domNodePosition, anchor.left - ctx.scrollLeft + this._contentLeft, width);

		// Leave some clearance to the top/bottom
		const TOP_PADDING = 22;
		const BOTTOM_PADDING = 22;

		const fitsAbove = (absoluteAboveTop >= TOP_PADDING);
		consoleObservableLogger.debug(`_layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): fitsAbove → ${fitsAbove}`);
		const fitsBelow = (absoluteBelowTop + height <= windowSize.height - BOTTOM_PADDING);
		consoleObservableLogger.debug(`_layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx}): fitsBelow → ${fitsBelow}`);

		if (this._fixedOverflowWidgets) {
			consoleObservableLogger.debug(`>>> Entering _layoutBoxInPage(anchor=${anchor},width=${width},height=${height},ctx=${ctx})`);
			return {
				fitsAbove,
				aboveTop: Math.max(absoluteAboveTop, TOP_PADDING),
				fitsBelow,
				belowTop: absoluteBelowTop,
				left: absoluteAboveLeft
			};
		}

		return { fitsAbove, aboveTop, fitsBelow, belowTop, left };
	}

	private _prepareRenderWidgetAtExactPositionOverflowing(topLeft: Coordinate): Coordinate {
		consoleObservableLogger.debug(`>>> Entering _prepareRenderWidgetAtExactPositionOverflowing(topLeft=${topLeft})`);
		consoleObservableLogger.debug(`<<< Exiting _prepareRenderWidgetAtExactPositionOverflowing(topLeft=${topLeft})`);
		return new Coordinate(topLeft.top, topLeft.left + this._contentLeft);
	}

	/**
	 * Compute the coordinates above and below the primary and secondary anchors.
	 * The content widget *must* touch the primary anchor.
	 * The content widget should touch if possible the secondary anchor.
	 */
	private _getAnchorsCoordinates(ctx: RenderingContext): { primary: AnchorCoordinate | null; secondary: AnchorCoordinate | null } {
		const primary = getCoordinates(this._primaryAnchor.viewPosition, this._affinity);
		consoleObservableLogger.debug(`_getAnchorsCoordinates(ctx=${ctx}): primary → ${primary}`);
		const secondaryViewPosition = (this._secondaryAnchor.viewPosition?.lineNumber === this._primaryAnchor.viewPosition?.lineNumber ? this._secondaryAnchor.viewPosition : null);
		consoleObservableLogger.debug(`_getAnchorsCoordinates(ctx=${ctx}): secondaryViewPosition → ${secondaryViewPosition}`);
		const secondary = getCoordinates(secondaryViewPosition, this._affinity);
		consoleObservableLogger.debug(`_getAnchorsCoordinates(ctx=${ctx}): secondary → ${secondary}`);
		return { primary, secondary };

		function getCoordinates(position: Position | null, affinity: PositionAffinity | null): AnchorCoordinate | null {
			if (!position) {
				consoleObservableLogger.debug(`>>> Entering _getAnchorsCoordinates(ctx=${ctx})`);
				return null;
			}
			consoleObservableLogger.debug(`>>> Entering getCoordinates(position=${position},affinity=${affinity})`);

			const horizontalPosition = ctx.visibleRangeForPosition(position);
			consoleObservableLogger.debug(`getCoordinates(position=${position},affinity=${affinity}): horizontalPosition → ${horizontalPosition}`);
			if (!horizontalPosition) {
				return null;
			}

			// Left-align widgets that should appear :before content
			const left = (position.column === 1 && affinity === PositionAffinity.LeftOfInjectedText ? 0 : horizontalPosition.left);
			consoleObservableLogger.debug(`getCoordinates(position=${position},affinity=${affinity}): left → ${left}`);
			const top = ctx.getVerticalOffsetForLineNumber(position.lineNumber) - ctx.scrollTop;
			consoleObservableLogger.debug(`getCoordinates(position=${position},affinity=${affinity}): top → ${top}`);
			const lineHeight = ctx.getLineHeightForLineNumber(position.lineNumber);
			return new AnchorCoordinate(top, left, lineHeight);
		}
	}

	private _reduceAnchorCoordinates(primary: AnchorCoordinate, secondary: AnchorCoordinate | null, width: number): AnchorCoordinate {
		if (!secondary) {
			consoleObservableLogger.debug(`>>> Entering _reduceAnchorCoordinates(primary=${primary},secondary=${secondary},width=${width})`);
			consoleObservableLogger.debug(`<<< Exiting _reduceAnchorCoordinates(primary=${primary},secondary=${secondary},width=${width})`);
			return primary;
		}

		const fontInfo = this._context.configuration.options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`_reduceAnchorCoordinates(primary=${primary},secondary=${secondary},width=${width}): fontInfo → ${fontInfo}`);

		let left = secondary.left;
		consoleObservableLogger.debug(`_reduceAnchorCoordinates(primary=${primary},secondary=${secondary},width=${width}): left → ${left}`);
		if (left < primary.left) {
			left = Math.max(left, primary.left - width + fontInfo.typicalFullwidthCharacterWidth);
		} else {
			left = Math.min(left, primary.left + width - fontInfo.typicalFullwidthCharacterWidth);
		}
		return new AnchorCoordinate(primary.top, left, primary.height);
	}

	private _prepareRenderWidget(ctx: RenderingContext): IRenderData | null {
		if (!this._preference || this._preference.length === 0) {
			consoleObservableLogger.debug(`>>> Entering _prepareRenderWidget(ctx=${ctx})`);
			consoleObservableLogger.debug(`<<< Exiting _prepareRenderWidget(ctx=${ctx})`);
			return null;
		}

		const { primary, secondary } = this._getAnchorsCoordinates(ctx);
		if (!primary) {
			return {
				kind: 'offViewport',
				preserveFocus: this.domNode.domNode.contains(this.domNode.domNode.ownerDocument.activeElement)
			};
			// return null;
		}

		if (this._cachedDomNodeOffsetWidth === -1 || this._cachedDomNodeOffsetHeight === -1) {

			let preferredDimensions: IDimension | null = null;
			if (typeof this._actual.beforeRender === 'function') {
				preferredDimensions = safeInvoke(this._actual.beforeRender, this._actual);
			}
			if (preferredDimensions) {
				this._cachedDomNodeOffsetWidth = preferredDimensions.width;
				this._cachedDomNodeOffsetHeight = preferredDimensions.height;
			} else {
				const domNode = this.domNode.domNode;
				consoleObservableLogger.debug(`_prepareRenderWidget(ctx=${ctx}): this._cachedDomNodeOffsetWidth → ${this._cachedDomNodeOffsetWidth}`);
				const clientRect = domNode.getBoundingClientRect();
				consoleObservableLogger.debug(`_prepareRenderWidget(ctx=${ctx}): clientRect → ${clientRect}`);
				this._cachedDomNodeOffsetWidth = Math.round(clientRect.width);
				this._cachedDomNodeOffsetHeight = Math.round(clientRect.height);
			}
		}

		consoleObservableLogger.debug(`_prepareRenderWidget(ctx=${ctx}): this._cachedDomNodeOffsetHeight → ${this._cachedDomNodeOffsetHeight}`);
		const anchor = this._reduceAnchorCoordinates(primary, secondary, this._cachedDomNodeOffsetWidth);
		consoleObservableLogger.debug(`_prepareRenderWidget(ctx=${ctx}): anchor → ${anchor}`);

		let placement: IBoxLayoutResult | null;
		if (this.allowEditorOverflow) {
			placement = this._layoutBoxInPage(anchor, this._cachedDomNodeOffsetWidth, this._cachedDomNodeOffsetHeight, ctx);
		} else {
			placement = this._layoutBoxInViewport(anchor, this._cachedDomNodeOffsetWidth, this._cachedDomNodeOffsetHeight, ctx);
		}

		// Do two passes, first for perfect fit, second picks first option
		for (let pass = 1; pass <= 2; pass++) {
			for (const pref of this._preference) {
				// placement
				if (pref === ContentWidgetPositionPreference.ABOVE) {
					if (!placement) {
						// Widget outside of viewport
						return null;
					}
					if (pass === 2 || placement.fitsAbove) {
						return {
							kind: 'inViewport',
							coordinate: new Coordinate(placement.aboveTop, placement.left),
							position: ContentWidgetPositionPreference.ABOVE
						};
					}
				} else if (pref === ContentWidgetPositionPreference.BELOW) {
					if (!placement) {
						// Widget outside of viewport
						return null;
					}
					if (pass === 2 || placement.fitsBelow) {
						return {
							kind: 'inViewport',
							coordinate: new Coordinate(placement.belowTop, placement.left),
							position: ContentWidgetPositionPreference.BELOW
						};
					}
				} else {
					if (this.allowEditorOverflow) {
						return {
							kind: 'inViewport',
							coordinate: this._prepareRenderWidgetAtExactPositionOverflowing(new Coordinate(anchor.top, anchor.left)),
							position: ContentWidgetPositionPreference.EXACT
						};
					} else {
						return {
							kind: 'inViewport',
							coordinate: new Coordinate(anchor.top, anchor.left),
							position: ContentWidgetPositionPreference.EXACT
						};
					}
				}
			}
		}

		return null;
	}

	/**
	 * On this first pass, we ensure that the content widget (if it is in the viewport) has the max width set correctly.
	 */
	public onBeforeRender(viewportData: ViewportData): void {
		if (!this._primaryAnchor.viewPosition || !this._preference) {
			return;
		}

		if (this._primaryAnchor.viewPosition.lineNumber < viewportData.startLineNumber || this._primaryAnchor.viewPosition.lineNumber > viewportData.endLineNumber) {
			// Outside of viewport
			return;
		}

		this.domNode.setMaxWidth(this._maxWidth);
	}

	public prepareRender(ctx: RenderingContext): void {
		this._renderData = this._prepareRenderWidget(ctx);
	}

	public render(ctx: RestrictedRenderingContext): void {
		if (!this._renderData || this._renderData.kind === 'offViewport') {
			// This widget should be invisible
			if (this._isVisible) {
				this.domNode.removeAttribute('monaco-visible-content-widget');
				this._isVisible = false;

				if (this._renderData?.kind === 'offViewport' && this._renderData.preserveFocus) {
					// widget wants to be shown, but it is outside of the viewport and it
					// has focus which we need to preserve
					this.domNode.setTop(-1000);
				} else {
					this.domNode.setVisibility('hidden');
				}
			}

			if (typeof this._actual.afterRender === 'function') {
				safeInvoke(this._actual.afterRender, this._actual, null, null);
			}
			return;
		}

		// This widget should be visible
		if (this.allowEditorOverflow) {
			this.domNode.setTop(this._renderData.coordinate.top);
			this.domNode.setLeft(this._renderData.coordinate.left);
		} else {
			this.domNode.setTop(this._renderData.coordinate.top + ctx.scrollTop - ctx.bigNumbersDelta);
			this.domNode.setLeft(this._renderData.coordinate.left);
		}

		if (!this._isVisible) {
			this.domNode.setVisibility('inherit');
			this.domNode.setAttribute('monaco-visible-content-widget', 'true');
			this._isVisible = true;
		}

		if (typeof this._actual.afterRender === 'function') {
			safeInvoke(this._actual.afterRender, this._actual, this._renderData.position, this._renderData.coordinate);
		}
	}
}

class PositionPair {
	constructor(
		public readonly modelPosition: IPosition | null,
		public readonly viewPosition: Position | null
	) { }
}

class Coordinate implements IContentWidgetRenderedCoordinate {
	_coordinateBrand: void = undefined;

	constructor(
		public readonly top: number,
		public readonly left: number
	) { }
}

class AnchorCoordinate {
	_anchorCoordinateBrand: void = undefined;

	constructor(
		public readonly top: number,
		public readonly left: number,
		public readonly height: number
	) { }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeInvoke<T extends (...args: any[]) => any>(fn: T, thisArg: ThisParameterType<T>, ...args: Parameters<T>): ReturnType<T> | null {
	try {
		return fn.call(thisArg, ...args);
	} catch {
		// ignore
		return null;
	}
}
