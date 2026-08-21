consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AsyncReferenceCollection, IReference, ReferenceCollection } from '../../../../../../base/common/lifecycle.js';
import { IModifiedFileEntry } from '../../../../chat/common/editing/chatEditingService.js';
import { INotebookService } from '../../../common/notebookService.js';
import { bufferToStream, VSBuffer } from '../../../../../../base/common/buffer.js';
import { NotebookTextModel } from '../../../common/model/notebookTextModel.js';
import { createDecorator, IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ITextModelService } from '../../../../../../editor/common/services/resolverService.js';


export const INotebookOriginalModelReferenceFactory = createDecorator<INotebookOriginalModelReferenceFactory>('INotebookOriginalModelReferenceFactory');

export interface INotebookOriginalModelReferenceFactory {
	readonly _serviceBrand: undefined;
	getOrCreate(fileEntry: IModifiedFileEntry, viewType: string): Promise<IReference<NotebookTextModel>>;
}


export class OriginalNotebookModelReferenceCollection extends ReferenceCollection<Promise<NotebookTextModel>> {
	private readonly modelsToDispose = new Set<string>();
	constructor(@INotebookService private readonly notebookService: INotebookService,
		@ITextModelService private readonly modelService: ITextModelService
	) {
		super();
	}

	protected override async createReferencedObject(key: string, fileEntry: IModifiedFileEntry, viewType: string): Promise<NotebookTextModel> {
		this.modelsToDispose.delete(key);
		const uri = fileEntry.originalURI;
		const model = this.notebookService.getNotebookTextModel(uri);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},fileEntry=${fileEntry},viewType=${viewType}): model → ${model}`);
		if (model) {
			consoleObservableLogger.debug(`>>> Entering createReferencedObject(key=${key},fileEntry=${fileEntry},viewType=${viewType})`);
			consoleObservableLogger.debug(`<<< Exiting createReferencedObject(key=${key},fileEntry=${fileEntry},viewType=${viewType})`);
			return model;
		}
		const modelRef = await this.modelService.createModelReference(uri);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},fileEntry=${fileEntry},viewType=${viewType}): modelRef → ${modelRef}`);
		const bytes = VSBuffer.fromString(modelRef.object.textEditorModel.getValue());
		consoleObservableLogger.debug(`createReferencedObject(key=${key},fileEntry=${fileEntry},viewType=${viewType}): bytes → ${bytes}`);
		const stream = bufferToStream(bytes);
		consoleObservableLogger.debug(`createReferencedObject(key=${key},fileEntry=${fileEntry},viewType=${viewType}): stream → ${stream}`);
		modelRef.dispose();

		return this.notebookService.createNotebookTextModel(viewType, uri, stream);
	}
	protected override destroyReferencedObject(key: string, modelPromise: Promise<NotebookTextModel>): void {
		this.modelsToDispose.add(key);

		(async () => {
			consoleObservableLogger.debug(`>>> Entering destroyReferencedObject(key=${key},modelPromise=${modelPromise})`);
			try {
				const model = await modelPromise;

				if (!this.modelsToDispose.has(key)) {
					// return if model has been acquired again meanwhile
					return;
				}

				// Finally we can dispose the model
				model.dispose();
			} catch (error) {
				consoleObservableLogger.error(`Exception in destroyReferencedObject(key=${key},modelPromise=${modelPromise}): ${(error as Error).message}`, error);
				// ignore
			} finally {
				this.modelsToDispose.delete(key); // Untrack as being disposed
			consoleObservableLogger.debug(`<<< Exiting destroyReferencedObject(key=${key},modelPromise=${modelPromise})`);
			}
		})();
	}
}

export class NotebookOriginalModelReferenceFactory implements INotebookOriginalModelReferenceFactory {
	readonly _serviceBrand: undefined;
	private _resourceModelCollection: OriginalNotebookModelReferenceCollection & ReferenceCollection<Promise<NotebookTextModel>> /* TS Fail */ | undefined = undefined;
	private get resourceModelCollection() {
		consoleObservableLogger.debug('>>> Entering resourceModelCollection()');
		if (!this._resourceModelCollection) {
			this._resourceModelCollection = this.instantiationService.createInstance(OriginalNotebookModelReferenceCollection);
		}

		consoleObservableLogger.debug('<<< Exiting resourceModelCollection()');
		return this._resourceModelCollection;
	}

	private _asyncModelCollection: AsyncReferenceCollection<NotebookTextModel> | undefined = undefined;
	private get asyncModelCollection() {
		consoleObservableLogger.debug('>>> Entering asyncModelCollection()');
		if (!this._asyncModelCollection) {
			this._asyncModelCollection = new AsyncReferenceCollection(this.resourceModelCollection);
		}

		consoleObservableLogger.debug('<<< Exiting asyncModelCollection()');
		return this._asyncModelCollection;
	}

	constructor(@IInstantiationService private readonly instantiationService: IInstantiationService) {
	}

	getOrCreate(fileEntry: IModifiedFileEntry, viewType: string): Promise<IReference<NotebookTextModel>> {
		consoleObservableLogger.debug(`>>> Entering getOrCreate(fileEntry=${fileEntry},viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting getOrCreate(fileEntry=${fileEntry},viewType=${viewType})`);
		return this.asyncModelCollection.acquire(fileEntry.originalURI.toString(), fileEntry, viewType);
	}
}
