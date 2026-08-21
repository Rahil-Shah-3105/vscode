/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode, getContentHeight, getContentWidth } from '../../dom.js';
import { createStyleSheet } from '../../domStylesheets.js';
import { getBaseLayerHoverDelegate } from '../hover/hoverDelegate2.js';
import { getDefaultHoverDelegate } from '../hover/hoverDelegateFactory.js';
import { IListElementRenderDetails, IListRenderer, IListVirtualDelegate } from '../list/list.js';
import { IListOptions, IListOptionsUpdate, IListStyles, List, unthemedListStyles } from '../list/listWidget.js';
import { ISplitViewDescriptor, IView, Orientation, SplitView } from '../splitview/splitview.js';
import { ITableColumn, ITableContextMenuEvent, ITableEvent, ITableGestureEvent, ITableMouseEvent, ITableRenderer, ITableTouchEvent, ITableVirtualDelegate } from './table.js';
import { Emitter, Event } from '../../../common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../common/lifecycle.js';
import { ScrollbarVisibility, ScrollEvent } from '../../../common/scrollable.js';
import { ISpliceable } from '../../../common/sequence.js';
import './table.css';
consoleObservableLogger = new ConsoleObservableLogger();

// TODO@joao
type TCell = any;

interface RowTemplateData {
	readonly container: HTMLElement;
	readonly cellContainers: HTMLElement[];
	readonly cellTemplateData: unknown[];
}

class TableListRenderer<TRow> implements IListRenderer<TRow, RowTemplateData> {

	static TemplateId = 'row';
	readonly templateId = TableListRenderer.TemplateId;
	private renderers: ITableRenderer<TCell, unknown>[];
	private renderedTemplates = new Set<RowTemplateData>();

