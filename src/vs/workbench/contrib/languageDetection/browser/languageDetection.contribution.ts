consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { getCodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { localize, localize2 } from '../../../../nls.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IWorkbenchContributionsRegistry, Extensions as WorkbenchExtensions, IWorkbenchContribution } from '../../../common/contributions.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import { IStatusbarEntry, IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';
import { ILanguageDetectionService, LanguageDetectionHintConfig, LanguageDetectionLanguageEventSource } from '../../../services/languageDetection/common/languageDetectionWorkerService.js';
import { ThrottledDelayer } from '../../../../base/common/async.js';
import { ILanguageService } from '../../../../editor/common/languages/language.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { ServicesAccessor } from '../../../../editor/browser/editorExtensions.js';
import { registerAction2, Action2 } from '../../../../platform/actions/common/actions.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { NOTEBOOK_EDITOR_EDITABLE } from '../../notebook/common/notebookContextKeys.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { EditorContextKeys } from '../../../../editor/common/editorContextKeys.js';
import { Schemas } from '../../../../base/common/network.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';

const detectLanguageCommandId = 'editor.detectLanguage';

class LanguageDetectionStatusContribution implements IWorkbenchContribution {

	private static readonly _id = 'status.languageDetectionStatus';

	private readonly _disposables = new DisposableStore();
	private _combinedEntry?: IStatusbarEntryAccessor;
	private _delayer = new ThrottledDelayer(1000);
	private readonly _renderDisposables = new DisposableStore();

	constructor(
		@ILanguageDetectionService private readonly _languageDetectionService: ILanguageDetectionService,
		@IStatusbarService private readonly _statusBarService: IStatusbarService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IEditorService private readonly _editorService: IEditorService,
		@ILanguageService private readonly _languageService: ILanguageService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
	) {
		_editorService.onDidActiveEditorChange(() => this._update(true), this, this._disposables);
		this._update(false);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		this._delayer.dispose();
		this._combinedEntry?.dispose();
		this._renderDisposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private _update(clear: boolean): void {
		if (clear) {
			consoleObservableLogger.debug(`>>> Entering _update(clear=${clear})`);
			this._combinedEntry?.dispose();
			this._combinedEntry = undefined;
		}
		this._delayer.trigger(() => this._doUpdate());
	}

	private async _doUpdate(): Promise<void> {
		const editor = getCodeEditor(this._editorService.activeTextEditorControl);
		consoleObservableLogger.debug(`_doUpdate(): editor → ${editor}`);

		this._renderDisposables.clear();

		// update when editor language changes
		editor?.onDidChangeModelLanguage(() => this._update(true), this, this._renderDisposables);
		editor?.onDidChangeModelContent(() => this._update(false), this, this._renderDisposables);
		const editorModel = editor?.getModel();
		consoleObservableLogger.debug(`_doUpdate(): editorModel → ${editorModel}`);
		const editorUri = editorModel?.uri;
		const existingId = editorModel?.getLanguageId();
		consoleObservableLogger.debug(`_doUpdate(): existingId → ${existingId}`);
		const enablementConfig = this._configurationService.getValue<LanguageDetectionHintConfig>('workbench.editor.languageDetectionHints');
		consoleObservableLogger.debug(`_doUpdate(): enablementConfig → ${enablementConfig}`);
		const enabled = typeof enablementConfig === 'object' && enablementConfig?.untitledEditors;
		consoleObservableLogger.debug(`_doUpdate(): enabled → ${enabled}`);
		const disableLightbulb = !enabled || editorUri?.scheme !== Schemas.untitled || !existingId;

		if (disableLightbulb || !editorUri) {
			consoleObservableLogger.debug('>>> Entering _doUpdate()');
			this._combinedEntry?.dispose();
			consoleObservableLogger.debug('<<< Exiting _doUpdate()');
			this._combinedEntry = undefined;
		} else {
			consoleObservableLogger.debug(`_doUpdate(): this._combinedEntry → ${this._combinedEntry}`);
			const lang = await this._languageDetectionService.detectLanguage(editorUri);
			consoleObservableLogger.debug(`_doUpdate(): lang → ${lang}`);
			const skip: Record<string, string | undefined> = { 'jsonc': 'json' };
			const existing = editorModel.getLanguageId();
			consoleObservableLogger.debug(`_doUpdate(): existing → ${existing}`);
			if (lang && lang !== existing && skip[existing] !== lang) {
				const detectedName = this._languageService.getLanguageName(lang) || lang;
				const tooltip = this._keybindingService.appendKeybinding(
					localize('status.autoDetectLanguage', "Accept Detected Language: {0}", detectedName),
					detectLanguageCommandId
				);

				consoleObservableLogger.debug(`_doUpdate(): detectedName → ${detectedName}`);
				const props: IStatusbarEntry = {
					name: localize('langDetection.name', "Language Detection"),
					ariaLabel: localize('langDetection.aria', "Change to Detected Language: {0}", lang),
					tooltip,
					command: detectLanguageCommandId,
					text: '$(lightbulb-autofix)',
				};
				if (!this._combinedEntry) {
					consoleObservableLogger.debug(`_doUpdate(): tooltip → ${tooltip}`);
					this._combinedEntry = this._statusBarService.addEntry(props, LanguageDetectionStatusContribution._id, StatusbarAlignment.RIGHT, { location: { id: 'status.editor.mode', priority: 100.1 }, alignment: StatusbarAlignment.RIGHT, compact: true });
				} else {
					this._combinedEntry.update(props);
				}
			} else {
				this._combinedEntry?.dispose();
				this._combinedEntry = undefined;
			}
		}
	}
}

Registry.as<IWorkbenchContributionsRegistry>(WorkbenchExtensions.Workbench).registerWorkbenchContribution(LanguageDetectionStatusContribution, LifecyclePhase.Restored);


registerAction2(class extends Action2 {

	constructor() {
		super({
			id: detectLanguageCommandId,
			title: localize2('detectlang', "Detect Language from Content"),
			f1: true,
			precondition: ContextKeyExpr.and(NOTEBOOK_EDITOR_EDITABLE.toNegated(), EditorContextKeys.editorTextFocus),
			keybinding: { primary: KeyCode.KeyD | KeyMod.Alt | KeyMod.Shift, weight: KeybindingWeight.WorkbenchContrib }
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const editorService = accessor.get(IEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): editorService → ${editorService}`);
		const languageDetectionService = accessor.get(ILanguageDetectionService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): languageDetectionService → ${languageDetectionService}`);
		const editor = getCodeEditor(editorService.activeTextEditorControl);
		consoleObservableLogger.debug(`run(accessor=${accessor}): editor → ${editor}`);
		const notificationService = accessor.get(INotificationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): notificationService → ${notificationService}`);
		const editorUri = editor?.getModel()?.uri;
		consoleObservableLogger.debug(`run(accessor=${accessor}): editorUri → ${editorUri}`);
		if (editorUri) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			const lang = await languageDetectionService.detectLanguage(editorUri);
			if (lang) {
				consoleObservableLogger.debug(`run(accessor=${accessor}): lang → ${lang}`);
				editor.getModel()?.setLanguage(lang, LanguageDetectionLanguageEventSource);
			} else {
				notificationService.warn(localize('noDetection', "Unable to detect editor language"));
				consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			}
		}
	}
});
