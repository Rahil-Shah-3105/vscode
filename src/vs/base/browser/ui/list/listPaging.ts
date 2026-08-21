/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { range } from '../../../common/arrays.js';
import { CancellationTokenSource } from '../../../common/cancellation.js';
import { Event } from '../../../common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../common/lifecycle.js';
import { IPagedModel } from '../../../common/paging.js';
import { ScrollbarVisibility } from '../../../common/scrollable.js';
import './list.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { IListContextMenuEvent, IListElementRenderDetails, IListEvent, IListMouseEvent, IListRenderer, IListVirtualDelegate } from './list.js';
import { IListAccessibilityProvider, IListOptions, IListOptionsUpdate, IListStyles, List, TypeNavigationMode } from './listWidget.js';
import { isActiveElement } from '../../dom.js';

export interface IPagedRenderer<TElement, TTemplateData> extends IListRenderer<TElement, TTemplateData> {
	renderPlaceholder(index: number, templateData: TTemplateData): void;
}

export interface ITemplateData<T> {
	data?: T;
	disposable?: IDisposable;
}

class PagedRenderer<TElement, TTemplateData> implements IListRenderer<number, ITemplateData<TTemplateData>> {

	get templateId(): string { return this.renderer.templateId; }

	constructor(
		private renderer: IPagedRenderer<TElement, TTemplateData>,
		private modelProvider: () => IPagedModel<TElement>
	) { }

