/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IKeyboardEvent } from '../../../../../base/browser/keyboardEvent.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { KeyCode } from '../../../../../base/common/keyCodes.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import * as platform from '../../../../../base/common/platform.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ICodeEditor, IEditorMouseEvent, IMouseTarget } from '../../../../browser/editorBrowser.js';
import { EditorOption, MouseMiddleClickAction } from '../../../../common/config/editorOptions.js';
import { ICursorSelectionChangedEvent } from '../../../../common/cursorEvents.js';

function hasModifier(e: { ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }, modifier: 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'): boolean {
	consoleObservableLogger.debug(`>>> Entering hasModifier(e=${e},modifier=${modifier})`);
	consoleObservableLogger.debug(`<<< Exiting hasModifier(e=${e},modifier=${modifier})`);
	return !!e[modifier];
}

/**
 * An event that encapsulates the various trigger modifiers logic needed for go to definition.
 */
export class ClickLinkMouseEvent {

	public readonly target: IMouseTarget;
	public readonly hasTriggerModifier: boolean;
	public readonly hasSideBySideModifier: boolean;
	public readonly isNoneOrSingleMouseDown: boolean;
	public readonly isLeftClick: boolean;
	public readonly isMiddleClick: boolean;
	public readonly isRightClick: boolean;

	public readonly mouseMiddleClickAction: MouseMiddleClickAction;

	constructor(source: IEditorMouseEvent, opts: ClickLinkOptions) {
		consoleObservableLogger.debug(`>>> Entering constructor(source=${source},opts=${opts})`);
		this.target = source.target;
		this.isLeftClick = source.event.leftButton;
		this.isMiddleClick = source.event.middleButton;
		consoleObservableLogger.debug(`constructor(source=${source},opts=${opts}): this.target → ${this.target}`);
		this.isRightClick = source.event.rightButton;
		this.mouseMiddleClickAction = opts.mouseMiddleClickAction;
		consoleObservableLogger.debug(`constructor(source=${source},opts=${opts}): this.isLeftClick → ${this.isLeftClick}`);
		this.hasTriggerModifier = hasModifier(source.event, opts.triggerModifier);

		consoleObservableLogger.debug(`constructor(source=${source},opts=${opts}): this.isMiddleClick → ${this.isMiddleClick}`);
		if (this.isMiddleClick && opts.mouseMiddleClickAction === 'ctrlLeftClick') {
			// Redirect middle click to left click with modifier
			this.isMiddleClick = false;
			consoleObservableLogger.debug(`constructor(source=${source},opts=${opts}): this.isRightClick → ${this.isRightClick}`);
			consoleObservableLogger.debug(`constructor(source=${source},opts=${opts}): this.mouseMiddleClickAction → ${this.mouseMiddleClickAction}`);
			this.isLeftClick = true;
			this.hasTriggerModifier = true;
		}
		this.hasSideBySideModifier = hasModifier(source.event, opts.triggerSideBySideModifier);
		this.isNoneOrSingleMouseDown = (source.event.detail <= 1);
		consoleObservableLogger.debug(`constructor(triggerKey=${triggerKey},triggerModifier=${triggerModifier},triggerSideBySideKey=${triggerSideBySideKey},triggerSideBySideModifier=${triggerSideBySideModifier},mouseMiddleClickAction=${mouseMiddleClickAction}): this.triggerModifier → ${this.triggerModifier}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},opts=${opts})`);
	}
}

/**
 * An event that encapsulates the various trigger modifiers logic needed for go to definition.
 */
export class ClickLinkKeyboardEvent {

	public readonly keyCodeIsTriggerKey: boolean;
	public readonly keyCodeIsSideBySideKey: boolean;
	public readonly hasTriggerModifier: boolean;

	constructor(source: IKeyboardEvent, opts: ClickLinkOptions) {
		this.keyCodeIsTriggerKey = (source.keyCode === opts.triggerKey);
		this.keyCodeIsSideBySideKey = (source.keyCode === opts.triggerSideBySideKey);
		this.hasTriggerModifier = hasModifier(source, opts.triggerModifier);
	}
}
export type TriggerModifier = 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey';

export class ClickLinkOptions {

