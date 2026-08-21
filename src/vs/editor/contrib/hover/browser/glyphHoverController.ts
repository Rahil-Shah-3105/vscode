/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { isModifierKey } from '../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { ICodeEditor, IEditorMouseEvent, IPartialEditorMouseEvent } from '../../../browser/editorBrowser.js';
import { ConfigurationChangedEvent, EditorOption } from '../../../common/config/editorOptions.js';
import { IEditorContribution, IScrollEvent } from '../../../common/editorCommon.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IHoverWidget } from './hoverTypes.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { isMousePositionWithinElement, isTriggerModifierPressed, shouldShowHover } from './hoverUtils.js';
import './hover.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { GlyphHoverWidget } from './glyphHoverWidget.js';

// sticky hover widget which doesn't disappear on focus out and such
const _sticky = false
	// || Boolean("true") // done "weirdly" so that a lint warning prevents you from pushing this
	;

interface IHoverSettings {
	readonly enabled: 'on' | 'off' | 'onKeyboardModifier';
	readonly sticky: boolean;
	readonly hidingDelay: number;
}

interface IHoverState {
	mouseDown: boolean;
}

export class GlyphHoverController extends Disposable implements IEditorContribution {

	public static readonly ID = 'editor.contrib.marginHover';

	public shouldKeepOpenOnEditorMouseMoveOrLeave: boolean = false;

	private readonly _listenersStore = new DisposableStore();

	private _glyphWidget: GlyphHoverWidget | undefined;
	private _mouseMoveEvent: IEditorMouseEvent | undefined;
	private _reactToEditorMouseMoveRunner: RunOnceScheduler;

	private _hoverSettings!: IHoverSettings;
	private _hoverState: IHoverState = {
		mouseDown: false
	};

	constructor(
		private readonly _editor: ICodeEditor,
		@IInstantiationService private readonly _instantiationService: IInstantiationService
	) {
		super();
		this._reactToEditorMouseMoveRunner = this._register(
			new RunOnceScheduler(
				() => this._reactToEditorMouseMove(this._mouseMoveEvent), 0
			)
		);
		this._hookListeners();
		this._register(this._editor.onDidChangeConfiguration((e: ConfigurationChangedEvent) => {
			if (e.hasChanged(EditorOption.hover)) {
				this._unhookListeners();
				this._hookListeners();
			}
		}));
	}

	static get(editor: ICodeEditor): GlyphHoverController | null {
		consoleObservableLogger.debug(`>>> Entering get(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting get(editor=${editor})`);
		return editor.getContribution<GlyphHoverController>(GlyphHoverController.ID);
	}

	private _hookListeners(): void {

		const hoverOpts = this._editor.getOption(EditorOption.hover);
		consoleObservableLogger.debug(`_hookListeners(): hoverOpts → ${hoverOpts}`);
		this._hoverSettings = {
			enabled: hoverOpts.enabled,
			sticky: hoverOpts.sticky,
			hidingDelay: hoverOpts.hidingDelay
		};

		consoleObservableLogger.debug(`_hookListeners(): this._hoverSettings → ${this._hoverSettings}`);
		consoleObservableLogger.debug('>>> Entering _hookListeners()');
		if (hoverOpts.enabled !== 'off') {
			this._listenersStore.add(this._editor.onMouseDown((e: IEditorMouseEvent) => this._onEditorMouseDown(e)));
			this._listenersStore.add(this._editor.onMouseUp(() => this._onEditorMouseUp()));
			this._listenersStore.add(this._editor.onMouseMove((e: IEditorMouseEvent) => this._onEditorMouseMove(e)));
			this._listenersStore.add(this._editor.onKeyDown((e: IKeyboardEvent) => this._onKeyDown(e)));
		} else {
			this._listenersStore.add(this._editor.onMouseMove((e: IEditorMouseEvent) => this._onEditorMouseMove(e)));
			this._listenersStore.add(this._editor.onKeyDown((e: IKeyboardEvent) => this._onKeyDown(e)));
		}

		this._listenersStore.add(this._editor.onMouseLeave((e) => this._onEditorMouseLeave(e)));
		this._listenersStore.add(this._editor.onDidChangeModel(() => {
			this._cancelScheduler();
			this.hideGlyphHover();
		}));
		this._listenersStore.add(this._editor.onDidChangeModelContent(() => this._cancelScheduler()));
		this._listenersStore.add(this._editor.onDidScrollChange((e: IScrollEvent) => this._onEditorScrollChanged(e)));
		consoleObservableLogger.debug('<<< Exiting _hookListeners()');
	}

