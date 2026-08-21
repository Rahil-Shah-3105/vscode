/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { IViewZone, IViewZoneChangeAccessor } from '../../editorBrowser.js';
import { ViewPart } from '../../view/viewPart.js';
import { Position } from '../../../common/core/position.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IEditorWhitespace, IViewWhitespaceViewportData, IWhitespaceChangeAccessor } from '../../../common/viewModel.js';
import { EditorOption } from '../../../common/config/editorOptions.js';

interface IMyViewZone {
	whitespaceId: string;
	delegate: IViewZone;
	isInHiddenArea: boolean;
	isVisible: boolean;
	domNode: FastDomNode<HTMLElement>;
	marginDomNode: FastDomNode<HTMLElement> | null;
}

interface IComputedViewZoneProps {
	isInHiddenArea: boolean;
	afterViewLineNumber: number;
	heightInPx: number;
	minWidthInPx: number;
}

const invalidFunc = () => { throw new Error(`Invalid change accessor`); };

/**
 * A view zone is a rectangle that is a section that is inserted into the editor
 * lines that can be used for various purposes such as showing a diffs, peeking
 * an implementation, etc.
 */
export class ViewZones extends ViewPart {

	private _zones: { [id: string]: IMyViewZone };
	private _lineHeight: number;
	private _contentWidth: number;
	private _contentLeft: number;

	public domNode: FastDomNode<HTMLElement>;

	public marginDomNode: FastDomNode<HTMLElement>;

