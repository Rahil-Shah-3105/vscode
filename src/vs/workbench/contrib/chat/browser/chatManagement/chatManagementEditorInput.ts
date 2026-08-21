/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import * as nls from '../../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { registerIcon } from '../../../../../platform/theme/common/iconRegistry.js';
import { EditorInputCapabilities, IUntypedEditorInput } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';

const ModelsManagementEditorIcon = registerIcon('models-management-editor-label-icon', Codicon.settings, nls.localize('modelsManagementEditorLabelIcon', 'Icon of the Models Management editor label.'));

export class ModelsManagementEditorInput extends EditorInput {

	static readonly ID: string = 'workbench.input.modelsManagement';

	readonly resource = undefined;

	override get capabilities(): EditorInputCapabilities {
		return super.capabilities | EditorInputCapabilities.Singleton | EditorInputCapabilities.RequiresModal;
	}

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
		consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
		return super.matches(otherInput) || otherInput instanceof ModelsManagementEditorInput;
	}

	override get typeId(): string {
		return ModelsManagementEditorInput.ID;
	}

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return nls.localize('modelsManagementEditorInputName', "Language Models");
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return ModelsManagementEditorIcon;
	}

	override async resolve(): Promise<null> {
		consoleObservableLogger.debug('>>> Entering resolve()');
		consoleObservableLogger.debug('<<< Exiting resolve()');
		return null;
	}
}
