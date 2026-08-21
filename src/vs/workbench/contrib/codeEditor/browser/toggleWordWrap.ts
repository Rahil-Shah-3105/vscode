/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { addDisposableListener, onDidRegisterWindow } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Event } from '../../../../base/common/event.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { IActiveCodeEditor, ICodeEditor, IDiffEditor } from '../../../../editor/browser/editorBrowser.js';
import { EditorAction, EditorContributionInstantiation, ServicesAccessor, registerDiffEditorContribution, registerEditorAction, registerEditorContribution } from '../../../../editor/browser/editorExtensions.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { findDiffEditorContainingCodeEditor } from '../../../../editor/browser/widget/diffEditor/commands.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { IDiffEditorContribution, IEditorContribution } from '../../../../editor/common/editorCommon.js';
import { EditorContextKeys } from '../../../../editor/common/editorContextKeys.js';
import { ITextModel } from '../../../../editor/common/model.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { MenuId, MenuRegistry } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { IWorkbenchContribution, WorkbenchPhase, registerWorkbenchContribution2 } from '../../../common/contributions.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';

const transientWordWrapState = 'transientWordWrapState';
const isWordWrapMinifiedKey = 'isWordWrapMinified';
const isDominatedByLongLinesKey = 'isDominatedByLongLines';
const CAN_TOGGLE_WORD_WRAP = new RawContextKey<boolean>('canToggleWordWrap', false, true);
const EDITOR_WORD_WRAP = new RawContextKey<boolean>('editorWordWrap', false, nls.localize('editorWordWrap', 'Whether the editor is currently using word wrapping.'));

/**
 * State written/read by the toggle word wrap action and associated with a particular model.
 */
export interface IWordWrapTransientState {
	readonly wordWrapOverride: 'on' | 'off';
}

/**
 * Store (in memory) the word wrap state for a particular model.
 */
export function writeTransientState(model: ITextModel, state: IWordWrapTransientState | null, codeEditorService: ICodeEditorService): void {
	consoleObservableLogger.debug(`>>> Entering writeTransientState(model=${model},state=${state},codeEditorService=${codeEditorService})`);
	codeEditorService.setTransientModelProperty(model, transientWordWrapState, state);
	consoleObservableLogger.debug(`<<< Exiting writeTransientState(model=${model},state=${state},codeEditorService=${codeEditorService})`);
}

/**
 * Read (in memory) the word wrap state for a particular model.
 */
export function readTransientState(model: ITextModel, codeEditorService: ICodeEditorService): IWordWrapTransientState | null {
	consoleObservableLogger.debug(`>>> Entering readTransientState(model=${model},codeEditorService=${codeEditorService})`);
	consoleObservableLogger.debug(`<<< Exiting readTransientState(model=${model},codeEditorService=${codeEditorService})`);
	return codeEditorService.getTransientModelProperty(model, transientWordWrapState) as IWordWrapTransientState | null;
}

const TOGGLE_WORD_WRAP_ID = 'editor.action.toggleWordWrap';
class ToggleWordWrapAction extends EditorAction {

	constructor() {
		super({
			id: TOGGLE_WORD_WRAP_ID,
			label: nls.localize2('toggle.wordwrap', "View: Toggle Word Wrap"),
			precondition: undefined,
			kbOpts: {
				kbExpr: null,
				primary: KeyMod.Alt | KeyCode.KeyZ,
				weight: KeybindingWeight.EditorContrib
			}
		});
		consoleObservableLogger.debug(`constructor(_editorService=${_editorService},_codeEditorService=${_codeEditorService},_contextService=${_contextService}): this._activeEditor → ${this._activeEditor}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(_editor=${_editor},_contextKeyService=${_contextKeyService},_codeEditorService=${_codeEditorService})`);
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
		const codeEditorService = accessor.get(ICodeEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): codeEditorService → ${codeEditorService}`);
		const instaService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): instaService → ${instaService}`);

