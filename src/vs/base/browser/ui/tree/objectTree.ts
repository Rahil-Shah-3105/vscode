consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IIdentityProvider, IKeyboardNavigationLabelProvider, IListVirtualDelegate } from '../list/list.js';
import { AbstractTree, IAbstractTreeOptions, IAbstractTreeOptionsUpdate, IStickyScrollDelegate, StickyScrollNode } from './abstractTree.js';
import { CompressibleObjectTreeModel, ElementMapper, ICompressedTreeElement, ICompressedTreeNode } from './compressedObjectTreeModel.js';
import { IObjectTreeModel, ObjectTreeModel } from './objectTreeModel.js';
import { ICollapseStateChangeEvent, IObjectTreeElement, ITreeElementRenderDetails, ITreeModel, ITreeNode, ITreeRenderer, ITreeSorter } from './tree.js';
import { memoize } from '../../../common/decorators.js';
import { Event } from '../../../common/event.js';
import { Iterable } from '../../../common/iterator.js';

export interface IObjectTreeOptions<T, TFilterData = void> extends IAbstractTreeOptions<T, TFilterData> {
	readonly sorter?: ITreeSorter<T>;
}

export interface IObjectTreeSetChildrenOptions<T> {

	/**
	 * If set, child updates will recurse the given number of levels even if
	 * items in the splice operation are unchanged. `Infinity` is a valid value.
	 */
	readonly diffDepth?: number;

	/**
	 * Identity provider used to optimize splice() calls in the IndexTree. If
	 * this is not present, optimized splicing is not enabled.
	 *
	 * Warning: if this is present, calls to `setChildren()` will not replace
	 * or update nodes if their identity is the same, even if the elements are
	 * different. For this, you should call `rerender()`.
	 */
	readonly diffIdentityProvider?: IIdentityProvider<T>;
}

export class ObjectTree<T, TFilterData = void> extends AbstractTree<T | null, TFilterData, T | null> {

	protected declare model: IObjectTreeModel<T, TFilterData>;

	override get onDidChangeCollapseState(): Event<ICollapseStateChangeEvent<T | null, TFilterData>> { return this.model.onDidChangeCollapseState; }

	constructor(
		protected readonly user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ITreeRenderer<T, TFilterData, unknown>[],
		options: IObjectTreeOptions<T, TFilterData> = {}
	) {
		super(user, container, delegate, renderers, options as IObjectTreeOptions<T | null, TFilterData>);
		consoleObservableLogger.debug(`>>> Entering constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options})`);
	}

	setChildren(element: T | null, children: Iterable<IObjectTreeElement<T>> = Iterable.empty(), options?: IObjectTreeSetChildrenOptions<T>): void {
		consoleObservableLogger.debug(`>>> Entering setChildren(element=${element},children=${children},options=${options})`);
		this.model.setChildren(element, children, options);
		consoleObservableLogger.debug(`<<< Exiting setChildren(element=${element},children=${children},options=${options})`);
	}

	rerender(element?: T): void {
		if (element === undefined) {
			consoleObservableLogger.debug(`>>> Entering rerender(element=${element})`);
			this.view.rerender();
			consoleObservableLogger.debug(`<<< Exiting rerender(element=${element})`);
			return;
		}

		this.model.rerender(element);
	}

	updateElementHeight(element: T, height: number | undefined): void {
		const elementIndex = this.model.getListIndex(element);
		consoleObservableLogger.debug(`updateElementHeight(element=${element},height=${height}): elementIndex → ${elementIndex}`);
		if (elementIndex === -1) {
			consoleObservableLogger.debug(`>>> Entering updateElementHeight(element=${element},height=${height})`);
			consoleObservableLogger.debug(`<<< Exiting updateElementHeight(element=${element},height=${height})`);
			return;
		}

		this.view.updateElementHeight(elementIndex, height);
	}

	resort(element: T | null, recursive = true): void {
		consoleObservableLogger.debug(`>>> Entering resort(element=${element},recursive=${recursive})`);
		this.model.resort(element, recursive);
		consoleObservableLogger.debug(`<<< Exiting resort(element=${element},recursive=${recursive})`);
	}

	hasElement(element: T): boolean {
		consoleObservableLogger.debug(`>>> Entering hasElement(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting hasElement(element=${element})`);
		return this.model.has(element);
	}

	protected createModel(user: string, options: IObjectTreeOptions<T | null, TFilterData>): ITreeModel<T | null, TFilterData, T | null> {
		consoleObservableLogger.debug(`>>> Entering createModel(user=${user},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createModel(user=${user},options=${options})`);
		return new ObjectTreeModel(user, options);
	}
}