	public readonly triggerKey: KeyCode;
	public readonly triggerModifier: TriggerModifier;
	public readonly triggerSideBySideKey: KeyCode;
	public readonly triggerSideBySideModifier: TriggerModifier;

	constructor(
		triggerKey: KeyCode,
		triggerModifier: TriggerModifier,
		triggerSideBySideKey: KeyCode,
		triggerSideBySideModifier: TriggerModifier,
		public readonly mouseMiddleClickAction: MouseMiddleClickAction,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(triggerKey=${triggerKey},triggerModifier=${triggerModifier},triggerSideBySideKey=${triggerSideBySideKey},triggerSideBySideModifier=${triggerSideBySideModifier},mouseMiddleClickAction=${mouseMiddleClickAction})`);
		this.triggerKey = triggerKey;
		this.triggerModifier = triggerModifier;
		this.triggerSideBySideKey = triggerSideBySideKey;
		consoleObservableLogger.debug(`constructor(triggerKey=${triggerKey},triggerModifier=${triggerModifier},triggerSideBySideKey=${triggerSideBySideKey},triggerSideBySideModifier=${triggerSideBySideModifier},mouseMiddleClickAction=${mouseMiddleClickAction}): this.triggerKey → ${this.triggerKey}`);
		consoleObservableLogger.debug(`constructor(triggerKey=${triggerKey},triggerModifier=${triggerModifier},triggerSideBySideKey=${triggerSideBySideKey},triggerSideBySideModifier=${triggerSideBySideModifier},mouseMiddleClickAction=${mouseMiddleClickAction}): this.triggerSideBySideModifier → ${this.triggerSideBySideModifier}`);
		this.triggerSideBySideModifier = triggerSideBySideModifier;
	}

	public equals(other: ClickLinkOptions): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return (
			this.triggerKey === other.triggerKey
			&& this.triggerModifier === other.triggerModifier
			&& this.triggerSideBySideKey === other.triggerSideBySideKey
			&& this.triggerSideBySideModifier === other.triggerSideBySideModifier
			&& this.mouseMiddleClickAction === other.mouseMiddleClickAction
		);
	}
}

function createOptions(multiCursorModifier: 'altKey' | 'ctrlKey' | 'metaKey', mouseMiddleClickAction: MouseMiddleClickAction): ClickLinkOptions {
	if (multiCursorModifier === 'altKey') {
		consoleObservableLogger.debug(`>>> Entering createOptions(multiCursorModifier=${multiCursorModifier},mouseMiddleClickAction=${mouseMiddleClickAction})`);
		if (platform.isMacintosh) {
			return new ClickLinkOptions(KeyCode.Meta, 'metaKey', KeyCode.Alt, 'altKey', mouseMiddleClickAction);
		}
		consoleObservableLogger.debug(`<<< Exiting createOptions(multiCursorModifier=${multiCursorModifier},mouseMiddleClickAction=${mouseMiddleClickAction})`);
		return new ClickLinkOptions(KeyCode.Ctrl, 'ctrlKey', KeyCode.Alt, 'altKey', mouseMiddleClickAction);
	}

	if (platform.isMacintosh) {
		return new ClickLinkOptions(KeyCode.Alt, 'altKey', KeyCode.Meta, 'metaKey', mouseMiddleClickAction);
	}
	return new ClickLinkOptions(KeyCode.Alt, 'altKey', KeyCode.Ctrl, 'ctrlKey', mouseMiddleClickAction);
}

export interface IClickLinkGestureOptions {
	/**
	 * Return 0 if the mouse event should not be considered.
	 */
	extractLineNumberFromMouseEvent?: (e: ClickLinkMouseEvent) => number;
}

export class ClickLinkGesture extends Disposable {

	private readonly _onMouseMoveOrRelevantKeyDown: Emitter<[ClickLinkMouseEvent, ClickLinkKeyboardEvent | null]> = this._register(new Emitter<[ClickLinkMouseEvent, ClickLinkKeyboardEvent | null]>());
	public readonly onMouseMoveOrRelevantKeyDown: Event<[ClickLinkMouseEvent, ClickLinkKeyboardEvent | null]> = this._onMouseMoveOrRelevantKeyDown.event;

	private readonly _onExecute: Emitter<ClickLinkMouseEvent> = this._register(new Emitter<ClickLinkMouseEvent>());
	public readonly onExecute: Event<ClickLinkMouseEvent> = this._onExecute.event;

	private readonly _onCancel: Emitter<void> = this._register(new Emitter<void>());
	public readonly onCancel: Event<void> = this._onCancel.event;

	private readonly _editor: ICodeEditor;
	private readonly _extractLineNumberFromMouseEvent: (e: ClickLinkMouseEvent) => number;
	private _opts: ClickLinkOptions;

	private _lastMouseMoveEvent: ClickLinkMouseEvent | null;
	private _hasTriggerKeyOnMouseDown: boolean;
	private _lineNumberOnMouseDown: number;

	constructor(editor: ICodeEditor, opts?: IClickLinkGestureOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},opts=${opts})`);

