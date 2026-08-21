/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './viewCursors.css';
import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { IntervalTimer, TimeoutTimer } from '../../../../base/common/async.js';
import { ViewPart } from '../../view/viewPart.js';
import { IViewCursorRenderData, ViewCursor, CursorPlurality } from './viewCursor.js';
import { TextEditorCursorBlinkingStyle, TextEditorCursorStyle, EditorOption } from '../../../common/config/editorOptions.js';
import { Position } from '../../../common/core/position.js';
import {
	editorCursorBackground, editorCursorForeground,
	editorMultiCursorPrimaryForeground, editorMultiCursorPrimaryBackground,
	editorMultiCursorSecondaryForeground, editorMultiCursorSecondaryBackground
} from '../../../common/core/editorColorRegistry.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { registerThemingParticipant } from '../../../../platform/theme/common/themeService.js';
import { isHighContrast } from '../../../../platform/theme/common/theme.js';
import { CursorChangeReason } from '../../../common/cursorEvents.js';
import { WindowIntervalTimer, getWindow } from '../../../../base/browser/dom.js';

/**
 * View cursors is a view part responsible for rendering the primary cursor and
 * any secondary cursors that are currently active.
 */
export class ViewCursors extends ViewPart {

	static readonly BLINK_INTERVAL = 500;

	private _readOnly: boolean;
	private _cursorBlinking: TextEditorCursorBlinkingStyle;
	private _cursorStyle: TextEditorCursorStyle;
	private _cursorSmoothCaretAnimation: 'off' | 'explicit' | 'on';
	private _editContextEnabled: boolean;
	private _selectionIsEmpty: boolean;
	private _isComposingInput: boolean;

	private _isVisible: boolean;

	private readonly _domNode: FastDomNode<HTMLElement>;

	private readonly _startCursorBlinkAnimation: TimeoutTimer;
	private readonly _cursorFlatBlinkInterval: IntervalTimer;
	private _blinkingEnabled: boolean;

	private _editorHasFocus: boolean;

	private readonly _primaryCursor: ViewCursor;
	private readonly _secondaryCursors: ViewCursor[];
	private _renderData: IViewCursorRenderData[];

