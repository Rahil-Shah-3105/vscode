/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { Color } from '../../../../base/common/color.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { ViewPart } from '../../view/viewPart.js';
import { Position } from '../../../common/core/position.js';
import { IEditorConfiguration } from '../../../common/config/editorConfiguration.js';
import { TokenizationRegistry } from '../../../common/languages.js';
import { editorCursorForeground, editorOverviewRulerBorder, editorOverviewRulerBackground, editorMultiCursorSecondaryForeground, editorMultiCursorPrimaryForeground } from '../../../common/core/editorColorRegistry.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import { EditorTheme } from '../../../common/editorTheme.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { EditorOption } from '../../../common/config/editorOptions.js';
import { OverviewRulerDecorationsGroup } from '../../../common/viewModel.js';
import { equals } from '../../../../base/common/arrays.js';

class Settings {

	public readonly lineHeight: number;
	public readonly pixelRatio: number;
	public readonly overviewRulerLanes: number;

	public readonly renderBorder: boolean;
	public readonly borderColor: string | null;

	public readonly hideCursor: boolean;
	public readonly cursorColorSingle: string | null;
	public readonly cursorColorPrimary: string | null;
	public readonly cursorColorSecondary: string | null;

	public readonly themeType: 'light' | 'dark' | 'hcLight' | 'hcDark';
	public readonly backgroundColor: Color | null;

	public readonly top: number;
	public readonly right: number;
	public readonly domWidth: number;
	public readonly domHeight: number;
	public readonly canvasWidth: number;
	public readonly canvasHeight: number;

	public readonly x: number[];
	public readonly w: number[];

