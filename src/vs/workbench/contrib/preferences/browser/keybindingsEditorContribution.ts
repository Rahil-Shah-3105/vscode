/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { Range } from '../../../../editor/common/core/range.js';
import { registerEditorContribution, EditorContributionInstantiation } from '../../../../editor/browser/editorExtensions.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { SnippetController2 } from '../../../../editor/contrib/snippet/browser/snippetController2.js';
import { SmartSnippetInserter } from '../common/smartSnippetInserter.js';
import { DefineKeybindingOverlayWidget } from './keybindingWidgets.js';
import { parseTree, Node } from '../../../../base/common/json.js';
import { WindowsNativeResolvedKeybinding } from '../../../services/keybinding/common/windowsKeyboardMapper.js';
import { themeColorFromId } from '../../../../platform/theme/common/themeService.js';
import { ThemeColor } from '../../../../base/common/themables.js';
import { overviewRulerInfo, overviewRulerError } from '../../../../editor/common/core/editorColorRegistry.js';
import { IModelDeltaDecoration, ITextModel, TrackedRangeStickiness, OverviewRulerLane } from '../../../../editor/common/model.js';
import { KeybindingParser } from '../../../../base/common/keybindingParser.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { isEqual } from '../../../../base/common/resources.js';
import { IUserDataProfileService } from '../../../services/userDataProfile/common/userDataProfile.js';
import { DEFINE_KEYBINDING_EDITOR_CONTRIB_ID, IDefineKeybindingEditorContribution } from '../../../services/preferences/common/preferences.js';
import { IEditorDecorationsCollection } from '../../../../editor/common/editorCommon.js';

const NLS_KB_LAYOUT_ERROR_MESSAGE = nls.localize('defineKeybinding.kbLayoutErrorMessage', "You won't be able to produce this key combination under your current keyboard layout.");

class DefineKeybindingEditorContribution extends Disposable implements IDefineKeybindingEditorContribution {

	private readonly _keybindingDecorationRenderer = this._register(new MutableDisposable<KeybindingEditorDecorationsRenderer>());

	private readonly _defineWidget: DefineKeybindingOverlayWidget;

	constructor(
		private _editor: ICodeEditor,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IUserDataProfileService private readonly _userDataProfileService: IUserDataProfileService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_instantiationService=${_instantiationService},_userDataProfileService=${_userDataProfileService})`);

		this._defineWidget = this._register(this._instantiationService.createInstance(DefineKeybindingOverlayWidget, this._editor));
		this._register(this._editor.onDidChangeModel(e => this._update()));
		this._update();
	}

	private _update(): void {
		consoleObservableLogger.debug('>>> Entering _update()');
		this._keybindingDecorationRenderer.value = isInterestingEditorModel(this._editor, this._userDataProfileService)
			// Decorations are shown for the default keybindings.json **and** for the user keybindings.json
			? this._instantiationService.createInstance(KeybindingEditorDecorationsRenderer, this._editor)
			: undefined;
			consoleObservableLogger.debug('<<< Exiting _update()');
	}

	showDefineKeybindingWidget(): void {
		if (isInterestingEditorModel(this._editor, this._userDataProfileService)) {
			consoleObservableLogger.debug('>>> Entering showDefineKeybindingWidget()');
			this._defineWidget.start().then(keybinding => this._onAccepted(keybinding));
			consoleObservableLogger.debug('<<< Exiting showDefineKeybindingWidget()');
		}
	}

	private _onAccepted(keybinding: string | null): void {
		this._editor.focus();
		if (keybinding && this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering _onAccepted(keybinding=${keybinding})`);
			const regexp = new RegExp(/\\/g);
			const backslash = regexp.test(keybinding);
			consoleObservableLogger.debug(`_onAccepted(keybinding=${keybinding}): regexp → ${regexp}`);
			consoleObservableLogger.debug(`_onAccepted(keybinding=${keybinding}): backslash → ${backslash}`);
			if (backslash) {
				keybinding = keybinding.slice(0, -1) + '\\\\';
			}
			let snippetText = [
				'{',
				'\t"key": ' + JSON.stringify(keybinding) + ',',
				'\t"command": "${1:commandId}",',
				'\t"when": "${2:editorTextFocus}"',
				'}$0'
			].join('\n');
			consoleObservableLogger.debug(`_onAccepted(keybinding=${keybinding}): keybinding → ${keybinding}`);
			consoleObservableLogger.debug(`_onAccepted(keybinding=${keybinding}): snippetText → ${snippetText}`);

			const smartInsertInfo = SmartSnippetInserter.insertSnippet(this._editor.getModel(), this._editor.getPosition());
			consoleObservableLogger.debug(`_onAccepted(keybinding=${keybinding}): smartInsertInfo → ${smartInsertInfo}`);
			snippetText = smartInsertInfo.prepend + snippetText + smartInsertInfo.append;
			this._editor.setPosition(smartInsertInfo.position);

			SnippetController2.get(this._editor)?.insert(snippetText, { overwriteBefore: 0, overwriteAfter: 0 });
			consoleObservableLogger.debug(`<<< Exiting _onAccepted(keybinding=${keybinding})`);
		}
	}
}

