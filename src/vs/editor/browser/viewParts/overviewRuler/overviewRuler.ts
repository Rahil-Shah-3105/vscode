/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { IOverviewRuler } from '../../editorBrowser.js';
import { OverviewRulerPosition, EditorOption } from '../../../common/config/editorOptions.js';
import { ColorZone, OverviewRulerZone, OverviewZoneManager } from '../../../common/viewModel/overviewZoneManager.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ViewEventHandler } from '../../../common/viewEventHandler.js';

/**
 * The overview ruler appears underneath the editor scroll bar and shows things
 * like the cursor, various decorations, etc.
 */
export class OverviewRuler extends ViewEventHandler implements IOverviewRuler {

	private readonly _context: ViewContext;
	private readonly _domNode: FastDomNode<HTMLCanvasElement>;
	private readonly _zoneManager: OverviewZoneManager;

	constructor(context: ViewContext, cssClassName: string) {
		super();
		this._context = context;
		const options = this._context.configuration.options;

		this._domNode = createFastDomNode(document.createElement('canvas'));
		this._domNode.setClassName(cssClassName);
		this._domNode.setPosition('absolute');
		this._domNode.setLayerHinting(true);
		this._domNode.setContain('strict');

		this._zoneManager = new OverviewZoneManager((lineNumber: number) => this._context.viewLayout.getVerticalOffsetForLineNumber(lineNumber));
		this._zoneManager.setDOMWidth(0);
		this._zoneManager.setDOMHeight(0);
		this._zoneManager.setOuterHeight(this._context.viewLayout.getScrollHeight());
		this._zoneManager.setLineHeight(options.get(EditorOption.lineHeight));

		this._zoneManager.setPixelRatio(options.get(EditorOption.pixelRatio));

		this._context.addEventHandler(this);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._context.removeEventHandler(this);
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	// ---- begin view event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const options = this._context.configuration.options;

		if (e.hasChanged(EditorOption.lineHeight)) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			this._zoneManager.setLineHeight(options.get(EditorOption.lineHeight));
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			this._render();
		}

		if (e.hasChanged(EditorOption.pixelRatio)) {
			this._zoneManager.setPixelRatio(options.get(EditorOption.pixelRatio));
			this._domNode.setWidth(this._zoneManager.getDOMWidth());
			this._domNode.setHeight(this._zoneManager.getDOMHeight());
			this._domNode.domNode.width = this._zoneManager.getCanvasWidth();
			this._domNode.domNode.height = this._zoneManager.getCanvasHeight();
			this._render();
		}

		return true;
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		this._render();
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		if (e.scrollHeightChanged) {
			consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
			this._zoneManager.setOuterHeight(e.scrollHeight);
			consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
			this._render();
		}
		return true;
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		this._render();
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return true;
	}

	// ---- end view event handlers

	public getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode.domNode;
	}

	public setLayout(position: OverviewRulerPosition): void {
		this._domNode.setTop(position.top);
		this._domNode.setRight(position.right);

		let hasChanged = false;
		consoleObservableLogger.debug(`setLayout(position=${position}): hasChanged → ${hasChanged}`);
		hasChanged = this._zoneManager.setDOMWidth(position.width) || hasChanged;
		hasChanged = this._zoneManager.setDOMHeight(position.height) || hasChanged;

		if (hasChanged) {
			consoleObservableLogger.debug(`>>> Entering setLayout(position=${position})`);
			this._domNode.setWidth(this._zoneManager.getDOMWidth());
			this._domNode.setHeight(this._zoneManager.getDOMHeight());
			this._domNode.domNode.width = this._zoneManager.getCanvasWidth();
			this._domNode.domNode.height = this._zoneManager.getCanvasHeight();

			this._render();
			consoleObservableLogger.debug(`<<< Exiting setLayout(position=${position})`);
		}
	}

	public setZones(zones: OverviewRulerZone[]): void {
		consoleObservableLogger.debug(`>>> Entering setZones(zones=${zones})`);
		this._zoneManager.setZones(zones);
		this._render();
		consoleObservableLogger.debug(`<<< Exiting setZones(zones=${zones})`);
	}

	private _render(): boolean {
		if (this._zoneManager.getOuterHeight() === 0) {
			consoleObservableLogger.debug('>>> Entering _render()');
			consoleObservableLogger.debug('<<< Exiting _render()');
			return false;
		}

		const width = this._zoneManager.getCanvasWidth();
		consoleObservableLogger.debug(`_render(): width → ${width}`);
		const height = this._zoneManager.getCanvasHeight();
		consoleObservableLogger.debug(`_render(): height → ${height}`);

		const colorZones = this._zoneManager.resolveColorZones();
		consoleObservableLogger.debug(`_render(): colorZones → ${colorZones}`);
		const id2Color = this._zoneManager.getId2Color();
		consoleObservableLogger.debug(`_render(): id2Color → ${id2Color}`);

		const ctx = this._domNode.domNode.getContext('2d')!;
		consoleObservableLogger.debug(`_render(): ctx → ${ctx}`);
		ctx.clearRect(0, 0, width, height);
		if (colorZones.length > 0) {
			this._renderOneLane(ctx, colorZones, id2Color, width);
		}

		return true;
	}

	private _renderOneLane(ctx: CanvasRenderingContext2D, colorZones: ColorZone[], id2Color: string[], width: number): void {

		let currentColorId = 0; // will never match a real color id which is > 0
		consoleObservableLogger.debug(`_renderOneLane(ctx=${ctx},colorZones=${colorZones},id2Color=${id2Color},width=${width}): currentColorId → ${currentColorId}`);
		let currentFrom = 0;
		consoleObservableLogger.debug(`_renderOneLane(ctx=${ctx},colorZones=${colorZones},id2Color=${id2Color},width=${width}): currentFrom → ${currentFrom}`);
		let currentTo = 0;
		consoleObservableLogger.debug(`_renderOneLane(ctx=${ctx},colorZones=${colorZones},id2Color=${id2Color},width=${width}): currentTo → ${currentTo}`);

		for (const zone of colorZones) {
		consoleObservableLogger.debug(`>>> Entering _renderOneLane(ctx=${ctx},colorZones=${colorZones},id2Color=${id2Color},width=${width})`);

			const zoneColorId = zone.colorId;
			const zoneFrom = zone.from;
			const zoneTo = zone.to;

			if (zoneColorId !== currentColorId) {
				if (currentColorId !== 0) {
					ctx.fillRect(0, currentFrom, width, currentTo - currentFrom);
				}

				currentColorId = zoneColorId;
				ctx.fillStyle = id2Color[currentColorId];
				currentFrom = zoneFrom;
				consoleObservableLogger.debug(`_renderOneLane(ctx=${ctx},colorZones=${colorZones},id2Color=${id2Color},width=${width}): ctx.fillStyle → ${ctx.fillStyle}`);
				currentTo = zoneTo;
			} else {
				if (currentTo >= zoneFrom) {
					currentTo = Math.max(currentTo, zoneTo);
				} else {
					ctx.fillRect(0, currentFrom, width, currentTo - currentFrom);
					currentFrom = zoneFrom;
					currentTo = zoneTo;
				}
			}
		}

		consoleObservableLogger.debug(`<<< Exiting _renderOneLane(ctx=${ctx},colorZones=${colorZones},id2Color=${id2Color},width=${width})`);
		ctx.fillRect(0, currentFrom, width, currentTo - currentFrom);

	}
}
