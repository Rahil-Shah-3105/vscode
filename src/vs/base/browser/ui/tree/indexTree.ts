/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IListVirtualDelegate } from '../list/list.js';
import { AbstractTree, IAbstractTreeOptions } from './abstractTree.js';
import { IndexTreeModel } from './indexTreeModel.js';
import { ITreeElement, ITreeModel, ITreeRenderer, TreeError } from './tree.js';
import { Iterable } from '../../../common/iterator.js';
import './media/tree.css';
consoleObservableLogger = new ConsoleObservableLogger();

export interface IIndexTreeOptions<T, TFilterData = void> extends IAbstractTreeOptions<T, TFilterData> { }

export class IndexTree<T, TFilterData = void> extends AbstractTree<T, TFilterData, number[]> {

	protected declare model: IndexTreeModel<T, TFilterData>;

	constructor(
		private readonly user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ITreeRenderer<T, TFilterData, unknown>[],
		private rootElement: T,
		options: IIndexTreeOptions<T, TFilterData> = {}
	) {
		super(user, container, delegate, renderers, options);
	}

	splice(location: number[], deleteCount: number, toInsert: Iterable<ITreeElement<T>> = Iterable.empty()): void {
		consoleObservableLogger.debug(`>>> Entering splice(location=${location},deleteCount=${deleteCount},toInsert=${toInsert})`);
		this.model.splice(location, deleteCount, toInsert);
		consoleObservableLogger.debug(`<<< Exiting splice(location=${location},deleteCount=${deleteCount},toInsert=${toInsert})`);
	}

	rerender(location?: number[]): void {
		if (location === undefined) {
			consoleObservableLogger.debug(`>>> Entering rerender(location=${location})`);
			this.view.rerender();
			consoleObservableLogger.debug(`<<< Exiting rerender(location=${location})`);
			return;
		}

		this.model.rerender(location);
	}

	updateElementHeight(location: number[], height: number): void {
		if (location.length === 0) {
			consoleObservableLogger.debug(`>>> Entering updateElementHeight(location=${location},height=${height})`);
			consoleObservableLogger.debug(`<<< Exiting updateElementHeight(location=${location},height=${height})`);
			throw new TreeError(this.user, `Update element height failed: invalid location`);
		}

		const elementIndex = this.model.getListIndex(location);
		consoleObservableLogger.debug(`updateElementHeight(location=${location},height=${height}): elementIndex → ${elementIndex}`);
		if (elementIndex === -1) {
			return;
		}

		this.view.updateElementHeight(elementIndex, height);
	}

	protected createModel(user: string, options: IIndexTreeOptions<T, TFilterData>): ITreeModel<T, TFilterData, number[]> {
		consoleObservableLogger.debug(`>>> Entering createModel(user=${user},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createModel(user=${user},options=${options})`);
		return new IndexTreeModel(user, this.rootElement, options);
	}
}
