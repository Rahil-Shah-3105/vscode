/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './overlayWidgets.css';
import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { IOverlayWidget, IOverlayWidgetPosition, IOverlayWidgetPositionCoordinates, OverlayWidgetPositionPreference } from '../../editorBrowser.js';
import { PartFingerprint, PartFingerprints, ViewPart } from '../../view/viewPart.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();


interface IWidgetData {
	widget: IOverlayWidget;
	preference: OverlayWidgetPositionPreference | IOverlayWidgetPositionCoordinates | null;
	stack?: number;
	domNode: FastDomNode<HTMLElement>;
}

interface IWidgetMap {
	[key: string]: IWidgetData;
}

/*
 * This view part for rendering the overlay widgets, which are
 * floating widgets positioned based on the editor's viewport,
 * such as the find widget.
 */
export class ViewOverlayWidgets extends ViewPart {

	private readonly _viewDomNode: FastDomNode<HTMLElement>;
	private _widgets: IWidgetMap;
	private _viewDomNodeRect: dom.IDomNodePagePosition;
	private readonly _domNode: FastDomNode<HTMLElement>;
	public readonly overflowingOverlayWidgetsDomNode: FastDomNode<HTMLElement>;
	private _verticalScrollbarWidth: number;
	private _minimapWidth: number;
	private _horizontalScrollbarHeight: number;
	private _editorHeight: number;
	private _editorWidth: number;

