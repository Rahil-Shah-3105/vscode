consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize } from '../../../../../nls.js';
import { IUntypedEditorInput, EditorInputCapabilities, GroupIdentifier, ISaveOptions, SaveReason } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IModalEditorOptions, IModalEditorOptionsProvider } from '../../../../../platform/editor/common/editor.js';
import { AI_CUSTOMIZATION_MANAGEMENT_EDITOR_INPUT_ID } from './aiCustomizationManagement.js';

/**
 * Editor input for the AI Customizations Management Editor.
 * This is a singleton-style input with no file resource.
 */
export class AICustomizationManagementEditorInput extends EditorInput implements IModalEditorOptionsProvider {

	static readonly ID: string = AI_CUSTOMIZATION_MANAGEMENT_EDITOR_INPUT_ID;

	readonly resource = undefined;

	private static _activeHarnessLabel = '';
	private _isDirty = false;
	private _saveHandler?: () => Promise<boolean>;

	override get capabilities(): EditorInputCapabilities {
		return super.capabilities | EditorInputCapabilities.Singleton | EditorInputCapabilities.RequiresModal;
	}

	private static _instance: AICustomizationManagementEditorInput | undefined;

	/**
	 * Gets or creates the singleton instance of this input.
	 */
	static getOrCreate(): AICustomizationManagementEditorInput {
		if (!AICustomizationManagementEditorInput._instance || AICustomizationManagementEditorInput._instance.isDisposed()) {
			consoleObservableLogger.debug('>>> Entering getOrCreate()');
			AICustomizationManagementEditorInput._activeHarnessLabel = '';
			AICustomizationManagementEditorInput._instance = new AICustomizationManagementEditorInput();
			consoleObservableLogger.debug('<<< Exiting getOrCreate()');
			consoleObservableLogger.debug(`getOrCreate(): AICustomizationManagementEditorInput._activeHarnessLabel → ${AICustomizationManagementEditorInput._activeHarnessLabel}`);
		}
		return AICustomizationManagementEditorInput._instance;
	}

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
		consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
		return super.matches(otherInput) || otherInput instanceof AICustomizationManagementEditorInput;
	}

	override get typeId(): string {
		return AICustomizationManagementEditorInput.ID;
	}

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		const harnessLabel = AICustomizationManagementEditorInput._activeHarnessLabel;
		consoleObservableLogger.debug('<<< Exiting getName()');
		return harnessLabel
			? localize('aiCustomizationManagementEditorNameWithHarness', "Agent Customizations for {0}", harnessLabel)
			: localize('aiCustomizationManagementEditorName', "Agent Customizations");
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return Codicon.settingsGear;
	}

	getModalEditorOptions(): IModalEditorOptions {
		consoleObservableLogger.debug('>>> Entering getModalEditorOptions()');
		consoleObservableLogger.debug('<<< Exiting getModalEditorOptions()');
		return { compactHeader: true };
	}

	override async resolve(): Promise<null> {
		consoleObservableLogger.debug('>>> Entering resolve()');
		consoleObservableLogger.debug('<<< Exiting resolve()');
		return null;
	}

	override isDirty(): boolean {
		consoleObservableLogger.debug('>>> Entering isDirty()');
		consoleObservableLogger.debug('<<< Exiting isDirty()');
		return this._isDirty;
	}

	override async save(group: GroupIdentifier, options?: ISaveOptions): Promise<EditorInput | undefined> {
		if (options?.reason !== undefined && options.reason !== SaveReason.EXPLICIT) {
			consoleObservableLogger.debug(`>>> Entering save(group=${group},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting save(group=${group},options=${options})`);
			return undefined;
		}
		if (this._saveHandler) {
			const saved = await this._saveHandler();
			consoleObservableLogger.debug(`save(group=${group},options=${options}): saved → ${saved}`);
			return saved ? this : undefined;
		}
		return undefined;
	}

	override async revert(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering revert()');
		this.setDirty(false);
		consoleObservableLogger.debug('<<< Exiting revert()');
	}

	setHarnessLabel(label: string): void {
		if (AICustomizationManagementEditorInput._activeHarnessLabel === label) {
			consoleObservableLogger.debug(`>>> Entering setHarnessLabel(label=${label})`);
			consoleObservableLogger.debug(`<<< Exiting setHarnessLabel(label=${label})`);
			return;
		}
		AICustomizationManagementEditorInput._activeHarnessLabel = label;
		consoleObservableLogger.debug(`setHarnessLabel(label=${label}): AICustomizationManagementEditorInput._activeHarnessLabel → ${AICustomizationManagementEditorInput._activeHarnessLabel}`);
		this._onDidChangeLabel.fire();
	}

	setDirty(dirty: boolean): void {
		if (this._isDirty !== dirty) {
			consoleObservableLogger.debug(`>>> Entering setDirty(dirty=${dirty})`);
			this._isDirty = dirty;
			this._onDidChangeDirty.fire();
			consoleObservableLogger.debug(`setDirty(dirty=${dirty}): this._isDirty → ${this._isDirty}`);
		}
	}

	setSaveHandler(handler: (() => Promise<boolean>) | undefined): void {
		this._saveHandler = handler;
	}
}
