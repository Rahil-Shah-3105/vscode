/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import content from './vs_code_editor_walkthrough.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize, localize2 } from '../../../../../nls.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { WalkThroughInput, WalkThroughInputOptions } from '../walkThroughInput.js';
import { FileAccess, Schemas } from '../../../../../base/common/network.js';
import { IEditorSerializer } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { Categories } from '../../../../../platform/action/common/actionCommonCategories.js';
import { walkThroughContentRegistry } from '../../common/walkThroughContentProvider.js';

walkThroughContentRegistry.registerProvider('vs/workbench/contrib/welcomeWalkthrough/browser/editor/vs_code_editor_walkthrough', content);

const typeId = 'workbench.editors.walkThroughInput';
const inputOptions: WalkThroughInputOptions = {
	typeId,
	name: localize('editorWalkThrough.title', "Editor Playground"),
	resource: FileAccess.asBrowserUri('vs/workbench/contrib/welcomeWalkthrough/browser/editor/vs_code_editor_walkthrough.md')
		.with({
			scheme: Schemas.walkThrough,
			query: JSON.stringify({ moduleId: 'vs/workbench/contrib/welcomeWalkthrough/browser/editor/vs_code_editor_walkthrough' })
		}),
	telemetryFrom: 'walkThrough'
};

export class EditorWalkThroughAction extends Action2 {

	public static readonly ID = 'workbench.action.showInteractivePlayground';
	public static readonly LABEL = localize2('editorWalkThrough', 'Interactive Editor Playground');

	constructor() {
		super({
			id: EditorWalkThroughAction.ID,
			title: EditorWalkThroughAction.LABEL,
			category: Categories.Help,
			f1: true,
			metadata: {
				description: localize2('editorWalkThroughMetadata', "Opens an interactive playground for learning about the editor.")
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public override run(serviceAccessor: ServicesAccessor): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(serviceAccessor=${serviceAccessor})`);
		const editorService = serviceAccessor.get(IEditorService);
		consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): editorService → ${editorService}`);
		const instantiationService = serviceAccessor.get(IInstantiationService);
		consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): instantiationService → ${instantiationService}`);
		const input = instantiationService.createInstance(WalkThroughInput, inputOptions);
		consoleObservableLogger.debug(`run(serviceAccessor=${serviceAccessor}): input → ${input}`);
		// TODO @lramos15 adopt the resolver here
		consoleObservableLogger.debug(`<<< Exiting run(serviceAccessor=${serviceAccessor})`);
		return editorService.openEditor(input, { pinned: true })
			.then(() => void (0));
	}
}

export class EditorWalkThroughInputSerializer implements IEditorSerializer {

	static readonly ID = typeId;

	public canSerialize(editorInput: EditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering canSerialize(editorInput=${editorInput})`);
		consoleObservableLogger.debug(`<<< Exiting canSerialize(editorInput=${editorInput})`);
		return true;
	}

	public serialize(editorInput: EditorInput): string {
		consoleObservableLogger.debug(`>>> Entering serialize(editorInput=${editorInput})`);
		consoleObservableLogger.debug(`<<< Exiting serialize(editorInput=${editorInput})`);
		return '';
	}

	public deserialize(instantiationService: IInstantiationService): WalkThroughInput {
		consoleObservableLogger.debug(`>>> Entering deserialize(instantiationService=${instantiationService})`);
		consoleObservableLogger.debug(`<<< Exiting deserialize(instantiationService=${instantiationService})`);
		return instantiationService.createInstance(WalkThroughInput, inputOptions);
	}
}