interface ICompressedTreeNodeProvider<T, TFilterData> {
	getCompressedTreeNode(location: T | null): ITreeNode<ICompressedTreeNode<T> | null, TFilterData>;
}

export interface ICompressibleTreeRenderer<T, TFilterData = void, TTemplateData = void> extends ITreeRenderer<T, TFilterData, TTemplateData> {
	renderCompressedElements(node: ITreeNode<ICompressedTreeNode<T>, TFilterData>, index: number, templateData: TTemplateData, details?: ITreeElementRenderDetails): void;
	disposeCompressedElements?(node: ITreeNode<ICompressedTreeNode<T>, TFilterData>, index: number, templateData: TTemplateData, details?: ITreeElementRenderDetails): void;
}

interface CompressibleTemplateData<T, TFilterData, TTemplateData> {
	compressedTreeNode: ITreeNode<ICompressedTreeNode<T>, TFilterData> | undefined;
	readonly data: TTemplateData;
}

class CompressibleRenderer<T, TFilterData, TTemplateData> implements ITreeRenderer<T, TFilterData, CompressibleTemplateData<T, TFilterData, TTemplateData>> {

	readonly templateId: string;
	readonly onDidChangeTwistieState: Event<T> | undefined;

	@memoize
	private get compressedTreeNodeProvider(): ICompressedTreeNodeProvider<T, TFilterData> {
		return this._compressedTreeNodeProvider();
	}

	constructor(private _compressedTreeNodeProvider: () => ICompressedTreeNodeProvider<T, TFilterData>, private stickyScrollDelegate: CompressibleStickyScrollDelegate<T, TFilterData>, private renderer: ICompressibleTreeRenderer<T, TFilterData, TTemplateData>) {
		this.templateId = renderer.templateId;

		if (renderer.onDidChangeTwistieState) {
			this.onDidChangeTwistieState = renderer.onDidChangeTwistieState;
		}
	}

	renderTemplate(container: HTMLElement): CompressibleTemplateData<T, TFilterData, TTemplateData> {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const data = this.renderer.renderTemplate(container);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): data → ${data}`);
		return { compressedTreeNode: undefined, data };
	}

	renderElement(node: ITreeNode<T, TFilterData>, index: number, templateData: CompressibleTemplateData<T, TFilterData, TTemplateData>, details?: ITreeElementRenderDetails): void {
		let compressedTreeNode = this.stickyScrollDelegate.getCompressedNode(node);
		if (!compressedTreeNode) {
			consoleObservableLogger.debug(`>>> Entering renderElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
			compressedTreeNode = this.compressedTreeNodeProvider.getCompressedTreeNode(node.element) as ITreeNode<ICompressedTreeNode<T>, TFilterData>;
		}

		if (compressedTreeNode.element.elements.length === 1) {
			templateData.compressedTreeNode = undefined;
			consoleObservableLogger.debug(`renderElement(node=${node},index=${index},templateData=${templateData},details=${details}): templateData.compressedTreeNode → ${templateData.compressedTreeNode}`);
			this.renderer.renderElement(node, index, templateData.data, details);
		} else {
			templateData.compressedTreeNode = compressedTreeNode;
			this.renderer.renderCompressedElements(compressedTreeNode, index, templateData.data, details);
			consoleObservableLogger.debug(`renderElement(node=${node},index=${index},templateData=${templateData},details=${details}): compressedTreeNode → ${compressedTreeNode}`);
		}
	}

	disposeElement(node: ITreeNode<T, TFilterData>, index: number, templateData: CompressibleTemplateData<T, TFilterData, TTemplateData>, details?: ITreeElementRenderDetails): void {
		if (templateData.compressedTreeNode) {
			consoleObservableLogger.debug(`>>> Entering disposeElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
			consoleObservableLogger.debug(`<<< Exiting disposeElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
			this.renderer.disposeCompressedElements?.(templateData.compressedTreeNode, index, templateData.data, details);
		} else {
			this.renderer.disposeElement?.(node, index, templateData.data, details);
		}
	}

	disposeTemplate(templateData: CompressibleTemplateData<T, TFilterData, TTemplateData>): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		this.renderer.disposeTemplate(templateData.data);
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}

	renderTwistie(element: T, twistieElement: HTMLElement): boolean {
		consoleObservableLogger.debug(`>>> Entering renderTwistie(element=${element},twistieElement=${twistieElement})`);
		consoleObservableLogger.debug(`<<< Exiting renderTwistie(element=${element},twistieElement=${twistieElement})`);
		return this.renderer.renderTwistie?.(element, twistieElement) ?? false;
	}
}

class CompressibleStickyScrollDelegate<T, TFilterData> implements IStickyScrollDelegate<T, TFilterData> {

