/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDragAndDropData } from '../../dnd.js';
import { $, append, clearNode, h, hasParentWithClass, isActiveElement, isKeyboardEvent, addDisposableListener, isEditableElement } from '../../dom.js';
import { createStyleSheet } from '../../domStylesheets.js';
import { asCssValueWithDefault } from '../../cssValue.js';
import { DomEmitter } from '../../event.js';
import { StandardKeyboardEvent } from '../../keyboardEvent.js';
import { ActionBar } from '../actionbar/actionbar.js';
import { IContextViewProvider } from '../contextview/contextview.js';
import { FindInput } from '../findinput/findInput.js';
import { IInputBoxStyles, IMessage, MessageType, unthemedInboxStyles } from '../inputbox/inputBox.js';
import { IIdentityProvider, IKeyboardNavigationLabelProvider, IListContextMenuEvent, IListDragAndDrop, IListDragOverReaction, IListElementRenderDetails, IListMouseEvent, IListRenderer, IListTouchEvent, IListVirtualDelegate } from '../list/list.js';
import { ElementsDragAndDropData, ListViewTargetSector } from '../list/listView.js';
import { IListAccessibilityProvider, IListOptions, IListStyles, isActionItem, isButton, isMonacoCustomToggle, isMonacoEditor, isStickyScrollContainer, isStickyScrollElement, List, MouseController, TypeNavigationMode } from '../list/listWidget.js';
import { IToggleStyles, Toggle, unthemedToggleStyles } from '../toggle/toggle.js';
import { getVisibleState, isFilterResult } from './indexTreeModel.js';
import { ICollapseStateChangeEvent, ITreeContextMenuEvent, ITreeDragAndDrop, ITreeEvent, ITreeFilter, ITreeModel, ITreeModelSpliceEvent, ITreeMouseEvent, ITreeNavigator, ITreeNode, ITreeRenderer, TreeDragOverBubble, TreeError, TreeFilterResult, TreeMouseEventTarget, TreeVisibility } from './tree.js';
import { Action } from '../../../common/actions.js';
import { distinct, equals, insertInto, range } from '../../../common/arrays.js';
import { Delayer, disposableTimeout, timeout } from '../../../common/async.js';
import { Codicon } from '../../../common/codicons.js';
import { ThemeIcon } from '../../../common/themables.js';
import { SetMap } from '../../../common/map.js';
import { Emitter, Event, EventBufferer, Relay } from '../../../common/event.js';
import { fuzzyScore, FuzzyScore } from '../../../common/filters.js';
import { KeyCode } from '../../../common/keyCodes.js';
import { Disposable, DisposableStore, dispose, IDisposable, toDisposable } from '../../../common/lifecycle.js';
import { isMacintosh } from '../../../common/platform.js';
import { clamp } from '../../../common/numbers.js';
import { ScrollEvent } from '../../../common/scrollable.js';
import './media/tree.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';
import { autorun, constObservable } from '../../../common/observable.js';
import { alert } from '../aria/aria.js';
import { IMouseWheelEvent } from '../../mouseEvent.js';
import { type IHoverLifecycleOptions } from '../hover/hover.js';

class TreeElementsDragAndDropData<T, TFilterData, TContext> extends ElementsDragAndDropData<T, TContext> {

	override set context(context: TContext | undefined) {
		consoleObservableLogger.debug(`>>> Entering context(context=${context})`);
		this.data.context = context;
		consoleObservableLogger.debug(`<<< Exiting context(context=${context})`);
	}

	override get context(): TContext | undefined {
		return this.data.context;
	}

	constructor(private data: ElementsDragAndDropData<ITreeNode<T, TFilterData>, TContext>) {
		super(data.elements.map(node => node.element));
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options}): this.onDidChangeStickyScrollFocused → ${this.onDidChangeStickyScrollFocused}`);
	}
}

function asTreeDragAndDropData<T, TFilterData>(data: IDragAndDropData): IDragAndDropData {
	if (data instanceof ElementsDragAndDropData) {
		return new TreeElementsDragAndDropData(data);
	}

	return data;
}

class TreeNodeListDragAndDrop<T, TFilterData, TRef> implements IListDragAndDrop<ITreeNode<T, TFilterData>> {

	private autoExpandNode: ITreeNode<T, TFilterData> | undefined;
	private autoExpandDisposable: IDisposable = Disposable.None;
	private readonly disposables = new DisposableStore();

	constructor(private modelProvider: () => ITreeModel<T, TFilterData, TRef>, private dnd: ITreeDragAndDrop<T>) { }

	getDragURI(node: ITreeNode<T, TFilterData>): string | null {
		consoleObservableLogger.debug(`>>> Entering getDragURI(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting getDragURI(node=${node})`);
		return this.dnd.getDragURI(node.element);
	}

	getDragLabel(nodes: ITreeNode<T, TFilterData>[], originalEvent: DragEvent): string | undefined {
		if (this.dnd.getDragLabel) {
			consoleObservableLogger.debug(`>>> Entering getDragLabel(nodes=${nodes},originalEvent=${originalEvent})`);
		consoleObservableLogger.debug(`<<< Exiting getDragLabel(nodes=${nodes},originalEvent=${originalEvent})`);
			return this.dnd.getDragLabel(nodes.map(node => node.element), originalEvent);
		}

		return undefined;
	}

	onDragStart(data: IDragAndDropData, originalEvent: DragEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDragStart(data=${data},originalEvent=${originalEvent})`);
		this.dnd.onDragStart?.(asTreeDragAndDropData(data), originalEvent);
		consoleObservableLogger.debug(`<<< Exiting onDragStart(data=${data},originalEvent=${originalEvent})`);
	}

	onDragOver(data: IDragAndDropData, targetNode: ITreeNode<T, TFilterData> | undefined, targetIndex: number | undefined, targetSector: ListViewTargetSector | undefined, originalEvent: DragEvent, raw = true): boolean | IListDragOverReaction {
		const result = this.dnd.onDragOver(asTreeDragAndDropData(data), targetNode && targetNode.element, targetIndex, targetSector, originalEvent);
		consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): result → ${result}`);
		const didChangeAutoExpandNode = this.autoExpandNode !== targetNode;

		if (didChangeAutoExpandNode) {
			consoleObservableLogger.debug(`>>> Entering onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw})`);
			this.autoExpandDisposable.dispose();
			consoleObservableLogger.debug(`<<< Exiting onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw})`);
			this.autoExpandNode = targetNode;
		}

		consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): this.autoExpandNode → ${this.autoExpandNode}`);
		if (typeof targetNode === 'undefined') {
			return result;
		}

		if (didChangeAutoExpandNode && typeof result !== 'boolean' && result.autoExpand) {
			this.autoExpandDisposable = disposableTimeout(() => {
				const model = this.modelProvider();
				const ref = model.getNodeLocation(targetNode);

				if (model.isCollapsed(ref)) {
					model.setCollapsed(ref, false);
				}

				this.autoExpandNode = undefined;
			}, 500, this.disposables);
		}

		if (typeof result === 'boolean' || !result.accept || typeof result.bubble === 'undefined' || result.feedback) {
			if (!raw) {
				const accept = typeof result === 'boolean' ? result : result.accept;
				consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): accept → ${accept}`);
				const effect = typeof result === 'boolean' ? undefined : result.effect;
				consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): effect → ${effect}`);
				return { accept, effect, feedback: [targetIndex!] };
			}

			return result;
		}

		if (result.bubble === TreeDragOverBubble.Up) {
			const model = this.modelProvider();
			const ref = model.getNodeLocation(targetNode);
			const parentRef = model.getParentNodeLocation(ref);
			consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): parentRef → ${parentRef}`);
			const parentNode = model.getNode(parentRef);
			consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): parentNode → ${parentNode}`);
			const parentIndex = parentRef && model.getListIndex(parentRef);
			consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): parentIndex → ${parentIndex}`);

			return this.onDragOver(data, parentNode, parentIndex, targetSector, originalEvent, false);
		}

		const model = this.modelProvider();
		consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): model → ${model}`);
		const ref = model.getNodeLocation(targetNode);
		const start = model.getListIndex(ref);
		const length = model.getListRenderCount(ref);

		consoleObservableLogger.debug(`onDragOver(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent},raw=${raw}): length → ${length}`);
		return { ...result, feedback: range(start, start + length) };
	}

	drop(data: IDragAndDropData, targetNode: ITreeNode<T, TFilterData> | undefined, targetIndex: number | undefined, targetSector: ListViewTargetSector | undefined, originalEvent: DragEvent): void {
		consoleObservableLogger.debug(`>>> Entering drop(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent})`);
		this.autoExpandDisposable.dispose();
		this.autoExpandNode = undefined;

		consoleObservableLogger.debug(`drop(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent}): this.autoExpandNode → ${this.autoExpandNode}`);
		this.dnd.drop(asTreeDragAndDropData(data), targetNode && targetNode.element, targetIndex, targetSector, originalEvent);
		consoleObservableLogger.debug(`<<< Exiting drop(data=${data},targetNode=${targetNode},targetIndex=${targetIndex},targetSector=${targetSector},originalEvent=${originalEvent})`);
	}

	onDragEnd(originalEvent: DragEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDragEnd(originalEvent=${originalEvent})`);
		this.dnd.onDragEnd?.(originalEvent);
		consoleObservableLogger.debug(`<<< Exiting onDragEnd(originalEvent=${originalEvent})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposables.dispose();
		this.dnd.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

function asListOptions<T, TFilterData, TRef>(modelProvider: () => ITreeModel<T, TFilterData, TRef>, disposableStore: DisposableStore, options?: IAbstractTreeOptions<T, TFilterData>): IListOptions<ITreeNode<T, TFilterData>> | undefined {
	return options && {
		...options,
		identityProvider: options.identityProvider && {
			getId(el) {
				consoleObservableLogger.debug(`>>> Entering getId(el=${el})`);
				consoleObservableLogger.debug(`<<< Exiting getId(el=${el})`);
				return options.identityProvider!.getId(el.element);
			},
			getGroupId: options.identityProvider!.getGroupId ? (el) => {
				return options.identityProvider!.getGroupId!(el.element);
			} : undefined
		},
		dnd: options.dnd && disposableStore.add(new TreeNodeListDragAndDrop(modelProvider, options.dnd)),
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
			getSetSize(node) {
				consoleObservableLogger.debug(`>>> Entering getSetSize(node=${node})`);
				const model = modelProvider();
				const ref = model.getNodeLocation(node);
				consoleObservableLogger.debug(`getSetSize(node=${node}): model → ${model}`);
				const parentRef = model.getParentNodeLocation(ref);
				consoleObservableLogger.debug(`getSetSize(node=${node}): parentRef → ${parentRef}`);
				const parentNode = model.getNode(parentRef);
				consoleObservableLogger.debug(`getSetSize(node=${node}): parentNode → ${parentNode}`);

				consoleObservableLogger.debug(`<<< Exiting getSetSize(node=${node})`);
				return parentNode.visibleChildrenCount;
			},
			getPosInSet(node) {
				consoleObservableLogger.debug(`>>> Entering getPosInSet(node=${node})`);
				consoleObservableLogger.debug(`<<< Exiting getPosInSet(node=${node})`);
				return node.visibleChildIndex + 1;
			},
			isChecked: options.accessibilityProvider && options.accessibilityProvider.isChecked ? (node) => {
				return options.accessibilityProvider!.isChecked!(node.element);
			} : undefined,
			getRole: options.accessibilityProvider && options.accessibilityProvider.getRole ? (node) => {
				return options.accessibilityProvider!.getRole!(node.element);
			} : () => 'treeitem',
			getAriaLabel(e) {
				consoleObservableLogger.debug(`>>> Entering getAriaLabel(e=${e})`);
				consoleObservableLogger.debug(`<<< Exiting getAriaLabel(e=${e})`);
				return options.accessibilityProvider!.getAriaLabel(e.element);
			},
			getWidgetAriaLabel() {
				consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
				consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
				return options.accessibilityProvider!.getWidgetAriaLabel();
			},
			getWidgetRole: options.accessibilityProvider && options.accessibilityProvider.getWidgetRole ? () => options.accessibilityProvider!.getWidgetRole!() : () => 'tree',
			getAriaLevel: options.accessibilityProvider && options.accessibilityProvider.getAriaLevel ? (node) => options.accessibilityProvider!.getAriaLevel!(node.element) : (node) => {
				return node.depth;
			},
			getActiveDescendantId: options.accessibilityProvider.getActiveDescendantId && (node => {
				return options.accessibilityProvider!.getActiveDescendantId!(node.element);
			})
		},
		keyboardNavigationLabelProvider: options.keyboardNavigationLabelProvider && {
			...options.keyboardNavigationLabelProvider,
			getKeyboardNavigationLabel(node) {
				consoleObservableLogger.debug(`>>> Entering getKeyboardNavigationLabel(node=${node})`);
				consoleObservableLogger.debug(`<<< Exiting getKeyboardNavigationLabel(node=${node})`);
				return options.keyboardNavigationLabelProvider!.getKeyboardNavigationLabel(node.element);
			}
		}
	};
}

export class ComposedTreeDelegate<T, N extends { element: T }> implements IListVirtualDelegate<N> {

	constructor(private delegate: IListVirtualDelegate<T>) { }

	getHeight(element: N): number {
		consoleObservableLogger.debug(`>>> Entering getHeight(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getHeight(element=${element})`);
		return this.delegate.getHeight(element.element);
	}

	getTemplateId(element: N): string {
		consoleObservableLogger.debug(`>>> Entering getTemplateId(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getTemplateId(element=${element})`);
		return this.delegate.getTemplateId(element.element);
	}

	hasDynamicHeight(element: N): boolean {
		consoleObservableLogger.debug(`>>> Entering hasDynamicHeight(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting hasDynamicHeight(element=${element})`);
		return !!this.delegate.hasDynamicHeight && this.delegate.hasDynamicHeight(element.element);
	}

	setDynamicHeight(element: N, height: number): void {
		consoleObservableLogger.debug(`>>> Entering setDynamicHeight(element=${element},height=${height})`);
		this.delegate.setDynamicHeight?.(element.element, height);
		consoleObservableLogger.debug(`<<< Exiting setDynamicHeight(element=${element},height=${height})`);
	}
}

interface ITreeListTemplateData<T> {
	readonly container: HTMLElement;
	readonly indent: HTMLElement;
	readonly twistie: HTMLElement;
	indentGuidesDisposable: IDisposable;
	indentSize: number;
	readonly templateData: T;
}

export interface IAbstractTreeViewState {
	readonly focus: Iterable<string>;
	readonly selection: Iterable<string>;
	readonly expanded: { [id: string]: 1 | 0 };
	readonly scrollTop: number;
}

export class AbstractTreeViewState implements IAbstractTreeViewState {
	public readonly focus: Set<string>;
	public readonly selection: Set<string>;
	public readonly expanded: { [id: string]: 1 | 0 };
	public scrollTop: number;

	public static lift(state: IAbstractTreeViewState) {
		consoleObservableLogger.debug(`>>> Entering lift(state=${state})`);
		consoleObservableLogger.debug(`<<< Exiting lift(state=${state})`);
		return state instanceof AbstractTreeViewState ? state : new AbstractTreeViewState(state);
	}

	public static empty(scrollTop = 0) {
		consoleObservableLogger.debug(`>>> Entering empty(scrollTop=${scrollTop})`);
		consoleObservableLogger.debug(`>>> Entering scrollTop(scrollTop=${scrollTop})`);
		consoleObservableLogger.debug(`<<< Exiting scrollTop(scrollTop=${scrollTop})`);
		consoleObservableLogger.debug(`<<< Exiting empty(scrollTop=${scrollTop})`);
		return new AbstractTreeViewState({
			focus: [],
			selection: [],
			expanded: Object.create(null),
			scrollTop,
		});
	}

	protected constructor(state: IAbstractTreeViewState) {
		consoleObservableLogger.debug(`>>> Entering constructor(state=${state})`);
		this.focus = new Set(state.focus);
		this.selection = new Set(state.selection);
		if (state.expanded instanceof Array) { // old format
			this.expanded = Object.create(null);
			for (const id of state.expanded as string[]) {
				this.expanded[id] = 1;
			}
		} else {
			this.expanded = state.expanded;
		}
		this.expanded = state.expanded;
		consoleObservableLogger.debug(`constructor(state=${state}): this.expanded → ${this.expanded}`);
		consoleObservableLogger.debug(`constructor(state=${state}): this.scrollTop → ${this.scrollTop}`);
		this.scrollTop = state.scrollTop;
		consoleObservableLogger.debug(`<<< Exiting constructor(onDidChange=${onDidChange},T=${T})`);
	}

	public toJSON(): IAbstractTreeViewState {
		consoleObservableLogger.debug('>>> Entering toJSON()');
		consoleObservableLogger.debug('<<< Exiting toJSON()');
		return {
			focus: Array.from(this.focus),
			selection: Array.from(this.selection),
			expanded: this.expanded,
			scrollTop: this.scrollTop,
		};
	}
}

export enum RenderIndentGuides {
	None = 'none',
	OnHover = 'onHover',
	Always = 'always'
}

interface ITreeRendererOptions<T> {
	readonly indent?: number;
	readonly defaultIndent?: number;
	readonly renderIndentGuides?: RenderIndentGuides;
	// TODO@joao replace this with collapsible: boolean | 'ondemand'
	readonly hideTwistiesOfChildlessElements?: boolean;
	readonly twistieAdditionalCssClass?: (element: T) => string | undefined;
}

interface Collection<T> {
	readonly elements: T[];
	readonly onDidChange: Event<T[]>;
}

class EventCollection<T> implements Collection<T>, IDisposable {

	private readonly disposables = new DisposableStore();
	readonly onDidChange: Event<T[]>;

	get elements(): T[] {
		return this._elements;
	}

	constructor(onDidChange: Event<T[]>, private _elements: T[] = []) {
		consoleObservableLogger.debug(`>>> Entering constructor(onDidChange=${onDidChange},T=${T})`);
		this.onDidChange = Event.forEach(onDidChange, elements => this._elements = elements, this.disposables);
	}

	dispose(): void {
		this.disposables.dispose();
	}
}

export class TreeRenderer<T, TFilterData, TRef, TTemplateData> implements IListRenderer<ITreeNode<T, TFilterData>, ITreeListTemplateData<TTemplateData>> {

	private static readonly DefaultIndent = 8;

	readonly templateId: string;
	private renderedElements = new Map<T, ITreeNode<T, TFilterData>>();
	private renderedNodes = new Map<ITreeNode<T, TFilterData>, ITreeListTemplateData<TTemplateData>>();
	private indent: number = TreeRenderer.DefaultIndent;
	private defaultIndent: number = TreeRenderer.DefaultIndent;
	private hideTwistiesOfChildlessElements: boolean = false;
	private twistieAdditionalCssClass?: (element: T) => string | undefined;

	private shouldRenderIndentGuides: boolean = false;
	private activeIndentNodes = new Set<ITreeNode<T, TFilterData>>();
	private indentGuidesDisposable: IDisposable = Disposable.None;

	private readonly disposables = new DisposableStore();

	constructor(
		private readonly renderer: ITreeRenderer<T, TFilterData, TTemplateData>,
		private readonly model: ITreeModel<T, TFilterData, TRef>,
		onDidChangeCollapseState: Event<ICollapseStateChangeEvent<T, TFilterData>>,
		private readonly activeNodes: Collection<ITreeNode<T, TFilterData>>,
		private readonly renderedIndentGuides: SetMap<ITreeNode<T, TFilterData>, HTMLDivElement>,
		options: ITreeRendererOptions<T> = {}
	) {
		this.templateId = renderer.templateId;
		this.updateOptions(options);

		Event.map(onDidChangeCollapseState, e => e.node)(this.onDidChangeNodeTwistieState, this, this.disposables);
		renderer.onDidChangeTwistieState?.(this.onDidChangeTwistieState, this, this.disposables);
	}

	updateOptions(options: ITreeRendererOptions<T> = {}): void {
		if (typeof options.defaultIndent !== 'undefined') {
			consoleObservableLogger.debug(`>>> Entering updateOptions(options=${options})`);
			this.defaultIndent = options.defaultIndent;
		}

		consoleObservableLogger.debug(`updateOptions(options=${options}): this.defaultIndent → ${this.defaultIndent}`);
		if (typeof options.indent !== 'undefined' || typeof options.defaultIndent !== 'undefined') {
			const indent = typeof options.indent !== 'undefined' ? clamp(options.indent, 0, 40) : this.indent;
			const needsRerender = indent !== this.indent || typeof options.defaultIndent !== 'undefined';
			consoleObservableLogger.debug(`updateOptions(options=${options}): needsRerender → ${needsRerender}`);

			if (needsRerender) {
				this.indent = indent;

				consoleObservableLogger.debug(`updateOptions(options=${options}): this.indent → ${this.indent}`);
				for (const [node, templateData] of this.renderedNodes) {
					templateData.indentSize = this.defaultIndent + (node.depth - 1) * this.indent;
					this.renderTreeElement(node, templateData);
				}
			}
		}

		if (typeof options.renderIndentGuides !== 'undefined') {
			const shouldRenderIndentGuides = options.renderIndentGuides !== RenderIndentGuides.None;

			if (shouldRenderIndentGuides !== this.shouldRenderIndentGuides) {
				this.shouldRenderIndentGuides = shouldRenderIndentGuides;

				consoleObservableLogger.debug(`updateOptions(options=${options}): this.shouldRenderIndentGuides → ${this.shouldRenderIndentGuides}`);
				for (const [node, templateData] of this.renderedNodes) {
					this._renderIndentGuides(node, templateData);
				}

				this.indentGuidesDisposable.dispose();

				if (shouldRenderIndentGuides) {
					const disposables = new DisposableStore();
					consoleObservableLogger.debug(`updateOptions(options=${options}): disposables → ${disposables}`);
					this.activeNodes.onDidChange(this._onDidChangeActiveNodes, this, disposables);
					this.indentGuidesDisposable = disposables;

					consoleObservableLogger.debug(`updateOptions(options=${options}): this.indentGuidesDisposable → ${this.indentGuidesDisposable}`);
					this._onDidChangeActiveNodes(this.activeNodes.elements);
				}
			}
		}

		if (typeof options.hideTwistiesOfChildlessElements !== 'undefined') {
			this.hideTwistiesOfChildlessElements = options.hideTwistiesOfChildlessElements;
		}

		consoleObservableLogger.debug(`updateOptions(options=${options}): this.hideTwistiesOfChildlessElements → ${this.hideTwistiesOfChildlessElements}`);
		if (typeof options.twistieAdditionalCssClass !== 'undefined') {
			this.twistieAdditionalCssClass = options.twistieAdditionalCssClass;
			consoleObservableLogger.debug(`updateOptions(options=${options}): this.twistieAdditionalCssClass → ${this.twistieAdditionalCssClass}`);
		}
		consoleObservableLogger.debug(`>>> Entering updateOptions(optionsUpdate=${optionsUpdate})`);
		consoleObservableLogger.debug(`updateOptions(optionsUpdate=${optionsUpdate}): this.mode → ${this.mode}`);
		consoleObservableLogger.debug(`updateOptions(optionsUpdate=${optionsUpdate}): this.matchType → ${this.matchType}`);
	}