	constructor(context: ViewContext) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(context=${context}): layoutInfo → ${layoutInfo}`);

		this._lineHeight = options.get(EditorOption.lineHeight);
		this._contentWidth = layoutInfo.contentWidth;
		this._contentLeft = layoutInfo.contentLeft;

		consoleObservableLogger.debug(`constructor(context=${context}): this._contentWidth → ${this._contentWidth}`);
		this.domNode = createFastDomNode(document.createElement('div'));
		this.domNode.setClassName('view-zones');
		this.domNode.setPosition('absolute');
		consoleObservableLogger.debug(`constructor(context=${context}): this._contentLeft → ${this._contentLeft}`);
		this.domNode.setAttribute('role', 'presentation');
		this.domNode.setAttribute('aria-hidden', 'true');

		this.marginDomNode = createFastDomNode(document.createElement('div'));
		this.marginDomNode.setClassName('margin-view-zones');
		this.marginDomNode.setPosition('absolute');
		this.marginDomNode.setAttribute('role', 'presentation');
		this.marginDomNode.setAttribute('aria-hidden', 'true');

		this._zones = {};
		consoleObservableLogger.debug(`constructor(context=${context}): this._zones → ${this._zones}`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._zones = {};
		consoleObservableLogger.debug(`dispose(): this._zones → ${this._zones}`);
	}

	// ---- begin view event handlers

	private _recomputeWhitespacesProps(): boolean {
		const whitespaces = this._context.viewLayout.getWhitespaces();
		consoleObservableLogger.debug(`_recomputeWhitespacesProps(): whitespaces → ${whitespaces}`);
		consoleObservableLogger.debug('>>> Entering _recomputeWhitespacesProps()');
		const oldWhitespaces = new Map<string, IEditorWhitespace>();
		consoleObservableLogger.debug(`_recomputeWhitespacesProps(): oldWhitespaces → ${oldWhitespaces}`);
		for (const whitespace of whitespaces) {
			oldWhitespaces.set(whitespace.id, whitespace);
		}
		let hadAChange = false;
		consoleObservableLogger.debug(`_recomputeWhitespacesProps(): hadAChange → ${hadAChange}`);
		this._context.viewModel.changeWhitespace((whitespaceAccessor: IWhitespaceChangeAccessor) => {
			const keys = Object.keys(this._zones);
			consoleObservableLogger.debug(`_recomputeWhitespacesProps(): keys → ${keys}`);
			for (let i = 0, len = keys.length; i < len; i++) {
				const id = keys[i];
				consoleObservableLogger.debug(`_recomputeWhitespacesProps(): id → ${id}`);
				const zone = this._zones[id];
				const props = this._computeWhitespaceProps(zone.delegate);
				consoleObservableLogger.debug(`_recomputeWhitespacesProps(): props → ${props}`);
				zone.isInHiddenArea = props.isInHiddenArea;
				const oldWhitespace = oldWhitespaces.get(id);
				consoleObservableLogger.debug(`_recomputeWhitespacesProps(): oldWhitespace → ${oldWhitespace}`);
				consoleObservableLogger.debug(`_recomputeWhitespacesProps(): zone.isInHiddenArea → ${zone.isInHiddenArea}`);
				if (oldWhitespace && (oldWhitespace.afterLineNumber !== props.afterViewLineNumber || oldWhitespace.height !== props.heightInPx)) {
					whitespaceAccessor.changeOneWhitespace(id, props.afterViewLineNumber, props.heightInPx);
					this._safeCallOnComputedHeight(zone.delegate, props.heightInPx);
					hadAChange = true;
				}
			}
		});
		consoleObservableLogger.debug('<<< Exiting _recomputeWhitespacesProps()');
		return hadAChange;
	}

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): layoutInfo → ${layoutInfo}`);

		this._lineHeight = options.get(EditorOption.lineHeight);
		this._contentWidth = layoutInfo.contentWidth;
		this._contentLeft = layoutInfo.contentLeft;

		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._contentWidth → ${this._contentWidth}`);
		if (e.hasChanged(EditorOption.lineHeight)) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			this._recomputeWhitespacesProps();
		}

		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._contentLeft → ${this._contentLeft}`);
		return true;
	}

	public override onLineMappingChanged(e: viewEvents.ViewLineMappingChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLineMappingChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLineMappingChanged(e=${e})`);
		return this._recomputeWhitespacesProps();
	}

	public override onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return true;
	}

	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return e.scrollTopChanged || e.scrollWidthChanged;
	}

	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return true;
	}

	public override onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return true;
	}

	// ---- end view event handlers

	private _getZoneOrdinal(zone: IViewZone): number {
		consoleObservableLogger.debug(`>>> Entering _getZoneOrdinal(zone=${zone})`);
		consoleObservableLogger.debug(`<<< Exiting _getZoneOrdinal(zone=${zone})`);
		return zone.ordinal ?? zone.afterColumn ?? 10000;
	}

	private _computeWhitespaceProps(zone: IViewZone): IComputedViewZoneProps {
		if (zone.afterLineNumber === 0) {
			consoleObservableLogger.debug(`>>> Entering _computeWhitespaceProps(zone=${zone})`);
			return {
				isInHiddenArea: false,
				afterViewLineNumber: 0,
				heightInPx: this._heightInPixels(zone),
				minWidthInPx: this._minWidthInPixels(zone)
			};
		}

		let zoneAfterModelPosition: Position;
		if (typeof zone.afterColumn !== 'undefined') {
			zoneAfterModelPosition = this._context.viewModel.model.validatePosition({
				lineNumber: zone.afterLineNumber,
				column: zone.afterColumn
			});
		} else {
			const validAfterLineNumber = this._context.viewModel.model.validatePosition({
				lineNumber: zone.afterLineNumber,
				column: 1
			}).lineNumber;

			zoneAfterModelPosition = new Position(
				validAfterLineNumber,
				this._context.viewModel.model.getLineMaxColumn(validAfterLineNumber)
			);
		}

		let zoneBeforeModelPosition: Position;
		if (zoneAfterModelPosition.column === this._context.viewModel.model.getLineMaxColumn(zoneAfterModelPosition.lineNumber)) {
			zoneBeforeModelPosition = this._context.viewModel.model.validatePosition({
				lineNumber: zoneAfterModelPosition.lineNumber + 1,
				column: 1
			});
		} else {
			zoneBeforeModelPosition = this._context.viewModel.model.validatePosition({
				lineNumber: zoneAfterModelPosition.lineNumber,
				column: zoneAfterModelPosition.column + 1
			});
		}

		const viewPosition = this._context.viewModel.coordinatesConverter.convertModelPositionToViewPosition(zoneAfterModelPosition, zone.afterColumnAffinity, true);
		const isVisible = zone.showInHiddenAreas || this._context.viewModel.coordinatesConverter.modelPositionIsVisible(zoneBeforeModelPosition);
		return {
			isInHiddenArea: !isVisible,
			afterViewLineNumber: viewPosition.lineNumber,
			heightInPx: (isVisible ? this._heightInPixels(zone) : 0),
			minWidthInPx: this._minWidthInPixels(zone)
		};
	}

	public changeViewZones(callback: (changeAccessor: IViewZoneChangeAccessor) => void): boolean {
		let zonesHaveChanged = false;
		consoleObservableLogger.debug(`changeViewZones(callback=${callback}): zonesHaveChanged → ${zonesHaveChanged}`);

		this._context.viewModel.changeWhitespace((whitespaceAccessor: IWhitespaceChangeAccessor) => {

			const changeAccessor: IViewZoneChangeAccessor = {
				addZone: (zone: IViewZone): string => {
					zonesHaveChanged = true;
					return this._addZone(whitespaceAccessor, zone);
				},
				removeZone: (id: string): void => {
					if (!id) {
						return;
					}
					zonesHaveChanged = this._removeZone(whitespaceAccessor, id) || zonesHaveChanged;
				},
				layoutZone: (id: string): void => {
					if (!id) {
						return;
					}
					zonesHaveChanged = this._layoutZone(whitespaceAccessor, id) || zonesHaveChanged;
				}
			};

			safeInvoke1Arg(callback, changeAccessor);

			// Invalidate changeAccessor
			changeAccessor.addZone = invalidFunc;
			consoleObservableLogger.debug(`changeViewZones(callback=${callback}): changeAccessor.addZone → ${changeAccessor.addZone}`);
			consoleObservableLogger.debug(`changeViewZones(callback=${callback}): changeAccessor.removeZone → ${changeAccessor.removeZone}`);
			changeAccessor.removeZone = invalidFunc;
			changeAccessor.layoutZone = invalidFunc;
		});

		return zonesHaveChanged;
	}

	private _addZone(whitespaceAccessor: IWhitespaceChangeAccessor, zone: IViewZone): string {
		const props = this._computeWhitespaceProps(zone);
		consoleObservableLogger.debug(`_addZone(whitespaceAccessor=${whitespaceAccessor},zone=${zone}): props → ${props}`);
		const whitespaceId = whitespaceAccessor.insertWhitespace(props.afterViewLineNumber, this._getZoneOrdinal(zone), props.heightInPx, props.minWidthInPx);
		consoleObservableLogger.debug(`_addZone(whitespaceAccessor=${whitespaceAccessor},zone=${zone}): whitespaceId → ${whitespaceId}`);

		const myZone: IMyViewZone = {
			whitespaceId: whitespaceId,
			delegate: zone,
			isInHiddenArea: props.isInHiddenArea,
			isVisible: false,
			domNode: createFastDomNode(zone.domNode),
			marginDomNode: zone.marginDomNode ? createFastDomNode(zone.marginDomNode) : null
		};

		this._safeCallOnComputedHeight(myZone.delegate, props.heightInPx);

		myZone.domNode.setPosition('absolute');
		myZone.domNode.domNode.style.width = '100%';
		myZone.domNode.setDisplay('none');
		myZone.domNode.setAttribute('monaco-view-zone', myZone.whitespaceId);
		this.domNode.appendChild(myZone.domNode);

		if (myZone.marginDomNode) {
			consoleObservableLogger.debug(`>>> Entering _addZone(whitespaceAccessor=${whitespaceAccessor},zone=${zone})`);
			myZone.marginDomNode.setPosition('absolute');
			myZone.marginDomNode.domNode.style.width = '100%';
			myZone.marginDomNode.setDisplay('none');
			myZone.marginDomNode.setAttribute('monaco-view-zone', myZone.whitespaceId);
			consoleObservableLogger.debug(`<<< Exiting _addZone(whitespaceAccessor=${whitespaceAccessor},zone=${zone})`);
			this.marginDomNode.appendChild(myZone.marginDomNode);
		}

		this._zones[myZone.whitespaceId] = myZone;


		this.setShouldRender();

		return myZone.whitespaceId;
	}

	private _removeZone(whitespaceAccessor: IWhitespaceChangeAccessor, id: string): boolean {
		if (this._zones.hasOwnProperty(id)) {
			consoleObservableLogger.debug(`>>> Entering _removeZone(whitespaceAccessor=${whitespaceAccessor},id=${id})`);
			const zone = this._zones[id];
			delete this._zones[id];
			whitespaceAccessor.removeWhitespace(zone.whitespaceId);

			zone.domNode.removeAttribute('monaco-visible-view-zone');
			zone.domNode.removeAttribute('monaco-view-zone');
			zone.domNode.domNode.remove();

			if (zone.marginDomNode) {
				zone.marginDomNode.removeAttribute('monaco-visible-view-zone');
				zone.marginDomNode.removeAttribute('monaco-view-zone');
				zone.marginDomNode.domNode.remove();
			}

			consoleObservableLogger.debug(`<<< Exiting _removeZone(whitespaceAccessor=${whitespaceAccessor},id=${id})`);
			this.setShouldRender();

			return true;
		}
		return false;
	}

	private _layoutZone(whitespaceAccessor: IWhitespaceChangeAccessor, id: string): boolean {
		if (this._zones.hasOwnProperty(id)) {
			consoleObservableLogger.debug(`>>> Entering _layoutZone(whitespaceAccessor=${whitespaceAccessor},id=${id})`);
			const zone = this._zones[id];
			const props = this._computeWhitespaceProps(zone.delegate);
			consoleObservableLogger.debug(`_layoutZone(whitespaceAccessor=${whitespaceAccessor},id=${id}): props → ${props}`);
			zone.isInHiddenArea = props.isInHiddenArea;
			// const newOrdinal = this._getZoneOrdinal(zone.delegate);
			whitespaceAccessor.changeOneWhitespace(zone.whitespaceId, props.afterViewLineNumber, props.heightInPx);
			consoleObservableLogger.debug(`_layoutZone(whitespaceAccessor=${whitespaceAccessor},id=${id}): zone.isInHiddenArea → ${zone.isInHiddenArea}`);
			// TODO@Alex: change `newOrdinal` too

			this._safeCallOnComputedHeight(zone.delegate, props.heightInPx);
			consoleObservableLogger.debug(`<<< Exiting _layoutZone(whitespaceAccessor=${whitespaceAccessor},id=${id})`);
			this.setShouldRender();

			return true;
		}
		return false;
	}

	public shouldSuppressMouseDownOnViewZone(id: string): boolean {
		if (this._zones.hasOwnProperty(id)) {
			consoleObservableLogger.debug(`>>> Entering shouldSuppressMouseDownOnViewZone(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting shouldSuppressMouseDownOnViewZone(id=${id})`);
			const zone = this._zones[id];
			return Boolean(zone.delegate.suppressMouseDown);
		}
		return false;
	}

	private _heightInPixels(zone: IViewZone): number {
		if (typeof zone.heightInPx === 'number') {
			consoleObservableLogger.debug(`>>> Entering _heightInPixels(zone=${zone})`);
			consoleObservableLogger.debug(`<<< Exiting _heightInPixels(zone=${zone})`);
			return zone.heightInPx;
		}
		if (typeof zone.heightInLines === 'number') {
			return this._lineHeight * zone.heightInLines;
		}
		return this._lineHeight;
	}

	private _minWidthInPixels(zone: IViewZone): number {
		if (typeof zone.minWidthInPx === 'number') {
			consoleObservableLogger.debug(`>>> Entering _minWidthInPixels(zone=${zone})`);
		consoleObservableLogger.debug(`<<< Exiting _minWidthInPixels(zone=${zone})`);
			return zone.minWidthInPx;
		}
		return 0;
	}

	private _safeCallOnComputedHeight(zone: IViewZone, height: number): void {
		if (typeof zone.onComputedHeight === 'function') {
			consoleObservableLogger.debug(`>>> Entering _safeCallOnComputedHeight(zone=${zone},height=${height})`);
			try {
				zone.onComputedHeight(height);
			} catch (e) {
				consoleObservableLogger.error(`Exception in _safeCallOnComputedHeight(zone=${zone},height=${height}): ${(e as Error).message}`, e);
				onUnexpectedError(e);
				consoleObservableLogger.debug(`<<< Exiting _safeCallOnComputedHeight(zone=${zone},height=${height})`);
			}
		}
	}

	private _safeCallOnDomNodeTop(zone: IViewZone, top: number): void {
		if (typeof zone.onDomNodeTop === 'function') {
			consoleObservableLogger.debug(`>>> Entering _safeCallOnDomNodeTop(zone=${zone},top=${top})`);
			try {
				zone.onDomNodeTop(top);
			} catch (e) {
				consoleObservableLogger.error(`Exception in _safeCallOnDomNodeTop(zone=${zone},top=${top}): ${(e as Error).message}`, e);
				onUnexpectedError(e);
				consoleObservableLogger.debug(`<<< Exiting _safeCallOnDomNodeTop(zone=${zone},top=${top})`);
			}
		}
	}

	public prepareRender(ctx: RenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
		// Nothing to read
		consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
	}

	public render(ctx: RestrictedRenderingContext): void {
		const visibleWhitespaces = ctx.viewportData.whitespaceViewportData;
		const visibleZones: { [id: string]: IViewWhitespaceViewportData } = {};

		let hasVisibleZone = false;
		consoleObservableLogger.debug(`render(ctx=${ctx}): hasVisibleZone → ${hasVisibleZone}`);
		for (const visibleWhitespace of visibleWhitespaces) {
			consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
			if (this._zones[visibleWhitespace.id].isInHiddenArea) {
				continue;
			}
			visibleZones[visibleWhitespace.id] = visibleWhitespace;
			consoleObservableLogger.debug(`<<< Exiting render(ctx=${ctx})`);
			hasVisibleZone = true;
		}

		const keys = Object.keys(this._zones);
		consoleObservableLogger.debug(`render(ctx=${ctx}): keys → ${keys}`);
		for (let i = 0, len = keys.length; i < len; i++) {
			const id = keys[i];
			consoleObservableLogger.debug(`render(ctx=${ctx}): id → ${id}`);
			const zone = this._zones[id];

			let newTop = 0;
			consoleObservableLogger.debug(`render(ctx=${ctx}): newTop → ${newTop}`);
			let newHeight = 0;
			consoleObservableLogger.debug(`render(ctx=${ctx}): newHeight → ${newHeight}`);
			let newDisplay = 'none';
			consoleObservableLogger.debug(`render(ctx=${ctx}): newDisplay → ${newDisplay}`);
			if (visibleZones.hasOwnProperty(id)) {
				newTop = visibleZones[id].verticalOffset - ctx.bigNumbersDelta;
				newHeight = visibleZones[id].height;
				newDisplay = 'block';
				// zone is visible
				if (!zone.isVisible) {
					zone.domNode.setAttribute('monaco-visible-view-zone', 'true');
					zone.isVisible = true;
					consoleObservableLogger.debug(`render(ctx=${ctx}): zone.isVisible → ${zone.isVisible}`);
				}
				this._safeCallOnDomNodeTop(zone.delegate, ctx.getScrolledTopFromAbsoluteTop(visibleZones[id].verticalOffset));
			} else {
				if (zone.isVisible) {
					zone.domNode.removeAttribute('monaco-visible-view-zone');
					zone.isVisible = false;
				}
				this._safeCallOnDomNodeTop(zone.delegate, ctx.getScrolledTopFromAbsoluteTop(-1000000));
			}
			zone.domNode.setTop(newTop);
			zone.domNode.setHeight(newHeight);
			zone.domNode.setDisplay(newDisplay);

			if (zone.marginDomNode) {
				zone.marginDomNode.setTop(newTop);
				zone.marginDomNode.setHeight(newHeight);
				zone.marginDomNode.setDisplay(newDisplay);
			}
		}

		if (hasVisibleZone) {
			this.domNode.setWidth(Math.max(ctx.scrollWidth, this._contentWidth));
			this.marginDomNode.setWidth(this._contentLeft);
		}
	}
}

function safeInvoke1Arg(func: Function, arg1: unknown): unknown {
	try {
		return func(arg1);
	} catch (e) {
		consoleObservableLogger.debug(`>>> Entering safeInvoke1Arg(func=${func},arg1=${arg1})`);
		onUnexpectedError(e);
		consoleObservableLogger.error(`Exception in safeInvoke1Arg(func=${func},arg1=${arg1}): ${(e as Error).message}`, e);
		consoleObservableLogger.debug(`<<< Exiting safeInvoke1Arg(func=${func},arg1=${arg1})`);
		return undefined;
	}
}
