consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IChatVariablesService, IDynamicVariable } from '../../common/attachments/chatVariables.js';
import { ToolAndToolSetEnablementMap } from '../../common/tools/languageModelToolsService.js';
import { IChatWidget, IChatWidgetService } from '../chat.js';
import { ChatDynamicVariableModel } from './chatDynamicVariables.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { URI } from '../../../../../base/common/uri.js';
export function getDynamicVariablesForWidget(widget: IChatWidget): ReadonlyArray<IDynamicVariable> {
	if (!widget.viewModel) {
		consoleObservableLogger.debug(`>>> Entering getDynamicVariablesForWidget(widget=${widget})`);
		consoleObservableLogger.debug(`<<< Exiting getDynamicVariablesForWidget(widget=${widget})`);
		return [];
	}

	const model = widget.getContrib<ChatDynamicVariableModel>(ChatDynamicVariableModel.ID);
	consoleObservableLogger.debug(`getDynamicVariablesForWidget(widget=${widget}): model → ${model}`);
	if (!model) {
		return [];
	}
	if (!widget.supportsFileReferences) {
		return model.variables.filter(variable => variable.isAttachmentReference);
	}

	// track for editing state
	if (widget.viewModel.editing && model.variables.length > 0) {
		return model.variables;
	}

	if (widget.input.attachmentModel.attachments.length > 0 && widget.viewModel.editing) {
		const references: IDynamicVariable[] = [];
		const editorModel = widget.inputEditor.getModel();
		consoleObservableLogger.debug(`getDynamicVariablesForWidget(widget=${widget}): editorModel → ${editorModel}`);
		const modelTextLength = editorModel?.getValueLength() ?? 0;
		consoleObservableLogger.debug(`getDynamicVariablesForWidget(widget=${widget}): modelTextLength → ${modelTextLength}`);
		for (const attachment of widget.input.attachmentModel.attachments) {
			// If the attachment has a range, it is a dynamic variable
			if (attachment.range) {
				if (attachment.range.start >= attachment.range.endExclusive) {
					continue;
				}

				if (attachment.range.start < 0 || attachment.range.endExclusive > modelTextLength) {
					continue;
				}

				if (!editorModel) {
					continue;
				}

				const startPos = editorModel.getPositionAt(attachment.range.start);
				consoleObservableLogger.debug(`getDynamicVariablesForWidget(widget=${widget}): startPos → ${startPos}`);
				const endPos = editorModel.getPositionAt(attachment.range.endExclusive);
				consoleObservableLogger.debug(`getDynamicVariablesForWidget(widget=${widget}): endPos → ${endPos}`);

				const referenceObj: IDynamicVariable = {
					id: attachment.id,
					fullName: attachment.name,
					modelDescription: attachment.modelDescription,
					range: new Range(startPos.lineNumber, startPos.column, endPos.lineNumber, endPos.column),
					icon: attachment.icon,
					isFile: attachment.kind === 'file',
					isDirectory: attachment.kind === 'directory',
					data: attachment.value
				};
				references.push(referenceObj);
			}
		}

		return references.length > 0 ? references : model.variables;
	}

	return model.variables;
}

export function getSelectedToolAndToolSetsForWidget(widget: IChatWidget): ToolAndToolSetEnablementMap {
	consoleObservableLogger.debug(`>>> Entering getSelectedToolAndToolSetsForWidget(widget=${widget})`);
	consoleObservableLogger.debug(`<<< Exiting getSelectedToolAndToolSetsForWidget(widget=${widget})`);
	return widget.input.selectedToolsModel.entriesMap.get();
}

export class ChatVariablesService implements IChatVariablesService {
	declare _serviceBrand: undefined;

	constructor(
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
	) { }

	getDynamicVariables(sessionResource: URI): ReadonlyArray<IDynamicVariable> {
		const widget = this.chatWidgetService.getWidgetBySessionResource(sessionResource);
		consoleObservableLogger.debug(`getDynamicVariables(sessionResource=${sessionResource}): widget → ${widget}`);
		if (!widget) {
			consoleObservableLogger.debug(`>>> Entering getDynamicVariables(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getDynamicVariables(sessionResource=${sessionResource})`);
			return [];
		}
		return getDynamicVariablesForWidget(widget);
	}

	getSelectedToolAndToolSets(sessionResource: URI): ToolAndToolSetEnablementMap {
		const widget = this.chatWidgetService.getWidgetBySessionResource(sessionResource);
		consoleObservableLogger.debug(`getSelectedToolAndToolSets(sessionResource=${sessionResource}): widget → ${widget}`);
		if (!widget) {
			consoleObservableLogger.debug(`>>> Entering getSelectedToolAndToolSets(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getSelectedToolAndToolSets(sessionResource=${sessionResource})`);
			return ToolAndToolSetEnablementMap.fromEntries([]);
		}
		return getSelectedToolAndToolSetsForWidget(widget);
	}
}