	renderTemplate(container: HTMLElement): ITreeListTemplateData<TTemplateData> {
		if (this.renderer.rowClassName) {
			consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
			consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
			container.classList.add(this.renderer.rowClassName);
		}
		const el = append(container, $('.monaco-tl-row'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): el → ${el}`);
		const indent = append(el, $('.monaco-tl-indent'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): indent → ${indent}`);
		const twistie = append(el, $('.monaco-tl-twistie'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): twistie → ${twistie}`);
		const contents = append(el, $('.monaco-tl-contents'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): contents → ${contents}`);
		const templateData = this.renderer.renderTemplate(contents);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): templateData → ${templateData}`);

		return { container, indent, twistie, indentGuidesDisposable: Disposable.None, indentSize: 0, templateData };
	}

	renderElement(node: ITreeNode<T, TFilterData>, index: number, templateData: ITreeListTemplateData<TTemplateData>, details?: IListElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
		templateData.indentSize = this.defaultIndent + (node.depth - 1) * this.indent;

		this.renderedNodes.set(node, templateData);
		this.renderedElements.set(node.element, node);
		this.renderTreeElement(node, templateData);
		this.renderer.renderElement(node, index, templateData.templateData, { ...details, indent: templateData.indentSize });
		consoleObservableLogger.debug(`<<< Exiting renderElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
	}

	disposeElement(node: ITreeNode<T, TFilterData>, index: number, templateData: ITreeListTemplateData<TTemplateData>, details?: IListElementRenderDetails): void {
		templateData.indentGuidesDisposable.dispose();

		this.renderer.disposeElement?.(node, index, templateData.templateData, { ...details, indent: templateData.indentSize });

		if (typeof details?.height === 'number' && this.renderedNodes.get(node) === templateData) {
			consoleObservableLogger.debug(`>>> Entering disposeElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
			this.renderedNodes.delete(node);
			if (this.renderedElements.get(node.element) === node) {
				this.renderedElements.delete(node.element);
				consoleObservableLogger.debug(`<<< Exiting disposeElement(node=${node},index=${index},templateData=${templateData},details=${details})`);
			}
		}
	}

	disposeTemplate(templateData: ITreeListTemplateData<TTemplateData>): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		this.renderer.disposeTemplate(templateData.templateData);
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}

	private onDidChangeTwistieState(element: T): void {
		const node = this.renderedElements.get(element);
		consoleObservableLogger.debug(`onDidChangeTwistieState(element=${element}): node → ${node}`);

		if (!node) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeTwistieState(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeTwistieState(element=${element})`);
			return;
		}

		this.onDidChangeNodeTwistieState(node);
	}

	private onDidChangeNodeTwistieState(node: ITreeNode<T, TFilterData>): void {
		const templateData = this.renderedNodes.get(node);
		consoleObservableLogger.debug(`onDidChangeNodeTwistieState(node=${node}): templateData → ${templateData}`);

		if (!templateData) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeNodeTwistieState(node=${node})`);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeNodeTwistieState(node=${node})`);
			return;
		}

		this._onDidChangeActiveNodes(this.activeNodes.elements);
		this.renderTreeElement(node, templateData);
	}

	private renderTreeElement(node: ITreeNode<T, TFilterData>, templateData: ITreeListTemplateData<TTemplateData>): void {
		templateData.twistie.className = templateData.twistie.classList.item(0)!;
		templateData.twistie.style.paddingLeft = `${templateData.indentSize}px`;
		templateData.indent.style.width = `${templateData.indentSize + this.indent - 16}px`;

		if (node.collapsible) {
			consoleObservableLogger.debug(`>>> Entering renderTreeElement(node=${node},templateData=${templateData})`);
			consoleObservableLogger.debug(`<<< Exiting renderTreeElement(node=${node},templateData=${templateData})`);
			templateData.container.setAttribute('aria-expanded', String(!node.collapsed));
		} else {
			templateData.container.removeAttribute('aria-expanded');
		}

		templateData.twistie.classList.remove(...ThemeIcon.asClassNameArray(Codicon.treeItemExpanded));

		let twistieRendered = false;
		consoleObservableLogger.debug(`renderTreeElement(node=${node},templateData=${templateData}): twistieRendered → ${twistieRendered}`);

		if (this.renderer.renderTwistie) {
			twistieRendered = this.renderer.renderTwistie(node.element, templateData.twistie);
		}

		if (node.collapsible && (!this.hideTwistiesOfChildlessElements || node.visibleChildrenCount > 0)) {
			if (!twistieRendered) {
				templateData.twistie.classList.add(...ThemeIcon.asClassNameArray(Codicon.treeItemExpanded));
			}

			templateData.twistie.classList.add('collapsible');
			templateData.twistie.classList.toggle('collapsed', node.collapsed);
		} else {
			templateData.twistie.classList.remove('collapsible', 'collapsed');
		}

		// Additional twistie class
		if (this.twistieAdditionalCssClass) {
			const additionalClass = this.twistieAdditionalCssClass(node.element);
			consoleObservableLogger.debug(`renderTreeElement(node=${node},templateData=${templateData}): additionalClass → ${additionalClass}`);
			if (additionalClass) {
				templateData.twistie.classList.add(additionalClass);
			}
		}

		this._renderIndentGuides(node, templateData);
	}

	private _renderIndentGuides(node: ITreeNode<T, TFilterData>, templateData: ITreeListTemplateData<TTemplateData>): void {
		clearNode(templateData.indent);
		templateData.indentGuidesDisposable.dispose();

		if (!this.shouldRenderIndentGuides) {
			consoleObservableLogger.debug(`>>> Entering _renderIndentGuides(node=${node},templateData=${templateData})`);
			return;
		}

		const disposableStore = new DisposableStore();
		consoleObservableLogger.debug(`_renderIndentGuides(node=${node},templateData=${templateData}): disposableStore → ${disposableStore}`);

		while (true) {
			const ref = this.model.getNodeLocation(node);
			const parentRef = this.model.getParentNodeLocation(ref);
			consoleObservableLogger.debug(`_renderIndentGuides(node=${node},templateData=${templateData}): parentRef → ${parentRef}`);

			if (!parentRef) {
				break;
			}

			const parent = this.model.getNode(parentRef);
			consoleObservableLogger.debug(`_renderIndentGuides(node=${node},templateData=${templateData}): parent → ${parent}`);
			const guide = $<HTMLDivElement>('.indent-guide', { style: `width: ${this.indent}px` });
			consoleObservableLogger.debug(`_renderIndentGuides(node=${node},templateData=${templateData}): guide → ${guide}`);

			if (this.activeIndentNodes.has(parent)) {
				guide.classList.add('active');
			}

			if (templateData.indent.childElementCount === 0) {
				templateData.indent.appendChild(guide);
			} else {
				templateData.indent.insertBefore(guide, templateData.indent.firstElementChild);
			}

			this.renderedIndentGuides.add(parent, guide);
			disposableStore.add(toDisposable(() => this.renderedIndentGuides.delete(parent, guide)));

			node = parent;
		}

		templateData.indentGuidesDisposable = disposableStore;
		consoleObservableLogger.debug(`_renderIndentGuides(node=${node},templateData=${templateData}): templateData.indentGuidesDisposable → ${templateData.indentGuidesDisposable}`);
	}

	private _onDidChangeActiveNodes(nodes: ITreeNode<T, TFilterData>[]): void {
		if (!this.shouldRenderIndentGuides) {
			consoleObservableLogger.debug(`>>> Entering _onDidChangeActiveNodes(nodes=${nodes})`);
			consoleObservableLogger.error(`Exception in _onDidChangeActiveNodes(nodes=${nodes}): (no error binding)`);
			return;
		}

		const set = new Set<ITreeNode<T, TFilterData>>();

		nodes.forEach(node => {
			const ref = this.model.getNodeLocation(node);
			try {
				const parentRef = this.model.getParentNodeLocation(ref);
				consoleObservableLogger.debug(`_onDidChangeActiveNodes(nodes=${nodes}): parentRef → ${parentRef}`);

				if (node.collapsible && node.children.length > 0 && !node.collapsed) {
					set.add(node);
				} else if (parentRef) {
					set.add(this.model.getNode(parentRef));
				}
			} catch {
				// noop
			}
		});

		this.activeIndentNodes.forEach(node => {
			if (!set.has(node)) {
				this.renderedIndentGuides.forEach(node, line => line.classList.remove('active'));
			}
		});

		set.forEach(node => {
			if (!this.activeIndentNodes.has(node)) {
				this.renderedIndentGuides.forEach(node, line => line.classList.add('active'));
			}
		});

		this.activeIndentNodes = set;
		consoleObservableLogger.debug(`_onDidChangeActiveNodes(nodes=${nodes}): this.activeIndentNodes → ${this.activeIndentNodes}`);
		consoleObservableLogger.debug(`>>> Entering set(id=${id},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting set(id=${id},value=${value})`);
		consoleObservableLogger.debug(`>>> Entering set(nodes=${nodes},browserEvent=${browserEvent})`);
		consoleObservableLogger.debug(`<<< Exiting set(nodes=${nodes},browserEvent=${browserEvent})`);
	}

	dispose(): void {
		this.renderedNodes.clear();
		this.renderedElements.clear();
		this.indentGuidesDisposable.dispose();
		dispose(this.disposables);
	}
}

export function contiguousFuzzyScore(patternLower: string, wordLower: string): FuzzyScore | undefined {
	const index = wordLower.toLowerCase().indexOf(patternLower);
	let score: FuzzyScore | undefined;
	if (index > -1) {
		consoleObservableLogger.debug(`>>> Entering contiguousFuzzyScore(patternLower=${patternLower},wordLower=${wordLower})`);
		score = [Number.MAX_SAFE_INTEGER, 0];
		for (let i = patternLower.length; i > 0; i--) {
			score.push(index + i - 1);
		}
	}
	consoleObservableLogger.debug(`contiguousFuzzyScore(patternLower=${patternLower},wordLower=${wordLower}): score → ${score}`);
	return score;
}

export type LabelFuzzyScore = { label: string; score: FuzzyScore };

export interface IFindFilter<T> extends ITreeFilter<T, FuzzyScore | LabelFuzzyScore> {
	filter(element: T, parentVisibility: TreeVisibility): TreeFilterResult<FuzzyScore | LabelFuzzyScore>;
	pattern: string;
}

export class FindFilter<T> implements IFindFilter<T>, IDisposable {
	private _totalCount = 0;
	get totalCount(): number { return this._totalCount; }
	private _matchCount = 0;
	get matchCount(): number { return this._matchCount; }

	private _findMatchType: TreeFindMatchType = TreeFindMatchType.Fuzzy;
	set findMatchType(type: TreeFindMatchType) { this._findMatchType = type; }
	get findMatchType(): TreeFindMatchType { return this._findMatchType; }

	private _findMode: TreeFindMode = TreeFindMode.Highlight;
	set findMode(mode: TreeFindMode) { this._findMode = mode; }
	get findMode(): TreeFindMode { return this._findMode; }

	private _pattern: string = '';
	private _lowercasePattern: string = '';
	private readonly disposables = new DisposableStore();

	set pattern(pattern: string) {
		consoleObservableLogger.debug(`>>> Entering pattern(pattern=${pattern})`);
		this._pattern = pattern;
		this._lowercasePattern = pattern.toLowerCase();
	}

	constructor(
		private readonly _keyboardNavigationLabelProvider: IKeyboardNavigationLabelProvider<T>,
		private readonly _filter?: ITreeFilter<T, FuzzyScore>,
		private readonly _defaultFindVisibility?: TreeVisibility | ((node: T) => TreeVisibility),
	) { }

	filter(element: T, parentVisibility: TreeVisibility): TreeFilterResult<FuzzyScore | LabelFuzzyScore> {
		let visibility = TreeVisibility.Visible;
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): visibility → ${visibility}`);

		if (this._filter) {
			consoleObservableLogger.debug(`>>> Entering filter(element=${element},parentVisibility=${parentVisibility})`);
			const result = this._filter.filter(element, parentVisibility);

			consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): result → ${result}`);
			if (typeof result === 'boolean') {
				visibility = result ? TreeVisibility.Visible : TreeVisibility.Hidden;
			} else if (isFilterResult(result)) {
				visibility = getVisibleState(result.visibility);
			} else {
				visibility = result;
			}

			if (visibility === TreeVisibility.Hidden) {
				return false;
			consoleObservableLogger.debug(`<<< Exiting filter(element=${element},parentVisibility=${parentVisibility})`);
			}
		}

		this._totalCount++;

		if (!this._pattern) {
			this._matchCount++;
			return { data: FuzzyScore.Default, visibility };
		}

		const label = this._keyboardNavigationLabelProvider.getKeyboardNavigationLabel(element);
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): label → ${label}`);
		const labels = Array.isArray(label) ? label : [label];
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): labels → ${labels}`);

		for (const l of labels) {
			const labelStr: string = l && l.toString();
			if (typeof labelStr === 'undefined') {
				return { data: FuzzyScore.Default, visibility };
			}

			let score: FuzzyScore | undefined;
			if (this._findMatchType === TreeFindMatchType.Contiguous) {
				score = contiguousFuzzyScore(this._lowercasePattern, labelStr.toLowerCase());
			} else {
				score = fuzzyScore(this._pattern, this._lowercasePattern, 0, labelStr, labelStr.toLowerCase(), 0, { firstMatchCanBeWeak: true, boostFullMatch: true });
			}
			if (score) {
				this._matchCount++;
				return labels.length === 1 ?
					{ data: score, visibility } :
					{ data: { label: labelStr, score: score }, visibility };
			}
		}

		if (this._findMode === TreeFindMode.Filter) {
			if (typeof this._defaultFindVisibility === 'number') {
				return this._defaultFindVisibility;
			} else if (this._defaultFindVisibility) {
				return this._defaultFindVisibility(element);
			} else {
				return TreeVisibility.Recurse;
			}
		} else {
			return { data: FuzzyScore.Default, visibility };
		}
	}

	reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._totalCount = 0;
		this._matchCount = 0;
		consoleObservableLogger.debug(`reset(): this._matchCount → ${this._matchCount}`);
	}

	dispose(): void {
		dispose(this.disposables);
	}
}

export interface ITreeFindToggleContribution {
	id: string;
	title: string;
	icon: ThemeIcon;
	isChecked: boolean;
}

class TreeFindToggle extends Toggle {

	readonly id: string;

	constructor(contribution: ITreeFindToggleContribution, opts: IToggleStyles, hoverLifecycleOptions?: IHoverLifecycleOptions) {
		super({
			icon: contribution.icon,
			title: contribution.title,
			isChecked: contribution.isChecked,
			inputActiveOptionBorder: opts.inputActiveOptionBorder,
			inputActiveOptionForeground: opts.inputActiveOptionForeground,
			inputActiveOptionBackground: opts.inputActiveOptionBackground,
			hoverLifecycleOptions,
		});
		consoleObservableLogger.debug(`>>> Entering constructor(startStates=${startStates})`);

		this.id = contribution.id;
		consoleObservableLogger.debug(`constructor(contribution=${contribution},opts=${opts},hoverLifecycleOptions=${hoverLifecycleOptions}): this.id → ${this.id}`);
	}
}

export class FindToggles {
	private stateMap: Map<string, ITreeFindToggleContribution>;

	constructor(startStates: ITreeFindToggleContribution[]) {
		this.stateMap = new Map(startStates.map(state => [state.id, { ...state }]));
	}

	states(): ITreeFindToggleContribution[] {
		consoleObservableLogger.debug('>>> Entering states()');
		consoleObservableLogger.debug('<<< Exiting states()');
		return Array.from(this.stateMap.values());
	}

	get(id: string): boolean {
		const state = this.stateMap.get(id);
		if (state === undefined) {
			consoleObservableLogger.debug(`>>> Entering get(id=${id})`);
			throw new Error(`No state found for toggle id ${id}`);
		}
		return state.isChecked;
	}

	set(id: string, value: boolean): boolean {
		const state = this.stateMap.get(id);
		if (state === undefined) {
			consoleObservableLogger.debug(`>>> Entering set(id=${id},value=${value})`);
			throw new Error(`No state found for toggle id ${id}`);
		}
		if (state.isChecked === value) {
			return false;
		}
		state.isChecked = value;
		return true;
	}
}

export interface ITreeFindToggleChangeEvent {
	readonly id: string;
	readonly isChecked: boolean;
}

export interface IFindWidgetStyles {
	listFilterWidgetBackground: string | undefined;
	listFilterWidgetOutline: string | undefined;
	listFilterWidgetNoMatchesOutline: string | undefined;
	listFilterWidgetShadow: string | undefined;
	readonly toggleStyles: IToggleStyles;
	readonly inputBoxStyles: IInputBoxStyles;
}

export interface IFindWidgetOptions {
	readonly history?: string[];
	readonly styles?: IFindWidgetStyles;
}

const unthemedFindWidgetStyles: IFindWidgetStyles = {
	inputBoxStyles: unthemedInboxStyles,
	toggleStyles: unthemedToggleStyles,
	listFilterWidgetBackground: undefined,
	listFilterWidgetNoMatchesOutline: undefined,
	listFilterWidgetOutline: undefined,
	listFilterWidgetShadow: undefined
};

export enum TreeFindMode {
	Highlight,
	Filter
}

export enum TreeFindMatchType {
	Fuzzy,
	Contiguous
}

class FindWidget<T, TFilterData> extends Disposable {

	private readonly elements = h('.monaco-tree-type-filter', [
		h('.monaco-tree-type-filter-input@findInput'),
		h('.monaco-tree-type-filter-actionbar@actionbar'),
	]);

	get value(): string {
		consoleObservableLogger.debug(`>>> Entering value(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting value(value=${value})`);
		return this.findInput.inputBox.value;
	}

	set value(value: string) {
		this.findInput.inputBox.value = value;
	}

	private readonly findInput: FindInput;
	private readonly actionbar: ActionBar;
	private readonly toggles: TreeFindToggle[] = [];

	readonly _onDidDisable = this._register(new Emitter<void>());
	readonly onDidDisable = this._onDidDisable.event;
	readonly onDidChangeValue: Event<string>;
	readonly onDidToggleChange: Event<ITreeFindToggleChangeEvent>;

