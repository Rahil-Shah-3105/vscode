consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../../base/common/cancellation.js';
import { URI, UriComponents } from '../../../../../../base/common/uri.js';
import { localize } from '../../../../../../nls.js';
import { Action2, registerAction2 } from '../../../../../../platform/actions/common/actions.js';
import { IClipboardService } from '../../../../../../platform/clipboard/common/clipboardService.js';
import { ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { contextMenuArg } from './notebookVariablesView.js';
import { INotebookKernelService, VariablesResult } from '../../../common/notebookKernelService.js';
import { INotebookService } from '../../../common/notebookService.js';

export const COPY_NOTEBOOK_VARIABLE_VALUE_ID = 'workbench.debug.viewlet.action.copyWorkspaceVariableValue';
export const COPY_NOTEBOOK_VARIABLE_VALUE_LABEL = localize('copyWorkspaceVariableValue', "Copy Value");
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: COPY_NOTEBOOK_VARIABLE_VALUE_ID,
			title: COPY_NOTEBOOK_VARIABLE_VALUE_LABEL,
			f1: false,
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	run(accessor: ServicesAccessor, context: contextMenuArg): void {
		const clipboardService = accessor.get(IClipboardService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): clipboardService → ${clipboardService}`);

		if (context.value) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},context=${context})`);
			clipboardService.writeText(context.value);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},context=${context})`);
		}
	}
});


registerAction2(class extends Action2 {
	constructor() {
		super({
			id: '_executeNotebookVariableProvider',
			title: localize('executeNotebookVariableProvider', "Execute Notebook Variable Provider"),
			f1: false,
		});
	}

	async run(accessor: ServicesAccessor, resource: UriComponents | undefined): Promise<VariablesResult[]> {
		if (!resource) {
			return [];
		}

		const uri = URI.revive(resource);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): uri → ${uri}`);
		const notebookKernelService = accessor.get(INotebookKernelService);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): notebookKernelService → ${notebookKernelService}`);
		const notebookService = accessor.get(INotebookService);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): notebookService → ${notebookService}`);
		const notebookTextModel = notebookService.getNotebookTextModel(uri);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): notebookTextModel → ${notebookTextModel}`);

		if (!notebookTextModel) {
			return [];
		}

		const selectedKernel = notebookKernelService.getMatchingKernel(notebookTextModel).selected;
		if (selectedKernel && selectedKernel.hasVariableProvider) {
			const variableIterable = selectedKernel.provideVariables(notebookTextModel.uri, undefined, 'named', 0, CancellationToken.None);
			consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): variableIterable → ${variableIterable}`);
			const collected: VariablesResult[] = [];
			for await (const variable of variableIterable) {
				consoleObservableLogger.debug(`>>> Entering await(variableIterable=${variableIterable})`);
				collected.push(variable);
				consoleObservableLogger.debug(`<<< Exiting await(variableIterable=${variableIterable})`);
			}
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): selectedKernel → ${selectedKernel}`);
			return collected;
		}

		return [];
	}
});
