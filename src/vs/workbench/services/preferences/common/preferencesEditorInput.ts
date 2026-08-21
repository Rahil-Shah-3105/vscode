/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { Schemas } from '../../../../base/common/network.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IPreferencesService } from './preferences.js';
import { Settings2EditorModel } from './preferencesModels.js';

const SettingsEditorIcon = registerIcon('settings-editor-label-icon', Codicon.settings, nls.localize('settingsEditorLabelIcon', 'Icon of the settings editor label.'));

export class SettingsEditor2Input extends EditorInput {

	static readonly ID: string = 'workbench.input.settings2';
	private readonly _settingsModel: Settings2EditorModel;

	readonly resource: URI = URI.from({
		scheme: Schemas.vscodeSettings,
		path: `settingseditor`
	});

	constructor(
		@IPreferencesService _preferencesService: IPreferencesService,
	) {
		super();

		this._settingsModel = _preferencesService.createSettings2EditorModel();
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
		consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
		return super.matches(otherInput) || otherInput instanceof SettingsEditor2Input;
	}

	override get typeId(): string {
		return SettingsEditor2Input.ID;
	}

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return nls.localize('settingsEditor2InputName', "Settings");
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return SettingsEditorIcon;
	}

	override async resolve(): Promise<Settings2EditorModel> {
		consoleObservableLogger.debug('>>> Entering resolve()');
		consoleObservableLogger.debug('<<< Exiting resolve()');
		return this._settingsModel;
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._settingsModel.dispose();

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

const PreferencesEditorIcon = registerIcon('preferences-editor-label-icon', Codicon.settings, nls.localize('preferencesEditorLabelIcon', 'Icon of the preferences editor label.'));

export class PreferencesEditorInput extends EditorInput {

	static readonly ID: string = 'workbench.input.preferences';

	readonly resource: URI = URI.from({
		scheme: Schemas.vscodeSettings,
		path: `preferenceseditor`
	});

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		return super.matches(otherInput) || otherInput instanceof PreferencesEditorInput;
	}

	override get typeId(): string {
		return PreferencesEditorInput.ID;
	}

	override getName(): string {
		return nls.localize('preferencesEditorInputName', "Preferences");
	}

	override getIcon(): ThemeIcon {
		return PreferencesEditorIcon;
	}

	override async resolve(): Promise<null> {
		return null;
	}
}