		if (!canToggleWordWrap(codeEditorService, editor)) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			return;
		}

		const model = editor.getModel();
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): model → ${model}`);

		// Read the current state
		const transientState = readTransientState(model, codeEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): transientState → ${transientState}`);

		// Compute the new state
		let newState: IWordWrapTransientState | null;
		if (transientState) {
			newState = null;
		} else {
			const actualWrappingInfo = editor.getOption(EditorOption.wrappingInfo);
			const wordWrapOverride = (actualWrappingInfo.wrappingColumn === -1 ? 'on' : 'off');
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): wordWrapOverride → ${wordWrapOverride}`);
			newState = { wordWrapOverride };
		}

		// Write the new state
		// (this will cause an event and the controller will apply the state)
		writeTransientState(model, newState, codeEditorService);

		// if we are in a diff editor, update the other editor (if possible)
		const diffEditor = instaService.invokeFunction(findDiffEditorContainingCodeEditor, editor);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): diffEditor → ${diffEditor}`);
		if (diffEditor) {
			const originalEditor = diffEditor.getOriginalEditor();
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): originalEditor → ${originalEditor}`);
			const modifiedEditor = diffEditor.getModifiedEditor();
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): modifiedEditor → ${modifiedEditor}`);
			const otherEditor = (originalEditor === editor ? modifiedEditor : originalEditor);
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): otherEditor → ${otherEditor}`);
			if (canToggleWordWrap(codeEditorService, otherEditor)) {
				writeTransientState(otherEditor.getModel(), newState, codeEditorService);
				diffEditor.updateOptions({});
			}
		}
	}
}

class ToggleWordWrapController extends Disposable implements IEditorContribution {

	public static readonly ID = 'editor.contrib.toggleWordWrapController';

	constructor(
		private readonly _editor: ICodeEditor,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@ICodeEditorService private readonly _codeEditorService: ICodeEditorService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_contextKeyService=${_contextKeyService},_codeEditorService=${_codeEditorService})`);

		const options = this._editor.getOptions();
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_contextKeyService=${_contextKeyService},_codeEditorService=${_codeEditorService}): options → ${options}`);
		const wrappingInfo = options.get(EditorOption.wrappingInfo);
		const isWordWrapMinified = this._contextKeyService.createKey(isWordWrapMinifiedKey, wrappingInfo.isWordWrapMinified);
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_contextKeyService=${_contextKeyService},_codeEditorService=${_codeEditorService}): isWordWrapMinified → ${isWordWrapMinified}`);
		const isDominatedByLongLines = this._contextKeyService.createKey(isDominatedByLongLinesKey, wrappingInfo.isDominatedByLongLines);
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_contextKeyService=${_contextKeyService},_codeEditorService=${_codeEditorService}): isDominatedByLongLines → ${isDominatedByLongLines}`);
		let currentlyApplyingEditorConfig = false;
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_contextKeyService=${_contextKeyService},_codeEditorService=${_codeEditorService}): currentlyApplyingEditorConfig → ${currentlyApplyingEditorConfig}`);

		this._register(_editor.onDidChangeConfiguration((e) => {
			if (!e.hasChanged(EditorOption.wrappingInfo)) {
				return;
			}
			const options = this._editor.getOptions();
			const wrappingInfo = options.get(EditorOption.wrappingInfo);
			isWordWrapMinified.set(wrappingInfo.isWordWrapMinified);
			isDominatedByLongLines.set(wrappingInfo.isDominatedByLongLines);
			if (!currentlyApplyingEditorConfig) {
				// I am not the cause of the word wrap getting changed
				ensureWordWrapSettings();
			}
		}));

		this._register(_editor.onDidChangeModel((e) => {
			ensureWordWrapSettings();
		}));

		this._register(_codeEditorService.onDidChangeTransientModelProperty(() => {
			ensureWordWrapSettings();
		}));

		const ensureWordWrapSettings = () => {
			consoleObservableLogger.debug('>>> Entering ensureWordWrapSettings()');
			if (!canToggleWordWrap(this._codeEditorService, this._editor)) {
				return;
			}

			const transientState = readTransientState(this._editor.getModel(), this._codeEditorService);
			consoleObservableLogger.debug(`ensureWordWrapSettings(): transientState → ${transientState}`);

			// Apply the state
			try {
				currentlyApplyingEditorConfig = true;
				this._applyWordWrapState(transientState);
			} finally {
				currentlyApplyingEditorConfig = false;
			}
			consoleObservableLogger.debug('<<< Exiting ensureWordWrapSettings()');
		};
	}

	private _applyWordWrapState(state: IWordWrapTransientState | null): void {
		consoleObservableLogger.debug(`>>> Entering _applyWordWrapState(state=${state})`);
		const wordWrapOverride2 = state ? state.wordWrapOverride : 'inherit';
		this._editor.updateOptions({
			wordWrapOverride2: wordWrapOverride2
		});
		consoleObservableLogger.debug(`<<< Exiting _applyWordWrapState(state=${state})`);
	}
}

class DiffToggleWordWrapController extends Disposable implements IDiffEditorContribution {

	public static readonly ID = 'diffeditor.contrib.toggleWordWrapController';

