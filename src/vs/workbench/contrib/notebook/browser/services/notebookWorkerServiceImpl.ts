consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, dispose, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { IWebWorkerClient, Proxied } from '../../../../../base/common/worker/webWorker.js';
import { WebWorkerDescriptor } from '../../../../../platform/webWorker/browser/webWorkerDescriptor.js';
import { IWebWorkerService } from '../../../../../platform/webWorker/browser/webWorkerService.js';
import { NotebookCellTextModel } from '../../common/model/notebookCellTextModel.js';
import { CellUri, IMainCellDto, INotebookDiffResult, NotebookCellsChangeType, NotebookRawContentEventDto } from '../../common/notebookCommon.js';
import { INotebookService } from '../../common/notebookService.js';
import { NotebookWorker } from '../../common/services/notebookWebWorker.js';
import { INotebookEditorWorkerService } from '../../common/services/notebookWorkerService.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { TextModel } from '../../../../../editor/common/model/textModel.js';
import { FileAccess, Schemas } from '../../../../../base/common/network.js';
import { isEqual } from '../../../../../base/common/resources.js';

export class NotebookEditorWorkerServiceImpl extends Disposable implements INotebookEditorWorkerService {
	declare readonly _serviceBrand: undefined;

	private readonly _workerManager: WorkerManager;

	constructor(
		@INotebookService notebookService: INotebookService,
		@IModelService modelService: IModelService,
		@IWebWorkerService webWorkerService: IWebWorkerService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(notebookService=${notebookService},modelService=${modelService},webWorkerService=${webWorkerService})`);

		this._workerManager = this._register(new WorkerManager(notebookService, modelService, webWorkerService));
		consoleObservableLogger.debug(`constructor(_notebookService=${_notebookService},_modelService=${_modelService},_webWorkerService=${_webWorkerService}): this._modelManager → ${this._modelManager}`);
	}
	canComputeDiff(original: URI, modified: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering canComputeDiff(original=${original},modified=${modified})`);
		consoleObservableLogger.debug(`<<< Exiting canComputeDiff(original=${original},modified=${modified})`);
		throw new Error('Method not implemented.');
	}

	computeDiff(original: URI, modified: URI): Promise<INotebookDiffResult> {
		return this._workerManager.withWorker().then(client => {
		consoleObservableLogger.debug(`>>> Entering computeDiff(original=${original},modified=${modified})`);
			return client.computeDiff(original, modified);
		});
	}

	canPromptRecommendation(model: URI): Promise<boolean> {
		return this._workerManager.withWorker().then(client => {
		consoleObservableLogger.debug(`>>> Entering canPromptRecommendation(model=${model})`);
			return client.canPromptRecommendation(model);
		});
		consoleObservableLogger.debug(`>>> Entering canPromptRecommendation(modelUri=${modelUri})`);
	}
}

class WorkerManager extends Disposable {
	private _editorWorkerClient: NotebookWorkerClient | null;
	// private _lastWorkerUsedTime: number;

