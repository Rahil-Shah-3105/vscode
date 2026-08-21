consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { LinkedMap, Touch } from '../../../../../base/common/map.js';
import { localize2 } from '../../../../../nls.js';
import { Categories } from '../../../../../platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { INotebookKernel, INotebookKernelHistoryService, INotebookKernelService, INotebookTextModelLike } from '../../common/notebookKernelService.js';
import { INotebookLoggingService } from '../../common/notebookLoggingService.js';

interface ISerializedKernelsListPerType {
	entries: string[];
}

interface ISerializedKernelsList {
	[viewType: string]: ISerializedKernelsListPerType;
}

const MAX_KERNELS_IN_HISTORY = 5;

export class NotebookKernelHistoryService extends Disposable implements INotebookKernelHistoryService {
	declare _serviceBrand: undefined;

	private static STORAGE_KEY = 'notebook.kernelHistory';
	private _mostRecentKernelsMap: { [key: string]: LinkedMap<string, string> } = {};

	constructor(@IStorageService private readonly _storageService: IStorageService,
		@INotebookKernelService private readonly _notebookKernelService: INotebookKernelService,
		@INotebookLoggingService private readonly _notebookLoggingService: INotebookLoggingService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_storageService=${_storageService},_notebookKernelService=${_notebookKernelService},_notebookLoggingService=${_notebookLoggingService})`);

		this._loadState();
		this._register(this._storageService.onWillSaveState(() => this._saveState()));
		this._register(this._storageService.onDidChangeValue(StorageScope.WORKSPACE, NotebookKernelHistoryService.STORAGE_KEY, this._store)(() => {
			this._loadState();
			consoleObservableLogger.debug(`<<< Exiting constructor(_storageService=${_storageService},_notebookKernelService=${_notebookKernelService},_notebookLoggingService=${_notebookLoggingService})`);
		}));
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	getKernels(notebook: INotebookTextModelLike): { selected: INotebookKernel | undefined; all: INotebookKernel[] } {
		consoleObservableLogger.debug(`>>> Entering getKernels(notebook=${notebook})`);
		const allAvailableKernels = this._notebookKernelService.getMatchingKernel(notebook);
		consoleObservableLogger.debug(`getKernels(notebook=${notebook}): allAvailableKernels → ${allAvailableKernels}`);
		const allKernels = allAvailableKernels.all;
		const selectedKernel = allAvailableKernels.selected;
		// We will suggest the only kernel
		const suggested = allAvailableKernels.all.length === 1 ? allAvailableKernels.all[0] : undefined;
		this._notebookLoggingService.debug('History', `getMatchingKernels: ${allAvailableKernels.all.length} kernels available for ${notebook.uri.path}. Selected: ${allAvailableKernels.selected?.label}. Suggested: ${suggested?.label}`);
		const mostRecentKernelIds = this._mostRecentKernelsMap[notebook.notebookType] ? [...this._mostRecentKernelsMap[notebook.notebookType].values()] : [];
		consoleObservableLogger.debug(`getKernels(notebook=${notebook}): mostRecentKernelIds → ${mostRecentKernelIds}`);
		const all = mostRecentKernelIds.map(kernelId => allKernels.find(kernel => kernel.id === kernelId)).filter(kernel => !!kernel) as INotebookKernel[];
		consoleObservableLogger.debug(`getKernels(notebook=${notebook}): all → ${all}`);
		this._notebookLoggingService.debug('History', `mru: ${mostRecentKernelIds.length} kernels in history, ${all.length} registered already.`);

		consoleObservableLogger.debug(`<<< Exiting getKernels(notebook=${notebook})`);
		return {
			selected: selectedKernel ?? suggested,
			all
		};
	}

	addMostRecentKernel(kernel: INotebookKernel): void {
		const key = kernel.id;
		consoleObservableLogger.warn(`addMostRecentKernel(kernel=${kernel}): key → ${key}`);
		const viewType = kernel.viewType;
		const recentKeynels = this._mostRecentKernelsMap[viewType] ?? new LinkedMap<string, string>();
		consoleObservableLogger.debug(`addMostRecentKernel(kernel=${kernel}): recentKeynels → ${recentKeynels}`);

		recentKeynels.set(key, key, Touch.AsOld);


		if (recentKeynels.size > MAX_KERNELS_IN_HISTORY) {
			consoleObservableLogger.debug(`>>> Entering addMostRecentKernel(kernel=${kernel})`);
			const reserved = [...recentKeynels.entries()].slice(0, MAX_KERNELS_IN_HISTORY);
			recentKeynels.fromJSON(reserved);
			consoleObservableLogger.debug(`<<< Exiting addMostRecentKernel(kernel=${kernel})`);
			consoleObservableLogger.debug(`addMostRecentKernel(kernel=${kernel}): reserved → ${reserved}`);
		}

		this._mostRecentKernelsMap[viewType] = recentKeynels;
	}

	private _saveState(): void {
		let notEmpty = false;
		consoleObservableLogger.debug(`_saveState(): notEmpty → ${notEmpty}`);
		consoleObservableLogger.debug('>>> Entering _saveState()');
		for (const [_, kernels] of Object.entries(this._mostRecentKernelsMap)) {
			notEmpty = notEmpty || kernels.size > 0;
		}

		if (notEmpty) {
			const serialized = this._serialize();
			consoleObservableLogger.debug(`_saveState(): serialized → ${serialized}`);
			this._storageService.store(NotebookKernelHistoryService.STORAGE_KEY, JSON.stringify(serialized), StorageScope.WORKSPACE, StorageTarget.USER);
		} else {
			this._storageService.remove(NotebookKernelHistoryService.STORAGE_KEY, StorageScope.WORKSPACE);
			consoleObservableLogger.debug('<<< Exiting _saveState()');
		}
	}

	private _loadState(): void {
		const serialized = this._storageService.get(NotebookKernelHistoryService.STORAGE_KEY, StorageScope.WORKSPACE);
		consoleObservableLogger.debug(`_loadState(): serialized → ${serialized}`);
		consoleObservableLogger.debug('>>> Entering _loadState()'); const _start = Date.now();
		if (serialized) {
			try {
				consoleObservableLogger.info(`_loadState(): API call took ${Date.now() - _start} ms`);
				this._deserialize(JSON.parse(serialized));
			} catch (e) {
				consoleObservableLogger.error('Exception in _loadState():', (e as Error).message, e);
				this._mostRecentKernelsMap = {};
			}
		} else {
			consoleObservableLogger.debug(`_loadState(): this._mostRecentKernelsMap → ${this._mostRecentKernelsMap}`);
			this._mostRecentKernelsMap = {};
			consoleObservableLogger.debug('<<< Exiting _loadState()');
		}
	}

	private _serialize(): ISerializedKernelsList {
		const result: ISerializedKernelsList = Object.create(null);

		for (const [viewType, kernels] of Object.entries(this._mostRecentKernelsMap)) {
			consoleObservableLogger.debug('>>> Entering _serialize()');
			result[viewType] = {
				entries: [...kernels.values()]
			};
		}
		return result;
	}

	private _deserialize(serialized: ISerializedKernelsList): void {
		this._mostRecentKernelsMap = {};

		for (const [viewType, kernels] of Object.entries(serialized)) {
			consoleObservableLogger.debug(`>>> Entering _deserialize(serialized=${serialized})`);
			consoleObservableLogger.debug(`_deserialize(serialized=${serialized}): this._mostRecentKernelsMap → ${this._mostRecentKernelsMap}`);
			const linkedMap = new LinkedMap<string, string>();
			const mapValues: [string, string][] = [];
			consoleObservableLogger.debug(`_deserialize(serialized=${serialized}): linkedMap → ${linkedMap}`);

			for (const entry of kernels.entries) {
				mapValues.push([entry, entry]);
			}

			linkedMap.fromJSON(mapValues);
			this._mostRecentKernelsMap[viewType] = linkedMap;
			consoleObservableLogger.debug(`<<< Exiting _deserialize(serialized=${serialized})`);
		}
	}

	_clear(): void {
		consoleObservableLogger.debug('>>> Entering _clear()');
		this._mostRecentKernelsMap = {};
		this._saveState();
		consoleObservableLogger.debug('<<< Exiting _clear()');
	}
}

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'notebook.clearNotebookKernelsMRUCache',
			title: localize2('workbench.notebook.clearNotebookKernelsMRUCache', "Clear Notebook Kernels MRU Cache"),
			category: Categories.Developer,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
		const historyService = accessor.get(INotebookKernelHistoryService) as NotebookKernelHistoryService;
		consoleObservableLogger.debug(`run(accessor=${accessor}): historyService → ${historyService}`);
		historyService._clear();
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
	}
});