	constructor(
		private readonly _diffEditor: IDiffEditor,
		@ICodeEditorService private readonly _codeEditorService: ICodeEditorService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_diffEditor=${_diffEditor},_codeEditorService=${_codeEditorService})`);

		this._register(this._diffEditor.onDidChangeModel(() => {
			this._ensureSyncedWordWrapToggle();
			consoleObservableLogger.debug(`<<< Exiting constructor(_diffEditor=${_diffEditor},_codeEditorService=${_codeEditorService})`);
		}));
	}

	private _ensureSyncedWordWrapToggle(): void {
		const originalEditor = this._diffEditor.getOriginalEditor();
		consoleObservableLogger.debug(`_ensureSyncedWordWrapToggle(): originalEditor → ${originalEditor}`);
		const modifiedEditor = this._diffEditor.getModifiedEditor();
		consoleObservableLogger.debug(`_ensureSyncedWordWrapToggle(): modifiedEditor → ${modifiedEditor}`);

		if (!originalEditor.hasModel() || !modifiedEditor.hasModel()) {
			consoleObservableLogger.debug('>>> Entering _ensureSyncedWordWrapToggle()');
			consoleObservableLogger.debug('<<< Exiting _ensureSyncedWordWrapToggle()');
			return;
		}

		const originalTransientState = readTransientState(originalEditor.getModel(), this._codeEditorService);
		consoleObservableLogger.debug(`_ensureSyncedWordWrapToggle(): originalTransientState → ${originalTransientState}`);
		const modifiedTransientState = readTransientState(modifiedEditor.getModel(), this._codeEditorService);
		consoleObservableLogger.debug(`_ensureSyncedWordWrapToggle(): modifiedTransientState → ${modifiedTransientState}`);

		if (originalTransientState && !modifiedTransientState && canToggleWordWrap(this._codeEditorService, originalEditor)) {
			writeTransientState(modifiedEditor.getModel(), originalTransientState, this._codeEditorService);
			this._diffEditor.updateOptions({});
			consoleObservableLogger.debug(`<<< Exiting canToggleWordWrap(codeEditorService=${codeEditorService},editor=${editor})`);
		}
		if (!originalTransientState && modifiedTransientState && canToggleWordWrap(this._codeEditorService, modifiedEditor)) {
			writeTransientState(originalEditor.getModel(), modifiedTransientState, this._codeEditorService);
			this._diffEditor.updateOptions({});
			consoleObservableLogger.debug(`>>> Entering canToggleWordWrap(codeEditorService=${codeEditorService},editor=${editor})`);
		}
	}
}

function canToggleWordWrap(codeEditorService: ICodeEditorService, editor: ICodeEditor | null): editor is IActiveCodeEditor {
	if (!editor) {
		consoleObservableLogger.debug(`>>> Entering canToggleWordWrap(codeEditorService=${codeEditorService},editor=${editor})`);
		return false;
	}
	if (editor.isSimpleWidget) {
		// in a simple widget...
		return false;
	}
	// Ensure correct word wrap settings
	const model = editor.getModel();
	consoleObservableLogger.debug(`canToggleWordWrap(codeEditorService=${codeEditorService},editor=${editor}): model → ${model}`);
	if (!model) {
		return false;
	}
	if (editor.getOption(EditorOption.inDiffEditor)) {
		// this editor belongs to a diff editor
		for (const diffEditor of codeEditorService.listDiffEditors()) {
			if (diffEditor.getOriginalEditor() === editor && !diffEditor.renderSideBySide) {
				// this editor is the left side of an inline diff editor
				return false;
			}
		}
	}

	consoleObservableLogger.debug(`<<< Exiting canToggleWordWrap(codeEditorService=${codeEditorService},editor=${editor})`);
	return true;
}

class EditorWordWrapContextKeyTracker extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.editorWordWrapContextKeyTracker';

	private readonly _canToggleWordWrap: IContextKey<boolean>;
	private readonly _editorWordWrap: IContextKey<boolean>;
	private _activeEditor: ICodeEditor | null;
	private readonly _activeEditorListener: DisposableStore;

	constructor(
		@IEditorService private readonly _editorService: IEditorService,
		@ICodeEditorService private readonly _codeEditorService: ICodeEditorService,
		@IContextKeyService private readonly _contextService: IContextKeyService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editorService=${_editorService},_codeEditorService=${_codeEditorService},_contextService=${_contextService})`);
		this._register(Event.runAndSubscribe(onDidRegisterWindow, ({ window, disposables }) => {
			disposables.add(addDisposableListener(window, 'focus', () => this._update(), true));
			disposables.add(addDisposableListener(window, 'blur', () => this._update(), true));
		}, { window: mainWindow, disposables: this._store }));
		this._register(this._editorService.onDidActiveEditorChange(() => this._update()));
		this._canToggleWordWrap = CAN_TOGGLE_WORD_WRAP.bindTo(this._contextService);
		this._editorWordWrap = EDITOR_WORD_WRAP.bindTo(this._contextService);
		this._activeEditor = null;
		this._activeEditorListener = this._register(new DisposableStore());
		this._update();
	}

	private _update(): void {
		const activeEditor = this._codeEditorService.getFocusedCodeEditor() || this._codeEditorService.getActiveCodeEditor();
		consoleObservableLogger.debug(`_update(): activeEditor → ${activeEditor}`);
		consoleObservableLogger.debug('>>> Entering _update()');
		if (this._activeEditor === activeEditor) {
			// no change
			return;
		}
		this._activeEditorListener.clear();
		this._activeEditor = activeEditor;

		consoleObservableLogger.debug(`_update(): this._activeEditor → ${this._activeEditor}`);
		if (activeEditor) {
			this._activeEditorListener.add(activeEditor.onDidChangeModel(() => this._updateFromCodeEditor()));
			this._activeEditorListener.add(activeEditor.onDidChangeConfiguration((e) => {
				if (e.hasChanged(EditorOption.wrappingInfo)) {
					this._updateFromCodeEditor();
				}
			}));
			this._updateFromCodeEditor();
		}
		consoleObservableLogger.debug('<<< Exiting _update()');
	}

	private _updateFromCodeEditor(): void {
		if (!canToggleWordWrap(this._codeEditorService, this._activeEditor)) {
			consoleObservableLogger.debug('>>> Entering _updateFromCodeEditor()');
			return this._setValues(false, false);
		} else {
			const wrappingInfo = this._activeEditor.getOption(EditorOption.wrappingInfo);
			this._setValues(true, wrappingInfo.wrappingColumn !== -1);
		}
	}

	private _setValues(canToggleWordWrap: boolean, isWordWrap: boolean): void {
		consoleObservableLogger.debug(`>>> Entering _setValues(canToggleWordWrap=${canToggleWordWrap},isWordWrap=${isWordWrap})`);
		this._canToggleWordWrap.set(canToggleWordWrap);
		this._editorWordWrap.set(isWordWrap);
		consoleObservableLogger.debug(`<<< Exiting _setValues(canToggleWordWrap=${canToggleWordWrap},isWordWrap=${isWordWrap})`);
	}
}