		this._editor = editor;
		this._extractLineNumberFromMouseEvent = opts?.extractLineNumberFromMouseEvent ?? ((e) => e.target.position ? e.target.position.lineNumber : 0);
		consoleObservableLogger.debug(`constructor(editor=${editor},opts=${opts}): this._editor → ${this._editor}`);
		this._opts = createOptions(this._editor.getOption(EditorOption.multiCursorModifier), this._editor.getOption(EditorOption.mouseMiddleClickAction));

		this._lastMouseMoveEvent = null;
		this._hasTriggerKeyOnMouseDown = false;
		this._lineNumberOnMouseDown = 0;
		consoleObservableLogger.debug(`constructor(editor=${editor},opts=${opts}): this._lastMouseMoveEvent → ${this._lastMouseMoveEvent}`);

		this._register(this._editor.onDidChangeConfiguration((e) => {
			consoleObservableLogger.debug(`constructor(editor=${editor},opts=${opts}): this._hasTriggerKeyOnMouseDown → ${this._hasTriggerKeyOnMouseDown}`);
			if (e.hasChanged(EditorOption.multiCursorModifier) || e.hasChanged(EditorOption.mouseMiddleClickAction)) {
				const newOpts = createOptions(this._editor.getOption(EditorOption.multiCursorModifier), this._editor.getOption(EditorOption.mouseMiddleClickAction));
				consoleObservableLogger.debug(`constructor(editor=${editor},opts=${opts}): newOpts → ${newOpts}`);
				consoleObservableLogger.debug(`constructor(editor=${editor},opts=${opts}): this._lineNumberOnMouseDown → ${this._lineNumberOnMouseDown}`);
				if (this._opts.equals(newOpts)) {
					return;
				}
				this._opts = newOpts;
				this._lastMouseMoveEvent = null;
				consoleObservableLogger.debug(`constructor(editor=${editor},opts=${opts}): this._opts → ${this._opts}`);
				this._hasTriggerKeyOnMouseDown = false;
				this._lineNumberOnMouseDown = 0;
				this._onCancel.fire();
			}
		}));
		this._register(this._editor.onMouseMove((e: IEditorMouseEvent) => this._onEditorMouseMove(new ClickLinkMouseEvent(e, this._opts))));
		this._register(this._editor.onMouseDown((e: IEditorMouseEvent) => this._onEditorMouseDown(new ClickLinkMouseEvent(e, this._opts))));
		this._register(this._editor.onMouseUp((e: IEditorMouseEvent) => this._onEditorMouseUp(new ClickLinkMouseEvent(e, this._opts))));
		this._register(this._editor.onKeyDown((e: IKeyboardEvent) => this._onEditorKeyDown(new ClickLinkKeyboardEvent(e, this._opts))));
		this._register(this._editor.onKeyUp((e: IKeyboardEvent) => this._onEditorKeyUp(new ClickLinkKeyboardEvent(e, this._opts))));
		this._register(this._editor.onMouseDrag(() => this._resetHandler()));

