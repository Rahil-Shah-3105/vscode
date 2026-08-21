consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { EditorInputCapabilities, IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';

const processExplorerEditorIcon = registerIcon('process-explorer-editor-label-icon', Codicon.serverProcess, localize('processExplorerEditorLabelIcon', 'Icon of the process explorer editor label.'));

export class ProcessExplorerEditorInput extends EditorInput {

	static readonly ID = 'workbench.editor.processExplorer';

	static readonly RESOURCE = URI.from({
		scheme: 'process-explorer',
		path: 'default'
	});

	private static _instance: ProcessExplorerEditorInput;
	static get instance() {
		consoleObservableLogger.debug('>>> Entering instance()');
		if (!ProcessExplorerEditorInput._instance || ProcessExplorerEditorInput._instance.isDisposed()) {
			ProcessExplorerEditorInput._instance = new ProcessExplorerEditorInput();
		}

		consoleObservableLogger.debug('<<< Exiting instance()');
		return ProcessExplorerEditorInput._instance;
	}

	override get typeId(): string { return ProcessExplorerEditorInput.ID; }

	override get editorId(): string | undefined { return ProcessExplorerEditorInput.ID; }

	override get capabilities(): EditorInputCapabilities { return EditorInputCapabilities.Readonly | EditorInputCapabilities.Singleton; }

	readonly resource = ProcessExplorerEditorInput.RESOURCE;

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return localize('processExplorerInputName', "Process Explorer");
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return processExplorerEditorIcon;
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		if (super.matches(other)) {
			consoleObservableLogger.debug(`>>> Entering matches(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting matches(other=${other})`);
			return true;
		}

		return other instanceof ProcessExplorerEditorInput;
	}
}