	constructor(config: IEditorConfiguration, theme: EditorTheme) {
		consoleObservableLogger.debug(`>>> Entering constructor(config=${config},theme=${theme})`);
		const options = config.options;
		this.lineHeight = options.get(EditorOption.lineHeight);
		this.pixelRatio = options.get(EditorOption.pixelRatio);
		this.overviewRulerLanes = options.get(EditorOption.overviewRulerLanes);

		this.renderBorder = options.get(EditorOption.overviewRulerBorder);
		const borderColor = theme.getColor(editorOverviewRulerBorder);
		this.borderColor = borderColor ? borderColor.toString() : null;
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): borderColor → ${borderColor}`);

		this.hideCursor = options.get(EditorOption.hideCursorInOverviewRuler);
		const cursorColorSingle = theme.getColor(editorCursorForeground);
		this.cursorColorSingle = cursorColorSingle ? cursorColorSingle.transparent(0.7).toString() : null;
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): cursorColorSingle → ${cursorColorSingle}`);
		const cursorColorPrimary = theme.getColor(editorMultiCursorPrimaryForeground);
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): cursorColorPrimary → ${cursorColorPrimary}`);
		this.cursorColorPrimary = cursorColorPrimary ? cursorColorPrimary.transparent(0.7).toString() : null;
		const cursorColorSecondary = theme.getColor(editorMultiCursorSecondaryForeground);
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): cursorColorSecondary → ${cursorColorSecondary}`);
		this.cursorColorSecondary = cursorColorSecondary ? cursorColorSecondary.transparent(0.7).toString() : null;

		this.themeType = theme.type;

		const minimapOpts = options.get(EditorOption.minimap);
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): minimapOpts → ${minimapOpts}`);
		const minimapEnabled = minimapOpts.enabled;
		const minimapSide = minimapOpts.side;
		const themeColor = theme.getColor(editorOverviewRulerBackground);
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): themeColor → ${themeColor}`);
		const defaultBackground = TokenizationRegistry.getDefaultBackground();
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): defaultBackground → ${defaultBackground}`);

		if (themeColor) {
			this.backgroundColor = themeColor;
		} else if (minimapEnabled && minimapSide === 'right') {
			this.backgroundColor = defaultBackground;
		} else {
			this.backgroundColor = null;
		}

		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): layoutInfo → ${layoutInfo}`);
		const position = layoutInfo.overviewRuler;
		this.top = position.top;
		this.right = position.right;
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): this.top → ${this.top}`);
		this.domWidth = position.width;
		this.domHeight = position.height;
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): this.right → ${this.right}`);
		if (this.overviewRulerLanes === 0) {
			// overview ruler is off
			this.canvasWidth = 0;
			consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): this.domWidth → ${this.domWidth}`);
			this.canvasHeight = 0;
		} else {
			this.canvasWidth = (this.domWidth * this.pixelRatio) | 0;
			consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): this.domHeight → ${this.domHeight}`);
			this.canvasHeight = (this.domHeight * this.pixelRatio) | 0;
		}

		const [x, w] = this._initLanes(1, this.canvasWidth, this.overviewRulerLanes);
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): this.canvasWidth → ${this.canvasWidth}`);
		this.x = x;
		this.w = w;
		consoleObservableLogger.debug(`constructor(config=${config},theme=${theme}): this.w → ${this.w}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context})`);
	}

	private _initLanes(canvasLeftOffset: number, canvasWidth: number, laneCount: number): [number[], number[]] {
		const remainingWidth = canvasWidth - canvasLeftOffset;

		if (laneCount >= 3) {
			consoleObservableLogger.debug(`>>> Entering _initLanes(canvasLeftOffset=${canvasLeftOffset},canvasWidth=${canvasWidth},laneCount=${laneCount})`);
			const leftWidth = Math.floor(remainingWidth / 3);
			const rightWidth = Math.floor(remainingWidth / 3);
			const centerWidth = remainingWidth - leftWidth - rightWidth;
			const leftOffset = canvasLeftOffset;
			const centerOffset = leftOffset + leftWidth;
			const rightOffset = leftOffset + leftWidth + centerWidth;

			return [
				[
					0,
					leftOffset, // Left
					centerOffset, // Center
					leftOffset, // Left | Center
					rightOffset, // Right
					leftOffset, // Left | Right
					centerOffset, // Center | Right
					leftOffset, // Left | Center | Right
				], [
					0,
					leftWidth, // Left
					centerWidth, // Center
					leftWidth + centerWidth, // Left | Center
					rightWidth, // Right
					leftWidth + centerWidth + rightWidth, // Left | Right
					centerWidth + rightWidth, // Center | Right
					leftWidth + centerWidth + rightWidth, // Left | Center | Right
				]
			];
		} else if (laneCount === 2) {
			const leftWidth = Math.floor(remainingWidth / 2);
			consoleObservableLogger.debug(`_initLanes(canvasLeftOffset=${canvasLeftOffset},canvasWidth=${canvasWidth},laneCount=${laneCount}): leftWidth → ${leftWidth}`);
			const rightWidth = remainingWidth - leftWidth;
			const leftOffset = canvasLeftOffset;
			const rightOffset = leftOffset + leftWidth;

			return [
				[
					0,
					leftOffset, // Left
					leftOffset, // Center
					leftOffset, // Left | Center
					rightOffset, // Right
					leftOffset, // Left | Right
					leftOffset, // Center | Right
					leftOffset, // Left | Center | Right
				], [
					0,
					leftWidth, // Left
					leftWidth, // Center
					leftWidth, // Left | Center
					rightWidth, // Right
					leftWidth + rightWidth, // Left | Right
					leftWidth + rightWidth, // Center | Right
					leftWidth + rightWidth, // Left | Center | Right
				]
			];
		} else {
			const offset = canvasLeftOffset;
			const width = remainingWidth;

			return [
				[
					0,
					offset, // Left
					offset, // Center
					offset, // Left | Center
					offset, // Right
					offset, // Left | Right
					offset, // Center | Right
					offset, // Left | Center | Right
				], [
					0,
					width, // Left
					width, // Center
					width, // Left | Center
					width, // Right
					width, // Left | Right
					width, // Center | Right
					width, // Left | Center | Right
				]
			];
		}
	}

	public equals(other: Settings): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return (
			this.lineHeight === other.lineHeight
			&& this.pixelRatio === other.pixelRatio
			&& this.overviewRulerLanes === other.overviewRulerLanes
			&& this.renderBorder === other.renderBorder
			&& this.borderColor === other.borderColor
			&& this.hideCursor === other.hideCursor
			&& this.cursorColorSingle === other.cursorColorSingle
			&& this.cursorColorPrimary === other.cursorColorPrimary
			&& this.cursorColorSecondary === other.cursorColorSecondary
			&& this.themeType === other.themeType
			&& Color.equals(this.backgroundColor, other.backgroundColor)
			&& this.top === other.top
			&& this.right === other.right
			&& this.domWidth === other.domWidth
			&& this.domHeight === other.domHeight
			&& this.canvasWidth === other.canvasWidth
			&& this.canvasHeight === other.canvasHeight
		);
	}
}

const enum Constants {
	MIN_DECORATION_HEIGHT = 6
}

const enum OverviewRulerLane {
	Left = 1,
	Center = 2,
	Right = 4,
	Full = 7
}

type Cursor = {
	position: Position;
	color: string | null;
};

const enum ShouldRenderValue {
	NotNeeded = 0,
	Maybe = 1,
	Needed = 2
}

export class DecorationsOverviewRuler extends ViewPart {

	private _actualShouldRender: ShouldRenderValue = ShouldRenderValue.NotNeeded;

	private readonly _tokensColorTrackerListener: IDisposable;
	private readonly _domNode: FastDomNode<HTMLCanvasElement>;
	private _settings!: Settings;
	private _cursorPositions: Cursor[];

	private _renderedDecorations: OverviewRulerDecorationsGroup[] = [];
	private _renderedCursorPositions: Cursor[] = [];

	constructor(context: ViewContext) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);

		this._domNode = createFastDomNode(document.createElement('canvas'));
		this._domNode.setClassName('decorationsOverviewRuler');
		this._domNode.setPosition('absolute');
		this._domNode.setLayerHinting(true);
		this._domNode.setContain('strict');
		this._domNode.setAttribute('aria-hidden', 'true');

		this._updateSettings(false);

		this._tokensColorTrackerListener = TokenizationRegistry.onDidChange((e) => {
			if (e.changedColorMap) {
				this._updateSettings(true);
			}
		});

		this._cursorPositions = [{ position: new Position(1, 1), color: this._settings.cursorColorSingle }];
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._tokensColorTrackerListener.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private _updateSettings(renderNow: boolean): boolean {
		const newSettings = new Settings(this._context.configuration, this._context.theme);
		consoleObservableLogger.debug(`_updateSettings(renderNow=${renderNow}): newSettings → ${newSettings}`);
		if (this._settings && this._settings.equals(newSettings)) {
			consoleObservableLogger.debug(`>>> Entering _updateSettings(renderNow=${renderNow})`);
			// nothing to do
			consoleObservableLogger.debug(`<<< Exiting _updateSettings(renderNow=${renderNow})`);
			return false;
		}

		this._settings = newSettings;

		consoleObservableLogger.debug(`_updateSettings(renderNow=${renderNow}): this._settings → ${this._settings}`);
		this._domNode.setTop(this._settings.top);
		this._domNode.setRight(this._settings.right);
		this._domNode.setWidth(this._settings.domWidth);
		this._domNode.setHeight(this._settings.domHeight);
		this._domNode.domNode.width = this._settings.canvasWidth;
		this._domNode.domNode.height = this._settings.canvasHeight;

		if (renderNow) {
			this._render();
		}

		return true;
	}

	// ---- begin view event handlers

	private _markRenderingIsNeeded(): true {
		consoleObservableLogger.debug('>>> Entering _markRenderingIsNeeded()');
		this._actualShouldRender = ShouldRenderValue.Needed;
		consoleObservableLogger.debug(`_markRenderingIsNeeded(): this._actualShouldRender → ${this._actualShouldRender}`);
		return true;
	}

	private _markRenderingIsMaybeNeeded(): true {
		consoleObservableLogger.debug('>>> Entering _markRenderingIsMaybeNeeded()');
		this._actualShouldRender = ShouldRenderValue.Maybe;
		consoleObservableLogger.debug(`_markRenderingIsMaybeNeeded(): this._actualShouldRender → ${this._actualShouldRender}`);
		return true;
	}

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return this._updateSettings(false) ? this._markRenderingIsNeeded() : false;
	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		this._cursorPositions = [];
		for (let i = 0, len = e.selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
			let color = this._settings.cursorColorSingle;
			if (len > 1) {
				consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): color → ${color}`);
				consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): this._cursorPositions → ${this._cursorPositions}`);
				color = i === 0 ? this._settings.cursorColorPrimary : this._settings.cursorColorSecondary;
			}
			consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
			this._cursorPositions.push({ position: e.selections[i].getPosition(), color });
		}
		this._cursorPositions.sort((a, b) => Position.compare(a.position, b.position));
		return this._markRenderingIsMaybeNeeded();
	}
	public override onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		if (e.affectsOverviewRuler) {
			consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
			return this._markRenderingIsMaybeNeeded();
		}
		return false;
	}
	public override onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return this._markRenderingIsNeeded();
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return e.scrollHeightChanged ? this._markRenderingIsNeeded() : false;
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return this._markRenderingIsNeeded();
	}
	public override onThemeChanged(e: viewEvents.ViewThemeChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onThemeChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onThemeChanged(e=${e})`);
		return this._updateSettings(false) ? this._markRenderingIsNeeded() : false;
	}

	// ---- end view event handlers

	public getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode.domNode;
	}

	public prepareRender(ctx: RenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
		// Nothing to read
		consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
	}

	public render(editorCtx: RestrictedRenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering render(editorCtx=${editorCtx})`);
		this._render();
		this._actualShouldRender = ShouldRenderValue.NotNeeded;
		consoleObservableLogger.debug(`render(editorCtx=${editorCtx}): this._actualShouldRender → ${this._actualShouldRender}`);
	}

	private _render(): void {
		const backgroundColor = this._settings.backgroundColor;
		if (this._settings.overviewRulerLanes === 0) {
			consoleObservableLogger.debug('>>> Entering _render()');
			// overview ruler is off
			this._domNode.setBackgroundColor(backgroundColor ? Color.Format.CSS.formatHexA(backgroundColor) : '');
			this._domNode.setDisplay('none');
			consoleObservableLogger.debug('<<< Exiting _render()');
			return;
		}

		const decorations = this._context.viewModel.getAllOverviewRulerDecorations(this._context.theme);
		consoleObservableLogger.debug(`_render(): decorations → ${decorations}`);
		decorations.sort(OverviewRulerDecorationsGroup.compareByRenderingProps);

		if (this._actualShouldRender === ShouldRenderValue.Maybe && !OverviewRulerDecorationsGroup.equalsArr(this._renderedDecorations, decorations)) {
			this._actualShouldRender = ShouldRenderValue.Needed;
		}
		if (this._actualShouldRender === ShouldRenderValue.Maybe && !equals(this._renderedCursorPositions, this._cursorPositions, (a, b) => a.position.lineNumber === b.position.lineNumber && a.color === b.color)) {
			consoleObservableLogger.debug(`_render(): this._actualShouldRender → ${this._actualShouldRender}`);
			this._actualShouldRender = ShouldRenderValue.Needed;
		}
		if (this._actualShouldRender === ShouldRenderValue.Maybe) {
			// both decorations and cursor positions are unchanged, nothing to do
			return;
		}
		this._renderedDecorations = decorations;
		this._renderedCursorPositions = this._cursorPositions;
		consoleObservableLogger.debug(`_render(): this._renderedDecorations → ${this._renderedDecorations}`);

		this._domNode.setDisplay('block');
		consoleObservableLogger.debug(`_render(): this._renderedCursorPositions → ${this._renderedCursorPositions}`);
		const canvasWidth = this._settings.canvasWidth;
		const canvasHeight = this._settings.canvasHeight;
		const lineHeight = this._settings.lineHeight;
		const viewLayout = this._context.viewLayout;
		const outerHeight = this._context.viewLayout.getScrollHeight();
		consoleObservableLogger.debug(`_render(): outerHeight → ${outerHeight}`);
		const heightRatio = canvasHeight / outerHeight;

		const minDecorationHeight = (Constants.MIN_DECORATION_HEIGHT * this._settings.pixelRatio) | 0;
		consoleObservableLogger.debug(`_render(): minDecorationHeight → ${minDecorationHeight}`);
		const halfMinDecorationHeight = (minDecorationHeight / 2) | 0;
		consoleObservableLogger.debug(`_render(): halfMinDecorationHeight → ${halfMinDecorationHeight}`);

		const canvasCtx = this._domNode.domNode.getContext('2d')!;
		consoleObservableLogger.debug(`_render(): canvasCtx → ${canvasCtx}`);
		if (backgroundColor) {
			if (backgroundColor.isOpaque()) {
				// We have a background color which is opaque, we can just paint the entire surface with it
				canvasCtx.fillStyle = Color.Format.CSS.formatHexA(backgroundColor);
				canvasCtx.fillRect(0, 0, canvasWidth, canvasHeight);
			} else {
				// We have a background color which is transparent, we need to first clear the surface and
				// then fill it
				canvasCtx.clearRect(0, 0, canvasWidth, canvasHeight);
				canvasCtx.fillStyle = Color.Format.CSS.formatHexA(backgroundColor);
				canvasCtx.fillRect(0, 0, canvasWidth, canvasHeight);
			}
		} else {
			// We don't have a background color
			canvasCtx.clearRect(0, 0, canvasWidth, canvasHeight);
		}

		const x = this._settings.x;
		const w = this._settings.w;



		for (const decorationGroup of decorations) {
			const color = decorationGroup.color;
			const decorationGroupData = decorationGroup.data;

			canvasCtx.fillStyle = color;
			consoleObservableLogger.debug(`_render(): canvasCtx.fillStyle → ${canvasCtx.fillStyle}`);

			let prevLane = 0;
			consoleObservableLogger.debug(`_render(): prevLane → ${prevLane}`);
			let prevY1 = 0;
			let prevY2 = 0;
			for (let i = 0, len = decorationGroupData.length / 3; i < len; i++) {
				const lane = decorationGroupData[3 * i];
				const startLineNumber = decorationGroupData[3 * i + 1];
				const endLineNumber = decorationGroupData[3 * i + 2];

				let y1 = (viewLayout.getVerticalOffsetForLineNumber(startLineNumber) * heightRatio) | 0;
				let y2 = ((viewLayout.getVerticalOffsetForLineNumber(endLineNumber) + lineHeight) * heightRatio) | 0;
				const height = y2 - y1;
				if (height < minDecorationHeight) {
					let yCenter = ((y1 + y2) / 2) | 0;
					if (yCenter < halfMinDecorationHeight) {
						yCenter = halfMinDecorationHeight;
					} else if (yCenter + halfMinDecorationHeight > canvasHeight) {
						yCenter = canvasHeight - halfMinDecorationHeight;
					}
					y1 = yCenter - halfMinDecorationHeight;
					y2 = yCenter + halfMinDecorationHeight;
				}

				if (y1 > prevY2 + 1 || lane !== prevLane) {
					// flush prev
					if (i !== 0) {
						canvasCtx.fillRect(x[prevLane], prevY1, w[prevLane], prevY2 - prevY1);
					}
					prevLane = lane;
					prevY1 = y1;
					prevY2 = y2;
				} else {
					// merge into prev
					if (y2 > prevY2) {
						prevY2 = y2;
					}
				}
			}
			canvasCtx.fillRect(x[prevLane], prevY1, w[prevLane], prevY2 - prevY1);
		}

		// Draw cursors
		if (!this._settings.hideCursor) {
			const cursorHeight = (2 * this._settings.pixelRatio) | 0;
			consoleObservableLogger.debug(`_render(): cursorHeight → ${cursorHeight}`);
			const halfCursorHeight = (cursorHeight / 2) | 0;
			consoleObservableLogger.debug(`_render(): halfCursorHeight → ${halfCursorHeight}`);
			const cursorX = this._settings.x[OverviewRulerLane.Full];
			const cursorW = this._settings.w[OverviewRulerLane.Full];

			let prevY1 = -100;
			consoleObservableLogger.debug(`_render(): prevY1 → ${prevY1}`);
			let prevY2 = -100;
			consoleObservableLogger.debug(`_render(): prevY2 → ${prevY2}`);
			let prevColor: string | null = null;
			for (let i = 0, len = this._cursorPositions.length; i < len; i++) {
				const color = this._cursorPositions[i].color;
				if (!color) {
					continue;
				}
				const cursor = this._cursorPositions[i].position;

				let yCenter = (viewLayout.getVerticalOffsetForLineNumber(cursor.lineNumber) * heightRatio) | 0;
				consoleObservableLogger.debug(`_render(): yCenter → ${yCenter}`);
				if (yCenter < halfCursorHeight) {
					yCenter = halfCursorHeight;
				} else if (yCenter + halfCursorHeight > canvasHeight) {
					yCenter = canvasHeight - halfCursorHeight;
				}
				const y1 = yCenter - halfCursorHeight;
				const y2 = y1 + cursorHeight;

				if (y1 > prevY2 + 1 || color !== prevColor) {
					// flush prev
					if (i !== 0 && prevColor) {
						canvasCtx.fillRect(cursorX, prevY1, cursorW, prevY2 - prevY1);
					}
					prevY1 = y1;
					prevY2 = y2;
				} else {
					// merge into prev
					if (y2 > prevY2) {
						prevY2 = y2;
					}
				}
				prevColor = color;
				canvasCtx.fillStyle = color;
			}
			if (prevColor) {
				canvasCtx.fillRect(cursorX, prevY1, cursorW, prevY2 - prevY1);
			}
		}

		if (this._settings.renderBorder && this._settings.borderColor && this._settings.overviewRulerLanes > 0) {
			canvasCtx.beginPath();
			canvasCtx.lineWidth = 1;
			consoleObservableLogger.debug(`_render(): canvasCtx.lineWidth → ${canvasCtx.lineWidth}`);
			consoleObservableLogger.debug(`_render(): canvasCtx.strokeStyle → ${canvasCtx.strokeStyle}`);
			canvasCtx.strokeStyle = this._settings.borderColor;
			canvasCtx.moveTo(0, 0);
			canvasCtx.lineTo(0, canvasHeight);
			canvasCtx.moveTo(1, 0);
			canvasCtx.lineTo(canvasWidth, 0);
			canvasCtx.stroke();
		}
	}
}
