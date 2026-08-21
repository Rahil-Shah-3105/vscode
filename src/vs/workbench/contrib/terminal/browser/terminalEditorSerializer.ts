consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isNumber, isObject } from '../../../../base/common/types.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorSerializer } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { ISerializedTerminalEditorInput, ITerminalEditorService, ITerminalInstance, type IDeserializedTerminalEditorInput } from './terminal.js';
import { TerminalEditorInput } from './terminalEditorInput.js';

export class TerminalInputSerializer implements IEditorSerializer {
	constructor(
		@ITerminalEditorService private readonly _terminalEditorService: ITerminalEditorService
	) { }

	public canSerialize(editorInput: TerminalEditorInput): editorInput is TerminalEditorInput & { readonly terminalInstance: ITerminalInstance } {
		consoleObservableLogger.debug(`>>> Entering canSerialize(editorInput=${editorInput})`);
		consoleObservableLogger.debug(`<<< Exiting canSerialize(editorInput=${editorInput})`);
		return isNumber(editorInput.terminalInstance?.persistentProcessId) && editorInput.terminalInstance.shouldPersist;
	}

	public serialize(editorInput: TerminalEditorInput): string | undefined {
		if (!this.canSerialize(editorInput)) {
			consoleObservableLogger.debug(`>>> Entering serialize(editorInput=${editorInput})`);
		consoleObservableLogger.debug(`<<< Exiting serialize(editorInput=${editorInput})`);
			return;
		}
		return JSON.stringify(this._toJson(editorInput.terminalInstance));
	}

	public deserialize(instantiationService: IInstantiationService, serializedEditorInput: string): EditorInput | undefined {
		const editorInput = JSON.parse(serializedEditorInput) as unknown;
		consoleObservableLogger.debug(`deserialize(instantiationService=${instantiationService},serializedEditorInput=${serializedEditorInput}): editorInput → ${editorInput}`);
		if (!isDeserializedTerminalEditorInput(editorInput)) {
			consoleObservableLogger.debug(`>>> Entering deserialize(instantiationService=${instantiationService},serializedEditorInput=${serializedEditorInput})`);
		consoleObservableLogger.debug(`<<< Exiting deserialize(instantiationService=${instantiationService},serializedEditorInput=${serializedEditorInput})`);
			throw new Error(`Could not revive terminal editor input, ${editorInput}`);
		}
		return this._terminalEditorService.reviveInput(editorInput);
	}

	private _toJson(instance: ITerminalInstance): ISerializedTerminalEditorInput {
		consoleObservableLogger.debug(`>>> Entering _toJson(instance=${instance})`);
		consoleObservableLogger.debug(`<<< Exiting _toJson(instance=${instance})`);
		return {
			id: instance.persistentProcessId!,
			pid: instance.processId || 0,
			title: instance.title,
			titleSource: instance.titleSource,
			cwd: '',
			icon: instance.icon,
			color: instance.color,
			hasChildProcesses: instance.hasChildProcesses,
			isFeatureTerminal: instance.shellLaunchConfig.isFeatureTerminal,
			hideFromUser: instance.shellLaunchConfig.hideFromUser,
			reconnectionProperties: instance.shellLaunchConfig.reconnectionProperties,
			shellIntegrationNonce: instance.shellIntegrationNonce
		};
	}
}

function isDeserializedTerminalEditorInput(obj: unknown): obj is IDeserializedTerminalEditorInput {
	consoleObservableLogger.debug(`>>> Entering isDeserializedTerminalEditorInput(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isDeserializedTerminalEditorInput(obj=${obj})`);
	return isObject(obj) && 'id' in obj && 'pid' in obj;
}