	private _unhookListeners(): void {
		consoleObservableLogger.debug('>>> Entering _unhookListeners()');
		this._listenersStore.clear();
		consoleObservableLogger.debug('<<< Exiting _unhookListeners()');
	}

	private _cancelScheduler() {
		consoleObservableLogger.debug('>>> Entering _cancelScheduler()');
		this._mouseMoveEvent = undefined;
		this._reactToEditorMouseMoveRunner.cancel();
	}

	private _onEditorScrollChanged(e: IScrollEvent): void {
		if (e.scrollTopChanged || e.scrollLeftChanged) {
			consoleObservableLogger.debug(`>>> Entering _onEditorScrollChanged(e=${e})`);
			this.hideGlyphHover();
			consoleObservableLogger.debug(`<<< Exiting _onEditorScrollChanged(e=${e})`);
		}
	}

	private _onEditorMouseDown(mouseEvent: IEditorMouseEvent): void {
		this._hoverState.mouseDown = true;
		const shouldNotHideCurrentHoverWidget = this._isMouseOnGlyphHoverWidget(mouseEvent);
		if (shouldNotHideCurrentHoverWidget) {
			consoleObservableLogger.debug(`>>> Entering _onEditorMouseDown(mouseEvent=${mouseEvent})`);
			return;
		}
		this.hideGlyphHover();
	}

	private _isMouseOnGlyphHoverWidget(mouseEvent: IPartialEditorMouseEvent): boolean {
		const glyphHoverWidgetNode = this._glyphWidget?.getDomNode();
		consoleObservableLogger.debug(`_isMouseOnGlyphHoverWidget(mouseEvent=${mouseEvent}): glyphHoverWidgetNode → ${glyphHoverWidgetNode}`);
		if (glyphHoverWidgetNode) {
			consoleObservableLogger.debug(`>>> Entering _isMouseOnGlyphHoverWidget(mouseEvent=${mouseEvent})`);
		consoleObservableLogger.debug(`<<< Exiting _isMouseOnGlyphHoverWidget(mouseEvent=${mouseEvent})`);
			return isMousePositionWithinElement(glyphHoverWidgetNode, mouseEvent.event.posx, mouseEvent.event.posy);
		}
		return false;
	}

	private _onEditorMouseUp(): void {
		consoleObservableLogger.debug('>>> Entering _onEditorMouseUp()');
		this._hoverState.mouseDown = false;
		consoleObservableLogger.debug('<<< Exiting _onEditorMouseUp()');
	}

	private _onEditorMouseLeave(mouseEvent: IPartialEditorMouseEvent): void {
		if (this.shouldKeepOpenOnEditorMouseMoveOrLeave) {
			consoleObservableLogger.debug(`>>> Entering _onEditorMouseLeave(mouseEvent=${mouseEvent})`);
			return;
		}

		this._cancelScheduler();
		const shouldNotHideCurrentHoverWidget = this._isMouseOnGlyphHoverWidget(mouseEvent);
		if (shouldNotHideCurrentHoverWidget) {
			return;
		}
		if (_sticky) {
			return;
		}
		this.hideGlyphHover();
		consoleObservableLogger.debug(`_onEditorMouseLeave(mouseEvent=${mouseEvent}): shouldNotHideCurrentHoverWidget → ${shouldNotHideCurrentHoverWidget}`);
	}