	constructor(context: ViewContext) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);

		const options = this._context.configuration.options;
		this._readOnly = options.get(EditorOption.readOnly);
		this._cursorBlinking = options.get(EditorOption.cursorBlinking);
		this._cursorStyle = options.get(EditorOption.effectiveCursorStyle);
		this._cursorSmoothCaretAnimation = options.get(EditorOption.cursorSmoothCaretAnimation);
		this._editContextEnabled = options.get(EditorOption.effectiveEditContext);
		this._selectionIsEmpty = true;
		this._isComposingInput = false;

		this._isVisible = false;

		this._primaryCursor = new ViewCursor(this._context, CursorPlurality.Single);
		this._secondaryCursors = [];
		this._renderData = [];
		consoleObservableLogger.debug(`constructor(context=${context}): this._selectionIsEmpty → ${this._selectionIsEmpty}`);

		this._domNode = createFastDomNode(document.createElement('div'));
		consoleObservableLogger.debug(`constructor(context=${context}): this._isComposingInput → ${this._isComposingInput}`);
		this._domNode.setAttribute('role', 'presentation');
		this._domNode.setAttribute('aria-hidden', 'true');
		this._updateDomClassName();
		consoleObservableLogger.debug(`constructor(context=${context}): this._isVisible → ${this._isVisible}`);

		this._domNode.appendChild(this._primaryCursor.getDomNode());

		consoleObservableLogger.debug(`constructor(context=${context}): this._secondaryCursors → ${this._secondaryCursors}`);
		this._startCursorBlinkAnimation = new TimeoutTimer();
		this._cursorFlatBlinkInterval = new WindowIntervalTimer();

		this._blinkingEnabled = false;
		consoleObservableLogger.debug(`constructor(context=${context}): this._renderData → ${this._renderData}`);

		this._editorHasFocus = false;
		this._updateBlinking();
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._startCursorBlinkAnimation.dispose();
		this._cursorFlatBlinkInterval.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public getDomNode(): FastDomNode<HTMLElement> {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode;
	}

	// --- begin event handlers

	public override onCompositionStart(e: viewEvents.ViewCompositionStartEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCompositionStart(e=${e})`);
		this._isComposingInput = true;
		this._updateBlinking();
		consoleObservableLogger.debug(`<<< Exiting onCompositionStart(e=${e})`);
		return true;
	}
	public override onCompositionEnd(e: viewEvents.ViewCompositionEndEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCompositionEnd(e=${e})`);
		this._isComposingInput = false;
		this._updateBlinking();
		consoleObservableLogger.debug(`onCompositionEnd(e=${e}): this._isComposingInput → ${this._isComposingInput}`);
		return true;
	}
	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		const options = this._context.configuration.options;

		this._readOnly = options.get(EditorOption.readOnly);
		this._cursorBlinking = options.get(EditorOption.cursorBlinking);
		this._cursorStyle = options.get(EditorOption.effectiveCursorStyle);
		this._cursorSmoothCaretAnimation = options.get(EditorOption.cursorSmoothCaretAnimation);
		this._editContextEnabled = options.get(EditorOption.effectiveEditContext);

		this._updateBlinking();
		this._updateDomClassName();

		this._primaryCursor.onConfigurationChanged(e);
		for (let i = 0, len = this._secondaryCursors.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
			this._secondaryCursors[i].onConfigurationChanged(e);
		}
		return true;
	}
	private _onCursorPositionChanged(position: Position, secondaryPositions: Position[], reason: CursorChangeReason): void {
		const pauseAnimation = (
			this._secondaryCursors.length !== secondaryPositions.length
			|| (this._cursorSmoothCaretAnimation === 'explicit' && reason !== CursorChangeReason.Explicit)
		);
		this._primaryCursor.setPlurality(secondaryPositions.length ? CursorPlurality.MultiPrimary : CursorPlurality.Single);
		this._primaryCursor.onCursorPositionChanged(position, pauseAnimation);
		this._updateBlinking();

		if (this._secondaryCursors.length < secondaryPositions.length) {
			consoleObservableLogger.debug(`>>> Entering _onCursorPositionChanged(position=${position},secondaryPositions=${secondaryPositions},reason=${reason})`);
			// Create new cursors
			const addCnt = secondaryPositions.length - this._secondaryCursors.length;
			for (let i = 0; i < addCnt; i++) {
				const newCursor = new ViewCursor(this._context, CursorPlurality.MultiSecondary);
				consoleObservableLogger.debug(`_onCursorPositionChanged(position=${position},secondaryPositions=${secondaryPositions},reason=${reason}): newCursor → ${newCursor}`);
				this._domNode.domNode.insertBefore(newCursor.getDomNode().domNode, this._primaryCursor.getDomNode().domNode.nextSibling);
				this._secondaryCursors.push(newCursor);
			consoleObservableLogger.debug(`<<< Exiting _onCursorPositionChanged(position=${position},secondaryPositions=${secondaryPositions},reason=${reason})`);
			}
		} else if (this._secondaryCursors.length > secondaryPositions.length) {
			// Remove some cursors
			const removeCnt = this._secondaryCursors.length - secondaryPositions.length;
			for (let i = 0; i < removeCnt; i++) {
				this._domNode.removeChild(this._secondaryCursors[0].getDomNode());
				this._secondaryCursors.splice(0, 1);
			}
		}

		for (let i = 0; i < secondaryPositions.length; i++) {
			this._secondaryCursors[i].onCursorPositionChanged(secondaryPositions[i], pauseAnimation);
		}

	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		const positions: Position[] = [];
		for (let i = 0, len = e.selections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
			positions[i] = e.selections[i].getPosition();
		}
		this._onCursorPositionChanged(positions[0], positions.slice(1), e.reason);

		const selectionIsEmpty = e.selections[0].isEmpty();
		if (this._selectionIsEmpty !== selectionIsEmpty) {
			this._selectionIsEmpty = selectionIsEmpty;
			this._updateDomClassName();
			consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): this._selectionIsEmpty → ${this._selectionIsEmpty}`);
		}

		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): selectionIsEmpty → ${selectionIsEmpty}`);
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
	public override onFocusChanged(e: viewEvents.ViewFocusChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFocusChanged(e=${e})`);
		this._editorHasFocus = e.isFocused;
		this._updateBlinking();
		consoleObservableLogger.debug(`<<< Exiting onFocusChanged(e=${e})`);
		return false;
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
		return true;
	}
	public override onTokensChanged(e: viewEvents.ViewTokensChangedEvent): boolean {
		const shouldRender = (position: Position) => {
			consoleObservableLogger.debug(`>>> Entering onTokensChanged(e=${e})`);
			for (let i = 0, len = e.ranges.length; i < len; i++) {
				consoleObservableLogger.debug(`>>> Entering shouldRender(position=${position})`);
				if (e.ranges[i].fromLineNumber <= position.lineNumber && position.lineNumber <= e.ranges[i].toLineNumber) {
					return true;
				consoleObservableLogger.debug(`<<< Exiting shouldRender(position=${position})`);
				}
			}
			consoleObservableLogger.debug(`<<< Exiting onTokensChanged(e=${e})`);
			return false;
		};
		if (shouldRender(this._primaryCursor.getPosition())) {
			return true;
		}
		for (const secondaryCursor of this._secondaryCursors) {
			if (shouldRender(secondaryCursor.getPosition())) {
				return true;
			}
		}
		return false;
	}
	public override onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return true;
	}

	// --- end event handlers

	// ---- blinking logic

	private _getCursorBlinking(): TextEditorCursorBlinkingStyle {
		// TODO: Remove the following if statement when experimental edit context is made default sole implementation
		if (this._isComposingInput && !this._editContextEnabled) {
			consoleObservableLogger.debug('>>> Entering _getCursorBlinking()');
			// avoid double cursors
			consoleObservableLogger.debug('<<< Exiting _getCursorBlinking()');
			return TextEditorCursorBlinkingStyle.Hidden;
		}
		if (!this._editorHasFocus) {
			return TextEditorCursorBlinkingStyle.Hidden;
		}
		if (this._readOnly) {
			return TextEditorCursorBlinkingStyle.Solid;
		}
		return this._cursorBlinking;
	}

	private _updateBlinking(): void {
		this._startCursorBlinkAnimation.cancel();
		this._cursorFlatBlinkInterval.cancel();

		const blinkingStyle = this._getCursorBlinking();
		consoleObservableLogger.debug(`_updateBlinking(): blinkingStyle → ${blinkingStyle}`);

		// hidden and solid are special as they involve no animations
		const isHidden = (blinkingStyle === TextEditorCursorBlinkingStyle.Hidden);
		consoleObservableLogger.debug(`_updateBlinking(): isHidden → ${isHidden}`);
		const isSolid = (blinkingStyle === TextEditorCursorBlinkingStyle.Solid);
		consoleObservableLogger.debug(`_updateBlinking(): isSolid → ${isSolid}`);

		if (isHidden) {
			consoleObservableLogger.debug('>>> Entering _updateBlinking()');
			consoleObservableLogger.debug('<<< Exiting _updateBlinking()');
			this._hide();
		} else {
			this._show();
		}

		this._blinkingEnabled = false;
		this._updateDomClassName();
		consoleObservableLogger.debug(`_updateBlinking(): this._blinkingEnabled → ${this._blinkingEnabled}`);

		if (!isHidden && !isSolid) {
			if (blinkingStyle === TextEditorCursorBlinkingStyle.Blink) {
				// flat blinking is handled by JavaScript to save battery life due to Chromium step timing issue https://bugs.chromium.org/p/chromium/issues/detail?id=361587
				this._cursorFlatBlinkInterval.cancelAndSet(() => {
					if (this._isVisible) {
						this._hide();
					} else {
						this._show();
					}
				}, ViewCursors.BLINK_INTERVAL, getWindow(this._domNode.domNode));
			} else {
				this._startCursorBlinkAnimation.setIfNotSet(() => {
					this._blinkingEnabled = true;
					this._updateDomClassName();
				}, ViewCursors.BLINK_INTERVAL);
			}
		}
	}

	// --- end blinking logic

	private _updateDomClassName(): void {
		consoleObservableLogger.debug('>>> Entering _updateDomClassName()');
		this._domNode.setClassName(this._getClassName());
		consoleObservableLogger.debug('<<< Exiting _updateDomClassName()');
	}

	private _getClassName(): string {
		let result = 'cursors-layer';
		consoleObservableLogger.debug(`_getClassName(): result → ${result}`);
		consoleObservableLogger.debug('>>> Entering _getClassName()');
		if (!this._selectionIsEmpty) {
			result += ' has-selection';
		}
		switch (this._cursorStyle) {
			case TextEditorCursorStyle.Line:
				result += ' cursor-line-style';
				break;
			case TextEditorCursorStyle.Block:
				result += ' cursor-block-style';
				break;
			case TextEditorCursorStyle.Underline:
				result += ' cursor-underline-style';
				break;
			case TextEditorCursorStyle.LineThin:
				result += ' cursor-line-thin-style';
				break;
			case TextEditorCursorStyle.BlockOutline:
				result += ' cursor-block-outline-style';
				break;
			case TextEditorCursorStyle.UnderlineThin:
				result += ' cursor-underline-thin-style';
				break;
			default:
				result += ' cursor-line-style';
		}
		if (this._blinkingEnabled) {
			switch (this._getCursorBlinking()) {
				case TextEditorCursorBlinkingStyle.Blink:
					result += ' cursor-blink';
					break;
				case TextEditorCursorBlinkingStyle.Smooth:
					result += ' cursor-smooth';
					break;
				case TextEditorCursorBlinkingStyle.Phase:
					result += ' cursor-phase';
					break;
				case TextEditorCursorBlinkingStyle.Expand:
					result += ' cursor-expand';
					break;
				case TextEditorCursorBlinkingStyle.Solid:
					result += ' cursor-solid';
					break;
				default:
					result += ' cursor-solid';
			}
		} else {
			result += ' cursor-solid';
		}
		if (this._cursorSmoothCaretAnimation === 'on' || this._cursorSmoothCaretAnimation === 'explicit') {
			result += ' cursor-smooth-caret-animation';
		}
		consoleObservableLogger.debug('<<< Exiting _getClassName()');
		return result;
	}

	private _show(): void {
		this._primaryCursor.show();
		for (let i = 0, len = this._secondaryCursors.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering _show()');
			this._secondaryCursors[i].show();
		}
		this._isVisible = true;
		consoleObservableLogger.debug(`_show(): this._isVisible → ${this._isVisible}`);
	}

	private _hide(): void {
		this._primaryCursor.hide();
		for (let i = 0, len = this._secondaryCursors.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering _hide()');
			this._secondaryCursors[i].hide();
		}
		this._isVisible = false;
		consoleObservableLogger.debug(`_hide(): this._isVisible → ${this._isVisible}`);
	}

	// ---- IViewPart implementation

	public prepareRender(ctx: RenderingContext): void {
		this._primaryCursor.prepareRender(ctx);
		for (let i = 0, len = this._secondaryCursors.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
			this._secondaryCursors[i].prepareRender(ctx);
			consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
		}
	}

	public render(ctx: RestrictedRenderingContext): void {
		const renderData: IViewCursorRenderData[] = [];
		let renderDataLen = 0;

		const primaryRenderData = this._primaryCursor.render(ctx);
		consoleObservableLogger.debug(`render(ctx=${ctx}): primaryRenderData → ${primaryRenderData}`);
		if (primaryRenderData) {
			consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
			renderData[renderDataLen++] = primaryRenderData;
		}

		for (let i = 0, len = this._secondaryCursors.length; i < len; i++) {
			const secondaryRenderData = this._secondaryCursors[i].render(ctx);
			consoleObservableLogger.debug(`render(ctx=${ctx}): secondaryRenderData → ${secondaryRenderData}`);
			if (secondaryRenderData) {
				renderData[renderDataLen++] = secondaryRenderData;
			}
		}

		this._renderData = renderData;
		consoleObservableLogger.debug(`render(ctx=${ctx}): this._renderData → ${this._renderData}`);
	}

	public getLastRenderData(): IViewCursorRenderData[] {
		consoleObservableLogger.debug('>>> Entering getLastRenderData()');
		consoleObservableLogger.debug('<<< Exiting getLastRenderData()');
		return this._renderData;
	}
}

registerThemingParticipant((theme, collector) => {
	type CursorTheme = {
		foreground: string;
		background: string;
		class: string;
	};

	const cursorThemes: CursorTheme[] = [
		{ class: '.cursor', foreground: editorCursorForeground, background: editorCursorBackground },
		{ class: '.cursor-primary', foreground: editorMultiCursorPrimaryForeground, background: editorMultiCursorPrimaryBackground },
		{ class: '.cursor-secondary', foreground: editorMultiCursorSecondaryForeground, background: editorMultiCursorSecondaryBackground },
	];

	for (const cursorTheme of cursorThemes) {
		const caret = theme.getColor(cursorTheme.foreground);
		if (caret) {
			let caretBackground = theme.getColor(cursorTheme.background);
			if (!caretBackground) {
				caretBackground = caret.opposite();
			}
			collector.addRule(`.monaco-editor .cursors-layer ${cursorTheme.class} { background-color: ${caret}; border-color: ${caret}; color: ${caretBackground}; }`);
			if (isHighContrast(theme.type)) {
				collector.addRule(`.monaco-editor .cursors-layer.has-selection ${cursorTheme.class} { border-left: 1px solid ${caretBackground}; border-right: 1px solid ${caretBackground}; }`);
			}
		}
	}
});