	constructor(context: ViewContext, viewDomNode: FastDomNode<HTMLElement>) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},viewDomNode=${viewDomNode})`);
		this._viewDomNode = viewDomNode;

		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._viewDomNode → ${this._viewDomNode}`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): layoutInfo → ${layoutInfo}`);

		this._widgets = {};
		this._verticalScrollbarWidth = layoutInfo.verticalScrollbarWidth;
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._widgets → ${this._widgets}`);
		this._minimapWidth = layoutInfo.minimap.minimapWidth;
		this._horizontalScrollbarHeight = layoutInfo.horizontalScrollbarHeight;
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._verticalScrollbarWidth → ${this._verticalScrollbarWidth}`);
		this._editorHeight = layoutInfo.height;
		this._editorWidth = layoutInfo.width;
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._minimapWidth → ${this._minimapWidth}`);
		this._viewDomNodeRect = { top: 0, left: 0, width: 0, height: 0 };

		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._horizontalScrollbarHeight → ${this._horizontalScrollbarHeight}`);
		this._domNode = createFastDomNode(document.createElement('div'));
		PartFingerprints.write(this._domNode, PartFingerprint.OverlayWidgets);
		this._domNode.setClassName('overlayWidgets');
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._editorHeight → ${this._editorHeight}`);

		this.overflowingOverlayWidgetsDomNode = createFastDomNode(document.createElement('div'));
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._editorWidth → ${this._editorWidth}`);
		PartFingerprints.write(this.overflowingOverlayWidgetsDomNode, PartFingerprint.OverflowingOverlayWidgets);
		this.overflowingOverlayWidgetsDomNode.setClassName('overflowingOverlayWidgets');
		consoleObservableLogger.debug(`constructor(context=${context},viewDomNode=${viewDomNode}): this._viewDomNodeRect → ${this._viewDomNodeRect}`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._widgets = {};
		consoleObservableLogger.debug(`dispose(): this._widgets → ${this._widgets}`);
	}

	public getDomNode(): FastDomNode<HTMLElement> {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode;
	}

	// ---- begin view event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): layoutInfo → ${layoutInfo}`);

		this._verticalScrollbarWidth = layoutInfo.verticalScrollbarWidth;
		this._minimapWidth = layoutInfo.minimap.minimapWidth;
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._verticalScrollbarWidth → ${this._verticalScrollbarWidth}`);
		this._horizontalScrollbarHeight = layoutInfo.horizontalScrollbarHeight;
		this._editorHeight = layoutInfo.height;
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._minimapWidth → ${this._minimapWidth}`);
		this._editorWidth = layoutInfo.width;
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._horizontalScrollbarHeight → ${this._horizontalScrollbarHeight}`);
		return true;
	}

	// ---- end view event handlers

	private _widgetCanOverflow(widget: IOverlayWidget): boolean {
		consoleObservableLogger.debug(`>>> Entering _widgetCanOverflow(widget=${widget})`);
		const options = this._context.configuration.options;
		const allowOverflow = options.get(EditorOption.allowOverflow);
		consoleObservableLogger.debug(`_widgetCanOverflow(widget=${widget}): allowOverflow → ${allowOverflow}`);
		consoleObservableLogger.debug(`<<< Exiting _widgetCanOverflow(widget=${widget})`);
		return (widget.allowEditorOverflow || false) && allowOverflow;
	}

	public addWidget(widget: IOverlayWidget): void {
		const domNode = createFastDomNode(widget.getDomNode());
		consoleObservableLogger.debug(`addWidget(widget=${widget}): domNode → ${domNode}`);

		this._widgets[widget.getId()] = {
			widget: widget,
			preference: null,
			domNode: domNode
		};

		// This is sync because a widget wants to be in the dom
		domNode.setPosition('absolute');
		domNode.setAttribute('widgetId', widget.getId());

		if (this._widgetCanOverflow(widget)) {
			consoleObservableLogger.debug(`>>> Entering addWidget(widget=${widget})`);
			consoleObservableLogger.debug(`<<< Exiting addWidget(widget=${widget})`);
			this.overflowingOverlayWidgetsDomNode.appendChild(domNode);
		} else {
			this._domNode.appendChild(domNode);
		}

		this.setShouldRender();
		this._updateMaxMinWidth();
	}

	public setWidgetPosition(widget: IOverlayWidget, position: IOverlayWidgetPosition | null): boolean {
		const widgetData = this._widgets[widget.getId()];
		consoleObservableLogger.debug(`setWidgetPosition(widget=${widget},position=${position}): widgetData → ${widgetData}`);
		const preference = position ? position.preference : null;
		const stack = position?.stackOrdinal;
		if (widgetData.preference === preference && widgetData.stack === stack) {
			consoleObservableLogger.debug(`>>> Entering setWidgetPosition(widget=${widget},position=${position})`);
			this._updateMaxMinWidth();
			consoleObservableLogger.debug(`<<< Exiting setWidgetPosition(widget=${widget},position=${position})`);
			return false;
		}

		widgetData.preference = preference;
		widgetData.stack = stack;
		this.setShouldRender();
		this._updateMaxMinWidth();

		return true;
	}

	public removeWidget(widget: IOverlayWidget): void {
		const widgetId = widget.getId();
		consoleObservableLogger.debug(`removeWidget(widget=${widget}): widgetId → ${widgetId}`);
		if (this._widgets.hasOwnProperty(widgetId)) {
			consoleObservableLogger.debug(`>>> Entering removeWidget(widget=${widget})`);
			const widgetData = this._widgets[widgetId];
			const domNode = widgetData.domNode.domNode;
			delete this._widgets[widgetId];

			domNode.remove();
			this.setShouldRender();
			this._updateMaxMinWidth();
			consoleObservableLogger.debug(`<<< Exiting removeWidget(widget=${widget})`);
		}
	}

	private _updateMaxMinWidth(): void {
		let maxMinWidth = 0;
		const keys = Object.keys(this._widgets);
		for (let i = 0, len = keys.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering _updateMaxMinWidth()');
			const widgetId = keys[i];
			const widget = this._widgets[widgetId];
			const widgetMinWidthInPx = widget.widget.getMinContentWidthInPx?.();
			if (typeof widgetMinWidthInPx !== 'undefined') {
				maxMinWidth = Math.max(maxMinWidth, widgetMinWidthInPx);
			}
		}
		this._context.viewLayout.setOverlayWidgetsMinWidth(maxMinWidth);
	}

	private _renderWidget(widgetData: IWidgetData, stackCoordinates: number[]): void {
		const domNode = widgetData.domNode;
		consoleObservableLogger.debug(`_renderWidget(widgetData=${widgetData},stackCoordinates=${stackCoordinates}): domNode → ${domNode}`);

		if (widgetData.preference === null) {
			consoleObservableLogger.debug(`>>> Entering _renderWidget(widgetData=${widgetData},stackCoordinates=${stackCoordinates})`);
			domNode.setTop('');
			consoleObservableLogger.debug(`<<< Exiting _renderWidget(widgetData=${widgetData},stackCoordinates=${stackCoordinates})`);
			return;
		}

		const maxRight = (2 * this._verticalScrollbarWidth) + this._minimapWidth;
		consoleObservableLogger.debug(`_renderWidget(widgetData=${widgetData},stackCoordinates=${stackCoordinates}): maxRight → ${maxRight}`);
		if (widgetData.preference === OverlayWidgetPositionPreference.TOP_RIGHT_CORNER || widgetData.preference === OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER) {
			if (widgetData.preference === OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER) {
				const widgetHeight = domNode.domNode.clientHeight;
				domNode.setTop((this._editorHeight - widgetHeight - 2 * this._horizontalScrollbarHeight));
			} else {
				domNode.setTop(0);
			}

			if (widgetData.stack !== undefined) {
				domNode.setTop(stackCoordinates[widgetData.preference]);
				stackCoordinates[widgetData.preference] += domNode.domNode.clientWidth;
			} else {
				domNode.setRight(maxRight);
			}
		} else if (widgetData.preference === OverlayWidgetPositionPreference.TOP_CENTER) {
			domNode.domNode.style.right = '50%';
			if (widgetData.stack !== undefined) {
				domNode.setTop(stackCoordinates[OverlayWidgetPositionPreference.TOP_CENTER]);
				stackCoordinates[OverlayWidgetPositionPreference.TOP_CENTER] += domNode.domNode.clientHeight;
			} else {
				domNode.setTop(0);
			}
		} else {
			const { top, left } = widgetData.preference;
			const fixedOverflowWidgets = this._context.configuration.options.get(EditorOption.fixedOverflowWidgets);
			consoleObservableLogger.debug(`_renderWidget(widgetData=${widgetData},stackCoordinates=${stackCoordinates}): fixedOverflowWidgets → ${fixedOverflowWidgets}`);
			if (fixedOverflowWidgets && this._widgetCanOverflow(widgetData.widget)) {
				// top, left are computed relative to the editor and we need them relative to the page
				const editorBoundingBox = this._viewDomNodeRect;
				domNode.setTop(top + editorBoundingBox.top);
				domNode.setLeft(left + editorBoundingBox.left);
				domNode.setPosition('fixed');

			} else {
				domNode.setTop(top);
				domNode.setLeft(left);
				domNode.setPosition('absolute');
			}
		}
	}

	public prepareRender(ctx: RenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
		this._viewDomNodeRect = dom.getDomNodePagePosition(this._viewDomNode.domNode);
		consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
	}

	public render(ctx: RestrictedRenderingContext): void {
		this._domNode.setWidth(this._editorWidth);

		const keys = Object.keys(this._widgets);
		consoleObservableLogger.debug(`render(ctx=${ctx}): keys → ${keys}`);
		const stackCoordinates = Array.from({ length: OverlayWidgetPositionPreference.TOP_CENTER + 1 }, () => 0);
		consoleObservableLogger.debug(`render(ctx=${ctx}): stackCoordinates → ${stackCoordinates}`);
		keys.sort((a, b) => (this._widgets[a].stack || 0) - (this._widgets[b].stack || 0));

		for (let i = 0, len = keys.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
			const widgetId = keys[i];
			this._renderWidget(this._widgets[widgetId], stackCoordinates);
			consoleObservableLogger.debug(`<<< Exiting render(ctx=${ctx})`);
		}
	}
}