	private _shouldNotRecomputeCurrentHoverWidget(mouseEvent: IEditorMouseEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering _shouldNotRecomputeCurrentHoverWidget(mouseEvent=${mouseEvent})`);
		const isHoverSticky = this._hoverSettings.sticky;
		const isMouseOnGlyphHoverWidget = this._isMouseOnGlyphHoverWidget(mouseEvent);
		consoleObservableLogger.debug(`_shouldNotRecomputeCurrentHoverWidget(mouseEvent=${mouseEvent}): isMouseOnGlyphHoverWidget → ${isMouseOnGlyphHoverWidget}`);
		consoleObservableLogger.debug(`<<< Exiting _shouldNotRecomputeCurrentHoverWidget(mouseEvent=${mouseEvent})`);
		return isHoverSticky && isMouseOnGlyphHoverWidget;
	}

	private _onEditorMouseMove(mouseEvent: IEditorMouseEvent): void {
		if (this.shouldKeepOpenOnEditorMouseMoveOrLeave) {
			consoleObservableLogger.debug(`>>> Entering _onEditorMouseMove(mouseEvent=${mouseEvent})`);
			return;
		}

		this._mouseMoveEvent = mouseEvent;
		const shouldNotRecomputeCurrentHoverWidget = this._shouldNotRecomputeCurrentHoverWidget(mouseEvent);
		consoleObservableLogger.debug(`_onEditorMouseMove(mouseEvent=${mouseEvent}): this._mouseMoveEvent → ${this._mouseMoveEvent}`);
		if (shouldNotRecomputeCurrentHoverWidget) {
			this._reactToEditorMouseMoveRunner.cancel();
			return;
		}
		this._reactToEditorMouseMove(mouseEvent);
		consoleObservableLogger.debug(`_onEditorMouseMove(mouseEvent=${mouseEvent}): shouldNotRecomputeCurrentHoverWidget → ${shouldNotRecomputeCurrentHoverWidget}`);
	}

	private _reactToEditorMouseMove(mouseEvent: IEditorMouseEvent | undefined): void {

		if (!mouseEvent) {
			consoleObservableLogger.debug(`>>> Entering _reactToEditorMouseMove(mouseEvent=${mouseEvent})`);
			return;
		}
		if (!shouldShowHover(
			this._hoverSettings.enabled,
			this._editor.getOption(EditorOption.multiCursorModifier),
			mouseEvent
		)) {
			if (_sticky) {
				return;
			}
			this.hideGlyphHover();
			return;
		}
		const glyphWidgetShowsOrWillShow = this._tryShowHoverWidget(mouseEvent);
		if (glyphWidgetShowsOrWillShow) {
			return;
		}
		if (_sticky) {
			return;
		}
		this.hideGlyphHover();
		consoleObservableLogger.debug(`_reactToEditorMouseMove(mouseEvent=${mouseEvent}): glyphWidgetShowsOrWillShow → ${glyphWidgetShowsOrWillShow}`);
	}

	private _tryShowHoverWidget(mouseEvent: IEditorMouseEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering _tryShowHoverWidget(mouseEvent=${mouseEvent})`);
		const glyphWidget: IHoverWidget = this._getOrCreateGlyphWidget();
		consoleObservableLogger.debug(`<<< Exiting _tryShowHoverWidget(mouseEvent=${mouseEvent})`);
		return glyphWidget.showsOrWillShow(mouseEvent);
	}

	private _onKeyDown(e: IKeyboardEvent): void {
		if (!this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering _onKeyDown(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _onKeyDown(e=${e})`);
			return;
		}

		if (this._hoverSettings.enabled === 'onKeyboardModifier'
			&& isTriggerModifierPressed(this._editor.getOption(EditorOption.multiCursorModifier), e)
			&& this._mouseMoveEvent) {
			this._tryShowHoverWidget(this._mouseMoveEvent);
			return;
		}

		if (isModifierKey(e.keyCode)) {
			// Do not hide hover when a modifier key is pressed
			return;
		}
		this.hideGlyphHover();
	}

	public hideGlyphHover(): void {
		if (_sticky) {
			consoleObservableLogger.debug('>>> Entering hideGlyphHover()');
			consoleObservableLogger.debug('<<< Exiting hideGlyphHover()');
			return;
		}
		this._glyphWidget?.hide();
	}

	private _getOrCreateGlyphWidget(): GlyphHoverWidget {
		if (!this._glyphWidget) {
			consoleObservableLogger.debug('>>> Entering _getOrCreateGlyphWidget()');
			consoleObservableLogger.debug('<<< Exiting _getOrCreateGlyphWidget()');
			this._glyphWidget = this._instantiationService.createInstance(GlyphHoverWidget, this._editor);
		}
		return this._glyphWidget;
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._unhookListeners();
		this._listenersStore.dispose();
		this._glyphWidget?.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
