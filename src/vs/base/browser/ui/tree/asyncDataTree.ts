consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDragAndDropData } from '../../dnd.js';
import { IIdentityProvider, IKeyboardNavigationLabelProvider, IListDragAndDrop, IListDragOverReaction, IListMouseEvent, IListTouchEvent, IListVirtualDelegate, NotSelectableGroupIdType } from '../list/list.js';
import { ElementsDragAndDropData, ListViewTargetSector } from '../list/listView.js';
import { IListStyles } from '../list/listWidget.js';
import { ComposedTreeDelegate, TreeFindMode, IAbstractTreeOptions, IAbstractTreeOptionsUpdate, TreeFindMatchType, AbstractTreePart, LabelFuzzyScore, FindFilter, FindController, ITreeFindToggleChangeEvent, IFindControllerOptions, IStickyScrollDelegate, AbstractTree } from './abstractTree.js';
import { ICompressedTreeElement, ICompressedTreeNode } from './compressedObjectTreeModel.js';
import { getVisibleState, isFilterResult } from './indexTreeModel.js';
import { CompressibleObjectTree, ICompressibleKeyboardNavigationLabelProvider, ICompressibleObjectTreeOptions, ICompressibleTreeRenderer, IObjectTreeOptions, IObjectTreeSetChildrenOptions, ObjectTree } from './objectTree.js';
import { IAsyncDataSource, ICollapseStateChangeEvent, IObjectTreeElement, ITreeContextMenuEvent, ITreeDragAndDrop, ITreeElementRenderDetails, ITreeEvent, ITreeFilter, ITreeMouseEvent, ITreeNavigator, ITreeNode, ITreeRenderer, ITreeSorter, ObjectTreeElementCollapseState, TreeError, TreeFilterResult, TreeVisibility, WeakMapper } from './tree.js';
import { CancelablePromise, createCancelablePromise, Promises, ThrottledDelayer, timeout } from '../../../common/async.js';
import { Codicon } from '../../../common/codicons.js';
import { ThemeIcon } from '../../../common/themables.js';
import { isCancellationError, onUnexpectedError } from '../../../common/errors.js';
import { Emitter, Event } from '../../../common/event.js';
import { Iterable } from '../../../common/iterator.js';
import { DisposableStore, dispose, IDisposable, toDisposable } from '../../../common/lifecycle.js';
import { ScrollEvent } from '../../../common/scrollable.js';
import { isIterable } from '../../../common/types.js';
import { CancellationToken, CancellationTokenSource } from '../../../common/cancellation.js';
import { IContextViewProvider } from '../contextview/contextview.js';
import { FuzzyScore } from '../../../common/filters.js';
import { insertInto, splice } from '../../../common/arrays.js';
import { localize } from '../../../../nls.js';

export interface IAsyncDataTreeNode<TInput, T> {
	element: TInput | T;
	readonly parent: IAsyncDataTreeNode<TInput, T> | null;
	readonly children: IAsyncDataTreeNode<TInput, T>[];
	readonly id?: string | null;
	refreshPromise: CancelablePromise<void> | undefined;
	hasChildren: boolean;
	stale: boolean;
	slow: boolean;
	readonly defaultCollapseState: undefined | ObjectTreeElementCollapseState.PreserveOrCollapsed | ObjectTreeElementCollapseState.PreserveOrExpanded;
	forceExpanded: boolean;
}

interface IAsyncDataTreeNodeRequiredProps<TInput, T> extends Partial<IAsyncDataTreeNode<TInput, T>> {
	readonly element: TInput | T;
	readonly parent: IAsyncDataTreeNode<TInput, T> | null;
	readonly hasChildren: boolean;
	readonly defaultCollapseState: undefined | ObjectTreeElementCollapseState.PreserveOrCollapsed | ObjectTreeElementCollapseState.PreserveOrExpanded;
}

function createAsyncDataTreeNode<TInput, T>(props: IAsyncDataTreeNodeRequiredProps<TInput, T>): IAsyncDataTreeNode<TInput, T> {
	return {
		...props,
		children: [],
		refreshPromise: undefined,
		stale: true,
		slow: false,
		forceExpanded: false
	};
}

function isAncestor<TInput, T>(ancestor: IAsyncDataTreeNode<TInput, T>, descendant: IAsyncDataTreeNode<TInput, T>): boolean {
	if (!descendant.parent) {
		return false;
	} else if (descendant.parent === ancestor) {
		return true;
	} else {
		return isAncestor(ancestor, descendant.parent);
	}
}

function intersects<TInput, T>(node: IAsyncDataTreeNode<TInput, T>, other: IAsyncDataTreeNode<TInput, T>): boolean {
	return node === other || isAncestor(node, other) || isAncestor(other, node);
}

interface IDataTreeListTemplateData<T> {
	templateData: T;
}

type AsyncDataTreeNodeMapper<TInput, T, TFilterData> = WeakMapper<ITreeNode<IAsyncDataTreeNode<TInput, T> | null, TFilterData>, ITreeNode<TInput | T, TFilterData>>;

class AsyncDataTreeNodeWrapper<TInput, T, TFilterData> implements ITreeNode<TInput | T, TFilterData> {

	get element(): T { return this.node.element!.element as T; }
	get children(): ITreeNode<T, TFilterData>[] { return this.node.children.map(node => new AsyncDataTreeNodeWrapper(node)); }
	get depth(): number { return this.node.depth; }
	get visibleChildrenCount(): number { return this.node.visibleChildrenCount; }
	get visibleChildIndex(): number { return this.node.visibleChildIndex; }
	get collapsible(): boolean { return this.node.collapsible; }
	get collapsed(): boolean { return this.node.collapsed; }
	get visible(): boolean { return this.node.visible; }
	get filterData(): TFilterData | undefined { return this.node.filterData; }

	constructor(private node: ITreeNode<IAsyncDataTreeNode<TInput, T> | null, TFilterData>) { }
}

class AsyncDataTreeRenderer<TInput, T, TFilterData, TTemplateData> implements ITreeRenderer<IAsyncDataTreeNode<TInput, T>, TFilterData, IDataTreeListTemplateData<TTemplateData>> {

	readonly templateId: string;
	private renderedNodes = new Map<IAsyncDataTreeNode<TInput, T>, IDataTreeListTemplateData<TTemplateData>>();

	constructor(
		protected renderer: ITreeRenderer<T, TFilterData, TTemplateData>,
		protected nodeMapper: AsyncDataTreeNodeMapper<TInput, T, TFilterData>,
		readonly onDidChangeTwistieState: Event<IAsyncDataTreeNode<TInput, T>>
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(renderer=${renderer},nodeMapper=${nodeMapper},onDidChangeTwistieState=${onDidChangeTwistieState})`);
		this.templateId = renderer.templateId;
		consoleObservableLogger.debug(`<<< Exiting constructor(renderer=${renderer},nodeMapper=${nodeMapper},onDidChangeTwistieState=${onDidChangeTwistieState})`);
	}

	renderTemplate(container: HTMLElement): IDataTreeListTemplateData<TTemplateData> {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const templateData = this.renderer.renderTemplate(container);
		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return { templateData };
	}

	renderElement(node: ITreeNode<IAsyncDataTreeNode<TInput, T>, TFilterData>, index: number, templateData: IDataTreeListTemplateData<TTemplateData>, details?: ITreeElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
		this.renderer.renderElement(this.nodeMapper.map(node) as ITreeNode<T, TFilterData>, index, templateData.templateData, details);
		consoleObservableLogger.debug(`<<< Exiting renderElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
	}

	renderTwistie(element: IAsyncDataTreeNode<TInput, T>, twistieElement: HTMLElement): boolean {
		if (element.slow) {
			consoleObservableLogger.debug(`>>> Entering renderTwistie(element=${element},twistieElement=${twistieElement})`);
			twistieElement.classList.add(...ThemeIcon.asClassNameArray(Codicon.treeItemLoading));
			consoleObservableLogger.debug(`<<< Exiting renderTwistie(element=${element},twistieElement=${twistieElement})`);
			return true;
		} else {
			twistieElement.classList.remove(...ThemeIcon.asClassNameArray(Codicon.treeItemLoading));
			return false;
		}
	}

