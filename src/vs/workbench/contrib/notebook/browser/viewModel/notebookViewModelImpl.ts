/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { groupBy } from '../../../../../base/common/collections.js';
import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { clamp } from '../../../../../base/common/numbers.js';
import * as strings from '../../../../../base/common/strings.js';
import { URI } from '../../../../../base/common/uri.js';
import { IBulkEditService, ResourceTextEdit } from '../../../../../editor/browser/services/bulkEditService.js';
import { Range } from '../../../../../editor/common/core/range.js';
import * as editorCommon from '../../../../../editor/common/editorCommon.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IWorkspaceTextEdit } from '../../../../../editor/common/languages.js';
import { FindMatch, IModelDecorationOptions, IModelDeltaDecoration, TrackedRangeStickiness } from '../../../../../editor/common/model.js';
import { MultiModelEditStackElement, SingleModelEditStackElement } from '../../../../../editor/common/model/editStack.js';
import { IntervalNode, IntervalTree } from '../../../../../editor/common/model/intervalTree.js';
import { ModelDecorationOptions } from '../../../../../editor/common/model/textModel.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { FoldingRegions } from '../../../../../editor/contrib/folding/browser/foldingRanges.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IUndoRedoService } from '../../../../../platform/undoRedo/common/undoRedo.js';
import { CellFindMatchModel } from '../contrib/find/findModel.js';
import { CellEditState, CellFindMatchWithIndex, CellFoldingState, EditorFoldingStateDelegate, ICellModelDecorations, ICellModelDeltaDecorations, ICellViewModel, IModelDecorationsChangeAccessor, INotebookDeltaCellStatusBarItems, INotebookEditorViewState, INotebookViewCellsUpdateEvent, INotebookViewModel, INotebookDeltaDecoration, isNotebookCellDecoration, INotebookDeltaViewZoneDecoration } from '../notebookBrowser.js';
import { NotebookLayoutInfo, NotebookMetadataChangedEvent } from '../notebookViewEvents.js';
import { NotebookCellSelectionCollection } from './cellSelectionCollection.js';
import { CodeCellViewModel } from './codeCellViewModel.js';
import { MarkupCellViewModel } from './markupCellViewModel.js';
import { ViewContext } from './viewContext.js';
import { NotebookCellTextModel } from '../../common/model/notebookCellTextModel.js';
import { NotebookTextModel } from '../../common/model/notebookTextModel.js';
import { CellKind, ICell, INotebookFindOptions, ISelectionState, NotebookCellsChangeType, NotebookCellTextModelSplice, NotebookFindScopeType, SelectionStateType } from '../../common/notebookCommon.js';
import { INotebookExecutionStateService, NotebookExecutionType } from '../../common/notebookExecutionStateService.js';
import { cellIndexesToRanges, cellRangesToIndexes, ICellRange, reduceCellRanges } from '../../common/notebookRange.js';

const invalidFunc = () => { throw new Error(`Invalid change accessor`); };

class DecorationsTree {
	private readonly _decorationsTree: IntervalTree;

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._decorationsTree = new IntervalTree();
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public intervalSearch(start: number, end: number, filterOwnerId: number, filterOutValidation: boolean, filterFontDecorations: boolean, cachedVersionId: number, onlyMarginDecorations: boolean = false): IntervalNode[] {
		consoleObservableLogger.debug(`>>> Entering intervalSearch(start=${start},end=${end},filterOwnerId=${filterOwnerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},cachedVersionId=${cachedVersionId},onlyMarginDecorations=${onlyMarginDecorations})`);
		const r1 = this._decorationsTree.intervalSearch(start, end, filterOwnerId, filterOutValidation, filterFontDecorations, cachedVersionId, onlyMarginDecorations);
		consoleObservableLogger.debug(`intervalSearch(start=${start},end=${end},filterOwnerId=${filterOwnerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},cachedVersionId=${cachedVersionId},onlyMarginDecorations=${onlyMarginDecorations}): r1 → ${r1}`);
		return r1;
	}

	public search(filterOwnerId: number, filterOutValidation: boolean, filterFontDecorations: boolean, overviewRulerOnly: boolean, cachedVersionId: number, onlyMarginDecorations: boolean): IntervalNode[] {
		consoleObservableLogger.debug(`>>> Entering search(filterOwnerId=${filterOwnerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},overviewRulerOnly=${overviewRulerOnly},cachedVersionId=${cachedVersionId},onlyMarginDecorations=${onlyMarginDecorations})`);
		consoleObservableLogger.debug(`<<< Exiting search(filterOwnerId=${filterOwnerId},filterOutValidation=${filterOutValidation},filterFontDecorations=${filterFontDecorations},overviewRulerOnly=${overviewRulerOnly},cachedVersionId=${cachedVersionId},onlyMarginDecorations=${onlyMarginDecorations})`);
		return this._decorationsTree.search(filterOwnerId, filterOutValidation, filterFontDecorations, cachedVersionId, onlyMarginDecorations);

	}

	public collectNodesFromOwner(ownerId: number): IntervalNode[] {
		consoleObservableLogger.debug(`>>> Entering collectNodesFromOwner(ownerId=${ownerId})`);
		const r1 = this._decorationsTree.collectNodesFromOwner(ownerId);
		consoleObservableLogger.debug(`collectNodesFromOwner(ownerId=${ownerId}): r1 → ${r1}`);
		return r1;
	}

	public collectNodesPostOrder(): IntervalNode[] {
		consoleObservableLogger.debug('>>> Entering collectNodesPostOrder()');
		const r1 = this._decorationsTree.collectNodesPostOrder();
		consoleObservableLogger.debug(`collectNodesPostOrder(): r1 → ${r1}`);
		return r1;
	}

	public insert(node: IntervalNode): void {
		consoleObservableLogger.debug(`>>> Entering insert(node=${node})`);
		this._decorationsTree.insert(node);
		consoleObservableLogger.debug(`<<< Exiting insert(node=${node})`);
	}

	public delete(node: IntervalNode): void {
		consoleObservableLogger.debug(`>>> Entering delete(node=${node})`);
		this._decorationsTree.delete(node);
		consoleObservableLogger.debug(`<<< Exiting delete(node=${node})`);
	}

	public resolveNode(node: IntervalNode, cachedVersionId: number): void {
		consoleObservableLogger.debug(`>>> Entering resolveNode(node=${node},cachedVersionId=${cachedVersionId})`);
		this._decorationsTree.resolveNode(node, cachedVersionId);
		consoleObservableLogger.debug(`<<< Exiting resolveNode(node=${node},cachedVersionId=${cachedVersionId})`);
	}

	public acceptReplace(offset: number, length: number, textLength: number, forceMoveMarkers: boolean): void {
		consoleObservableLogger.debug(`>>> Entering acceptReplace(offset=${offset},length=${length},textLength=${textLength},forceMoveMarkers=${forceMoveMarkers})`);
		this._decorationsTree.acceptReplace(offset, length, textLength, forceMoveMarkers);
		consoleObservableLogger.debug(`<<< Exiting acceptReplace(offset=${offset},length=${length},textLength=${textLength},forceMoveMarkers=${forceMoveMarkers})`);
	}
}

