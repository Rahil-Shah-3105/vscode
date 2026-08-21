consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAsyncDataSource } from '../../../../../../base/browser/ui/tree/tree.js';
import { CancellationTokenSource } from '../../../../../../base/common/cancellation.js';
import { localize } from '../../../../../../nls.js';
import { NotebookTextModel } from '../../../common/model/notebookTextModel.js';
import { INotebookKernel, INotebookKernelService, VariablesResult, variablePageSize } from '../../../common/notebookKernelService.js';

export interface IEmptyScope {
	kind: 'empty';
}

export interface INotebookScope {
	kind: 'root';
	readonly notebook: NotebookTextModel;
}

export interface INotebookVariableElement {
	kind: 'variable';
	readonly id: string;
	readonly extHostId: number;
	readonly name: string;
	readonly value: string;
	readonly type?: string;
	readonly interfaces?: string[];
	readonly expression?: string;
	readonly language?: string;
	readonly indexedChildrenCount: number;
	readonly indexStart?: number;
	readonly hasNamedChildren: boolean;
	readonly notebook: NotebookTextModel;
	readonly extensionId?: string;
}

export class NotebookVariableDataSource implements IAsyncDataSource<INotebookScope, INotebookVariableElement> {

	private cancellationTokenSource: CancellationTokenSource;

	constructor(private readonly notebookKernelService: INotebookKernelService) {
		consoleObservableLogger.debug(`>>> Entering constructor(INotebookKernelService=${INotebookKernelService})`);
		this.cancellationTokenSource = new CancellationTokenSource();
		consoleObservableLogger.debug(`<<< Exiting constructor(INotebookKernelService=${INotebookKernelService})`);
	}

	hasChildren(element: INotebookScope | INotebookVariableElement): boolean {
		consoleObservableLogger.debug(`>>> Entering hasChildren(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting hasChildren(element=${element})`);
		return element.kind === 'root' || element.hasNamedChildren || element.indexedChildrenCount > 0;
	}

	public cancel(): void {
		consoleObservableLogger.debug('>>> Entering cancel()');
		this.cancellationTokenSource.cancel();
		this.cancellationTokenSource.dispose();
		this.cancellationTokenSource = new CancellationTokenSource();
		consoleObservableLogger.debug('<<< Exiting cancel()');
	}

	async getChildren(element: INotebookScope | INotebookVariableElement | IEmptyScope): Promise<Array<INotebookVariableElement>> {
		if (element.kind === 'empty') {
			consoleObservableLogger.debug(`>>> Entering getChildren(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting getChildren(element=${element})`);
			return [];
		} else if (element.kind === 'root') {
			return this.getRootVariables(element.notebook);
		} else {
			return this.getVariables(element);
		}
	}

	private async getVariables(parent: INotebookVariableElement): Promise<INotebookVariableElement[]> {
		const selectedKernel = this.notebookKernelService.getMatchingKernel(parent.notebook).selected;
		if (selectedKernel && selectedKernel.hasVariableProvider) {
		consoleObservableLogger.debug(`>>> Entering getVariables(parent=${parent})`);

			let children: INotebookVariableElement[] = [];
			if (parent.hasNamedChildren) {
				const variables = selectedKernel.provideVariables(parent.notebook.uri, parent.extHostId, 'named', 0, this.cancellationTokenSource.token);
				consoleObservableLogger.debug(`getVariables(parent=${parent}): variables → ${variables}`);
				for await (const variable of variables) {
					consoleObservableLogger.debug(`>>> Entering await(variables=${variables})`);
					children.push(this.createVariableElement(variable, parent.notebook));
					consoleObservableLogger.debug(`<<< Exiting await(variables=${variables})`);
				}
			}
			if (parent.indexedChildrenCount > 0) {
				const childNodes = await this.getIndexedChildren(parent, selectedKernel);
				consoleObservableLogger.debug(`getVariables(parent=${parent}): childNodes → ${childNodes}`);
				children = children.concat(childNodes);
			}

			return children;
		}
		return [];
	}

