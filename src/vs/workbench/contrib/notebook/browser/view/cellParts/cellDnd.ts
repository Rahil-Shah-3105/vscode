/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../../base/browser/dom.js';
import { Delayer } from '../../../../../../base/common/async.js';
import { Disposable, MutableDisposable } from '../../../../../../base/common/lifecycle.js';
import * as platform from '../../../../../../base/common/platform.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { expandCellRangesWithHiddenCells, ICellViewModel, INotebookEditorDelegate } from '../../notebookBrowser.js';
import { CellViewModelStateChangeEvent } from '../../notebookViewEvents.js';
import { CellContentPart } from '../cellPart.js';
import { BaseCellRenderTemplate, INotebookCellList } from '../notebookRenderingCommon.js';
import { cloneNotebookCellTextModel } from '../../../common/model/notebookCellTextModel.js';
import { CellEditType, ICellMoveEdit, SelectionStateType } from '../../../common/notebookCommon.js';
import { cellRangesToIndexes, ICellRange } from '../../../common/notebookRange.js';

const $ = DOM.$;

const DRAGGING_CLASS = 'cell-dragging';
const GLOBAL_DRAG_CLASS = 'global-drag-active';

type DragImageProvider = () => HTMLElement;

interface CellDragEvent {
	browserEvent: DragEvent;
	draggedOverCell: ICellViewModel;
	cellTop: number;
	cellHeight: number;
	dragPosRatio: number;
}

export class CellDragAndDropPart extends CellContentPart {
	constructor(
		private readonly container: HTMLElement
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container})`);
	}

	override didRenderCell(element: ICellViewModel): void {
		consoleObservableLogger.debug(`>>> Entering didRenderCell(element=${element})`);
		this.update(element);
		consoleObservableLogger.debug(`<<< Exiting didRenderCell(element=${element})`);
	}

	override updateState(element: ICellViewModel, e: CellViewModelStateChangeEvent): void {
		if (e.dragStateChanged) {
			this.update(element);
		}
	}

	private update(element: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering update(element=${element})`);
		this.container.classList.toggle(DRAGGING_CLASS, element.dragging);
		consoleObservableLogger.debug(`<<< Exiting update(element=${element})`);
	}
}

export class CellDragAndDropController extends Disposable {
	// TODO@roblourens - should probably use dataTransfer here, but any dataTransfer set makes the editor think I am dropping a file, need
	// to figure out how to prevent that
	private currentDraggedCell: ICellViewModel | undefined;
	private draggedCells: ICellViewModel[] = [];

	private listInsertionIndicator: HTMLElement;

	private list!: INotebookCellList;

	private isScrolling = false;
	private readonly scrollingDelayer: Delayer<void>;

	private readonly listOnWillScrollListener = this._register(new MutableDisposable());