	disposeElement(node: ITreeNode<IAsyncDataTreeNode<TInput, T>, TFilterData>, index: number, templateData: IDataTreeListTemplateData<TTemplateData>, details?: ITreeElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering disposeElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
		this.renderer.disposeElement?.(this.nodeMapper.map(node) as ITreeNode<T, TFilterData>, index, templateData.templateData, details);
		consoleObservableLogger.debug(`<<< Exiting disposeElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
	}

	disposeTemplate(templateData: IDataTreeListTemplateData<TTemplateData>): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		this.renderer.disposeTemplate(templateData.templateData);
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.renderedNodes.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

function asTreeEvent<TInput, T>(e: ITreeEvent<IAsyncDataTreeNode<TInput, T> | null>): ITreeEvent<T> {
	return {
		browserEvent: e.browserEvent,
		elements: e.elements.map(e => e!.element as T)
	};
}

function asTreeMouseEvent<TInput, T>(e: ITreeMouseEvent<IAsyncDataTreeNode<TInput, T> | null>): ITreeMouseEvent<T> {
	return {
		browserEvent: e.browserEvent,
		element: e.element && e.element.element as T,
		target: e.target
	};
}

function asTreeContextMenuEvent<TInput, T>(e: ITreeContextMenuEvent<IAsyncDataTreeNode<TInput, T> | null>): ITreeContextMenuEvent<T> {
	return {
		browserEvent: e.browserEvent,
		element: e.element && e.element.element as T,
		anchor: e.anchor,
		isStickyScroll: e.isStickyScroll
	};
}

class AsyncDataTreeElementsDragAndDropData<TInput, T, TContext> extends ElementsDragAndDropData<T, TContext> {

	override set context(context: TContext | undefined) {
		consoleObservableLogger.debug(`>>> Entering context(context=${context})`);
		this.data.context = context;
		consoleObservableLogger.debug(`<<< Exiting context(context=${context})`);
	}

	override get context(): TContext | undefined {
		return this.data.context;
	}

	constructor(private data: ElementsDragAndDropData<IAsyncDataTreeNode<TInput, T>, TContext>) {
		super(data.elements.map(node => node.element as T));
	}
}

function asAsyncDataTreeDragAndDropData<TInput, T>(data: IDragAndDropData): IDragAndDropData {
	if (data instanceof ElementsDragAndDropData) {
		return new AsyncDataTreeElementsDragAndDropData(data);
	}

	return data;
}

class AsyncDataTreeNodeListDragAndDrop<TInput, T> implements IListDragAndDrop<IAsyncDataTreeNode<TInput, T>> {

	constructor(private dnd: ITreeDragAndDrop<T>) { }

	getDragURI(node: IAsyncDataTreeNode<TInput, T>): string | null {
		consoleObservableLogger.debug(`>>> Entering getDragURI(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting getDragURI(node=${node})`);
		return this.dnd.getDragURI(node.element as T);
	}

	getDragLabel(nodes: IAsyncDataTreeNode<TInput, T>[], originalEvent: DragEvent): string | undefined {
		if (this.dnd.getDragLabel) {
			consoleObservableLogger.debug(`>>> Entering getDragLabel(nodes=${nodes},originalEvent=${originalEvent})`);
		consoleObservableLogger.debug(`<<< Exiting getDragLabel(nodes=${nodes},originalEvent=${originalEvent})`);
			return this.dnd.getDragLabel(nodes.map(node => node.element as T), originalEvent);
		}

		return undefined;
	}

	onDragStart(data: IDragAndDropData, originalEvent: DragEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDragStart(data=${data},originalEvent=${originalEvent})`);
		this.dnd.onDragStart?.(asAsyncDataTreeDragAndDropData(data), originalEvent);
		consoleObservableLogger.debug(`<<< Exiting onDragStart(data=${data},originalEvent=${originalEvent})`);
	}

	onDragOver(data: IDragAndDropData, targetNode: IAsyncDataTreeNode<TInput, T> | undefined, targetIndex: number | undefined, targetSector: ListViewTargetSector | undefined, originalEvent: DragEvent, raw = true): boolean | IListDragOverReaction {
		consoleObservableLogger.debug(`>>> Entering onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw})`);
		consoleObservableLogger.debug(`<<< Exiting onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw})`);
		return this.dnd.onDragOver(asAsyncDataTreeDragAndDropData(data), targetNode && targetNode.element as T, targetIndex, targetSector, originalEvent);
	}

	drop(data: IDragAndDropData, targetNode: IAsyncDataTreeNode<TInput, T> | undefined, targetIndex: number | undefined, targetSector: ListViewTargetSector | undefined, originalEvent: DragEvent): void {
		consoleObservableLogger.debug(`>>> Entering drop(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent})`);
		this.dnd.drop(asAsyncDataTreeDragAndDropData(data), targetNode && targetNode.element as T, targetIndex, targetSector, originalEvent);
		consoleObservableLogger.debug(`<<< Exiting drop(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent})`);
	}

	onDragEnd(originalEvent: DragEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDragEnd(originalEvent=${originalEvent})`);
		this.dnd.onDragEnd?.(originalEvent);
		consoleObservableLogger.debug(`<<< Exiting onDragEnd(originalEvent=${originalEvent})`);
	}

	dispose(): void {
		this.dnd.dispose();
	}
}

export interface IAsyncFindToggles {
	matchType: TreeFindMatchType;
	findMode: TreeFindMode;
}

export interface IAsyncFindResult<T> {
	warningMessage?: string;
	matchCount: number;
	isMatch(element: T): boolean;
}

export interface IAsyncFindProvider<T> {
	/**
	 * `startSession` is called when the user enters the first character in the find widget.
	 * This can be used to allocate some state to preserve for the session.
	 */
	startSession?(): void;

	/**
	 * `find` is called when the user types one or more character into the find input.
	 */
	find(pattern: string, toggles: IAsyncFindToggles, token: CancellationToken): Promise<IAsyncFindResult<T> | undefined>;

	/**
	 * `isVisible` is called to check if an element should be visible.
	 * For an element to be visible, all its ancestors must also be visible and the label must match the find pattern.
	 */
	isVisible?(element: T): boolean;

	/**
	 * End Session is called when the user either closes the find widget or has an empty find input.
	 * This can be used to deallocate any state that was allocated.
	 */
	endSession?(): Promise<void>;
}

class AsyncFindFilter<T> extends FindFilter<T> {

	public isFindSessionActive = false;

	constructor(
		public readonly findProvider: IAsyncFindProvider<T>, // remove public
		keyboardNavigationLabelProvider: IKeyboardNavigationLabelProvider<T>,
		filter: ITreeFilter<T, FuzzyScore>
	) {
		super(keyboardNavigationLabelProvider, filter);
		consoleObservableLogger.debug(`>>> Entering constructor(findProvider=${findProvider},keyboardNavigationLabelProvider=${keyboardNavigationLabelProvider},filter=${filter})`);
	}

	override filter(element: T, parentVisibility: TreeVisibility): TreeFilterResult<FuzzyScore | LabelFuzzyScore> {
		const filterResult = super.filter(element, parentVisibility);
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): filterResult → ${filterResult}`);

		if (!this.isFindSessionActive || this.findMode === TreeFindMode.Highlight || !this.findProvider.isVisible) {
			consoleObservableLogger.debug(`>>> Entering filter(element=${element},parentVisibility=${parentVisibility})`);
			consoleObservableLogger.debug(`<<< Exiting filter(element=${element},parentVisibility=${parentVisibility})`);
			consoleObservableLogger.debug(`<<< Exiting filter(e=${e},parentVisibility=${parentVisibility})`);
			return filterResult;
		}

		const visibility = isFilterResult(filterResult) ? filterResult.visibility : filterResult;
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): visibility → ${visibility}`);
		if (getVisibleState(visibility) === TreeVisibility.Hidden) {
			return TreeVisibility.Hidden;
		}

		return this.findProvider.isVisible(element) ? filterResult : TreeVisibility.Hidden;
	}

}

// TODO Fix types
class AsyncFindController<TInput, T, TFilterData> extends FindController<T, TFilterData> {
	private activeTokenSource: CancellationTokenSource | undefined;
	private activeFindMetadata: IAsyncFindResult<T> | undefined;
	private activeSession = false;
	private asyncWorkInProgress = false;
	private taskQueue = new ThrottledDelayer(250);

	constructor(
		tree: ObjectTree<IAsyncDataTreeNode<TInput, T>, TFilterData>,
		private readonly findProvider: IAsyncFindProvider<T>,
		protected override filter: AsyncFindFilter<T>,
		contextViewProvider: IContextViewProvider,
		options: IAbstractTreeOptions<IAsyncDataTreeNode<TInput, T>, TFilterData>,
	) {
		super(tree as unknown as AbstractTree<T, TFilterData, unknown>, filter, contextViewProvider, options);
		consoleObservableLogger.debug(`>>> Entering constructor(tree=${tree},findProvider=${findProvider},filter=${filter},contextViewProvider=${contextViewProvider},options=${options})`);
		// Always make sure to end the session before disposing
		this.disposables.add(toDisposable(async () => {
			if (this.activeSession) {
				await this.findProvider.endSession?.();
				consoleObservableLogger.debug(`<<< Exiting constructor(tree=${tree},findProvider=${findProvider},filter=${filter},contextViewProvider=${contextViewProvider},options=${options})`);
			}
		}));
	}

	protected override applyPattern(_pattern: string): void {
		consoleObservableLogger.debug(`>>> Entering applyPattern(_pattern=${_pattern})`);
		this.renderMessage(false);

		this.activeTokenSource?.cancel();
		this.activeTokenSource = new CancellationTokenSource();

		this.taskQueue.trigger(() => this.applyPatternAsync());
		consoleObservableLogger.debug(`<<< Exiting applyPattern(_pattern=${_pattern})`);
	}

	private async applyPatternAsync(): Promise<void> {
		const token = this.activeTokenSource?.token;
		consoleObservableLogger.debug('>>> Entering applyPatternAsync()');
		if (!token || token.isCancellationRequested) {
			return;
		}
		const pattern = this.pattern;

		if (pattern === '') {
			if (this.activeSession) {
				this.asyncWorkInProgress = true;
				await this.deactivateFindSession();
				consoleObservableLogger.debug(`applyPatternAsync(): this.asyncWorkInProgress → ${this.asyncWorkInProgress}`);
				this.asyncWorkInProgress = false;

				if (!token.isCancellationRequested) {
					this.filter.reset();
					super.applyPattern('');
				}
			}
			return;
		}

		if (!this.activeSession) {
			this.activateFindSession();
		}

		this.asyncWorkInProgress = true;
		this.activeFindMetadata = undefined;

		const findMetadata = await this.findProvider.find(pattern, { matchType: this.matchType, findMode: this.mode }, token);
		consoleObservableLogger.debug(`applyPatternAsync(): findMetadata → ${findMetadata}`);
		if (token.isCancellationRequested || findMetadata === undefined) {
		consoleObservableLogger.debug(`applyPatternAsync(): this.activeFindMetadata → ${this.activeFindMetadata}`);
			return;
		}

		this.asyncWorkInProgress = false;
		this.activeFindMetadata = findMetadata;

		this.filter.reset();
		super.applyPattern(pattern);

		if (findMetadata.warningMessage) {
			this.renderMessage(true, findMetadata.warningMessage);
		}
		consoleObservableLogger.debug('<<< Exiting applyPatternAsync()');
	}

	private activateFindSession(): void {
		consoleObservableLogger.debug('>>> Entering activateFindSession()');
		this.activeSession = true;
		this.filter.isFindSessionActive = true;
		this.findProvider.startSession?.();
		consoleObservableLogger.debug(`activateFindSession(): this.activeSession → ${this.activeSession}`);
	}

	private async deactivateFindSession(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering deactivateFindSession()');
		this.activeSession = false;
		this.filter.isFindSessionActive = false;
		await this.findProvider.endSession?.();
		consoleObservableLogger.debug(`deactivateFindSession(): this.activeSession → ${this.activeSession}`);
	}

	protected override render(): void {
		if (this.asyncWorkInProgress || !this.activeFindMetadata) {
			consoleObservableLogger.debug('>>> Entering render()');
			return;
		}

		const showNotFound = this.activeFindMetadata.matchCount === 0 && this.pattern.length > 0;
		this.renderMessage(showNotFound);

		if (this.pattern.length) {
			this.alertResults(this.activeFindMetadata.matchCount);
		}
		consoleObservableLogger.debug(`>>> Entering render(node=${node},viewStateContext=${viewStateContext},options=${options})`);
	}

	protected override onDidToggleChange(e: ITreeFindToggleChangeEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDidToggleChange(e=${e})`);
		// TODO@benibenj handle toggles nicely across all controllers and between controller and filter
		this.toggles.set(e.id, e.isChecked);
		this.filter.findMode = this.mode;
		this.filter.findMatchType = this.matchType;
		this.placeholder = this.mode === TreeFindMode.Filter ? localize('type to filter', "Type to filter") : localize('type to search', "Type to search");

		this.applyPattern(this.pattern);
		consoleObservableLogger.debug(`<<< Exiting onDidToggleChange(e=${e})`);
	}

	override shouldAllowFocus(node: ITreeNode<T, TFilterData>): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldAllowFocus(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting shouldAllowFocus(node=${node})`);
		return this.shouldFocusWhenNavigating(node as ITreeNode<IAsyncDataTreeNode<TInput, T> | null, TFilterData>);
	}

	shouldFocusWhenNavigating(node: ITreeNode<IAsyncDataTreeNode<TInput, T> | null, TFilterData>): boolean {
		if (!this.activeSession || !this.activeFindMetadata) {
			consoleObservableLogger.debug(`>>> Entering shouldFocusWhenNavigating(node=${node})`);
			consoleObservableLogger.debug(`<<< Exiting shouldFocusWhenNavigating(node=${node})`);
			return true;
		}

		const element = node.element?.element as T | undefined;
		if (element && this.activeFindMetadata.isMatch(element)) {
			return true;
		}

		return !FuzzyScore.isDefault(node.filterData as unknown as FuzzyScore);
	}
}

function asObjectTreeOptions<TInput, T, TFilterData>(options?: IAsyncDataTreeOptions<T, TFilterData>): IObjectTreeOptions<IAsyncDataTreeNode<TInput, T>, TFilterData> | undefined {
	return options && {
		...options,
		collapseByDefault: true,
		identityProvider: options.identityProvider && {
			getId(el) {
				consoleObservableLogger.debug(`>>> Entering getId(el=${el})`);
				consoleObservableLogger.debug(`<<< Exiting getId(el=${el})`);
				return options.identityProvider!.getId(el.element as T);
			},
			getGroupId: options.identityProvider!.getGroupId ? (el) => {
				return options.identityProvider!.getGroupId!(el.element as T);
			} : undefined
		},
		dnd: options.dnd && new AsyncDataTreeNodeListDragAndDrop(options.dnd),
		multipleSelectionController: options.multipleSelectionController && {
			isSelectionSingleChangeEvent(e) {
				consoleObservableLogger.debug(`>>> Entering isSelectionSingleChangeEvent(e=${e})`);
				// eslint-disable-next-line local/code-no-dangerous-type-assertions
				consoleObservableLogger.debug(`<<< Exiting isSelectionSingleChangeEvent(e=${e})`);
				return options.multipleSelectionController!.isSelectionSingleChangeEvent({ ...e, element: e.element } as IListMouseEvent<T> | IListTouchEvent<T>);
			},
			isSelectionRangeChangeEvent(e) {
				consoleObservableLogger.debug(`>>> Entering isSelectionRangeChangeEvent(e=${e})`);
				// eslint-disable-next-line local/code-no-dangerous-type-assertions
				consoleObservableLogger.debug(`<<< Exiting isSelectionRangeChangeEvent(e=${e})`);
				return options.multipleSelectionController!.isSelectionRangeChangeEvent({ ...e, element: e.element } as IListMouseEvent<T> | IListTouchEvent<T>);
			}
		},
		accessibilityProvider: options.accessibilityProvider && {
			...options.accessibilityProvider,
			getPosInSet: undefined,
			getSetSize: undefined,
			getRole: options.accessibilityProvider.getRole ? (el) => {
				return options.accessibilityProvider!.getRole!(el.element as T);
			} : () => 'treeitem',
			isChecked: options.accessibilityProvider.isChecked ? (e) => {
				return !!(options.accessibilityProvider?.isChecked!(e.element as T));
			} : undefined,
			getAriaLabel(e) {
				consoleObservableLogger.debug(`>>> Entering getAriaLabel(e=${e})`);
				consoleObservableLogger.debug(`<<< Exiting getAriaLabel(e=${e})`);
				return options.accessibilityProvider!.getAriaLabel(e.element as T);
			},
			getWidgetAriaLabel() {
				consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
				consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
				return options.accessibilityProvider!.getWidgetAriaLabel();
			},
			getWidgetRole: options.accessibilityProvider.getWidgetRole ? () => options.accessibilityProvider!.getWidgetRole!() : () => 'tree',
			getAriaLevel: options.accessibilityProvider.getAriaLevel && (node => {
				return options.accessibilityProvider!.getAriaLevel!(node.element as T);
			}),
			getActiveDescendantId: options.accessibilityProvider.getActiveDescendantId && (node => {
				return options.accessibilityProvider!.getActiveDescendantId!(node.element as T);
			})
		},
		filter: options.filter && {
			filter(e, parentVisibility) {
				return options.filter!.filter(e.element as T, parentVisibility);
			}
		},
		keyboardNavigationLabelProvider: options.keyboardNavigationLabelProvider && {
			...options.keyboardNavigationLabelProvider,
			getKeyboardNavigationLabel(e) {
				consoleObservableLogger.debug(`>>> Entering getKeyboardNavigationLabel(e=${e})`);
				consoleObservableLogger.debug(`<<< Exiting getKeyboardNavigationLabel(e=${e})`);
				return options.keyboardNavigationLabelProvider!.getKeyboardNavigationLabel(e.element as T);
			}
		},
		sorter: undefined,
		expandOnlyOnTwistieClick: typeof options.expandOnlyOnTwistieClick === 'undefined' ? undefined : (
			typeof options.expandOnlyOnTwistieClick !== 'function' ? options.expandOnlyOnTwistieClick : (
				((e: IAsyncDataTreeNode<TInput, T>) => (options.expandOnlyOnTwistieClick as ((e: T) => boolean))(e.element as T)) as ((e: unknown) => boolean)
			)
		),
		twistieAdditionalCssClass: typeof options.twistieAdditionalCssClass === 'undefined' ? undefined : (
			((e: IAsyncDataTreeNode<TInput, T>) => (options.twistieAdditionalCssClass as ((e: T) => string | undefined))(e.element as T)) as ((e: unknown) => string | undefined)
		),
		defaultFindVisibility: (e: IAsyncDataTreeNode<TInput, T>) => {
			if (e.hasChildren && e.stale) {
				return TreeVisibility.Visible;
			} else if (typeof options.defaultFindVisibility === 'number') {
				return options.defaultFindVisibility;
			} else if (typeof options.defaultFindVisibility === 'undefined') {
				return TreeVisibility.Recurse;
			} else {
				return (options.defaultFindVisibility as ((e: T) => TreeVisibility))(e.element as T);
			}
		},
		stickyScrollDelegate: options.stickyScrollDelegate as IStickyScrollDelegate<IAsyncDataTreeNode<TInput, T>, TFilterData> | undefined
	};
}
export interface IAsyncDataTreeOptionsUpdate<T> extends IAbstractTreeOptionsUpdate<T> { }
export interface IAsyncDataTreeUpdateChildrenOptions<T> extends IObjectTreeSetChildrenOptions<T> { }

export interface IAsyncDataTreeOptions<T, TFilterData = void> extends IAsyncDataTreeOptionsUpdate<T>, Pick<IAbstractTreeOptions<T, TFilterData>, Exclude<keyof IAbstractTreeOptions<T, TFilterData>, 'collapseByDefault'>> {
	readonly collapseByDefault?: { (e: T): boolean };
	readonly identityProvider?: IIdentityProvider<T>;
	readonly sorter?: ITreeSorter<T>;
	readonly autoExpandSingleChildren?: boolean;
	readonly findProvider?: IAsyncFindProvider<T>;
}

export interface IAsyncDataTreeViewState {
	readonly focus?: string[];
	readonly selection?: string[];
	readonly expanded?: string[];
	readonly scrollTop?: number;
}

interface IAsyncDataTreeViewStateContext<TInput, T> {
	readonly viewState: IAsyncDataTreeViewState;
	readonly selection: IAsyncDataTreeNode<TInput, T>[];
	readonly focus: IAsyncDataTreeNode<TInput, T>[];
}

function dfs<TInput, T>(node: IAsyncDataTreeNode<TInput, T>, fn: (node: IAsyncDataTreeNode<TInput, T>) => void): void {
	fn(node);
	node.children.forEach(child => dfs(child, fn));
}

export class AsyncDataTree<TInput, T, TFilterData = void> implements IDisposable {

	protected readonly tree: ObjectTree<IAsyncDataTreeNode<TInput, T>, TFilterData>;
	protected readonly root: IAsyncDataTreeNode<TInput, T>;
	private readonly nodes = new Map<null | T, IAsyncDataTreeNode<TInput, T>>();
	private readonly sorter?: ITreeSorter<T>;
	private readonly findController?: AsyncFindController<TInput, T, TFilterData>;
	private readonly getDefaultCollapseState: { (e: T): undefined | ObjectTreeElementCollapseState.PreserveOrCollapsed | ObjectTreeElementCollapseState.PreserveOrExpanded };

	private readonly subTreeRefreshPromises = new Map<IAsyncDataTreeNode<TInput, T>, CancelablePromise<void>>();
	private readonly refreshPromises = new Map<IAsyncDataTreeNode<TInput, T>, CancelablePromise<Iterable<T>>>();

	protected readonly identityProvider?: IIdentityProvider<T>;
	private readonly autoExpandSingleChildren: boolean;

	private readonly _onDidRender = new Emitter<void>();
	protected readonly _onDidChangeNodeSlowState = new Emitter<IAsyncDataTreeNode<TInput, T>>();

	protected readonly nodeMapper: AsyncDataTreeNodeMapper<TInput, T, TFilterData> = new WeakMapper(node => new AsyncDataTreeNodeWrapper(node));

	protected readonly disposables = new DisposableStore();

	get onDidScroll(): Event<ScrollEvent> { return this.tree.onDidScroll; }

	get onDidChangeFocus(): Event<ITreeEvent<T>> { return Event.map(this.tree.onDidChangeFocus, asTreeEvent); }
	get onDidChangeSelection(): Event<ITreeEvent<T>> { return Event.map(this.tree.onDidChangeSelection, asTreeEvent); }

	get onKeyDown(): Event<KeyboardEvent> { return this.tree.onKeyDown; }
	get onMouseClick(): Event<ITreeMouseEvent<T>> { return Event.map(this.tree.onMouseClick, asTreeMouseEvent); }
	get onMouseDblClick(): Event<ITreeMouseEvent<T>> { return Event.map(this.tree.onMouseDblClick, asTreeMouseEvent); }
	get onContextMenu(): Event<ITreeContextMenuEvent<T>> { return Event.map(this.tree.onContextMenu, asTreeContextMenuEvent); }
	get onTap(): Event<ITreeMouseEvent<T>> { return Event.map(this.tree.onTap, asTreeMouseEvent); }
	get onPointer(): Event<ITreeMouseEvent<T>> { return Event.map(this.tree.onPointer, asTreeMouseEvent); }
	get onDidFocus(): Event<void> { return this.tree.onDidFocus; }
	get onDidBlur(): Event<void> { return this.tree.onDidBlur; }

	/**
	 * To be used internally only!
	 * @deprecated
	 */
	get onDidChangeModel(): Event<void> { return this.tree.onDidChangeModel; }
	get onDidChangeCollapseState(): Event<ICollapseStateChangeEvent<IAsyncDataTreeNode<TInput, T> | null, TFilterData>> { return this.tree.onDidChangeCollapseState; }

	get onDidUpdateOptions(): Event<IAsyncDataTreeOptionsUpdate<IAsyncDataTreeNode<TInput, T>>> { return this.tree.onDidUpdateOptions; }

	private focusNavigationFilter: ((node: ITreeNode<IAsyncDataTreeNode<TInput, T> | null, TFilterData>) => boolean) | undefined;

	readonly onDidChangeFindOpenState: Event<boolean>;
	get onDidChangeStickyScrollFocused(): Event<boolean> { return this.tree.onDidChangeStickyScrollFocused; }

	get findMode(): TreeFindMode { return this.findController ? this.findController.mode : this.tree.findMode; }
	set findMode(mode: TreeFindMode) { this.findController ? this.findController.mode = mode : this.tree.findMode = mode; }
	readonly onDidChangeFindMode: Event<TreeFindMode>;

	get findMatchType(): TreeFindMatchType { return this.findController ? this.findController.matchType : this.tree.findMatchType; }
	set findMatchType(matchType: TreeFindMatchType) { this.findController ? this.findController.matchType = matchType : this.tree.findMatchType = matchType; }
	readonly onDidChangeFindMatchType: Event<TreeFindMatchType>;

	get expandOnlyOnTwistieClick(): boolean | ((e: T) => boolean) {
		if (typeof this.tree.expandOnlyOnTwistieClick === 'boolean') {
			return this.tree.expandOnlyOnTwistieClick;
		}

		const fn = this.tree.expandOnlyOnTwistieClick;
		return element => fn(this.nodes.get((element === this.root.element ? null : element) as T) || null);
	}

	get onDidDispose(): Event<void> { return this.tree.onDidDispose; }

	constructor(
		protected user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ITreeRenderer<T, TFilterData, unknown>[],
		private dataSource: IAsyncDataSource<TInput, T>,
		options: IAsyncDataTreeOptions<T, TFilterData> = {}
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options})`);
		this.identityProvider = options.identityProvider;
		this.autoExpandSingleChildren = typeof options.autoExpandSingleChildren === 'undefined' ? false : options.autoExpandSingleChildren;
		this.sorter = options.sorter;
		this.getDefaultCollapseState = e => options.collapseByDefault ? (options.collapseByDefault(e) ? ObjectTreeElementCollapseState.PreserveOrCollapsed : ObjectTreeElementCollapseState.PreserveOrExpanded) : undefined;
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options}): this.identityProvider → ${this.identityProvider}`);

		let asyncFindEnabled = false;
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options}): asyncFindEnabled → ${asyncFindEnabled}`);
		let findFilter: AsyncFindFilter<T> | undefined;
		if (options.findProvider && (options.findWidgetEnabled ?? true) && options.keyboardNavigationLabelProvider && options.contextViewProvider) {
			consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options}): this.sorter → ${this.sorter}`);
			asyncFindEnabled = true;
			findFilter = new AsyncFindFilter<T>(options.findProvider, options.keyboardNavigationLabelProvider, options.filter as ITreeFilter<T, FuzzyScore>);
		}

		this.tree = this.createTree(user, container, delegate, renderers, { ...options, findWidgetEnabled: !asyncFindEnabled, filter: findFilter as ITreeFilter<T, TFilterData> ?? options.filter });

		this.root = createAsyncDataTreeNode({
			element: undefined!,
			parent: null,
			hasChildren: true,
			defaultCollapseState: undefined
		});

		if (this.identityProvider) {
			this.root = {
				...this.root,
				id: null
			};
		}

		consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options}): this.root → ${this.root}`);
		this.nodes.set(null, this.root);

		this.tree.onDidChangeCollapseState(this._onDidChangeCollapseState, this, this.disposables);

		if (asyncFindEnabled) {
			const findOptions: IFindControllerOptions = {
				styles: options.findWidgetStyles,
				showNotFoundMessage: options.showNotFoundMessage,
				defaultFindMatchType: options.defaultFindMatchType,
				defaultFindMode: options.defaultFindMode,
			};
			this.findController = this.disposables.add(new AsyncFindController(this.tree, options.findProvider!, findFilter!, this.tree.options.contextViewProvider!, findOptions));

			this.focusNavigationFilter = node => this.findController!.shouldFocusWhenNavigating(node);
			this.onDidChangeFindOpenState = this.findController.onDidChangeOpenState;
			this.onDidChangeFindMode = this.findController.onDidChangeMode;
			this.onDidChangeFindMatchType = this.findController.onDidChangeMatchType;
		} else {
			this.onDidChangeFindOpenState = this.tree.onDidChangeFindOpenState;
			consoleObservableLogger.debug(`constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options}): this.onDidChangeFindMode → ${this.onDidChangeFindMode}`);
			this.onDidChangeFindMode = this.tree.onDidChangeFindMode;
			this.onDidChangeFindMatchType = this.tree.onDidChangeFindMatchType;
			consoleObservableLogger.debug(`<<< Exiting constructor(user=${user},container=${container},delegate=${delegate},renderers=${renderers},dataSource=${dataSource},options=${options})`);
		}
	}

	protected createTree(
		user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ITreeRenderer<T, TFilterData, unknown>[],
		options: IAsyncDataTreeOptions<T, TFilterData>
	): ObjectTree<IAsyncDataTreeNode<TInput, T>, TFilterData> {
		consoleObservableLogger.debug(`>>> Entering createTree(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options})`);
		const objectTreeDelegate = new ComposedTreeDelegate<TInput | T, IAsyncDataTreeNode<TInput, T>>(delegate);
		const objectTreeRenderers = renderers.map(r => new AsyncDataTreeRenderer(r, this.nodeMapper, this._onDidChangeNodeSlowState.event));
		const objectTreeOptions = asObjectTreeOptions<TInput, T, TFilterData>(options) || {};

		consoleObservableLogger.debug(`<<< Exiting createTree(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options})`);
		return new ObjectTree(user, container, objectTreeDelegate, objectTreeRenderers, objectTreeOptions);
	}

	updateOptions(optionsUpdate: IAsyncDataTreeOptionsUpdate<IAsyncDataTreeNode<TInput, T> | null> = {}): void {
		if (this.findController) {
			consoleObservableLogger.debug(`>>> Entering updateOptions(optionsUpdate=${optionsUpdate})`);
			if (optionsUpdate.defaultFindMode !== undefined) {
				this.findController.mode = optionsUpdate.defaultFindMode;
			}

			if (optionsUpdate.defaultFindMatchType !== undefined) {
				this.findController.matchType = optionsUpdate.defaultFindMatchType;
			consoleObservableLogger.debug(`<<< Exiting updateOptions(optionsUpdate=${optionsUpdate})`);
			}
		}

		this.tree.updateOptions(optionsUpdate);
	}

	get options(): IAsyncDataTreeOptions<T, TFilterData> {
		return this.tree.options as IAsyncDataTreeOptions<T, TFilterData>;
	}

	// Widget

	getHTMLElement(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getHTMLElement()');
		consoleObservableLogger.debug('<<< Exiting getHTMLElement()');
		return this.tree.getHTMLElement();
	}

	get contentHeight(): number {
		return this.tree.contentHeight;
	}

	get contentWidth(): number {
		return this.tree.contentWidth;
	}

	get onDidChangeContentHeight(): Event<number> {
		return this.tree.onDidChangeContentHeight;
	}

	get onDidChangeContentWidth(): Event<number> {
		return this.tree.onDidChangeContentWidth;
	}

	get scrollTop(): number {
		consoleObservableLogger.debug(`>>> Entering scrollTop(scrollTop=${scrollTop})`);
		consoleObservableLogger.debug(`<<< Exiting scrollTop(scrollTop=${scrollTop})`);
		return this.tree.scrollTop;
	}

	set scrollTop(scrollTop: number) {
		this.tree.scrollTop = scrollTop;
	}

	get scrollLeft(): number {
		consoleObservableLogger.debug(`>>> Entering scrollLeft(scrollLeft=${scrollLeft})`);
		consoleObservableLogger.debug(`<<< Exiting scrollLeft(scrollLeft=${scrollLeft})`);
		return this.tree.scrollLeft;
	}

	set scrollLeft(scrollLeft: number) {
		this.tree.scrollLeft = scrollLeft;
	}

	get scrollHeight(): number {
		return this.tree.scrollHeight;
	}

	get renderHeight(): number {
		return this.tree.renderHeight;
	}

	get lastVisibleElement(): T {
		return this.tree.lastVisibleElement!.element as T;
	}

	get ariaLabel(): string {
		consoleObservableLogger.debug(`>>> Entering ariaLabel(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting ariaLabel(value=${value})`);
		return this.tree.ariaLabel;
	}

	set ariaLabel(value: string) {
		this.tree.ariaLabel = value;
	}

	domFocus(): void {
		consoleObservableLogger.debug('>>> Entering domFocus()');
		this.tree.domFocus();
		consoleObservableLogger.debug('<<< Exiting domFocus()');
	}

	isDOMFocused(): boolean {
		consoleObservableLogger.debug('>>> Entering isDOMFocused()');
		consoleObservableLogger.debug('<<< Exiting isDOMFocused()');
		return this.tree.isDOMFocused();
	}

	navigate(start?: T) {
		consoleObservableLogger.debug(`>>> Entering navigate(start=${start})`);
		let startNode;
		if (start) {
			startNode = this.getDataNode(start);
		}
		consoleObservableLogger.debug(`navigate(start=${start}): startNode → ${startNode}`);
		consoleObservableLogger.debug(`<<< Exiting navigate(start=${start})`);
		return new AsyncDataTreeNavigator(this.tree.navigate(startNode));
	}

	layout(height?: number, width?: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(height=${height},width=${width})`);
		this.tree.layout(height, width);
		consoleObservableLogger.debug(`<<< Exiting layout(height=${height},width=${width})`);
	}

	style(styles: IListStyles): void {
		consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
		this.tree.style(styles);
		consoleObservableLogger.debug(`<<< Exiting style(styles=${styles})`);
	}

	// Model

	getInput(): TInput | undefined {
		consoleObservableLogger.debug('>>> Entering getInput()');
		consoleObservableLogger.debug('<<< Exiting getInput()');
		return this.root.element as TInput;
	}

	async setInput(input: TInput, viewState?: IAsyncDataTreeViewState): Promise<void> {
		this.cancelAllRefreshPromises();

		this.root.element = input!;

		const viewStateContext: IAsyncDataTreeViewStateContext<TInput, T> | undefined = viewState && { viewState, focus: [], selection: [] };

		await this._updateChildren(input, true, false, viewStateContext);

		if (viewStateContext) {
			this.tree.setFocus(viewStateContext.focus);
			this.tree.setSelection(viewStateContext.selection);
		}

		if (viewState && typeof viewState.scrollTop === 'number') {
			this.scrollTop = viewState.scrollTop;
		}
	}

	async updateChildren(element: TInput | T = this.root.element, recursive = true, rerender = false, options?: IAsyncDataTreeUpdateChildrenOptions<T>): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateChildren(element=${element},recursive=${recursive},rerender=${rerender},options=${options})`);
		await this._updateChildren(element, recursive, rerender, undefined, options);
		consoleObservableLogger.debug(`<<< Exiting updateChildren(element=${element},recursive=${recursive},rerender=${rerender},options=${options})`);
	}

	cancelAllRefreshPromises(includeSubTrees: boolean = false): void {
		this.refreshPromises.forEach(promise => promise.cancel());
		this.refreshPromises.clear();

		if (includeSubTrees) {
			consoleObservableLogger.debug(`>>> Entering cancelAllRefreshPromises(includeSubTrees=${includeSubTrees})`);
			this.subTreeRefreshPromises.forEach(promise => promise.cancel());
			this.subTreeRefreshPromises.clear();
			consoleObservableLogger.debug(`<<< Exiting cancelAllRefreshPromises(includeSubTrees=${includeSubTrees})`);
		}
	}

	private async _updateChildren(element: TInput | T = this.root.element, recursive = true, rerender = false, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>, options?: IAsyncDataTreeUpdateChildrenOptions<T>): Promise<void> {
		if (typeof this.root.element === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering _updateChildren(element=${element},recursive=${recursive},rerender=${rerender},viewStateContext=${viewStateContext},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting _updateChildren(element=${element},recursive=${recursive},rerender=${rerender},viewStateContext=${viewStateContext},options=${options})`);
			consoleObservableLogger.error(`Exception in _updateChildren(element=${element},recursive=${recursive},rerender=${rerender},viewStateContext=${viewStateContext},options=${options}): (no error binding)`);
			throw new TreeError(this.user, 'Tree input not set');
		}

		if (this.root.refreshPromise) {
			await this.root.refreshPromise;
			await Event.toPromise(this._onDidRender.event);
		}

		const node = this.getDataNode(element);
		consoleObservableLogger.debug(`_updateChildren(element=${element},recursive=${recursive},rerender=${rerender},viewStateContext=${viewStateContext},options=${options}): node → ${node}`);
		await this.refreshAndRenderNode(node, recursive, viewStateContext, options);

		if (rerender) {
			try {
				this.tree.rerender(node);
			} catch {
				// missing nodes are fine, this could've resulted from
				// parallel refresh calls, removing `node` altogether
			}
		}
	}

	resort(element: TInput | T = this.root.element, recursive = true): void {
		consoleObservableLogger.debug(`>>> Entering resort(element=${element},recursive=${recursive})`);
		this.tree.resort(this.getDataNode(element), recursive);
		consoleObservableLogger.debug(`<<< Exiting resort(element=${element},recursive=${recursive})`);
	}

	hasNode(element: TInput | T): boolean {
		if (element === this.root.element) {
			consoleObservableLogger.debug(`>>> Entering hasNode(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting hasNode(element=${element})`);
			return true;
		}

		const node = this.nodes.get(element as T);
		consoleObservableLogger.debug(`hasNode(element=${element}): node → ${node}`);

		if (!node) {
			return false;
		}

		return this.tree.hasElement(node);
	}

	// View

	rerender(element?: T): void {
		if (element === undefined || element === this.root.element) {
			consoleObservableLogger.debug(`>>> Entering rerender(element=${element})`);
			this.tree.rerender();
			return;
		}

		const node = this.getDataNode(element);
		this.tree.rerender(node);
		consoleObservableLogger.debug(`rerender(element=${element}): node → ${node}`);
	}

	updateElementHeight(element: T, height: number | undefined): void {
		consoleObservableLogger.debug(`>>> Entering updateElementHeight(element=${element},height=${height})`);
		const node = this.getDataNode(element);
		consoleObservableLogger.debug(`updateElementHeight(element=${element},height=${height}): node → ${node}`);
		this.tree.updateElementHeight(node, height);
		consoleObservableLogger.debug(`<<< Exiting updateElementHeight(element=${element},height=${height})`);
	}

	updateWidth(element: T): void {
		consoleObservableLogger.debug(`>>> Entering updateWidth(element=${element})`);
		const node = this.getDataNode(element);
		consoleObservableLogger.debug(`updateWidth(element=${element}): node → ${node}`);
		this.tree.updateWidth(node);
		consoleObservableLogger.debug(`<<< Exiting updateWidth(element=${element})`);
	}

	// Tree

	getNode(element: TInput | T = this.root.element): ITreeNode<TInput | T, TFilterData> {
		consoleObservableLogger.debug(`>>> Entering getNode(element=${element})`);
		const dataNode = this.getDataNode(element);
		const node = this.tree.getNode(dataNode === this.root ? null : dataNode);
		consoleObservableLogger.debug(`getNode(element=${element}): dataNode → ${dataNode}`);
		return this.nodeMapper.map(node);
	}

	collapse(element: T, recursive: boolean = false): boolean {
		consoleObservableLogger.debug(`>>> Entering collapse(element=${element},recursive=${recursive})`);
		const node = this.getDataNode(element);
		consoleObservableLogger.debug(`collapse(element=${element},recursive=${recursive}): node → ${node}`);
		consoleObservableLogger.debug(`<<< Exiting collapse(element=${element},recursive=${recursive})`);
		return this.tree.collapse(node === this.root ? null : node, recursive);
	}

	async expand(element: T, recursive: boolean = false): Promise<boolean> {
		if (typeof this.root.element === 'undefined') {
			consoleObservableLogger.debug(`>>> Entering expand(element=${element},recursive=${recursive})`);
			consoleObservableLogger.debug(`<<< Exiting expand(element=${element},recursive=${recursive})`);
			throw new TreeError(this.user, 'Tree input not set');
		}

		if (this.root.refreshPromise) {
			await this.root.refreshPromise;
			await Event.toPromise(this._onDidRender.event);
		}

		const node = this.getDataNode(element);
		consoleObservableLogger.debug(`expand(element=${element},recursive=${recursive}): node → ${node}`);

		if (this.tree.hasElement(node) && !this.tree.isCollapsible(node)) {
			return false;
		}

		if (node.refreshPromise) {
			await node.refreshPromise;
			await Event.toPromise(this._onDidRender.event);
		}

		if (node !== this.root && !node.refreshPromise && !this.tree.isCollapsed(node)) {
			return false;
		}

		const result = this.tree.expand(node === this.root ? null : node, recursive);
		consoleObservableLogger.debug(`expand(element=${element},recursive=${recursive}): result → ${result}`);

		if (node.refreshPromise) {
			await node.refreshPromise;
			await Event.toPromise(this._onDidRender.event);
		}

		return result;
	}

	toggleCollapsed(element: T, recursive: boolean = false): boolean {
		consoleObservableLogger.debug(`>>> Entering toggleCollapsed(element=${element},recursive=${recursive})`);
		consoleObservableLogger.debug(`<<< Exiting toggleCollapsed(element=${element},recursive=${recursive})`);
		return this.tree.toggleCollapsed(this.getDataNode(element), recursive);
	}

	expandAll(): void {
		consoleObservableLogger.debug('>>> Entering expandAll()');
		this.tree.expandAll();
		consoleObservableLogger.debug('<<< Exiting expandAll()');
	}

	async expandTo(element: T): Promise<void> {
		if (!this.dataSource.getParent) {
			consoleObservableLogger.debug(`>>> Entering expandTo(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting expandTo(element=${element})`);
			throw new Error('Can\'t expand to element without getParent method');
		}

		const elements: T[] = [];
		while (!this.hasNode(element)) {
			element = this.dataSource.getParent(element) as T;

			consoleObservableLogger.debug(`expandTo(element=${element}): element → ${element}`);
			if (element !== this.root.element) {
				elements.push(element);
			}
		}

		for (const element of Iterable.reverse(elements)) {
			await this.expand(element);
		}

		this.tree.expandTo(this.getDataNode(element));
	}

	collapseAll(): void {
		consoleObservableLogger.debug('>>> Entering collapseAll()');
		this.tree.collapseAll();
		consoleObservableLogger.debug('<<< Exiting collapseAll()');
	}

	isCollapsible(element: T): boolean {
		consoleObservableLogger.debug(`>>> Entering isCollapsible(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting isCollapsible(element=${element})`);
		return this.tree.isCollapsible(this.getDataNode(element));
	}

	isCollapsed(element: TInput | T): boolean {
		consoleObservableLogger.debug(`>>> Entering isCollapsed(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting isCollapsed(element=${element})`);
		return this.tree.isCollapsed(this.getDataNode(element));
	}

	triggerTypeNavigation(): void {
		consoleObservableLogger.debug('>>> Entering triggerTypeNavigation()');
		this.tree.triggerTypeNavigation();
		consoleObservableLogger.debug('<<< Exiting triggerTypeNavigation()');
	}

	openFind(): void {
		if (this.findController) {
			consoleObservableLogger.debug('>>> Entering openFind()');
			consoleObservableLogger.debug('<<< Exiting openFind()');
			this.findController.open();
		} else {
			this.tree.openFind();
		}
	}

	closeFind(): void {
		if (this.findController) {
			consoleObservableLogger.debug('>>> Entering closeFind()');
			consoleObservableLogger.debug('<<< Exiting closeFind()');
			this.findController.close();
		} else {
			this.tree.closeFind();
		}
	}

	refilter(): void {
		consoleObservableLogger.debug('>>> Entering refilter()');
		this.tree.refilter();
		consoleObservableLogger.debug('<<< Exiting refilter()');
	}

	setAnchor(element: T | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setAnchor(element=${element})`);
		this.tree.setAnchor(typeof element === 'undefined' ? undefined : this.getDataNode(element));
		consoleObservableLogger.debug(`<<< Exiting setAnchor(element=${element})`);
	}

	getAnchor(): T | undefined {
		consoleObservableLogger.debug('>>> Entering getAnchor()');
		const node = this.tree.getAnchor();
		consoleObservableLogger.debug(`getAnchor(): node → ${node}`);
		consoleObservableLogger.debug('<<< Exiting getAnchor()');
		return node?.element as T;
	}

	setSelection(elements: T[], browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering setSelection(elements=${elements},browserEvent=${browserEvent})`);
		const nodes = elements.map(e => this.getDataNode(e));
		consoleObservableLogger.debug(`setSelection(elements=${elements},browserEvent=${browserEvent}): nodes → ${nodes}`);
		this.tree.setSelection(nodes, browserEvent);
		consoleObservableLogger.debug(`<<< Exiting setSelection(elements=${elements},browserEvent=${browserEvent})`);
	}

	getSelection(): T[] {
		consoleObservableLogger.debug('>>> Entering getSelection()');
		const nodes = this.tree.getSelection();
		consoleObservableLogger.debug(`getSelection(): nodes → ${nodes}`);
		return nodes.map(n => n!.element as T);
	}

	setFocus(elements: T[], browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering setFocus(elements=${elements},browserEvent=${browserEvent})`);
		const nodes = elements.map(e => this.getDataNode(e));
		consoleObservableLogger.debug(`setFocus(elements=${elements},browserEvent=${browserEvent}): nodes → ${nodes}`);
		this.tree.setFocus(nodes, browserEvent);
		consoleObservableLogger.debug(`<<< Exiting setFocus(elements=${elements},browserEvent=${browserEvent})`);
	}

	focusNext(n = 1, loop = false, browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusNext(n=${n},loop=${loop},browserEvent=${browserEvent})`);
		this.tree.focusNext(n, loop, browserEvent, this.focusNavigationFilter);
		consoleObservableLogger.debug(`<<< Exiting focusNext(n=${n},loop=${loop},browserEvent=${browserEvent})`);
	}

	focusPrevious(n = 1, loop = false, browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusPrevious(n=${n},loop=${loop},browserEvent=${browserEvent})`);
		this.tree.focusPrevious(n, loop, browserEvent, this.focusNavigationFilter);
		consoleObservableLogger.debug(`<<< Exiting focusPrevious(n=${n},loop=${loop},browserEvent=${browserEvent})`);
	}

	focusNextPage(browserEvent?: UIEvent): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusNextPage(browserEvent=${browserEvent})`);
		consoleObservableLogger.debug(`<<< Exiting focusNextPage(browserEvent=${browserEvent})`);
		return this.tree.focusNextPage(browserEvent, this.focusNavigationFilter);
	}

	focusPreviousPage(browserEvent?: UIEvent): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusPreviousPage(browserEvent=${browserEvent})`);
		consoleObservableLogger.debug(`<<< Exiting focusPreviousPage(browserEvent=${browserEvent})`);
		return this.tree.focusPreviousPage(browserEvent, this.focusNavigationFilter);
	}

	focusLast(browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusLast(browserEvent=${browserEvent})`);
		this.tree.focusLast(browserEvent, this.focusNavigationFilter);
		consoleObservableLogger.debug(`<<< Exiting focusLast(browserEvent=${browserEvent})`);
	}

	focusFirst(browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusFirst(browserEvent=${browserEvent})`);
		this.tree.focusFirst(browserEvent, this.focusNavigationFilter);
		consoleObservableLogger.debug(`<<< Exiting focusFirst(browserEvent=${browserEvent})`);
	}

	getFocus(): T[] {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		const nodes = this.tree.getFocus();
		consoleObservableLogger.debug(`getFocus(): nodes → ${nodes}`);
		return nodes.map(n => n!.element as T);
	}

	getStickyScrollFocus(): T[] {
		consoleObservableLogger.debug('>>> Entering getStickyScrollFocus()');
		const nodes = this.tree.getStickyScrollFocus();
		consoleObservableLogger.debug(`getStickyScrollFocus(): nodes → ${nodes}`);
		return nodes.map(n => n!.element as T);
	}

	getFocusedPart(): AbstractTreePart {
		consoleObservableLogger.debug('>>> Entering getFocusedPart()');
		consoleObservableLogger.debug('<<< Exiting getFocusedPart()');
		return this.tree.getFocusedPart();
	}

	reveal(element: T, relativeTop?: number): void {
		consoleObservableLogger.debug(`>>> Entering reveal(element=${element},relativeTop=${relativeTop})`);
		this.tree.reveal(this.getDataNode(element), relativeTop);
		consoleObservableLogger.debug(`<<< Exiting reveal(element=${element},relativeTop=${relativeTop})`);
	}

	getRelativeTop(element: T): number | null {
		consoleObservableLogger.debug(`>>> Entering getRelativeTop(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getRelativeTop(element=${element})`);
		return this.tree.getRelativeTop(this.getDataNode(element));
	}

	// Tree navigation

	getParentElement(element: T): TInput | T {
		consoleObservableLogger.debug(`>>> Entering getParentElement(element=${element})`);
		const node = this.tree.getParentElement(this.getDataNode(element));
		consoleObservableLogger.debug(`getParentElement(element=${element}): node → ${node}`);
		consoleObservableLogger.debug(`<<< Exiting getParentElement(element=${element})`);
		return (node && node.element)!;
	}

	getFirstElementChild(element: TInput | T = this.root.element): TInput | T | undefined {
		consoleObservableLogger.debug(`>>> Entering getFirstElementChild(element=${element})`);
		const dataNode = this.getDataNode(element);
		consoleObservableLogger.debug(`getFirstElementChild(element=${element}): dataNode → ${dataNode}`);
		const node = this.tree.getFirstElementChild(dataNode === this.root ? null : dataNode);
		consoleObservableLogger.debug(`getFirstElementChild(element=${element}): node → ${node}`);
		consoleObservableLogger.debug(`<<< Exiting getFirstElementChild(element=${element})`);
		return (node && node.element)!;
	}

	// Implementation

	protected getDataNode(element: TInput | T): IAsyncDataTreeNode<TInput, T> {
		const node: IAsyncDataTreeNode<TInput, T> | undefined = this.nodes.get((element === this.root.element ? null : element) as T);

		if (!node) {
			consoleObservableLogger.debug(`>>> Entering getDataNode(element=${element})`);
			const nodeIdentity = this.identityProvider?.getId(element as T).toString();
			consoleObservableLogger.debug(`<<< Exiting getDataNode(element=${element})`);
			consoleObservableLogger.debug(`getDataNode(element=${element}): nodeIdentity → ${nodeIdentity}`);
			throw new TreeError(this.user, `Data tree node not found${nodeIdentity ? `: ${nodeIdentity}` : ''}`);
		}

		return node;
	}

	private async refreshAndRenderNode(node: IAsyncDataTreeNode<TInput, T>, recursive: boolean, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>, options?: IAsyncDataTreeUpdateChildrenOptions<T>): Promise<void> {
		if (this.disposables.isDisposed) {
			consoleObservableLogger.debug(`>>> Entering refreshAndRenderNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting refreshAndRenderNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext},options=${options})`);
			return; // tree disposed during refresh, again (#228211)
		}
		await this.refreshNode(node, recursive, viewStateContext);
		if (this.disposables.isDisposed) {
			return; // tree disposed during refresh (#199264)
		}
		this.render(node, viewStateContext, options);
	}

	private async refreshNode(node: IAsyncDataTreeNode<TInput, T>, recursive: boolean, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>): Promise<void> {
		let result: Promise<void> | undefined;

		this.subTreeRefreshPromises.forEach((refreshPromise, refreshNode) => {
			consoleObservableLogger.debug(`>>> Entering refreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext})`);
			if (!result && intersects(refreshNode, node)) {
				result = refreshPromise.then(() => this.refreshNode(node, recursive, viewStateContext));
			consoleObservableLogger.debug(`<<< Exiting refreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext})`);
			}
		});

		if (result) {
			return result;
		}

		if (node !== this.root) {
			const treeNode = this.tree.getNode(node);
			consoleObservableLogger.debug(`refreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): treeNode → ${treeNode}`);

			if (treeNode.collapsed) {
				node.hasChildren = !!this.dataSource.hasChildren(node.element);
				node.stale = true;
				consoleObservableLogger.debug(`refreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): node.stale → ${node.stale}`);
				this.setChildren(node, [], recursive, viewStateContext);
				return;
			}
		}
		return this.doRefreshSubTree(node, recursive, viewStateContext);
	}

	private async doRefreshSubTree(node: IAsyncDataTreeNode<TInput, T>, recursive: boolean, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>): Promise<void> {
		const cancelablePromise = createCancelablePromise(async () => {
			consoleObservableLogger.debug(`>>> Entering doRefreshSubTree(node=${node},recursive=${recursive},viewStateContext=${viewStateContext})`);
			const childrenToRefresh = await this.doRefreshNode(node, recursive, viewStateContext);
			node.stale = false;
			consoleObservableLogger.debug(`doRefreshSubTree(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): childrenToRefresh → ${childrenToRefresh}`);
			consoleObservableLogger.debug(`doRefreshSubTree(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): node.stale → ${node.stale}`);

			consoleObservableLogger.debug(`<<< Exiting doRefreshSubTree(node=${node},recursive=${recursive},viewStateContext=${viewStateContext})`);
			await Promises.settled(childrenToRefresh.map(child => this.doRefreshSubTree(child, recursive, viewStateContext)));
		});

		consoleObservableLogger.debug(`doRefreshSubTree(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): node.refreshPromise → ${node.refreshPromise}`);
		node.refreshPromise = cancelablePromise;
		this.subTreeRefreshPromises.set(node, cancelablePromise);

		cancelablePromise.finally(() => {
			node.refreshPromise = undefined;
			this.subTreeRefreshPromises.delete(node);
		});

		return cancelablePromise;
	}

	private async doRefreshNode(node: IAsyncDataTreeNode<TInput, T>, recursive: boolean, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>): Promise<IAsyncDataTreeNode<TInput, T>[]> {
		node.hasChildren = !!this.dataSource.hasChildren(node.element);

		let childrenPromise: Promise<Iterable<T>>;

		if (!node.hasChildren) {
			consoleObservableLogger.debug(`>>> Entering doRefreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext})`);
			consoleObservableLogger.error(`Exception in doRefreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting doRefreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext})`);
			childrenPromise = Promise.resolve(Iterable.empty());
		} else {
			const children = this.doGetChildren(node);
			if (isIterable(children)) {
				childrenPromise = Promise.resolve(children);
			} else {
				const slowTimeout = timeout(800);
				consoleObservableLogger.debug(`doRefreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): slowTimeout → ${slowTimeout}`);

				slowTimeout.then(() => {
					node.slow = true;
					consoleObservableLogger.debug(`doRefreshNode(node=${node},recursive=${recursive},viewStateContext=${viewStateContext}): node.slow → ${node.slow}`);
					this._onDidChangeNodeSlowState.fire(node);
				}, _ => null);

				childrenPromise = children.finally(() => slowTimeout.cancel());
			}
		}

		try {
			const children = await childrenPromise;
			return this.setChildren(node, children, recursive, viewStateContext);
		} catch (err) {
			if (node !== this.root && this.tree.hasElement(node)) {
				this.tree.collapse(node);
			}

			if (isCancellationError(err)) {
				return [];
			}

			throw err;
		} finally {
			if (node.slow) {
				node.slow = false;
				this._onDidChangeNodeSlowState.fire(node);
			}
		}
	}

	private doGetChildren(node: IAsyncDataTreeNode<TInput, T>): Promise<Iterable<T>> | Iterable<T> {
		let result = this.refreshPromises.get(node);

		if (result) {
			consoleObservableLogger.debug(`>>> Entering doGetChildren(node=${node})`);
			consoleObservableLogger.debug(`<<< Exiting doGetChildren(node=${node})`);
			return result;
		}
		const children = this.dataSource.getChildren(node.element);
		consoleObservableLogger.debug(`doGetChildren(node=${node}): children → ${children}`);
		if (isIterable(children)) {
			return this.processChildren(children);
		} else {
			result = createCancelablePromise(async () => this.processChildren(await children));
			this.refreshPromises.set(node, result);
			consoleObservableLogger.debug(`doGetChildren(node=${node}): result → ${result}`);
			return result.finally(() => { this.refreshPromises.delete(node); });
		}
	}

	private _onDidChangeCollapseState({ node, deep }: ICollapseStateChangeEvent<IAsyncDataTreeNode<TInput, T> | null, TFilterData>): void {
		if (node.element === null) {
			consoleObservableLogger.debug('>>> Entering _onDidChangeCollapseState()');
			consoleObservableLogger.error('Exception in _onDidChangeCollapseState():', (onUnexpectedError as Error).message, onUnexpectedError);
			consoleObservableLogger.debug('<<< Exiting _onDidChangeCollapseState()');
			return;
		}

		if (!node.collapsed && node.element.stale) {
			if (deep) {
				this.collapse(node.element.element as T);
			} else {
				this.refreshAndRenderNode(node.element, false)
					.catch(onUnexpectedError);
			}
		}
	}

	private setChildren(node: IAsyncDataTreeNode<TInput, T>, childrenElementsIterable: Iterable<T>, recursive: boolean, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>): IAsyncDataTreeNode<TInput, T>[] {
		const childrenElements = [...childrenElementsIterable];

		// perf: if the node was and still is a leaf, avoid all this hassle
		if (node.children.length === 0 && childrenElements.length === 0) {
			consoleObservableLogger.debug(`>>> Entering setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext})`);
			consoleObservableLogger.debug(`<<< Exiting setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext})`);
			return [];
		}

		const nodesToForget = new Map<T, IAsyncDataTreeNode<TInput, T>>();
		consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): nodesToForget → ${nodesToForget}`);
		const childrenTreeNodesById = new Map<string, { node: IAsyncDataTreeNode<TInput, T>; collapsed: boolean }>();
		consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): childrenTreeNodesById → ${childrenTreeNodesById}`);

		for (const child of node.children) {
			nodesToForget.set(child.element as T, child);

			if (this.identityProvider) {
				childrenTreeNodesById.set(child.id!, { node: child, collapsed: this.tree.hasElement(child) && this.tree.isCollapsed(child) });
			}
		}

		const childrenToRefresh: IAsyncDataTreeNode<TInput, T>[] = [];

		const children = childrenElements.map<IAsyncDataTreeNode<TInput, T>>(element => {
			const hasChildren = !!this.dataSource.hasChildren(element);

			if (!this.identityProvider) {
				consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): hasChildren → ${hasChildren}`);
				const asyncDataTreeNode = createAsyncDataTreeNode({ element, parent: node, hasChildren, defaultCollapseState: this.getDefaultCollapseState(element) });

				if (hasChildren && asyncDataTreeNode.defaultCollapseState === ObjectTreeElementCollapseState.PreserveOrExpanded) {
					childrenToRefresh.push(asyncDataTreeNode);
				}

				return asyncDataTreeNode;
			}

			const id = this.identityProvider.getId(element).toString();
			const result = childrenTreeNodesById.get(id);

			if (result) {
				consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): id → ${id}`);
				consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): result → ${result}`);
				const asyncDataTreeNode = result.node;

				nodesToForget.delete(asyncDataTreeNode.element as T);
				this.nodes.delete(asyncDataTreeNode.element as T);
				this.nodes.set(element, asyncDataTreeNode);

				asyncDataTreeNode.element = element;
				consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): asyncDataTreeNode.element → ${asyncDataTreeNode.element}`);
				consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): asyncDataTreeNode.hasChildren → ${asyncDataTreeNode.hasChildren}`);
				asyncDataTreeNode.hasChildren = hasChildren;

				if (recursive) {
					if (result.collapsed) {
						asyncDataTreeNode.children.forEach(node => dfs(node, node => this.nodes.delete(node.element as T)));
						asyncDataTreeNode.children.splice(0, asyncDataTreeNode.children.length);
						asyncDataTreeNode.stale = true;
					} else {
						childrenToRefresh.push(asyncDataTreeNode);
					}
				} else if (hasChildren && !result.collapsed) {
					childrenToRefresh.push(asyncDataTreeNode);
				}

				return asyncDataTreeNode;
			}

			const childAsyncDataTreeNode = createAsyncDataTreeNode({ element, parent: node, id, hasChildren, defaultCollapseState: this.getDefaultCollapseState(element) });

			if (viewStateContext && viewStateContext.viewState.focus && viewStateContext.viewState.focus.indexOf(id) > -1) {
				consoleObservableLogger.debug(`setChildren(node=${node},childrenElementsIterable=${childrenElementsIterable},recursive=${recursive},viewStateContext=${viewStateContext}): childAsyncDataTreeNode → ${childAsyncDataTreeNode}`);
				viewStateContext.focus.push(childAsyncDataTreeNode);
			}

			if (viewStateContext && viewStateContext.viewState.selection && viewStateContext.viewState.selection.indexOf(id) > -1) {
				viewStateContext.selection.push(childAsyncDataTreeNode);
			}

			if (viewStateContext && viewStateContext.viewState.expanded && viewStateContext.viewState.expanded.indexOf(id) > -1) {
				childrenToRefresh.push(childAsyncDataTreeNode);
			} else if (hasChildren && childAsyncDataTreeNode.defaultCollapseState === ObjectTreeElementCollapseState.PreserveOrExpanded) {
				childrenToRefresh.push(childAsyncDataTreeNode);
			}

			return childAsyncDataTreeNode;
		});

		for (const node of nodesToForget.values()) {
			dfs(node, node => this.nodes.delete(node.element as T));
		}

		for (const child of children) {
			this.nodes.set(child.element as T, child);
		}

		splice(node.children, 0, node.children.length, children);

		// TODO@joao this doesn't take filter into account
		if (node !== this.root && this.autoExpandSingleChildren && children.length === 1 && childrenToRefresh.length === 0) {
			children[0].forceExpanded = true;
			childrenToRefresh.push(children[0]);
		}

		return childrenToRefresh;
	}

	protected render(node: IAsyncDataTreeNode<TInput, T>, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>, options?: IAsyncDataTreeUpdateChildrenOptions<T>): void {
		const children = node.children.map(node => this.asTreeElement(node, viewStateContext));
		const objectTreeOptions: IObjectTreeSetChildrenOptions<IAsyncDataTreeNode<TInput, T>> | undefined = options && {
			...options,
			diffIdentityProvider: options.diffIdentityProvider && {
				getId(node: IAsyncDataTreeNode<TInput, T>): { toString(): string } {
					consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): children → ${children}`);
					return options.diffIdentityProvider!.getId(node.element as T);
				},
				getGroupId: options.diffIdentityProvider!.getGroupId ? (node: IAsyncDataTreeNode<TInput, T>): number | NotSelectableGroupIdType => {
					consoleObservableLogger.debug(`>>> Entering render(node=${node},viewStateContext=${viewStateContext},options=${options})`);
					return options.diffIdentityProvider!.getGroupId!(node.element as T);
				} : undefined
			}
		};

		this.tree.setChildren(node === this.root ? null : node, children, objectTreeOptions);

		if (node !== this.root) {
			this.tree.setCollapsible(node, node.hasChildren);
		}

		this._onDidRender.fire();
	}

	protected asTreeElement(node: IAsyncDataTreeNode<TInput, T>, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>): IObjectTreeElement<IAsyncDataTreeNode<TInput, T>> {
		if (node.stale) {
			consoleObservableLogger.debug(`>>> Entering asTreeElement(node=${node},viewStateContext=${viewStateContext})`);
			return {
				element: node,
				collapsible: node.hasChildren,
				collapsed: true
			};
		}

		let collapsed: boolean | ObjectTreeElementCollapseState.PreserveOrCollapsed | ObjectTreeElementCollapseState.PreserveOrExpanded | undefined;

		if (viewStateContext && viewStateContext.viewState.expanded && node.id && viewStateContext.viewState.expanded.indexOf(node.id) > -1) {
			collapsed = false;
		} else if (node.forceExpanded) {
			collapsed = false;
			node.forceExpanded = false;
		} else {
			consoleObservableLogger.debug(`asTreeElement(node=${node},viewStateContext=${viewStateContext}): node.forceExpanded → ${node.forceExpanded}`);
			collapsed = node.defaultCollapseState;
		}

		return {
			element: node,
			children: node.hasChildren ? Iterable.map(node.children, child => this.asTreeElement(child, viewStateContext)) : [],
			collapsible: node.hasChildren,
			collapsed
		};
	}

	protected processChildren(children: Iterable<T>): Iterable<T> {
		if (this.sorter) {
			consoleObservableLogger.debug(`>>> Entering processChildren(children=${children})`);
			consoleObservableLogger.debug(`<<< Exiting processChildren(children=${children})`);
			children = [...children].sort(this.sorter.compare.bind(this.sorter));
		}

		consoleObservableLogger.debug(`processChildren(children=${children}): children → ${children}`);
		return children;
	}

	// view state

	getViewState(): IAsyncDataTreeViewState {
		if (!this.identityProvider) {
			consoleObservableLogger.debug('>>> Entering getViewState()');
			consoleObservableLogger.debug('<<< Exiting getViewState()');
			throw new TreeError(this.user, 'Can\'t get tree view state without an identity provider');
		}

		const getId = (element: T) => this.identityProvider!.getId(element).toString();
		const focus = this.getFocus().map(getId);
		const selection = this.getSelection().map(getId);

		const expanded: string[] = [];
		const root = this.tree.getNode();
		const stack = [root];

		while (stack.length > 0) {
			const node = stack.pop()!;

			if (node !== root && node.collapsible && !node.collapsed) {
				expanded.push(getId(node.element!.element as T));
			}

			insertInto(stack, stack.length, node.children);
		}

		consoleObservableLogger.debug(`getViewState(): focus → ${focus}`);
		consoleObservableLogger.debug(`getViewState(): selection → ${selection}`);
		consoleObservableLogger.warn(`getViewState(): root → ${root}`);
		return { focus, selection, expanded, scrollTop: this.scrollTop };
	}

	dispose(): void {
		this._onDidRender.dispose();
		this._onDidChangeNodeSlowState.dispose();
		this.disposables.dispose();
		this.tree.dispose();
	}
}