	renderTemplate(container: HTMLElement): ITemplateData<TTemplateData> {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const data = this.renderer.renderTemplate(container);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): data → ${data}`);
		return { data, disposable: Disposable.None };
	}

	renderElement(index: number, _: number, data: ITemplateData<TTemplateData>, details?: IListElementRenderDetails): void {
		data.disposable?.dispose();

		if (!data.data) {
			consoleObservableLogger.debug(`>>> Entering renderElement(index=${index},_=${_},data=${data},details=${details})`);
			return;
		}

		const model = this.modelProvider();

		if (model.isResolved(index)) {
			return this.renderer.renderElement(model.get(index), index, data.data, details);
		}

		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`renderElement(index=${index},_=${_},data=${data},details=${details}): cts → ${cts}`);
		const promise = model.resolve(index, cts.token);
		consoleObservableLogger.debug(`renderElement(index=${index},_=${_},data=${data},details=${details}): promise → ${promise}`);
		data.disposable = { dispose: () => cts.cancel() };

		this.renderer.renderPlaceholder(index, data.data);
		promise.then(entry => this.renderer.renderElement(entry, index, data.data!, details));
		consoleObservableLogger.debug('>>> Entering dispose()');
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	disposeTemplate(data: ITemplateData<TTemplateData>): void {
		if (data.disposable) {
			consoleObservableLogger.debug(`>>> Entering disposeTemplate(data=${data})`);
			data.disposable.dispose();
			data.disposable = undefined;
			consoleObservableLogger.debug(`disposeTemplate(data=${data}): data.disposable → ${data.disposable}`);
		}
		if (data.data) {
			this.renderer.disposeTemplate(data.data);
			data.data = undefined;
			consoleObservableLogger.debug(`disposeTemplate(data=${data}): data.data → ${data.data}`);
		}
	}
}

class PagedAccessibilityProvider<T> implements IListAccessibilityProvider<number> {

	constructor(
		private modelProvider: () => IPagedModel<T>,
		private accessibilityProvider: IListAccessibilityProvider<T>
	) { }

	getWidgetAriaLabel() {
		consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
		consoleObservableLogger.debug(`>>> Entering getAriaLabel(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getAriaLabel(index=${index})`);
		consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
		return this.accessibilityProvider.getWidgetAriaLabel();
	}

	getAriaLabel(index: number) {
		const model = this.modelProvider();

		if (!model.isResolved(index)) {
			return null;
		}

		return this.accessibilityProvider.getAriaLabel(model.get(index));
	}
}

export interface IPagedListOptions<T> {
	readonly typeNavigationEnabled?: boolean;
	readonly typeNavigationMode?: TypeNavigationMode;
	readonly ariaLabel?: string;
	readonly keyboardSupport?: boolean;
	readonly multipleSelectionSupport?: boolean;
	readonly accessibilityProvider?: IListAccessibilityProvider<T>;

	// list view options
	readonly useShadows?: boolean;
	readonly verticalScrollMode?: ScrollbarVisibility;
	readonly setRowLineHeight?: boolean;
	readonly setRowHeight?: boolean;
	readonly supportDynamicHeights?: boolean;
	readonly mouseSupport?: boolean;
	readonly horizontalScrolling?: boolean;
	readonly scrollByPage?: boolean;
	readonly paddingBottom?: number;
	readonly alwaysConsumeMouseWheel?: boolean;
}

function fromPagedListOptions<T>(modelProvider: () => IPagedModel<T>, options: IPagedListOptions<T>): IListOptions<number> {
	return {
		...options,
		accessibilityProvider: options.accessibilityProvider && new PagedAccessibilityProvider(modelProvider, options.accessibilityProvider)
	};
}

export class PagedList<T> implements IDisposable {

	private readonly list: List<number>;
	private _model!: IPagedModel<T>;
	private readonly modelDisposables = new DisposableStore();

	constructor(
		user: string,
		container: HTMLElement,
		virtualDelegate: IListVirtualDelegate<number>,
		renderers: IPagedRenderer<T, any>[],
		options: IPagedListOptions<T> = {}
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},renderers=${renderers},options=${options})`);
		const modelProvider = () => this.model;
		const pagedRenderers = renderers.map(r => new PagedRenderer<T, ITemplateData<T>>(r, modelProvider));
		this.list = new List(user, container, virtualDelegate, pagedRenderers, fromPagedListOptions(modelProvider, options));
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},renderers=${renderers},options=${options}): pagedRenderers → ${pagedRenderers}`);
	}

	updateOptions(options: IListOptionsUpdate) {
		consoleObservableLogger.debug(`>>> Entering updateOptions(options=${options})`);
		this.list.updateOptions(options);
		consoleObservableLogger.debug(`<<< Exiting updateOptions(options=${options})`);
	}

	getHTMLElement(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getHTMLElement()');
		consoleObservableLogger.debug('<<< Exiting getHTMLElement()');
		return this.list.getHTMLElement();
	}

	isDOMFocused(): boolean {
		consoleObservableLogger.debug('>>> Entering isDOMFocused()');
		consoleObservableLogger.debug('<<< Exiting isDOMFocused()');
		return isActiveElement(this.getHTMLElement());
	}

	domFocus(): void {
		consoleObservableLogger.debug('>>> Entering domFocus()');
		this.list.domFocus();
		consoleObservableLogger.debug('<<< Exiting domFocus()');
	}

	get onDidFocus(): Event<void> {
		return this.list.onDidFocus;
	}

	get onDidBlur(): Event<void> {
		return this.list.onDidBlur;
	}

	get widget(): List<number> {
		return this.list;
	}

	get onDidDispose(): Event<void> {
		return this.list.onDidDispose;
	}

	get onMouseClick(): Event<IListMouseEvent<T>> {
		return Event.map(this.list.onMouseClick, ({ element, index, browserEvent }) => ({ element: element === undefined ? undefined : this._model.get(element), index, browserEvent }));
	}

	get onMouseDblClick(): Event<IListMouseEvent<T>> {
		return Event.map(this.list.onMouseDblClick, ({ element, index, browserEvent }) => ({ element: element === undefined ? undefined : this._model.get(element), index, browserEvent }));
	}

	get onTap(): Event<IListMouseEvent<T>> {
		return Event.map(this.list.onTap, ({ element, index, browserEvent }) => ({ element: element === undefined ? undefined : this._model.get(element), index, browserEvent }));
	}

	get onPointer(): Event<IListMouseEvent<T>> {
		return Event.map(this.list.onPointer, ({ element, index, browserEvent }) => ({ element: element === undefined ? undefined : this._model.get(element), index, browserEvent }));
	}

	get onDidChangeFocus(): Event<IListEvent<T>> {
		return Event.map(this.list.onDidChangeFocus, ({ elements, indexes, browserEvent }) => ({ elements: elements.map(e => this._model.get(e)), indexes, browserEvent }));
	}

	get onDidChangeSelection(): Event<IListEvent<T>> {
		return Event.map(this.list.onDidChangeSelection, ({ elements, indexes, browserEvent }) => ({ elements: elements.map(e => this._model.get(e)), indexes, browserEvent }));
	}

	get onContextMenu(): Event<IListContextMenuEvent<T>> {
		return Event.map(this.list.onContextMenu, ({ element, index, anchor, browserEvent }) => (typeof element === 'undefined' ? { element, index, anchor, browserEvent } : { element: this._model.get(element), index, anchor, browserEvent }));
	}

	get model(): IPagedModel<T> {
		consoleObservableLogger.debug(`>>> Entering model(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting model(model=${model})`);
		return this._model;
	}

	set model(model: IPagedModel<T>) {
		this.modelDisposables.clear();
		this._model = model;
		this.list.splice(0, this.list.length, range(model.length));
		this.modelDisposables.add(model.onDidIncrementLength(newLength => this.list.splice(this.list.length, 0, range(this.list.length, newLength))));
	}

	get length(): number {
		return this.list.length;
	}

	get scrollTop(): number {
		consoleObservableLogger.debug(`>>> Entering scrollTop(scrollTop=${scrollTop})`);
		consoleObservableLogger.debug(`<<< Exiting scrollTop(scrollTop=${scrollTop})`);
		return this.list.scrollTop;
	}

	set scrollTop(scrollTop: number) {
		this.list.scrollTop = scrollTop;
	}

	get scrollLeft(): number {
		consoleObservableLogger.debug(`>>> Entering scrollLeft(scrollLeft=${scrollLeft})`);
		consoleObservableLogger.debug(`<<< Exiting scrollLeft(scrollLeft=${scrollLeft})`);
		return this.list.scrollLeft;
	}

	set scrollLeft(scrollLeft: number) {
		this.list.scrollLeft = scrollLeft;
	}

	setAnchor(index: number | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setAnchor(index=${index})`);
		this.list.setAnchor(index);
		consoleObservableLogger.debug(`<<< Exiting setAnchor(index=${index})`);
	}

	getAnchor(): number | undefined {
		consoleObservableLogger.debug('>>> Entering getAnchor()');
		consoleObservableLogger.debug('<<< Exiting getAnchor()');
		return this.list.getAnchor();
	}

	setFocus(indexes: number[]): void {
		consoleObservableLogger.debug(`>>> Entering setFocus(indexes=${indexes})`);
		this.list.setFocus(indexes);
		consoleObservableLogger.debug(`<<< Exiting setFocus(indexes=${indexes})`);
	}

	focusNext(n?: number, loop?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering focusNext(n=${n},loop=${loop})`);
		this.list.focusNext(n, loop);
		consoleObservableLogger.debug(`<<< Exiting focusNext(n=${n},loop=${loop})`);
	}

	focusPrevious(n?: number, loop?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering focusPrevious(n=${n},loop=${loop})`);
		this.list.focusPrevious(n, loop);
		consoleObservableLogger.debug(`<<< Exiting focusPrevious(n=${n},loop=${loop})`);
	}

	focusNextPage(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering focusNextPage()');
		consoleObservableLogger.debug('<<< Exiting focusNextPage()');
		return this.list.focusNextPage();
	}

	focusPreviousPage(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering focusPreviousPage()');
		consoleObservableLogger.debug('<<< Exiting focusPreviousPage()');
		return this.list.focusPreviousPage();
	}

	focusLast(): void {
		consoleObservableLogger.debug('>>> Entering focusLast()');
		this.list.focusLast();
		consoleObservableLogger.debug('<<< Exiting focusLast()');
	}

	focusFirst(): void {
		consoleObservableLogger.debug('>>> Entering focusFirst()');
		this.list.focusFirst();
		consoleObservableLogger.debug('<<< Exiting focusFirst()');
	}

	getFocus(): number[] {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		consoleObservableLogger.debug('<<< Exiting getFocus()');
		return this.list.getFocus();
	}

	setSelection(indexes: number[], browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering setSelection(indexes=${indexes},browserEvent=${browserEvent})`);
		this.list.setSelection(indexes, browserEvent);
		consoleObservableLogger.debug(`<<< Exiting setSelection(indexes=${indexes},browserEvent=${browserEvent})`);
	}

	getSelection(): number[] {
		consoleObservableLogger.debug('>>> Entering getSelection()');
		consoleObservableLogger.debug('<<< Exiting getSelection()');
		return this.list.getSelection();
	}

	getSelectedElements(): T[] {
		consoleObservableLogger.debug('>>> Entering getSelectedElements()');
		consoleObservableLogger.debug('<<< Exiting getSelectedElements()');
		return this.getSelection().map(i => this.model.get(i));
	}

	layout(height?: number, width?: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(height=${height},width=${width})`);
		this.list.layout(height, width);
		consoleObservableLogger.debug(`<<< Exiting layout(height=${height},width=${width})`);
	}

	triggerTypeNavigation(): void {
		consoleObservableLogger.debug('>>> Entering triggerTypeNavigation()');
		this.list.triggerTypeNavigation();
		consoleObservableLogger.debug('<<< Exiting triggerTypeNavigation()');
	}

	reveal(index: number, relativeTop?: number): void {
		consoleObservableLogger.debug(`>>> Entering reveal(index=${index},relativeTop=${relativeTop})`);
		this.list.reveal(index, relativeTop);
		consoleObservableLogger.debug(`<<< Exiting reveal(index=${index},relativeTop=${relativeTop})`);
	}

	style(styles: IListStyles): void {
		consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
		this.list.style(styles);
		consoleObservableLogger.debug(`<<< Exiting style(styles=${styles})`);
	}

	dispose(): void {
		this.list.dispose();
		this.modelDisposables.dispose();
	}
}
