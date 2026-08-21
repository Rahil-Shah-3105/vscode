/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode, createFastDomNode } from '../../../base/browser/fastDomNode.js';
import { applyFontInfo } from '../config/domFontInfo.js';
import { DynamicViewOverlay } from './dynamicViewOverlay.js';
import { IVisibleLine, VisibleLinesCollection } from './viewLayer.js';
import { ViewPart } from './viewPart.js';
import { StringBuilder } from '../../common/core/stringBuilder.js';
import { RenderingContext, RestrictedRenderingContext } from './renderingContext.js';
import { ViewContext } from '../../common/viewModel/viewContext.js';
import * as viewEvents from '../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ViewportData } from '../../common/viewLayout/viewLinesViewportData.js';
import { EditorOption } from '../../common/config/editorOptions.js';

export class ViewOverlays extends ViewPart {
	private readonly _visibleLines: VisibleLinesCollection<ViewOverlayLine>;
	protected readonly domNode: FastDomNode<HTMLElement>;
	private _dynamicOverlays: DynamicViewOverlay[] = [];
	private _isFocused: boolean = false;

	constructor(context: ViewContext) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);

		this._visibleLines = new VisibleLinesCollection(this._context, {
			createLine: () => new ViewOverlayLine(this._dynamicOverlays)
		});
		this.domNode = this._visibleLines.domNode;

		const options = this._context.configuration.options;
		consoleObservableLogger.debug(`constructor(context=${context}): this.domNode → ${this.domNode}`);
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`constructor(context=${context}): fontInfo → ${fontInfo}`);
		applyFontInfo(this.domNode, fontInfo);

		this.domNode.setClassName('view-overlays');
		consoleObservableLogger.debug(`constructor(dynamicOverlays=${dynamicOverlays}): this._domNode → ${this._domNode}`);
	}

	public override shouldRender(): boolean {
		if (super.shouldRender()) {
			consoleObservableLogger.debug('>>> Entering shouldRender()');
			consoleObservableLogger.debug('<<< Exiting shouldRender()');
			return true;
		}

		for (let i = 0, len = this._dynamicOverlays.length; i < len; i++) {
			const dynamicOverlay = this._dynamicOverlays[i];
			if (dynamicOverlay.shouldRender()) {
				return true;
			}
		}

		return false;
	}

	public override dispose(): void {
		super.dispose();

		for (let i = 0, len = this._dynamicOverlays.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			const dynamicOverlay = this._dynamicOverlays[i];
			dynamicOverlay.dispose();
		}
		this._dynamicOverlays = [];
		consoleObservableLogger.debug(`dispose(): this._dynamicOverlays → ${this._dynamicOverlays}`);
	}

	public getDomNode(): FastDomNode<HTMLElement> {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this.domNode;
	}

	public addDynamicOverlay(overlay: DynamicViewOverlay): void {
		consoleObservableLogger.debug(`>>> Entering addDynamicOverlay(overlay=${overlay})`);
		this._dynamicOverlays.push(overlay);
		consoleObservableLogger.debug(`<<< Exiting addDynamicOverlay(overlay=${overlay})`);
	}

	// ----- event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		this._visibleLines.onConfigurationChanged(e);

		const options = this._context.configuration.options;
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): fontInfo → ${fontInfo}`);
		applyFontInfo(this.domNode, fontInfo);

		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._contentLeft → ${this._contentLeft}`);
		return true;
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return this._visibleLines.onFlushed(e);
	}
	public override onFocusChanged(e: viewEvents.ViewFocusChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFocusChanged(e=${e})`);
		this._isFocused = e.isFocused;
		consoleObservableLogger.debug(`<<< Exiting onFocusChanged(e=${e})`);
		return true;
	}
	public override onLinesChanged(e: viewEvents.ViewLinesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesChanged(e=${e})`);
		return this._visibleLines.onLinesChanged(e);
	}
	public override onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return this._visibleLines.onLinesDeleted(e);
	}
	public override onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return this._visibleLines.onLinesInserted(e);
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return this._visibleLines.onScrollChanged(e) || true;
	}
	public override onTokensChanged(e: viewEvents.ViewTokensChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onTokensChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onTokensChanged(e=${e})`);
		consoleObservableLogger.debug('<<< Exiting onTokensChanged()');
		return this._visibleLines.onTokensChanged(e);
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return this._visibleLines.onZonesChanged(e);
	}

	// ----- end event handlers

	public prepareRender(ctx: RenderingContext): void {
		const toRender = this._dynamicOverlays.filter(overlay => overlay.shouldRender());
		consoleObservableLogger.debug(`prepareRender(ctx=${ctx}): toRender → ${toRender}`);

		for (let i = 0, len = toRender.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			const dynamicOverlay = toRender[i];
			dynamicOverlay.prepareRender(ctx);
			dynamicOverlay.onDidRender();
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
		}
	}

	public render(ctx: RestrictedRenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
		// Overwriting to bypass `shouldRender` flag
		this._viewOverlaysRender(ctx);

		this.domNode.toggleClassName('focused', this._isFocused);
		consoleObservableLogger.debug(`<<< Exiting render(ctx=${ctx})`);
	}

	_viewOverlaysRender(ctx: RestrictedRenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering _viewOverlaysRender(ctx=${ctx})`);
		this._visibleLines.renderLines(ctx.viewportData);
		consoleObservableLogger.debug(`<<< Exiting _viewOverlaysRender(ctx=${ctx})`);
	}
}

export class ViewOverlayLine implements IVisibleLine {

	private readonly _dynamicOverlays: DynamicViewOverlay[];
	private _domNode: FastDomNode<HTMLElement> | null;
	private _renderedContent: string | null;