export class KeybindingEditorDecorationsRenderer extends Disposable {

	private _updateDecorations: RunOnceScheduler;
	private readonly _dec: IEditorDecorationsCollection;

	constructor(
		private _editor: ICodeEditor,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_keybindingService=${_keybindingService})`);
		this._dec = this._editor.createDecorationsCollection();

		this._updateDecorations = this._register(new RunOnceScheduler(() => this._updateDecorationsNow(), 500));

		const model = assertReturnsDefined(this._editor.getModel());
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_keybindingService=${_keybindingService}): model → ${model}`);
		this._register(model.onDidChangeContent(() => this._updateDecorations.schedule()));
		this._register(this._keybindingService.onDidUpdateKeybindings(() => this._updateDecorations.schedule()));
		this._register({
			dispose: () => {
				this._dec.clear();
				this._updateDecorations.cancel();
			}
		});
		this._updateDecorations.schedule();
		consoleObservableLogger.debug(`<<< Exiting constructor(_editor=${_editor},_keybindingService=${_keybindingService})`);
	}

	private _updateDecorationsNow(): void {
		const model = assertReturnsDefined(this._editor.getModel());
		consoleObservableLogger.debug(`_updateDecorationsNow(): model → ${model}`);

		const newDecorations: IModelDeltaDecoration[] = [];

		const root = parseTree(model.getValue());
		consoleObservableLogger.warn(`_updateDecorationsNow(): root → ${root}`);
		consoleObservableLogger.debug('>>> Entering _updateDecorationsNow()');
		if (root && Array.isArray(root.children)) {
			for (let i = 0, len = root.children.length; i < len; i++) {
				const entry = root.children[i];
				const dec = this._getDecorationForEntry(model, entry);
				consoleObservableLogger.debug(`_updateDecorationsNow(): dec → ${dec}`);
				if (dec !== null) {
					newDecorations.push(dec);
				}
			}
		}

		this._dec.set(newDecorations);
		consoleObservableLogger.debug('<<< Exiting _updateDecorationsNow()');
	}

	private _getDecorationForEntry(model: ITextModel, entry: Node): IModelDeltaDecoration | null {
		if (!Array.isArray(entry.children)) {
			consoleObservableLogger.debug(`>>> Entering _getDecorationForEntry(model=${model},entry=${entry})`);
			consoleObservableLogger.debug(`<<< Exiting _getDecorationForEntry(model=${model},entry=${entry})`);
			return null;
		}
		for (let i = 0, len = entry.children.length; i < len; i++) {
			const prop = entry.children[i];
			if (prop.type !== 'property') {
				continue;
			}
			if (!Array.isArray(prop.children) || prop.children.length !== 2) {
				continue;
			}
			const key = prop.children[0];
			consoleObservableLogger.warn(`_getDecorationForEntry(model=${model},entry=${entry}): key → ${key}`);
			if (key.value !== 'key') {
				continue;
			}
			const value = prop.children[1];
			if (value.type !== 'string') {
				continue;
			}

			const resolvedKeybindings = this._keybindingService.resolveUserBinding(value.value);
			consoleObservableLogger.debug(`_getDecorationForEntry(model=${model},entry=${entry}): resolvedKeybindings → ${resolvedKeybindings}`);
			if (resolvedKeybindings.length === 0) {
				return this._createDecoration(true, null, null, model, value);
			}
			const resolvedKeybinding = resolvedKeybindings[0];
			let usLabel: string | null = null;
			if (resolvedKeybinding instanceof WindowsNativeResolvedKeybinding) {
				usLabel = resolvedKeybinding.getUSLabel();
			}
			if (!resolvedKeybinding.isWYSIWYG()) {
				const uiLabel = resolvedKeybinding.getLabel();
				consoleObservableLogger.debug(`_getDecorationForEntry(model=${model},entry=${entry}): uiLabel → ${uiLabel}`);
				if (typeof uiLabel === 'string' && value.value.toLowerCase() === uiLabel.toLowerCase()) {
					// coincidentally, this is actually WYSIWYG
					return null;
				}
				return this._createDecoration(false, resolvedKeybinding.getLabel(), usLabel, model, value);
			}
			if (/abnt_|oem_/.test(value.value)) {
				return this._createDecoration(false, resolvedKeybinding.getLabel(), usLabel, model, value);
			}
			const expectedUserSettingsLabel = resolvedKeybinding.getUserSettingsLabel();
			if (typeof expectedUserSettingsLabel === 'string' && !KeybindingEditorDecorationsRenderer._userSettingsFuzzyEquals(value.value, expectedUserSettingsLabel)) {
				consoleObservableLogger.debug(`_getDecorationForEntry(model=${model},entry=${entry}): expectedUserSettingsLabel → ${expectedUserSettingsLabel}`);
				return this._createDecoration(false, resolvedKeybinding.getLabel(), usLabel, model, value);
			}
			return null;
		}
		return null;
	}

	static _userSettingsFuzzyEquals(a: string, b: string): boolean {
		a = a.trim().toLowerCase();
		b = b.trim().toLowerCase();
		consoleObservableLogger.debug(`_userSettingsFuzzyEquals(a=${a},b=${b}): a → ${a}`);
		consoleObservableLogger.debug(`_userSettingsFuzzyEquals(a=${a},b=${b}): b → ${b}`);

		if (a === b) {
			consoleObservableLogger.debug(`>>> Entering _userSettingsFuzzyEquals(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting _userSettingsFuzzyEquals(a=${a},b=${b})`);
			return true;
		}

		const aKeybinding = KeybindingParser.parseKeybinding(a);
		consoleObservableLogger.debug(`_userSettingsFuzzyEquals(a=${a},b=${b}): aKeybinding → ${aKeybinding}`);
		const bKeybinding = KeybindingParser.parseKeybinding(b);
		consoleObservableLogger.debug(`_userSettingsFuzzyEquals(a=${a},b=${b}): bKeybinding → ${bKeybinding}`);
		if (aKeybinding === null && bKeybinding === null) {
			return true;
		}
		if (!aKeybinding || !bKeybinding) {
			return false;
		}
		return aKeybinding.equals(bKeybinding);
	}

	private _createDecoration(isError: boolean, uiLabel: string | null, usLabel: string | null, model: ITextModel, keyNode: Node): IModelDeltaDecoration {
		let msg: MarkdownString;
		let className: string;
		let overviewRulerColor: ThemeColor;

		if (isError) {
			consoleObservableLogger.debug(`>>> Entering _createDecoration(isError=${isError},uiLabel=${uiLabel},usLabel=${usLabel},model=${model},keyNode=${keyNode})`);
			// this is the error case
			msg = new MarkdownString().appendText(NLS_KB_LAYOUT_ERROR_MESSAGE);
			className = 'keybindingError';
			consoleObservableLogger.debug(`<<< Exiting _createDecoration(isError=${isError},uiLabel=${uiLabel},usLabel=${usLabel},model=${model},keyNode=${keyNode})`);
			overviewRulerColor = themeColorFromId(overviewRulerError);
		} else {
			// this is the info case
			if (usLabel && uiLabel !== usLabel) {
				msg = new MarkdownString(
					nls.localize({
						key: 'defineKeybinding.kbLayoutLocalAndUSMessage',
						comment: [
							'Please translate maintaining the stars (*) around the placeholders such that they will be rendered in bold.',
							'The placeholders will contain a keyboard combination e.g. Ctrl+Shift+/'
						]
					}, "**{0}** for your current keyboard layout (**{1}** for US standard).", uiLabel, usLabel)
				);
			} else {
				msg = new MarkdownString(
					nls.localize({
						key: 'defineKeybinding.kbLayoutLocalMessage',
						comment: [
							'Please translate maintaining the stars (*) around the placeholder such that it will be rendered in bold.',
							'The placeholder will contain a keyboard combination e.g. Ctrl+Shift+/'
						]
					}, "**{0}** for your current keyboard layout.", uiLabel)
				);
			}
			className = 'keybindingInfo';
			consoleObservableLogger.debug(`_createDecoration(isError=${isError},uiLabel=${uiLabel},usLabel=${usLabel},model=${model},keyNode=${keyNode}): msg → ${msg}`);
			overviewRulerColor = themeColorFromId(overviewRulerInfo);
		}

		const startPosition = model.getPositionAt(keyNode.offset);
		const endPosition = model.getPositionAt(keyNode.offset + keyNode.length);
		const range = new Range(
			startPosition.lineNumber, startPosition.column,
			endPosition.lineNumber, endPosition.column
		);

		consoleObservableLogger.debug(`_createDecoration(isError=${isError},uiLabel=${uiLabel},usLabel=${usLabel},model=${model},keyNode=${keyNode}): endPosition → ${endPosition}`);
		consoleObservableLogger.debug(`_createDecoration(isError=${isError},uiLabel=${uiLabel},usLabel=${usLabel},model=${model},keyNode=${keyNode}): range → ${range}`);
		// icon + highlight + message decoration
		return {
			range: range,
			options: {
				description: 'keybindings-widget',
				stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
				className: className,
				hoverMessage: msg,
				overviewRuler: {
					color: overviewRulerColor,
					position: OverviewRulerLane.Right
				}
			}
		};
	}

}

function isInterestingEditorModel(editor: ICodeEditor, userDataProfileService: IUserDataProfileService): boolean {
	const model = editor.getModel();
	if (!model) {
		consoleObservableLogger.debug(`>>> Entering isInterestingEditorModel(editor=${editor},userDataProfileService=${userDataProfileService})`);
		return false;
	}
	return isEqual(model.uri, userDataProfileService.currentProfile.keybindingsResource);
}

registerEditorContribution(DEFINE_KEYBINDING_EDITOR_CONTRIB_ID, DefineKeybindingEditorContribution, EditorContributionInstantiation.AfterFirstRender);