	constructor(
		private notebookEditor: INotebookEditorDelegate,
		private readonly notebookListContainer: HTMLElement
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(notebookEditor=${notebookEditor},notebookListContainer=${notebookListContainer})`);

		this.listInsertionIndicator = DOM.append(notebookListContainer, $('.cell-list-insertion-indicator'));

		this._register(DOM.addDisposableListener(notebookListContainer.ownerDocument.body, DOM.EventType.DRAG_START, this.onGlobalDragStart.bind(this), true));
		this._register(DOM.addDisposableListener(notebookListContainer.ownerDocument.body, DOM.EventType.DRAG_END, this.onGlobalDragEnd.bind(this), true));

		const addCellDragListener = (eventType: string, handler: (e: CellDragEvent) => void, useCapture = false) => {
			consoleObservableLogger.debug(`>>> Entering addCellDragListener(eventType=${eventType},handler=${handler},useCapture=${useCapture})`);
			this._register(DOM.addDisposableListener(
				notebookEditor.getDomNode(),
				eventType,
				e => {
					const cellDragEvent = this.toCellDragEvent(e);
					if (cellDragEvent) {
						handler(cellDragEvent);
					}
				}, useCapture));
				consoleObservableLogger.debug(`<<< Exiting addCellDragListener(eventType=${eventType},handler=${handler},useCapture=${useCapture})`);
		};

		addCellDragListener(DOM.EventType.DRAG_OVER, event => {
			if (!this.currentDraggedCell) {
				return;
			}
			event.browserEvent.preventDefault();
			this.onCellDragover(event);
		}, true);
		addCellDragListener(DOM.EventType.DROP, event => {
			if (!this.currentDraggedCell) {
				return;
			}
			event.browserEvent.preventDefault();
			this.onCellDrop(event);
		});
		addCellDragListener(DOM.EventType.DRAG_LEAVE, event => {
			event.browserEvent.preventDefault();
			this.onCellDragLeave(event);
		});

		this.scrollingDelayer = this._register(new Delayer(200));
		consoleObservableLogger.debug(`<<< Exiting constructor(notebookEditor=${notebookEditor},notebookListContainer=${notebookListContainer})`);
	}

	setList(value: INotebookCellList) {
		consoleObservableLogger.debug(`>>> Entering setList(value=${value})`);
		this.list = value;

		this.listOnWillScrollListener.value = this.list.onWillScroll(e => {
			if (!e.scrollTopChanged) {
				consoleObservableLogger.debug(`setList(value=${value}): this.list → ${this.list}`);
				return;
			}

			this.setInsertIndicatorVisibility(false);
			this.isScrolling = true;
			this.scrollingDelayer.trigger(() => {
				consoleObservableLogger.debug(`setList(value=${value}): this.isScrolling → ${this.isScrolling}`);
				this.isScrolling = false;
			});
		});
		consoleObservableLogger.debug(`<<< Exiting setList(value=${value})`);
	}

	private setInsertIndicatorVisibility(visible: boolean) {
		consoleObservableLogger.debug(`>>> Entering setInsertIndicatorVisibility(visible=${visible})`);
		this.listInsertionIndicator.style.opacity = visible ? '1' : '0';
		consoleObservableLogger.debug(`<<< Exiting setInsertIndicatorVisibility(visible=${visible})`);
	}

	private toCellDragEvent(event: DragEvent): CellDragEvent | undefined {
		const targetTop = this.notebookListContainer.getBoundingClientRect().top;
		consoleObservableLogger.debug(`toCellDragEvent(event=${event}): targetTop → ${targetTop}`);
		const dragOffset = this.list.scrollTop + event.clientY - targetTop;
		const draggedOverCell = this.list.elementAt(dragOffset);
		consoleObservableLogger.debug(`toCellDragEvent(event=${event}): draggedOverCell → ${draggedOverCell}`);
		if (!draggedOverCell) {
			consoleObservableLogger.debug(`>>> Entering toCellDragEvent(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting toCellDragEvent(event=${event})`);
			return undefined;
		}

		const cellTop = this.list.getCellViewScrollTop(draggedOverCell);
		consoleObservableLogger.debug(`toCellDragEvent(event=${event}): cellTop → ${cellTop}`);
		const cellHeight = this.list.elementHeight(draggedOverCell);
		consoleObservableLogger.debug(`toCellDragEvent(event=${event}): cellHeight → ${cellHeight}`);

		const dragPosInElement = dragOffset - cellTop;
		const dragPosRatio = dragPosInElement / cellHeight;

		return {
			browserEvent: event,
			draggedOverCell,
			cellTop,
			cellHeight,
			dragPosRatio
		};
	}

	clearGlobalDragState() {
		consoleObservableLogger.debug('>>> Entering clearGlobalDragState()');
		this.notebookEditor.getDomNode().classList.remove(GLOBAL_DRAG_CLASS);
		consoleObservableLogger.debug('<<< Exiting clearGlobalDragState()');
	}

	private onGlobalDragStart() {
		consoleObservableLogger.debug('>>> Entering onGlobalDragStart()');
		this.notebookEditor.getDomNode().classList.add(GLOBAL_DRAG_CLASS);
		consoleObservableLogger.debug('<<< Exiting onGlobalDragStart()');
	}

	private onGlobalDragEnd() {
		consoleObservableLogger.debug('>>> Entering onGlobalDragEnd()');
		this.notebookEditor.getDomNode().classList.remove(GLOBAL_DRAG_CLASS);
		consoleObservableLogger.debug('<<< Exiting onGlobalDragEnd()');
	}

	private onCellDragover(event: CellDragEvent): void {
		if (!event.browserEvent.dataTransfer) {
			consoleObservableLogger.debug(`>>> Entering onCellDragover(event=${event})`);
			return;
		}

		if (!this.currentDraggedCell) {
			event.browserEvent.dataTransfer.dropEffect = 'none';
			return;
		}

		if (this.isScrolling || this.currentDraggedCell === event.draggedOverCell) {
			this.setInsertIndicatorVisibility(false);
			return;
		}

		const dropDirection = this.getDropInsertDirection(event.dragPosRatio);
		const insertionIndicatorAbsolutePos = dropDirection === 'above' ? event.cellTop : event.cellTop + event.cellHeight;
		this.updateInsertIndicator(dropDirection, insertionIndicatorAbsolutePos);
		consoleObservableLogger.debug(`onCellDragover(event=${event}): insertionIndicatorAbsolutePos → ${insertionIndicatorAbsolutePos}`);
	}

	private updateInsertIndicator(dropDirection: string, insertionIndicatorAbsolutePos: number) {
		consoleObservableLogger.debug(`>>> Entering updateInsertIndicator(dropDirection=${dropDirection},insertionIndicatorAbsolutePos=${insertionIndicatorAbsolutePos})`);
		const { bottomToolbarGap } = this.notebookEditor.notebookOptions.computeBottomToolbarDimensions(this.notebookEditor.textModel?.viewType);
		const insertionIndicatorTop = insertionIndicatorAbsolutePos - this.list.scrollTop + bottomToolbarGap / 2;
		if (insertionIndicatorTop >= 0) {
			this.listInsertionIndicator.style.top = `${insertionIndicatorTop}px`;
			this.setInsertIndicatorVisibility(true);
		} else {
			this.setInsertIndicatorVisibility(false);
			consoleObservableLogger.debug(`<<< Exiting updateInsertIndicator(dropDirection=${dropDirection},insertionIndicatorAbsolutePos=${insertionIndicatorAbsolutePos})`);
		}
	}

	private getDropInsertDirection(dragPosRatio: number): 'above' | 'below' {
		consoleObservableLogger.debug(`>>> Entering getDropInsertDirection(dragPosRatio=${dragPosRatio})`);
		consoleObservableLogger.debug(`<<< Exiting getDropInsertDirection(dragPosRatio=${dragPosRatio})`);
		return dragPosRatio < 0.5 ? 'above' : 'below';
	}

	private onCellDrop(event: CellDragEvent): void {
		const draggedCell = this.currentDraggedCell!;

		if (this.isScrolling || this.currentDraggedCell === event.draggedOverCell) {
			consoleObservableLogger.debug(`>>> Entering onCellDrop(event=${event})`);
			return;
		}

		this.dragCleanup();

		const dropDirection = this.getDropInsertDirection(event.dragPosRatio);
		this._dropImpl(draggedCell, dropDirection, event.browserEvent, event.draggedOverCell);
		consoleObservableLogger.debug(`onCellDrop(event=${event}): dropDirection → ${dropDirection}`);
	}

	private getCellRangeAroundDragTarget(draggedCellIndex: number) {
		consoleObservableLogger.debug(`>>> Entering getCellRangeAroundDragTarget(draggedCellIndex=${draggedCellIndex})`);
		const selections = this.notebookEditor.getSelections();
		const modelRanges = expandCellRangesWithHiddenCells(this.notebookEditor, selections);
		consoleObservableLogger.debug(`getCellRangeAroundDragTarget(draggedCellIndex=${draggedCellIndex}): selections → ${selections}`);
		consoleObservableLogger.debug(`getCellRangeAroundDragTarget(draggedCellIndex=${draggedCellIndex}): modelRanges → ${modelRanges}`);
		const nearestRange = modelRanges.find(range => range.start <= draggedCellIndex && draggedCellIndex < range.end);

		consoleObservableLogger.debug(`getCellRangeAroundDragTarget(draggedCellIndex=${draggedCellIndex}): nearestRange → ${nearestRange}`);
		if (nearestRange) {
			return nearestRange;
		} else {
			consoleObservableLogger.debug(`<<< Exiting getCellRangeAroundDragTarget(draggedCellIndex=${draggedCellIndex})`);
			return { start: draggedCellIndex, end: draggedCellIndex + 1 };
		}
	}

	private _dropImpl(draggedCell: ICellViewModel, dropDirection: 'above' | 'below', ctx: { ctrlKey: boolean; altKey: boolean }, draggedOverCell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering _dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell})`);
		const cellTop = this.list.getCellViewScrollTop(draggedOverCell);
		const cellHeight = this.list.elementHeight(draggedOverCell);
		consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): cellTop → ${cellTop}`);
		consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): cellHeight → ${cellHeight}`);
		const insertionIndicatorAbsolutePos = dropDirection === 'above' ? cellTop : cellTop + cellHeight;
		const { bottomToolbarGap } = this.notebookEditor.notebookOptions.computeBottomToolbarDimensions(this.notebookEditor.textModel?.viewType);
		consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): insertionIndicatorAbsolutePos → ${insertionIndicatorAbsolutePos}`);
		const insertionIndicatorTop = insertionIndicatorAbsolutePos - this.list.scrollTop + bottomToolbarGap / 2;
		const editorHeight = this.notebookEditor.getDomNode().getBoundingClientRect().height;
		consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): editorHeight → ${editorHeight}`);
		if (insertionIndicatorTop < 0 || insertionIndicatorTop > editorHeight) {
			// Ignore drop, insertion point is off-screen
			return;
		}

		const isCopy = (ctx.ctrlKey && !platform.isMacintosh) || (ctx.altKey && platform.isMacintosh);
		consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): isCopy → ${isCopy}`);

		if (!this.notebookEditor.hasModel()) {
			return;
		}

		const textModel = this.notebookEditor.textModel;

		if (isCopy) {
			const draggedCellIndex = this.notebookEditor.getCellIndex(draggedCell);
			consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): draggedCellIndex → ${draggedCellIndex}`);
			const range = this.getCellRangeAroundDragTarget(draggedCellIndex);
			consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): range → ${range}`);

			let originalToIdx = this.notebookEditor.getCellIndex(draggedOverCell);
			consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): originalToIdx → ${originalToIdx}`);
			if (dropDirection === 'below') {
				const relativeToIndex = this.notebookEditor.getCellIndex(draggedOverCell);
				consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): relativeToIndex → ${relativeToIndex}`);
				const newIdx = this.notebookEditor.getNextVisibleCellIndex(relativeToIndex);
				consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): newIdx → ${newIdx}`);
				originalToIdx = newIdx;
			}

			let finalSelection: ICellRange;
			let finalFocus: ICellRange;

			if (originalToIdx <= range.start) {
				finalSelection = { start: originalToIdx, end: originalToIdx + range.end - range.start };
				finalFocus = { start: originalToIdx + draggedCellIndex - range.start, end: originalToIdx + draggedCellIndex - range.start + 1 };
			} else {
				const delta = (originalToIdx - range.start);
				consoleObservableLogger.debug(`_dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell}): delta → ${delta}`);
				finalSelection = { start: range.start + delta, end: range.end + delta };
				finalFocus = { start: draggedCellIndex + delta, end: draggedCellIndex + delta + 1 };
			}

			textModel.applyEdits([
				{
					editType: CellEditType.Replace,
					index: originalToIdx,
					count: 0,
					cells: cellRangesToIndexes([range]).map(index => cloneNotebookCellTextModel(this.notebookEditor.cellAt(index)!.model))
				}
			], true, { kind: SelectionStateType.Index, focus: this.notebookEditor.getFocus(), selections: this.notebookEditor.getSelections() }, () => ({ kind: SelectionStateType.Index, focus: finalFocus, selections: [finalSelection] }), undefined, true);
			this.notebookEditor.revealCellRangeInView(finalSelection);
		} else {
			performCellDropEdits(this.notebookEditor, draggedCell, dropDirection, draggedOverCell);
		}
		consoleObservableLogger.debug(`<<< Exiting _dropImpl(draggedCell=${draggedCell},dropDirection=${dropDirection},ctx=${ctx},draggedOverCell=${draggedOverCell})`);
	}

	private onCellDragLeave(event: CellDragEvent): void {
		if (!event.browserEvent.relatedTarget || !DOM.isAncestor(event.browserEvent.relatedTarget as HTMLElement, this.notebookEditor.getDomNode())) {
			consoleObservableLogger.debug(`>>> Entering onCellDragLeave(event=${event})`);
			this.setInsertIndicatorVisibility(false);
			consoleObservableLogger.debug(`<<< Exiting onCellDragLeave(event=${event})`);
		}
	}

	private dragCleanup(): void {
		if (this.currentDraggedCell) {
			consoleObservableLogger.debug('>>> Entering dragCleanup()');
			this.draggedCells.forEach(cell => cell.dragging = false);
			this.currentDraggedCell = undefined;
			this.draggedCells = [];
			consoleObservableLogger.debug('<<< Exiting dragCleanup()');
			consoleObservableLogger.debug(`dragCleanup(): this.currentDraggedCell → ${this.currentDraggedCell}`);
		}

		consoleObservableLogger.debug(`dragCleanup(): this.draggedCells → ${this.draggedCells}`);
		this.setInsertIndicatorVisibility(false);
	}

	registerDragHandle(templateData: BaseCellRenderTemplate, cellRoot: HTMLElement, dragHandles: HTMLElement[], dragImageProvider: DragImageProvider): void {
		const container = templateData.container;
		for (const dragHandle of dragHandles) {
			consoleObservableLogger.debug(`>>> Entering registerDragHandle(templateData=${templateData},cellRoot=${cellRoot},dragHandles=${dragHandles},dragImageProvider=${dragImageProvider})`);
			consoleObservableLogger.debug(`<<< Exiting registerDragHandle(templateData=${templateData},cellRoot=${cellRoot},dragHandles=${dragHandles},dragImageProvider=${dragImageProvider})`);
			dragHandle.setAttribute('draggable', 'true');
		}

		const onDragEnd = () => {
			consoleObservableLogger.debug('>>> Entering onDragEnd()');
			if (!this.notebookEditor.notebookOptions.getDisplayOptions().dragAndDropEnabled || !!this.notebookEditor.isReadOnly) {
				return;
			}

			// Note, templateData may have a different element rendered into it by now
			container.classList.remove(DRAGGING_CLASS);
			this.dragCleanup();
			consoleObservableLogger.debug('<<< Exiting onDragEnd()');
		};
		for (const dragHandle of dragHandles) {
			templateData.templateDisposables.add(DOM.addDisposableListener(dragHandle, DOM.EventType.DRAG_END, onDragEnd));
		}

		const onDragStart = (event: DragEvent) => {
			consoleObservableLogger.debug(`>>> Entering onDragStart(event=${event})`);
			if (!event.dataTransfer) {
				return;
			}

			if (!this.notebookEditor.notebookOptions.getDisplayOptions().dragAndDropEnabled || !!this.notebookEditor.isReadOnly) {
				return;
			}

			this.currentDraggedCell = templateData.currentRenderedCell!;
			this.draggedCells = this.notebookEditor.getSelections().map(range => this.notebookEditor.getCellsInRange(range)).flat();
			consoleObservableLogger.debug(`registerDragHandle(templateData=${templateData},cellRoot=${cellRoot},dragHandles=${dragHandles},dragImageProvider=${dragImageProvider}): this.currentDraggedCell → ${this.currentDraggedCell}`);
			this.draggedCells.forEach(cell => cell.dragging = true);

			const dragImage = dragImageProvider();
			consoleObservableLogger.debug(`onDragStart(event=${event}): dragImage → ${dragImage}`);
			cellRoot.parentElement!.appendChild(dragImage);
			event.dataTransfer.setDragImage(dragImage, 0, 0);
			consoleObservableLogger.debug(`onDragStart(event=${event}): this.currentDraggedCell → ${this.currentDraggedCell}`);
			setTimeout(() => dragImage.remove(), 0); // Comment this out to debug drag image layout
			consoleObservableLogger.debug(`<<< Exiting onDragStart(event=${event})`);
		};
		for (const dragHandle of dragHandles) {
			templateData.templateDisposables.add(DOM.addDisposableListener(dragHandle, DOM.EventType.DRAG_START, onDragStart));
		}
	}

	public startExplicitDrag(cell: ICellViewModel, _dragOffsetY: number) {
		consoleObservableLogger.debug(`>>> Entering startExplicitDrag(cell=${cell},_dragOffsetY=${_dragOffsetY})`);
		if (!this.notebookEditor.notebookOptions.getDisplayOptions().dragAndDropEnabled || !!this.notebookEditor.isReadOnly) {
			return;
		}

		this.currentDraggedCell = cell;
		this.setInsertIndicatorVisibility(true);
	}

	public explicitDrag(cell: ICellViewModel, dragOffsetY: number) {
		consoleObservableLogger.debug(`>>> Entering explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY})`);
		if (!this.notebookEditor.notebookOptions.getDisplayOptions().dragAndDropEnabled || !!this.notebookEditor.isReadOnly) {
			return;
		}

		const target = this.list.elementAt(dragOffsetY);
		consoleObservableLogger.debug(`explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY}): target → ${target}`);
		if (target && target !== cell) {
			const cellTop = this.list.getCellViewScrollTop(target);
			consoleObservableLogger.debug(`explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY}): cellTop → ${cellTop}`);
			const cellHeight = this.list.elementHeight(target);
			consoleObservableLogger.debug(`explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY}): cellHeight → ${cellHeight}`);

			const dropDirection = this.getExplicitDragDropDirection(dragOffsetY, cellTop, cellHeight);
			consoleObservableLogger.debug(`explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY}): dropDirection → ${dropDirection}`);
			const insertionIndicatorAbsolutePos = dropDirection === 'above' ? cellTop : cellTop + cellHeight;
			consoleObservableLogger.debug(`explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY}): insertionIndicatorAbsolutePos → ${insertionIndicatorAbsolutePos}`);
			this.updateInsertIndicator(dropDirection, insertionIndicatorAbsolutePos);
		}

		// Try scrolling list if needed
		if (this.currentDraggedCell !== cell) {
			return;
		}

		const notebookViewRect = this.notebookEditor.getDomNode().getBoundingClientRect();
		consoleObservableLogger.debug(`explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY}): notebookViewRect → ${notebookViewRect}`);
		const eventPositionInView = dragOffsetY - this.list.scrollTop;

		// Percentage from the top/bottom of the screen where we start scrolling while dragging
		const notebookViewScrollMargins = 0.2;

		const maxScrollDeltaPerFrame = 20;

		const eventPositionRatio = eventPositionInView / notebookViewRect.height;
		if (eventPositionRatio < notebookViewScrollMargins) {
			this.list.scrollTop -= maxScrollDeltaPerFrame * (1 - eventPositionRatio / notebookViewScrollMargins);
		} else if (eventPositionRatio > 1 - notebookViewScrollMargins) {
			this.list.scrollTop += maxScrollDeltaPerFrame * (1 - ((1 - eventPositionRatio) / notebookViewScrollMargins));
		}
		consoleObservableLogger.debug(`<<< Exiting explicitDrag(cell=${cell},dragOffsetY=${dragOffsetY})`);
	}

	public endExplicitDrag(_cell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering endExplicitDrag(_cell=${_cell})`);
		this.setInsertIndicatorVisibility(false);
		consoleObservableLogger.debug(`<<< Exiting endExplicitDrag(_cell=${_cell})`);
	}

	public explicitDrop(cell: ICellViewModel, ctx: { dragOffsetY: number; ctrlKey: boolean; altKey: boolean }) {
		consoleObservableLogger.debug(`>>> Entering explicitDrop(cell=${cell},ctx=${ctx})`);
		this.currentDraggedCell = undefined;
		this.setInsertIndicatorVisibility(false);

		consoleObservableLogger.debug(`explicitDrop(cell=${cell},ctx=${ctx}): this.currentDraggedCell → ${this.currentDraggedCell}`);
		const target = this.list.elementAt(ctx.dragOffsetY);
		consoleObservableLogger.debug(`explicitDrop(cell=${cell},ctx=${ctx}): target → ${target}`);
		if (!target || target === cell) {
			return;
		}

		const cellTop = this.list.getCellViewScrollTop(target);
		consoleObservableLogger.debug(`explicitDrop(cell=${cell},ctx=${ctx}): cellTop → ${cellTop}`);
		const cellHeight = this.list.elementHeight(target);
		consoleObservableLogger.debug(`explicitDrop(cell=${cell},ctx=${ctx}): cellHeight → ${cellHeight}`);
		const dropDirection = this.getExplicitDragDropDirection(ctx.dragOffsetY, cellTop, cellHeight);
		this._dropImpl(cell, dropDirection, ctx, target);
		consoleObservableLogger.debug(`explicitDrop(cell=${cell},ctx=${ctx}): dropDirection → ${dropDirection}`);
	}

	private getExplicitDragDropDirection(clientY: number, cellTop: number, cellHeight: number) {
		consoleObservableLogger.debug(`>>> Entering getExplicitDragDropDirection(clientY=${clientY},cellTop=${cellTop},cellHeight=${cellHeight})`);
		const dragPosInElement = clientY - cellTop;
		const dragPosRatio = dragPosInElement / cellHeight;

		consoleObservableLogger.debug(`<<< Exiting getExplicitDragDropDirection(clientY=${clientY},cellTop=${cellTop},cellHeight=${cellHeight})`);
		return this.getDropInsertDirection(dragPosRatio);
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.notebookEditor = null!;
		super.dispose();
	}
}

export function performCellDropEdits(editor: INotebookEditorDelegate, draggedCell: ICellViewModel, dropDirection: 'above' | 'below', draggedOverCell: ICellViewModel): void {
	const draggedCellIndex = editor.getCellIndex(draggedCell)!;
	consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): draggedCellIndex → ${draggedCellIndex}`);
	let originalToIdx = editor.getCellIndex(draggedOverCell)!;
	consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): originalToIdx → ${originalToIdx}`);

	if (typeof draggedCellIndex !== 'number' || typeof originalToIdx !== 'number') {
		consoleObservableLogger.debug(`>>> Entering performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell})`);
		consoleObservableLogger.debug(`<<< Exiting performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell})`);
		return;
	}

	// If dropped on a folded markdown range, insert after the folding range
	if (dropDirection === 'below') {
		const newIdx = editor.getNextVisibleCellIndex(originalToIdx) ?? originalToIdx;
		originalToIdx = newIdx;
	}

	let selections = editor.getSelections();
	consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): selections → ${selections}`);
	if (!selections.length) {
		selections = [editor.getFocus()];
	}

	let originalFocusIdx = editor.getFocus().start;
	consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): originalFocusIdx → ${originalFocusIdx}`);

	// If the dragged cell is not focused/selected, ignore the current focus/selection and use the dragged idx
	if (!selections.some(s => s.start <= draggedCellIndex && s.end > draggedCellIndex)) {
		selections = [{ start: draggedCellIndex, end: draggedCellIndex + 1 }];
		originalFocusIdx = draggedCellIndex;
	}

	const droppedInSelection = selections.find(range => range.start <= originalToIdx && range.end > originalToIdx);
	consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): droppedInSelection → ${droppedInSelection}`);
	if (droppedInSelection) {
		originalToIdx = droppedInSelection.start;
	}


	let numCells = 0;
	let focusNewIdx = originalToIdx;
	consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): focusNewIdx → ${focusNewIdx}`);
	let newInsertionIdx = originalToIdx;

	// Compute a set of edits which will be applied in reverse order by the notebook text model.
	// `index`: the starting index of the range, after previous edits have been applied
	// `newIdx`: the destination index, after this edit's range has been removed
	selections.sort((a, b) => b.start - a.start);
	const edits = selections.map(range => {
		const length = range.end - range.start;

		// If this range is before the insertion point, subtract the cells in this range from the "to" index
		let toIndexDelta = 0;
		if (range.end <= newInsertionIdx) {
			consoleObservableLogger.debug(`performCellDropEdits(editor=${editor},draggedCell=${draggedCell},dropDirection=${dropDirection},draggedOverCell=${draggedOverCell}): toIndexDelta → ${toIndexDelta}`);
			toIndexDelta = -length;
		}

		const newIdx = newInsertionIdx + toIndexDelta;

		// If this range contains the focused cell, set the new focus index to the new index of the cell
		if (originalFocusIdx >= range.start && originalFocusIdx <= range.end) {
			const offset = originalFocusIdx - range.start;
			focusNewIdx = newIdx + offset;
		}

		// If below the insertion point, the original index will have been shifted down
		const fromIndexDelta = range.start >= originalToIdx ? numCells : 0;

		const edit: ICellMoveEdit = {
			editType: CellEditType.Move,
			index: range.start + fromIndexDelta,
			length,
			newIdx
		};
		numCells += length;

		// If a range was moved down, the insertion index needs to be adjusted
		if (range.end < newInsertionIdx) {
			newInsertionIdx -= length;
		}

		return edit;
	});

	const lastEdit = edits[edits.length - 1];
	const finalSelection = { start: lastEdit.newIdx, end: lastEdit.newIdx + numCells };
	const finalFocus = { start: focusNewIdx, end: focusNewIdx + 1 };

	editor.textModel!.applyEdits(
		edits,
		true,
		{ kind: SelectionStateType.Index, focus: editor.getFocus(), selections: editor.getSelections() },
		() => ({ kind: SelectionStateType.Index, focus: finalFocus, selections: [finalSelection] }),
		undefined, true);
	editor.revealCellRangeInView(finalSelection);
}