	constructor(
		container: HTMLElement,
		private tree: AbstractTree<T, TFilterData, unknown>,
		contextViewProvider: IContextViewProvider,
		placeholder: string,
		toggleContributions: ITreeFindToggleContribution[] = [],
		options?: IFindWidgetOptions
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},tree=${tree},contextViewProvider=${contextViewProvider},placeholder=${placeholder},toggleContributions=${toggleContributions},options=${options})`);

		container.appendChild(this.elements.root);
		this._register(toDisposable(() => this.elements.root.remove()));

		const styles = options?.styles ?? unthemedFindWidgetStyles;

		if (styles.listFilterWidgetBackground) {
			this.elements.root.style.backgroundColor = styles.listFilterWidgetBackground;
		}

		if (styles.listFilterWidgetShadow) {
			this.elements.root.style.boxShadow = `0 0 8px 2px ${styles.listFilterWidgetShadow}`;
		}

		// const toggleHoverDelegate = this._register(createInstantHoverDelegate());
		const hoverLifecycleOptions: IHoverLifecycleOptions = { groupId: 'abstract-tree' };
		this.toggles = toggleContributions.map(contribution => this._register(new TreeFindToggle(contribution, styles.toggleStyles, hoverLifecycleOptions)));
		this.onDidToggleChange = Event.any(...this.toggles.map(toggle => Event.map(toggle.onChange, () => ({ id: toggle.id, isChecked: toggle.checked }))));

		const history = options?.history || [];
		this.findInput = this._register(new FindInput(this.elements.findInput, contextViewProvider, {
			label: localize('type to search', "Type to search"),
			placeholder,
			additionalToggles: this.toggles,
			showCommonFindToggles: false,
			inputBoxStyles: styles.inputBoxStyles,
			toggleStyles: styles.toggleStyles,
			history: new Set(history),
			hoverLifecycleOptions,
		}));

		this.actionbar = this._register(new ActionBar(this.elements.actionbar));

		const emitter = this._register(new DomEmitter(this.findInput.inputBox.inputElement, 'keydown'));
		consoleObservableLogger.debug(`constructor(container=${container},tree=${tree},contextViewProvider=${contextViewProvider},placeholder=${placeholder},toggleContributions=${toggleContributions},options=${options}): emitter → ${emitter}`);
		const onKeyDown = Event.chain(emitter.event, $ => $.map(e => new StandardKeyboardEvent(e)));

		this._register(onKeyDown((e) => {
			// Using equals() so we reserve modified keys for future use
			if (e.equals(KeyCode.Enter)) {
				// This is the only keyboard way to return to the tree from a history item that isn't the last one
				e.preventDefault();
				e.stopPropagation();
				this.findInput.inputBox.addToHistory();
				this.tree.domFocus();
				return;
			}
			if (e.equals(KeyCode.DownArrow)) {
				e.preventDefault();
				e.stopPropagation();
				if (this.findInput.inputBox.isAtLastInHistory() || this.findInput.inputBox.isNowhereInHistory()) {
					// Retain original pre-history DownArrow behavior
					this.findInput.inputBox.addToHistory();
					this.tree.domFocus();
				} else {
					// Downward through history
					this.findInput.inputBox.showNextValue();
				}
				return;
			}
			if (e.equals(KeyCode.UpArrow)) {
				e.preventDefault();
				e.stopPropagation();
				// Upward through history
				this.findInput.inputBox.showPreviousValue();
				return;
			}
		}));

		const closeAction = this._register(new Action('close', localize('close', "Close"), 'codicon codicon-close', true, () => this.dispose()));
		consoleObservableLogger.debug(`constructor(container=${container},tree=${tree},contextViewProvider=${contextViewProvider},placeholder=${placeholder},toggleContributions=${toggleContributions},options=${options}): closeAction → ${closeAction}`);
		this.actionbar.push(closeAction, { icon: true, label: false });

		this.onDidChangeValue = this.findInput.onDidChange;
		consoleObservableLogger.debug(`constructor(container=${container},tree=${tree},contextViewProvider=${contextViewProvider},placeholder=${placeholder},toggleContributions=${toggleContributions},options=${options}): this.onDidChangeValue → ${this.onDidChangeValue}`);
	}

	setToggleState(id: string, checked: boolean): void {
		const toggle = this.toggles.find(toggle => toggle.id === id);
		consoleObservableLogger.debug(`setToggleState(id=${id},checked=${checked}): toggle → ${toggle}`);
		consoleObservableLogger.debug(`setToggleState(id=${id},checked=${checked}): toggle.checked → ${toggle.checked}`);
		if (toggle) {
			consoleObservableLogger.debug(`>>> Entering setToggleState(id=${id},checked=${checked})`);
			toggle.checked = checked;
			consoleObservableLogger.debug(`<<< Exiting setToggleState(id=${id},checked=${checked})`);
		}
	}

	setPlaceHolder(placeHolder: string): void {
		consoleObservableLogger.debug(`>>> Entering setPlaceHolder(placeHolder=${placeHolder})`);
		this.findInput.inputBox.setPlaceHolder(placeHolder);
		consoleObservableLogger.debug(`<<< Exiting setPlaceHolder(placeHolder=${placeHolder})`);
	}

	getHistory(): string[] {
		consoleObservableLogger.debug('>>> Entering getHistory()');
		consoleObservableLogger.debug('<<< Exiting getHistory()');
		return this.findInput.inputBox.getHistory();
	}

	focus() {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.findInput.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	select() {
		consoleObservableLogger.debug('>>> Entering select()');
		this.findInput.select();

		// Reposition to last in history
		this.findInput.inputBox.addToHistory(true);
		consoleObservableLogger.debug('<<< Exiting select()');
	}

	showMessage(message: IMessage): void {
		consoleObservableLogger.debug(`>>> Entering showMessage(message=${message})`);
		this.findInput.showMessage(message);
		consoleObservableLogger.debug(`<<< Exiting showMessage(message=${message})`);
	}

	clearMessage(): void {
		consoleObservableLogger.debug('>>> Entering clearMessage()');
		this.findInput.clearMessage();
		consoleObservableLogger.debug('<<< Exiting clearMessage()');
	}

	override async dispose(): Promise<void> {
		this._onDidDisable.fire();
		this.elements.root.classList.add('disabled');
		await timeout(300);
		super.dispose();
		consoleObservableLogger.debug(`dispose(): this._history → ${this._history}`);
	}
}

enum DefaultTreeToggles {
	Mode = 'mode',
	MatchType = 'matchType',
}

interface IAbstractFindControllerOptions extends IFindWidgetOptions {
	placeholder?: string;
	toggles?: ITreeFindToggleContribution[];
	showNotFoundMessage?: boolean;
	findWidgetContainer?: HTMLElement;
}

export interface IFindControllerOptions extends IAbstractFindControllerOptions {
	defaultFindMode?: TreeFindMode;
	defaultFindMatchType?: TreeFindMatchType;
}

export abstract class AbstractFindController<T, TFilterData> implements IDisposable {

	private _history: string[] | undefined;

	private _pattern = '';
	get pattern(): string { return this._pattern; }
	private previousPattern = '';

	protected readonly toggles: FindToggles;

	private _placeholder: string;
	protected get placeholder(): string { return this._placeholder; }
	protected set placeholder(value: string) {
		consoleObservableLogger.debug(`>>> Entering placeholder(value=${value})`);
		this._placeholder = value;
		this.widget?.setPlaceHolder(value);
	}

	private widget: FindWidget<T, TFilterData> | undefined;

	private readonly _onDidChangePattern = new Emitter<string>();
	readonly onDidChangePattern = this._onDidChangePattern.event;

	private readonly _onDidChangeOpenState = new Emitter<boolean>();
	readonly onDidChangeOpenState = this._onDidChangeOpenState.event;

	private readonly enabledDisposables = new DisposableStore();
	protected readonly disposables = new DisposableStore();

	constructor(
		protected tree: AbstractTree<T, TFilterData, unknown>,
		protected filter: IFindFilter<T>,
		protected readonly contextViewProvider: IContextViewProvider,
		protected readonly options: IAbstractFindControllerOptions = {}
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(tree=${tree},filter=${filter},contextViewProvider=${contextViewProvider},options=${options})`);
		this.toggles = new FindToggles(options.toggles ?? []);
		this._placeholder = options.placeholder ?? localize('type to search', "Type to search");
		consoleObservableLogger.debug(`<<< Exiting constructor(tree=${tree},filter=${filter},contextViewProvider=${contextViewProvider},options=${options})`);
	}

	isOpened(): boolean {
		consoleObservableLogger.debug('>>> Entering isOpened()');
		consoleObservableLogger.debug('<<< Exiting isOpened()');
		return !!this.widget;
	}

	open(): void {
		if (this.widget) {
			consoleObservableLogger.debug('>>> Entering open()');
			this.widget.focus();
			this.widget.select();
			consoleObservableLogger.debug('<<< Exiting open()');
			return;
		}

		const widgetContainer = this.options.findWidgetContainer ?? this.tree.getHTMLElement();
		consoleObservableLogger.debug(`open(): widgetContainer → ${widgetContainer}`);
		if (!this.options.findWidgetContainer) {
			this.tree.updateOptions({ paddingTop: 30 });
		}

		this.widget = new FindWidget(widgetContainer, this.tree, this.contextViewProvider, this.placeholder, this.toggles.states(), { ...this.options, history: this._history });
		this.enabledDisposables.add(this.widget);

		this.widget.onDidChangeValue(this.onDidChangeValue, this, this.enabledDisposables);
		this.widget.onDidDisable(this.close, this, this.enabledDisposables);
		this.widget.onDidToggleChange(this.onDidToggleChange, this, this.enabledDisposables);

		this.widget.focus();

		this.widget.value = this.previousPattern;
		this.widget.select();

		this._onDidChangeOpenState.fire(true);
	}

	close(): void {
		if (!this.widget) {
			consoleObservableLogger.debug('>>> Entering close()');
			consoleObservableLogger.debug('<<< Exiting close()');
			return;
		}

		if (!this.options.findWidgetContainer) {
			this.tree.updateOptions({ paddingTop: 0 });
		}

		this._history = this.widget.getHistory();
		this.widget = undefined;

		this.enabledDisposables.clear();
		consoleObservableLogger.debug(`close(): this.widget → ${this.widget}`);

		this.previousPattern = this.pattern;
		this.onDidChangeValue('');
		consoleObservableLogger.debug(`close(): this.previousPattern → ${this.previousPattern}`);
		this.tree.domFocus();

		this._onDidChangeOpenState.fire(false);
	}

	protected onDidChangeValue(pattern: string): void {
		consoleObservableLogger.debug(`>>> Entering onDidChangeValue(pattern=${pattern})`);
		this._pattern = pattern;
		this._onDidChangePattern.fire(pattern);

		consoleObservableLogger.debug(`onDidChangeValue(pattern=${pattern}): this._pattern → ${this._pattern}`);
		this.filter.pattern = pattern;
		this.applyPattern(pattern);
		consoleObservableLogger.debug(`<<< Exiting onDidChangeValue(pattern=${pattern})`);
	}

	protected abstract applyPattern(pattern: string): void;

	protected onDidToggleChange(e: ITreeFindToggleChangeEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDidToggleChange(e=${e})`);
		this.toggles.set(e.id, e.isChecked);
		consoleObservableLogger.debug(`<<< Exiting onDidToggleChange(e=${e})`);
		consoleObservableLogger.debug(`onDidToggleChange(e=${e}): this.mode → ${this.mode}`);
		consoleObservableLogger.debug(`onDidToggleChange(e=${e}): this.matchType → ${this.matchType}`);
	}

	protected updateToggleState(id: string, checked: boolean): void {
		consoleObservableLogger.debug(`>>> Entering updateToggleState(id=${id},checked=${checked})`);
		this.toggles.set(id, checked);
		this.widget?.setToggleState(id, checked);
		consoleObservableLogger.debug(`<<< Exiting updateToggleState(id=${id},checked=${checked})`);
	}

	protected renderMessage(showNotFound: boolean, warningMessage?: string): void {
		if (showNotFound) {
			consoleObservableLogger.debug(`>>> Entering renderMessage(showNotFound=${showNotFound},warningMessage=${warningMessage})`);
			if (this.tree.options.showNotFoundMessage ?? true) {
				this.widget?.showMessage({ type: MessageType.WARNING, content: warningMessage ?? localize('not found', "No results found.") });
			} else {
				this.widget?.showMessage({ type: MessageType.WARNING });
			consoleObservableLogger.debug(`<<< Exiting renderMessage(showNotFound=${showNotFound},warningMessage=${warningMessage})`);
			}
		} else {
			this.widget?.clearMessage();
		}
	}

	protected alertResults(results: number): void {
		if (!results) {
			consoleObservableLogger.debug(`>>> Entering alertResults(results=${results})`);
			consoleObservableLogger.debug(`<<< Exiting alertResults(results=${results})`);
			alert(localize('replFindNoResults', "No results"));
		} else {
			alert(localize('foundResults', "{0} results", results));
		}
	}

	dispose() {
		this._history = undefined;
		this._onDidChangePattern.dispose();
		this.enabledDisposables.dispose();
		this.disposables.dispose();
	}
}

export class FindController<T, TFilterData> extends AbstractFindController<T, TFilterData> {

	get mode(): TreeFindMode { return this.toggles.get(DefaultTreeToggles.Mode) ? TreeFindMode.Filter : TreeFindMode.Highlight; }
	set mode(mode: TreeFindMode) {
		consoleObservableLogger.debug(`>>> Entering mode(mode=${mode})`);
		if (mode === this.mode) {
			return;
		}

		const isFilterMode = mode === TreeFindMode.Filter;
		this.updateToggleState(DefaultTreeToggles.Mode, isFilterMode);
		this.placeholder = isFilterMode ? localize('type to filter', "Type to filter") : localize('type to search', "Type to search");

		this.filter.findMode = mode;
		this.tree.refilter();
		this.render();
		this._onDidChangeMode.fire(mode);
		consoleObservableLogger.debug(`<<< Exiting mode(mode=${mode})`);
	}

	get matchType(): TreeFindMatchType { return this.toggles.get(DefaultTreeToggles.MatchType) ? TreeFindMatchType.Fuzzy : TreeFindMatchType.Contiguous; }
	set matchType(matchType: TreeFindMatchType) {
		consoleObservableLogger.debug(`>>> Entering matchType(matchType=${matchType})`);
		if (matchType === this.matchType) {
			return;
		}

		this.updateToggleState(DefaultTreeToggles.MatchType, matchType === TreeFindMatchType.Fuzzy);

		this.filter.findMatchType = matchType;
		this.tree.refilter();
		this.render();
		this._onDidChangeMatchType.fire(matchType);
		consoleObservableLogger.debug(`<<< Exiting matchType(matchType=${matchType})`);
	}

	private readonly _onDidChangeMode = new Emitter<TreeFindMode>();
	readonly onDidChangeMode = this._onDidChangeMode.event;

	private readonly _onDidChangeMatchType = new Emitter<TreeFindMatchType>();
	readonly onDidChangeMatchType = this._onDidChangeMatchType.event;

	constructor(
		tree: AbstractTree<T, TFilterData, unknown>,
		protected override filter: FindFilter<T>,
		contextViewProvider: IContextViewProvider,
		options: IFindControllerOptions = {}
	) {
		const defaultFindMode = options.defaultFindMode ?? TreeFindMode.Highlight;
		const defaultFindMatchType = options.defaultFindMatchType ?? TreeFindMatchType.Fuzzy;

		const toggleContributions: ITreeFindToggleContribution[] = [{
			id: DefaultTreeToggles.Mode,
			icon: Codicon.listFilter,
			title: localize('filter', "Filter"),
			isChecked: defaultFindMode === TreeFindMode.Filter,
		}, {
			id: DefaultTreeToggles.MatchType,
			icon: Codicon.searchFuzzy,
			title: localize('fuzzySearch', "Fuzzy Match"),
			isChecked: defaultFindMatchType === TreeFindMatchType.Fuzzy,
		}];

		filter.findMatchType = defaultFindMatchType;
		consoleObservableLogger.debug(`constructor(tree=${tree},filter=${filter},contextViewProvider=${contextViewProvider},options=${options}): filter.findMatchType → ${filter.findMatchType}`);
		consoleObservableLogger.debug(`constructor(tree=${tree},filter=${filter},contextViewProvider=${contextViewProvider},options=${options}): filter.findMode → ${filter.findMode}`);
		filter.findMode = defaultFindMode;

		super(tree, filter, contextViewProvider, { ...options, toggles: toggleContributions });

		this.disposables.add(this.tree.onDidChangeModel(() => {
			if (!this.isOpened()) {
				return;
			}

			if (this.pattern.length !== 0) {
				this.tree.refilter();
			}

			this.render();
		}));

		this.disposables.add(this.tree.onWillRefilter(() => this.filter.reset()));
	}

	updateOptions(optionsUpdate: IAbstractTreeOptionsUpdate<T> = {}): void {
		if (optionsUpdate.defaultFindMode !== undefined) {
			consoleObservableLogger.debug(`>>> Entering updateOptions(optionsUpdate=${optionsUpdate})`);
			this.mode = optionsUpdate.defaultFindMode;
		}

		if (optionsUpdate.defaultFindMatchType !== undefined) {
			this.matchType = optionsUpdate.defaultFindMatchType;
		}
		consoleObservableLogger.debug(`updateOptions(optionsUpdate=${optionsUpdate}): this.paddingTop → ${this.paddingTop}`);
		consoleObservableLogger.debug(`updateOptions(optionsUpdate=${optionsUpdate}): this.stickyScrollMaxItemCount → ${this.stickyScrollMaxItemCount}`);
	}

	protected applyPattern(pattern: string): void {
		this.tree.refilter();

		if (pattern) {
			consoleObservableLogger.debug(`>>> Entering applyPattern(pattern=${pattern})`);
			consoleObservableLogger.debug(`<<< Exiting applyPattern(pattern=${pattern})`);
			this.tree.focusNext(0, true, undefined, (node) => !FuzzyScore.isDefault(node.filterData as unknown as FuzzyScore));
		}

		const focus = this.tree.getFocus();

		if (focus.length > 0) {
			const element = focus[0];

			if (this.tree.getRelativeTop(element) === null) {
				this.tree.reveal(element, 0.5);
			}
		}

		this.render();
	}

	shouldAllowFocus(node: ITreeNode<T, TFilterData>): boolean {
		if (!this.isOpened() || !this.pattern) {
			consoleObservableLogger.debug(`>>> Entering shouldAllowFocus(node=${node})`);
			consoleObservableLogger.debug(`<<< Exiting shouldAllowFocus(node=${node})`);
			return true;
		}

		if (this.filter.totalCount > 0 && this.filter.matchCount <= 1) {
			return true;
		}

		return !FuzzyScore.isDefault(node.filterData as unknown as FuzzyScore);
	}

	protected override onDidToggleChange(e: ITreeFindToggleChangeEvent): void {
		if (e.id === DefaultTreeToggles.Mode) {
			this.mode = e.isChecked ? TreeFindMode.Filter : TreeFindMode.Highlight;
		} else if (e.id === DefaultTreeToggles.MatchType) {
			this.matchType = e.isChecked ? TreeFindMatchType.Fuzzy : TreeFindMatchType.Contiguous;
		}
	}

	protected render(): void {
		const noMatches = this.filter.matchCount === 0 && this.filter.totalCount > 0;
		const showNotFound = noMatches && this.pattern.length > 0;

		this.renderMessage(showNotFound);

		if (this.pattern.length) {
			consoleObservableLogger.debug('>>> Entering render()');
			this.alertResults(this.filter.matchCount);
			consoleObservableLogger.debug('<<< Exiting render()');
		}
	}
}

export interface StickyScrollNode<T, TFilterData> {
	readonly node: ITreeNode<T, TFilterData>;
	readonly startIndex: number;
	readonly endIndex: number;
	readonly height: number;
	readonly position: number;
}

function stickyScrollNodeStateEquals<T, TFilterData>(node1: StickyScrollNode<T, TFilterData>, node2: StickyScrollNode<T, TFilterData>) {
	return node1.position === node2.position && stickyScrollNodeEquals(node1, node2);
}

function stickyScrollNodeEquals<T, TFilterData>(node1: StickyScrollNode<T, TFilterData>, node2: StickyScrollNode<T, TFilterData>) {
	return node1.node.element === node2.node.element &&
		node1.startIndex === node2.startIndex &&
		node1.height === node2.height &&
		node1.endIndex === node2.endIndex;
}

class StickyScrollState<T, TFilterData, TRef> {

	constructor(
		readonly stickyNodes: StickyScrollNode<T, TFilterData>[] = []
	) { }

	get count(): number { return this.stickyNodes.length; }

	equal(state: StickyScrollState<T, TFilterData, TRef>): boolean {
		consoleObservableLogger.debug(`>>> Entering equal(state=${state})`);
		consoleObservableLogger.debug(`<<< Exiting equal(state=${state})`);
		return equals(this.stickyNodes, state.stickyNodes, stickyScrollNodeStateEquals);
	}

	contains(element: ITreeNode<T, TFilterData>): boolean {
		consoleObservableLogger.debug(`>>> Entering contains(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting contains(element=${element})`);
		return this.stickyNodes.some(node => node.node.element === element.element);
	}

	lastNodePartiallyVisible(): boolean {
		if (this.count === 0) {
			consoleObservableLogger.debug('>>> Entering lastNodePartiallyVisible()');
			consoleObservableLogger.debug('<<< Exiting lastNodePartiallyVisible()');
			return false;
		}

		const lastStickyNode = this.stickyNodes[this.count - 1];
		if (this.count === 1) {
			return lastStickyNode.position !== 0;
		}

		const secondLastStickyNode = this.stickyNodes[this.count - 2];
		return secondLastStickyNode.position + secondLastStickyNode.height !== lastStickyNode.position;
	}

	animationStateChanged(previousState: StickyScrollState<T, TFilterData, TRef>): boolean {
		if (!equals(this.stickyNodes, previousState.stickyNodes, stickyScrollNodeEquals)) {
			consoleObservableLogger.debug(`>>> Entering animationStateChanged(previousState=${previousState})`);
			consoleObservableLogger.debug(`<<< Exiting animationStateChanged(previousState=${previousState})`);
			return false;
		}

		if (this.count === 0) {
			return false;
		}

		const lastStickyNode = this.stickyNodes[this.count - 1];
		const previousLastStickyNode = previousState.stickyNodes[previousState.count - 1];

		return lastStickyNode.position !== previousLastStickyNode.position;
	}
}

export interface IStickyScrollDelegate<T, TFilterData> {
	constrainStickyScrollNodes(stickyNodes: StickyScrollNode<T, TFilterData>[], stickyScrollMaxItemCount: number, maxWidgetHeight: number): StickyScrollNode<T, TFilterData>[];
}

class DefaultStickyScrollDelegate<T, TFilterData> implements IStickyScrollDelegate<T, TFilterData> {

	constrainStickyScrollNodes(stickyNodes: StickyScrollNode<T, TFilterData>[], stickyScrollMaxItemCount: number, maxWidgetHeight: number): StickyScrollNode<T, TFilterData>[] {

		for (let i = 0; i < stickyNodes.length; i++) {
			consoleObservableLogger.debug(`>>> Entering constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight})`);
			const stickyNode = stickyNodes[i];
			const stickyNodeBottom = stickyNode.position + stickyNode.height;
			if (stickyNodeBottom > maxWidgetHeight || i >= stickyScrollMaxItemCount) {
				return stickyNodes.slice(0, i);
			consoleObservableLogger.debug(`<<< Exiting constrainStickyScrollNodes(stickyNodes=${stickyNodes},stickyScrollMaxItemCount=${stickyScrollMaxItemCount},maxWidgetHeight=${maxWidgetHeight})`);
			}
		}

		return stickyNodes;
	}
}

class StickyScrollController<T, TFilterData, TRef> extends Disposable {

	readonly onDidChangeHasFocus: Event<boolean>;
	readonly onContextMenu: Event<ITreeContextMenuEvent<T>>;

	private readonly stickyScrollDelegate: IStickyScrollDelegate<T, TFilterData>;

	private stickyScrollMaxItemCount: number;
	private readonly maxWidgetViewRatio = 0.4;

	private readonly _widget: StickyScrollWidget<T, TFilterData, TRef>;

	private paddingTop: number;

	constructor(
		private readonly tree: AbstractTree<T, TFilterData, TRef>,
		private readonly model: ITreeModel<T, TFilterData, TRef>,
		private readonly view: List<ITreeNode<T, TFilterData>>,
		renderers: TreeRenderer<T, TFilterData, TRef, unknown>[],
		private readonly treeDelegate: IListVirtualDelegate<ITreeNode<T, TFilterData>>,
		options: IAbstractTreeOptions<T, TFilterData> = {},
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options})`);

		const stickyScrollOptions = this.validateStickySettings(options);
		consoleObservableLogger.debug(`constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options}): stickyScrollOptions → ${stickyScrollOptions}`);
		this.stickyScrollMaxItemCount = stickyScrollOptions.stickyScrollMaxItemCount;

		this.stickyScrollDelegate = options.stickyScrollDelegate ?? new DefaultStickyScrollDelegate();
		consoleObservableLogger.debug(`constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options}): this.stickyScrollMaxItemCount → ${this.stickyScrollMaxItemCount}`);
		this.paddingTop = options.paddingTop ?? 0;

		this._widget = this._register(new StickyScrollWidget(view.getScrollableElement(), view, tree, renderers, treeDelegate, options.accessibilityProvider));
		this.onDidChangeHasFocus = this._widget.onDidChangeHasFocus;
		this.onContextMenu = this._widget.onContextMenu;
		consoleObservableLogger.debug(`constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options}): this.paddingTop → ${this.paddingTop}`);

		this._register(view.onDidScroll(() => this.update()));
		this._register(view.onDidChangeContentHeight(() => this.update()));
		consoleObservableLogger.debug(`constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options}): this.onDidChangeHasFocus → ${this.onDidChangeHasFocus}`);
		this._register(tree.onDidChangeCollapseState(() => this.update()));
		this._register(model.onDidSpliceRenderedNodes((e) => {
			consoleObservableLogger.debug(`constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options}): this.onContextMenu → ${this.onContextMenu}`);
			const state = this._widget.state;
			if (!state) {
				return;
			}

			// If a sticky node is removed, recompute the state
			const hasRemovedStickyNode = e.deleteCount > 0 && state.stickyNodes.some(stickyNode => !this.model.has(this.model.getNodeLocation(stickyNode.node)));
			consoleObservableLogger.debug(`constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options}): hasRemovedStickyNode → ${hasRemovedStickyNode}`);
			if (hasRemovedStickyNode) {
				this.update();
				return;
			}

			// If a sticky node is updated, rerender the widget
			const shouldRerenderStickyNodes = state.stickyNodes.some(stickyNode => {
				const listIndex = this.model.getListIndex(this.model.getNodeLocation(stickyNode.node));
				return listIndex >= e.start && listIndex < e.start + e.deleteCount && state.contains(stickyNode.node);
			});

			if (shouldRerenderStickyNodes) {
				this._widget.rerender();
			}
		}));

		this.update();
		consoleObservableLogger.debug(`<<< Exiting constructor(tree=${tree},model=${model},view=${view},renderers=${renderers},treeDelegate=${treeDelegate},options=${options})`);
	}

	get height(): number {
		return this._widget.height;
	}

	get count(): number {
		return this._widget.count;
	}

	getNode(node: ITreeNode<T, TFilterData>): StickyScrollNode<T, TFilterData> | undefined {
		consoleObservableLogger.debug(`>>> Entering getNode(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting getNode(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting getNode(location=${location})`);
		return this._widget.getNode(node);
	}

	private getNodeAtHeight(height: number): ITreeNode<T, TFilterData> | undefined {
		let index;
		if (height === 0) {
			consoleObservableLogger.debug(`>>> Entering getNodeAtHeight(height=${height})`);
			consoleObservableLogger.debug(`<<< Exiting getNodeAtHeight(height=${height})`);
			index = this.view.firstVisibleIndex;
		} else {
			index = this.view.indexAt(height + this.view.scrollTop);
		}

		if (index < 0 || index >= this.view.length) {
			return undefined;
		}

		return this.view.element(index);
	}

	private update() {
		consoleObservableLogger.debug('>>> Entering update()');
		const firstVisibleNode = this.getNodeAtHeight(this.paddingTop);

		consoleObservableLogger.debug(`update(): firstVisibleNode → ${firstVisibleNode}`);
		// Don't render anything if there are no elements
		if (!firstVisibleNode || this.tree.scrollTop <= this.paddingTop || this.view.renderHeight === 0) {
			this._widget.setState(undefined);
			return;
		}

		const stickyState = this.findStickyState(firstVisibleNode);
		this._widget.setState(stickyState);
		consoleObservableLogger.debug(`update(): stickyState → ${stickyState}`);
	}

	private findStickyState(firstVisibleNode: ITreeNode<T, TFilterData>): StickyScrollState<T, TFilterData, TRef> | undefined {
		const stickyNodes: StickyScrollNode<T, TFilterData>[] = [];
		let firstVisibleNodeUnderWidget: ITreeNode<T, TFilterData> | undefined = firstVisibleNode;
		let stickyNodesHeight = 0;

		let nextStickyNode = this.getNextStickyNode(firstVisibleNodeUnderWidget, undefined, stickyNodesHeight);
		consoleObservableLogger.debug(`findStickyState(firstVisibleNode=${firstVisibleNode}): nextStickyNode → ${nextStickyNode}`);
		while (nextStickyNode) {
		consoleObservableLogger.debug(`>>> Entering findStickyState(firstVisibleNode=${firstVisibleNode})`);

			stickyNodes.push(nextStickyNode);
			stickyNodesHeight += nextStickyNode.height;

			if (stickyNodes.length <= this.stickyScrollMaxItemCount) {
				firstVisibleNodeUnderWidget = this.getNextVisibleNode(nextStickyNode);
				if (!firstVisibleNodeUnderWidget) {
					break;
				}
			}

			nextStickyNode = this.getNextStickyNode(firstVisibleNodeUnderWidget, nextStickyNode.node, stickyNodesHeight);
		}

		const contrainedStickyNodes = this.constrainStickyNodes(stickyNodes);
		consoleObservableLogger.debug(`findStickyState(firstVisibleNode=${firstVisibleNode}): contrainedStickyNodes → ${contrainedStickyNodes}`);
		return contrainedStickyNodes.length ? new StickyScrollState(contrainedStickyNodes) : undefined;
	}

	private getNextVisibleNode(previousStickyNode: StickyScrollNode<T, TFilterData>): ITreeNode<T, TFilterData> | undefined {
		consoleObservableLogger.debug(`>>> Entering getNextVisibleNode(previousStickyNode=${previousStickyNode})`);
		consoleObservableLogger.debug(`<<< Exiting getNextVisibleNode(previousStickyNode=${previousStickyNode})`);
		return this.getNodeAtHeight(previousStickyNode.position + previousStickyNode.height);
	}

	private getNextStickyNode(firstVisibleNodeUnderWidget: ITreeNode<T, TFilterData>, previousStickyNode: ITreeNode<T, TFilterData> | undefined, stickyNodesHeight: number): StickyScrollNode<T, TFilterData> | undefined {
		const nextStickyNode = this.getAncestorUnderPrevious(firstVisibleNodeUnderWidget, previousStickyNode);
		consoleObservableLogger.debug(`getNextStickyNode(firstVisibleNodeUnderWidget=${firstVisibleNodeUnderWidget},previousStickyNode=${previousStickyNode},stickyNodesHeight=${stickyNodesHeight}): nextStickyNode → ${nextStickyNode}`);
		if (!nextStickyNode) {
			consoleObservableLogger.debug(`>>> Entering getNextStickyNode(firstVisibleNodeUnderWidget=${firstVisibleNodeUnderWidget},previousStickyNode=${previousStickyNode},stickyNodesHeight=${stickyNodesHeight})`);
			consoleObservableLogger.debug(`<<< Exiting getNextStickyNode(firstVisibleNodeUnderWidget=${firstVisibleNodeUnderWidget},previousStickyNode=${previousStickyNode},stickyNodesHeight=${stickyNodesHeight})`);
			return undefined;
		}

		if (nextStickyNode === firstVisibleNodeUnderWidget) {
			if (!this.nodeIsUncollapsedParent(firstVisibleNodeUnderWidget)) {
				return undefined;
			}

			if (this.nodeTopAlignsWithStickyNodesBottom(firstVisibleNodeUnderWidget, stickyNodesHeight)) {
				return undefined;
			}
		}

		return this.createStickyScrollNode(nextStickyNode, stickyNodesHeight);
	}

	private nodeTopAlignsWithStickyNodesBottom(node: ITreeNode<T, TFilterData>, stickyNodesHeight: number): boolean {
		consoleObservableLogger.debug(`>>> Entering nodeTopAlignsWithStickyNodesBottom(node=${node},stickyNodesHeight=${stickyNodesHeight})`);
		const nodeIndex = this.getNodeIndex(node);
		consoleObservableLogger.debug(`nodeTopAlignsWithStickyNodesBottom(node=${node},stickyNodesHeight=${stickyNodesHeight}): nodeIndex → ${nodeIndex}`);
		const elementTop = this.view.getElementTop(nodeIndex);
		consoleObservableLogger.debug(`nodeTopAlignsWithStickyNodesBottom(node=${node},stickyNodesHeight=${stickyNodesHeight}): elementTop → ${elementTop}`);
		const stickyPosition = stickyNodesHeight;
		consoleObservableLogger.debug(`<<< Exiting nodeTopAlignsWithStickyNodesBottom(node=${node},stickyNodesHeight=${stickyNodesHeight})`);
		return this.view.scrollTop === elementTop - stickyPosition;
	}

	private createStickyScrollNode(node: ITreeNode<T, TFilterData>, currentStickyNodesHeight: number): StickyScrollNode<T, TFilterData> {
		consoleObservableLogger.debug(`>>> Entering createStickyScrollNode(node=${node},currentStickyNodesHeight=${currentStickyNodesHeight})`);
		const height = this.treeDelegate.getHeight(node);
		consoleObservableLogger.debug(`createStickyScrollNode(node=${node},currentStickyNodesHeight=${currentStickyNodesHeight}): height → ${height}`);
		const { startIndex, endIndex } = this.getNodeRange(node);

		const position = this.calculateStickyNodePosition(endIndex, currentStickyNodesHeight, height);
		consoleObservableLogger.debug(`createStickyScrollNode(node=${node},currentStickyNodesHeight=${currentStickyNodesHeight}): position → ${position}`);

		consoleObservableLogger.debug(`<<< Exiting createStickyScrollNode(node=${node},currentStickyNodesHeight=${currentStickyNodesHeight})`);
		return { node, position, height, startIndex, endIndex };
	}

	private getAncestorUnderPrevious(node: ITreeNode<T, TFilterData>, previousAncestor: ITreeNode<T, TFilterData> | undefined = undefined): ITreeNode<T, TFilterData> | undefined {
		let currentAncestor: ITreeNode<T, TFilterData> = node;
		let parentOfcurrentAncestor: ITreeNode<T, TFilterData> | undefined = this.getParentNode(currentAncestor);

		while (parentOfcurrentAncestor) {
			consoleObservableLogger.debug(`>>> Entering getAncestorUnderPrevious(node=${node},previousAncestor=${previousAncestor})`);
			if (parentOfcurrentAncestor === previousAncestor) {
				return currentAncestor;
			}
			currentAncestor = parentOfcurrentAncestor;
			consoleObservableLogger.debug(`<<< Exiting getAncestorUnderPrevious(node=${node},previousAncestor=${previousAncestor})`);
			parentOfcurrentAncestor = this.getParentNode(currentAncestor);
		}

		if (previousAncestor === undefined) {
			return currentAncestor;
		}

		return undefined;
	}

	private calculateStickyNodePosition(lastDescendantIndex: number, stickyRowPositionTop: number, stickyNodeHeight: number): number {
		let lastChildRelativeTop = this.view.getRelativeTop(lastDescendantIndex);
		consoleObservableLogger.debug(`calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight}): lastChildRelativeTop → ${lastChildRelativeTop}`);

		// If the last descendant is only partially visible at the top of the view, getRelativeTop() returns null
		// In that case, utilize the next node's relative top to calculate the sticky node's position
		if (lastChildRelativeTop === null && this.view.firstVisibleIndex === lastDescendantIndex && lastDescendantIndex + 1 < this.view.length) {
			consoleObservableLogger.debug(`>>> Entering calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight})`);
			const nodeHeight = this.treeDelegate.getHeight(this.view.element(lastDescendantIndex));
			const nextNodeRelativeTop = this.view.getRelativeTop(lastDescendantIndex + 1);
			consoleObservableLogger.debug(`calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight}): nodeHeight → ${nodeHeight}`);
			consoleObservableLogger.debug(`calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight}): nextNodeRelativeTop → ${nextNodeRelativeTop}`);
			consoleObservableLogger.debug(`<<< Exiting calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight})`);
			lastChildRelativeTop = nextNodeRelativeTop ? nextNodeRelativeTop - nodeHeight / this.view.renderHeight : null;
		}

		if (lastChildRelativeTop === null) {
			return stickyRowPositionTop;
		}

		const lastChildNode = this.view.element(lastDescendantIndex);
		consoleObservableLogger.debug(`calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight}): lastChildNode → ${lastChildNode}`);
		const lastChildHeight = this.treeDelegate.getHeight(lastChildNode);
		consoleObservableLogger.debug(`calculateStickyNodePosition(lastDescendantIndex=${lastDescendantIndex},stickyRowPositionTop=${stickyRowPositionTop},stickyNodeHeight=${stickyNodeHeight}): lastChildHeight → ${lastChildHeight}`);
		const topOfLastChild = lastChildRelativeTop * this.view.renderHeight;
		const bottomOfLastChild = topOfLastChild + lastChildHeight;

		if (stickyRowPositionTop + stickyNodeHeight > bottomOfLastChild && stickyRowPositionTop <= bottomOfLastChild) {
			return bottomOfLastChild - stickyNodeHeight;
		}

		return stickyRowPositionTop;
	}

	private constrainStickyNodes(stickyNodes: StickyScrollNode<T, TFilterData>[]): StickyScrollNode<T, TFilterData>[] {
		if (stickyNodes.length === 0) {
			consoleObservableLogger.debug(`>>> Entering constrainStickyNodes(stickyNodes=${stickyNodes})`);
			consoleObservableLogger.debug(`<<< Exiting constrainStickyNodes(stickyNodes=${stickyNodes})`);
			return [];
		}

		// Check if sticky nodes need to be constrained
		const maximumStickyWidgetHeight = this.view.renderHeight * this.maxWidgetViewRatio;
		const lastStickyNode = stickyNodes[stickyNodes.length - 1];
		if (stickyNodes.length <= this.stickyScrollMaxItemCount && lastStickyNode.position + lastStickyNode.height <= maximumStickyWidgetHeight) {
			return stickyNodes;
		}

		// constrain sticky nodes
		const constrainedStickyNodes = this.stickyScrollDelegate.constrainStickyScrollNodes(stickyNodes, this.stickyScrollMaxItemCount, maximumStickyWidgetHeight);
		consoleObservableLogger.debug(`constrainStickyNodes(stickyNodes=${stickyNodes}): constrainedStickyNodes → ${constrainedStickyNodes}`);

		if (!constrainedStickyNodes.length) {
			return [];
		}

		// Validate constraints
		const lastConstrainedStickyNode = constrainedStickyNodes[constrainedStickyNodes.length - 1];
		if (constrainedStickyNodes.length > this.stickyScrollMaxItemCount || lastConstrainedStickyNode.position + lastConstrainedStickyNode.height > maximumStickyWidgetHeight) {
			throw new Error('stickyScrollDelegate violates constraints');
		}

		return constrainedStickyNodes;
	}

	private getParentNode(node: ITreeNode<T, TFilterData>): ITreeNode<T, TFilterData> | undefined {
		consoleObservableLogger.debug(`>>> Entering getParentNode(node=${node})`);
		const nodeLocation = this.model.getNodeLocation(node);
		consoleObservableLogger.debug(`getParentNode(node=${node}): nodeLocation → ${nodeLocation}`);
		const parentLocation = this.model.getParentNodeLocation(nodeLocation);
		consoleObservableLogger.debug(`getParentNode(node=${node}): parentLocation → ${parentLocation}`);
		consoleObservableLogger.debug(`<<< Exiting getParentNode(node=${node})`);
		return parentLocation ? this.model.getNode(parentLocation) : undefined;
	}

	private nodeIsUncollapsedParent(node: ITreeNode<T, TFilterData>): boolean {
		consoleObservableLogger.debug(`>>> Entering nodeIsUncollapsedParent(node=${node})`);
		const nodeLocation = this.model.getNodeLocation(node);
		consoleObservableLogger.debug(`nodeIsUncollapsedParent(node=${node}): nodeLocation → ${nodeLocation}`);
		consoleObservableLogger.debug(`<<< Exiting nodeIsUncollapsedParent(node=${node})`);
		return this.model.getListRenderCount(nodeLocation) > 1;
	}

	private getNodeIndex(node: ITreeNode<T, TFilterData>): number {
		consoleObservableLogger.debug(`>>> Entering getNodeIndex(node=${node})`);
		const nodeLocation = this.model.getNodeLocation(node);
		consoleObservableLogger.debug(`getNodeIndex(node=${node}): nodeLocation → ${nodeLocation}`);
		const nodeIndex = this.model.getListIndex(nodeLocation);
		consoleObservableLogger.debug(`getNodeIndex(node=${node}): nodeIndex → ${nodeIndex}`);
		consoleObservableLogger.debug(`<<< Exiting getNodeIndex(node=${node})`);
		return nodeIndex;
	}

	private getNodeRange(node: ITreeNode<T, TFilterData>): { startIndex: number; endIndex: number } {
		const nodeLocation = this.model.getNodeLocation(node);
		consoleObservableLogger.debug(`getNodeRange(node=${node}): nodeLocation → ${nodeLocation}`);
		const startIndex = this.model.getListIndex(nodeLocation);
		consoleObservableLogger.debug(`getNodeRange(node=${node}): startIndex → ${startIndex}`);

		if (startIndex < 0) {
			consoleObservableLogger.debug(`>>> Entering getNodeRange(node=${node})`);
			consoleObservableLogger.debug(`<<< Exiting getNodeRange(node=${node})`);
			throw new Error('Node not found in tree');
		}

		const renderCount = this.model.getListRenderCount(nodeLocation);
		consoleObservableLogger.debug(`getNodeRange(node=${node}): renderCount → ${renderCount}`);
		const endIndex = startIndex + renderCount - 1;

		return { startIndex, endIndex };
	}

	nodePositionTopBelowWidget(node: ITreeNode<T, TFilterData>): number {
		const ancestors = [];
		let currentAncestor = this.getParentNode(node);
		consoleObservableLogger.debug(`nodePositionTopBelowWidget(node=${node}): currentAncestor → ${currentAncestor}`);
		while (currentAncestor) {
			consoleObservableLogger.debug(`>>> Entering nodePositionTopBelowWidget(node=${node})`);
			ancestors.push(currentAncestor);
			consoleObservableLogger.debug(`<<< Exiting nodePositionTopBelowWidget(node=${node})`);
			currentAncestor = this.getParentNode(currentAncestor);
		}

		let widgetHeight = 0;
		for (let i = 0; i < ancestors.length && i < this.stickyScrollMaxItemCount; i++) {
			widgetHeight += this.treeDelegate.getHeight(ancestors[i]);
		}
		return widgetHeight;
	}

	getFocus(): T | undefined {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		consoleObservableLogger.debug('<<< Exiting getFocus()');
		return this._widget.getFocus();
	}

	domFocus(): void {
		consoleObservableLogger.debug('>>> Entering domFocus()');
		this._widget.domFocus();
		consoleObservableLogger.debug('<<< Exiting domFocus()');
	}

	// Whether sticky scroll was the last focused part in the tree or not
	focusedLast(): boolean {
		consoleObservableLogger.debug('>>> Entering focusedLast()');
		consoleObservableLogger.debug('<<< Exiting focusedLast()');
		return this._widget.focusedLast();
	}

	updateOptions(optionsUpdate: IAbstractTreeOptionsUpdate<T> = {}): void {
		if (optionsUpdate.paddingTop !== undefined) {
			this.paddingTop = optionsUpdate.paddingTop;
		}

		if (optionsUpdate.stickyScrollMaxItemCount !== undefined) {
			const validatedOptions = this.validateStickySettings(optionsUpdate);
			consoleObservableLogger.debug(`updateOptions(optionsUpdate=${optionsUpdate}): validatedOptions → ${validatedOptions}`);
			if (this.stickyScrollMaxItemCount !== validatedOptions.stickyScrollMaxItemCount) {
				this.stickyScrollMaxItemCount = validatedOptions.stickyScrollMaxItemCount;
				this.update();
			}
		}
		consoleObservableLogger.debug(`updateOptions(optionsUpdate=${optionsUpdate}): this._options → ${this._options}`);
	}

	validateStickySettings(options: IAbstractTreeOptionsUpdate<T>): { stickyScrollMaxItemCount: number } {
		let stickyScrollMaxItemCount = 7;
		consoleObservableLogger.debug(`validateStickySettings(options=${options}): stickyScrollMaxItemCount → ${stickyScrollMaxItemCount}`);
		if (typeof options.stickyScrollMaxItemCount === 'number') {
			consoleObservableLogger.debug(`>>> Entering validateStickySettings(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting validateStickySettings(options=${options})`);
			stickyScrollMaxItemCount = Math.max(options.stickyScrollMaxItemCount, 1);
		}
		return { stickyScrollMaxItemCount };
	}
}