const TRACKED_RANGE_OPTIONS = [
	ModelDecorationOptions.register({ description: 'notebook-view-model-tracked-range-always-grows-when-typing-at-edges', stickiness: TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges }),
	ModelDecorationOptions.register({ description: 'notebook-view-model-tracked-range-never-grows-when-typing-at-edges', stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges }),
	ModelDecorationOptions.register({ description: 'notebook-view-model-tracked-range-grows-only-when-typing-before', stickiness: TrackedRangeStickiness.GrowsOnlyWhenTypingBefore }),
	ModelDecorationOptions.register({ description: 'notebook-view-model-tracked-range-grows-only-when-typing-after', stickiness: TrackedRangeStickiness.GrowsOnlyWhenTypingAfter }),
];

function _normalizeOptions(options: IModelDecorationOptions): ModelDecorationOptions {
	if (options instanceof ModelDecorationOptions) {
		consoleObservableLogger.debug(`>>> Entering _normalizeOptions(options=${options})`);
	consoleObservableLogger.debug(`<<< Exiting _normalizeOptions(options=${options})`);
		return options;
	}
	return ModelDecorationOptions.createDynamic(options);
}

let MODEL_ID = 0;

export interface NotebookViewModelOptions {
	isReadOnly: boolean;
}

export class NotebookViewModel extends Disposable implements EditorFoldingStateDelegate, INotebookViewModel {
	private readonly _localStore = this._register(new DisposableStore());
	private _handleToViewCellMapping = new Map<number, CellViewModel>();
	get options(): NotebookViewModelOptions { return this._options; }
	private readonly _onDidChangeOptions = this._register(new Emitter<void>());
	get onDidChangeOptions(): Event<void> { return this._onDidChangeOptions.event; }
	private _viewCells: CellViewModel[] = [];

	get viewCells(): ICellViewModel[] {
		return this._viewCells;
	}

	get length(): number {
		return this._viewCells.length;
	}

	get notebookDocument() {
		consoleObservableLogger.debug('>>> Entering notebookDocument()');
		consoleObservableLogger.debug('<<< Exiting notebookDocument()');
		return this._notebook;
	}

	get uri() {
		consoleObservableLogger.debug('>>> Entering uri()');
		consoleObservableLogger.debug('<<< Exiting uri()');
		return this._notebook.uri;
	}

	get metadata() {
		consoleObservableLogger.debug('>>> Entering metadata()');
		consoleObservableLogger.debug('<<< Exiting metadata()');
		return this._notebook.metadata;
	}

	private get isRepl() {
		consoleObservableLogger.debug('>>> Entering isRepl()');
		consoleObservableLogger.debug('<<< Exiting isRepl()');
		return this.viewType === 'repl';
	}

	private readonly _onDidChangeViewCells = this._register(new Emitter<INotebookViewCellsUpdateEvent>());
	get onDidChangeViewCells(): Event<INotebookViewCellsUpdateEvent> { return this._onDidChangeViewCells.event; }

	private _lastNotebookEditResource: URI[] = [];

	get lastNotebookEditResource(): URI | null {
		if (this._lastNotebookEditResource.length) {
			return this._lastNotebookEditResource[this._lastNotebookEditResource.length - 1];
		}
		return null;
	}

	get layoutInfo(): NotebookLayoutInfo | null {
		return this._layoutInfo;
	}

	private readonly _onDidChangeSelection = this._register(new Emitter<string>());
	get onDidChangeSelection(): Event<string> { return this._onDidChangeSelection.event; }

	private _selectionCollection = this._register(new NotebookCellSelectionCollection());

	private get selectionHandles() {
		consoleObservableLogger.debug('>>> Entering selectionHandles()');
		const handlesSet = new Set<number>();
		consoleObservableLogger.debug(`>>> Entering selectionHandles(selectionHandles=${selectionHandles})`);
		const handles: number[] = [];
		cellRangesToIndexes(this._selectionCollection.selections).map(index => index < this.length ? this.cellAt(index) : undefined).forEach(cell => {
			if (cell && !handlesSet.has(cell.handle)) {
				handlesSet.add(cell.handle);
				handles.push(cell.handle);
			}
		});

		consoleObservableLogger.debug(`>>> Entering cellAt(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting cellAt(index=${index})`);
		consoleObservableLogger.debug('<<< Exiting selectionHandles()');
		return handles;
	}

	private set selectionHandles(selectionHandles: number[]) {
		const indexes = selectionHandles.map(handle => this._viewCells.findIndex(cell => cell.handle === handle));
		consoleObservableLogger.debug(`selectionHandles(selectionHandles=${selectionHandles}): indexes → ${indexes}`);
		this._selectionCollection.setSelections(cellIndexesToRanges(indexes), true, 'model');
	}

	private _decorationsTree = new DecorationsTree();
	private _decorations: { [decorationId: string]: IntervalNode } = Object.create(null);
	private _lastDecorationId: number = 0;
	private readonly _instanceId: string;
	public readonly id: string;
	private _foldingRanges: FoldingRegions | null = null;
	private _onDidFoldingStateChanged = this._register(new Emitter<void>());
	readonly onDidFoldingStateChanged: Event<void> = this._onDidFoldingStateChanged.event;
	private _hiddenRanges: ICellRange[] = [];
	private _focused: boolean = true;

	get focused() {
		consoleObservableLogger.debug('>>> Entering focused()');
		consoleObservableLogger.debug('<<< Exiting focused()');
		return this._focused;
	}

	private _decorationIdToCellMap = new Map<string, number>();
	private _statusBarItemIdToCellMap = new Map<string, number>();

	private _lastOverviewRulerDecorationId: number = 0;
	private _overviewRulerDecorations = new Map<string, INotebookDeltaViewZoneDecoration>();