	private readonly compressedStickyNodes = new Map<ITreeNode<T, TFilterData>, ITreeNode<ICompressedTreeNode<T>, TFilterData>>();

	constructor(private readonly modelProvider: () => CompressibleObjectTreeModel<T, TFilterData>) { }

	getCompressedNode(node: ITreeNode<T, TFilterData>): ITreeNode<ICompressedTreeNode<T>, TFilterData> | undefined {
		consoleObservableLogger.debug(`>>> Entering getCompressedNode(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting getCompressedNode(node=${node})`);
		return this.compressedStickyNodes.get(node);
	}

	constrainStickyScrollNodes(stickyNodes: StickyScrollNode<T, TFilterData>[], stickyScrollMaxItemCount: number, maxWidgetHeight: number): StickyScrollNode<T, TFilterData>[] {
		this.compressedStickyNodes.clear();
		if (stickyNodes.length === 0) {
			consoleObservableLogger.debug(`>>> Entering constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight})`);
			consoleObservableLogger.debug(`<<< Exiting constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight})`);
			return [];
		}

		for (let i = 0; i < stickyNodes.length; i++) {
			const stickyNode = stickyNodes[i];
			const stickyNodeBottom = stickyNode.position + stickyNode.height;
			const followingReachesMaxHeight = i + 1 < stickyNodes.length && stickyNodeBottom + stickyNodes[i + 1].height > maxWidgetHeight;

			if (followingReachesMaxHeight || i >= stickyScrollMaxItemCount - 1 && stickyScrollMaxItemCount < stickyNodes.length) {
				const uncompressedStickyNodes = stickyNodes.slice(0, i);
				consoleObservableLogger.debug(`constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight}): uncompressedStickyNodes → ${uncompressedStickyNodes}`);
				const overflowingStickyNodes = stickyNodes.slice(i);
				consoleObservableLogger.debug(`constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight}): overflowingStickyNodes → ${overflowingStickyNodes}`);
				const compressedStickyNode = this.compressStickyNodes(overflowingStickyNodes);
				consoleObservableLogger.debug(`constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight}): compressedStickyNode → ${compressedStickyNode}`);
				return [...uncompressedStickyNodes, compressedStickyNode];
			}

		}

		return stickyNodes;
	}

	private compressStickyNodes(stickyNodes: StickyScrollNode<T, TFilterData>[]): StickyScrollNode<T, TFilterData> {

		if (stickyNodes.length === 0) {
			consoleObservableLogger.debug(`>>> Entering compressStickyNodes(stickyNodes=${stickyNodes})`);
			consoleObservableLogger.debug(`<<< Exiting compressStickyNodes(stickyNodes=${stickyNodes})`);
			throw new Error('Can\'t compress empty sticky nodes');
		}
		const compressionModel = this.modelProvider();
		consoleObservableLogger.debug(`compressStickyNodes(stickyNodes=${stickyNodes}): compressionModel → ${compressionModel}`);
		if (!compressionModel.isCompressionEnabled()) {
			return stickyNodes[0];
		}

		// Collect all elements to be compressed
		const elements: T[] = [];
		for (let i = 0; i < stickyNodes.length; i++) {
			const stickyNode = stickyNodes[i];
			const compressedNode = compressionModel.getCompressedTreeNode(stickyNode.node.element);
			consoleObservableLogger.debug(`compressStickyNodes(stickyNodes=${stickyNodes}): compressedNode → ${compressedNode}`);

			if (compressedNode.element) {
				// if an element is incompressible, it can't be compressed with it's parent element
				if (i !== 0 && compressedNode.element.incompressible) {
					break;
				}
				elements.push(...compressedNode.element.elements);
			}
		}

		if (elements.length < 2) {
			return stickyNodes[0];
		}

		// Compress the elements
		const lastStickyNode = stickyNodes[stickyNodes.length - 1];
		const compressedElement: ICompressedTreeNode<T> = { elements, incompressible: false };
		const compressedNode: ITreeNode<ICompressedTreeNode<T>, TFilterData> = { ...lastStickyNode.node, children: [], element: compressedElement };

		const stickyTreeNode = new Proxy(stickyNodes[0].node, {});
		consoleObservableLogger.debug(`compressStickyNodes(stickyNodes=${stickyNodes}): stickyTreeNode → ${stickyTreeNode}`);

		const compressedStickyNode: StickyScrollNode<T, TFilterData> = {
			node: stickyTreeNode,
			startIndex: stickyNodes[0].startIndex,
			endIndex: lastStickyNode.endIndex,
			position: stickyNodes[0].position,
			height: stickyNodes[0].height,
		};

		this.compressedStickyNodes.set(stickyTreeNode, compressedNode);

		return compressedStickyNode;
	}
}

