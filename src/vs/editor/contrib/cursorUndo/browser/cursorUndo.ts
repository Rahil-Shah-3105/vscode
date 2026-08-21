/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditorAction, EditorContributionInstantiation, registerEditorAction, registerEditorContribution, ServicesAccessor } from '../../../browser/editorExtensions.js';
import { Selection } from '../../../common/core/selection.js';
import { IEditorContribution } from '../../../common/editorCommon.js';
import { EditorContextKeys } from '../../../common/editorContextKeys.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';

class CursorState {
	readonly selections: readonly Selection[];

	constructor(selections: readonly Selection[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(selections=${selections})`);
		consoleObservableLogger.debug(`constructor(selections=${selections}): this.selections → ${this.selections}`);
		this.selections = selections;
		consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor})`);
	}

	public equals(other: CursorState): boolean {
		const thisLen = this.selections.length;
		const otherLen = other.selections.length;
		if (thisLen !== otherLen) {
			consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
			return false;
		}
		for (let i = 0; i < thisLen; i++) {
			if (!this.selections[i].equalsSelection(other.selections[i])) {
				return false;
			}
		}
		return true;
	}
}

class StackElement {
	constructor(
		public readonly cursorState: CursorState,
		public readonly scrollTop: number,
		public readonly scrollLeft: number
	) { }
}

export class CursorUndoRedoController extends Disposable implements IEditorContribution {

	public static readonly ID = 'editor.contrib.cursorUndoRedoController';

	public static get(editor: ICodeEditor): CursorUndoRedoController | null {
		consoleObservableLogger.debug(`>>> Entering get(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting get(editor=${editor})`);
		return editor.getContribution<CursorUndoRedoController>(CursorUndoRedoController.ID);
	}

	private readonly _editor: ICodeEditor;
	private _isCursorUndoRedo: boolean;

	private _undoStack: StackElement[];
	private _redoStack: StackElement[];

	constructor(editor: ICodeEditor) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor})`);
		this._editor = editor;
		this._isCursorUndoRedo = false;
		consoleObservableLogger.debug(`constructor(editor=${editor}): this._editor → ${this._editor}`);

		this._undoStack = [];
		consoleObservableLogger.debug(`constructor(editor=${editor}): this._isCursorUndoRedo → ${this._isCursorUndoRedo}`);
		this._redoStack = [];

		consoleObservableLogger.debug(`constructor(editor=${editor}): this._undoStack → ${this._undoStack}`);
		this._register(editor.onDidChangeModel((e) => {
			this._undoStack = [];
			consoleObservableLogger.debug(`constructor(editor=${editor}): this._redoStack → ${this._redoStack}`);
			this._redoStack = [];
		}));
		this._register(editor.onDidChangeModelContent((e) => {
			this._undoStack = [];
			this._redoStack = [];
		}));
		this._register(editor.onDidChangeCursorSelection((e) => {
			if (this._isCursorUndoRedo) {
				return;
			}
			if (!e.oldSelections) {
				return;
			}
			if (e.oldModelVersionId !== e.modelVersionId) {
				return;
			}
			const prevState = new CursorState(e.oldSelections);
			consoleObservableLogger.debug(`constructor(editor=${editor}): prevState → ${prevState}`);
			const isEqualToLastUndoStack = (this._undoStack.length > 0 && this._undoStack[this._undoStack.length - 1].cursorState.equals(prevState));
			consoleObservableLogger.debug(`constructor(editor=${editor}): isEqualToLastUndoStack → ${isEqualToLastUndoStack}`);
			if (!isEqualToLastUndoStack) {
				this._undoStack.push(new StackElement(prevState, editor.getScrollTop(), editor.getScrollLeft()));
				this._redoStack = [];
				if (this._undoStack.length > 50) {
					// keep the cursor undo stack bounded
					this._undoStack.shift();
					consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor})`);
				}
			}
		}));
		consoleObservableLogger.debug('>>> Entering constructor()');
	}

	public cursorUndo(): void {
		if (!this._editor.hasModel() || this._undoStack.length === 0) {
			consoleObservableLogger.debug('>>> Entering cursorUndo()');
			consoleObservableLogger.debug('<<< Exiting cursorUndo()');
			return;
		}

		this._redoStack.push(new StackElement(new CursorState(this._editor.getSelections()), this._editor.getScrollTop(), this._editor.getScrollLeft()));
		this._applyState(this._undoStack.pop()!);
	}

	public cursorRedo(): void {
		if (!this._editor.hasModel() || this._redoStack.length === 0) {
			consoleObservableLogger.debug('>>> Entering cursorRedo()');
			consoleObservableLogger.debug('<<< Exiting cursorRedo()');
			return;
		}

		this._undoStack.push(new StackElement(new CursorState(this._editor.getSelections()), this._editor.getScrollTop(), this._editor.getScrollLeft()));
		this._applyState(this._redoStack.pop()!);
	}

	private _applyState(stackElement: StackElement): void {
		consoleObservableLogger.debug(`>>> Entering _applyState(stackElement=${stackElement})`);
		this._isCursorUndoRedo = true;
		this._editor.setSelections(stackElement.cursorState.selections);
		this._editor.setScrollPosition({
			scrollTop: stackElement.scrollTop,
			scrollLeft: stackElement.scrollLeft
		});
		this._isCursorUndoRedo = false;
		consoleObservableLogger.debug(`_applyState(stackElement=${stackElement}): this._isCursorUndoRedo → ${this._isCursorUndoRedo}`);
	}
}

export class CursorUndo extends EditorAction {
	constructor() {
		super({
			id: 'cursorUndo',
			label: nls.localize2('cursor.undo', "Cursor Undo"),
			precondition: undefined,
			kbOpts: {
				kbExpr: EditorContextKeys.textInputFocus,
				primary: KeyMod.CtrlCmd | KeyCode.KeyU,
				weight: KeybindingWeight.EditorContrib
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor, args: unknown): void {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor},args=${args})`);
		CursorUndoRedoController.get(editor)?.cursorUndo();
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor},args=${args})`);
	}
}

export class CursorRedo extends EditorAction {
	constructor() {
		super({
			id: 'cursorRedo',
			label: nls.localize2('cursor.redo', "Cursor Redo"),
			precondition: undefined
		});
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor, args: unknown): void {
		CursorUndoRedoController.get(editor)?.cursorRedo();
	}
}

registerEditorContribution(CursorUndoRedoController.ID, CursorUndoRedoController, EditorContributionInstantiation.Eager); // eager because it needs to listen to record cursor state ASAP
registerEditorAction(CursorUndo);
registerEditorAction(CursorRedo);