	constructor(
		public viewType: string,
		private _notebook: NotebookTextModel,
		private _viewContext: ViewContext,
		private _layoutInfo: NotebookLayoutInfo | null,
		private _options: NotebookViewModelOptions,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IBulkEditService private readonly _bulkEditService: IBulkEditService,
		@IUndoRedoService private readonly _undoService: IUndoRedoService,
		@ITextModelService private readonly _textModelService: ITextModelService,
		@INotebookExecutionStateService private readonly notebookExecutionStateService: INotebookExecutionStateService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(viewType=${viewType},_notebook=${_notebook},_viewContext=${_viewContext},_layoutInfo=${_layoutInfo},_options=${_options},_instantiationService=${_instantiationService},_bulkEditService=${_bulkEditService},_undoService=${_undoService},_textModelService=${_textModelService},notebookExecutionStateService=${notebookExecutionStateService})`);

		MODEL_ID++;
		this.id = '$notebookViewModel' + MODEL_ID;
		this._instanceId = strings.singleLetterHash(MODEL_ID);

		const compute = (changes: NotebookCellTextModelSplice<ICell>[], synchronous: boolean) => {
			consoleObservableLogger.debug(`>>> Entering compute(changes=${changes},synchronous=${synchronous})`);
			const diffs = changes.map(splice => {
				consoleObservableLogger.debug(`constructor(viewType=${viewType},_notebook=${_notebook},_viewContext=${_viewContext},_layoutInfo=${_layoutInfo},_options=${_options},_instantiationService=${_instantiationService},_bulkEditService=${_bulkEditService},_undoService=${_undoService},_textModelService=${_textModelService},notebookExecutionStateService=${notebookExecutionStateService}): this.id → ${this.id}`);
				return [splice[0], splice[1], splice[2].map(cell => {
					return createCellViewModel(this._instantiationService, this, cell as NotebookCellTextModel, this._viewContext);
				})] as [number, number, CellViewModel[]];
			});

			diffs.reverse().forEach(diff => {
				const deletedCells = this._viewCells.splice(diff[0], diff[1], ...diff[2]);

				this._decorationsTree.acceptReplace(diff[0], diff[1], diff[2].length, true);
				deletedCells.forEach(cell => {
					this._handleToViewCellMapping.delete(cell.handle);
					// dispose the cell to release ref to the cell text document
					this._localStore.delete(cell);
				});

				diff[2].forEach(cell => {
					this._handleToViewCellMapping.set(cell.handle, cell);
					this._localStore.add(cell);
				});
			});

			const selectionHandles = this.selectionHandles;

			this._onDidChangeViewCells.fire({
				synchronous: synchronous,
				splices: diffs
			});

			let endSelectionHandles: number[] = [];
			if (selectionHandles.length) {
				const primaryHandle = selectionHandles[0];
				const primarySelectionIndex = this._viewCells.indexOf(this.getCellByHandle(primaryHandle)!);
				consoleObservableLogger.debug(`compute(changes=${changes},synchronous=${synchronous}): primarySelectionIndex → ${primarySelectionIndex}`);
				endSelectionHandles = [primaryHandle];
				let delta = 0;

				for (let i = 0; i < diffs.length; i++) {
					const diff = diffs[0];
					if (diff[0] + diff[1] <= primarySelectionIndex) {
						delta += diff[2].length - diff[1];
						continue;
					}

					if (diff[0] > primarySelectionIndex) {
						endSelectionHandles = [primaryHandle];
						break;
					}

					if (diff[0] + diff[1] > primarySelectionIndex) {
						endSelectionHandles = [this._viewCells[diff[0] + delta].handle];
						break;
					}
				}
			}

			// TODO@rebornix
			const selectionIndexes = endSelectionHandles.map(handle => this._viewCells.findIndex(cell => cell.handle === handle));
			this._selectionCollection.setState(cellIndexesToRanges([selectionIndexes[0]])[0], cellIndexesToRanges(selectionIndexes), true, 'model');
			consoleObservableLogger.debug(`compute(changes=${changes},synchronous=${synchronous}): selectionIndexes → ${selectionIndexes}`);
		};

		this._register(this._notebook.onDidChangeContent(e => {
			for (let i = 0; i < e.rawEvents.length; i++) {
				const change = e.rawEvents[i];
				let changes: NotebookCellTextModelSplice<ICell>[] = [];
				const synchronous = e.synchronous ?? true;

				if (change.kind === NotebookCellsChangeType.ModelChange || change.kind === NotebookCellsChangeType.Initialize) {
					changes = change.changes;
					compute(changes, synchronous);
					continue;
				} else if (change.kind === NotebookCellsChangeType.Move) {
					compute([[change.index, change.length, []]], synchronous);
					compute([[change.newIdx, 0, change.cells]], synchronous);
				} else {
					continue;
				}
			}
		}));

		this._register(this._notebook.onDidChangeContent(contentChanges => {
			contentChanges.rawEvents.forEach(e => {
				if (e.kind === NotebookCellsChangeType.ChangeDocumentMetadata) {
					this._viewContext.eventDispatcher.emit([new NotebookMetadataChangedEvent(this._notebook.metadata)]);
				}
			});

			if (contentChanges.endSelectionState) {
				this.updateSelectionsState(contentChanges.endSelectionState);
			}
		}));

		this._register(this._viewContext.eventDispatcher.onDidChangeLayout((e) => {
			this._layoutInfo = e.value;

			consoleObservableLogger.debug(`constructor(viewType=${viewType},_notebook=${_notebook},_viewContext=${_viewContext},_layoutInfo=${_layoutInfo},_options=${_options},_instantiationService=${_instantiationService},_bulkEditService=${_bulkEditService},_undoService=${_undoService},_textModelService=${_textModelService},notebookExecutionStateService=${notebookExecutionStateService}): this._layoutInfo → ${this._layoutInfo}`);
			this._viewCells.forEach(cell => {
				if (cell.cellKind === CellKind.Markup) {
					if (e.source.width || e.source.fontInfo) {
						cell.layoutChange({ outerWidth: e.value.width, font: e.value.fontInfo });
					}
				} else {
					if (e.source.width !== undefined) {
						cell.layoutChange({ outerWidth: e.value.width, font: e.value.fontInfo });
					}
				}
			});
		}));

		this._register(this._viewContext.notebookOptions.onDidChangeOptions(e => {
			for (let i = 0; i < this.length; i++) {
				const cell = this._viewCells[i];
				cell.updateOptions(e);
			}
		}));

		this._register(notebookExecutionStateService.onDidChangeExecution(e => {
			if (e.type !== NotebookExecutionType.cell) {
				return;
			}
			const cell = this.getCellByHandle(e.cellHandle);
			consoleObservableLogger.debug(`constructor(viewType=${viewType},_notebook=${_notebook},_viewContext=${_viewContext},_layoutInfo=${_layoutInfo},_options=${_options},_instantiationService=${_instantiationService},_bulkEditService=${_bulkEditService},_undoService=${_undoService},_textModelService=${_textModelService},notebookExecutionStateService=${notebookExecutionStateService}): cell → ${cell}`);

			if (cell instanceof CodeCellViewModel) {
				cell.updateExecutionState(e);
			}
		}));

		this._register(this._selectionCollection.onDidChangeSelection(e => {
			this._onDidChangeSelection.fire(e);
		}));


		const viewCellCount = this.isRepl ? this._notebook.cells.length - 1 : this._notebook.cells.length;
		for (let i = 0; i < viewCellCount; i++) {
			this._viewCells.push(createCellViewModel(this._instantiationService, this, this._notebook.cells[i], this._viewContext));
		}


		this._viewCells.forEach(cell => {
			this._handleToViewCellMapping.set(cell.handle, cell);
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(viewType=${viewType},_notebook=${_notebook},_viewContext=${_viewContext},_layoutInfo=${_layoutInfo},_options=${_options},_instantiationService=${_instantiationService},_bulkEditService=${_bulkEditService},_undoService=${_undoService},_textModelService=${_textModelService},notebookExecutionStateService=${notebookExecutionStateService})`);
	}

	updateOptions(newOptions: Partial<NotebookViewModelOptions>) {
		consoleObservableLogger.debug(`>>> Entering updateOptions(newOptions=${newOptions})`);
		this._options = { ...this._options, ...newOptions };
		this._viewCells.forEach(cell => cell.updateOptions({ readonly: this._options.isReadOnly }));
		this._onDidChangeOptions.fire();
		consoleObservableLogger.debug(`updateOptions(newOptions=${newOptions}): this._options → ${this._options}`);
	}

	getFocus() {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		consoleObservableLogger.debug('<<< Exiting getFocus()');
		return this._selectionCollection.focus;
	}

	getSelections() {
		consoleObservableLogger.debug('>>> Entering getSelections()');
		consoleObservableLogger.debug('<<< Exiting getSelections()');
		return this._selectionCollection.selections;
	}

	getMostRecentlyExecutedCell(): ICellViewModel | undefined {
		consoleObservableLogger.debug('>>> Entering getMostRecentlyExecutedCell()');
		const handle = this.notebookExecutionStateService.getLastCompletedCellForNotebook(this._notebook.uri);
		consoleObservableLogger.debug(`getMostRecentlyExecutedCell(): handle → ${handle}`);
		consoleObservableLogger.debug('<<< Exiting getMostRecentlyExecutedCell()');
		return handle !== undefined ? this.getCellByHandle(handle) : undefined;
	}

	setEditorFocus(focused: boolean) {
		consoleObservableLogger.debug(`>>> Entering setEditorFocus(focused=${focused})`);
		consoleObservableLogger.debug(`setEditorFocus(focused=${focused}): this._focused → ${this._focused}`);
		this._focused = focused;
	}

	validateRange(cellRange: ICellRange | null | undefined): ICellRange | null {
		if (!cellRange) {
			consoleObservableLogger.debug(`>>> Entering validateRange(cellRange=${cellRange})`);
			consoleObservableLogger.debug(`<<< Exiting validateRange(cellRange=${cellRange})`);
			return null;
		}

		const start = clamp(cellRange.start, 0, this.length);
		const end = clamp(cellRange.end, 0, this.length);
		consoleObservableLogger.debug(`validateRange(cellRange=${cellRange}): end → ${end}`);

		if (start <= end) {
			return { start, end };
		} else {
			return { start: end, end: start };
		}
	}

	// selection change from list view's `setFocus` and `setSelection` should always use `source: view` to prevent events breaking the list view focus/selection change transaction
	updateSelectionsState(state: ISelectionState, source: 'view' | 'model' = 'model') {
		consoleObservableLogger.debug(`>>> Entering updateSelectionsState(state=${state},source=${source})`);
		if (this._focused || source === 'model') {
			if (state.kind === SelectionStateType.Handle) {
				const primaryIndex = state.primary !== null ? this.getCellIndexByHandle(state.primary) : null;
				consoleObservableLogger.debug(`updateSelectionsState(state=${state},source=${source}): primaryIndex → ${primaryIndex}`);
				const primarySelection = primaryIndex !== null ? this.validateRange({ start: primaryIndex, end: primaryIndex + 1 }) : null;
				const selections = cellIndexesToRanges(state.selections.map(sel => this.getCellIndexByHandle(sel)))
					.map(range => this.validateRange(range))
					.filter(range => range !== null) as ICellRange[];
				this._selectionCollection.setState(primarySelection, reduceCellRanges(selections), true, source);
			} else {
				const primarySelection = this.validateRange(state.focus);
				consoleObservableLogger.debug(`updateSelectionsState(state=${state},source=${source}): primarySelection → ${primarySelection}`);
				const selections = state.selections
					.map(range => this.validateRange(range))
					.filter(range => range !== null) as ICellRange[];
				this._selectionCollection.setState(primarySelection, reduceCellRanges(selections), true, source);
				consoleObservableLogger.debug(`<<< Exiting updateSelectionsState(state=${state},source=${source})`);
			}
		}
	}

	getFoldingStartIndex(index: number): number {
		if (!this._foldingRanges) {
			consoleObservableLogger.debug(`>>> Entering getFoldingStartIndex(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting getFoldingStartIndex(index=${index})`);
			return -1;
		}

		const range = this._foldingRanges.findRange(index + 1);
		const startIndex = this._foldingRanges.getStartLineNumber(range) - 1;
		consoleObservableLogger.debug(`getFoldingStartIndex(index=${index}): range → ${range}`);
		return startIndex;
	}

	getFoldingState(index: number): CellFoldingState {
		if (!this._foldingRanges) {
			consoleObservableLogger.debug(`>>> Entering getFoldingState(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting getFoldingState(index=${index})`);
			return CellFoldingState.None;
		}

		const range = this._foldingRanges.findRange(index + 1);
		consoleObservableLogger.debug(`getFoldingState(index=${index}): range → ${range}`);
		const startIndex = this._foldingRanges.getStartLineNumber(range) - 1;
		consoleObservableLogger.debug(`getFoldingState(index=${index}): startIndex → ${startIndex}`);

		if (startIndex !== index) {
			return CellFoldingState.None;
		}

		return this._foldingRanges.isCollapsed(range) ? CellFoldingState.Collapsed : CellFoldingState.Expanded;
	}

	getFoldedLength(index: number): number {
		if (!this._foldingRanges) {
			consoleObservableLogger.debug(`>>> Entering getFoldedLength(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting getFoldedLength(index=${index})`);
			return 0;
		}

		const range = this._foldingRanges.findRange(index + 1);
		consoleObservableLogger.debug(`getFoldedLength(index=${index}): range → ${range}`);
		const startIndex = this._foldingRanges.getStartLineNumber(range) - 1;
		consoleObservableLogger.debug(`getFoldedLength(index=${index}): startIndex → ${startIndex}`);
		const endIndex = this._foldingRanges.getEndLineNumber(range) - 1;

		consoleObservableLogger.debug(`getFoldedLength(index=${index}): endIndex → ${endIndex}`);
		return endIndex - startIndex;
	}

	updateFoldingRanges(ranges: FoldingRegions) {
		consoleObservableLogger.debug(`>>> Entering updateFoldingRanges(ranges=${ranges})`);
		this._foldingRanges = ranges;
		let updateHiddenAreas = false;
		const newHiddenAreas: ICellRange[] = [];
		consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): updateHiddenAreas → ${updateHiddenAreas}`);
		consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): this._foldingRanges → ${this._foldingRanges}`);

		let i = 0; // index into hidden
		let k = 0;

		let lastCollapsedStart = Number.MAX_VALUE;
		consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): lastCollapsedStart → ${lastCollapsedStart}`);
		let lastCollapsedEnd = -1;
		consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): lastCollapsedEnd → ${lastCollapsedEnd}`);

		for (; i < ranges.length; i++) {
			if (!ranges.isCollapsed(i)) {
				continue;
			}

			const startLineNumber = ranges.getStartLineNumber(i) + 1; // the first line is not hidden
			consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): startLineNumber → ${startLineNumber}`);
			const endLineNumber = ranges.getEndLineNumber(i);
			consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): endLineNumber → ${endLineNumber}`);
			if (lastCollapsedStart <= startLineNumber && endLineNumber <= lastCollapsedEnd) {
				// ignore ranges contained in collapsed regions
				continue;
			}

			if (!updateHiddenAreas && k < this._hiddenRanges.length && this._hiddenRanges[k].start + 1 === startLineNumber && (this._hiddenRanges[k].end + 1) === endLineNumber) {
				// reuse the old ranges
				newHiddenAreas.push(this._hiddenRanges[k]);
				k++;
			} else {
				updateHiddenAreas = true;
				newHiddenAreas.push({ start: startLineNumber - 1, end: endLineNumber - 1 });
			}
			lastCollapsedStart = startLineNumber;
			lastCollapsedEnd = endLineNumber;
		}

		if (updateHiddenAreas || k < this._hiddenRanges.length) {
			this._hiddenRanges = newHiddenAreas;
			this._onDidFoldingStateChanged.fire();
			consoleObservableLogger.debug(`updateFoldingRanges(ranges=${ranges}): this._hiddenRanges → ${this._hiddenRanges}`);
		}

		this._viewCells.forEach(cell => {
			if (cell.cellKind === CellKind.Markup) {
				cell.triggerFoldingStateChange();
				consoleObservableLogger.debug(`<<< Exiting updateFoldingRanges(ranges=${ranges})`);
			}
		});
	}

	getHiddenRanges() {
		consoleObservableLogger.debug('>>> Entering getHiddenRanges()');
		consoleObservableLogger.debug('<<< Exiting getHiddenRanges()');
		return this._hiddenRanges;
	}

	getOverviewRulerDecorations(): INotebookDeltaViewZoneDecoration[] {
		consoleObservableLogger.debug('>>> Entering getOverviewRulerDecorations()');
		consoleObservableLogger.debug('<<< Exiting getOverviewRulerDecorations()');
		return Array.from(this._overviewRulerDecorations.values());
	}

	getCellByHandle(handle: number) {
		consoleObservableLogger.debug(`>>> Entering getCellByHandle(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting getCellByHandle(handle=${handle})`);
		return this._handleToViewCellMapping.get(handle);
	}

	getCellIndexByHandle(handle: number): number {
		consoleObservableLogger.debug(`>>> Entering getCellIndexByHandle(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting getCellIndexByHandle(handle=${handle})`);
		return this._viewCells.findIndex(cell => cell.handle === handle);
	}

	getCellIndex(cell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering getCellIndex(cell=${cell})`);
		consoleObservableLogger.debug(`<<< Exiting getCellIndex(cell=${cell})`);
		return this._viewCells.indexOf(cell as CellViewModel);
	}

	cellAt(index: number): CellViewModel | undefined {
		// if (index < 0 || index >= this.length) {
		// 	throw new Error(`Invalid index ${index}`);
		// }

		return this._viewCells[index];
	}

	getCellsInRange(range?: ICellRange): ReadonlyArray<ICellViewModel> {
		if (!range) {
			consoleObservableLogger.debug(`>>> Entering getCellsInRange(range=${range})`);
			consoleObservableLogger.debug(`<<< Exiting getCellsInRange(range=${range})`);
			return this._viewCells.slice(0);
		}

		const validatedRange = this.validateRange(range);
		consoleObservableLogger.debug(`getCellsInRange(range=${range}): validatedRange → ${validatedRange}`);

		if (validatedRange) {
			const result: ICellViewModel[] = [];

			for (let i = validatedRange.start; i < validatedRange.end; i++) {
				result.push(this._viewCells[i]);
			}

			return result;
		}

		return [];
	}

	/**
	 * If this._viewCells[index] is visible then return index
	 */
	getNearestVisibleCellIndexUpwards(index: number) {
		consoleObservableLogger.debug(`>>> Entering getNearestVisibleCellIndexUpwards(index=${index})`);
		for (let i = this._hiddenRanges.length - 1; i >= 0; i--) {
			const cellRange = this._hiddenRanges[i];
			const foldStart = cellRange.start - 1;
			const foldEnd = cellRange.end;

			if (foldStart > index) {
				continue;
			}

			if (foldStart <= index && foldEnd >= index) {
				return index;
			}

			// foldStart <= index, foldEnd < index
			break;
		}

		consoleObservableLogger.debug(`<<< Exiting getNearestVisibleCellIndexUpwards(index=${index})`);
		return index;
	}

	getNextVisibleCellIndex(index: number) {
		consoleObservableLogger.debug(`>>> Entering getNextVisibleCellIndex(index=${index})`);
		for (let i = 0; i < this._hiddenRanges.length; i++) {
			const cellRange = this._hiddenRanges[i];
			const foldStart = cellRange.start - 1;
			const foldEnd = cellRange.end;

			if (foldEnd < index) {
				continue;
			}

			// foldEnd >= index
			if (foldStart <= index) {
				return foldEnd + 1;
			}

			break;
		}

		consoleObservableLogger.debug(`<<< Exiting getNextVisibleCellIndex(index=${index})`);
		return index + 1;
	}

	getPreviousVisibleCellIndex(index: number) {
		consoleObservableLogger.debug(`>>> Entering getPreviousVisibleCellIndex(index=${index})`);
		for (let i = this._hiddenRanges.length - 1; i >= 0; i--) {
			const cellRange = this._hiddenRanges[i];
			const foldStart = cellRange.start - 1;
			const foldEnd = cellRange.end;

			if (foldEnd < index) {
				return index;
			}

			if (foldStart <= index) {
				return foldStart;
			}
		}

		consoleObservableLogger.debug(`<<< Exiting getPreviousVisibleCellIndex(index=${index})`);
		return index;
	}

	hasCell(cell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering hasCell(cell=${cell})`);
		consoleObservableLogger.debug(`<<< Exiting hasCell(cell=${cell})`);
		return this._handleToViewCellMapping.has(cell.handle);
	}

	getVersionId() {
		consoleObservableLogger.debug('>>> Entering getVersionId()');
		consoleObservableLogger.debug('<<< Exiting getVersionId()');
		return this._notebook.versionId;
	}

	getAlternativeId() {
		consoleObservableLogger.debug('>>> Entering getAlternativeId()');
		consoleObservableLogger.debug('<<< Exiting getAlternativeId()');
		return this._notebook.alternativeVersionId;
	}

	getTrackedRange(id: string): ICellRange | null {
		consoleObservableLogger.debug(`>>> Entering getTrackedRange(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getTrackedRange(id=${id})`);
		return this._getDecorationRange(id);
	}

	private _getDecorationRange(decorationId: string): ICellRange | null {
		const node = this._decorations[decorationId];
		if (!node) {
			consoleObservableLogger.debug(`>>> Entering _getDecorationRange(decorationId=${decorationId})`);
			consoleObservableLogger.debug(`<<< Exiting _getDecorationRange(decorationId=${decorationId})`);
			return null;
		}
		const versionId = this.getVersionId();
		if (node.cachedVersionId !== versionId) {
			this._decorationsTree.resolveNode(node, versionId);
		}
		if (node.range === null) {
		consoleObservableLogger.debug(`_getDecorationRange(decorationId=${decorationId}): versionId → ${versionId}`);
			return { start: node.cachedAbsoluteStart - 1, end: node.cachedAbsoluteEnd - 1 };
		}

		return { start: node.range.startLineNumber - 1, end: node.range.endLineNumber - 1 };
	}

	setTrackedRange(id: string | null, newRange: ICellRange | null, newStickiness: TrackedRangeStickiness): string | null {
		const node = (id ? this._decorations[id] : null);
		consoleObservableLogger.debug(`setTrackedRange(id=${id},newRange=${newRange},newStickiness=${newStickiness}): node → ${node}`);

		if (!node) {
			consoleObservableLogger.debug(`>>> Entering setTrackedRange(id=${id},newRange=${newRange},newStickiness=${newStickiness})`);
			if (!newRange) {
				return null;
			}

			consoleObservableLogger.debug(`<<< Exiting setTrackedRange(id=${id},newRange=${newRange},newStickiness=${newStickiness})`);
			return this._deltaCellDecorationsImpl(0, [], [{ range: new Range(newRange.start + 1, 1, newRange.end + 1, 1), options: TRACKED_RANGE_OPTIONS[newStickiness] }])[0];
		}

		if (!newRange) {
			// node exists, the request is to delete => delete node
			this._decorationsTree.delete(node);
			delete this._decorations[node.id];
			return null;
		}

		this._decorationsTree.delete(node);
		node.reset(this.getVersionId(), newRange.start, newRange.end + 1, new Range(newRange.start + 1, 1, newRange.end + 1, 1));
		node.setOptions(TRACKED_RANGE_OPTIONS[newStickiness]);
		this._decorationsTree.insert(node);
		return node.id;
	}

	private _deltaCellDecorationsImpl(ownerId: number, oldDecorationsIds: string[], newDecorations: IModelDeltaDecoration[]): string[] {
		const versionId = this.getVersionId();
		consoleObservableLogger.debug(`_deltaCellDecorationsImpl(ownerId=${ownerId},oldDecorationsIds=${oldDecorationsIds},newDecorations=${newDecorations}): versionId → ${versionId}`);

		const oldDecorationsLen = oldDecorationsIds.length;
		let oldDecorationIndex = 0;

		const newDecorationsLen = newDecorations.length;
		let newDecorationIndex = 0;

		const result = new Array<string>(newDecorationsLen);
		consoleObservableLogger.debug(`_deltaCellDecorationsImpl(ownerId=${ownerId},oldDecorationsIds=${oldDecorationsIds},newDecorations=${newDecorations}): result → ${result}`);
		while (oldDecorationIndex < oldDecorationsLen || newDecorationIndex < newDecorationsLen) {
		consoleObservableLogger.debug(`>>> Entering _deltaCellDecorationsImpl(ownerId=${ownerId},oldDecorationsIds=${oldDecorationsIds},newDecorations=${newDecorations})`);

			let node: IntervalNode | null = null;

			if (oldDecorationIndex < oldDecorationsLen) {
				// (1) get ourselves an old node
				do {
					node = this._decorations[oldDecorationsIds[oldDecorationIndex++]];
				} while (!node && oldDecorationIndex < oldDecorationsLen);

				// (2) remove the node from the tree (if it exists)
				if (node) {
					this._decorationsTree.delete(node);
				}
			}

			if (newDecorationIndex < newDecorationsLen) {
				// (3) create a new node if necessary
				if (!node) {
					const internalDecorationId = (++this._lastDecorationId);
					consoleObservableLogger.debug(`_deltaCellDecorationsImpl(ownerId=${ownerId},oldDecorationsIds=${oldDecorationsIds},newDecorations=${newDecorations}): internalDecorationId → ${internalDecorationId}`);
					const decorationId = `${this._instanceId};${internalDecorationId}`;
					node = new IntervalNode(decorationId, 0, 0);
					this._decorations[decorationId] = node;
				}

				// (4) initialize node
				const newDecoration = newDecorations[newDecorationIndex];
				const range = newDecoration.range;
				const options = _normalizeOptions(newDecoration.options);
				consoleObservableLogger.debug(`_deltaCellDecorationsImpl(ownerId=${ownerId},oldDecorationsIds=${oldDecorationsIds},newDecorations=${newDecorations}): options → ${options}`);

				node.ownerId = ownerId;
				node.reset(versionId, range.startLineNumber, range.endLineNumber, Range.lift(range));
				node.setOptions(options);

				this._decorationsTree.insert(node);

				result[newDecorationIndex] = node.id;

				newDecorationIndex++;
			} else {
				if (node) {
					delete this._decorations[node.id];
				}
			}
		}

		consoleObservableLogger.debug(`<<< Exiting _deltaCellDecorationsImpl(ownerId=${ownerId},oldDecorationsIds=${oldDecorationsIds},newDecorations=${newDecorations})`);
		return result;
	}

	deltaCellDecorations(oldDecorations: string[], newDecorations: INotebookDeltaDecoration[]): string[] {
		oldDecorations.forEach(id => {
			consoleObservableLogger.debug(`>>> Entering deltaCellDecorations(oldDecorations=${oldDecorations},newDecorations=${newDecorations})`);
			const handle = this._decorationIdToCellMap.get(id);

			consoleObservableLogger.debug(`deltaCellDecorations(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): handle → ${handle}`);
			if (handle !== undefined) {
				const cell = this.getCellByHandle(handle);
				cell?.deltaCellDecorations([id], []);
				this._decorationIdToCellMap.delete(id);
			}

			consoleObservableLogger.debug(`<<< Exiting deltaCellDecorations(oldDecorations=${oldDecorations},newDecorations=${newDecorations})`);
			this._overviewRulerDecorations.delete(id);
		});

		const result: string[] = [];

		newDecorations.forEach(decoration => {
			if (isNotebookCellDecoration(decoration)) {
				const cell = this.getCellByHandle(decoration.handle);
				consoleObservableLogger.debug(`deltaCellDecorations(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): cell → ${cell}`);
				const ret = cell?.deltaCellDecorations([], [decoration.options]) || [];
				consoleObservableLogger.debug(`deltaCellDecorations(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): ret → ${ret}`);
				ret.forEach(id => {
					this._decorationIdToCellMap.set(id, decoration.handle);
				});
				result.push(...ret);
			} else {
				const id = ++this._lastOverviewRulerDecorationId;
				consoleObservableLogger.debug(`deltaCellDecorations(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): id → ${id}`);
				const decorationId = `_overview_${this.id};${id}`;
				this._overviewRulerDecorations.set(decorationId, decoration);
				result.push(decorationId);
			}

		});

		return result;
	}

	deltaCellStatusBarItems(oldItems: string[], newItems: INotebookDeltaCellStatusBarItems[]): string[] {
		const deletesByHandle = groupBy(oldItems, id => this._statusBarItemIdToCellMap.get(id) ?? -1);
		consoleObservableLogger.debug(`deltaCellStatusBarItems(oldItems=${oldItems},newItems=${newItems}): deletesByHandle → ${deletesByHandle}`);

		const result: string[] = [];
		newItems.forEach(itemDelta => {
			consoleObservableLogger.debug(`>>> Entering deltaCellStatusBarItems(oldItems=${oldItems},newItems=${newItems})`);
			const cell = this.getCellByHandle(itemDelta.handle);
			const deleted = deletesByHandle[itemDelta.handle] ?? [];
			delete deletesByHandle[itemDelta.handle];
			deleted.forEach(id => this._statusBarItemIdToCellMap.delete(id));

			const ret = cell?.deltaCellStatusBarItems(deleted, itemDelta.items) || [];
			consoleObservableLogger.debug(`deltaCellStatusBarItems(oldItems=${oldItems},newItems=${newItems}): ret → ${ret}`);
			ret.forEach(id => {
				this._statusBarItemIdToCellMap.set(id, itemDelta.handle);
			});

			consoleObservableLogger.debug(`<<< Exiting deltaCellStatusBarItems(oldItems=${oldItems},newItems=${newItems})`);
			result.push(...ret);
		});

		for (const _handle in deletesByHandle) {
			const handle = parseInt(_handle);
			consoleObservableLogger.debug(`deltaCellStatusBarItems(oldItems=${oldItems},newItems=${newItems}): handle → ${handle}`);
			const ids = deletesByHandle[handle]!;
			const cell = this.getCellByHandle(handle);
			consoleObservableLogger.debug(`deltaCellStatusBarItems(oldItems=${oldItems},newItems=${newItems}): cell → ${cell}`);
			cell?.deltaCellStatusBarItems(ids, []);
			ids.forEach(id => this._statusBarItemIdToCellMap.delete(id));
		}

		return result;
	}

	nearestCodeCellIndex(index: number /* exclusive */) {
		consoleObservableLogger.debug(`>>> Entering nearestCodeCellIndex(index=${index})`);
		const nearest = this.viewCells.slice(0, index).reverse().findIndex(cell => cell.cellKind === CellKind.Code);
		if (nearest > -1) {
			consoleObservableLogger.debug(`nearestCodeCellIndex(index=${index}): nearest → ${nearest}`);
			return index - nearest - 1;
		} else {
			const nearestCellTheOtherDirection = this.viewCells.slice(index + 1).findIndex(cell => cell.cellKind === CellKind.Code);
			if (nearestCellTheOtherDirection > -1) {
			consoleObservableLogger.debug(`nearestCodeCellIndex(index=${index}): nearestCellTheOtherDirection → ${nearestCellTheOtherDirection}`);
				return index + 1 + nearestCellTheOtherDirection;
			}
			return -1;
		}
	}

	getEditorViewState(): INotebookEditorViewState {
		const editingCells: { [key: number]: boolean } = {};
		const collapsedInputCells: { [key: number]: boolean } = {};
		const collapsedOutputCells: { [key: number]: boolean } = {};
		const cellLineNumberStates: { [key: number]: 'on' | 'off' } = {};

		this._viewCells.forEach((cell, i) => {
			consoleObservableLogger.debug('>>> Entering getEditorViewState()');
			if (cell.getEditState() === CellEditState.Editing) {
				editingCells[i] = true;
			}

			if (cell.isInputCollapsed) {
				collapsedInputCells[i] = true;
			}

			if (cell instanceof CodeCellViewModel && cell.isOutputCollapsed) {
				collapsedOutputCells[i] = true;
			}

			if (cell.lineNumbers !== 'inherit') {
				cellLineNumberStates[i] = cell.lineNumbers;
			consoleObservableLogger.debug('<<< Exiting getEditorViewState()');
			}
		});
		const editorViewStates: { [key: number]: editorCommon.ICodeEditorViewState } = {};
		this._viewCells.map(cell => ({ handle: cell.model.handle, state: cell.saveEditorViewState() })).forEach((viewState, i) => {
			if (viewState.state) {
				editorViewStates[i] = viewState.state;
			}
		});

		return {
			editingCells,
			editorViewStates,
			cellLineNumberStates,
			collapsedInputCells,
			collapsedOutputCells
		};
	}

	restoreEditorViewState(viewState: INotebookEditorViewState | undefined): void {
		if (!viewState) {
			consoleObservableLogger.debug(`>>> Entering restoreEditorViewState(viewState=${viewState})`);
			return;
		}

		this._viewCells.forEach((cell, index) => {
			const isEditing = viewState.editingCells && viewState.editingCells[index];
			const editorViewState = viewState.editorViewStates && viewState.editorViewStates[index];

			cell.updateEditState(isEditing ? CellEditState.Editing : CellEditState.Preview, 'viewState');
			const cellHeight = viewState.cellTotalHeights ? viewState.cellTotalHeights[index] : undefined;
			cell.restoreEditorViewState(editorViewState, cellHeight);
			if (viewState.collapsedInputCells && viewState.collapsedInputCells[index]) {
				cell.isInputCollapsed = true;
			}
			if (viewState.collapsedOutputCells && viewState.collapsedOutputCells[index] && cell instanceof CodeCellViewModel) {
				cell.isOutputCollapsed = true;
			}
			if (viewState.cellLineNumberStates && viewState.cellLineNumberStates[index]) {
				cell.lineNumbers = viewState.cellLineNumberStates[index];
			}
		});
	}

	/**
	 * Editor decorations across cells. For example, find decorations for multiple code cells
	 * The reason that we can't completely delegate this to CodeEditorWidget is most of the time, the editors for cells are not created yet but we already have decorations for them.
	 */
	changeModelDecorations<T>(callback: (changeAccessor: IModelDecorationsChangeAccessor) => T): T | null {
		const changeAccessor: IModelDecorationsChangeAccessor = {
			deltaDecorations: (oldDecorations: ICellModelDecorations[], newDecorations: ICellModelDeltaDecorations[]): ICellModelDecorations[] => {
				return this._deltaModelDecorationsImpl(oldDecorations, newDecorations);
			}
		};

		let result: T | null = null;
		try {
			result = callback(changeAccessor);
		} catch (e) {
			consoleObservableLogger.error(`Exception in changeModelDecorations(callback=${callback}): ${(e as Error).message}`, e);
			onUnexpectedError(e);
		}

		changeAccessor.deltaDecorations = invalidFunc;
		consoleObservableLogger.debug(`changeModelDecorations(callback=${callback}): changeAccessor.deltaDecorations → ${changeAccessor.deltaDecorations}`);

		return result;
	}

	private _deltaModelDecorationsImpl(oldDecorations: ICellModelDecorations[], newDecorations: ICellModelDeltaDecorations[]): ICellModelDecorations[] {

		const mapping = new Map<number, { cell: CellViewModel; oldDecorations: readonly string[]; newDecorations: readonly IModelDeltaDecoration[] }>();
		oldDecorations.forEach(oldDecoration => {
			consoleObservableLogger.debug(`>>> Entering _deltaModelDecorationsImpl(oldDecorations=${oldDecorations},newDecorations=${newDecorations})`);
			const ownerId = oldDecoration.ownerId;

			if (!mapping.has(ownerId)) {
				const cell = this._viewCells.find(cell => cell.handle === ownerId);
				if (cell) {
					mapping.set(ownerId, { cell: cell, oldDecorations: [], newDecorations: [] });
				}
			}

			const data = mapping.get(ownerId)!;
			if (data) {
				data.oldDecorations = oldDecoration.decorations;
				consoleObservableLogger.debug(`_deltaModelDecorationsImpl(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): data.oldDecorations → ${data.oldDecorations}`);
			consoleObservableLogger.debug(`<<< Exiting _deltaModelDecorationsImpl(oldDecorations=${oldDecorations},newDecorations=${newDecorations})`);
			}
		});

		newDecorations.forEach(newDecoration => {
			const ownerId = newDecoration.ownerId;

			if (!mapping.has(ownerId)) {
				const cell = this._viewCells.find(cell => cell.handle === ownerId);
				consoleObservableLogger.debug(`_deltaModelDecorationsImpl(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): cell → ${cell}`);

				if (cell) {
					mapping.set(ownerId, { cell: cell, oldDecorations: [], newDecorations: [] });
				}
			}

			const data = mapping.get(ownerId)!;
			consoleObservableLogger.debug(`_deltaModelDecorationsImpl(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): data → ${data}`);
			if (data) {
				data.newDecorations = newDecoration.decorations;
				consoleObservableLogger.debug(`_deltaModelDecorationsImpl(oldDecorations=${oldDecorations},newDecorations=${newDecorations}): data.newDecorations → ${data.newDecorations}`);
			}
		});

		const ret: ICellModelDecorations[] = [];
		mapping.forEach((value, ownerId) => {
			const cellRet = value.cell.deltaModelDecorations(value.oldDecorations, value.newDecorations);
			ret.push({
				ownerId: ownerId,
				decorations: cellRet
			});
		});

		return ret;
	}

	//#region Find
	find(value: string, options: INotebookFindOptions): CellFindMatchWithIndex[] {
		const matches: CellFindMatchWithIndex[] = [];
		let findCells: CellViewModel[] = [];

		if (options.findScope && (options.findScope.findScopeType === NotebookFindScopeType.Cells || options.findScope.findScopeType === NotebookFindScopeType.Text)) {
			consoleObservableLogger.debug(`>>> Entering find(value=${value},options=${options})`);
			const selectedRanges = options.findScope.selectedCellRanges?.map(range => this.validateRange(range)).filter(range => !!range) ?? [];
			const selectedIndexes = cellRangesToIndexes(selectedRanges);
			consoleObservableLogger.debug(`find(value=${value},options=${options}): selectedRanges → ${selectedRanges}`);
			consoleObservableLogger.debug(`find(value=${value},options=${options}): selectedIndexes → ${selectedIndexes}`);
			consoleObservableLogger.debug(`<<< Exiting find(value=${value},options=${options})`);
			findCells = selectedIndexes.map(index => this._viewCells[index]);
		} else {
			findCells = this._viewCells;
		}

		findCells.forEach((cell, index) => {
			const cellMatches = cell.startFind(value, options);
			consoleObservableLogger.debug(`find(value=${value},options=${options}): cellMatches → ${cellMatches}`);
			if (cellMatches) {
				matches.push(new CellFindMatchModel(
					cellMatches.cell,
					index,
					cellMatches.contentMatches,
					[]
				));
			}
		});

		// filter based on options and editing state

		return matches.filter(match => {
			if (match.cell.cellKind === CellKind.Code) {
				// code cell, we only include its match if include input is enabled
				return options.includeCodeInput;
			}

			// markup cell, it depends on the editing state
			if (match.cell.getEditState() === CellEditState.Editing) {
				// editing, even if we includeMarkupPreview
				return options.includeMarkupInput;
			} else {
				// cell in preview mode, we should only include it if includeMarkupPreview is false but includeMarkupInput is true
				// if includeMarkupPreview is true, then we should include the webview match result other than this
				return !options.includeMarkupPreview && options.includeMarkupInput;
			}
		}
		);
	}

	replaceOne(cell: ICellViewModel, range: Range, text: string): Promise<void> {
		const viewCell = cell as CellViewModel;
		this._lastNotebookEditResource.push(viewCell.uri);
		return viewCell.resolveTextModel().then(() => {
		consoleObservableLogger.debug(`>>> Entering replaceOne(cell=${cell},range=${range},text=${text})`);
			this._bulkEditService.apply(
				[new ResourceTextEdit(cell.uri, { range, text })],
				{ quotableLabel: 'Notebook Replace' }
			);
		});
	}

	async replaceAll(matches: CellFindMatchWithIndex[], texts: string[]): Promise<void> {
		if (!matches.length) {
			consoleObservableLogger.debug(`>>> Entering replaceAll(matches=${matches},texts=${texts})`);
			consoleObservableLogger.debug(`<<< Exiting replaceAll(matches=${matches},texts=${texts})`);
			return;
		}

		const textEdits: IWorkspaceTextEdit[] = [];
		this._lastNotebookEditResource.push(matches[0].cell.uri);

		matches.forEach(match => {
			match.contentMatches.forEach((singleMatch, index) => {
				textEdits.push({
					versionId: undefined,
					textEdit: { range: (singleMatch as FindMatch).range, text: texts[index] },
					resource: match.cell.uri
				});
			});
		});

		return Promise.all(matches.map(match => {
			return match.cell.resolveTextModel();
		})).then(async () => {
			this._bulkEditService.apply({ edits: textEdits }, { quotableLabel: 'Notebook Replace All' });
			return;
		});
	}

	//#endregion

	//#region Undo/Redo

	private async _withElement(element: SingleModelEditStackElement | MultiModelEditStackElement, callback: () => Promise<void>) {
		const viewCells = this._viewCells.filter(cell => element.matchesResource(cell.uri));
		consoleObservableLogger.debug(`_withElement(element=${element},callback=${callback}): viewCells → ${viewCells}`);
		const refs = await Promise.all(viewCells.map(cell => this._textModelService.createModelReference(cell.uri)));
		consoleObservableLogger.debug(`_withElement(element=${element},callback=${callback}): refs → ${refs}`);
		await callback();
		refs.forEach(ref => ref.dispose());
	}

	async undo() {
	consoleObservableLogger.debug('>>> Entering undo()');

		const editStack = this._undoService.getElements(this.uri);
		consoleObservableLogger.debug(`undo(): editStack → ${editStack}`);
		const element = editStack.past.length ? editStack.past[editStack.past.length - 1] : undefined;

		if (element && element instanceof SingleModelEditStackElement || element instanceof MultiModelEditStackElement) {
			await this._withElement(element, async () => {
				await this._undoService.undo(this.uri);
			});

			return (element instanceof SingleModelEditStackElement) ? [element.resource] : element.resources;
		}

		await this._undoService.undo(this.uri);
		consoleObservableLogger.debug('<<< Exiting undo()');
		return [];
	}

	async redo() {
	consoleObservableLogger.debug('>>> Entering redo()');

		const editStack = this._undoService.getElements(this.uri);
		consoleObservableLogger.debug(`redo(): editStack → ${editStack}`);
		const element = editStack.future[0];

		if (element && element instanceof SingleModelEditStackElement || element instanceof MultiModelEditStackElement) {
			await this._withElement(element, async () => {
				await this._undoService.redo(this.uri);
			});

			return (element instanceof SingleModelEditStackElement) ? [element.resource] : element.resources;
		}

		await this._undoService.redo(this.uri);

		consoleObservableLogger.debug('<<< Exiting redo()');
		return [];
	}

	//#endregion

	equal(notebook: NotebookTextModel) {
		consoleObservableLogger.debug(`>>> Entering equal(notebook=${notebook})`);
		consoleObservableLogger.debug(`<<< Exiting equal(notebook=${notebook})`);
		return this._notebook === notebook;
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._localStore.clear();
		this._viewCells.forEach(cell => {
			cell.dispose();
		});

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export type CellViewModel = (CodeCellViewModel | MarkupCellViewModel) & ICellViewModel;

export function createCellViewModel(instantiationService: IInstantiationService, notebookViewModel: NotebookViewModel, cell: NotebookCellTextModel, viewContext: ViewContext) {
	consoleObservableLogger.debug(`>>> Entering createCellViewModel(instantiationService=${instantiationService},notebookViewModel=${notebookViewModel},cell=${cell},viewContext=${viewContext})`);
	if (cell.cellKind === CellKind.Code) {
		return instantiationService.createInstance(CodeCellViewModel, notebookViewModel.viewType, cell, notebookViewModel.layoutInfo, viewContext);
	} else {
		consoleObservableLogger.debug(`<<< Exiting createCellViewModel(instantiationService=${instantiationService},notebookViewModel=${notebookViewModel},cell=${cell},viewContext=${viewContext})`);
		return instantiationService.createInstance(MarkupCellViewModel, notebookViewModel.viewType, cell, notebookViewModel.layoutInfo, notebookViewModel, viewContext);
	}
}
