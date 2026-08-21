/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { EventType as TouchEventType } from '../../../../../base/browser/touch.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { IMouseWheelEvent, StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, type IReference } from '../../../../../base/common/lifecycle.js';
import { MenuId } from '../../../../../platform/actions/common/actions.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { CellFoldingState, INotebookEditor } from '../notebookBrowser.js';
import { INotebookCellList } from '../view/notebookRenderingCommon.js';
import { OutlineEntry } from '../viewModel/OutlineEntry.js';
import { NotebookCellOutlineDataSource } from '../viewModel/notebookOutlineDataSource.js';
import { CellKind } from '../../common/notebookCommon.js';
import { Delayer } from '../../../../../base/common/async.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { foldingCollapsedIcon, foldingExpandedIcon } from '../../../../../editor/contrib/folding/browser/foldingDecorations.js';
import { MarkupCellViewModel } from '../viewModel/markupCellViewModel.js';
import { FoldingController } from '../controller/foldingController.js';
import { NotebookOptionsChangeEvent } from '../notebookOptions.js';
import { NotebookOutlineEntryArgs } from '../controller/sectionActions.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotebookCellOutlineDataSourceFactory } from '../viewModel/notebookOutlineDataSourceFactory.js';

export class NotebookStickyLine extends Disposable {
	constructor(
		public readonly element: HTMLElement,
		public readonly foldingIcon: StickyFoldingIcon,
		public readonly header: HTMLElement,
		public readonly entry: OutlineEntry,
		public readonly notebookEditor: INotebookEditor,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(element=${element},foldingIcon=${foldingIcon},header=${header},entry=${entry},notebookEditor=${notebookEditor})`);
		// click the header to focus the cell
		this._register(DOM.addDisposableListener(this.header, DOM.EventType.CLICK || TouchEventType.Tap, () => {
			this.focusCell();
		}));

		// click the folding icon to fold the range covered by the header
		this._register(DOM.addDisposableListener(this.foldingIcon.domNode, DOM.EventType.CLICK || TouchEventType.Tap, () => {
			if (this.entry.cell.cellKind === CellKind.Markup) {
				const currentFoldingState = (this.entry.cell as MarkupCellViewModel).foldingState;
				consoleObservableLogger.debug(`constructor(element=${element},foldingIcon=${foldingIcon},header=${header},entry=${entry},notebookEditor=${notebookEditor}): currentFoldingState → ${currentFoldingState}`);
				this.toggleFoldRange(currentFoldingState);
				consoleObservableLogger.debug(`<<< Exiting constructor(element=${element},foldingIcon=${foldingIcon},header=${header},entry=${entry},notebookEditor=${notebookEditor})`);
			}
		}));
	}

	private toggleFoldRange(currentState: CellFoldingState) {
		consoleObservableLogger.debug(`>>> Entering toggleFoldRange(currentState=${currentState})`);
		const foldingController = this.notebookEditor.getContribution<FoldingController>(FoldingController.id);

		consoleObservableLogger.debug(`toggleFoldRange(currentState=${currentState}): foldingController → ${foldingController}`);
		const index = this.entry.index;
		const headerLevel = this.entry.level;
		const newFoldingState = (currentState === CellFoldingState.Collapsed) ? CellFoldingState.Expanded : CellFoldingState.Collapsed;
		consoleObservableLogger.debug(`toggleFoldRange(currentState=${currentState}): newFoldingState → ${newFoldingState}`);

		foldingController.setFoldingStateDown(index, newFoldingState, headerLevel);
		this.focusCell();
		consoleObservableLogger.debug(`<<< Exiting toggleFoldRange(currentState=${currentState})`);
	}

	private focusCell() {
		consoleObservableLogger.debug('>>> Entering focusCell()');
		this.notebookEditor.focusNotebookCell(this.entry.cell, 'container');
		const cellScrollTop = this.notebookEditor.getAbsoluteTopOfElement(this.entry.cell);
		consoleObservableLogger.debug(`focusCell(): cellScrollTop → ${cellScrollTop}`);
		const parentCount = NotebookStickyLine.getParentCount(this.entry);
		consoleObservableLogger.debug(`focusCell(): parentCount → ${parentCount}`);
		// 1.1 addresses visible cell padding, to make sure we don't focus md cell and also render its sticky line
		this.notebookEditor.setScrollTop(cellScrollTop - (parentCount + 1.1) * 22);
		consoleObservableLogger.debug('<<< Exiting focusCell()');
	}

	static getParentCount(entry: OutlineEntry) {
		consoleObservableLogger.debug(`>>> Entering getParentCount(entry=${entry})`);
		let count = 0;
		while (entry.parent) {
			count++;
			entry = entry.parent;
		}
		consoleObservableLogger.debug(`getParentCount(entry=${entry}): count → ${count}`);
		return count;
	}
}

class StickyFoldingIcon {

	public domNode: HTMLElement;

	constructor(
		public isCollapsed: boolean,
		public dimension: number
	) {
		this.domNode = document.createElement('div');
		this.domNode.style.width = `${dimension}px`;
		this.domNode.style.height = `${dimension}px`;
		this.domNode.className = ThemeIcon.asClassName(isCollapsed ? foldingCollapsedIcon : foldingExpandedIcon);
	}

	public setVisible(visible: boolean) {
		consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
		this.domNode.style.cursor = visible ? 'pointer' : 'default';
		this.domNode.style.opacity = visible ? '1' : '0';
		consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
	}
}

export class NotebookStickyScroll extends Disposable {
	private readonly _disposables = new DisposableStore();
	private currentStickyLines = new Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>();

	private readonly _onDidChangeNotebookStickyScroll = this._register(new Emitter<number>());
	readonly onDidChangeNotebookStickyScroll: Event<number> = this._onDidChangeNotebookStickyScroll.event;
	private notebookCellOutlineReference?: IReference<NotebookCellOutlineDataSource>;

	private readonly _layoutDisposableStore = this._register(new DisposableStore());

	getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this.domNode;
	}

	getCurrentStickyHeight() {
		consoleObservableLogger.debug('>>> Entering getCurrentStickyHeight()');
		let height = 0;
		this.currentStickyLines.forEach((value) => {
			if (value.rendered) {
				height += 22;
			}
		});
		consoleObservableLogger.debug('<<< Exiting getCurrentStickyHeight()');
		return height;
	}

	private setCurrentStickyLines(newStickyLines: Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>) {
		consoleObservableLogger.debug(`>>> Entering setCurrentStickyLines(newStickyLines=${newStickyLines})`);
		consoleObservableLogger.debug(`setCurrentStickyLines(newStickyLines=${newStickyLines}): this.currentStickyLines → ${this.currentStickyLines}`);
		this.currentStickyLines = newStickyLines;
	}

	private compareStickyLineMaps(mapA: Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>, mapB: Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>): boolean {
		if (mapA.size !== mapB.size) {
			consoleObservableLogger.debug(`>>> Entering compareStickyLineMaps(mapA=${mapA},mapB=${mapB})`);
			consoleObservableLogger.debug(`<<< Exiting compareStickyLineMaps(mapA=${mapA},mapB=${mapB})`);
			return false;
		}

		for (const [key, value] of mapA) {
			const otherValue = mapB.get(key);
			if (!otherValue || value.rendered !== otherValue.rendered) {
				return false;
			}
		}

		return true;
	}

	constructor(
		private readonly domNode: HTMLElement,
		private readonly notebookEditor: INotebookEditor,
		private readonly notebookCellList: INotebookCellList,
		private readonly layoutFn: (delta: number) => void,
		@IContextMenuService private readonly _contextMenuService: IContextMenuService,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(domNode=${domNode},notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},layoutFn=${layoutFn},_contextMenuService=${_contextMenuService},instantiationService=${instantiationService})`);

