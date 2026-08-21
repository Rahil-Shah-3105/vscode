/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ReferenceCollection, type IReference } from '../../../../../base/common/lifecycle.js';
import { IInstantiationService, createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import type { INotebookEditor } from '../notebookBrowser.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { NotebookCellOutlineDataSource } from './notebookOutlineDataSource.js';

class NotebookCellOutlineDataSourceReferenceCollection extends ReferenceCollection<NotebookCellOutlineDataSource> {
	constructor(@IInstantiationService private readonly instantiationService: IInstantiationService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(IInstantiationService=${IInstantiationService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(IInstantiationService=${IInstantiationService})`);
	}
	protected override createReferencedObject(_key: string, editor: INotebookEditor): NotebookCellOutlineDataSource {
		consoleObservableLogger.debug(`>>> Entering createReferencedObject(_key=${_key},editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting createReferencedObject(_key=${_key},editor=${editor})`);
		return this.instantiationService.createInstance(NotebookCellOutlineDataSource, editor);
	}
	protected override destroyReferencedObject(_key: string, object: NotebookCellOutlineDataSource): void {
		consoleObservableLogger.debug(`>>> Entering destroyReferencedObject(_key=${_key},object=${object})`);
		object.dispose();
		consoleObservableLogger.debug(`<<< Exiting destroyReferencedObject(_key=${_key},object=${object})`);
	}
}

export const INotebookCellOutlineDataSourceFactory = createDecorator<INotebookCellOutlineDataSourceFactory>('INotebookCellOutlineDataSourceFactory');

export interface INotebookCellOutlineDataSourceFactory {
	getOrCreate(editor: INotebookEditor): IReference<NotebookCellOutlineDataSource>;
}

export class NotebookCellOutlineDataSourceFactory implements INotebookCellOutlineDataSourceFactory {
	private readonly _data: NotebookCellOutlineDataSourceReferenceCollection;
	constructor(@IInstantiationService instantiationService: IInstantiationService) {
		this._data = instantiationService.createInstance(NotebookCellOutlineDataSourceReferenceCollection);
	}

	getOrCreate(editor: INotebookEditor): IReference<NotebookCellOutlineDataSource> {
		consoleObservableLogger.debug(`>>> Entering getOrCreate(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting getOrCreate(editor=${editor})`);
		return this._data.acquire(editor.getId(), editor);
	}
}
