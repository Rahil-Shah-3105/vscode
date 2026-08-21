consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { ILanguageService } from '../../../../editor/common/languages/language.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { parseSavedSearchEditor, parseSerializedSearchEditor } from './searchEditorSerialization.js';
import { IWorkingCopyBackupService } from '../../../services/workingCopy/common/workingCopyBackup.js';
import { SearchConfiguration, SearchEditorWorkingCopyTypeId } from './constants.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { createTextBufferFactoryFromStream } from '../../../../editor/common/model/textModel.js';
import { Emitter } from '../../../../base/common/event.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { SEARCH_RESULT_LANGUAGE_ID } from '../../../services/search/common/search.js';

export type SearchEditorData = { resultsModel: ITextModel; configurationModel: SearchConfigurationModel };

export class SearchConfigurationModel {
	private _onConfigDidUpdate = new Emitter<SearchConfiguration>();
	public readonly onConfigDidUpdate = this._onConfigDidUpdate.event;

	constructor(public config: Readonly<SearchConfiguration>) { }
	updateConfig(config: SearchConfiguration) { this.config = config; this._onConfigDidUpdate.fire(config); }
}

export class SearchEditorModel {
	constructor(
		private resource: URI,
	) { }

	async resolve(): Promise<SearchEditorData> {
		consoleObservableLogger.debug('>>> Entering resolve()');
		consoleObservableLogger.debug('<<< Exiting resolve()');
		return assertReturnsDefined(searchEditorModelFactory.models.get(this.resource)).resolve();
	}
}

class SearchEditorModelFactory {
	models = new ResourceMap<{ resolve: () => Promise<SearchEditorData> }>();

	constructor() { }

	initializeModelFromExistingModel(accessor: ServicesAccessor, resource: URI, config: SearchConfiguration) {
		consoleObservableLogger.debug(`>>> Entering initializeModelFromExistingModel(accessor=${accessor},resource=${resource},config=${config})`);
		if (this.models.has(resource)) {
			throw Error('Unable to contruct model for resource that already exists');
		}

		const languageService = accessor.get(ILanguageService);
		consoleObservableLogger.debug(`initializeModelFromExistingModel(accessor=${accessor},resource=${resource},config=${config}): languageService → ${languageService}`);
		const modelService = accessor.get(IModelService);
		consoleObservableLogger.debug(`initializeModelFromExistingModel(accessor=${accessor},resource=${resource},config=${config}): modelService → ${modelService}`);
		const instantiationService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`initializeModelFromExistingModel(accessor=${accessor},resource=${resource},config=${config}): instantiationService → ${instantiationService}`);
		const workingCopyBackupService = accessor.get(IWorkingCopyBackupService);
		consoleObservableLogger.debug(`initializeModelFromExistingModel(accessor=${accessor},resource=${resource},config=${config}): workingCopyBackupService → ${workingCopyBackupService}`);

		let ongoingResolve: Promise<SearchEditorData> | undefined;