type CompressibleAsyncDataTreeNodeMapper<TInput, T, TFilterData> = WeakMapper<ITreeNode<ICompressedTreeNode<IAsyncDataTreeNode<TInput, T>>, TFilterData>, ITreeNode<ICompressedTreeNode<TInput | T>, TFilterData>>;

class CompressibleAsyncDataTreeNodeWrapper<TInput, T, TFilterData> implements ITreeNode<ICompressedTreeNode<TInput | T>, TFilterData> {

	get element(): ICompressedTreeNode<TInput | T> {
		return {
			elements: this.node.element.elements.map(e => e.element),
			incompressible: this.node.element.incompressible
		};
	}

	get children(): ITreeNode<ICompressedTreeNode<TInput | T>, TFilterData>[] { return this.node.children.map(node => new CompressibleAsyncDataTreeNodeWrapper(node)); }
	get depth(): number { return this.node.depth; }
	get visibleChildrenCount(): number { return this.node.visibleChildrenCount; }
	get visibleChildIndex(): number { return this.node.visibleChildIndex; }
	get collapsible(): boolean { return this.node.collapsible; }
	get collapsed(): boolean { return this.node.collapsed; }
	get visible(): boolean { return this.node.visible; }
	get filterData(): TFilterData | undefined { return this.node.filterData; }

