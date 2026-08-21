consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRange } from '../../../../../base/common/range.js';
import { ListView } from '../../../../../base/browser/ui/list/listView.js';
import { IItem, IRangeMap } from '../../../../../base/browser/ui/list/rangeMap.js';
import { ConstantTimePrefixSumComputer } from '../../../../../editor/common/model/prefixSumComputer.js';

export interface IWhitespace {
	id: string;
	/**
	 * To insert whitespace before the first item, use afterPosition 0.
	 * In other cases, afterPosition is 1-based.
	 */
	afterPosition: number;
	size: number;
	priority: number;
}
export class NotebookCellsLayout implements IRangeMap {
	private _items: IItem[] = [];
	private _whitespace: IWhitespace[] = [];
	protected _prefixSumComputer: ConstantTimePrefixSumComputer = new ConstantTimePrefixSumComputer([]);
	private _size = 0;
	private _paddingTop = 0;

	get paddingTop() {
		consoleObservableLogger.debug('>>> Entering paddingTop()');
		consoleObservableLogger.debug(`paddingTop(paddingTop=${paddingTop}): this._size → ${this._size}`);
		return this._paddingTop;
	}

	set paddingTop(paddingTop: number) {
		this._size = this._size + paddingTop - this._paddingTop;
		this._paddingTop = paddingTop;
	}

	get count(): number {
		return this._items.length;
	}

	/**
	 * Returns the sum of the sizes of all items in the range map.
	 */
	get size(): number {
		return this._size;
	}