		this.models.set(resource, {
			resolve: () => {
				if (!ongoingResolve) {
					ongoingResolve = (async () => {

						const backup = await this.tryFetchModelFromBackupService(resource, languageService, modelService, workingCopyBackupService, instantiationService);
						if (backup) {
							return backup;
						}

						return Promise.resolve({
							resultsModel: modelService.getModel(resource) ?? modelService.createModel('', languageService.createById(SEARCH_RESULT_LANGUAGE_ID), resource),
							configurationModel: new SearchConfigurationModel(config)
						});
					})();
					consoleObservableLogger.debug(`<<< Exiting initializeModelFromExistingModel(accessor=${accessor},resource=${resource},config=${config})`);
				}
				return ongoingResolve;
			}
		});
	}

	initializeModelFromRawData(accessor: ServicesAccessor, resource: URI, config: SearchConfiguration, contents: string | undefined) {
		consoleObservableLogger.debug(`>>> Entering initializeModelFromRawData(accessor=${accessor},resource=${resource},config=${config},contents=${contents})`);
		if (this.models.has(resource)) {
			throw Error('Unable to contruct model for resource that already exists');
		}

		const languageService = accessor.get(ILanguageService);
		consoleObservableLogger.debug(`initializeModelFromRawData(accessor=${accessor},resource=${resource},config=${config},contents=${contents}): languageService → ${languageService}`);
		const modelService = accessor.get(IModelService);
		consoleObservableLogger.debug(`initializeModelFromRawData(accessor=${accessor},resource=${resource},config=${config},contents=${contents}): modelService → ${modelService}`);
		const instantiationService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`initializeModelFromRawData(accessor=${accessor},resource=${resource},config=${config},contents=${contents}): instantiationService → ${instantiationService}`);
		const workingCopyBackupService = accessor.get(IWorkingCopyBackupService);
		consoleObservableLogger.debug(`initializeModelFromRawData(accessor=${accessor},resource=${resource},config=${config},contents=${contents}): workingCopyBackupService → ${workingCopyBackupService}`);

		let ongoingResolve: Promise<SearchEditorData> | undefined;

		this.models.set(resource, {
			resolve: () => {
				if (!ongoingResolve) {
					ongoingResolve = (async () => {

						const backup = await this.tryFetchModelFromBackupService(resource, languageService, modelService, workingCopyBackupService, instantiationService);
						if (backup) {
							return backup;
						}

						return Promise.resolve({
							resultsModel: modelService.createModel(contents ?? '', languageService.createById(SEARCH_RESULT_LANGUAGE_ID), resource),
							configurationModel: new SearchConfigurationModel(config)
						});
					})();
					consoleObservableLogger.debug(`<<< Exiting initializeModelFromRawData(accessor=${accessor},resource=${resource},config=${config},contents=${contents})`);
				}
				return ongoingResolve;
			}
		});
	}

	initializeModelFromExistingFile(accessor: ServicesAccessor, resource: URI, existingFile: URI) {
		consoleObservableLogger.debug(`>>> Entering initializeModelFromExistingFile(accessor=${accessor},resource=${resource},existingFile=${existingFile})`);
		if (this.models.has(resource)) {
			throw Error('Unable to contruct model for resource that already exists');
		}

		const languageService = accessor.get(ILanguageService);
		consoleObservableLogger.debug(`initializeModelFromExistingFile(accessor=${accessor},resource=${resource},existingFile=${existingFile}): languageService → ${languageService}`);
		const modelService = accessor.get(IModelService);
		consoleObservableLogger.debug(`initializeModelFromExistingFile(accessor=${accessor},resource=${resource},existingFile=${existingFile}): modelService → ${modelService}`);
		const instantiationService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`initializeModelFromExistingFile(accessor=${accessor},resource=${resource},existingFile=${existingFile}): instantiationService → ${instantiationService}`);
		const workingCopyBackupService = accessor.get(IWorkingCopyBackupService);
		consoleObservableLogger.debug(`initializeModelFromExistingFile(accessor=${accessor},resource=${resource},existingFile=${existingFile}): workingCopyBackupService → ${workingCopyBackupService}`);

		let ongoingResolve: Promise<SearchEditorData> | undefined;

		this.models.set(resource, {
			resolve: async () => {
				if (!ongoingResolve) {
					ongoingResolve = (async () => {

						const backup = await this.tryFetchModelFromBackupService(resource, languageService, modelService, workingCopyBackupService, instantiationService);
						if (backup) {
							return backup;
						}

						const { text, config } = await instantiationService.invokeFunction(parseSavedSearchEditor, existingFile);
						return ({
							resultsModel: modelService.createModel(text ?? '', languageService.createById(SEARCH_RESULT_LANGUAGE_ID), resource),
							configurationModel: new SearchConfigurationModel(config)
						});
					})();
					consoleObservableLogger.debug(`<<< Exiting initializeModelFromExistingFile(accessor=${accessor},resource=${resource},existingFile=${existingFile})`);
				}
				return ongoingResolve;
			}
		});
	}

	private async tryFetchModelFromBackupService(resource: URI, languageService: ILanguageService, modelService: IModelService, workingCopyBackupService: IWorkingCopyBackupService, instantiationService: IInstantiationService): Promise<SearchEditorData | undefined> {
		const backup = await workingCopyBackupService.resolve({ resource, typeId: SearchEditorWorkingCopyTypeId });
		consoleObservableLogger.debug(`tryFetchModelFromBackupService(resource=${resource},languageService=${languageService},modelService=${modelService},workingCopyBackupService=${workingCopyBackupService},instantiationService=${instantiationService}): backup → ${backup}`);

		let model = modelService.getModel(resource);
		consoleObservableLogger.debug(`tryFetchModelFromBackupService(resource=${resource},languageService=${languageService},modelService=${modelService},workingCopyBackupService=${workingCopyBackupService},instantiationService=${instantiationService}): model → ${model}`);
		if (!model && backup) {
			consoleObservableLogger.debug(`>>> Entering tryFetchModelFromBackupService(resource=${resource},languageService=${languageService},modelService=${modelService},workingCopyBackupService=${workingCopyBackupService},instantiationService=${instantiationService})`);
			const factory = await createTextBufferFactoryFromStream(backup.value);

			consoleObservableLogger.debug(`tryFetchModelFromBackupService(resource=${resource},languageService=${languageService},modelService=${modelService},workingCopyBackupService=${workingCopyBackupService},instantiationService=${instantiationService}): factory → ${factory}`);
			consoleObservableLogger.debug(`<<< Exiting tryFetchModelFromBackupService(resource=${resource},languageService=${languageService},modelService=${modelService},workingCopyBackupService=${workingCopyBackupService},instantiationService=${instantiationService})`);
			model = modelService.createModel(factory, languageService.createById(SEARCH_RESULT_LANGUAGE_ID), resource);
		}

		if (model) {
			const existingFile = model.getValue();
			consoleObservableLogger.debug(`tryFetchModelFromBackupService(resource=${resource},languageService=${languageService},modelService=${modelService},workingCopyBackupService=${workingCopyBackupService},instantiationService=${instantiationService}): existingFile → ${existingFile}`);
			const { text, config } = parseSerializedSearchEditor(existingFile);
			modelService.destroyModel(resource);
			return ({
				resultsModel: modelService.createModel(text ?? '', languageService.createById(SEARCH_RESULT_LANGUAGE_ID), resource),
				configurationModel: new SearchConfigurationModel(config)
			});
		}
		else {
			return undefined;
		}
	}
}

export const searchEditorModelFactory = new SearchEditorModelFactory();