	constructor(private node: ITreeNode<ICompressedTreeNode<IAsyncDataTreeNode<TInput, T>>, TFilterData>) { }
}

class CompressibleAsyncDataTreeRenderer<TInput, T, TFilterData, TTemplateData> implements ICompressibleTreeRenderer<IAsyncDataTreeNode<TInput, T>, TFilterData, IDataTreeListTemplateData<TTemplateData>> {

	readonly templateId: string;
	private renderedNodes = new Map<IAsyncDataTreeNode<TInput, T>, IDataTreeListTemplateData<TTemplateData>>();
	private disposables: IDisposable[] = [];

	constructor(
		protected renderer: ICompressibleTreeRenderer<T, TFilterData, TTemplateData>,
		protected nodeMapper: AsyncDataTreeNodeMapper<TInput, T, TFilterData>,
		private compressibleNodeMapperProvider: () => CompressibleAsyncDataTreeNodeMapper<TInput, T, TFilterData>,
		readonly onDidChangeTwistieState: Event<IAsyncDataTreeNode<TInput, T>>
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(renderer=${renderer},nodeMapper=${nodeMapper},compressibleNodeMapperProvider=${compressibleNodeMapperProvider},onDidChangeTwistieState=${onDidChangeTwistieState})`);
		this.templateId = renderer.templateId;
		consoleObservableLogger.debug(`<<< Exiting constructor(renderer=${renderer},nodeMapper=${nodeMapper},compressibleNodeMapperProvider=${compressibleNodeMapperProvider},onDidChangeTwistieState=${onDidChangeTwistieState})`);
	}

	renderTemplate(container: HTMLElement): IDataTreeListTemplateData<TTemplateData> {
		const templateData = this.renderer.renderTemplate(container);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): templateData → ${templateData}`);
		return { templateData };
	}

	renderElement(node: ITreeNode<IAsyncDataTreeNode<TInput, T>, TFilterData>, index: number, templateData: IDataTreeListTemplateData<TTemplateData>, details?: ITreeElementRenderDetails): void {
		this.renderer.renderElement(this.nodeMapper.map(node) as ITreeNode<T, TFilterData>, index, templateData.templateData, details);
	}

	renderCompressedElements(node: ITreeNode<ICompressedTreeNode<IAsyncDataTreeNode<TInput, T>>, TFilterData>, index: number, templateData: IDataTreeListTemplateData<TTemplateData>, details?: ITreeElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering renderCompressedElements(node=${node},index=${index},templateData=${templateData},details=${details})`);
		this.renderer.renderCompressedElements(this.compressibleNodeMapperProvider().map(node) as ITreeNode<ICompressedTreeNode<T>, TFilterData>, index, templateData.templateData, details);
		consoleObservableLogger.debug(`<<< Exiting renderCompressedElements(node=${node},index=${index},templateData=${templateData},details=${details})`);
	}

	renderTwistie(element: IAsyncDataTreeNode<TInput, T>, twistieElement: HTMLElement): boolean {
		if (element.slow) {
			twistieElement.classList.add(...ThemeIcon.asClassNameArray(Codicon.treeItemLoading));
			return true;
		} else {
			twistieElement.classList.remove(...ThemeIcon.asClassNameArray(Codicon.treeItemLoading));
			return false;
		}
	}

	disposeElement(node: ITreeNode<IAsyncDataTreeNode<TInput, T>, TFilterData>, index: number, templateData: IDataTreeListTemplateData<TTemplateData>, details?: ITreeElementRenderDetails): void {
		this.renderer.disposeElement?.(this.nodeMapper.map(node) as ITreeNode<T, TFilterData>, index, templateData.templateData, details);
	}

	disposeCompressedElements(node: ITreeNode<ICompressedTreeNode<IAsyncDataTreeNode<TInput, T>>, TFilterData>, index: number, templateData: IDataTreeListTemplateData<TTemplateData>, details?: ITreeElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering disposeCompressedElements(node=${node},index=${index},templateData=${templateData},details=${details})`);
		this.renderer.disposeCompressedElements?.(this.compressibleNodeMapperProvider().map(node) as ITreeNode<ICompressedTreeNode<T>, TFilterData>, index, templateData.templateData, details);
		consoleObservableLogger.debug(`<<< Exiting disposeCompressedElements(node=${node},index=${index},templateData=${templateData},details=${details})`);
	}

	disposeTemplate(templateData: IDataTreeListTemplateData<TTemplateData>): void {
		this.renderer.disposeTemplate(templateData.templateData);
	}

	dispose(): void {
		this.renderedNodes.clear();
		this.disposables = dispose(this.disposables);
	}
}