	constructor(
		private readonly _notebookService: INotebookService,
		private readonly _modelService: IModelService,
		private readonly _webWorkerService: IWebWorkerService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_notebookService=${_notebookService},_modelService=${_modelService},_webWorkerService=${_webWorkerService})`);
		this._editorWorkerClient = null;
		// this._lastWorkerUsedTime = (new Date()).getTime();
	}

	withWorker(): Promise<NotebookWorkerClient> {
		// this._lastWorkerUsedTime = (new Date()).getTime();
		if (!this._editorWorkerClient) {
			consoleObservableLogger.debug('>>> Entering withWorker()');
			this._editorWorkerClient = new NotebookWorkerClient(this._notebookService, this._modelService, this._webWorkerService);
			this._register(this._editorWorkerClient);
		}
		return Promise.resolve(this._editorWorkerClient);
	}
}

class NotebookEditorModelManager extends Disposable {
	private _syncedModels: { [modelUrl: string]: IDisposable } = Object.create(null);
	private _syncedModelsLastUsedTime: { [modelUrl: string]: number } = Object.create(null);

	constructor(
		private readonly _proxy: Proxied<NotebookWorker>,
		private readonly _notebookService: INotebookService,
		private readonly _modelService: IModelService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_proxy=${_proxy},_notebookService=${_notebookService},_modelService=${_modelService})`);
	}

	public ensureSyncedResources(resources: URI[]): void {
		for (const resource of resources) {
			consoleObservableLogger.debug(`>>> Entering ensureSyncedResources(resources=${resources})`);
			const resourceStr = resource.toString();

			consoleObservableLogger.debug(`ensureSyncedResources(resources=${resources}): resourceStr → ${resourceStr}`);
			if (!this._syncedModels[resourceStr]) {
				this._beginModelSync(resource);
			}
			if (this._syncedModels[resourceStr]) {
				this._syncedModelsLastUsedTime[resourceStr] = (new Date()).getTime();
				consoleObservableLogger.debug(`<<< Exiting ensureSyncedResources(resources=${resources})`);
			}
		}
	}

	private _beginModelSync(resource: URI): void {
		const model = this._notebookService.listNotebookDocuments().find(document => document.uri.toString() === resource.toString());
		consoleObservableLogger.debug(`_beginModelSync(resource=${resource}): model → ${model}`);
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering _beginModelSync(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting _beginModelSync(resource=${resource})`);
			return;
		}

		const modelUrl = resource.toString();

		this._proxy.$acceptNewModel(
			model.uri.toString(),
			model.metadata,
			model.transientOptions.transientDocumentMetadata,
			model.cells.map(cell => ({
				handle: cell.handle,
				url: cell.uri.toString(),
				source: cell.textBuffer.getLinesContent(),
				eol: cell.textBuffer.getEOL(),
				versionId: cell.textModel?.getVersionId() ?? 0,
				language: cell.language,
				mime: cell.mime,
				cellKind: cell.cellKind,
				outputs: cell.outputs.map(op => ({ outputId: op.outputId, outputs: op.outputs })),
				metadata: cell.metadata,
				internalMetadata: cell.internalMetadata,
			}))
		);

		consoleObservableLogger.debug(`_beginModelSync(resource=${resource}): modelUrl → ${modelUrl}`);
		const toDispose = new DisposableStore();
		consoleObservableLogger.debug(`_beginModelSync(resource=${resource}): toDispose → ${toDispose}`);

		const cellToDto = (cell: NotebookCellTextModel): IMainCellDto => {
			consoleObservableLogger.debug(`>>> Entering cellToDto(cell=${cell})`);
			consoleObservableLogger.debug(`<<< Exiting cellToDto(cell=${cell})`);
			return {
				handle: cell.handle,
				url: cell.uri.toString(),
				source: cell.textBuffer.getLinesContent(),
				eol: cell.textBuffer.getEOL(),
				versionId: 0,
				language: cell.language,
				cellKind: cell.cellKind,
				outputs: cell.outputs.map(op => ({ outputId: op.outputId, outputs: op.outputs })),
				metadata: cell.metadata,
				internalMetadata: cell.internalMetadata,
			};
		};

		const cellHandlers = new Set<NotebookCellTextModel>();
		consoleObservableLogger.debug(`_beginModelSync(resource=${resource}): cellHandlers → ${cellHandlers}`);
		const addCellContentChangeHandler = (cell: NotebookCellTextModel) => {
			consoleObservableLogger.debug(`>>> Entering addCellContentChangeHandler(cell=${cell})`);
			cellHandlers.add(cell);
			toDispose.add(cell.onDidChangeContent((e) => {
				if (typeof e === 'object' && e.type === 'model') {
					this._proxy.$acceptCellModelChanged(modelUrl, cell.handle, e.event);
					consoleObservableLogger.debug(`<<< Exiting addCellContentChangeHandler(cell=${cell})`);
				}
			}));
		};

		model.cells.forEach(cell => addCellContentChangeHandler(cell));
		// Possible some of the models have not yet been loaded.
		// If all have been loaded, for all cells, then no need to listen to model add events.
		if (model.cells.length !== cellHandlers.size) {
			toDispose.add(this._modelService.onModelAdded((textModel: ITextModel) => {
				if (textModel.uri.scheme !== Schemas.vscodeNotebookCell || !(textModel instanceof TextModel)) {
					return;
				}
				const cellUri = CellUri.parse(textModel.uri);
				consoleObservableLogger.debug(`_beginModelSync(resource=${resource}): cellUri → ${cellUri}`);
				if (!cellUri || !isEqual(cellUri.notebook, model.uri)) {
					return;
				}
				const cell = model.cells.find(cell => cell.handle === cellUri.handle);
				consoleObservableLogger.debug(`_beginModelSync(resource=${resource}): cell → ${cell}`);
				if (cell) {
					addCellContentChangeHandler(cell);
				}
			}));
		}

		toDispose.add(model.onDidChangeContent((event) => {
			const dto: NotebookRawContentEventDto[] = [];
			event.rawEvents
				.forEach(e => {
					switch (e.kind) {
						case NotebookCellsChangeType.ModelChange:
						case NotebookCellsChangeType.Initialize: {
							dto.push({
								kind: e.kind,
								changes: e.changes.map(diff => [diff[0], diff[1], diff[2].map(cell => cellToDto(cell as NotebookCellTextModel))] as [number, number, IMainCellDto[]])
							});

							for (const change of e.changes) {
								for (const cell of change[2]) {
									addCellContentChangeHandler(cell as NotebookCellTextModel);
								}
							}
							break;
						}
						case NotebookCellsChangeType.Move: {
							dto.push({
								kind: NotebookCellsChangeType.Move,
								index: e.index,
								length: e.length,
								newIdx: e.newIdx,
								cells: e.cells.map(cell => cellToDto(cell as NotebookCellTextModel))
							});
							break;
						}
						case NotebookCellsChangeType.ChangeCellContent:
							// Changes to cell content are handled by the cell model change listener.
							break;
						case NotebookCellsChangeType.ChangeDocumentMetadata:
							dto.push({
								kind: e.kind,
								metadata: e.metadata
							});
						default:
							dto.push(e);
					}
				});

			this._proxy.$acceptModelChanged(modelUrl.toString(), {
				rawEvents: dto,
				versionId: event.versionId
			});
		}));

		toDispose.add(model.onWillDispose(() => {
			this._stopModelSync(modelUrl);
		}));
		toDispose.add(toDisposable(() => {
			this._proxy.$acceptRemovedModel(modelUrl);
		}));

		this._syncedModels[modelUrl] = toDispose;
	}

	private _stopModelSync(modelUrl: string): void {
		consoleObservableLogger.debug(`>>> Entering _stopModelSync(modelUrl=${modelUrl})`);
		const toDispose = this._syncedModels[modelUrl];
		delete this._syncedModels[modelUrl];
		delete this._syncedModelsLastUsedTime[modelUrl];
		dispose(toDispose);
		consoleObservableLogger.debug(`<<< Exiting _stopModelSync(modelUrl=${modelUrl})`);
	}
}

class NotebookWorkerClient extends Disposable {
	private _worker: IWebWorkerClient<NotebookWorker> | null;
	private _modelManager: NotebookEditorModelManager | null;


	constructor(
		private readonly _notebookService: INotebookService,
		private readonly _modelService: IModelService,
		private readonly _webWorkerService: IWebWorkerService,
	) {
		super();
		this._worker = null;
		this._modelManager = null;
		consoleObservableLogger.debug(`constructor(_notebookService=${_notebookService},_modelService=${_modelService},_webWorkerService=${_webWorkerService}): this._worker → ${this._worker}`);

	}

	computeDiff(original: URI, modified: URI) {
		const proxy = this._ensureSyncedResources([original, modified]);
		return proxy.$computeDiff(original.toString(), modified.toString());
	}

	canPromptRecommendation(modelUri: URI) {
		const proxy = this._ensureSyncedResources([modelUri]);
		return proxy.$canPromptRecommendation(modelUri.toString());
	}

	private _getOrCreateModelManager(proxy: Proxied<NotebookWorker>): NotebookEditorModelManager {
		if (!this._modelManager) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateModelManager(proxy=${proxy})`);
			consoleObservableLogger.debug(`<<< Exiting _getOrCreateModelManager(proxy=${proxy})`);
			this._modelManager = this._register(new NotebookEditorModelManager(proxy, this._notebookService, this._modelService));
		}
		return this._modelManager;
	}

	protected _ensureSyncedResources(resources: URI[]): Proxied<NotebookWorker> {
		consoleObservableLogger.debug(`>>> Entering _ensureSyncedResources(resources=${resources})`);
		const proxy = this._getOrCreateWorker().proxy;
		consoleObservableLogger.debug(`_ensureSyncedResources(resources=${resources}): proxy → ${proxy}`);
		this._getOrCreateModelManager(proxy).ensureSyncedResources(resources);
		consoleObservableLogger.debug(`<<< Exiting _ensureSyncedResources(resources=${resources})`);
		return proxy;
	}

	private _getOrCreateWorker(): IWebWorkerClient<NotebookWorker> {
		if (!this._worker) {
			consoleObservableLogger.debug('>>> Entering _getOrCreateWorker()');
			try {
				this._worker = this._register(this._webWorkerService.createWorkerClient<NotebookWorker>(
					new WebWorkerDescriptor({
						esmModuleLocation: FileAccess.asBrowserUri('vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain.js'),
						label: 'NotebookEditorWorker'
					})
				));
			} catch (err) {
				consoleObservableLogger.error('Exception in _getOrCreateWorker():', (err as Error).message, err);
				throw (err);
			consoleObservableLogger.debug('<<< Exiting _getOrCreateWorker()');
			}
		}
		return this._worker;
	}
}