export interface ICompressibleKeyboardNavigationLabelProvider<T> extends IKeyboardNavigationLabelProvider<T> {
	getCompressedNodeKeyboardNavigationLabel(elements: T[]): { toString(): string | undefined } | undefined;
}

export interface ICompressibleObjectTreeOptions<T, TFilterData = void> extends IObjectTreeOptions<T, TFilterData> {
	readonly compressionEnabled?: boolean;
	readonly elementMapper?: ElementMapper<T>;
	readonly keyboardNavigationLabelProvider?: ICompressibleKeyboardNavigationLabelProvider<T>;
}

function asObjectTreeOptions<T, TFilterData>(compressedTreeNodeProvider: () => ICompressedTreeNodeProvider<T, TFilterData>, options?: ICompressibleObjectTreeOptions<T, TFilterData>): IObjectTreeOptions<T, TFilterData> | undefined {
	return options && {
		...options,
		keyboardNavigationLabelProvider: options.keyboardNavigationLabelProvider && {
			getKeyboardNavigationLabel(e: T) {
				consoleObservableLogger.debug(`>>> Entering getKeyboardNavigationLabel(e=${e})`);
				let compressedTreeNode: ITreeNode<ICompressedTreeNode<T>, TFilterData>;

				try {
					compressedTreeNode = compressedTreeNodeProvider().getCompressedTreeNode(e) as ITreeNode<ICompressedTreeNode<T>, TFilterData>;
				} catch {
					consoleObservableLogger.error(`Exception in getKeyboardNavigationLabel(e=${e}): (no error binding)`);
					return options.keyboardNavigationLabelProvider!.getKeyboardNavigationLabel(e);
				}

				if (compressedTreeNode.element.elements.length === 1) {
					return options.keyboardNavigationLabelProvider!.getKeyboardNavigationLabel(e);
				} else {
					consoleObservableLogger.debug(`<<< Exiting getKeyboardNavigationLabel(e=${e})`);
					return options.keyboardNavigationLabelProvider!.getCompressedNodeKeyboardNavigationLabel(compressedTreeNode.element.elements);
				}
			}
		}
	};
}

export interface ICompressibleObjectTreeOptionsUpdate<T> extends IAbstractTreeOptionsUpdate<T> {
	readonly compressionEnabled?: boolean;
}

export class CompressibleObjectTree<T, TFilterData = void> extends ObjectTree<T, TFilterData> implements ICompressedTreeNodeProvider<T, TFilterData> {

	protected declare model: CompressibleObjectTreeModel<T, TFilterData>;

	constructor(
		user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ICompressibleTreeRenderer<T, TFilterData, unknown>[],
		options: ICompressibleObjectTreeOptions<T, TFilterData> = {}
	) {
		const compressedTreeNodeProvider = () => this;
		const stickyScrollDelegate = new CompressibleStickyScrollDelegate<T, TFilterData>(() => this.model);
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options}): stickyScrollDelegate → ${stickyScrollDelegate}`);
		const compressibleRenderers = renderers.map(r => new CompressibleRenderer<T, TFilterData, unknown>(compressedTreeNodeProvider, stickyScrollDelegate, r));
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options}): compressibleRenderers → ${compressibleRenderers}`);

		super(user, container, delegate, compressibleRenderers, { ...asObjectTreeOptions<T, TFilterData>(compressedTreeNodeProvider, options), stickyScrollDelegate });
	}

	override setChildren(element: T | null, children: Iterable<ICompressedTreeElement<T>> = Iterable.empty(), options?: IObjectTreeSetChildrenOptions<T>): void {
		this.model.setChildren(element, children, options);
	}

	protected override createModel(user: string, options: ICompressibleObjectTreeOptions<T | null, TFilterData>): ITreeModel<T | null, TFilterData, T | null> {
		return new CompressibleObjectTreeModel(user, options);
	}

	override updateOptions(optionsUpdate: ICompressibleObjectTreeOptionsUpdate<T | null> = {}): void {
		super.updateOptions(optionsUpdate);

		if (typeof optionsUpdate.compressionEnabled !== 'undefined') {
			consoleObservableLogger.debug(`>>> Entering updateOptions(optionsUpdate=${optionsUpdate})`);
			this.model.setCompressionEnabled(optionsUpdate.compressionEnabled);
			consoleObservableLogger.debug(`<<< Exiting updateOptions(optionsUpdate=${optionsUpdate})`);
		}
	}

	getCompressedTreeNode(element: T | null = null): ITreeNode<ICompressedTreeNode<T> | null, TFilterData> {
		consoleObservableLogger.debug(`>>> Entering getCompressedTreeNode(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getCompressedTreeNode(element=${element})`);
		return this.model.getCompressedTreeNode(element);
	}
}