	private async getIndexedChildren(parent: INotebookVariableElement, kernel: INotebookKernel) {
		consoleObservableLogger.debug(`>>> Entering getIndexedChildren(parent=${parent},kernel=${kernel})`);
		const childNodes: INotebookVariableElement[] = [];

		if (parent.indexedChildrenCount > variablePageSize) {

			const nestedPageSize = Math.floor(Math.max(parent.indexedChildrenCount / variablePageSize, 100));
			consoleObservableLogger.debug(`getIndexedChildren(parent=${parent},kernel=${kernel}): nestedPageSize → ${nestedPageSize}`);

			const indexedChildCountLimit = 1_000_000;
			let start = parent.indexStart ?? 0;
			const last = start + Math.min(parent.indexedChildrenCount, indexedChildCountLimit);
			consoleObservableLogger.debug(`getIndexedChildren(parent=${parent},kernel=${kernel}): last → ${last}`);
			for (; start < last; start += nestedPageSize) {
				let end = start + nestedPageSize;
				consoleObservableLogger.debug(`getIndexedChildren(parent=${parent},kernel=${kernel}): end → ${end}`);
				if (end > last) {
					end = last;
				}

				childNodes.push({
					kind: 'variable',
					notebook: parent.notebook,
					id: parent.id + `${start}`,
					extHostId: parent.extHostId,
					name: `[${start}..${end - 1}]`,
					value: '',
					indexedChildrenCount: end - start,
					indexStart: start,
					hasNamedChildren: false
				});
			}

			if (parent.indexedChildrenCount > indexedChildCountLimit) {
				childNodes.push({
					kind: 'variable',
					notebook: parent.notebook,
					id: parent.id + `${last + 1}`,
					extHostId: parent.extHostId,
					name: localize('notebook.indexedChildrenLimitReached', "Display limit reached"),
					value: '',
					indexedChildrenCount: 0,
					hasNamedChildren: false
				});
			}
		}
		else if (parent.indexedChildrenCount > 0) {
			const variables = kernel.provideVariables(parent.notebook.uri, parent.extHostId, 'indexed', parent.indexStart ?? 0, this.cancellationTokenSource.token);

			for await (const variable of variables) {
				childNodes.push(this.createVariableElement(variable, parent.notebook));
				if (childNodes.length >= variablePageSize) {
					break;
				}
			}

		}
		consoleObservableLogger.debug(`<<< Exiting getIndexedChildren(parent=${parent},kernel=${kernel})`);
		return childNodes;
	}

	private async getRootVariables(notebook: NotebookTextModel): Promise<INotebookVariableElement[]> {
		const selectedKernel = this.notebookKernelService.getMatchingKernel(notebook).selected;
		consoleObservableLogger.debug(`getRootVariables(notebook=${notebook}): selectedKernel → ${selectedKernel}`);
		if (selectedKernel && selectedKernel.hasVariableProvider) {
			consoleObservableLogger.debug(`>>> Entering getRootVariables(notebook=${notebook})`);
			const variables = selectedKernel.provideVariables(notebook.uri, undefined, 'named', 0, this.cancellationTokenSource.token);
			const varElements: INotebookVariableElement[] = [];
			consoleObservableLogger.debug(`getRootVariables(notebook=${notebook}): variables → ${variables}`);
			for await (const variable of variables) {
				varElements.push(this.createVariableElement(variable, notebook));
			consoleObservableLogger.debug(`<<< Exiting getRootVariables(notebook=${notebook})`);
			}
			return varElements;
		}

		return [];
	}

	private createVariableElement(variable: VariablesResult, notebook: NotebookTextModel): INotebookVariableElement {
		consoleObservableLogger.debug(`>>> Entering createVariableElement(variable=${variable},notebook=${notebook})`);
		consoleObservableLogger.debug(`<<< Exiting createVariableElement(variable=${variable},notebook=${notebook})`);
		return {
			...variable,
			kind: 'variable',
			notebook,
			extHostId: variable.id,
			id: `${variable.id}`
		};
	}
}