export interface ITreeCompressionDelegate<T> {
	isIncompressible(element: T): boolean;
}

function asCompressibleObjectTreeOptions<TInput, T, TFilterData>(options?: ICompressibleAsyncDataTreeOptions<T, TFilterData>): ICompressibleObjectTreeOptions<IAsyncDataTreeNode<TInput, T>, TFilterData> | undefined {
	const objectTreeOptions = options && asObjectTreeOptions(options);

	return objectTreeOptions && {
		...objectTreeOptions,
		keyboardNavigationLabelProvider: objectTreeOptions.keyboardNavigationLabelProvider && {
			...objectTreeOptions.keyboardNavigationLabelProvider,
			getCompressedNodeKeyboardNavigationLabel(els) {
				consoleObservableLogger.debug(`>>> Entering getCompressedNodeKeyboardNavigationLabel(els=${els})`);
				consoleObservableLogger.debug(`<<< Exiting getCompressedNodeKeyboardNavigationLabel(els=${els})`);
				return options.keyboardNavigationLabelProvider!.getCompressedNodeKeyboardNavigationLabel(els.map(e => e.element as T));
			}
		},
		stickyScrollDelegate: objectTreeOptions.stickyScrollDelegate as IStickyScrollDelegate<IAsyncDataTreeNode<TInput, T>, TFilterData> | undefined
	};
}

