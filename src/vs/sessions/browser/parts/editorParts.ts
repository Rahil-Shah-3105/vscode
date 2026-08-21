/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/editorPart.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { InstantiationType, registerSingleton } from '../../../platform/instantiation/common/extensions.js';
import { EditorParts as EditorPartsBase } from '../../../workbench/browser/parts/editor/editorParts.js';
import { IEditorGroupsService } from '../../../workbench/services/editor/common/editorGroupsService.js';
import { IAgentWorkbenchLayoutService } from '../workbench.js';
import { MainEditorPart } from './editorPart.js';
import { SinglePaneMainEditorPart } from './singlePaneEditorPart.js';

export class EditorParts extends EditorPartsBase {
	protected override createMainEditorPart(): MainEditorPart {
		consoleObservableLogger.debug('>>> Entering createMainEditorPart()');
		const layoutService = this.instantiationService.invokeFunction(accessor => accessor.get(IAgentWorkbenchLayoutService));
		consoleObservableLogger.debug(`createMainEditorPart(): layoutService → ${layoutService}`);
		const editorPart = layoutService.isSinglePaneLayoutEnabled
			? this.instantiationService.createInstance(SinglePaneMainEditorPart, this)
			: this.instantiationService.createInstance(MainEditorPart, this);
		this._register(editorPart.enforcePartOptions({ tabActionReserveSpace: false }));
		consoleObservableLogger.debug(`createMainEditorPart(): editorPart → ${editorPart}`);

		consoleObservableLogger.debug('<<< Exiting createMainEditorPart()');
		return editorPart;
	}
}

registerSingleton(IEditorGroupsService, EditorParts, InstantiationType.Eager);