	constructor(dynamicOverlays: DynamicViewOverlay[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(dynamicOverlays=${dynamicOverlays})`);
		this._dynamicOverlays = dynamicOverlays;

		this._domNode = null;
		consoleObservableLogger.debug(`constructor(dynamicOverlays=${dynamicOverlays}): this._dynamicOverlays → ${this._dynamicOverlays}`);
		consoleObservableLogger.debug(`constructor(dynamicOverlays=${dynamicOverlays}): this._renderedContent → ${this._renderedContent}`);
		this._renderedContent = null;
	}

	public getDomNode(): HTMLElement | null {
		if (!this._domNode) {
			return null;
		}
		return this._domNode.domNode;
	}
	public setDomNode(domNode: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering setDomNode(domNode=${domNode})`);
		this._domNode = createFastDomNode(domNode);
		consoleObservableLogger.debug(`<<< Exiting setDomNode(domNode=${domNode})`);
	}

	public onContentChanged(): void {
		consoleObservableLogger.debug('>>> Entering onContentChanged()');
		// Nothing
		consoleObservableLogger.debug('<<< Exiting onContentChanged()');
	}
	public onTokensChanged(): void {
		// Nothing
	}

	public renderLine(lineNumber: number, deltaTop: number, lineHeight: number, viewportData: ViewportData, sb: StringBuilder): boolean {
		let result = '';
		consoleObservableLogger.debug(`renderLine(lineNumber=${lineNumber},deltaTop=${deltaTop},lineHeight=${lineHeight},viewportData=${viewportData},sb=${sb}): result → ${result}`);
		for (let i = 0, len = this._dynamicOverlays.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering renderLine(lineNumber=${lineNumber},deltaTop=${deltaTop},lineHeight=${lineHeight},viewportData=${viewportData},sb=${sb})`);
			const dynamicOverlay = this._dynamicOverlays[i];
			consoleObservableLogger.debug(`<<< Exiting renderLine(lineNumber=${lineNumber},deltaTop=${deltaTop},lineHeight=${lineHeight},viewportData=${viewportData},sb=${sb})`);
			result += dynamicOverlay.render(viewportData.startLineNumber, lineNumber);
		}

		if (this._renderedContent === result) {
			// No rendering needed
			return false;
		}

		this._renderedContent = result;

		consoleObservableLogger.debug(`renderLine(lineNumber=${lineNumber},deltaTop=${deltaTop},lineHeight=${lineHeight},viewportData=${viewportData},sb=${sb}): this._renderedContent → ${this._renderedContent}`);
		sb.appendString('<div style="top:');
		sb.appendString(String(deltaTop));
		sb.appendString('px;height:');
		sb.appendString(String(lineHeight));
		sb.appendString('px;line-height:');
		sb.appendString(String(lineHeight));
		sb.appendString('px;">');
		sb.appendString(result);
		sb.appendString('</div>');

		return true;
	}

	public layoutLine(lineNumber: number, deltaTop: number, lineHeight: number): void {
		if (this._domNode) {
			consoleObservableLogger.debug(`>>> Entering layoutLine(lineNumber=${lineNumber},deltaTop=${deltaTop},lineHeight=${lineHeight})`);
			this._domNode.setTop(deltaTop);
			this._domNode.setHeight(lineHeight);
			this._domNode.setLineHeight(lineHeight);
			consoleObservableLogger.debug(`<<< Exiting layoutLine(lineNumber=${lineNumber},deltaTop=${deltaTop},lineHeight=${lineHeight})`);
		}
	}
}

export class ContentViewOverlays extends ViewOverlays {

	private _contentWidth: number;

	constructor(context: ViewContext) {
		super(context);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		this._contentWidth = layoutInfo.contentWidth;

		this.domNode.setHeight(0);
	}

	// --- begin event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		this._contentWidth = layoutInfo.contentWidth;
		return super.onConfigurationChanged(e) || true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		return super.onScrollChanged(e) || e.scrollWidthChanged;
	}

	// --- end event handlers

	override _viewOverlaysRender(ctx: RestrictedRenderingContext): void {
		super._viewOverlaysRender(ctx);

		this.domNode.setWidth(Math.max(ctx.scrollWidth, this._contentWidth));
	}
}

export class MarginViewOverlays extends ViewOverlays {

	private _contentLeft: number;

	constructor(context: ViewContext) {
		super(context);

		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context}): layoutInfo → ${layoutInfo}`);
		this._contentLeft = layoutInfo.contentLeft;

		this.domNode.setClassName('margin-view-overlays');
		consoleObservableLogger.debug(`constructor(context=${context}): this._contentLeft → ${this._contentLeft}`);
		this.domNode.setWidth(1);

		applyFontInfo(this.domNode, options.get(EditorOption.fontInfo));
	}

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const options = this._context.configuration.options;
		applyFontInfo(this.domNode, options.get(EditorOption.fontInfo));
		const layoutInfo = options.get(EditorOption.layoutInfo);
		this._contentLeft = layoutInfo.contentLeft;
		return super.onConfigurationChanged(e) || true;
	}

	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		return super.onScrollChanged(e) || e.scrollHeightChanged;
	}

	override _viewOverlaysRender(ctx: RestrictedRenderingContext): void {
		super._viewOverlaysRender(ctx);
		const height = Math.min(ctx.scrollHeight, 1000000);
		consoleObservableLogger.debug(`_viewOverlaysRender(ctx=${ctx}): height → ${height}`);
		this.domNode.setHeight(height);
		this.domNode.setWidth(this._contentLeft);
	}
}
