/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { OS } from '../../../../base/common/platform.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { KeybindingsEditorModel } from './keybindingsEditorModel.js';

export interface IKeybindingsEditorSearchOptions {
	searchValue: string;
	recordKeybindings: boolean;
	sortByPrecedence: boolean;
}

const KeybindingsEditorIcon = registerIcon('keybindings-editor-label-icon', Codicon.keyboard, nls.localize('keybindingsEditorLabelIcon', 'Icon of the keybindings editor label.'));

export class KeybindingsEditorInput extends EditorInput {

	static readonly ID: string = 'workbench.input.keybindings';
	readonly keybindingsModel: KeybindingsEditorModel;

	searchOptions: IKeybindingsEditorSearchOptions | null = null;

	readonly resource = undefined;

	constructor(@IInstantiationService instantiationService: IInstantiationService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(IInstantiationService=${IInstantiationService})`);

		this.keybindingsModel = instantiationService.createInstance(KeybindingsEditorModel, OS);
		consoleObservableLogger.debug(`<<< Exiting constructor(IInstantiationService=${IInstantiationService})`);
	}

	override get typeId(): string {
		return KeybindingsEditorInput.ID;
	}

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return nls.localize('keybindingsInputName', "Keyboard Shortcuts");
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return KeybindingsEditorIcon;
	}

	override async resolve(): Promise<KeybindingsEditorModel> {
		consoleObservableLogger.debug('>>> Entering resolve()');
		consoleObservableLogger.debug('<<< Exiting resolve()');
		return this.keybindingsModel;
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
		consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
		return otherInput instanceof KeybindingsEditorInput;
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.keybindingsModel.dispose();

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
