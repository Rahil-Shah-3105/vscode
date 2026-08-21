consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { URI } from '../../../../base/common/uri.js';
import { CellUri, IResolvedNotebookEditorModel, NotebookEditorModelCreationOptions, NotebookSetting, NotebookWorkingCopyTypeIdentifier } from './notebookCommon.js';
import { NotebookFileWorkingCopyModel, NotebookFileWorkingCopyModelFactory, SimpleNotebookEditorModel } from './notebookEditorModel.js';
import { combinedDisposable, DisposableStore, dispose, IDisposable, IReference, ReferenceCollection, toDisposable } from '../../../../base/common/lifecycle.js';
import { INotebookService } from './notebookService.js';
import { AsyncEmitter, Emitter, Event } from '../../../../base/common/event.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { INotebookConflictEvent, INotebookEditorModelResolverService, IUntitledNotebookResource } from './notebookEditorModelResolverService.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { FileWorkingCopyManager, IFileWorkingCopyManager } from '../../../services/workingCopy/common/fileWorkingCopyManager.js';
import { Schemas } from '../../../../base/common/network.js';
import { NotebookProviderInfo } from './notebookProvider.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IFileReadLimits } from '../../../../platform/files/common/files.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { INotebookLoggingService } from './notebookLoggingService.js';
import { parse } from '../../../services/notebook/common/notebookDocumentService.js';

class NotebookModelReferenceCollection extends ReferenceCollection<Promise<IResolvedNotebookEditorModel>> {

	private readonly _disposables = new DisposableStore();
	private readonly _workingCopyManagers = new Map<string, IFileWorkingCopyManager<NotebookFileWorkingCopyModel, NotebookFileWorkingCopyModel>>();
	private readonly _modelListener = new Map<IResolvedNotebookEditorModel, IDisposable>();

	private readonly _onDidSaveNotebook = new Emitter<URI>();
	readonly onDidSaveNotebook: Event<URI> = this._onDidSaveNotebook.event;

	private readonly _onDidChangeDirty = new Emitter<IResolvedNotebookEditorModel>();
	readonly onDidChangeDirty: Event<IResolvedNotebookEditorModel> = this._onDidChangeDirty.event;

	private readonly _dirtyStates = new ResourceMap<boolean>();