registerWorkbenchContribution2(EditorWordWrapContextKeyTracker.ID, EditorWordWrapContextKeyTracker, WorkbenchPhase.AfterRestored);

registerEditorContribution(ToggleWordWrapController.ID, ToggleWordWrapController, EditorContributionInstantiation.Eager); // eager because it needs to change the editor word wrap configuration
registerDiffEditorContribution(DiffToggleWordWrapController.ID, DiffToggleWordWrapController);
registerEditorAction(ToggleWordWrapAction);

MenuRegistry.appendMenuItem(MenuId.EditorTitle, {
	command: {
		id: TOGGLE_WORD_WRAP_ID,
		title: nls.localize('unwrapMinified', "Disable wrapping for this file"),
		icon: Codicon.wordWrap
	},
	group: 'navigation',
	order: 1,
	when: ContextKeyExpr.and(
		ContextKeyExpr.has(isDominatedByLongLinesKey),
		ContextKeyExpr.has(isWordWrapMinifiedKey)
	)
});
MenuRegistry.appendMenuItem(MenuId.EditorTitle, {
	command: {
		id: TOGGLE_WORD_WRAP_ID,
		title: nls.localize('wrapMinified', "Enable wrapping for this file"),
		icon: Codicon.wordWrap
	},
	group: 'navigation',
	order: 1,
	when: ContextKeyExpr.and(
		EditorContextKeys.inDiffEditor.negate(),
		ContextKeyExpr.has(isDominatedByLongLinesKey),
		ContextKeyExpr.not(isWordWrapMinifiedKey)
	)
});


// View menu
MenuRegistry.appendMenuItem(MenuId.MenubarViewMenu, {
	command: {
		id: TOGGLE_WORD_WRAP_ID,
		title: nls.localize({ key: 'miToggleWordWrap', comment: ['&& denotes a mnemonic'] }, "&&Word Wrap"),
		toggled: EDITOR_WORD_WRAP,
		precondition: CAN_TOGGLE_WORD_WRAP
	},
	order: 1,
	group: '6_editor'
});
