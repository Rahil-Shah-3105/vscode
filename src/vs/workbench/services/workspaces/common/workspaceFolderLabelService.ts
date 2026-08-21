consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkspaceFolder } from '../../../../platform/workspace/common/workspace.js';

export const IWorkspaceFolderLabelService = createDecorator<IWorkspaceFolderLabelService>('workspaceFolderLabelService');

export interface IWorkspaceFolderLabelService {
	readonly _serviceBrand: undefined;
	getWorkspaceFolderLabel(folder: IWorkspaceFolder, verbose?: boolean): string | undefined;
}

export class WorkspaceFolderLabelService implements IWorkspaceFolderLabelService {

	declare readonly _serviceBrand: undefined;

	getWorkspaceFolderLabel(_folder: IWorkspaceFolder, _verbose?: boolean): undefined {
		consoleObservableLogger.debug(`>>> Entering getWorkspaceFolderLabel(_folder=${_folder},_verbose=${_verbose})`);
		consoleObservableLogger.debug(`<<< Exiting getWorkspaceFolderLabel(_folder=${_folder},_verbose=${_verbose})`);
		return undefined;
	}
}

registerSingleton(IWorkspaceFolderLabelService, WorkspaceFolderLabelService, InstantiationType.Delayed);