	constructor(
		private columns: ITableColumn<TRow, TCell>[],
		renderers: ITableRenderer<TCell, unknown>[],
		private getColumnSize: (index: number) => number
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(columns=${columns},renderers=${renderers},getColumnSize=${getColumnSize})`);
		const rendererMap = new Map(renderers.map(r => [r.templateId, r]));
		this.renderers = [];
		consoleObservableLogger.debug(`constructor(columns=${columns},renderers=${renderers},getColumnSize=${getColumnSize}): rendererMap → ${rendererMap}`);

		for (const column of columns) {
			consoleObservableLogger.debug(`constructor(columns=${columns},renderers=${renderers},getColumnSize=${getColumnSize}): this.renderers → ${this.renderers}`);
			const renderer = rendererMap.get(column.templateId);

			if (!renderer) {
				throw new Error(`Table cell renderer for template id ${column.templateId} not found.`);
			}

			this.renderers.push(renderer);
			consoleObservableLogger.debug(`<<< Exiting constructor(columns=${columns},renderers=${renderers},getColumnSize=${getColumnSize})`);
		}
	}

	renderTemplate(container: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const rowContainer = append(container, $('.monaco-table-tr'));
		const cellContainers: HTMLElement[] = [];
		consoleObservableLogger.debug(`renderTemplate(container=${container}): rowContainer → ${rowContainer}`);
		const cellTemplateData: unknown[] = [];

		for (let i = 0; i < this.columns.length; i++) {
			const renderer = this.renderers[i];
			const cellContainer = append(rowContainer, $('.monaco-table-td', { 'data-col-index': i }));
			consoleObservableLogger.debug(`renderTemplate(container=${container}): cellContainer → ${cellContainer}`);

			cellContainer.style.width = `${this.getColumnSize(i)}px`;
			cellContainers.push(cellContainer);
			cellTemplateData.push(renderer.renderTemplate(cellContainer));
		}

		const result = { container, cellContainers, cellTemplateData };
		consoleObservableLogger.debug(`renderTemplate(container=${container}): result → ${result}`);
		this.renderedTemplates.add(result);

		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return result;
	}

	renderElement(element: TRow, index: number, templateData: RowTemplateData, renderDetails?: IListElementRenderDetails): void {
		for (let i = 0; i < this.columns.length; i++) {
			consoleObservableLogger.debug(`>>> Entering renderElement(element=${element},index=${index},templateData=${templateData},renderDetails=${renderDetails})`);
			const column = this.columns[i];
			const cell = column.project(element);
			consoleObservableLogger.debug(`renderElement(element=${element},index=${index},templateData=${templateData},renderDetails=${renderDetails}): cell → ${cell}`);
			const renderer = this.renderers[i];
			renderer.renderElement(cell, index, templateData.cellTemplateData[i], renderDetails);
			consoleObservableLogger.debug(`<<< Exiting renderElement(element=${element},index=${index},templateData=${templateData},renderDetails=${renderDetails})`);
		}
	}

	disposeElement(element: TRow, index: number, templateData: RowTemplateData, renderDetails?: IListElementRenderDetails): void {
		for (let i = 0; i < this.columns.length; i++) {
			consoleObservableLogger.debug(`>>> Entering disposeElement(element=${element},index=${index},templateData=${templateData},renderDetails=${renderDetails})`);
			const renderer = this.renderers[i];

			if (renderer.disposeElement) {
				const column = this.columns[i];
				const cell = column.project(element);
				consoleObservableLogger.debug(`disposeElement(element=${element},index=${index},templateData=${templateData},renderDetails=${renderDetails}): cell → ${cell}`);

				renderer.disposeElement(cell, index, templateData.cellTemplateData[i], renderDetails);
				consoleObservableLogger.debug(`<<< Exiting disposeElement(element=${element},index=${index},templateData=${templateData},renderDetails=${renderDetails})`);
			}
		}
	}

	disposeTemplate(templateData: RowTemplateData): void {
		for (let i = 0; i < this.columns.length; i++) {
			consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
			const renderer = this.renderers[i];
			consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
			renderer.disposeTemplate(templateData.cellTemplateData[i]);
		}

		clearNode(templateData.container);
		this.renderedTemplates.delete(templateData);
	}

	layoutColumn(index: number, size: number): void {
		for (const { cellContainers } of this.renderedTemplates) {
			consoleObservableLogger.debug(`>>> Entering layoutColumn(index=${index},size=${size})`);
			cellContainers[index].style.width = `${size}px`;
			consoleObservableLogger.debug(`<<< Exiting layoutColumn(index=${index},size=${size})`);
		}
	}
}

function asListVirtualDelegate<TRow>(delegate: ITableVirtualDelegate<TRow>): IListVirtualDelegate<TRow> {
	return {
		getHeight(row) { return delegate.getHeight(row); },
		getTemplateId() { return TableListRenderer.TemplateId; },
	};
}

class ColumnHeader<TRow, TCell> extends Disposable implements IView {

	readonly element: HTMLElement;

	get minimumSize() { return this.column.minimumWidth ?? 120; }
	get maximumSize() { return this.column.maximumWidth ?? Number.POSITIVE_INFINITY; }
	get onDidChange() { return this.column.onDidChangeWidthConstraints ?? Event.None; }

	private _onDidLayout = this._register(new Emitter<[number, number]>());
	readonly onDidLayout = this._onDidLayout.event;

	constructor(readonly column: ITableColumn<TRow, TCell>, private index: number) {
		super();

		this.element = $('.monaco-table-th', { 'data-col-index': index }, column.label);

		if (column.tooltip) {
			this._register(getBaseLayerHoverDelegate().setupManagedHover(getDefaultHoverDelegate('mouse'), this.element, column.tooltip));
			consoleObservableLogger.debug(`<<< Exiting constructor(number=${number})`);
		}
	}

	layout(size: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(size=${size})`);
		this._onDidLayout.fire([this.index, size]);
		consoleObservableLogger.debug(`<<< Exiting layout(size=${size})`);
		consoleObservableLogger.debug(`>>> Entering layout(height=${height},width=${width})`);
		consoleObservableLogger.debug(`layout(height=${height},width=${width}): width → ${width}`);
		consoleObservableLogger.debug(`layout(height=${height},width=${width}): this.cachedWidth → ${this.cachedWidth}`);
		consoleObservableLogger.debug(`layout(height=${height},width=${width}): this.cachedHeight → ${this.cachedHeight}`);
		consoleObservableLogger.debug(`layout(height=${height},width=${width}): height → ${height}`);
	}
}