class StickyScrollWidget<T, TFilterData, TRef> implements IDisposable {

	private readonly _rootDomNode: HTMLElement;
	private _previousState: StickyScrollState<T, TFilterData, TRef> | undefined;
	private _previousElements: HTMLElement[] = [];
	private readonly _previousStateDisposables: DisposableStore = new DisposableStore();
	get state(): StickyScrollState<T, TFilterData, TRef> | undefined { return this._previousState; }

	private stickyScrollFocus: StickyScrollFocus<T, TFilterData, TRef>;
	readonly onDidChangeHasFocus: Event<boolean>;
	readonly onContextMenu: Event<ITreeContextMenuEvent<T>>;

	constructor(
		container: HTMLElement,
		private readonly view: List<ITreeNode<T, TFilterData>>,
		private readonly tree: AbstractTree<T, TFilterData, TRef>,
		private readonly treeRenderers: TreeRenderer<T, TFilterData, TRef, unknown>[],
		private readonly treeDelegate: IListVirtualDelegate<ITreeNode<T, TFilterData>>,
		private readonly accessibilityProvider: IListAccessibilityProvider<T> | undefined,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(container=${container},view=${view},tree=${tree},treeRenderers=${treeRenderers},treeDelegate=${treeDelegate},accessibilityProvider=${accessibilityProvider})`);

		this._rootDomNode = $('.monaco-tree-sticky-container.empty');
		container.appendChild(this._rootDomNode);

		const shadow = $('.monaco-tree-sticky-container-shadow');
		consoleObservableLogger.debug(`constructor(container=${container},view=${view},tree=${tree},treeRenderers=${treeRenderers},treeDelegate=${treeDelegate},accessibilityProvider=${accessibilityProvider}): shadow → ${shadow}`);
		this._rootDomNode.appendChild(shadow);

		this.stickyScrollFocus = new StickyScrollFocus(this._rootDomNode, view);
		this.onDidChangeHasFocus = this.stickyScrollFocus.onDidChangeHasFocus;
		this.onContextMenu = this.stickyScrollFocus.onContextMenu;
		consoleObservableLogger.debug(`constructor(container=${container},view=${view},tree=${tree},treeRenderers=${treeRenderers},treeDelegate=${treeDelegate},accessibilityProvider=${accessibilityProvider}): this.onContextMenu → ${this.onContextMenu}`);
	}

	get height(): number {
		if (!this._previousState) {
			return 0;
		}
		const lastElement = this._previousState.stickyNodes[this._previousState.count - 1];
		return lastElement.position + lastElement.height;
	}

	get count(): number {
		return this._previousState?.count ?? 0;
	}

	getNode(node: ITreeNode<T, TFilterData>): StickyScrollNode<T, TFilterData> | undefined {
		return this._previousState?.stickyNodes.find(stickyNode => stickyNode.node === node);
	}

	setState(state: StickyScrollState<T, TFilterData, TRef> | undefined): void {

		const wasVisible = !!this._previousState && this._previousState.count > 0;
		const isVisible = !!state && state.count > 0;

		// If state has not changed, do nothing
		if ((!wasVisible && !isVisible) || (wasVisible && isVisible && this._previousState!.equal(state))) {
			consoleObservableLogger.debug(`>>> Entering setState(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting setState(state=${state})`);
			return;
		}

		// Update visibility of the widget if changed
		if (wasVisible !== isVisible) {
			this.setVisible(isVisible);
		}

		if (!isVisible) {
			this._previousState = undefined;
			this._previousElements = [];
			consoleObservableLogger.debug(`setState(state=${state}): this._previousState → ${this._previousState}`);
			this._previousStateDisposables.clear();
		consoleObservableLogger.debug(`setState(state=${state}): this._previousElements → ${this._previousElements}`);
			return;
		}

		const lastStickyNode = state.stickyNodes[state.count - 1];

		// If the new state is only a change in the last node's position, update the position of the last element
		if (this._previousState && state.animationStateChanged(this._previousState)) {
			this._previousElements[this._previousState.count - 1].style.top = `${lastStickyNode.position}px`;
		}
		// create new dom elements
		else {
			this.renderState(state);
		}

		this._previousState = state;

		// Set the height of the widget to the bottom of the last sticky node
		this._rootDomNode.style.height = `${lastStickyNode.position + lastStickyNode.height}px`;
	}

	private renderState(state: StickyScrollState<T, TFilterData, TRef>): void {
		this._previousStateDisposables.clear();

		const elements = Array(state.count);
		consoleObservableLogger.debug(`renderState(state=${state}): elements → ${elements}`);
		for (let stickyIndex = state.count - 1; stickyIndex >= 0; stickyIndex--) {
			consoleObservableLogger.debug(`>>> Entering renderState(state=${state})`);
			const stickyNode = state.stickyNodes[stickyIndex];

			const { element, disposable } = this.createElement(stickyNode, stickyIndex, state.count);
			elements[stickyIndex] = element;

			this._rootDomNode.appendChild(element);
			this._previousStateDisposables.add(disposable);
		}

		this.stickyScrollFocus.updateElements(elements, state);

		this._previousElements = elements;
		consoleObservableLogger.debug(`renderState(state=${state}): this._previousElements → ${this._previousElements}`);
	}

	rerender(): void {
		if (this._previousState) {
			consoleObservableLogger.debug('>>> Entering rerender()');
			this.renderState(this._previousState);
			consoleObservableLogger.debug('<<< Exiting rerender()');
		}
	}

	private createElement(stickyNode: StickyScrollNode<T, TFilterData>, stickyIndex: number, stickyNodesTotal: number): { element: HTMLElement; disposable: IDisposable } {

		const nodeIndex = stickyNode.startIndex;

		// Sticky element container
		const stickyElement = document.createElement('div');
		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): stickyElement → ${stickyElement}`);
		stickyElement.style.top = `${stickyNode.position}px`;

		if (this.tree.options.setRowHeight !== false) {
			consoleObservableLogger.debug(`>>> Entering createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal})`);
			consoleObservableLogger.debug(`<<< Exiting createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal})`);
			stickyElement.style.height = `${stickyNode.height}px`;
		}

		if (this.tree.options.setRowLineHeight !== false) {
			stickyElement.style.lineHeight = `${stickyNode.height}px`;
		}

		stickyElement.classList.add('monaco-tree-sticky-row');
		stickyElement.classList.add('monaco-list-row');

		stickyElement.setAttribute('data-index', `${nodeIndex}`);
		stickyElement.setAttribute('data-parity', nodeIndex % 2 === 0 ? 'even' : 'odd');
		stickyElement.setAttribute('id', this.view.getElementID(nodeIndex));
		const accessibilityDisposable = this.setAccessibilityAttributes(stickyElement, stickyNode.node.element, stickyIndex, stickyNodesTotal);
		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): accessibilityDisposable → ${accessibilityDisposable}`);

		// Get the renderer for the node
		const nodeTemplateId = this.treeDelegate.getTemplateId(stickyNode.node);
		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): nodeTemplateId → ${nodeTemplateId}`);
		const renderer = this.treeRenderers.find((renderer) => renderer.templateId === nodeTemplateId);
		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): renderer → ${renderer}`);
		if (!renderer) {
			throw new Error(`No renderer found for template id ${nodeTemplateId}`);
		}

		// To make sure we do not influence the original node, we create a copy of the node
		// We need to check if it is already a unique instance of the node by the delegate
		let nodeCopy = stickyNode.node;
		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): nodeCopy → ${nodeCopy}`);
		if (nodeCopy === this.tree.getNode(this.tree.getNodeLocation(stickyNode.node))) {
			nodeCopy = new Proxy(stickyNode.node, {});
		}

		// Render the element
		const templateData = renderer.renderTemplate(stickyElement);
		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): templateData → ${templateData}`);
		renderer.renderElement(nodeCopy, stickyNode.startIndex, templateData, { height: stickyNode.height });

		// Remove the element from the DOM when state is disposed
		const disposable = toDisposable(() => {
			accessibilityDisposable.dispose();
			renderer.disposeElement(nodeCopy, stickyNode.startIndex, templateData, { height: stickyNode.height });
			renderer.disposeTemplate(templateData);
			stickyElement.remove();
		});

		consoleObservableLogger.debug(`createElement(stickyNode=${stickyNode},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): disposable → ${disposable}`);
		return { element: stickyElement, disposable };
	}

	private setAccessibilityAttributes(container: HTMLElement, element: T, stickyIndex: number, stickyNodesTotal: number): IDisposable {
		if (!this.accessibilityProvider) {
			consoleObservableLogger.debug(`>>> Entering setAccessibilityAttributes(container=${container},element=${element},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal})`);
			consoleObservableLogger.debug(`<<< Exiting setAccessibilityAttributes(container=${container},element=${element},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal})`);
			return Disposable.None;
		}

		if (this.accessibilityProvider.getSetSize) {
			container.setAttribute('aria-setsize', String(this.accessibilityProvider.getSetSize(element, stickyIndex, stickyNodesTotal)));
		}
		if (this.accessibilityProvider.getPosInSet) {
			container.setAttribute('aria-posinset', String(this.accessibilityProvider.getPosInSet(element, stickyIndex)));
		}
		if (this.accessibilityProvider.getRole) {
			container.setAttribute('role', this.accessibilityProvider.getRole(element) ?? 'treeitem');
		}

		const ariaLabel = this.accessibilityProvider.getAriaLabel(element);
		const observable = (ariaLabel && typeof ariaLabel !== 'string') ? ariaLabel : constObservable(ariaLabel);
		consoleObservableLogger.debug(`setAccessibilityAttributes(container=${container},element=${element},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): observable → ${observable}`);
		const result = autorun(reader => {
			const value = reader.readObservable(observable);

			if (value) {
				container.setAttribute('aria-label', value);
			} else {
				container.removeAttribute('aria-label');
			}
		});

		consoleObservableLogger.debug(`setAccessibilityAttributes(container=${container},element=${element},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): result → ${result}`);
		if (typeof ariaLabel === 'string') {
		} else if (ariaLabel) {
			container.setAttribute('aria-label', ariaLabel.get());
		}

		const ariaLevel = this.accessibilityProvider.getAriaLevel && this.accessibilityProvider.getAriaLevel(element);
		consoleObservableLogger.debug(`setAccessibilityAttributes(container=${container},element=${element},stickyIndex=${stickyIndex},stickyNodesTotal=${stickyNodesTotal}): ariaLevel → ${ariaLevel}`);
		if (typeof ariaLevel === 'number') {
			container.setAttribute('aria-level', `${ariaLevel}`);
		}

		// Sticky Scroll elements can not be selected
		container.setAttribute('aria-selected', String(false));

		return result;
	}

	private setVisible(visible: boolean): void {
		this._rootDomNode.classList.toggle('empty', !visible);

		if (!visible) {
			consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
			this.stickyScrollFocus.updateElements([], undefined);
			consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
		}
	}

	getFocus(): T | undefined {
		return this.stickyScrollFocus.getFocus();
	}

	domFocus(): void {
		this.stickyScrollFocus.domFocus();
	}

	focusedLast(): boolean {
		return this.stickyScrollFocus.focusedLast();
	}

	dispose(): void {
		this.stickyScrollFocus.dispose();
		this._previousStateDisposables.dispose();
		this._rootDomNode.remove();
	}
}

class StickyScrollFocus<T, TFilterData, TRef> extends Disposable {

	private focusedIndex: number = -1;
	private elements: HTMLElement[] = [];
	private state: StickyScrollState<T, TFilterData, TRef> | undefined;

	private _onDidChangeHasFocus = this._register(new Emitter<boolean>());
	readonly onDidChangeHasFocus = this._onDidChangeHasFocus.event;

	private _onContextMenu = this._register(new Emitter<ITreeContextMenuEvent<T>>());
	readonly onContextMenu: Event<ITreeContextMenuEvent<T>> = this._onContextMenu.event;

	private _domHasFocus: boolean = false;
	private get domHasFocus(): boolean { return this._domHasFocus; }
	private set domHasFocus(hasFocus: boolean) {
		consoleObservableLogger.debug(`>>> Entering domHasFocus(hasFocus=${hasFocus})`);
		if (hasFocus !== this._domHasFocus) {
			this._onDidChangeHasFocus.fire(hasFocus);
			this._domHasFocus = hasFocus;
			consoleObservableLogger.debug(`domHasFocus(hasFocus=${hasFocus}): this._domHasFocus → ${this._domHasFocus}`);
		}
	}

	constructor(
		private readonly container: HTMLElement,
		private readonly view: List<ITreeNode<T, TFilterData>>
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},view=${view})`);

		this._register(addDisposableListener(this.container, 'focus', () => this.onFocus()));
		this._register(addDisposableListener(this.container, 'blur', () => this.onBlur()));
		this._register(this.view.onDidFocus(() => this.toggleStickyScrollFocused(false)));
		this._register(this.view.onKeyDown((e) => this.onKeyDown(e)));
		this._register(this.view.onMouseDown((e) => this.onMouseDown(e)));
		this._register(this.view.onContextMenu((e) => this.handleContextMenu(e)));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},view=${view})`);
	}

	private handleContextMenu(e: IListContextMenuEvent<ITreeNode<T, TFilterData>>): void {
		const target = e.browserEvent.target as HTMLElement;
		if (!isStickyScrollContainer(target) && !isStickyScrollElement(target)) {
			consoleObservableLogger.debug(`>>> Entering handleContextMenu(e=${e})`);
			if (this.focusedLast()) {
				this.view.domFocus();
			}
			consoleObservableLogger.debug(`<<< Exiting handleContextMenu(e=${e})`);
			return;
		}

		// The list handles the context menu triggered by a mouse event
		// In that case only set the focus of the element clicked and leave the rest to the list to handle
		if (!isKeyboardEvent(e.browserEvent)) {
			if (!this.state) {
				throw new Error('Context menu should not be triggered when state is undefined');
			}

			const stickyIndex = this.state.stickyNodes.findIndex(stickyNode => stickyNode.node.element === e.element?.element);
			consoleObservableLogger.debug(`handleContextMenu(e=${e}): stickyIndex → ${stickyIndex}`);

			if (stickyIndex === -1) {
				throw new Error('Context menu should not be triggered when element is not in sticky scroll widget');
			}
			this.container.focus();
			this.setFocus(stickyIndex);
			return;
		}

		if (!this.state || this.focusedIndex < 0) {
			throw new Error('Context menu key should not be triggered when focus is not in sticky scroll widget');
		}

		const stickyNode = this.state.stickyNodes[this.focusedIndex];
		const element = stickyNode.node.element;
		const anchor = this.elements[this.focusedIndex];
		this._onContextMenu.fire({ element, anchor, browserEvent: e.browserEvent, isStickyScroll: true });
	}

	private onKeyDown(e: KeyboardEvent): void {
		// Sticky Scroll Navigation
		if (this.domHasFocus && this.state) {
			// Move up
			if (e.key === 'ArrowUp') {
				this.setFocusedElement(Math.max(0, this.focusedIndex - 1));
				e.preventDefault();
				e.stopPropagation();
			}
			// Move down, if last sticky node is focused, move focus into first child of last sticky node
			else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
				if (this.focusedIndex >= this.state.count - 1) {
					const nodeIndexToFocus = this.state.stickyNodes[this.state.count - 1].startIndex + 1;
					this.view.domFocus();
					this.view.setFocus([nodeIndexToFocus]);
					this.scrollNodeUnderWidget(nodeIndexToFocus, this.state);
				} else {
					this.setFocusedElement(this.focusedIndex + 1);
				}
				e.preventDefault();
				e.stopPropagation();
			}
		}
	}

	private onMouseDown(e: IListMouseEvent<ITreeNode<T, TFilterData>>): void {
		const target = e.browserEvent.target as HTMLElement;
		if (!isStickyScrollContainer(target) && !isStickyScrollElement(target)) {
			consoleObservableLogger.debug(`>>> Entering onMouseDown(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onMouseDown(e=${e})`);
			return;
		}

		e.browserEvent.preventDefault();
		e.browserEvent.stopPropagation();
	}

	updateElements(elements: HTMLElement[], state: StickyScrollState<T, TFilterData, TRef> | undefined): void {
		if (state && state.count === 0) {
			consoleObservableLogger.debug(`>>> Entering updateElements(elements=${elements},state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting updateElements(elements=${elements},state=${state})`);
			throw new Error('Sticky scroll state must be undefined when there are no sticky nodes');
		}
		if (state && state.count !== elements.length) {
			throw new Error('Sticky scroll focus received illigel state');
		}

		const previousIndex = this.focusedIndex;
		this.removeFocus();

		this.elements = elements;
		this.state = state;
		consoleObservableLogger.debug(`updateElements(elements=${elements},state=${state}): elements → ${elements}`);
		consoleObservableLogger.debug(`updateElements(elements=${elements},state=${state}): this.elements → ${this.elements}`);
		consoleObservableLogger.debug(`updateElements(elements=${elements},state=${state}): this.state → ${this.state}`);

		if (state) {
			const newFocusedIndex = clamp(previousIndex, 0, state.count - 1);
			consoleObservableLogger.debug(`updateElements(elements=${elements},state=${state}): newFocusedIndex → ${newFocusedIndex}`);
			this.setFocus(newFocusedIndex);
		} else {
			if (this.domHasFocus) {
				this.view.domFocus();
			}
		}

		// must come last as it calls blur()
		this.container.tabIndex = state ? 0 : -1;
	}

	private setFocusedElement(stickyIndex: number): void {
		// doesn't imply that the widget has (or will have) focus

		const state = this.state;
		if (!state) {
			consoleObservableLogger.debug(`>>> Entering setFocusedElement(stickyIndex=${stickyIndex})`);
			consoleObservableLogger.debug(`<<< Exiting setFocusedElement(stickyIndex=${stickyIndex})`);
			throw new Error('Cannot set focus when state is undefined');
		}

		this.setFocus(stickyIndex);

		if (stickyIndex < state.count - 1) {
			return;
		}

		// If the last sticky node is not fully visible, scroll it into view
		if (state.lastNodePartiallyVisible()) {
			const lastStickyNode = state.stickyNodes[stickyIndex];
			this.scrollNodeUnderWidget(lastStickyNode.endIndex + 1, state);
		}
	}

	private scrollNodeUnderWidget(nodeIndex: number, state: StickyScrollState<T, TFilterData, TRef>) {
		consoleObservableLogger.debug(`>>> Entering scrollNodeUnderWidget(nodeIndex=${nodeIndex},state=${state})`);
		const lastStickyNode = state.stickyNodes[state.count - 1];
		const secondLastStickyNode = state.count > 1 ? state.stickyNodes[state.count - 2] : undefined;

		const elementScrollTop = this.view.getElementTop(nodeIndex);
		consoleObservableLogger.debug(`scrollNodeUnderWidget(nodeIndex=${nodeIndex},state=${state}): elementScrollTop → ${elementScrollTop}`);
		const elementTargetViewTop = secondLastStickyNode ? secondLastStickyNode.position + secondLastStickyNode.height + lastStickyNode.height : lastStickyNode.height;
		this.view.scrollTop = elementScrollTop - elementTargetViewTop;
		consoleObservableLogger.debug(`<<< Exiting scrollNodeUnderWidget(nodeIndex=${nodeIndex},state=${state})`);
	}

	getFocus(): T | undefined {
		if (!this.state || this.focusedIndex === -1) {
			return undefined;
		}
		return this.state.stickyNodes[this.focusedIndex].node.element;
	}

	domFocus(): void {
		if (!this.state) {
			throw new Error('Cannot focus when state is undefined');
		}

		this.container.focus();
	}

	focusedLast(): boolean {
		if (!this.state) {
			return false;
		}
		return this.view.getHTMLElement().classList.contains('sticky-scroll-focused');
	}

	private removeFocus(): void {
		if (this.focusedIndex === -1) {
			consoleObservableLogger.debug('>>> Entering removeFocus()');
			return;
		}
		this.toggleElementFocus(this.elements[this.focusedIndex], false);
		this.focusedIndex = -1;
		consoleObservableLogger.debug(`removeFocus(): this.focusedIndex → ${this.focusedIndex}`);
	}

	private setFocus(newFocusIndex: number): void {
		if (0 > newFocusIndex) {
			consoleObservableLogger.debug(`>>> Entering setFocus(newFocusIndex=${newFocusIndex})`);
			throw new Error('addFocus() can not remove focus');
		}
		if (!this.state && newFocusIndex >= 0) {
			throw new Error('Cannot set focus index when state is undefined');
		}
		if (this.state && newFocusIndex >= this.state.count) {
			throw new Error('Cannot set focus index to an index that does not exist');
		}

		const oldIndex = this.focusedIndex;
		if (oldIndex >= 0) {
			this.toggleElementFocus(this.elements[oldIndex], false);
		}
		if (newFocusIndex >= 0) {
			this.toggleElementFocus(this.elements[newFocusIndex], true);
		}
		this.focusedIndex = newFocusIndex;
		consoleObservableLogger.debug(`setFocus(newFocusIndex=${newFocusIndex}): this.focusedIndex → ${this.focusedIndex}`);
		consoleObservableLogger.debug(`>>> Entering setFocus(indexes=${indexes},browserEvent=${browserEvent},fromAPI=${fromAPI})`);
		consoleObservableLogger.debug(`<<< Exiting setFocus(indexes=${indexes},browserEvent=${browserEvent},fromAPI=${fromAPI})`);
	}

	private toggleElementFocus(element: HTMLElement, focused: boolean): void {
		consoleObservableLogger.debug(`>>> Entering toggleElementFocus(element=${element},focused=${focused})`);
		this.toggleElementActiveFocus(element, focused && this.domHasFocus);
		this.toggleElementPassiveFocus(element, focused);
		consoleObservableLogger.debug(`<<< Exiting toggleElementFocus(element=${element},focused=${focused})`);
	}

	private toggleCurrentElementActiveFocus(focused: boolean): void {
		if (this.focusedIndex === -1) {
			consoleObservableLogger.debug(`>>> Entering toggleCurrentElementActiveFocus(focused=${focused})`);
			consoleObservableLogger.debug(`<<< Exiting toggleCurrentElementActiveFocus(focused=${focused})`);
			return;
		}
		this.toggleElementActiveFocus(this.elements[this.focusedIndex], focused);
	}

	private toggleElementActiveFocus(element: HTMLElement, focused: boolean) {
		consoleObservableLogger.debug(`>>> Entering toggleElementActiveFocus(element=${element},focused=${focused})`);
		// active focus is set when sticky scroll has focus
		element.classList.toggle('focused', focused);
		consoleObservableLogger.debug(`<<< Exiting toggleElementActiveFocus(element=${element},focused=${focused})`);
	}

	private toggleElementPassiveFocus(element: HTMLElement, focused: boolean) {
		consoleObservableLogger.debug(`>>> Entering toggleElementPassiveFocus(element=${element},focused=${focused})`);
		// passive focus allows to show focus when sticky scroll does not have focus
		// for example when the context menu has focus
		element.classList.toggle('passive-focused', focused);
		consoleObservableLogger.debug(`<<< Exiting toggleElementPassiveFocus(element=${element},focused=${focused})`);
	}

	private toggleStickyScrollFocused(focused: boolean) {
		consoleObservableLogger.debug(`>>> Entering toggleStickyScrollFocused(focused=${focused})`);
		// Weather the last focus in the view was sticky scroll and not the list
		// Is only removed when the focus is back in the tree an no longer in sticky scroll
		this.view.getHTMLElement().classList.toggle('sticky-scroll-focused', focused);
		consoleObservableLogger.debug(`<<< Exiting toggleStickyScrollFocused(focused=${focused})`);
	}

	private onFocus(): void {
		if (!this.state || this.elements.length === 0) {
			throw new Error('Cannot focus when state is undefined or elements are empty');
		}
		this.domHasFocus = true;
		this.toggleStickyScrollFocused(true);
		this.toggleCurrentElementActiveFocus(true);
		if (this.focusedIndex === -1) {
			this.setFocus(0);
		}
	}

	private onBlur(): void {
		this.domHasFocus = false;
		this.toggleCurrentElementActiveFocus(false);
	}

	override dispose(): void {
		this.toggleStickyScrollFocused(false);
		this._onDidChangeHasFocus.fire(false);
		super.dispose();
	}
}

function asTreeMouseEvent<T, TFilterData = void>(event: IListMouseEvent<ITreeNode<T, TFilterData>>): ITreeMouseEvent<T> {
	let target: TreeMouseEventTarget = TreeMouseEventTarget.Unknown;

	if (hasParentWithClass(event.browserEvent.target as HTMLElement, 'monaco-tl-twistie', 'monaco-tl-row')) {
		target = TreeMouseEventTarget.Twistie;
	} else if (hasParentWithClass(event.browserEvent.target as HTMLElement, 'monaco-tl-contents', 'monaco-tl-row')) {
		target = TreeMouseEventTarget.Element;
	} else if (hasParentWithClass(event.browserEvent.target as HTMLElement, 'monaco-tree-type-filter', 'monaco-list')) {
		target = TreeMouseEventTarget.Filter;
	}

	return {
		browserEvent: event.browserEvent,
		element: event.element ? event.element.element : null,
		target
	};
}

function asTreeContextMenuEvent<T, TFilterData = void>(event: IListContextMenuEvent<ITreeNode<T, TFilterData>>): ITreeContextMenuEvent<T> {
	const isStickyScroll = isStickyScrollContainer(event.browserEvent.target as HTMLElement);

	return {
		element: event.element ? event.element.element : null,
		browserEvent: event.browserEvent,
		anchor: event.anchor,
		isStickyScroll
	};
}

export interface IAbstractTreeOptionsUpdate<T> extends ITreeRendererOptions<T> {
	readonly defaultIndent?: number; // Only recommended for compact layouts. Leave unchanged otherwise
	readonly multipleSelectionSupport?: boolean;
	readonly typeNavigationEnabled?: boolean;
	readonly typeNavigationMode?: TypeNavigationMode;
	readonly defaultFindMode?: TreeFindMode;
	readonly defaultFindMatchType?: TreeFindMatchType;
	readonly showNotFoundMessage?: boolean;
	readonly smoothScrolling?: boolean;
	readonly horizontalScrolling?: boolean;
	readonly scrollByPage?: boolean;
	readonly mouseWheelScrollSensitivity?: number;
	readonly fastScrollSensitivity?: number;
	readonly expandOnDoubleClick?: boolean;
	readonly expandOnlyOnTwistieClick?: boolean | ((e: T) => boolean);
	readonly enableStickyScroll?: boolean;
	readonly stickyScrollMaxItemCount?: number;
	readonly paddingTop?: number;
}

export interface IAbstractTreeOptions<T, TFilterData = void> extends IAbstractTreeOptionsUpdate<T>, IListOptions<T> {
	readonly contextViewProvider?: IContextViewProvider;
	readonly collapseByDefault?: boolean; // defaults to false
	readonly allowNonCollapsibleParents?: boolean; // defaults to false
	readonly filter?: ITreeFilter<T, TFilterData>;
	readonly dnd?: ITreeDragAndDrop<T>;
	readonly paddingBottom?: number;
	readonly findWidgetEnabled?: boolean;
	readonly findWidgetStyles?: IFindWidgetStyles;
	readonly findWidgetContainer?: HTMLElement;
	readonly defaultFindVisibility?: TreeVisibility | ((e: T) => TreeVisibility);
	readonly stickyScrollDelegate?: IStickyScrollDelegate<T, TFilterData>;
	readonly disableExpandOnSpacebar?: boolean; // defaults to false
}

function dfs<T, TFilterData>(node: ITreeNode<T, TFilterData>, fn: (node: ITreeNode<T, TFilterData>) => void): void {
	fn(node);
	node.children.forEach(child => dfs(child, fn));
}

/**
 * The trait concept needs to exist at the tree level, because collapsed
 * tree nodes will not be known by the list.
 */
class Trait<T> {

	private nodes: ITreeNode<T, unknown>[] = [];
	private elements: T[] | undefined;

	private readonly _onDidChange = new Emitter<ITreeEvent<T>>();
	readonly onDidChange = this._onDidChange.event;

	private _nodeSet: Set<ITreeNode<T, unknown>> | undefined;
	private get nodeSet(): Set<ITreeNode<T, unknown>> {
		if (!this._nodeSet) {
			this._nodeSet = this.createNodeSet();
		}

		return this._nodeSet;
	}

	constructor(
		private getFirstViewElementWithTrait: () => ITreeNode<T, unknown> | undefined,
		private identityProvider?: IIdentityProvider<T>
	) { }

	set(nodes: ITreeNode<T, unknown>[], browserEvent?: UIEvent): void {
		const event = browserEvent as UIEvent & { __forceEvent?: boolean };
		if (!(event?.__forceEvent) && equals(this.nodes, nodes)) {
			return;
		}

		this._set(nodes, false, browserEvent);
	}

	private _set(nodes: ITreeNode<T, unknown>[], silent: boolean, browserEvent?: UIEvent): void {
		this.nodes = [...nodes];
		this.elements = undefined;
		consoleObservableLogger.debug(`_set(nodes=${nodes},silent=${silent},browserEvent=${browserEvent}): nodes → ${nodes}`);
		consoleObservableLogger.debug(`_set(nodes=${nodes},silent=${silent},browserEvent=${browserEvent}): this.nodes → ${this.nodes}`);
		this._nodeSet = undefined;

		if (!silent) {
			consoleObservableLogger.debug(`>>> Entering _set(nodes=${nodes},silent=${silent},browserEvent=${browserEvent})`);
			consoleObservableLogger.debug(`_set(nodes=${nodes},silent=${silent},browserEvent=${browserEvent}): this.elements → ${this.elements}`);
			consoleObservableLogger.debug(`_set(nodes=${nodes},silent=${silent},browserEvent=${browserEvent}): this._nodeSet → ${this._nodeSet}`);
			const that = this;
			this._onDidChange.fire({ get elements() { return that.get(); }, browserEvent });
			consoleObservableLogger.debug(`<<< Exiting _set(nodes=${nodes},silent=${silent},browserEvent=${browserEvent})`);
		}
	}

	get(): T[] {
		if (!this.elements) {
			this.elements = this.nodes.map(node => node.element);
		}

		return [...this.elements];
	}

	getNodes(): readonly ITreeNode<T, unknown>[] {
		consoleObservableLogger.debug('>>> Entering getNodes()');
		consoleObservableLogger.debug('<<< Exiting getNodes()');
		return this.nodes;
	}

	has(node: ITreeNode<T, unknown>): boolean {
		consoleObservableLogger.debug(`>>> Entering has(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting has(node=${node})`);
		return this.nodeSet.has(node);
	}

	onDidModelSplice({ insertedNodes, deletedNodes }: ITreeModelSpliceEvent<T, unknown>): void {
		if (!this.identityProvider) {
			consoleObservableLogger.debug('>>> Entering onDidModelSplice()');
			const set = this.createNodeSet();
			const visit = (node: ITreeNode<T, unknown>) => set.delete(node);
			deletedNodes.forEach(node => dfs(node, visit));
			this.set([...set.values()]);
			return;
		}

		const deletedNodesIdSet = new Set<string>();
		consoleObservableLogger.debug(`onDidModelSplice(): deletedNodesIdSet → ${deletedNodesIdSet}`);
		const deletedNodesVisitor = (node: ITreeNode<T, unknown>) => deletedNodesIdSet.add(this.identityProvider!.getId(node.element).toString());
		deletedNodes.forEach(node => dfs(node, deletedNodesVisitor));

		const insertedNodesMap = new Map<string, ITreeNode<T, unknown>>();
		consoleObservableLogger.debug(`onDidModelSplice(): insertedNodesMap → ${insertedNodesMap}`);
		const insertedNodesVisitor = (node: ITreeNode<T, unknown>) => insertedNodesMap.set(this.identityProvider!.getId(node.element).toString(), node);
		insertedNodes.forEach(node => dfs(node, insertedNodesVisitor));

		const nodes: ITreeNode<T, unknown>[] = [];

		for (const node of this.nodes) {
			const id = this.identityProvider.getId(node.element).toString();
			consoleObservableLogger.debug(`onDidModelSplice(): id → ${id}`);
			const wasDeleted = deletedNodesIdSet.has(id);
			consoleObservableLogger.debug(`onDidModelSplice(): wasDeleted → ${wasDeleted}`);

			if (!wasDeleted) {
				nodes.push(node);
			} else {
				const insertedNode = insertedNodesMap.get(id);
				consoleObservableLogger.debug(`onDidModelSplice(): insertedNode → ${insertedNode}`);

				if (insertedNode && insertedNode.visible) {
					nodes.push(insertedNode);
				}
			}
		}

		if (this.nodes.length > 0 && nodes.length === 0) {
			const node = this.getFirstViewElementWithTrait();
			consoleObservableLogger.debug(`onDidModelSplice(): node → ${node}`);

			if (node) {
				nodes.push(node);
			}
		}

		this._set(nodes, true);
	}

	private createNodeSet(): Set<ITreeNode<T, unknown>> {
		const set = new Set<ITreeNode<T, unknown>>();

		for (const node of this.nodes) {
			consoleObservableLogger.debug('>>> Entering createNodeSet()');
			consoleObservableLogger.debug('<<< Exiting createNodeSet()');
			set.add(node);
		}

		return set;
	}
}

class TreeNodeListMouseController<T, TFilterData, TRef> extends MouseController<ITreeNode<T, TFilterData>> {

	constructor(
		list: TreeNodeList<T, TFilterData, TRef>,
		private tree: AbstractTree<T, TFilterData, TRef>,
		private stickyScrollProvider: () => StickyScrollController<T, TFilterData, TRef> | undefined
	) {
		super(list);
		consoleObservableLogger.debug(`>>> Entering constructor(list=${list},tree=${tree},stickyScrollProvider=${stickyScrollProvider})`);
	}

	protected override onViewPointer(e: IListMouseEvent<ITreeNode<T, TFilterData>>): void {
		if (isButton(e.browserEvent.target as HTMLElement) ||
			isEditableElement(e.browserEvent.target as HTMLElement) ||
			isMonacoEditor(e.browserEvent.target as HTMLElement)) {
			consoleObservableLogger.debug(`>>> Entering onViewPointer(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onViewPointer(e=${e})`);
			return;
		}

		if (e.browserEvent.isHandledByList) {
			return;
		}

		const node = e.element;

		if (!node) {
			return super.onViewPointer(e);
		}

		if (this.isSelectionRangeChangeEvent(e) || this.isSelectionSingleChangeEvent(e)) {
			return super.onViewPointer(e);
		}

		const target = e.browserEvent.target as HTMLElement;
		const onTwistie = target.classList.contains('monaco-tl-twistie')
			|| (target.classList.contains('monaco-icon-label') && target.classList.contains('folder-icon') && e.browserEvent.offsetX < 16);
		const isStickyElement = isStickyScrollElement(e.browserEvent.target as HTMLElement);
		consoleObservableLogger.debug(`onViewPointer(e=${e}): onTwistie → ${onTwistie}`);
		consoleObservableLogger.debug(`onViewPointer(e=${e}): isStickyElement → ${isStickyElement}`);

		let expandOnlyOnTwistieClick = false;
		consoleObservableLogger.debug(`onViewPointer(e=${e}): expandOnlyOnTwistieClick → ${expandOnlyOnTwistieClick}`);

		if (isStickyElement) {
			expandOnlyOnTwistieClick = true;
		}
		else if (typeof this.tree.expandOnlyOnTwistieClick === 'function') {
			expandOnlyOnTwistieClick = this.tree.expandOnlyOnTwistieClick(node.element);
		} else {
			expandOnlyOnTwistieClick = !!this.tree.expandOnlyOnTwistieClick;
		}

		if (!isStickyElement) {
			if (expandOnlyOnTwistieClick && !onTwistie && e.browserEvent.detail !== 2) {
				return super.onViewPointer(e);
			}

			if (!this.tree.expandOnDoubleClick && e.browserEvent.detail === 2) {
				return super.onViewPointer(e);
			}
		} else {
			this.handleStickyScrollMouseEvent(e, node);
		}

		if (node.collapsible && (!isStickyElement || onTwistie)) {
			const location = this.tree.getNodeLocation(node);
			const recursive = e.browserEvent.altKey;
			this.tree.setFocus([location]);
			this.tree.toggleCollapsed(location, recursive);

			if (onTwistie) {
				// Do not set this before calling a handler on the super class, because it will reject it as handled
				e.browserEvent.isHandledByList = true;
				return;
			}
		}

		if (!isStickyElement) {
			super.onViewPointer(e);
		}
	}

	private handleStickyScrollMouseEvent(e: IListMouseEvent<ITreeNode<T, TFilterData>>, node: ITreeNode<T, TFilterData>): void {
		if (isMonacoCustomToggle(e.browserEvent.target as HTMLElement) || isActionItem(e.browserEvent.target as HTMLElement)) {
			consoleObservableLogger.debug(`>>> Entering handleStickyScrollMouseEvent(e=${e},node=${node})`);
			consoleObservableLogger.debug(`<<< Exiting handleStickyScrollMouseEvent(e=${e},node=${node})`);
			return;
		}

		const stickyScrollController = this.stickyScrollProvider();
		consoleObservableLogger.debug(`handleStickyScrollMouseEvent(e=${e},node=${node}): stickyScrollController → ${stickyScrollController}`);
		if (!stickyScrollController) {
			throw new Error('Sticky scroll controller not found');
		}

		const nodeIndex = this.list.indexOf(node);
		consoleObservableLogger.debug(`handleStickyScrollMouseEvent(e=${e},node=${node}): nodeIndex → ${nodeIndex}`);
		const elementScrollTop = this.list.getElementTop(nodeIndex);
		consoleObservableLogger.debug(`handleStickyScrollMouseEvent(e=${e},node=${node}): elementScrollTop → ${elementScrollTop}`);
		const elementTargetViewTop = stickyScrollController.nodePositionTopBelowWidget(node);
		consoleObservableLogger.debug(`handleStickyScrollMouseEvent(e=${e},node=${node}): elementTargetViewTop → ${elementTargetViewTop}`);
		this.tree.scrollTop = elementScrollTop - elementTargetViewTop;
		this.list.domFocus();
		this.list.setFocus([nodeIndex]);
		this.list.setSelection([nodeIndex]);
	}

	protected override onDoubleClick(e: IListMouseEvent<ITreeNode<T, TFilterData>>): void {
		const onTwistie = (e.browserEvent.target as HTMLElement).classList.contains('monaco-tl-twistie');
		consoleObservableLogger.debug(`onDoubleClick(e=${e}): onTwistie → ${onTwistie}`);

		if (onTwistie || !this.tree.expandOnDoubleClick) {
			consoleObservableLogger.debug(`>>> Entering onDoubleClick(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDoubleClick(e=${e})`);
			return;
		}

		if (e.browserEvent.isHandledByList) {
			return;
		}

		super.onDoubleClick(e);
	}

	// to make sure dom focus is not stolen (for example with context menu)
	protected override onMouseDown(e: IListMouseEvent<ITreeNode<T, TFilterData>> | IListTouchEvent<ITreeNode<T, TFilterData>>): void {
		const target = e.browserEvent.target as HTMLElement;
		if (!isStickyScrollContainer(target) && !isStickyScrollElement(target)) {
			super.onMouseDown(e);
			return;
		}
	}

	protected override onContextMenu(e: IListContextMenuEvent<ITreeNode<T, TFilterData>>): void {
		const target = e.browserEvent.target as HTMLElement;
		if (!isStickyScrollContainer(target) && !isStickyScrollElement(target)) {
			consoleObservableLogger.debug(`>>> Entering onContextMenu(e=${e})`);
			super.onContextMenu(e);
			consoleObservableLogger.debug(`<<< Exiting onContextMenu(e=${e})`);
			return;
		}
	}
}

interface ITreeNodeListOptions<T, TFilterData, TRef> extends IListOptions<ITreeNode<T, TFilterData>> {
	readonly tree: AbstractTree<T, TFilterData, TRef>;
	readonly stickyScrollProvider: () => StickyScrollController<T, TFilterData, TRef> | undefined;
}

/**
 * We use this List subclass to restore selection and focus as nodes
 * get rendered in the list, possibly due to a node expand() call.
 */
class TreeNodeList<T, TFilterData, TRef> extends List<ITreeNode<T, TFilterData>> {

	constructor(
		user: string,
		container: HTMLElement,
		virtualDelegate: IListVirtualDelegate<ITreeNode<T, TFilterData>>,
		renderers: IListRenderer<ITreeNode<T, TFilterData>, unknown>[],
		private focusTrait: Trait<T>,
		private selectionTrait: Trait<T>,
		private anchorTrait: Trait<T>,
		options: ITreeNodeListOptions<T, TFilterData, TRef>
	) {
		super(user, container, virtualDelegate, renderers, options);
		consoleObservableLogger.debug(`>>> Entering constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},renderers=${renderers},focusTrait=${focusTrait},selectionTrait=${selectionTrait},anchorTrait=${anchorTrait},options=${options})`);
	}

	protected override createMouseController(options: ITreeNodeListOptions<T, TFilterData, TRef>): MouseController<ITreeNode<T, TFilterData>> {
		consoleObservableLogger.debug(`>>> Entering createMouseController(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createMouseController(options=${options})`);
		return new TreeNodeListMouseController(this, options.tree, options.stickyScrollProvider);
	}

	override splice(start: number, deleteCount: number, elements: readonly ITreeNode<T, TFilterData>[] = []): void {
		super.splice(start, deleteCount, elements);

		if (elements.length === 0) {
			consoleObservableLogger.debug(`>>> Entering splice(start=${start},deleteCount=${deleteCount},elements=${elements})`);
			consoleObservableLogger.debug(`<<< Exiting splice(start=${start},deleteCount=${deleteCount},elements=${elements})`);
			return;
		}

		const additionalFocus: number[] = [];
		const additionalSelection: number[] = [];
		let anchor: number | undefined;

		elements.forEach((node, index) => {
			if (this.focusTrait.has(node)) {
				additionalFocus.push(start + index);
			}

			if (this.selectionTrait.has(node)) {
				additionalSelection.push(start + index);
			}

			if (this.anchorTrait.has(node)) {
				anchor = start + index;
			}
		});

		if (additionalFocus.length > 0) {
			super.setFocus(distinct([...super.getFocus(), ...additionalFocus]));
		}

		if (additionalSelection.length > 0) {
			super.setSelection(distinct([...super.getSelection(), ...additionalSelection]));
		}

		if (typeof anchor === 'number') {
			super.setAnchor(anchor);
		}
	}

	override setFocus(indexes: number[], browserEvent?: UIEvent, fromAPI = false): void {
		super.setFocus(indexes, browserEvent);

		if (!fromAPI) {
			consoleObservableLogger.debug(`>>> Entering setFocus(indexes=${indexes},browserEvent=${browserEvent},fromAPI=${fromAPI})`);
			this.focusTrait.set(indexes.map(i => this.element(i)), browserEvent);
			consoleObservableLogger.debug(`<<< Exiting setFocus(indexes=${indexes},browserEvent=${browserEvent},fromAPI=${fromAPI})`);
		}
		consoleObservableLogger.debug(`setFocus(elements=${elements},browserEvent=${browserEvent}): indexes → ${indexes}`);
		consoleObservableLogger.debug(`<<< Exiting setFocus(elements=${elements},browserEvent=${browserEvent})`);
	}

	override setSelection(indexes: number[], browserEvent?: UIEvent, fromAPI = false): void {
		super.setSelection(indexes, browserEvent);

		if (!fromAPI) {
			consoleObservableLogger.debug(`>>> Entering setSelection(indexes=${indexes},browserEvent=${browserEvent},fromAPI=${fromAPI})`);
			this.selectionTrait.set(indexes.map(i => this.element(i)), browserEvent);
			consoleObservableLogger.debug(`<<< Exiting setSelection(indexes=${indexes},browserEvent=${browserEvent},fromAPI=${fromAPI})`);
		}
		consoleObservableLogger.debug(`>>> Entering setSelection(elements=${elements},browserEvent=${browserEvent})`);
		consoleObservableLogger.debug(`setSelection(elements=${elements},browserEvent=${browserEvent}): indexes → ${indexes}`);
		consoleObservableLogger.debug(`<<< Exiting setSelection(elements=${elements},browserEvent=${browserEvent})`);
	}

	override setAnchor(index: number | undefined, fromAPI = false): void {
		super.setAnchor(index);

		if (!fromAPI) {
			consoleObservableLogger.debug(`>>> Entering setAnchor(index=${index},fromAPI=${fromAPI})`);
			if (typeof index === 'undefined') {
				this.anchorTrait.set([]);
			} else {
				this.anchorTrait.set([this.element(index)]);
				consoleObservableLogger.debug(`<<< Exiting setAnchor(index=${index},fromAPI=${fromAPI})`);
			}
		}
		consoleObservableLogger.debug(`>>> Entering setAnchor(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting setAnchor(element=${element})`);
	}
}

export const enum AbstractTreePart {
	Tree,
	StickyScroll,
}

export abstract class AbstractTree<T, TFilterData, TRef> implements IDisposable {

	protected view: TreeNodeList<T, TFilterData, TRef>;
	private renderers: TreeRenderer<T, TFilterData, TRef, unknown>[];
	protected model: ITreeModel<T, TFilterData, TRef>;
	private treeDelegate: ComposedTreeDelegate<T, ITreeNode<T, TFilterData>>;
	private focus: Trait<T>;
	private selection: Trait<T>;
	private anchor: Trait<T>;
	private eventBufferer = new EventBufferer();
	private findController?: FindController<T, TFilterData>;
	private findFilter?: FindFilter<T>;
	readonly onDidChangeFindOpenState: Event<boolean> = Event.None;
	onDidChangeStickyScrollFocused: Event<boolean> = Event.None;
	private focusNavigationFilter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined;
	private stickyScrollController?: StickyScrollController<T, TFilterData, TRef>;
	private styleElement: HTMLStyleElement;
	protected readonly disposables = new DisposableStore();

	get onDidScroll(): Event<ScrollEvent> { return this.view.onDidScroll; }

	get onDidChangeFocus(): Event<ITreeEvent<T>> { return this.eventBufferer.wrapEvent(this.focus.onDidChange); }
	get onDidChangeSelection(): Event<ITreeEvent<T>> { return this.eventBufferer.wrapEvent(this.selection.onDidChange); }

	get onMouseClick(): Event<ITreeMouseEvent<T>> { return Event.map(this.view.onMouseClick, asTreeMouseEvent); }
	get onMouseDblClick(): Event<ITreeMouseEvent<T>> { return Event.filter(Event.map(this.view.onMouseDblClick, asTreeMouseEvent), e => e.target !== TreeMouseEventTarget.Filter); }
	get onMouseMiddleClick(): Event<ITreeMouseEvent<T>> { return Event.filter(Event.map(this.view.onMouseMiddleClick, asTreeMouseEvent), e => e.target !== TreeMouseEventTarget.Filter); }
	get onMouseOver(): Event<ITreeMouseEvent<T>> { return Event.map(this.view.onMouseOver, asTreeMouseEvent); }
	get onMouseOut(): Event<ITreeMouseEvent<T>> { return Event.map(this.view.onMouseOut, asTreeMouseEvent); }
	get onContextMenu(): Event<ITreeContextMenuEvent<T>> { return Event.any(Event.filter(Event.map(this.view.onContextMenu, asTreeContextMenuEvent), e => !e.isStickyScroll), this.stickyScrollController?.onContextMenu ?? Event.None); }
	get onTap(): Event<ITreeMouseEvent<T>> { return Event.map(this.view.onTap, asTreeMouseEvent); }
	get onPointer(): Event<ITreeMouseEvent<T>> { return Event.map(this.view.onPointer, asTreeMouseEvent); }

	get onKeyDown(): Event<KeyboardEvent> { return this.view.onKeyDown; }
	get onKeyUp(): Event<KeyboardEvent> { return this.view.onKeyUp; }
	get onKeyPress(): Event<KeyboardEvent> { return this.view.onKeyPress; }

	get onDidFocus(): Event<void> { return this.view.onDidFocus; }
	get onDidBlur(): Event<void> { return this.view.onDidBlur; }

	private readonly onDidSwapModel = this.disposables.add(new Emitter<void>());
	private readonly onDidChangeModelRelay = this.disposables.add(new Relay<void>());
	private readonly onDidSpliceModelRelay = this.disposables.add(new Relay<ITreeModelSpliceEvent<T, TFilterData>>());
	private readonly onDidChangeCollapseStateRelay = this.disposables.add(new Relay<ICollapseStateChangeEvent<T, TFilterData>>());
	private readonly onDidChangeRenderNodeCountRelay = this.disposables.add(new Relay<ITreeNode<T, TFilterData>>());
	private readonly onDidChangeActiveNodesRelay = this.disposables.add(new Relay<ITreeNode<T, TFilterData>[]>());

	get onDidChangeModel(): Event<void> { return Event.any(this.onDidChangeModelRelay.event, this.onDidSwapModel.event); }
	get onDidChangeCollapseState(): Event<ICollapseStateChangeEvent<T, TFilterData>> { return this.onDidChangeCollapseStateRelay.event; }
	get onDidChangeRenderNodeCount(): Event<ITreeNode<T, TFilterData>> { return this.onDidChangeRenderNodeCountRelay.event; }

	private readonly _onWillRefilter = new Emitter<void>();
	readonly onWillRefilter: Event<void> = this._onWillRefilter.event;

	get findMode(): TreeFindMode { return this.findController?.mode ?? TreeFindMode.Highlight; }
	set findMode(findMode: TreeFindMode) { if (this.findController) { this.findController.mode = findMode; } }
	readonly onDidChangeFindMode: Event<TreeFindMode>;

	get findMatchType(): TreeFindMatchType { return this.findController?.matchType ?? TreeFindMatchType.Fuzzy; }
	set findMatchType(findFuzzy: TreeFindMatchType) { if (this.findController) { this.findController.matchType = findFuzzy; } }
	readonly onDidChangeFindMatchType: Event<TreeFindMatchType>;

	get onDidChangeFindPattern(): Event<string> { return this.findController ? this.findController.onDidChangePattern : Event.None; }

	get expandOnDoubleClick(): boolean { return typeof this._options.expandOnDoubleClick === 'undefined' ? true : this._options.expandOnDoubleClick; }
	get expandOnlyOnTwistieClick(): boolean | ((e: T) => boolean) { return typeof this._options.expandOnlyOnTwistieClick === 'undefined' ? true : this._options.expandOnlyOnTwistieClick; }

	private readonly _onDidUpdateOptions = new Emitter<IAbstractTreeOptions<T, TFilterData>>();
	readonly onDidUpdateOptions: Event<IAbstractTreeOptions<T, TFilterData>> = this._onDidUpdateOptions.event;

	get onDidDispose(): Event<void> { return this.view.onDidDispose; }

	constructor(
		private readonly _user: string,
		container: HTMLElement,
		delegate: IListVirtualDelegate<T>,
		renderers: ITreeRenderer<T, TFilterData, unknown>[],
		private _options: IAbstractTreeOptions<T, TFilterData> = {}
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options})`);
		if (_options.keyboardNavigationLabelProvider && (_options.findWidgetEnabled ?? true)) {
			this.findFilter = new FindFilter(_options.keyboardNavigationLabelProvider, _options.filter as ITreeFilter<T, FuzzyScore>, _options.defaultFindVisibility);
			_options = { ..._options, filter: this.findFilter as ITreeFilter<T, TFilterData> }; // TODO need typescript help here
			this.disposables.add(this.findFilter);
		}

		this.model = this.createModel(_user, _options);
		this.treeDelegate = new ComposedTreeDelegate<T, ITreeNode<T, TFilterData>>(delegate);

		const activeNodes = this.disposables.add(new EventCollection(this.onDidChangeActiveNodesRelay.event));
		consoleObservableLogger.debug(`constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options}): activeNodes → ${activeNodes}`);
		const renderedIndentGuides = new SetMap<ITreeNode<T, TFilterData>, HTMLDivElement>();
		consoleObservableLogger.debug(`constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options}): renderedIndentGuides → ${renderedIndentGuides}`);
		this.renderers = renderers.map(r => new TreeRenderer<T, TFilterData, TRef, unknown>(r, this.model, this.onDidChangeCollapseStateRelay.event, activeNodes, renderedIndentGuides, _options));
		for (const r of this.renderers) {
			this.disposables.add(r);
		}

		this.focus = new Trait(() => this.view.getFocusedElements()[0], _options.identityProvider);
		this.selection = new Trait(() => this.view.getSelectedElements()[0], _options.identityProvider);
		this.anchor = new Trait(() => this.view.getAnchorElement(), _options.identityProvider);
		this.view = new TreeNodeList(_user, container, this.treeDelegate, this.renderers, this.focus, this.selection, this.anchor, { ...asListOptions(() => this.model, this.disposables, _options), tree: this, stickyScrollProvider: () => this.stickyScrollController });

		this.setupModel(this.model); // model needs to be setup after the traits have been created

		if (_options.keyboardSupport !== false) {
			const onKeyDown = Event.chain(this.view.onKeyDown, $ =>
				$.filter(e => !isEditableElement(e.target as HTMLElement))
					.map(e => new StandardKeyboardEvent(e))
			);

			Event.chain(onKeyDown, $ => $.filter(e => e.keyCode === KeyCode.LeftArrow))(this.onLeftArrow, this, this.disposables);
			Event.chain(onKeyDown, $ => $.filter(e => e.keyCode === KeyCode.RightArrow))(this.onRightArrow, this, this.disposables);
			Event.chain(onKeyDown, $ => $.filter(e => e.keyCode === KeyCode.Space))(this.onSpace, this, this.disposables);
		}

		if ((_options.findWidgetEnabled ?? true) && _options.keyboardNavigationLabelProvider && _options.contextViewProvider) {
			const findOptions: IFindControllerOptions = {
				styles: _options.findWidgetStyles,
				defaultFindMode: _options.defaultFindMode,
				defaultFindMatchType: _options.defaultFindMatchType,
				showNotFoundMessage: _options.showNotFoundMessage,
				findWidgetContainer: _options.findWidgetContainer,
			};
			this.findController = this.disposables.add(new FindController(this, this.findFilter!, _options.contextViewProvider, findOptions));
			this.focusNavigationFilter = node => this.findController!.shouldAllowFocus(node);
			this.onDidChangeFindOpenState = this.findController.onDidChangeOpenState;
			this.onDidChangeFindMode = this.findController.onDidChangeMode;
			this.onDidChangeFindMatchType = this.findController.onDidChangeMatchType;
		} else {
			consoleObservableLogger.debug(`constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options}): this.onDidChangeFindOpenState → ${this.onDidChangeFindOpenState}`);
			this.onDidChangeFindMode = Event.None;
			this.onDidChangeFindMatchType = Event.None;
			consoleObservableLogger.debug(`constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options}): this.onDidChangeFindMode → ${this.onDidChangeFindMode}`);
		}

		consoleObservableLogger.debug(`constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options}): this.onDidChangeFindMatchType → ${this.onDidChangeFindMatchType}`);
		if (_options.enableStickyScroll) {
			this.stickyScrollController = new StickyScrollController(this, this.model, this.view, this.renderers, this.treeDelegate, _options);
			this.onDidChangeStickyScrollFocused = this.stickyScrollController.onDidChangeHasFocus;
		}

		this.styleElement = createStyleSheet(this.view.getHTMLElement());
		this.getHTMLElement().classList.toggle('always', this._options.renderIndentGuides === RenderIndentGuides.Always);
		consoleObservableLogger.debug(`<<< Exiting constructor(_user=${_user},container=${container},delegate=${delegate},renderers=${renderers},_options=${_options})`);
	}

	updateOptions(optionsUpdate: IAbstractTreeOptionsUpdate<T> = {}): void {
		this._options = { ...this._options, ...optionsUpdate };

		for (const renderer of this.renderers) {
			renderer.updateOptions(optionsUpdate);
		}

		this.view.updateOptions(optionsUpdate);
		this.findController?.updateOptions(optionsUpdate);
		this.updateStickyScroll(optionsUpdate);

		this._onDidUpdateOptions.fire(this._options);

		this.getHTMLElement().classList.toggle('always', this._options.renderIndentGuides === RenderIndentGuides.Always);
	}

	get options(): IAbstractTreeOptions<T, TFilterData> {
		return this._options;
	}

	private updateStickyScroll(optionsUpdate: IAbstractTreeOptionsUpdate<T>) {
		consoleObservableLogger.debug(`>>> Entering updateStickyScroll(optionsUpdate=${optionsUpdate})`);
		if (!this.stickyScrollController && this._options.enableStickyScroll) {
			this.stickyScrollController = new StickyScrollController(this, this.model, this.view, this.renderers, this.treeDelegate, this._options);
			this.onDidChangeStickyScrollFocused = this.stickyScrollController.onDidChangeHasFocus;
		} else if (this.stickyScrollController && !this._options.enableStickyScroll) {
			consoleObservableLogger.debug(`updateStickyScroll(optionsUpdate=${optionsUpdate}): this.onDidChangeStickyScrollFocused → ${this.onDidChangeStickyScrollFocused}`);
			this.onDidChangeStickyScrollFocused = Event.None;
			this.stickyScrollController.dispose();
			this.stickyScrollController = undefined;
		}
		this.stickyScrollController?.updateOptions(optionsUpdate);
	}

	updateWidth(element: TRef): void {
		const index = this.model.getListIndex(element);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering updateWidth(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting updateWidth(element=${element})`);
			return;
		}

		this.view.updateWidth(index);
	}

	// Widget

	getHTMLElement(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getHTMLElement()');
		consoleObservableLogger.debug('<<< Exiting getHTMLElement()');
		return this.view.getHTMLElement();
	}

	get contentHeight(): number {
		return this.view.contentHeight;
	}

	get contentWidth(): number {
		return this.view.contentWidth;
	}

	get onDidChangeContentHeight(): Event<number> {
		return this.view.onDidChangeContentHeight;
	}

	get onDidChangeContentWidth(): Event<number> {
		return this.view.onDidChangeContentWidth;
	}

	get scrollTop(): number {
		return this.view.scrollTop;
	}

	set scrollTop(scrollTop: number) {
		this.view.scrollTop = scrollTop;
	}

	get scrollLeft(): number {
		consoleObservableLogger.debug(`>>> Entering scrollLeft(scrollLeft=${scrollLeft})`);
		consoleObservableLogger.debug(`<<< Exiting scrollLeft(scrollLeft=${scrollLeft})`);
		return this.view.scrollLeft;
	}

	set scrollLeft(scrollLeft: number) {
		this.view.scrollLeft = scrollLeft;
	}

	get scrollHeight(): number {
		return this.view.scrollHeight;
	}

	get renderHeight(): number {
		return this.view.renderHeight;
	}

	get firstVisibleElement(): T | undefined {
		let index = this.view.firstVisibleIndex;

		if (this.stickyScrollController) {
			index += this.stickyScrollController.count;
		}

		if (index < 0 || index >= this.view.length) {
			return undefined;
		}

		const node = this.view.element(index);
		return node.element;
	}

	get lastVisibleElement(): T {
		const index = this.view.lastVisibleIndex;
		const node = this.view.element(index);
		return node.element;
	}

	get ariaLabel(): string {
		consoleObservableLogger.debug(`>>> Entering ariaLabel(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting ariaLabel(value=${value})`);
		return this.view.ariaLabel;
	}

	set ariaLabel(value: string) {
		this.view.ariaLabel = value;
	}

	get selectionSize() {
		consoleObservableLogger.debug('>>> Entering selectionSize()');
		consoleObservableLogger.debug('<<< Exiting selectionSize()');
		return this.selection.getNodes().length;
	}

	domFocus(): void {
		if (this.stickyScrollController?.focusedLast()) {
			this.stickyScrollController.domFocus();
		} else {
			this.view.domFocus();
		}
	}

	isDOMFocused(): boolean {
		consoleObservableLogger.debug('>>> Entering isDOMFocused()');
		consoleObservableLogger.debug('<<< Exiting isDOMFocused()');
		return isActiveElement(this.getHTMLElement());
	}

	layout(height?: number, width?: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(height=${height},width=${width})`);
		this.view.layout(height, width);
		consoleObservableLogger.debug(`<<< Exiting layout(height=${height},width=${width})`);
	}

	style(styles: IListStyles): void {
		const suffix = `.${this.view.domId}`;
		const content: string[] = [];

		if (styles.treeIndentGuidesStroke) {
			consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
			content.push(`.monaco-list${suffix}:hover .monaco-tl-indent > .indent-guide, .monaco-list${suffix}.always .monaco-tl-indent > .indent-guide  { opacity: 1; border-color: ${styles.treeInactiveIndentGuidesStroke}; }`);
			consoleObservableLogger.debug(`<<< Exiting style(styles=${styles})`);
			content.push(`.monaco-list${suffix} .monaco-tl-indent > .indent-guide.active { opacity: 1; border-color: ${styles.treeIndentGuidesStroke}; }`);
		}

		// Sticky Scroll Background
		const stickyScrollBackground = styles.treeStickyScrollBackground ?? styles.listBackground;
		if (stickyScrollBackground) {
			content.push(`.monaco-list${suffix} .monaco-scrollable-element .monaco-tree-sticky-container { background-color: ${stickyScrollBackground}; }`);
			content.push(`.monaco-list${suffix} .monaco-scrollable-element .monaco-tree-sticky-container .monaco-tree-sticky-row { background-color: ${stickyScrollBackground}; }`);
		}

		// Sticky Scroll Border
		if (styles.treeStickyScrollBorder) {
			content.push(`.monaco-list${suffix} .monaco-scrollable-element .monaco-tree-sticky-container { border-bottom: 1px solid ${styles.treeStickyScrollBorder}; }`);
		}

		// Sticky Scroll Shadow
		if (styles.treeStickyScrollShadow) {
			content.push(`.monaco-list${suffix} .monaco-scrollable-element .monaco-tree-sticky-container .monaco-tree-sticky-container-shadow { box-shadow: ${styles.treeStickyScrollShadow} 0 6px 6px -6px inset; height: 3px; }`);
		}

		// Sticky Scroll Focus
		if (styles.listFocusForeground) {
			content.push(`.monaco-list${suffix}.sticky-scroll-focused .monaco-scrollable-element .monaco-tree-sticky-container:focus .monaco-list-row.focused { color: ${styles.listFocusForeground}; }`);
			content.push(`.monaco-list${suffix}:not(.sticky-scroll-focused) .monaco-scrollable-element .monaco-tree-sticky-container .monaco-list-row.focused { color: inherit; }`);
		}

		// Sticky Scroll Focus Outlines
		const focusAndSelectionOutline = asCssValueWithDefault(styles.listFocusAndSelectionOutline, asCssValueWithDefault(styles.listSelectionOutline, styles.listFocusOutline ?? ''));
		consoleObservableLogger.debug(`style(styles=${styles}): focusAndSelectionOutline → ${focusAndSelectionOutline}`);
		if (focusAndSelectionOutline) { // default: listFocusOutline
			content.push(`.monaco-list${suffix}.sticky-scroll-focused .monaco-scrollable-element .monaco-tree-sticky-container:focus .monaco-list-row.focused.selected { outline: 1px solid ${focusAndSelectionOutline}; outline-offset: -1px;}`);
			content.push(`.monaco-list${suffix}:not(.sticky-scroll-focused) .monaco-scrollable-element .monaco-tree-sticky-container .monaco-list-row.focused.selected { outline: inherit;}`);
		}

		if (styles.listFocusOutline) { // default: set
			content.push(`.monaco-list${suffix}.sticky-scroll-focused .monaco-scrollable-element .monaco-tree-sticky-container:focus .monaco-list-row.focused { outline: 1px solid ${styles.listFocusOutline}; outline-offset: -1px; }`);
			content.push(`.monaco-list${suffix}:not(.sticky-scroll-focused) .monaco-scrollable-element .monaco-tree-sticky-container .monaco-list-row.focused { outline: inherit; }`);

			content.push(`.context-menu-visible .monaco-list${suffix}.last-focused.sticky-scroll-focused .monaco-scrollable-element .monaco-tree-sticky-container .monaco-list-row.passive-focused { outline: 1px solid ${styles.listFocusOutline}; outline-offset: -1px; }`);

			content.push(`.context-menu-visible .monaco-list${suffix}.last-focused.sticky-scroll-focused .monaco-list-rows .monaco-list-row.focused { outline: inherit; }`);
			content.push(`.context-menu-visible .monaco-list${suffix}.last-focused:not(.sticky-scroll-focused) .monaco-tree-sticky-container .monaco-list-rows .monaco-list-row.focused { outline: inherit; }`);
		}

		this.styleElement.textContent = content.join('\n');

		this.view.style(styles);
	}

	// Tree navigation

	getParentElement(location: TRef): T {
		consoleObservableLogger.debug(`>>> Entering getParentElement(location=${location})`);
		const parentRef = this.model.getParentNodeLocation(location);
		consoleObservableLogger.debug(`getParentElement(location=${location}): parentRef → ${parentRef}`);
		const parentNode = this.model.getNode(parentRef);
		consoleObservableLogger.debug(`getParentElement(location=${location}): parentNode → ${parentNode}`);
		consoleObservableLogger.debug(`<<< Exiting getParentElement(location=${location})`);
		return parentNode.element;
	}

	getFirstElementChild(location: TRef): T | undefined {
		consoleObservableLogger.debug(`>>> Entering getFirstElementChild(location=${location})`);
		consoleObservableLogger.debug(`<<< Exiting getFirstElementChild(location=${location})`);
		return this.model.getFirstElementChild(location);
	}

	// Tree

	getNode(location?: TRef): ITreeNode<T, TFilterData> {
		return this.model.getNode(location);
	}

	getNodeLocation(node: ITreeNode<T, TFilterData>): TRef {
		consoleObservableLogger.debug(`>>> Entering getNodeLocation(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting getNodeLocation(node=${node})`);
		return this.model.getNodeLocation(node);
	}

	collapse(location: TRef, recursive: boolean = false): boolean {
		consoleObservableLogger.debug(`>>> Entering collapse(location=${location},recursive=${recursive})`);
		consoleObservableLogger.debug(`<<< Exiting collapse(location=${location},recursive=${recursive})`);
		return this.model.setCollapsed(location, true, recursive);
	}

	expand(location: TRef, recursive: boolean = false): boolean {
		consoleObservableLogger.debug(`>>> Entering expand(location=${location},recursive=${recursive})`);
		consoleObservableLogger.debug(`<<< Exiting expand(location=${location},recursive=${recursive})`);
		return this.model.setCollapsed(location, false, recursive);
	}

	toggleCollapsed(location: TRef, recursive: boolean = false): boolean {
		consoleObservableLogger.debug(`>>> Entering toggleCollapsed(location=${location},recursive=${recursive})`);
		consoleObservableLogger.debug(`<<< Exiting toggleCollapsed(location=${location},recursive=${recursive})`);
		return this.model.setCollapsed(location, undefined, recursive);
	}

	expandAll(): void {
		consoleObservableLogger.debug('>>> Entering expandAll()');
		this.model.setCollapsed(this.model.rootRef, false, true);
		consoleObservableLogger.debug('<<< Exiting expandAll()');
	}

	collapseAll(): void {
		consoleObservableLogger.debug('>>> Entering collapseAll()');
		this.model.setCollapsed(this.model.rootRef, true, true);
		consoleObservableLogger.debug('<<< Exiting collapseAll()');
	}

	isCollapsible(location: TRef): boolean {
		consoleObservableLogger.debug(`>>> Entering isCollapsible(location=${location})`);
		consoleObservableLogger.debug(`<<< Exiting isCollapsible(location=${location})`);
		return this.model.isCollapsible(location);
	}

	setCollapsible(location: TRef, collapsible?: boolean): boolean {
		consoleObservableLogger.debug(`>>> Entering setCollapsible(location=${location},collapsible=${collapsible})`);
		consoleObservableLogger.debug(`<<< Exiting setCollapsible(location=${location},collapsible=${collapsible})`);
		return this.model.setCollapsible(location, collapsible);
	}

	isCollapsed(location: TRef): boolean {
		consoleObservableLogger.debug(`>>> Entering isCollapsed(location=${location})`);
		consoleObservableLogger.debug(`<<< Exiting isCollapsed(location=${location})`);
		return this.model.isCollapsed(location);
	}

	expandTo(location: TRef): void {
		consoleObservableLogger.debug(`>>> Entering expandTo(location=${location})`);
		this.model.expandTo(location);
		consoleObservableLogger.debug(`<<< Exiting expandTo(location=${location})`);
	}

	triggerTypeNavigation(): void {
		consoleObservableLogger.debug('>>> Entering triggerTypeNavigation()');
		this.view.triggerTypeNavigation();
		consoleObservableLogger.debug('<<< Exiting triggerTypeNavigation()');
	}

	openFind(): void {
		consoleObservableLogger.debug('>>> Entering openFind()');
		this.findController?.open();
		consoleObservableLogger.debug('<<< Exiting openFind()');
	}

	closeFind(): void {
		consoleObservableLogger.debug('>>> Entering closeFind()');
		this.findController?.close();
		consoleObservableLogger.debug('<<< Exiting closeFind()');
	}

	refilter(): void {
		consoleObservableLogger.debug('>>> Entering refilter()');
		this._onWillRefilter.fire(undefined);
		this.model.refilter();
		consoleObservableLogger.debug('<<< Exiting refilter()');
	}

	setAnchor(element: TRef | undefined): void {
		if (typeof element === 'undefined') {
			return this.view.setAnchor(undefined);
		}

		this.eventBufferer.bufferEvents(() => {
			const node = this.model.getNode(element);
			consoleObservableLogger.debug(`setAnchor(element=${element}): node → ${node}`);
			this.anchor.set([node]);

			const index = this.model.getListIndex(element);

			if (index > -1) {
				this.view.setAnchor(index, true);
			}
		});
	}

	getAnchor(): T | undefined {
		consoleObservableLogger.debug('>>> Entering getAnchor()');
		consoleObservableLogger.debug('<<< Exiting getAnchor()');
		return this.anchor.get().at(0);
	}

	setSelection(elements: TRef[], browserEvent?: UIEvent): void {
		this.eventBufferer.bufferEvents(() => {
			const nodes = elements.map(e => this.model.getNode(e));
			this.selection.set(nodes, browserEvent);
			consoleObservableLogger.debug(`setSelection(elements=${elements},browserEvent=${browserEvent}): nodes → ${nodes}`);

			const indexes = elements.map(e => this.model.getListIndex(e)).filter(i => i > -1);
			this.view.setSelection(indexes, browserEvent, true);
		});
	}

	getSelection(): T[] {
		consoleObservableLogger.debug('>>> Entering getSelection()');
		consoleObservableLogger.debug('<<< Exiting getSelection()');
		return this.selection.get();
	}

	setFocus(elements: TRef[], browserEvent?: UIEvent): void {
		this.eventBufferer.bufferEvents(() => {
			const nodes = elements.map(e => this.model.getNode(e));
			this.focus.set(nodes, browserEvent);
			consoleObservableLogger.debug(`setFocus(elements=${elements},browserEvent=${browserEvent}): nodes → ${nodes}`);

			const indexes = elements.map(e => this.model.getListIndex(e)).filter(i => i > -1);
			this.view.setFocus(indexes, browserEvent, true);
		});
	}

	focusNext(n = 1, loop = false, browserEvent?: UIEvent, filter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined = (isKeyboardEvent(browserEvent) && browserEvent.altKey) ? undefined : this.focusNavigationFilter): void {
		this.view.focusNext(n, loop, browserEvent, filter);
	}

	focusPrevious(n = 1, loop = false, browserEvent?: UIEvent, filter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined = (isKeyboardEvent(browserEvent) && browserEvent.altKey) ? undefined : this.focusNavigationFilter): void {
		this.view.focusPrevious(n, loop, browserEvent, filter);
	}

	focusNextPage(browserEvent?: UIEvent, filter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined = (isKeyboardEvent(browserEvent) && browserEvent.altKey) ? undefined : this.focusNavigationFilter): Promise<void> {
		return this.view.focusNextPage(browserEvent, filter);
	}

	focusPreviousPage(browserEvent?: UIEvent, filter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined = (isKeyboardEvent(browserEvent) && browserEvent.altKey) ? undefined : this.focusNavigationFilter): Promise<void> {
		return this.view.focusPreviousPage(browserEvent, filter, () => this.stickyScrollController?.height ?? 0);
	}

	focusLast(browserEvent?: UIEvent, filter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined = (isKeyboardEvent(browserEvent) && browserEvent.altKey) ? undefined : this.focusNavigationFilter): void {
		this.view.focusLast(browserEvent, filter);
	}

	focusFirst(browserEvent?: UIEvent, filter: ((node: ITreeNode<T, TFilterData>) => boolean) | undefined = (isKeyboardEvent(browserEvent) && browserEvent.altKey) ? undefined : this.focusNavigationFilter): void {
		this.view.focusFirst(browserEvent, filter);
	}

	getFocus(): T[] {
		return this.focus.get();
	}

	getStickyScrollFocus(): T[] {
		consoleObservableLogger.debug('>>> Entering getStickyScrollFocus()');
		const focus = this.stickyScrollController?.getFocus();
		consoleObservableLogger.debug('<<< Exiting getStickyScrollFocus()');
		return focus !== undefined ? [focus] : [];
	}

	getFocusedPart(): AbstractTreePart {
		consoleObservableLogger.debug('>>> Entering getFocusedPart()');
		consoleObservableLogger.debug('<<< Exiting getFocusedPart()');
		return this.stickyScrollController?.focusedLast() ? AbstractTreePart.StickyScroll : AbstractTreePart.Tree;
	}

	reveal(location: TRef, relativeTop?: number): void {
		this.model.expandTo(location);

		const index = this.model.getListIndex(location);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering reveal(location=${location},relativeTop=${relativeTop})`);
			return;
		}

		if (!this.stickyScrollController) {
			this.view.reveal(index, relativeTop);
		} else {
			const paddingTop = this.stickyScrollController.nodePositionTopBelowWidget(this.getNode(location));
			this.view.reveal(index, relativeTop, paddingTop);
			consoleObservableLogger.debug(`reveal(location=${location},relativeTop=${relativeTop}): paddingTop → ${paddingTop}`);
		}
	}

	/**
	 * Returns the relative position of an element rendered in the list.
	 * Returns `null` if the element isn't *entirely* in the visible viewport.
	 */
	getRelativeTop(location: TRef): number | null {
		const index = this.model.getListIndex(location);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering getRelativeTop(location=${location})`);
			consoleObservableLogger.debug(`<<< Exiting getRelativeTop(location=${location})`);
			return null;
		}

		const stickyScrollNode = this.stickyScrollController?.getNode(this.getNode(location));
		consoleObservableLogger.debug(`getRelativeTop(location=${location}): stickyScrollNode → ${stickyScrollNode}`);
		return this.view.getRelativeTop(index, stickyScrollNode?.position ?? this.stickyScrollController?.height);
	}

	/**
	 * Returns the absolute top offset of an element in the tree's scroll/content
	 * space, or `undefined` when the element is not in the tree. Unlike
	 * {@link getRelativeTop}, this reads the layout height model, so it also
	 * resolves elements outside the rendered viewport.
	 */
	getElementTop(location: TRef): number | undefined {
		const index = this.model.getListIndex(location);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering getElementTop(location=${location})`);
		consoleObservableLogger.debug(`<<< Exiting getElementTop(location=${location})`);
			return undefined;
		}

		return this.view.getElementTop(index);
	}

	getViewState(identityProvider = this.options.identityProvider): AbstractTreeViewState {
		if (!identityProvider) {
			consoleObservableLogger.debug(`>>> Entering getViewState(identityProvider=${identityProvider})`);
			consoleObservableLogger.debug(`<<< Exiting getViewState(identityProvider=${identityProvider})`);
			throw new TreeError(this._user, 'Can\'t get tree view state without an identity provider');
		}

		const getId = (element: T | null) => identityProvider.getId(element!).toString();
		const state = AbstractTreeViewState.empty(this.scrollTop);
		for (const focus of this.getFocus()) {
			state.focus.add(getId(focus));
		}
		for (const selection of this.getSelection()) {
			state.selection.add(getId(selection));
		}

		const root = this.model.getNode();
		consoleObservableLogger.warn(`getViewState(identityProvider=${identityProvider}): root → ${root}`);
		const stack = [root];

		while (stack.length > 0) {
			const node = stack.pop()!;
			consoleObservableLogger.debug(`getViewState(identityProvider=${identityProvider}): node → ${node}`);

			if (node !== root && node.collapsible) {
				state.expanded[getId(node.element)] = node.collapsed ? 0 : 1;
			}

			insertInto(stack, stack.length, node.children);
		}

		return state;
	}

	// List

	private onLeftArrow(e: StandardKeyboardEvent): void {
		e.preventDefault();
		e.stopPropagation();

		const nodes = this.view.getFocusedElements();
		consoleObservableLogger.debug(`onLeftArrow(e=${e}): nodes → ${nodes}`);

		if (nodes.length === 0) {
			consoleObservableLogger.debug(`>>> Entering onLeftArrow(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onLeftArrow(e=${e})`);
			return;
		}

		const node = nodes[0];
		const location = this.model.getNodeLocation(node);
		const didChange = this.model.setCollapsed(location, true);
		consoleObservableLogger.debug(`onLeftArrow(e=${e}): didChange → ${didChange}`);

		if (!didChange) {
			const parentLocation = this.model.getParentNodeLocation(location);
			consoleObservableLogger.debug(`onLeftArrow(e=${e}): parentLocation → ${parentLocation}`);

			if (!parentLocation) {
				return;
			}

			const parentListIndex = this.model.getListIndex(parentLocation);
			consoleObservableLogger.debug(`onLeftArrow(e=${e}): parentListIndex → ${parentListIndex}`);

			this.view.reveal(parentListIndex);
			this.view.setFocus([parentListIndex]);
		}
	}

	private onRightArrow(e: StandardKeyboardEvent): void {
		e.preventDefault();
		e.stopPropagation();

		const nodes = this.view.getFocusedElements();
		consoleObservableLogger.debug(`onRightArrow(e=${e}): nodes → ${nodes}`);

		if (nodes.length === 0) {
			consoleObservableLogger.debug(`>>> Entering onRightArrow(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onRightArrow(e=${e})`);
			return;
		}

		const node = nodes[0];
		const location = this.model.getNodeLocation(node);
		const didChange = this.model.setCollapsed(location, false);
		consoleObservableLogger.debug(`onRightArrow(e=${e}): didChange → ${didChange}`);

		if (!didChange) {
			if (!node.children.some(child => child.visible)) {
				return;
			}

			const [focusedIndex] = this.view.getFocus();
			const firstChildIndex = focusedIndex + 1;

			this.view.reveal(firstChildIndex);
			this.view.setFocus([firstChildIndex]);
		}
	}

	private onSpace(e: StandardKeyboardEvent): void {
		e.preventDefault();
		e.stopPropagation();

		const nodes = this.view.getFocusedElements();
		consoleObservableLogger.debug(`onSpace(e=${e}): nodes → ${nodes}`);

		if (nodes.length === 0) {
			consoleObservableLogger.debug(`>>> Entering onSpace(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onSpace(e=${e})`);
			return;
		}

		const node = nodes[0];
		const location = this.model.getNodeLocation(node);
		const recursive = e.browserEvent.altKey;

		this.model.setCollapsed(location, undefined, recursive);
	}

	protected abstract createModel(user: string, options: IAbstractTreeOptions<T, TFilterData>): ITreeModel<T, TFilterData, TRef>;

	private readonly modelDisposables = new DisposableStore();
	private setupModel(model: ITreeModel<T, TFilterData, TRef>) {
		consoleObservableLogger.debug(`>>> Entering setupModel(model=${model})`);
		this.modelDisposables.clear();

		this.modelDisposables.add(model.onDidSpliceRenderedNodes(({ start, deleteCount, elements }) => this.view.splice(start, deleteCount, elements)));

		const onDidModelSplice = Event.forEach(model.onDidSpliceModel, e => {
			this.eventBufferer.bufferEvents(() => {
				this.focus.onDidModelSplice(e);
				this.selection.onDidModelSplice(e);
			});
		}, this.modelDisposables);

		// Make sure the `forEach` always runs
		onDidModelSplice(() => null, null, this.modelDisposables);

		// Active nodes can change when the model changes or when focus or selection change.
		// We debounce it with 0 delay since these events may fire in the same stack and we only
		// want to run this once. It also doesn't matter if it runs on the next tick since it's only
		// a nice to have UI feature.
		const activeNodesEmitter = this.modelDisposables.add(new Emitter<ITreeNode<T, TFilterData>[]>());
		consoleObservableLogger.debug(`setupModel(model=${model}): activeNodesEmitter → ${activeNodesEmitter}`);
		const activeNodesDebounce = this.modelDisposables.add(new Delayer(0));
		consoleObservableLogger.debug(`setupModel(model=${model}): activeNodesDebounce → ${activeNodesDebounce}`);
		this.modelDisposables.add(Event.any(onDidModelSplice, this.focus.onDidChange, this.selection.onDidChange)(() => {
			activeNodesDebounce.trigger(() => {
				const set = new Set<ITreeNode<T, TFilterData>>();

				for (const node of this.focus.getNodes()) {
					set.add(node as ITreeNode<T, TFilterData>);
				}

				for (const node of this.selection.getNodes()) {
					set.add(node as ITreeNode<T, TFilterData>);
				}

				activeNodesEmitter.fire([...set.values()]);
			});
		}));

		this.onDidChangeActiveNodesRelay.input = activeNodesEmitter.event;
		this.onDidChangeModelRelay.input = Event.signal(model.onDidSpliceModel);
		this.onDidChangeCollapseStateRelay.input = model.onDidChangeCollapseState;
		this.onDidChangeRenderNodeCountRelay.input = model.onDidChangeRenderNodeCount;
		this.onDidSpliceModelRelay.input = model.onDidSpliceModel;

		// Announce collapse state changes for screen readers (VoiceOver doesn't reliably
		// announce aria-expanded changes on already-focused elements)
		if (isMacintosh) {
			this.modelDisposables.add(model.onDidChangeCollapseState(e => {
				const { node, deep } = e;
				if (node.collapsible && !deep && this.isDOMFocused()) {
					alert(node.collapsed ? localize('treeNodeCollapsed', "collapsed") : localize('treeNodeExpanded', "expanded"));
					consoleObservableLogger.debug(`<<< Exiting setupModel(model=${model})`);
				}
			}));
		}
	}

	navigate(start?: TRef): ITreeNavigator<T> {
		consoleObservableLogger.debug(`>>> Entering navigate(start=${start})`);
		consoleObservableLogger.debug(`<<< Exiting navigate(start=${start})`);
		return new TreeNavigator(this.view, this.model, start);
	}

	delegateScrollFromMouseWheelEvent(browserEvent: IMouseWheelEvent): void {
		consoleObservableLogger.debug(`>>> Entering delegateScrollFromMouseWheelEvent(browserEvent=${browserEvent})`);
		this.view.delegateScrollFromMouseWheelEvent(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting delegateScrollFromMouseWheelEvent(browserEvent=${browserEvent})`);
	}

	dispose(): void {
		dispose(this.disposables);
		this.stickyScrollController?.dispose();
		this.view.dispose();
		this.modelDisposables.dispose();
	}
}

interface ITreeNavigatorView<T, TFilterData> {
	readonly length: number;
	element(index: number): ITreeNode<T, TFilterData>;
}

class TreeNavigator<T, TFilterData, TRef> implements ITreeNavigator<T> {

	private index: number;

	constructor(private view: ITreeNavigatorView<T, TFilterData>, private model: ITreeModel<T, TFilterData, TRef>, start?: TRef) {
		consoleObservableLogger.debug(`>>> Entering constructor(start=${start})`);
		if (start) {
			this.index = this.model.getListIndex(start);
		} else {
			this.index = -1;
			consoleObservableLogger.debug(`constructor(start=${start}): this.index → ${this.index}`);
		}
	}

	current(): T | null {
		if (this.index < 0 || this.index >= this.view.length) {
			consoleObservableLogger.debug('>>> Entering current()');
		consoleObservableLogger.debug('<<< Exiting current()');
			return null;
		}

		return this.view.element(this.index).element;
	}

	previous(): T | null {
		consoleObservableLogger.debug('>>> Entering previous()');
		this.index--;
		consoleObservableLogger.debug('<<< Exiting previous()');
		return this.current();
	}

	next(): T | null {
		consoleObservableLogger.debug('>>> Entering next()');
		this.index++;
		consoleObservableLogger.debug('<<< Exiting next()');
		return this.current();
	}

	first(): T | null {
		consoleObservableLogger.debug('>>> Entering first()');
		this.index = 0;
		consoleObservableLogger.debug(`first(): this.index → ${this.index}`);
		return this.current();
	}

	last(): T | null {
		consoleObservableLogger.debug('>>> Entering last()');
		this.index = this.view.length - 1;
		consoleObservableLogger.debug('<<< Exiting last()');
		return this.current();
	}
}
