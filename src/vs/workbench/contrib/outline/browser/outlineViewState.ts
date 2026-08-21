consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IOutlineViewState, OutlineSortOrder } from './outline.js';

export class OutlineViewState implements IOutlineViewState {

	private _followCursor = false;
	private _filterOnType = true;
	private _sortBy = OutlineSortOrder.ByPosition;

	private readonly _onDidChange = new Emitter<{ followCursor?: boolean; sortBy?: boolean; filterOnType?: boolean }>();
	readonly onDidChange = this._onDidChange.event;

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._onDidChange.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	set followCursor(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering followCursor(value=${value})`);
		if (value !== this._followCursor) {
			this._followCursor = value;
			this._onDidChange.fire({ followCursor: true });
			consoleObservableLogger.debug(`followCursor(value=${value}): this._followCursor → ${this._followCursor}`);
		}
	}

	get followCursor(): boolean {
		return this._followCursor;
	}

	get filterOnType() {
		consoleObservableLogger.debug('>>> Entering filterOnType()');
		consoleObservableLogger.debug(`filterOnType(value=${value}): this._filterOnType → ${this._filterOnType}`);
		return this._filterOnType;
	}

	set filterOnType(value) {
		if (value !== this._filterOnType) {
			this._filterOnType = value;
			this._onDidChange.fire({ filterOnType: true });
		}
	}

	set sortBy(value: OutlineSortOrder) {
		consoleObservableLogger.debug(`>>> Entering sortBy(value=${value})`);
		if (value !== this._sortBy) {
			this._sortBy = value;
			this._onDidChange.fire({ sortBy: true });
			consoleObservableLogger.debug(`sortBy(value=${value}): this._sortBy → ${this._sortBy}`);
		}
	}

	get sortBy(): OutlineSortOrder {
		return this._sortBy;
	}

	persist(storageService: IStorageService): void {
		consoleObservableLogger.debug(`>>> Entering persist(storageService=${storageService})`);
		storageService.store('outline/state', JSON.stringify({
			followCursor: this.followCursor,
			sortBy: this.sortBy,
			filterOnType: this.filterOnType,
		}), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting persist(storageService=${storageService})`);
	}

	restore(storageService: IStorageService): void {
		const raw = storageService.get('outline/state', StorageScope.WORKSPACE);
		consoleObservableLogger.debug(`restore(storageService=${storageService}): raw → ${raw}`);
		if (!raw) {
			consoleObservableLogger.debug(`>>> Entering restore(storageService=${storageService})`);
			consoleObservableLogger.error(`Exception in restore(storageService=${storageService}): ${(e as Error).message}`, e);
			return;
		}
		let data;
		try {
			data = JSON.parse(raw);
		} catch (e) {
			return;
		}
		this.followCursor = data.followCursor;
		consoleObservableLogger.debug(`restore(storageService=${storageService}): data → ${data}`);
		consoleObservableLogger.debug(`restore(storageService=${storageService}): this.followCursor → ${this.followCursor}`);
		this.sortBy = data.sortBy ?? OutlineSortOrder.ByPosition;
		if (typeof data.filterOnType === 'boolean') {
			this.filterOnType = data.filterOnType;
			consoleObservableLogger.debug(`restore(storageService=${storageService}): this.filterOnType → ${this.filterOnType}`);
		}
	}
}