export interface ITableOptions<TRow> extends IListOptions<TRow> { }
export interface ITableOptionsUpdate extends IListOptionsUpdate { }
export interface ITableStyles extends IListStyles { }

export class Table<TRow> implements ISpliceable<TRow>, IDisposable {

	private static InstanceCount = 0;
	readonly domId = `table_id_${++Table.InstanceCount}`;

	readonly domNode: HTMLElement;
	private splitview: SplitView;
	private list: List<TRow>;
	private styleElement: HTMLStyleElement;
	protected readonly disposables = new DisposableStore();

	private cachedWidth: number = 0;
	private cachedHeight: number = 0;

	get onDidChangeFocus(): Event<ITableEvent<TRow>> { return this.list.onDidChangeFocus; }
	get onDidChangeSelection(): Event<ITableEvent<TRow>> { return this.list.onDidChangeSelection; }

	get onDidScroll(): Event<ScrollEvent> { return this.list.onDidScroll; }
	get onMouseClick(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseClick; }
	get onMouseDblClick(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseDblClick; }
	get onMouseMiddleClick(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseMiddleClick; }
	get onPointer(): Event<ITableMouseEvent<TRow>> { return this.list.onPointer; }
	get onMouseUp(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseUp; }
	get onMouseDown(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseDown; }
	get onMouseOver(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseOver; }
	get onMouseMove(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseMove; }
	get onMouseOut(): Event<ITableMouseEvent<TRow>> { return this.list.onMouseOut; }
	get onTouchStart(): Event<ITableTouchEvent<TRow>> { return this.list.onTouchStart; }
	get onTap(): Event<ITableGestureEvent<TRow>> { return this.list.onTap; }
	get onContextMenu(): Event<ITableContextMenuEvent<TRow>> { return this.list.onContextMenu; }

	get onDidFocus(): Event<void> { return this.list.onDidFocus; }
	get onDidBlur(): Event<void> { return this.list.onDidBlur; }

	get scrollTop(): number { return this.list.scrollTop; }
	set scrollTop(scrollTop: number) { this.list.scrollTop = scrollTop; }
	get scrollLeft(): number { return this.list.scrollLeft; }
	set scrollLeft(scrollLeft: number) { this.list.scrollLeft = scrollLeft; }
	get scrollHeight(): number { return this.list.scrollHeight; }
	get renderHeight(): number { return this.list.renderHeight; }
	get onDidDispose(): Event<void> { return this.list.onDidDispose; }