export interface ICompressibleAsyncDataTreeOptions<T, TFilterData = void> extends IAsyncDataTreeOptions<T, TFilterData> {
	readonly compressionEnabled?: boolean;
	readonly keyboardNavigationLabelProvider?: ICompressibleKeyboardNavigationLabelProvider<T>;
}

export interface ICompressibleAsyncDataTreeOptionsUpdate<T> extends IAsyncDataTreeOptionsUpdate<T> {
	readonly compressionEnabled?: boolean;
}

export class CompressibleAsyncDataTree<TInput, T, TFilterData = void> extends AsyncDataTree<TInput, T, TFilterData> {

	protected declare readonly tree: CompressibleObjectTree<IAsyncDataTreeNode<TInput, T>, TFilterData>;
	protected readonly compressibleNodeMapper: CompressibleAsyncDataTreeNodeMapper<TInput, T, TFilterData> = new WeakMapper(node => new CompressibleAsyncDataTreeNodeWrapper(node));
	private filter?: ITreeFilter<T, TFilterData>;

	constructor(
		user: string,
		container: HTMLElement,
		virtualDelegate: IListVirtualDelegate<T>,
		private compressionDelegate: ITreeCompressionDelegate<T>,
		renderers: ICompressibleTreeRenderer<T, TFilterData, unknown>[],
		dataSource: IAsyncDataSource<TInput, T>,
		options: ICompressibleAsyncDataTreeOptions<T, TFilterData> = {}
	) {
		super(user, container, virtualDelegate, renderers, dataSource, options);
		consoleObservableLogger.debug(`>>> Entering constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},compressionDelegate=${compressionDelegate},renderers=${renderers},dataSource=${dataSource},options=${options})`);
		this.filter = options.filter;
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},compressionDelegate=${compressionDelegate},renderers=${renderers},dataSource=${dataSource},options=${options}): this.filter → ${this.filter}`);
	}

	getCompressedTreeNode(e: T | TInput) {
		consoleObservableLogger.debug(`>>> Entering getCompressedTreeNode(e=${e})`);
		const node = this.getDataNode(e);
		consoleObservableLogger.debug(`getCompressedTreeNode(e=${e}): node → ${node}`);
		return this.tree.getCompressedTreeNode(node).element;
	}

	protected override createTree(
		user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ICompressibleTreeRenderer<T, TFilterData, unknown>[],
		options: ICompressibleAsyncDataTreeOptions<T, TFilterData>
	): ObjectTree<IAsyncDataTreeNode<TInput, T>, TFilterData> {
		const objectTreeDelegate = new ComposedTreeDelegate<TInput | T, IAsyncDataTreeNode<TInput, T>>(delegate);
		consoleObservableLogger.debug(`createTree(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options}): objectTreeDelegate → ${objectTreeDelegate}`);
		const objectTreeRenderers = renderers.map(r => new CompressibleAsyncDataTreeRenderer(r, this.nodeMapper, () => this.compressibleNodeMapper, this._onDidChangeNodeSlowState.event));
		consoleObservableLogger.debug(`createTree(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options}): objectTreeRenderers → ${objectTreeRenderers}`);
		const objectTreeOptions = asCompressibleObjectTreeOptions<TInput, T, TFilterData>(options) || {};
		consoleObservableLogger.debug(`createTree(user=${user},container=${container},delegate=${delegate},renderers=${renderers},options=${options}): objectTreeOptions → ${objectTreeOptions}`);

		return new CompressibleObjectTree(user, container, objectTreeDelegate, objectTreeRenderers, objectTreeOptions);
	}

	protected override asTreeElement(node: IAsyncDataTreeNode<TInput, T>, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>): ICompressedTreeElement<IAsyncDataTreeNode<TInput, T>> {
		return {
			incompressible: this.compressionDelegate.isIncompressible(node.element as T),
			...super.asTreeElement(node, viewStateContext)
		};
	}

	override getViewState(): IAsyncDataTreeViewState {
		if (!this.identityProvider) {
			throw new TreeError(this.user, 'Can\'t get tree view state without an identity provider');
		}

		const getId = (element: T) => this.identityProvider!.getId(element).toString();
		const focus = this.getFocus().map(getId);
		const selection = this.getSelection().map(getId);

		const expanded: string[] = [];
		const root = this.tree.getCompressedTreeNode();
		const stack = [root];

		while (stack.length > 0) {
			const node = stack.pop()!;

			if (node !== root && node.collapsible && !node.collapsed) {
				for (const asyncNode of node.element!.elements) {
					expanded.push(getId(asyncNode.element as T));
				}
			}

			stack.push(...node.children);
		}

		return { focus, selection, expanded, scrollTop: this.scrollTop };
	}

	protected override render(node: IAsyncDataTreeNode<TInput, T>, viewStateContext?: IAsyncDataTreeViewStateContext<TInput, T>, options?: IAsyncDataTreeUpdateChildrenOptions<T>): void {
		if (!this.identityProvider) {
			return super.render(node, viewStateContext);
		}

		// Preserve traits across compressions. Hacky but does the trick.
		// This is hard to fix properly since it requires rewriting the traits
		// across trees and lists. Let's just keep it this way for now.
		const getId = (element: T) => this.identityProvider!.getId(element).toString();
		const getUncompressedIds = (nodes: IAsyncDataTreeNode<TInput, T>[]): Set<string> => {
			const result = new Set<string>();

			for (const node of nodes) {
				const compressedNode = this.tree.getCompressedTreeNode(node === this.root ? null : node);

				if (!compressedNode.element) {
					continue;
				}

				for (const node of compressedNode.element.elements) {
					result.add(getId(node.element as T));
				}
			}

			return result;
		};

		const oldSelection = getUncompressedIds(this.tree.getSelection() as IAsyncDataTreeNode<TInput, T>[]);
		consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): oldSelection → ${oldSelection}`);
		const oldFocus = getUncompressedIds(this.tree.getFocus() as IAsyncDataTreeNode<TInput, T>[]);
		consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): oldFocus → ${oldFocus}`);

		super.render(node, viewStateContext, options);

		const selection = this.getSelection();
		consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): selection → ${selection}`);
		let didChangeSelection = false;
		consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): didChangeSelection → ${didChangeSelection}`);

		const focus = this.getFocus();
		consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): focus → ${focus}`);
		let didChangeFocus = false;
		consoleObservableLogger.debug(`render(node=${node},viewStateContext=${viewStateContext},options=${options}): didChangeFocus → ${didChangeFocus}`);

		const visit = (node: ITreeNode<ICompressedTreeNode<IAsyncDataTreeNode<TInput, T>> | null, TFilterData>) => {
			consoleObservableLogger.debug(`>>> Entering visit(node=${node})`);
			const compressedNode = node.element;

			if (compressedNode) {
				for (let i = 0; i < compressedNode.elements.length; i++) {
					const id = getId(compressedNode.elements[i].element as T);
					consoleObservableLogger.debug(`visit(node=${node}): id → ${id}`);
					const element = compressedNode.elements[compressedNode.elements.length - 1].element as T;

					// github.com/microsoft/vscode/issues/85938
					if (oldSelection.has(id) && selection.indexOf(element) === -1) {
						selection.push(element);
						didChangeSelection = true;
					}

					if (oldFocus.has(id) && focus.indexOf(element) === -1) {
						focus.push(element);
						didChangeFocus = true;
					}
				}
			}

			node.children.forEach(visit);
			consoleObservableLogger.debug(`<<< Exiting visit(node=${node})`);
		};

		visit(this.tree.getCompressedTreeNode(node === this.root ? null : node));

		if (didChangeSelection) {
			this.setSelection(selection);
		}

		if (didChangeFocus) {
			this.setFocus(focus);
		}
	}

	// For compressed async data trees, `TreeVisibility.Recurse` doesn't currently work
	// and we have to filter everything beforehand
	// Related to #85193 and #85835
	protected override processChildren(children: Iterable<T>): Iterable<T> {
		if (this.filter) {
			children = Iterable.filter(children, e => {
				const result = this.filter!.filter(e, TreeVisibility.Visible);
				const visibility = getVisibility(result);

				if (visibility === TreeVisibility.Recurse) {
					throw new Error('Recursive tree visibility not supported in async data compressed trees');
				}

				return visibility === TreeVisibility.Visible;
			});
		}

		return super.processChildren(children);
	}

	override navigate(start?: T): AsyncDataTreeNavigator<TInput, T> {
		// Assumptions are made about how tree navigation works in compressed trees
		// These assumptions may be wrong and we should revisit this when needed

		// Example:	[a, b/ba, ba.txt]
		// - previous(ba) => a
		// - previous(b) => a
		// - next(a) => ba
		// - next(b) => ba
		// - next(ba) => ba.txt
		return super.navigate(start);
	}
}