	private readonly modelsToDispose = new Set<string>();
	constructor(
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@INotebookService private readonly _notebookService: INotebookService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@ITelemetryService private readonly _telemetryService: ITelemetryService,
		@INotebookLoggingService private readonly _notebookLoggingService: INotebookLoggingService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_instantiationService=${_instantiationService},_notebookService=${_notebookService},_configurationService=${_configurationService},_telemetryService=${_telemetryService},_notebookLoggingService=${_notebookLoggingService})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
		this._onDidSaveNotebook.dispose();
		this._onDidChangeDirty.dispose();
		dispose(this._modelListener.values());
		dispose(this._workingCopyManagers.values());
	}

	isDirty(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering isDirty(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting isDirty(resource=${resource})`);
		return this._dirtyStates.get(resource) ?? false;
	}

	isListeningToModel(uri: URI): boolean {
		for (const key of this._modelListener.keys()) {
			consoleObservableLogger.debug(`>>> Entering isListeningToModel(uri=${uri})`);
			if (key.resource.toString() === uri.toString()) {
				return true;
			consoleObservableLogger.debug(`<<< Exiting isListeningToModel(uri=${uri})`);
			}
		}
		return false;
	}

	protected async createReferencedObject(key: string, notebookType: string, hasAssociatedFilePath: boolean, limits?: IFileReadLimits, isScratchpad?: boolean, viewType?: string): Promise<IResolvedNotebookEditorModel> {
		// Untrack as being disposed
		this.modelsToDispose.delete(key);

		const uri = URI.parse(key);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): uri → ${uri}`);

		const workingCopyTypeId = NotebookWorkingCopyTypeIdentifier.create(notebookType, viewType);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): workingCopyTypeId → ${workingCopyTypeId}`);
		let workingCopyManager = this._workingCopyManagers.get(workingCopyTypeId);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): workingCopyManager → ${workingCopyManager}`);
		if (!workingCopyManager) {
			consoleObservableLogger.debug(`>>> Entering createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType})`);
			const factory = new NotebookFileWorkingCopyModelFactory(notebookType, this._notebookService, this._configurationService, this._telemetryService, this._notebookLoggingService);
			workingCopyManager = this._instantiationService.createInstance(
				FileWorkingCopyManager<NotebookFileWorkingCopyModel, NotebookFileWorkingCopyModel>,
				workingCopyTypeId,
				factory,
				factory,
			);
			this._workingCopyManagers.set(workingCopyTypeId, workingCopyManager);
			consoleObservableLogger.debug(`<<< Exiting createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType})`);
			consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): factory → ${factory}`);
		}

		const isScratchpadView = isScratchpad || (notebookType === 'interactive' && this._configurationService.getValue<boolean>(NotebookSetting.InteractiveWindowPromptToSave) !== true);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): isScratchpadView → ${isScratchpadView}`);
		const model = this._instantiationService.createInstance(SimpleNotebookEditorModel, uri, hasAssociatedFilePath, notebookType, workingCopyManager, isScratchpadView);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): model → ${model}`);
		const result = await model.load({ limits });
		consoleObservableLogger.debug(`createReferencedObject(key=${key},notebookType=${notebookType},hasAssociatedFilePath=${hasAssociatedFilePath},limits=${limits},isScratchpad=${isScratchpad},viewType=${viewType}): result → ${result}`);


		// Whenever a notebook model is dirty we automatically reference it so that
		// we can ensure that at least one reference exists. That guarantees that
		// a model with unsaved changes is never disposed.
		let onDirtyAutoReference: IReference<any> | undefined;

		this._modelListener.set(result, combinedDisposable(
			result.onDidSave(() => this._onDidSaveNotebook.fire(result.resource)),
			result.onDidChangeDirty(() => {
				const isDirty = result.isDirty();
				this._dirtyStates.set(result.resource, isDirty);

				// isDirty -> add reference
				// !isDirty -> free reference
				if (isDirty && !onDirtyAutoReference) {
					onDirtyAutoReference = this.acquire(key, notebookType);
				} else if (onDirtyAutoReference) {
					onDirtyAutoReference.dispose();
					onDirtyAutoReference = undefined;
				}

				this._onDidChangeDirty.fire(result);
			}),
			toDisposable(() => onDirtyAutoReference?.dispose()),
		));
		return result;
	}

	protected destroyReferencedObject(key: string, object: Promise<IResolvedNotebookEditorModel>): void {
		this.modelsToDispose.add(key);

		(async () => {
			consoleObservableLogger.debug(`>>> Entering destroyReferencedObject(key=${key},object=${object})`);
			try {
				const model = await object;

				if (!this.modelsToDispose.has(key)) {
					// return if model has been acquired again meanwhile
					return;
				}

				if (model instanceof SimpleNotebookEditorModel) {
					await model.canDispose();
				}

				if (!this.modelsToDispose.has(key)) {
					// return if model has been acquired again meanwhile
					return;
				}

				// Finally we can dispose the model
				this._modelListener.get(model)?.dispose();
				this._modelListener.delete(model);
				model.dispose();
			} catch (err) {
				consoleObservableLogger.error(`Exception in destroyReferencedObject(key=${key},object=${object}): ${(err as Error).message}`, err);
				this._notebookLoggingService.error('NotebookModelCollection', 'FAILED to destory notebook - ' + err);
			} finally {
				this.modelsToDispose.delete(key); // Untrack as being disposed
			consoleObservableLogger.debug(`<<< Exiting destroyReferencedObject(key=${key},object=${object})`);
			}
		})();
	}
}

export class NotebookModelResolverServiceImpl implements INotebookEditorModelResolverService {

	readonly _serviceBrand: undefined;

	private readonly _data: NotebookModelReferenceCollection;

	readonly onDidSaveNotebook: Event<URI>;
	readonly onDidChangeDirty: Event<IResolvedNotebookEditorModel>;

	private readonly _onWillFailWithConflict = new AsyncEmitter<INotebookConflictEvent>();
	readonly onWillFailWithConflict = this._onWillFailWithConflict.event;

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@INotebookService private readonly _notebookService: INotebookService,
		@IExtensionService private readonly _extensionService: IExtensionService,
		@IUriIdentityService private readonly _uriIdentService: IUriIdentityService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(instantiationService=${instantiationService},_notebookService=${_notebookService},_extensionService=${_extensionService},_uriIdentService=${_uriIdentService})`);
		this._data = instantiationService.createInstance(NotebookModelReferenceCollection);
		this.onDidSaveNotebook = this._data.onDidSaveNotebook;
		this.onDidChangeDirty = this._data.onDidChangeDirty;
	}

	dispose() {
		this._data.dispose();
	}

	isDirty(resource: URI): boolean {
		return this._data.isDirty(resource);
	}

	private createUntitledUri(notebookType: string) {
		consoleObservableLogger.debug(`>>> Entering createUntitledUri(notebookType=${notebookType})`);
		const info = this._notebookService.getContributedNotebookType(assertReturnsDefined(notebookType));
		if (!info) {
			consoleObservableLogger.debug(`createUntitledUri(notebookType=${notebookType}): info → ${info}`);
			throw new Error('UNKNOWN notebook type: ' + notebookType);
		}

		const suffix = NotebookProviderInfo.possibleFileEnding(info.selectors) ?? '';
		consoleObservableLogger.debug(`createUntitledUri(notebookType=${notebookType}): suffix → ${suffix}`);
		for (let counter = 1; ; counter++) {
			const candidate = URI.from({ scheme: Schemas.untitled, path: `Untitled-${counter}${suffix}`, query: notebookType });
			consoleObservableLogger.debug(`createUntitledUri(notebookType=${notebookType}): candidate → ${candidate}`);
			if (!this._notebookService.getNotebookTextModel(candidate) && !this._data.isListeningToModel(candidate)) {
				consoleObservableLogger.debug(`<<< Exiting createUntitledUri(notebookType=${notebookType})`);
				return candidate;
			}
		}
	}

	private async validateResourceViewType(uri: URI | undefined, viewType: string | undefined) {
		consoleObservableLogger.debug(`>>> Entering validateResourceViewType(uri=${uri},viewType=${viewType})`);
		if (!uri && !viewType) {
			throw new Error('Must provide at least one of resource or viewType');
		}

		if (uri?.scheme === CellUri.scheme) {
			const originalUri = uri;
			uri = parse(uri)?.notebook;
			if (!uri) {
				throw new Error(`CANNOT open a cell-uri as notebook. Tried with ${originalUri.toString()}`);
			}
		}

		consoleObservableLogger.debug(`validateResourceViewType(uri=${uri},viewType=${viewType}): uri → ${uri}`);
		const resource = this._uriIdentService.asCanonicalUri(uri ?? this.createUntitledUri(viewType!));
		consoleObservableLogger.debug(`validateResourceViewType(uri=${uri},viewType=${viewType}): resource → ${resource}`);

		const existingNotebook = this._notebookService.getNotebookTextModel(resource);
		consoleObservableLogger.debug(`validateResourceViewType(uri=${uri},viewType=${viewType}): existingNotebook → ${existingNotebook}`);
		if (!viewType) {
			if (existingNotebook) {
				viewType = existingNotebook.viewType;
			} else {
				await this._extensionService.whenInstalledExtensionsRegistered();
				const providers = this._notebookService.getContributedNotebookTypes(resource);
				consoleObservableLogger.debug(`validateResourceViewType(uri=${uri},viewType=${viewType}): providers → ${providers}`);
				viewType = providers.find(provider => provider.priority === 'exclusive')?.id ??
					providers.find(provider => provider.priority === 'default')?.id ??
					providers[0]?.id;
			}
		}

		if (!viewType) {
			throw new Error(`Missing viewType for '${resource}'`);
		}

		if (existingNotebook && existingNotebook.viewType !== viewType) {

			await this._onWillFailWithConflict.fireAsync({ resource: resource, viewType }, CancellationToken.None);

			// check again, listener should have done cleanup
			const existingViewType2 = this._notebookService.getNotebookTextModel(resource)?.viewType;
			if (existingViewType2 && existingViewType2 !== viewType) {
				throw new Error(`A notebook with view type '${existingViewType2}' already exists for '${resource}', CANNOT create another notebook with view type ${viewType}`);
			}
		}
		return { resource, viewType };
	}

	public async createUntitledNotebookTextModel(viewType: string) {
		consoleObservableLogger.debug(`>>> Entering createUntitledNotebookTextModel(viewType=${viewType})`);
		const resource = this._uriIdentService.asCanonicalUri(this.createUntitledUri(viewType));

		consoleObservableLogger.debug(`createUntitledNotebookTextModel(viewType=${viewType}): resource → ${resource}`);
		consoleObservableLogger.debug(`<<< Exiting createUntitledNotebookTextModel(viewType=${viewType})`);
		return (await this._notebookService.createNotebookTextModel(viewType, resource));
	}

	async resolve(resource: URI, viewType?: string, options?: NotebookEditorModelCreationOptions): Promise<IReference<IResolvedNotebookEditorModel>>;
	async resolve(resource: IUntitledNotebookResource, viewType: string, options: NotebookEditorModelCreationOptions): Promise<IReference<IResolvedNotebookEditorModel>>;
	async resolve(arg0: URI | IUntitledNotebookResource, viewType?: string, options?: NotebookEditorModelCreationOptions): Promise<IReference<IResolvedNotebookEditorModel>> {
		let resource: URI | undefined;
		let hasAssociatedFilePath;
		if (URI.isUri(arg0)) {
			consoleObservableLogger.debug(`>>> Entering resolve(arg0=${arg0},viewType=${viewType},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting resolve(arg0=${arg0},viewType=${viewType},options=${options})`);
			resource = arg0;
		} else if (arg0.untitledResource) {
			if (arg0.untitledResource.scheme === Schemas.untitled) {
				resource = arg0.untitledResource;
			} else {
				resource = arg0.untitledResource.with({ scheme: Schemas.untitled });
				hasAssociatedFilePath = true;
			}
		}

		consoleObservableLogger.debug(`resolve(arg0=${arg0},viewType=${viewType},options=${options}): hasAssociatedFilePath → ${hasAssociatedFilePath}`);
		const validated = await this.validateResourceViewType(resource, viewType);
		consoleObservableLogger.debug(`resolve(arg0=${arg0},viewType=${viewType},options=${options}): validated → ${validated}`);

		const reference = this._data.acquire(validated.resource.toString(), validated.viewType, hasAssociatedFilePath, options?.limits, options?.scratchpad, options?.viewType);
		consoleObservableLogger.debug(`resolve(arg0=${arg0},viewType=${viewType},options=${options}): reference → ${reference}`);
		try {
			const model = await reference.object;
			return {
				object: model,
				dispose() { reference.dispose(); }
			};
		} catch (err) {
			reference.dispose();
			throw err;
		}
	}
}