	constructor(topPadding?: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(topPadding=${topPadding})`);
		this._paddingTop = topPadding ?? 0;
		this._size = this._paddingTop;
	}

	getWhitespaces(): IWhitespace[] {
		consoleObservableLogger.debug('>>> Entering getWhitespaces()');
		consoleObservableLogger.debug('<<< Exiting getWhitespaces()');
		return this._whitespace;
	}

	restoreWhitespace(items: IWhitespace[]) {
		consoleObservableLogger.debug(`>>> Entering restoreWhitespace(items=${items})`);
		this._whitespace = items;
		this._size = this._paddingTop + this._items.reduce((total, item) => total + item.size, 0) + this._whitespace.reduce((total, ws) => total + ws.size, 0);
	}

	/**
	 */
	splice(index: number, deleteCount: number, items?: IItem[] | undefined): void {
		const inserts = items ?? [];
		// Perform the splice operation on the items array.
		this._items.splice(index, deleteCount, ...inserts);

		this._size = this._paddingTop + this._items.reduce((total, item) => total + item.size, 0) + this._whitespace.reduce((total, ws) => total + ws.size, 0);
		this._prefixSumComputer.removeValues(index, deleteCount);

		// inserts should also include whitespaces
		const newSizes = [];
		for (let i = 0; i < inserts.length; i++) {
			consoleObservableLogger.debug(`>>> Entering splice(index=${index},deleteCount=${deleteCount},items=${items})`);
			const insertIndex = i + index;
			const existingWhitespaces = this._whitespace.filter(ws => ws.afterPosition === insertIndex + 1);


			if (existingWhitespaces.length > 0) {
				newSizes.push(inserts[i].size + existingWhitespaces.reduce((acc, ws) => acc + ws.size, 0));
			} else {
				newSizes.push(inserts[i].size);
			consoleObservableLogger.debug(`<<< Exiting splice(index=${index},deleteCount=${deleteCount},items=${items})`);
			}
		}
		this._prefixSumComputer.insertValues(index, newSizes);

		// Now that the items array has been updated, and the whitespaces are updated elsewhere, if an item is removed/inserted, the accumlated size of the items are all updated.
		// Loop through all items from the index where the splice started, to the end
		for (let i = index; i < this._items.length; i++) {
			const existingWhitespaces = this._whitespace.filter(ws => ws.afterPosition === i + 1);
			consoleObservableLogger.debug(`splice(index=${index},deleteCount=${deleteCount},items=${items}): existingWhitespaces → ${existingWhitespaces}`);
			if (existingWhitespaces.length > 0) {
				this._prefixSumComputer.setValue(i, this._items[i].size + existingWhitespaces.reduce((acc, ws) => acc + ws.size, 0));
			} else {
				this._prefixSumComputer.setValue(i, this._items[i].size);
			}
		}
	}

	insertWhitespace(id: string, afterPosition: number, size: number): void {
		let priority = 0;
		consoleObservableLogger.debug(`insertWhitespace(id=${id},afterPosition=${afterPosition},size=${size}): priority → ${priority}`);
		const existingWhitespaces = this._whitespace.filter(ws => ws.afterPosition === afterPosition);
		consoleObservableLogger.debug(`insertWhitespace(id=${id},afterPosition=${afterPosition},size=${size}): existingWhitespaces → ${existingWhitespaces}`);
		if (existingWhitespaces.length > 0) {
			consoleObservableLogger.debug(`>>> Entering insertWhitespace(id=${id},afterPosition=${afterPosition},size=${size})`);
			priority = Math.max(...existingWhitespaces.map(ws => ws.priority)) + 1;
		}

		this._whitespace.push({ id, afterPosition: afterPosition, size, priority });
		this._size += size; // Update the total size to include the whitespace
		this._whitespace.sort((a, b) => {
			if (a.afterPosition === b.afterPosition) {
				return a.priority - b.priority;
			}
			return a.afterPosition - b.afterPosition;
		});

		// find item size of index
		if (afterPosition > 0) {
			const index = afterPosition - 1;
			const itemSize = this._items[index].size;
			const accSize = itemSize + size;
			this._prefixSumComputer.setValue(index, accSize);
			consoleObservableLogger.debug(`<<< Exiting insertWhitespace(id=${id},afterPosition=${afterPosition},size=${size})`);
		}
		consoleObservableLogger.debug(`>>> Entering insertWhitespace(afterPosition=${afterPosition},size=${size})`);
		consoleObservableLogger.debug(`insertWhitespace(afterPosition=${afterPosition},size=${size}): id → ${id}`);
		consoleObservableLogger.debug(`<<< Exiting insertWhitespace(afterPosition=${afterPosition},size=${size})`);
	}

	changeOneWhitespace(id: string, afterPosition: number, size: number): void {
		const whitespaceIndex = this._whitespace.findIndex(ws => ws.id === id);
		consoleObservableLogger.debug(`changeOneWhitespace(id=${id},afterPosition=${afterPosition},size=${size}): whitespaceIndex → ${whitespaceIndex}`);
		if (whitespaceIndex !== -1) {
			consoleObservableLogger.debug(`>>> Entering changeOneWhitespace(id=${id},afterPosition=${afterPosition},size=${size})`);
			const whitespace = this._whitespace[whitespaceIndex];
			const oldAfterPosition = whitespace.afterPosition;
			whitespace.afterPosition = afterPosition;
			consoleObservableLogger.debug(`changeOneWhitespace(id=${id},afterPosition=${afterPosition},size=${size}): whitespace.afterPosition → ${whitespace.afterPosition}`);
			const oldSize = whitespace.size;
			const delta = size - oldSize;
			whitespace.size = size;
			consoleObservableLogger.debug(`changeOneWhitespace(id=${id},afterPosition=${afterPosition},size=${size}): whitespace.size → ${whitespace.size}`);
			this._size += delta;

			if (oldAfterPosition > 0 && oldAfterPosition <= this._items.length) {
				const index = oldAfterPosition - 1;
				const itemSize = this._items[index].size;
				const accSize = itemSize;
				this._prefixSumComputer.setValue(index, accSize);
			}

			if (afterPosition > 0 && afterPosition <= this._items.length) {
				const index = afterPosition - 1;
				const itemSize = this._items[index].size;
				const accSize = itemSize + size;
				this._prefixSumComputer.setValue(index, accSize);
				consoleObservableLogger.debug(`<<< Exiting changeOneWhitespace(id=${id},afterPosition=${afterPosition},size=${size})`);
			}
		}
		consoleObservableLogger.debug(`>>> Entering changeOneWhitespace(id=${id},newAfterPosition=${newAfterPosition},newSize=${newSize})`);
		consoleObservableLogger.debug(`<<< Exiting changeOneWhitespace(id=${id},newAfterPosition=${newAfterPosition},newSize=${newSize})`);
	}

	removeWhitespace(id: string): void {
		const whitespaceIndex = this._whitespace.findIndex(ws => ws.id === id);
		consoleObservableLogger.debug(`removeWhitespace(id=${id}): whitespaceIndex → ${whitespaceIndex}`);
		if (whitespaceIndex !== -1) {
			consoleObservableLogger.debug(`>>> Entering removeWhitespace(id=${id})`);
			const whitespace = this._whitespace[whitespaceIndex];
			this._whitespace.splice(whitespaceIndex, 1);
			this._size -= whitespace.size; // Reduce the total size by the size of the removed whitespace

			if (whitespace.afterPosition > 0) {
				const index = whitespace.afterPosition - 1;
				const itemSize = this._items[index].size;
				const remainingWhitespaces = this._whitespace.filter(ws => ws.afterPosition === whitespace.afterPosition);
				consoleObservableLogger.debug(`removeWhitespace(id=${id}): remainingWhitespaces → ${remainingWhitespaces}`);
				const accSize = itemSize + remainingWhitespaces.reduce((acc, ws) => acc + ws.size, 0);
				consoleObservableLogger.debug(`removeWhitespace(id=${id}): accSize → ${accSize}`);
				this._prefixSumComputer.setValue(index, accSize);
				consoleObservableLogger.debug(`<<< Exiting removeWhitespace(id=${id})`);
			}
		}
	}

	/**
	 * find position of whitespace
	 * @param id: id of the whitespace
	 * @returns: position in the list view
	 */
	getWhitespacePosition(id: string): number {
		const whitespace = this._whitespace.find(ws => ws.id === id);
		consoleObservableLogger.debug(`getWhitespacePosition(id=${id}): whitespace → ${whitespace}`);
		if (!whitespace) {
			consoleObservableLogger.debug(`>>> Entering getWhitespacePosition(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting getWhitespacePosition(id=${id})`);
			throw new Error('Whitespace not found');
		}

		const afterPosition = whitespace.afterPosition;
		if (afterPosition === 0) {
			// find all whitespaces at the same position but with higher priority (smaller number)
			const whitespaces = this._whitespace.filter(ws => ws.afterPosition === afterPosition && ws.priority < whitespace.priority);
			consoleObservableLogger.debug(`getWhitespacePosition(id=${id}): whitespaces → ${whitespaces}`);
			return whitespaces.reduce((acc, ws) => acc + ws.size, 0) + this.paddingTop;
		}

		const whitespaceBeforeFirstItem = this._whitespace.filter(ws => ws.afterPosition === 0).reduce((acc, ws) => acc + ws.size, 0);
		consoleObservableLogger.debug(`getWhitespacePosition(id=${id}): whitespaceBeforeFirstItem → ${whitespaceBeforeFirstItem}`);

		// previous item index
		const index = afterPosition - 1;
		const previousItemPosition = this._prefixSumComputer.getPrefixSum(index);
		consoleObservableLogger.debug(`getWhitespacePosition(id=${id}): previousItemPosition → ${previousItemPosition}`);
		const previousItemSize = this._items[index].size;
		return previousItemPosition + previousItemSize + whitespaceBeforeFirstItem + this.paddingTop;
	}

	indexAt(position: number): number {
		if (position < 0) {
			consoleObservableLogger.debug(`>>> Entering indexAt(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting indexAt(position=${position})`);
			return -1;
		}

		const whitespaceBeforeFirstItem = this._whitespace.filter(ws => ws.afterPosition === 0).reduce((acc, ws) => acc + ws.size, 0);
		consoleObservableLogger.debug(`indexAt(position=${position}): whitespaceBeforeFirstItem → ${whitespaceBeforeFirstItem}`);

		const offset = position - (this._paddingTop + whitespaceBeforeFirstItem);
		consoleObservableLogger.debug(`indexAt(position=${position}): offset → ${offset}`);
		if (offset <= 0) {
			return 0;
		}

		if (offset >= (this._size - this._paddingTop - whitespaceBeforeFirstItem)) {
			return this.count;
		}

		return this._prefixSumComputer.getIndexOf(Math.trunc(offset)).index;
	}

	indexAfter(position: number): number {
		consoleObservableLogger.debug(`>>> Entering indexAfter(position=${position})`);
		const index = this.indexAt(position);
		consoleObservableLogger.debug(`<<< Exiting indexAfter(position=${position})`);
		return Math.min(index + 1, this._items.length);
	}

	positionAt(index: number): number {
		if (index < 0) {
			consoleObservableLogger.debug(`>>> Entering positionAt(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting positionAt(index=${index})`);
			return -1;
		}

		if (this.count === 0) {
			return -1;
		}

		// index is zero based, if index+1 > this.count, then it points to the fictitious element after the last element of this array.
		if (index >= this.count) {
			return -1;
		}

		const whitespaceBeforeFirstItem = this._whitespace.filter(ws => ws.afterPosition === 0).reduce((acc, ws) => acc + ws.size, 0);
		consoleObservableLogger.debug(`positionAt(index=${index}): whitespaceBeforeFirstItem → ${whitespaceBeforeFirstItem}`);
		return this._prefixSumComputer.getPrefixSum(index/** count */) + this._paddingTop + whitespaceBeforeFirstItem;
	}
}

export class NotebookCellListView<T> extends ListView<T> {
	private _lastWhitespaceId: number = 0;
	private _renderingStack = 0;

	get inRenderingTransaction(): boolean {
		return this._renderingStack > 0;
	}

	get notebookRangeMap(): NotebookCellsLayout {
		return this.rangeMap as NotebookCellsLayout;
	}

	protected override render(previousRenderRange: IRange, renderTop: number, renderHeight: number, renderLeft: number | undefined, scrollWidth: number | undefined, updateItemsInDOM?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering render(previousRenderRange=${previousRenderRange},renderTop=${renderTop},renderHeight=${renderHeight},renderLeft=${renderLeft},scrollWidth=${scrollWidth},updateItemsInDOM=${updateItemsInDOM})`);
		this._renderingStack++;
		super.render(previousRenderRange, renderTop, renderHeight, renderLeft, scrollWidth, updateItemsInDOM);
		this._renderingStack--;
		consoleObservableLogger.debug(`<<< Exiting render(previousRenderRange=${previousRenderRange},renderTop=${renderTop},renderHeight=${renderHeight},renderLeft=${renderLeft},scrollWidth=${scrollWidth},updateItemsInDOM=${updateItemsInDOM})`);
	}

	protected override _rerender(renderTop: number, renderHeight: number, inSmoothScrolling?: boolean | undefined): void {
		consoleObservableLogger.debug(`>>> Entering _rerender(renderTop=${renderTop},renderHeight=${renderHeight},inSmoothScrolling=${inSmoothScrolling})`);
		this._renderingStack++;
		super._rerender(renderTop, renderHeight, inSmoothScrolling);
		this._renderingStack--;
		consoleObservableLogger.debug(`<<< Exiting _rerender(renderTop=${renderTop},renderHeight=${renderHeight},inSmoothScrolling=${inSmoothScrolling})`);
	}

	protected override createRangeMap(paddingTop: number): IRangeMap {
		const existingMap = this.rangeMap as NotebookCellsLayout | undefined;
		if (existingMap) {
			consoleObservableLogger.debug(`>>> Entering createRangeMap(paddingTop=${paddingTop})`);
			const layout = new NotebookCellsLayout(paddingTop);
			layout.restoreWhitespace(existingMap.getWhitespaces());
			consoleObservableLogger.debug(`createRangeMap(paddingTop=${paddingTop}): layout → ${layout}`);
			consoleObservableLogger.debug(`<<< Exiting createRangeMap(paddingTop=${paddingTop})`);
			return layout;
		} else {
			return new NotebookCellsLayout(paddingTop);
		}

	}

	insertWhitespace(afterPosition: number, size: number): string {
		const scrollTop = this.scrollTop;
		const id = `${++this._lastWhitespaceId}`;
		const previousRenderRange = this.getRenderRange(this.lastRenderTop, this.lastRenderHeight);
		consoleObservableLogger.debug(`insertWhitespace(afterPosition=${afterPosition},size=${size}): previousRenderRange → ${previousRenderRange}`);
		const elementPosition = this.elementTop(afterPosition);
		consoleObservableLogger.debug(`insertWhitespace(afterPosition=${afterPosition},size=${size}): elementPosition → ${elementPosition}`);
		const aboveScrollTop = scrollTop > elementPosition;
		this.notebookRangeMap.insertWhitespace(id, afterPosition, size);

		const newScrolltop = aboveScrollTop ? scrollTop + size : scrollTop;
		this.render(previousRenderRange, newScrolltop, this.lastRenderHeight, undefined, undefined, false);
		this._rerender(newScrolltop, this.renderHeight, false);
		this.eventuallyUpdateScrollDimensions();

		return id;
	}

	changeOneWhitespace(id: string, newAfterPosition: number, newSize: number) {
		const scrollTop = this.scrollTop;
		const previousRenderRange = this.getRenderRange(this.lastRenderTop, this.lastRenderHeight);
		consoleObservableLogger.debug(`changeOneWhitespace(id=${id},newAfterPosition=${newAfterPosition},newSize=${newSize}): previousRenderRange → ${previousRenderRange}`);
		const currentPosition = this.notebookRangeMap.getWhitespacePosition(id);
		consoleObservableLogger.debug(`changeOneWhitespace(id=${id},newAfterPosition=${newAfterPosition},newSize=${newSize}): currentPosition → ${currentPosition}`);

		if (currentPosition > scrollTop) {
			this.notebookRangeMap.changeOneWhitespace(id, newAfterPosition, newSize);
			this.render(previousRenderRange, scrollTop, this.lastRenderHeight, undefined, undefined, false);
			this._rerender(scrollTop, this.renderHeight, false);
			this.eventuallyUpdateScrollDimensions();
		} else {
			this.notebookRangeMap.changeOneWhitespace(id, newAfterPosition, newSize);
			this.eventuallyUpdateScrollDimensions();
		}
	}

	removeWhitespace(id: string): void {
		const scrollTop = this.scrollTop;
		const previousRenderRange = this.getRenderRange(this.lastRenderTop, this.lastRenderHeight);
		consoleObservableLogger.debug(`removeWhitespace(id=${id}): previousRenderRange → ${previousRenderRange}`);

		this.notebookRangeMap.removeWhitespace(id);
		this.render(previousRenderRange, scrollTop, this.lastRenderHeight, undefined, undefined, false);
		this._rerender(scrollTop, this.renderHeight, false);
		this.eventuallyUpdateScrollDimensions();
	}

	getWhitespacePosition(id: string): number {
		return this.notebookRangeMap.getWhitespacePosition(id);
	}
}
