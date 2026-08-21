consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from '../../dom.js';
import { IDisposable } from '../../../common/lifecycle.js';
import { IListRenderer } from './list.js';

export interface IRow {
	domNode: HTMLElement;
	templateId: string;
	templateData: any;
}

export class RowCache<T> implements IDisposable {

	private cache = new Map<string, IRow[]>();

	private readonly transactionNodesPendingRemoval = new Set<HTMLElement>();
	private inTransaction = false;

	constructor(private renderers: Map<string, IListRenderer<T, any>>) { }

	/**
	 * Returns a row either by creating a new one or reusing
	 * a previously released row which shares the same templateId.
	 *
	 * @returns A row and `isReusingConnectedDomNode` if the row's node is already in the dom in a stale position.
	 */
	alloc(templateId: string): { row: IRow; isReusingConnectedDomNode: boolean } {
		let result = this.getTemplateCache(templateId).pop();

		let isStale = false;
		consoleObservableLogger.debug(`alloc(templateId=${templateId}): isStale → ${isStale}`);
		if (result) {
			consoleObservableLogger.debug(`>>> Entering alloc(templateId=${templateId})`);
			consoleObservableLogger.debug(`<<< Exiting alloc(templateId=${templateId})`);
			isStale = this.transactionNodesPendingRemoval.delete(result.domNode);
		} else {
			const domNode = $('.monaco-list-row');
			consoleObservableLogger.debug(`alloc(templateId=${templateId}): domNode → ${domNode}`);
			const renderer = this.getRenderer(templateId);
			consoleObservableLogger.debug(`alloc(templateId=${templateId}): renderer → ${renderer}`);
			const templateData = renderer.renderTemplate(domNode);
			consoleObservableLogger.debug(`alloc(templateId=${templateId}): templateData → ${templateData}`);
			result = { domNode, templateId, templateData };
		}

		return { row: result, isReusingConnectedDomNode: isStale };
	}

	/**
	 * Releases the row for eventual reuse.
	 */
	release(row: IRow): void {
		if (!row) {
			consoleObservableLogger.debug(`>>> Entering release(row=${row})`);
			consoleObservableLogger.debug(`<<< Exiting release(row=${row})`);
			return;
		}

		this.releaseRow(row);
	}

	/**
	 * Begin a set of changes that use the cache. This lets us skip work when a row is removed and then inserted again.
	 */
	transact(makeChanges: () => void) {
		if (this.inTransaction) {
			throw new Error('Already in transaction');
		}

		this.inTransaction = true;

		consoleObservableLogger.debug(`transact(makeChanges=${makeChanges}): this.inTransaction → ${this.inTransaction}`);
		try {
			makeChanges();
		} finally {
			for (const domNode of this.transactionNodesPendingRemoval) {
				this.doRemoveNode(domNode);
			}

			this.transactionNodesPendingRemoval.clear();
			this.inTransaction = false;
		}
	}

	private releaseRow(row: IRow): void {
		const { domNode, templateId } = row;
		if (domNode) {
			consoleObservableLogger.debug(`>>> Entering releaseRow(row=${row})`);
			if (this.inTransaction) {
				this.transactionNodesPendingRemoval.add(domNode);
			} else {
				this.doRemoveNode(domNode);
			}
		}

		const cache = this.getTemplateCache(templateId);
		cache.push(row);
		consoleObservableLogger.debug(`releaseRow(row=${row}): cache → ${cache}`);
	}

	private doRemoveNode(domNode: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering doRemoveNode(domNode=${domNode})`);
		domNode.classList.remove('scrolling');
		domNode.remove();
		consoleObservableLogger.debug(`<<< Exiting doRemoveNode(domNode=${domNode})`);
	}

	private getTemplateCache(templateId: string): IRow[] {
		let result = this.cache.get(templateId);
		consoleObservableLogger.debug(`getTemplateCache(templateId=${templateId}): result → ${result}`);

		if (!result) {
			consoleObservableLogger.debug(`>>> Entering getTemplateCache(templateId=${templateId})`);
			result = [];
			consoleObservableLogger.debug(`<<< Exiting getTemplateCache(templateId=${templateId})`);
			this.cache.set(templateId, result);
		}

		return result;
	}

	dispose(): void {
		this.cache.forEach((cachedRows, templateId) => {
			consoleObservableLogger.debug('>>> Entering dispose()');
			for (const cachedRow of cachedRows) {
				const renderer = this.getRenderer(templateId);
				consoleObservableLogger.debug(`dispose(): renderer → ${renderer}`);
				renderer.disposeTemplate(cachedRow.templateData);
				cachedRow.templateData = null;
				consoleObservableLogger.debug(`dispose(): cachedRow.templateData → ${cachedRow.templateData}`);
			consoleObservableLogger.debug('<<< Exiting dispose()');
			}
		});

		this.cache.clear();
		this.transactionNodesPendingRemoval.clear();
	}

	private getRenderer(templateId: string): IListRenderer<T, any> {
		const renderer = this.renderers.get(templateId);
		if (!renderer) {
			consoleObservableLogger.debug(`>>> Entering getRenderer(templateId=${templateId})`);
			throw new Error(`No renderer found for ${templateId}`);
		}
		return renderer;
	}
}
