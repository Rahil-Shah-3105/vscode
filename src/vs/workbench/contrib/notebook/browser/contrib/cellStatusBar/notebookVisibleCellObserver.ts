consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { diffSets } from '../../../../../../base/common/collections.js';
import { Emitter } from '../../../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { isDefined } from '../../../../../../base/common/types.js';
import { ICellViewModel, INotebookEditor } from '../../notebookBrowser.js';
import { cellRangesToIndexes } from '../../../common/notebookRange.js';

export interface ICellVisibilityChangeEvent {
	added: ICellViewModel[];
	removed: ICellViewModel[];
}

export class NotebookVisibleCellObserver extends Disposable {
	private readonly _onDidChangeVisibleCells = this._register(new Emitter<ICellVisibilityChangeEvent>());
	readonly onDidChangeVisibleCells = this._onDidChangeVisibleCells.event;

	private readonly _viewModelDisposables = this._register(new DisposableStore());

	private _visibleCells: ICellViewModel[] = [];

	get visibleCells(): ICellViewModel[] {
		return this._visibleCells;
	}

	constructor(private readonly _notebookEditor: INotebookEditor) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(INotebookEditor=${INotebookEditor})`);

		this._register(this._notebookEditor.onDidChangeVisibleRanges(this._updateVisibleCells, this));
		this._register(this._notebookEditor.onDidChangeModel(this._onModelChange, this));
		this._updateVisibleCells();
		consoleObservableLogger.debug(`<<< Exiting constructor(INotebookEditor=${INotebookEditor})`);
	}

	private _onModelChange() {
		consoleObservableLogger.debug('>>> Entering _onModelChange()');
		this._viewModelDisposables.clear();
		if (this._notebookEditor.hasModel()) {
			this._viewModelDisposables.add(this._notebookEditor.onDidChangeViewCells(() => this.updateEverything()));
		}

		this.updateEverything();
		consoleObservableLogger.debug('<<< Exiting _onModelChange()');
	}

	protected updateEverything(): void {
		consoleObservableLogger.debug('>>> Entering updateEverything()');
		this._onDidChangeVisibleCells.fire({ added: [], removed: Array.from(this._visibleCells) });
		this._visibleCells = [];
		this._updateVisibleCells();
		consoleObservableLogger.debug(`updateEverything(): this._visibleCells → ${this._visibleCells}`);
	}

	private _updateVisibleCells(): void {
		if (!this._notebookEditor.hasModel()) {
			consoleObservableLogger.debug('>>> Entering _updateVisibleCells()');
			consoleObservableLogger.debug('<<< Exiting _updateVisibleCells()');
			return;
		}

		const newVisibleCells = cellRangesToIndexes(this._notebookEditor.visibleRanges)
			.map(index => this._notebookEditor.cellAt(index))
			.filter(isDefined);
		const newVisibleHandles = new Set(newVisibleCells.map(cell => cell.handle));
		consoleObservableLogger.debug(`_updateVisibleCells(): newVisibleCells → ${newVisibleCells}`);
		consoleObservableLogger.debug(`_updateVisibleCells(): newVisibleHandles → ${newVisibleHandles}`);
		const oldVisibleHandles = new Set(this._visibleCells.map(cell => cell.handle));
		const diff = diffSets(oldVisibleHandles, newVisibleHandles);
		consoleObservableLogger.debug(`_updateVisibleCells(): oldVisibleHandles → ${oldVisibleHandles}`);
		consoleObservableLogger.debug(`_updateVisibleCells(): diff → ${diff}`);

		const added = diff.added
			.map(handle => this._notebookEditor.getCellByHandle(handle))
			.filter(isDefined);
		const removed = diff.removed
			.map(handle => this._notebookEditor.getCellByHandle(handle))
			.filter(isDefined);

		this._visibleCells = newVisibleCells;
		this._onDidChangeVisibleCells.fire({
			added,
			removed
		});
	}
}
