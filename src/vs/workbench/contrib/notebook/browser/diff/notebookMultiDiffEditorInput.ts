consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { ITextResourceConfigurationService } from '../../../../../editor/common/services/textResourceConfiguration.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { MultiDiffEditorInput } from '../../../multiDiffEditor/browser/multiDiffEditorInput.js';
import { IMultiDiffSourceResolverService, IResolvedMultiDiffSource, type IMultiDiffSourceResolver } from '../../../multiDiffEditor/browser/multiDiffSourceResolverService.js';
import { NotebookDiffViewModel } from './notebookDiffViewModel.js';
import { NotebookDiffEditorInput } from '../../common/notebookDiffEditorInput.js';
import { NotebookEditorInput } from '../../common/notebookEditorInput.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';

export const NotebookMultiDiffEditorScheme = 'multi-cell-notebook-diff-editor';

export class NotebookMultiDiffEditorInput extends NotebookDiffEditorInput {
	static override readonly ID: string = 'workbench.input.multiDiffNotebookInput';
	static override create(instantiationService: IInstantiationService, resource: URI, name: string | undefined, description: string | undefined, originalResource: URI, viewType: string) {
		consoleObservableLogger.debug(`>>> Entering create(instantiationService=${instantiationService},resource=${resource},name=${name},description=${description},originalResource=${originalResource},viewType=${viewType})`);
		const original = NotebookEditorInput.getOrCreate(instantiationService, originalResource, undefined, viewType);
		const modified = NotebookEditorInput.getOrCreate(instantiationService, resource, undefined, viewType);
		consoleObservableLogger.debug(`create(instantiationService=${instantiationService},resource=${resource},name=${name},description=${description},originalResource=${originalResource},viewType=${viewType}): original → ${original}`);
		consoleObservableLogger.debug(`create(instantiationService=${instantiationService},resource=${resource},name=${name},description=${description},originalResource=${originalResource},viewType=${viewType}): modified → ${modified}`);
		return instantiationService.createInstance(NotebookMultiDiffEditorInput, name, description, original, modified, viewType);
	}
}

export class NotebookMultiDiffEditorWidgetInput extends MultiDiffEditorInput implements IMultiDiffSourceResolver {
	public static createInput(notebookDiffViewModel: NotebookDiffViewModel, instantiationService: IInstantiationService): NotebookMultiDiffEditorWidgetInput {
		consoleObservableLogger.debug(`>>> Entering createInput(notebookDiffViewModel=${notebookDiffViewModel},instantiationService=${instantiationService})`);
		const multiDiffSource = URI.parse(`${NotebookMultiDiffEditorScheme}:${new Date().getMilliseconds().toString() + Math.random().toString()}`);
		consoleObservableLogger.debug(`createInput(notebookDiffViewModel=${notebookDiffViewModel},instantiationService=${instantiationService}): multiDiffSource → ${multiDiffSource}`);
		consoleObservableLogger.debug(`<<< Exiting createInput(notebookDiffViewModel=${notebookDiffViewModel},instantiationService=${instantiationService})`);
		return instantiationService.createInstance(
			NotebookMultiDiffEditorWidgetInput,
			multiDiffSource,
			notebookDiffViewModel
		);
	}
	constructor(
		multiDiffSource: URI,
		private readonly notebookDiffViewModel: NotebookDiffViewModel,
		@ITextModelService _textModelService: ITextModelService,
		@ITextResourceConfigurationService _textResourceConfigurationService: ITextResourceConfigurationService,
		@IInstantiationService _instantiationService: IInstantiationService,
		@IMultiDiffSourceResolverService _multiDiffSourceResolverService: IMultiDiffSourceResolverService,
		@ITextFileService _textFileService: ITextFileService,
	) {
		super(multiDiffSource, undefined, undefined, true, _textModelService, _textResourceConfigurationService, _instantiationService, _multiDiffSourceResolverService, _textFileService);
		consoleObservableLogger.debug(`>>> Entering constructor(multiDiffSource=${multiDiffSource},notebookDiffViewModel=${notebookDiffViewModel},_textModelService=${_textModelService},_textResourceConfigurationService=${_textResourceConfigurationService},_instantiationService=${_instantiationService},_multiDiffSourceResolverService=${_multiDiffSourceResolverService},_textFileService=${_textFileService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(multiDiffSource=${multiDiffSource},notebookDiffViewModel=${notebookDiffViewModel},_textModelService=${_textModelService},_textResourceConfigurationService=${_textResourceConfigurationService},_instantiationService=${_instantiationService},_multiDiffSourceResolverService=${_multiDiffSourceResolverService},_textFileService=${_textFileService})`);
		this._register(_multiDiffSourceResolverService.registerResolver(this));
	}

	canHandleUri(uri: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering canHandleUri(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting canHandleUri(uri=${uri})`);
		return uri.toString() === this.multiDiffSource.toString();
	}

	async resolveDiffSource(_: URI): Promise<IResolvedMultiDiffSource> {
		consoleObservableLogger.debug(`>>> Entering resolveDiffSource(_=${_})`);
		consoleObservableLogger.debug(`<<< Exiting resolveDiffSource(_=${_})`);
		return { resources: this.notebookDiffViewModel };
	}
}