		if (this.notebookEditor.notebookOptions.getDisplayOptions().stickyScrollEnabled) {
			this.init().catch(console.error);
		}

		this._register(this.notebookEditor.notebookOptions.onDidChangeOptions((e) => {
			if (e.stickyScrollEnabled || e.stickyScrollMode) {
				this.updateConfig(e);
			}
		}));

		this._register(DOM.addDisposableListener(this.domNode, DOM.EventType.CONTEXT_MENU, async (event: MouseEvent) => {
			this.onContextMenu(event);
		}));

		// Forward wheel events to the notebook editor to enable scrolling when hovering over sticky scroll
		this._register(DOM.addDisposableListener(this.domNode, DOM.EventType.WHEEL, (event: WheelEvent) => {
			this.notebookCellList.triggerScrollFromMouseWheelEvent(event as unknown as IMouseWheelEvent);
			consoleObservableLogger.debug(`<<< Exiting constructor(domNode=${domNode},notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},layoutFn=${layoutFn},_contextMenuService=${_contextMenuService},instantiationService=${instantiationService})`);
		}));
	}

	private onContextMenu(e: MouseEvent) {
		consoleObservableLogger.debug(`>>> Entering onContextMenu(e=${e})`);
		const event = new StandardMouseEvent(DOM.getWindow(this.domNode), e);

		consoleObservableLogger.debug(`onContextMenu(e=${e}): event → ${event}`);
		const selectedElement = event.target.parentElement;
		const selectedOutlineEntry = Array.from(this.currentStickyLines.values()).find(entry => entry.line.element.contains(selectedElement))?.line.entry;
		if (!selectedOutlineEntry) {
		consoleObservableLogger.debug(`onContextMenu(e=${e}): selectedOutlineEntry → ${selectedOutlineEntry}`);
			return;
		}

		const args: NotebookOutlineEntryArgs = {
			outlineEntry: selectedOutlineEntry,
			notebookEditor: this.notebookEditor,
		};

		this._contextMenuService.showContextMenu({
			menuId: MenuId.NotebookStickyScrollContext,
			getAnchor: () => event,
			menuActionOptions: { shouldForwardArgs: true, arg: args, renderShortTitle: true },
		});
		consoleObservableLogger.debug(`<<< Exiting onContextMenu(e=${e})`);
	}

	private updateConfig(e: NotebookOptionsChangeEvent) {
		consoleObservableLogger.debug(`>>> Entering updateConfig(e=${e})`);
		if (e.stickyScrollEnabled) {
			if (this.notebookEditor.notebookOptions.getDisplayOptions().stickyScrollEnabled) {
				this.init().catch(console.error);
			} else {
				this._disposables.clear();
				this.notebookCellOutlineReference?.dispose();
				this.disposeCurrentStickyLines();
				DOM.clearNode(this.domNode);
				this.updateDisplay();
			}
		} else if (e.stickyScrollMode && this.notebookEditor.notebookOptions.getDisplayOptions().stickyScrollEnabled && this.notebookCellOutlineReference?.object) {
			this.updateContent(computeContent(this.notebookEditor, this.notebookCellList, this.notebookCellOutlineReference?.object?.entries, this.getCurrentStickyHeight()));
			consoleObservableLogger.debug(`<<< Exiting updateConfig(e=${e})`);
		}
	}

	private async init() {
		consoleObservableLogger.debug('>>> Entering init()');
		const { object: notebookCellOutline } = this.notebookCellOutlineReference = this.instantiationService.invokeFunction((accessor) => accessor.get(INotebookCellOutlineDataSourceFactory).getOrCreate(this.notebookEditor));
		this._register(this.notebookCellOutlineReference);

		// Ensure symbols are computed first
		await notebookCellOutline.computeFullSymbols(CancellationToken.None);

		// Initial content update
		const computed = computeContent(this.notebookEditor, this.notebookCellList, notebookCellOutline.entries, this.getCurrentStickyHeight());
		this.updateContent(computed);

		// Set up outline change listener
		this._disposables.add(notebookCellOutline.onDidChange(() => {
			const computed = computeContent(this.notebookEditor, this.notebookCellList, notebookCellOutline.entries, this.getCurrentStickyHeight());
			if (!this.compareStickyLineMaps(computed, this.currentStickyLines)) {
				this.updateContent(computed);
			} else {
				// if we don't end up updating the content, we need to avoid leaking the map
				this.disposeStickyLineMap(computed);
			}
		}));

		// Handle view model changes
		this._disposables.add(this.notebookEditor.onDidAttachViewModel(async () => {
			// ensure recompute symbols when view model changes -- could be missed if outline is closed
			await notebookCellOutline.computeFullSymbols(CancellationToken.None);

			const computed = computeContent(this.notebookEditor, this.notebookCellList, notebookCellOutline.entries, this.getCurrentStickyHeight());
			this.updateContent(computed);
		}));

		this._disposables.add(this.notebookEditor.onDidScroll(() => {
			const d = new Delayer(100);
			consoleObservableLogger.debug(`init(): d → ${d}`);
			d.trigger(() => {
				d.dispose();

				const computed = computeContent(this.notebookEditor, this.notebookCellList, notebookCellOutline.entries, this.getCurrentStickyHeight());
				if (!this.compareStickyLineMaps(computed, this.currentStickyLines)) {
					this.updateContent(computed);
				} else {
					// if we don't end up updating the content, we need to avoid leaking the map
					this.disposeStickyLineMap(computed);
					consoleObservableLogger.debug('<<< Exiting init()');
				}
			});
		}));
	}

	// Add helper method to dispose a map of sticky lines
	private disposeStickyLineMap(map: Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>) {
		consoleObservableLogger.debug(`>>> Entering disposeStickyLineMap(map=${map})`);
		map.forEach(value => {
			if (value.line) {
				value.line.dispose();
				consoleObservableLogger.debug(`<<< Exiting disposeStickyLineMap(map=${map})`);
			}
		});
	}

	// take in an cell index, and get the corresponding outline entry
	static getVisibleOutlineEntry(visibleIndex: number, notebookOutlineEntries: OutlineEntry[]): OutlineEntry | undefined {
		let left = 0;
		consoleObservableLogger.debug(`getVisibleOutlineEntry(visibleIndex=${visibleIndex},notebookOutlineEntries=${notebookOutlineEntries}): left → ${left}`);
		let right = notebookOutlineEntries.length - 1;
		consoleObservableLogger.debug(`getVisibleOutlineEntry(visibleIndex=${visibleIndex},notebookOutlineEntries=${notebookOutlineEntries}): right → ${right}`);

		while (left <= right) {
			consoleObservableLogger.debug(`>>> Entering getVisibleOutlineEntry(visibleIndex=${visibleIndex},notebookOutlineEntries=${notebookOutlineEntries})`);
			const mid = Math.floor((left + right) / 2);
			if (notebookOutlineEntries[mid].index === visibleIndex) {
				consoleObservableLogger.debug(`getVisibleOutlineEntry(visibleIndex=${visibleIndex},notebookOutlineEntries=${notebookOutlineEntries}): mid → ${mid}`);
				// Exact match found
				const rootEntry = notebookOutlineEntries[mid];
				const flatList: OutlineEntry[] = [];
				rootEntry.asFlatList(flatList);
				return flatList.find(entry => entry.index === visibleIndex);
			} else if (notebookOutlineEntries[mid].index < visibleIndex) {
				left = mid + 1;
			} else {
				right = mid - 1;
			consoleObservableLogger.debug(`<<< Exiting getVisibleOutlineEntry(visibleIndex=${visibleIndex},notebookOutlineEntries=${notebookOutlineEntries})`);
			}
		}

		// No exact match found - get the closest smaller entry
		if (right >= 0) {
			const rootEntry = notebookOutlineEntries[right];
			const flatList: OutlineEntry[] = [];
			rootEntry.asFlatList(flatList);
			return flatList.find(entry => entry.index === visibleIndex);
		}

		return undefined;
	}

	private updateContent(newMap: Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>) {
		consoleObservableLogger.debug(`>>> Entering updateContent(newMap=${newMap})`);
		DOM.clearNode(this.domNode);
		this.disposeCurrentStickyLines();
		this.renderStickyLines(newMap, this.domNode);

		const oldStickyHeight = this.getCurrentStickyHeight();
		consoleObservableLogger.debug(`updateContent(newMap=${newMap}): oldStickyHeight → ${oldStickyHeight}`);
		this.setCurrentStickyLines(newMap);

		// (+) = sticky height increased
		// (-) = sticky height decreased
		const sizeDelta = this.getCurrentStickyHeight() - oldStickyHeight;
		consoleObservableLogger.debug(`updateContent(newMap=${newMap}): sizeDelta → ${sizeDelta}`);
		if (sizeDelta !== 0) {
			this._onDidChangeNotebookStickyScroll.fire(sizeDelta);

			const d = this._layoutDisposableStore.add(DOM.scheduleAtNextAnimationFrame(DOM.getWindow(this.getDomNode()), () => {
				this.layoutFn(sizeDelta);
				this.updateDisplay();

				this._layoutDisposableStore.delete(d);
			}));
		} else {
			consoleObservableLogger.debug(`updateContent(newMap=${newMap}): d → ${d}`);
			this.updateDisplay();
			consoleObservableLogger.debug(`<<< Exiting updateContent(newMap=${newMap})`);
		}
	}

	private updateDisplay() {
		consoleObservableLogger.debug('>>> Entering updateDisplay()');
		const hasSticky = this.getCurrentStickyHeight() > 0;
		if (!hasSticky) {
			consoleObservableLogger.debug(`updateDisplay(): hasSticky → ${hasSticky}`);
			this.domNode.style.display = 'none';
		} else {
			this.domNode.style.display = 'block';
			consoleObservableLogger.debug('<<< Exiting updateDisplay()');
		}
	}

	static computeStickyHeight(entry: OutlineEntry) {
		consoleObservableLogger.debug(`>>> Entering computeStickyHeight(entry=${entry})`);
		let height = 0;
		if (entry.cell.cellKind === CellKind.Markup && entry.level < 7) {
			height += 22;
		}
		while (entry.parent) {
			height += 22;
			entry = entry.parent;
		}
		consoleObservableLogger.debug(`<<< Exiting computeStickyHeight(entry=${entry})`);
		return height;
	}

	static checkCollapsedStickyLines(entry: OutlineEntry | undefined, numLinesToRender: number, notebookEditor: INotebookEditor) {
		consoleObservableLogger.debug(`>>> Entering checkCollapsedStickyLines(entry=${entry},numLinesToRender=${numLinesToRender},notebookEditor=${notebookEditor})`);
		let currentEntry = entry;
		const newMap = new Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>();
		consoleObservableLogger.debug(`checkCollapsedStickyLines(entry=${entry},numLinesToRender=${numLinesToRender},notebookEditor=${notebookEditor}): currentEntry → ${currentEntry}`);
		consoleObservableLogger.debug(`checkCollapsedStickyLines(entry=${entry},numLinesToRender=${numLinesToRender},notebookEditor=${notebookEditor}): newMap → ${newMap}`);

		const elementsToRender = [];
		while (currentEntry) {
			if (currentEntry.level >= 7) {
				// level 7+ represents a non-header entry, which we don't want to render
				currentEntry = currentEntry.parent;
				continue;
			}
			const lineToRender = NotebookStickyScroll.createStickyElement(currentEntry, notebookEditor);
			consoleObservableLogger.debug(`checkCollapsedStickyLines(entry=${entry},numLinesToRender=${numLinesToRender},notebookEditor=${notebookEditor}): lineToRender → ${lineToRender}`);
			newMap.set(currentEntry, { line: lineToRender, rendered: false });
			elementsToRender.unshift(lineToRender);
			currentEntry = currentEntry.parent;
		}

		// iterate over elements to render, and append to container
		// break when we reach numLinesToRender
		for (let i = 0; i < elementsToRender.length; i++) {
			if (i >= numLinesToRender) {
				break;
			}
			newMap.set(elementsToRender[i].entry, { line: elementsToRender[i], rendered: true });
		}
		consoleObservableLogger.debug(`<<< Exiting checkCollapsedStickyLines(entry=${entry},numLinesToRender=${numLinesToRender},notebookEditor=${notebookEditor})`);
		return newMap;
	}

	private renderStickyLines(stickyMap: Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }>, containerElement: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering renderStickyLines(stickyMap=${stickyMap},containerElement=${containerElement})`);
		const reversedEntries = Array.from(stickyMap.entries()).reverse();
		for (const [, value] of reversedEntries) {
			consoleObservableLogger.debug(`renderStickyLines(stickyMap=${stickyMap},containerElement=${containerElement}): reversedEntries → ${reversedEntries}`);
			if (!value.rendered) {
				continue;
			}
			containerElement.append(value.line.element);
			consoleObservableLogger.debug(`<<< Exiting renderStickyLines(stickyMap=${stickyMap},containerElement=${containerElement})`);
		}
	}

	static createStickyElement(entry: OutlineEntry, notebookEditor: INotebookEditor) {
		consoleObservableLogger.debug(`>>> Entering createStickyElement(entry=${entry},notebookEditor=${notebookEditor})`);
		const stickyElement = document.createElement('div');
		stickyElement.classList.add('notebook-sticky-scroll-element');
		consoleObservableLogger.debug(`createStickyElement(entry=${entry},notebookEditor=${notebookEditor}): stickyElement → ${stickyElement}`);

		const indentMode = notebookEditor.notebookOptions.getLayoutConfiguration().stickyScrollMode;
		consoleObservableLogger.debug(`createStickyElement(entry=${entry},notebookEditor=${notebookEditor}): indentMode → ${indentMode}`);
		if (indentMode === 'indented') {
			stickyElement.style.paddingLeft = NotebookStickyLine.getParentCount(entry) * 10 + 'px';
		}

		let isCollapsed = false;
		consoleObservableLogger.debug(`createStickyElement(entry=${entry},notebookEditor=${notebookEditor}): isCollapsed → ${isCollapsed}`);
		if (entry.cell.cellKind === CellKind.Markup) {
			isCollapsed = (entry.cell as MarkupCellViewModel).foldingState === CellFoldingState.Collapsed;
		}

		const stickyFoldingIcon = new StickyFoldingIcon(isCollapsed, 16);
		consoleObservableLogger.debug(`createStickyElement(entry=${entry},notebookEditor=${notebookEditor}): stickyFoldingIcon → ${stickyFoldingIcon}`);
		stickyFoldingIcon.domNode.classList.add('notebook-sticky-scroll-folding-icon');
		stickyFoldingIcon.setVisible(true);

		const stickyHeader = document.createElement('div');
		consoleObservableLogger.debug(`createStickyElement(entry=${entry},notebookEditor=${notebookEditor}): stickyHeader → ${stickyHeader}`);
		stickyHeader.classList.add('notebook-sticky-scroll-header');
		stickyHeader.innerText = entry.label;
		consoleObservableLogger.debug(`createStickyElement(entry=${entry},notebookEditor=${notebookEditor}): stickyHeader.innerText → ${stickyHeader.innerText}`);

		stickyElement.append(stickyFoldingIcon.domNode, stickyHeader);

		consoleObservableLogger.debug(`<<< Exiting createStickyElement(entry=${entry},notebookEditor=${notebookEditor})`);
		return new NotebookStickyLine(stickyElement, stickyFoldingIcon, stickyHeader, entry, notebookEditor);
	}

	private disposeCurrentStickyLines() {
		consoleObservableLogger.debug('>>> Entering disposeCurrentStickyLines()');
		this.currentStickyLines.forEach((value) => {
			value.line.dispose();
		});
		consoleObservableLogger.debug('<<< Exiting disposeCurrentStickyLines()');
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		this.disposeCurrentStickyLines();
		this.notebookCellOutlineReference?.dispose();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export function computeContent(notebookEditor: INotebookEditor, notebookCellList: INotebookCellList, notebookOutlineEntries: OutlineEntry[], renderedStickyHeight: number): Map<OutlineEntry, { line: NotebookStickyLine; rendered: boolean }> {
	// get data about the cell list within viewport ----------------------------------------------------------------------------------------
	const editorScrollTop = notebookEditor.scrollTop - renderedStickyHeight;
	const visibleRange = notebookEditor.visibleRanges[0];
	if (!visibleRange) {
		consoleObservableLogger.debug(`>>> Entering computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight})`);
		consoleObservableLogger.debug(`<<< Exiting computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight})`);
		return new Map();
	}

	// edge case for cell 0 in the notebook is a header ------------------------------------------------------------------------------------
	if (visibleRange.start === 0) {
		const firstCell = notebookEditor.cellAt(0);
		consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): firstCell → ${firstCell}`);
		const firstCellEntry = NotebookStickyScroll.getVisibleOutlineEntry(0, notebookOutlineEntries);
		consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): firstCellEntry → ${firstCellEntry}`);
		if (firstCell && firstCellEntry && firstCell.cellKind === CellKind.Markup && firstCellEntry.level < 7) {
			if (notebookEditor.scrollTop > 22) {
				const newMap = NotebookStickyScroll.checkCollapsedStickyLines(firstCellEntry, 100, notebookEditor);
				return newMap;
			}
		}
	}

	// iterate over cells in viewport ------------------------------------------------------------------------------------------------------
	let cell;
	let cellEntry;
	const startIndex = visibleRange.start - 1; // -1 to account for cells hidden "under" sticky lines.
	consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): startIndex → ${startIndex}`);
	for (let currentIndex = startIndex; currentIndex < visibleRange.end; currentIndex++) {
		// store data for current cell, and next cell
		cell = notebookEditor.cellAt(currentIndex);
		if (!cell) {
			consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): cell → ${cell}`);
			return new Map();
		}
		cellEntry = NotebookStickyScroll.getVisibleOutlineEntry(currentIndex, notebookOutlineEntries);
		if (!cellEntry) {
			consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): cellEntry → ${cellEntry}`);
			continue;
		}

		const nextCell = notebookEditor.cellAt(currentIndex + 1);
		consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): nextCell → ${nextCell}`);
		if (!nextCell) {
			const sectionBottom = notebookEditor.getLayoutInfo().scrollHeight;
			const linesToRender = Math.floor((sectionBottom) / 22);
			const newMap = NotebookStickyScroll.checkCollapsedStickyLines(cellEntry, linesToRender, notebookEditor);
			return newMap;
		}
		const nextCellEntry = NotebookStickyScroll.getVisibleOutlineEntry(currentIndex + 1, notebookOutlineEntries);
		consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): nextCellEntry → ${nextCellEntry}`);
		if (!nextCellEntry) {
			continue;
		}

		// check next cell, if markdown with non level 7 entry, that means this is the end of the section (new header) ---------------------
		if (nextCell.cellKind === CellKind.Markup && nextCellEntry.level < 7) {
			const sectionBottom = notebookCellList.getCellViewScrollTop(nextCell);
			consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): sectionBottom → ${sectionBottom}`);
			const currentSectionStickyHeight = NotebookStickyScroll.computeStickyHeight(cellEntry);
			consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): currentSectionStickyHeight → ${currentSectionStickyHeight}`);
			const nextSectionStickyHeight = NotebookStickyScroll.computeStickyHeight(nextCellEntry);
			consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): nextSectionStickyHeight → ${nextSectionStickyHeight}`);

			// case: we can render the all sticky lines for the current section ------------------------------------------------------------
			if (editorScrollTop + currentSectionStickyHeight < sectionBottom) {
				const linesToRender = Math.floor((sectionBottom - editorScrollTop) / 22);
				consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): linesToRender → ${linesToRender}`);
				const newMap = NotebookStickyScroll.checkCollapsedStickyLines(cellEntry, linesToRender, notebookEditor);
				consoleObservableLogger.debug(`computeContent(notebookEditor=${notebookEditor},notebookCellList=${notebookCellList},notebookOutlineEntries=${notebookOutlineEntries},renderedStickyHeight=${renderedStickyHeight}): newMap → ${newMap}`);
				return newMap;
			}

			// case: next section is the same size or bigger, render next entry -----------------------------------------------------------
			else if (nextSectionStickyHeight >= currentSectionStickyHeight) {
				const newMap = NotebookStickyScroll.checkCollapsedStickyLines(nextCellEntry, 100, notebookEditor);
				return newMap;
			}
			// case: next section is the smaller, shrink until next section height is greater than the available space ---------------------
			else if (nextSectionStickyHeight < currentSectionStickyHeight) {
				const availableSpace = sectionBottom - editorScrollTop;

				if (availableSpace >= nextSectionStickyHeight) {
					const linesToRender = Math.floor((availableSpace) / 22);
					const newMap = NotebookStickyScroll.checkCollapsedStickyLines(cellEntry, linesToRender, notebookEditor);
					return newMap;
				} else {
					const newMap = NotebookStickyScroll.checkCollapsedStickyLines(nextCellEntry, 100, notebookEditor);
					return newMap;
				}
			}
		}
	} // visible range loop close

	// case: all visible cells were non-header cells, so render any headers relevant to their section --------------------------------------
	const sectionBottom = notebookEditor.getLayoutInfo().scrollHeight;
	const linesToRender = Math.floor((sectionBottom - editorScrollTop) / 22);
	const newMap = NotebookStickyScroll.checkCollapsedStickyLines(cellEntry, linesToRender, notebookEditor);
	return newMap;
}