		this._register(this._editor.onDidChangeCursorSelection((e) => this._onDidChangeCursorSelection(e)));
		this._register(this._editor.onDidChangeModel((e) => this._resetHandler()));
		this._register(this._editor.onDidChangeModelContent(() => this._resetHandler()));
		this._register(this._editor.onDidScrollChange((e) => {
			if (e.scrollTopChanged || e.scrollLeftChanged) {
				this._resetHandler();
				consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},opts=${opts})`);
			}
		}));
	}

	private _onDidChangeCursorSelection(e: ICursorSelectionChangedEvent): void {
		if (e.selection && e.selection.startColumn !== e.selection.endColumn) {
			consoleObservableLogger.debug(`>>> Entering _onDidChangeCursorSelection(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _onDidChangeCursorSelection(e=${e})`);
			this._resetHandler(); // immediately stop this feature if the user starts to select (https://github.com/microsoft/vscode/issues/7827)
		}
	}

	private _onEditorMouseMove(mouseEvent: ClickLinkMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering _onEditorMouseMove(mouseEvent=${mouseEvent})`);
		this._lastMouseMoveEvent = mouseEvent;

		this._onMouseMoveOrRelevantKeyDown.fire([mouseEvent, null]);
		consoleObservableLogger.debug(`_onEditorMouseMove(mouseEvent=${mouseEvent}): this._lastMouseMoveEvent → ${this._lastMouseMoveEvent}`);
	}

	private _onEditorMouseDown(mouseEvent: ClickLinkMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering _onEditorMouseDown(mouseEvent=${mouseEvent})`);
		// We need to record if we had the trigger key on mouse down because someone might select something in the editor
		// holding the mouse down and then while mouse is down start to press Ctrl/Cmd to start a copy operation and then
		// release the mouse button without wanting to do the navigation.
		// With this flag we prevent goto definition if the mouse was down before the trigger key was pressed.
		this._hasTriggerKeyOnMouseDown = mouseEvent.hasTriggerModifier;
		this._lineNumberOnMouseDown = this._extractLineNumberFromMouseEvent(mouseEvent);
		consoleObservableLogger.debug(`_onEditorMouseDown(mouseEvent=${mouseEvent}): this._hasTriggerKeyOnMouseDown → ${this._hasTriggerKeyOnMouseDown}`);
	}

	private _onEditorMouseUp(mouseEvent: ClickLinkMouseEvent): void {
		const currentLineNumber = this._extractLineNumberFromMouseEvent(mouseEvent);
		consoleObservableLogger.debug(`_onEditorMouseUp(mouseEvent=${mouseEvent}): currentLineNumber → ${currentLineNumber}`);
		const lineNumbersCorrect = !!this._lineNumberOnMouseDown && this._lineNumberOnMouseDown === currentLineNumber;
		if (lineNumbersCorrect && (this._hasTriggerKeyOnMouseDown || (mouseEvent.isMiddleClick && mouseEvent.mouseMiddleClickAction === 'openLink'))) {
			consoleObservableLogger.debug(`>>> Entering _onEditorMouseUp(mouseEvent=${mouseEvent})`);
			this._onExecute.fire(mouseEvent);
			consoleObservableLogger.debug(`<<< Exiting _onEditorMouseUp(mouseEvent=${mouseEvent})`);
		}
	}

	private _onEditorKeyDown(e: ClickLinkKeyboardEvent): void {
		if (
			this._lastMouseMoveEvent
			&& (
				e.keyCodeIsTriggerKey // User just pressed Ctrl/Cmd (normal goto definition)
				|| (e.keyCodeIsSideBySideKey && e.hasTriggerModifier) // User pressed Ctrl/Cmd+Alt (goto definition to the side)
			)
		) {
			consoleObservableLogger.debug(`>>> Entering _onEditorKeyDown(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _onEditorKeyDown(e=${e})`);
			this._onMouseMoveOrRelevantKeyDown.fire([this._lastMouseMoveEvent, e]);
		} else if (e.hasTriggerModifier) {
			this._onCancel.fire(); // remove decorations if user holds another key with ctrl/cmd to prevent accident goto declaration
		}
	}

	private _onEditorKeyUp(e: ClickLinkKeyboardEvent): void {
		if (e.keyCodeIsTriggerKey) {
			consoleObservableLogger.debug(`>>> Entering _onEditorKeyUp(e=${e})`);
			this._onCancel.fire();
			consoleObservableLogger.debug(`<<< Exiting _onEditorKeyUp(e=${e})`);
		}
	}

	private _resetHandler(): void {
		consoleObservableLogger.debug('>>> Entering _resetHandler()');
		this._lastMouseMoveEvent = null;
		this._hasTriggerKeyOnMouseDown = false;
		this._onCancel.fire();
		consoleObservableLogger.debug('<<< Exiting _resetHandler()');
	}
}