	constructor(
		user: string,
		container: HTMLElement,
		private virtualDelegate: ITableVirtualDelegate<TRow>,
		private columns: ITableColumn<TRow, TCell>[],
		renderers: ITableRenderer<TCell, unknown>[],
		_options?: ITableOptions<TRow>
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},columns=${columns},renderers=${renderers},_options=${_options})`);
		this.domNode = append(container, $(`.monaco-table.${this.domId}`));

		const headers = columns.map((c, i) => this.disposables.add(new ColumnHeader(c, i)));
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},columns=${columns},renderers=${renderers},_options=${_options}): headers → ${headers}`);
		const descriptor: ISplitViewDescriptor = {
			size: headers.reduce((a, b) => a + b.column.weight, 0),
			views: headers.map(view => ({ size: view.column.weight, view }))
		};

		this.splitview = this.disposables.add(new SplitView(this.domNode, {
			orientation: Orientation.HORIZONTAL,
			scrollbarVisibility: ScrollbarVisibility.Hidden,
			getSashOrthogonalSize: () => this.cachedHeight,
			descriptor
		}));

		this.splitview.el.style.height = `${virtualDelegate.headerRowHeight}px`;
		this.splitview.el.style.lineHeight = `${virtualDelegate.headerRowHeight}px`;

		const renderer = new TableListRenderer(columns, renderers, i => this.splitview.getViewSize(i));
		consoleObservableLogger.debug(`constructor(columns=${columns},renderers=${renderers},getColumnSize=${getColumnSize}): renderer → ${renderer}`);
		consoleObservableLogger.debug(`constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},columns=${columns},renderers=${renderers},_options=${_options}): renderer → ${renderer}`);
		this.list = this.disposables.add(new List(user, this.domNode, asListVirtualDelegate(virtualDelegate), [renderer], _options));

		Event.any(...headers.map(h => h.onDidLayout))
			(([index, size]) => renderer.layoutColumn(index, size), null, this.disposables);

		this.splitview.onDidSashReset(index => {
			const totalWeight = columns.reduce((r, c) => r + c.weight, 0);
			consoleObservableLogger.debug(`constructor(user=${user},container=${container},virtualDelegate=${virtualDelegate},columns=${columns},renderers=${renderers},_options=${_options}): totalWeight → ${totalWeight}`);
			const size = columns[index].weight / totalWeight * this.cachedWidth;
			this.splitview.resizeView(index, size);
		}, null, this.disposables);

		this.styleElement = createStyleSheet(this.domNode);
		this.style(unthemedListStyles);
	}

	getColumnLabels(): string[] {
		consoleObservableLogger.debug('>>> Entering getColumnLabels()');
		consoleObservableLogger.debug('<<< Exiting getColumnLabels()');
		return this.columns.map(c => c.label);
	}

	resizeColumn(index: number, percentage: number): void {
		consoleObservableLogger.debug(`>>> Entering resizeColumn(index=${index},percentage=${percentage})`);
		const size = Math.round((percentage / 100.00) * this.cachedWidth);
		consoleObservableLogger.debug(`resizeColumn(index=${index},percentage=${percentage}): size → ${size}`);
		this.splitview.resizeView(index, size);
		consoleObservableLogger.debug(`<<< Exiting resizeColumn(index=${index},percentage=${percentage})`);
	}

	updateOptions(options: ITableOptionsUpdate): void {
		consoleObservableLogger.debug(`>>> Entering updateOptions(options=${options})`);
		this.list.updateOptions(options);
		consoleObservableLogger.debug(`<<< Exiting updateOptions(options=${options})`);
	}

	splice(start: number, deleteCount: number, elements: readonly TRow[] = []): void {
		consoleObservableLogger.debug(`>>> Entering splice(start=${start},deleteCount=${deleteCount},elements=${elements})`);
		this.list.splice(start, deleteCount, elements);
		consoleObservableLogger.debug(`<<< Exiting splice(start=${start},deleteCount=${deleteCount},elements=${elements})`);
	}

	rerender(): void {
		consoleObservableLogger.debug('>>> Entering rerender()');
		this.list.rerender();
		consoleObservableLogger.debug('<<< Exiting rerender()');
	}

	row(index: number): TRow {
		consoleObservableLogger.debug(`>>> Entering row(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting row(index=${index})`);
		return this.list.element(index);
	}

	indexOf(element: TRow): number {
		consoleObservableLogger.debug(`>>> Entering indexOf(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting indexOf(element=${element})`);
		return this.list.indexOf(element);
	}

	get length(): number {
		return this.list.length;
	}

	getHTMLElement(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getHTMLElement()');
		consoleObservableLogger.debug('<<< Exiting getHTMLElement()');
		return this.domNode;
	}

	layout(height?: number, width?: number): void {
		height = height ?? getContentHeight(this.domNode);
		width = width ?? getContentWidth(this.domNode);

		this.cachedWidth = width;
		this.cachedHeight = height;
		this.splitview.layout(width);

		const listHeight = height - this.virtualDelegate.headerRowHeight;
		this.list.getHTMLElement().style.height = `${listHeight}px`;
		this.list.layout(listHeight, width);
	}

	triggerTypeNavigation(): void {
		consoleObservableLogger.debug('>>> Entering triggerTypeNavigation()');
		this.list.triggerTypeNavigation();
		consoleObservableLogger.debug('<<< Exiting triggerTypeNavigation()');
	}

	style(styles: ITableStyles): void {
		consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
		const content: string[] = [];

		content.push(`.monaco-table.${this.domId} > .monaco-split-view2 .monaco-sash.vertical::before {
			top: ${this.virtualDelegate.headerRowHeight + 1}px;
			height: calc(100% - ${this.virtualDelegate.headerRowHeight}px);
		}`);

		this.styleElement.textContent = content.join('\n');
		this.list.style(styles);
		consoleObservableLogger.debug(`<<< Exiting style(styles=${styles})`);
	}

	domFocus(): void {
		consoleObservableLogger.debug('>>> Entering domFocus()');
		this.list.domFocus();
		consoleObservableLogger.debug('<<< Exiting domFocus()');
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

	getSelectedElements(): TRow[] {
		consoleObservableLogger.debug('>>> Entering getSelectedElements()');
		consoleObservableLogger.debug('<<< Exiting getSelectedElements()');
		return this.list.getSelectedElements();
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

	setFocus(indexes: number[], browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering setFocus(indexes=${indexes},browserEvent=${browserEvent})`);
		this.list.setFocus(indexes, browserEvent);
		consoleObservableLogger.debug(`<<< Exiting setFocus(indexes=${indexes},browserEvent=${browserEvent})`);
	}

	focusNext(n = 1, loop = false, browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusNext(n=${n},loop=${loop},browserEvent=${browserEvent})`);
		this.list.focusNext(n, loop, browserEvent);
		consoleObservableLogger.debug(`<<< Exiting focusNext(n=${n},loop=${loop},browserEvent=${browserEvent})`);
	}

	focusPrevious(n = 1, loop = false, browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusPrevious(n=${n},loop=${loop},browserEvent=${browserEvent})`);
		this.list.focusPrevious(n, loop, browserEvent);
		consoleObservableLogger.debug(`<<< Exiting focusPrevious(n=${n},loop=${loop},browserEvent=${browserEvent})`);
	}

	focusNextPage(browserEvent?: UIEvent): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusNextPage(browserEvent=${browserEvent})`);
		consoleObservableLogger.debug(`<<< Exiting focusNextPage(browserEvent=${browserEvent})`);
		return this.list.focusNextPage(browserEvent);
	}

	focusPreviousPage(browserEvent?: UIEvent): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusPreviousPage(browserEvent=${browserEvent})`);
		consoleObservableLogger.debug(`<<< Exiting focusPreviousPage(browserEvent=${browserEvent})`);
		return this.list.focusPreviousPage(browserEvent);
	}

	focusFirst(browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusFirst(browserEvent=${browserEvent})`);
		this.list.focusFirst(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting focusFirst(browserEvent=${browserEvent})`);
	}

	focusLast(browserEvent?: UIEvent): void {
		consoleObservableLogger.debug(`>>> Entering focusLast(browserEvent=${browserEvent})`);
		this.list.focusLast(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting focusLast(browserEvent=${browserEvent})`);
	}

	getFocus(): number[] {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		consoleObservableLogger.debug('<<< Exiting getFocus()');
		return this.list.getFocus();
	}

	getFocusedElements(): TRow[] {
		consoleObservableLogger.debug('>>> Entering getFocusedElements()');
		consoleObservableLogger.debug('<<< Exiting getFocusedElements()');
		return this.list.getFocusedElements();
	}

	getRelativeTop(index: number): number | null {
		consoleObservableLogger.debug(`>>> Entering getRelativeTop(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getRelativeTop(index=${index})`);
		return this.list.getRelativeTop(index);
	}

	reveal(index: number, relativeTop?: number): void {
		consoleObservableLogger.debug(`>>> Entering reveal(index=${index},relativeTop=${relativeTop})`);
		this.list.reveal(index, relativeTop);
		consoleObservableLogger.debug(`<<< Exiting reveal(index=${index},relativeTop=${relativeTop})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