function getVisibility<TFilterData>(filterResult: TreeFilterResult<TFilterData>): TreeVisibility {
	if (typeof filterResult === 'boolean') {
		return filterResult ? TreeVisibility.Visible : TreeVisibility.Hidden;
	} else if (isFilterResult(filterResult)) {
		return getVisibleState(filterResult.visibility);
	} else {
		return getVisibleState(filterResult);
	}
}

class AsyncDataTreeNavigator<TInput, T> implements ITreeNavigator<T> {

	constructor(private navigator: ITreeNavigator<IAsyncDataTreeNode<TInput, T> | null>) { }

	current(): T | null {
		const current = this.navigator.current();
		if (current === null) {
			consoleObservableLogger.debug('>>> Entering current()');
			consoleObservableLogger.debug('<<< Exiting current()');
			return null;
		}

		return current.element as T;
	}

	previous(): T | null {
		consoleObservableLogger.debug('>>> Entering previous()');
		this.navigator.previous();
		consoleObservableLogger.debug('<<< Exiting previous()');
		return this.current();
	}

	first(): T | null {
		consoleObservableLogger.debug('>>> Entering first()');
		this.navigator.first();
		consoleObservableLogger.debug('<<< Exiting first()');
		return this.current();
	}

	last(): T | null {
		consoleObservableLogger.debug('>>> Entering last()');
		this.navigator.last();
		consoleObservableLogger.debug('<<< Exiting last()');
		return this.current();
	}

	next(): T | null {
		consoleObservableLogger.debug('>>> Entering next()');
		this.navigator.next();
		consoleObservableLogger.debug('<<< Exiting next()');
		return this.current();
	}
}
