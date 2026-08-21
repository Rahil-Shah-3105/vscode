/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../../nls.js';
import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IStorageService } from '../../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { IThemeService, registerThemingParticipant } from '../../../../../platform/theme/common/themeService.js';
import { EditorPaneSelectionChangeReason, EditorPaneSelectionCompareResult, IEditorOpenContext, IEditorPaneScrollPosition, IEditorPaneSelection, IEditorPaneSelectionChangeEvent, IEditorPaneWithScrolling, IEditorPaneWithSelection } from '../../../../common/editor.js';
import { getDefaultNotebookCreationOptions } from '../notebookEditorWidget.js';
import { IEditorGroup } from '../../../../services/editor/common/editorGroupsService.js';
import { NotebookDiffEditorInput } from '../../common/notebookDiffEditorInput.js';
import { CancellationToken, CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { DiffElementCellViewModelBase, IDiffElementViewModelBase, SideBySideDiffElementViewModel } from './diffElementViewModel.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { CellDiffPlaceholderRenderer, CellDiffSideBySideRenderer, CellDiffSingleSideRenderer, NotebookCellTextDiffListDelegate, NotebookDocumentMetadataDiffRenderer, NotebookTextDiffList } from './notebookDiffList.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { diffDiagonalFill, editorBackground, focusBorder, foreground } from '../../../../../platform/theme/common/colorRegistry.js';
import { INotebookEditorWorkerService } from '../../common/services/notebookWorkerService.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IEditorOptions as ICodeEditorOptions } from '../../../../../editor/common/config/editorOptions.js';
import { FontInfo } from '../../../../../editor/common/config/fontInfo.js';
import { createBareFontInfoFromRawSettings } from '../../../../../editor/common/config/fontInfoFromSettings.js';
import { PixelRatio } from '../../../../../base/browser/pixelRatio.js';
import { CellEditState, ICellOutputViewModel, IDisplayOutputLayoutUpdateRequest, IGenericCellViewModel, IInsetRenderOutput, INotebookEditorCreationOptions, INotebookEditorOptions } from '../notebookBrowser.js';
import { DiffSide, DIFF_CELL_MARGIN, IDiffCellInfo, INotebookTextDiffEditor, INotebookDiffViewModel } from './notebookDiffEditorBrowser.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { DisposableStore, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { EditorPane } from '../../../../browser/parts/editor/editorPane.js';
import { CellUri, INotebookDiffEditorModel, NOTEBOOK_DIFF_EDITOR_ID, NotebookSetting } from '../../common/notebookCommon.js';
import { URI } from '../../../../../base/common/uri.js';
import { SequencerByKey } from '../../../../../base/common/async.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { IMouseWheelEvent, StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { DiffNestedCellViewModel } from './diffNestedCellViewModel.js';
import { BackLayerWebView, INotebookDelegateForWebview } from '../view/renderers/backLayerWebView.js';
import { NotebookDiffEditorEventDispatcher, NotebookDiffLayoutChangedEvent } from './eventDispatcher.js';
import { FontMeasurements } from '../../../../../editor/browser/config/fontMeasurements.js';
import { NotebookOptions } from '../notebookOptions.js';
import { NotebookLayoutInfo } from '../notebookViewEvents.js';
import { IEditorOptions } from '../../../../../platform/editor/common/editor.js';
import { cellIndexesToRanges, cellRangesToIndexes } from '../../common/notebookRange.js';
import { NotebookDiffOverviewRuler } from './notebookDiffOverviewRuler.js';
import { registerZIndex, ZIndex } from '../../../../../platform/layout/browser/zIndexRegistry.js';
import { NotebookDiffViewModel } from './notebookDiffViewModel.js';
import { INotebookService } from '../../common/notebookService.js';
import { DiffEditorHeightCalculatorService, IDiffEditorHeightCalculatorService } from './editorHeightCalculator.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { NotebookInlineDiffWidget } from './inlineDiff/notebookInlineDiffWidget.js';
import { IObservable, observableValue } from '../../../../../base/common/observable.js';

const $ = DOM.$;

class NotebookDiffEditorSelection implements IEditorPaneSelection {

	constructor(
		private readonly selections: number[]
	) { }

	compare(other: IEditorPaneSelection): EditorPaneSelectionCompareResult {
		if (!(other instanceof NotebookDiffEditorSelection)) {
			consoleObservableLogger.debug(`>>> Entering compare(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting compare(other=${other})`);
			return EditorPaneSelectionCompareResult.DIFFERENT;
		}

		if (this.selections.length !== other.selections.length) {
			return EditorPaneSelectionCompareResult.DIFFERENT;
		}

		for (let i = 0; i < this.selections.length; i++) {
			if (this.selections[i] !== other.selections[i]) {
				return EditorPaneSelectionCompareResult.DIFFERENT;
			}
		}

		return EditorPaneSelectionCompareResult.IDENTICAL;
	}

	restore(options: IEditorOptions): INotebookEditorOptions {
		consoleObservableLogger.debug(`>>> Entering restore(options=${options})`);
		const notebookOptions: INotebookEditorOptions = {
			cellSelections: cellIndexesToRanges(this.selections)
		};

		Object.assign(notebookOptions, options);
		consoleObservableLogger.debug(`<<< Exiting restore(options=${options})`);
		return notebookOptions;
	}
}

export class NotebookTextDiffEditor extends EditorPane implements INotebookTextDiffEditor, INotebookDelegateForWebview, IEditorPaneWithSelection, IEditorPaneWithScrolling {
	public static readonly ENTIRE_DIFF_OVERVIEW_WIDTH = 30;
	creationOptions: INotebookEditorCreationOptions = getDefaultNotebookCreationOptions();
	static readonly ID: string = NOTEBOOK_DIFF_EDITOR_ID;

	private _rootElement!: HTMLElement;
	private _listViewContainer!: HTMLElement;
	private _overflowContainer!: HTMLElement;
	private _overviewRulerContainer!: HTMLElement;
	private _overviewRuler!: NotebookDiffOverviewRuler;
	private _dimension: DOM.Dimension | undefined = undefined;
	private notebookDiffViewModel?: INotebookDiffViewModel;
	private _list!: NotebookTextDiffList;
	private _modifiedWebview: BackLayerWebView<IDiffCellInfo> | null = null;
	private _originalWebview: BackLayerWebView<IDiffCellInfo> | null = null;
	private _webviewTransparentCover: HTMLElement | null = null;
	private _fontInfo: FontInfo | undefined;
	private _inlineView = false;
	private _lastLayoutProperties: { dimension: DOM.Dimension; position: DOM.IDomPosition } | undefined;

	private readonly _onMouseUp = this._register(new Emitter<{ readonly event: MouseEvent; readonly target: IDiffElementViewModelBase }>());
	public readonly onMouseUp = this._onMouseUp.event;
	private readonly _onDidScroll = this._register(new Emitter<void>());
	readonly onDidScroll: Event<void> = this._onDidScroll.event;
	readonly onDidChangeScroll: Event<void> = this._onDidScroll.event;
	private _eventDispatcher: NotebookDiffEditorEventDispatcher | undefined;
	protected _scopeContextKeyService!: IContextKeyService;
	private _model: INotebookDiffEditorModel | null = null;
	private readonly diffEditorCalcuator: IDiffEditorHeightCalculatorService;
	private readonly _modifiedResourceDisposableStore = this._register(new DisposableStore());
	private inlineDiffWidget: NotebookInlineDiffWidget | undefined;

	get textModel() {
		consoleObservableLogger.debug('>>> Entering textModel()');
		consoleObservableLogger.debug('<<< Exiting textModel()');
		return this._model?.modified.notebook;
	}

	get inlineNotebookEditor() {
		consoleObservableLogger.debug('>>> Entering inlineNotebookEditor()');
		if (this._inlineView) {
		consoleObservableLogger.debug('<<< Exiting inlineNotebookEditor()');
			return this.inlineDiffWidget?.editorWidget;
		}
		return undefined;
	}

	private _revealFirst: boolean;
	private readonly _insetModifyQueueByOutputId = new SequencerByKey<string>();

	protected _onDidDynamicOutputRendered = this._register(new Emitter<{ cell: IGenericCellViewModel; output: ICellOutputViewModel }>());
	onDidDynamicOutputRendered = this._onDidDynamicOutputRendered.event;

	private readonly _notebookOptions: NotebookOptions;

	get notebookOptions() {
		consoleObservableLogger.debug('>>> Entering notebookOptions()');
		consoleObservableLogger.debug('<<< Exiting notebookOptions()');
		return this._notebookOptions;
	}

	private readonly _localStore = this._register(new DisposableStore());

	private _layoutCancellationTokenSource?: CancellationTokenSource;

	private readonly _onDidChangeSelection = this._register(new Emitter<IEditorPaneSelectionChangeEvent>());
	readonly onDidChangeSelection = this._onDidChangeSelection.event;

	private _isDisposed: boolean = false;

	get isDisposed() {
		consoleObservableLogger.debug('>>> Entering isDisposed()');
		consoleObservableLogger.debug('<<< Exiting isDisposed()');
		return this._isDisposed;
	}
	private readonly _currentChangedIndex = observableValue(this, -1);
	readonly currentChangedIndex: IObservable<number> = this._currentChangedIndex;

	constructor(
		group: IEditorGroup,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IThemeService themeService: IThemeService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@INotebookEditorWorkerService private readonly notebookEditorWorkerService: INotebookEditorWorkerService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IStorageService storageService: IStorageService,
		@INotebookService private readonly notebookService: INotebookService,
		@IEditorService private readonly editorService: IEditorService,
	) {
		super(NotebookTextDiffEditor.ID, group, telemetryService, themeService, storageService);
		consoleObservableLogger.debug(`>>> Entering constructor(group=${group},instantiationService=${instantiationService},themeService=${themeService},contextKeyService=${contextKeyService},notebookEditorWorkerService=${notebookEditorWorkerService},configurationService=${configurationService},telemetryService=${telemetryService},storageService=${storageService},notebookService=${notebookService},editorService=${editorService})`);
		this.diffEditorCalcuator = this.instantiationService.createInstance(DiffEditorHeightCalculatorService, this.fontInfo.lineHeight);
		this._notebookOptions = instantiationService.createInstance(NotebookOptions, this.window, false, undefined);
		this._register(this._notebookOptions);
		this._revealFirst = true;
		consoleObservableLogger.debug(`constructor(group=${group},instantiationService=${instantiationService},themeService=${themeService},contextKeyService=${contextKeyService},notebookEditorWorkerService=${notebookEditorWorkerService},configurationService=${configurationService},telemetryService=${telemetryService},storageService=${storageService},notebookService=${notebookService},editorService=${editorService}): this._revealFirst → ${this._revealFirst}`);
	}

	private get fontInfo() {
		consoleObservableLogger.debug('>>> Entering fontInfo()');
		if (!this._fontInfo) {
			this._fontInfo = this.createFontInfo();
		}

		consoleObservableLogger.debug('<<< Exiting fontInfo()');
		return this._fontInfo;
	}

	private createFontInfo() {
		consoleObservableLogger.debug('>>> Entering createFontInfo()');
		const editorOptions = this.configurationService.getValue<ICodeEditorOptions>('editor');
		consoleObservableLogger.debug(`createFontInfo(): editorOptions → ${editorOptions}`);
		return FontMeasurements.readFontInfo(this.window, createBareFontInfoFromRawSettings(editorOptions, PixelRatio.getInstance(this.window).value));
	}

	private isOverviewRulerEnabled(): boolean {
		consoleObservableLogger.debug('>>> Entering isOverviewRulerEnabled()');
		consoleObservableLogger.debug('<<< Exiting isOverviewRulerEnabled()');
		return this.configurationService.getValue(NotebookSetting.diffOverviewRuler) ?? false;
	}

	getSelection(): IEditorPaneSelection | undefined {
		consoleObservableLogger.debug('>>> Entering getSelection()');
		const selections = this._list.getFocus();
		consoleObservableLogger.debug(`getSelection(): selections → ${selections}`);
		return new NotebookDiffEditorSelection(selections);
	}

	toggleNotebookCellSelection(cell: IGenericCellViewModel) {
		consoleObservableLogger.debug(`>>> Entering toggleNotebookCellSelection(cell=${cell})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting toggleNotebookCellSelection(cell=${cell})`);
	}

	updatePerformanceMetadata(cellId: string, executionId: string, duration: number, rendererId: string): void {
		consoleObservableLogger.debug(`>>> Entering updatePerformanceMetadata(cellId=${cellId},executionId=${executionId},duration=${duration},rendererId=${rendererId})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting updatePerformanceMetadata(cellId=${cellId},executionId=${executionId},duration=${duration},rendererId=${rendererId})`);
	}

	async focusNotebookCell(cell: IGenericCellViewModel, focus: 'output' | 'editor' | 'container'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusNotebookCell(cell=${cell},focus=${focus})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting focusNotebookCell(cell=${cell},focus=${focus})`);
	}

	async focusNextNotebookCell(cell: IGenericCellViewModel, focus: 'output' | 'editor' | 'container'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusNextNotebookCell(cell=${cell},focus=${focus})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting focusNextNotebookCell(cell=${cell},focus=${focus})`);
	}

	didFocusOutputInputChange(inputFocused: boolean): void {
		consoleObservableLogger.debug(`>>> Entering didFocusOutputInputChange(inputFocused=${inputFocused})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting didFocusOutputInputChange(inputFocused=${inputFocused})`);
	}

	getScrollTop() {
		consoleObservableLogger.debug('>>> Entering getScrollTop()');
		consoleObservableLogger.debug('<<< Exiting getScrollTop()');
		return this._list?.scrollTop ?? 0;
	}

	getScrollHeight() {
		consoleObservableLogger.debug('>>> Entering getScrollHeight()');
		consoleObservableLogger.debug('<<< Exiting getScrollHeight()');
		return this._list?.scrollHeight ?? 0;
	}

	getScrollPosition(): IEditorPaneScrollPosition {
		consoleObservableLogger.debug('>>> Entering getScrollPosition()');
		consoleObservableLogger.debug('<<< Exiting getScrollPosition()');
		return {
			scrollTop: this.getScrollTop(),
			scrollLeft: this._list?.scrollLeft ?? 0
		};
	}

	setScrollPosition(scrollPosition: IEditorPaneScrollPosition): void {
		if (!this._list) {
			consoleObservableLogger.debug(`>>> Entering setScrollPosition(scrollPosition=${scrollPosition})`);
			consoleObservableLogger.debug(`<<< Exiting setScrollPosition(scrollPosition=${scrollPosition})`);
			return;
		}

		this._list.scrollTop = scrollPosition.scrollTop;
		if (scrollPosition.scrollLeft !== undefined) {
			this._list.scrollLeft = scrollPosition.scrollLeft;
		}
	}

	delegateVerticalScrollbarPointerDown(browserEvent: PointerEvent) {
		consoleObservableLogger.debug(`>>> Entering delegateVerticalScrollbarPointerDown(browserEvent=${browserEvent})`);
		this._list?.delegateVerticalScrollbarPointerDown(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting delegateVerticalScrollbarPointerDown(browserEvent=${browserEvent})`);
	}

	updateOutputHeight(cellInfo: IDiffCellInfo, output: ICellOutputViewModel, outputHeight: number, isInit: boolean): void {
		const diffElement = cellInfo.diffElement;
		const cell = this.getCellByInfo(cellInfo);
		consoleObservableLogger.debug(`updateOutputHeight(cellInfo=${cellInfo},output=${output},outputHeight=${outputHeight},isInit=${isInit}): cell → ${cell}`);
		const outputIndex = cell.outputsViewModels.indexOf(output);
		consoleObservableLogger.debug(`updateOutputHeight(cellInfo=${cellInfo},output=${output},outputHeight=${outputHeight},isInit=${isInit}): outputIndex → ${outputIndex}`);

		if (diffElement instanceof SideBySideDiffElementViewModel) {
			consoleObservableLogger.debug(`>>> Entering updateOutputHeight(cellInfo=${cellInfo},output=${output},outputHeight=${outputHeight},isInit=${isInit})`);
			const info = CellUri.parse(cellInfo.cellUri);
			if (!info) {
				consoleObservableLogger.debug(`updateOutputHeight(cellInfo=${cellInfo},output=${output},outputHeight=${outputHeight},isInit=${isInit}): info → ${info}`);
				return;
			}

			consoleObservableLogger.debug(`<<< Exiting updateOutputHeight(cellInfo=${cellInfo},output=${output},outputHeight=${outputHeight},isInit=${isInit})`);
			diffElement.updateOutputHeight(info.notebook.toString() === this._model?.original.resource.toString() ? DiffSide.Original : DiffSide.Modified, outputIndex, outputHeight);
		} else {
			diffElement.updateOutputHeight(diffElement.type === 'insert' ? DiffSide.Modified : DiffSide.Original, outputIndex, outputHeight);
		}

		if (isInit) {
			this._onDidDynamicOutputRendered.fire({ cell, output });
		}
	}

	setMarkupCellEditState(cellId: string, editState: CellEditState): void {
		consoleObservableLogger.debug(`>>> Entering setMarkupCellEditState(cellId=${cellId},editState=${editState})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting setMarkupCellEditState(cellId=${cellId},editState=${editState})`);
	}
	didStartDragMarkupCell(cellId: string, event: { dragOffsetY: number }): void {
		consoleObservableLogger.debug(`>>> Entering didStartDragMarkupCell(cellId=${cellId},event=${event})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting didStartDragMarkupCell(cellId=${cellId},event=${event})`);
	}
	didDragMarkupCell(cellId: string, event: { dragOffsetY: number }): void {
		consoleObservableLogger.debug(`>>> Entering didDragMarkupCell(cellId=${cellId},event=${event})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting didDragMarkupCell(cellId=${cellId},event=${event})`);
	}
	didEndDragMarkupCell(cellId: string): void {
		consoleObservableLogger.debug(`>>> Entering didEndDragMarkupCell(cellId=${cellId})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting didEndDragMarkupCell(cellId=${cellId})`);
	}
	didDropMarkupCell(cellId: string) {
		consoleObservableLogger.debug(`>>> Entering didDropMarkupCell(cellId=${cellId})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting didDropMarkupCell(cellId=${cellId})`);
	}
	didResizeOutput(cellId: string): void {
		consoleObservableLogger.debug(`>>> Entering didResizeOutput(cellId=${cellId})`);
		// throw new Error('Method not implemented.');
		consoleObservableLogger.debug(`<<< Exiting didResizeOutput(cellId=${cellId})`);
	}

	async toggleInlineView(): Promise<void> {
		this._layoutCancellationTokenSource?.dispose();

		this._inlineView = !this._inlineView;

		consoleObservableLogger.debug(`toggleInlineView(): this._inlineView → ${this._inlineView}`);
		consoleObservableLogger.debug('>>> Entering toggleInlineView()');
		if (!this._lastLayoutProperties) {
			return;
		}

		if (this._inlineView) {
			this.layout(this._lastLayoutProperties?.dimension, this._lastLayoutProperties?.position);
			this.inlineDiffWidget?.show(this.input as NotebookDiffEditorInput, this._model?.modified.notebook, this._model?.original.notebook, this._options as INotebookEditorOptions | undefined);
		} else {
			this.layout(this._lastLayoutProperties?.dimension, this._lastLayoutProperties?.position);
			this.inlineDiffWidget?.hide();
		}

		this._layoutCancellationTokenSource = new CancellationTokenSource();
		this.updateLayout(this._layoutCancellationTokenSource.token);
	}

	protected createEditor(parent: HTMLElement): void {
		this._rootElement = DOM.append(parent, DOM.$('.notebook-text-diff-editor'));
		this._overflowContainer = document.createElement('div');
		this._overflowContainer.classList.add('notebook-overflow-widget-container', 'monaco-editor');
		DOM.append(parent, this._overflowContainer);

		const renderers = [
			this.instantiationService.createInstance(CellDiffSingleSideRenderer, this),
			this.instantiationService.createInstance(CellDiffSideBySideRenderer, this),
			this.instantiationService.createInstance(CellDiffPlaceholderRenderer, this),
			this.instantiationService.createInstance(NotebookDocumentMetadataDiffRenderer, this),
		];

		this._listViewContainer = DOM.append(this._rootElement, DOM.$('.notebook-diff-list-view'));

		this._list = this.instantiationService.createInstance(
			NotebookTextDiffList,
			'NotebookTextDiff',
			this._listViewContainer,
			this.instantiationService.createInstance(NotebookCellTextDiffListDelegate, this.window),
			renderers,
			this.contextKeyService,
			{
				setRowLineHeight: false,
				setRowHeight: false,
				supportDynamicHeights: true,
				horizontalScrolling: false,
				keyboardSupport: false,
				mouseSupport: true,
				multipleSelectionSupport: false,
				typeNavigationEnabled: true,
				paddingBottom: 0,
				// transformOptimization: (isMacintosh && isNative) || getTitleBarStyle(this.configurationService, this.environmentService) === 'native',
				styleController: (_suffix: string) => { return this._list; },
				overrideStyles: {
					listBackground: editorBackground,
					listActiveSelectionBackground: editorBackground,
					listActiveSelectionForeground: foreground,
					listFocusAndSelectionBackground: editorBackground,
					listFocusAndSelectionForeground: foreground,
					listFocusBackground: editorBackground,
					listFocusForeground: foreground,
					listHoverForeground: foreground,
					listHoverBackground: editorBackground,
					listHoverOutline: focusBorder,
					listFocusOutline: focusBorder,
					listInactiveSelectionBackground: editorBackground,
					listInactiveSelectionForeground: foreground,
					listInactiveFocusBackground: editorBackground,
					listInactiveFocusOutline: editorBackground,
				},
				accessibilityProvider: {
					getAriaLabel() { return null; },
					getWidgetAriaLabel() {
						consoleObservableLogger.debug(`>>> Entering createEditor(parent=${parent})`);
						consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
						consoleObservableLogger.debug(`<<< Exiting createEditor(parent=${parent})`);
						return nls.localize('notebookTreeAriaLabel', "Notebook Text Diff");
					}
				},
				// focusNextPreviousDelegate: {
				// 	onFocusNext: (applyFocusNext: () => void) => this._updateForCursorNavigationMode(applyFocusNext),
				// 	onFocusPrevious: (applyFocusPrevious: () => void) => this._updateForCursorNavigationMode(applyFocusPrevious),
				// }
			}
		);

		this.inlineDiffWidget = this._register(this.instantiationService.createInstance(NotebookInlineDiffWidget, this._rootElement, this.group.id, this.window, this.notebookOptions, this._dimension));

		this._register(this._list);
		this._register(this._list.onMouseUp(e => {
			if (e.element) {
				if (typeof e.index === 'number') {
					this._list.setFocus([e.index]);
				}
				this._onMouseUp.fire({ event: e.browserEvent, target: e.element });
			}
		}));

		this._register(this._list.onDidScroll(() => {
			this._onDidScroll.fire();
		}));

		this._register(this._list.onDidChangeFocus(() => this._onDidChangeSelection.fire({ reason: EditorPaneSelectionChangeReason.USER })));

		this._overviewRulerContainer = document.createElement('div');
		this._overviewRulerContainer.classList.add('notebook-overview-ruler-container');
		this._rootElement.appendChild(this._overviewRulerContainer);
		this._registerOverviewRuler();

		// transparent cover
		this._webviewTransparentCover = DOM.append(this._list.rowsContainer, $('.webview-cover'));
		this._webviewTransparentCover.style.display = 'none';

		this._register(DOM.addStandardDisposableGenericMouseDownListener(this._overflowContainer, (e: StandardMouseEvent) => {
			if (e.target.classList.contains('slider') && this._webviewTransparentCover) {
				this._webviewTransparentCover.style.display = 'block';
			}
		}));

		this._register(DOM.addStandardDisposableGenericMouseUpListener(this._overflowContainer, () => {
			if (this._webviewTransparentCover) {
				// no matter when
				this._webviewTransparentCover.style.display = 'none';
			}
		}));

		this._register(this._list.onDidScroll(e => {
			this._webviewTransparentCover!.style.top = `${e.scrollTop}px`;
		}));
	}

	private _registerOverviewRuler() {
		consoleObservableLogger.debug('>>> Entering _registerOverviewRuler()');
		this._overviewRuler = this._register(this.instantiationService.createInstance(NotebookDiffOverviewRuler, this, NotebookTextDiffEditor.ENTIRE_DIFF_OVERVIEW_WIDTH, this._overviewRulerContainer));
		consoleObservableLogger.debug('<<< Exiting _registerOverviewRuler()');
	}

	private _updateOutputsOffsetsInWebview(scrollTop: number, scrollHeight: number, activeWebview: BackLayerWebView<IDiffCellInfo>, getActiveNestedCell: (diffElement: DiffElementCellViewModelBase) => DiffNestedCellViewModel | undefined, diffSide: DiffSide) {
		activeWebview.element.style.height = `${scrollHeight}px`;

		if (activeWebview.insetMapping) {
			const updateItems: IDisplayOutputLayoutUpdateRequest[] = [];
			const removedItems: ICellOutputViewModel[] = [];
			activeWebview.insetMapping.forEach((value, key) => {
				const cell = getActiveNestedCell(value.cellInfo.diffElement);
				if (!cell) {
					return;
				}

				const viewIndex = this._list.indexOf(value.cellInfo.diffElement);

				if (viewIndex === undefined) {
					return;
				}

				if (cell.outputsViewModels.indexOf(key) < 0) {
					// output is already gone
					removedItems.push(key);
				} else {
					const cellTop = this._list.getCellViewScrollTop(value.cellInfo.diffElement);
					const outputIndex = cell.outputsViewModels.indexOf(key);
					const outputOffset = value.cellInfo.diffElement.getOutputOffsetInCell(diffSide, outputIndex);
					updateItems.push({
						cell,
						output: key,
						cellTop: cellTop,
						outputOffset: outputOffset,
						forceDisplay: false
					});
				}

			});

			activeWebview.removeInsets(removedItems);

			if (updateItems.length) {
				activeWebview.updateScrollTops(updateItems, []);
			}
		}
	}

	override async setInput(input: NotebookDiffEditorInput, options: INotebookEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken): Promise<void> {
		this.inlineDiffWidget?.hide();

		await super.setInput(input, options, context, token);

		const model = await input.resolve();
		if (this._model !== model) {
			this._detachModel();
			this._attachModel(model);
		}

		this._model = model;
		if (this._model === null) {
			return;
		}

		if (this._inlineView) {
			this._listViewContainer.style.display = 'none';
			this.inlineDiffWidget?.show(input, model.modified.notebook, model.original.notebook, options);
		} else {
			this._listViewContainer.style.display = 'block';
			this.inlineDiffWidget?.hide();
		}

		this._revealFirst = true;

		this._modifiedResourceDisposableStore.clear();

		this._layoutCancellationTokenSource = new CancellationTokenSource();

		this._modifiedResourceDisposableStore.add(Event.any(this._model.original.notebook.onDidChangeContent, this._model.modified.notebook.onDidChangeContent)(e => {
			// If the user has made changes to the notebook whilst in the diff editor,
			// then do not re-compute the diff of the notebook,
			// As change will result in re-computing diff and re-building entire diff view.
			if (this._model !== null && this.editorService.activeEditor !== input) {
				this._layoutCancellationTokenSource?.dispose();
				this._layoutCancellationTokenSource = new CancellationTokenSource();
				this.updateLayout(this._layoutCancellationTokenSource.token);
			}
		}));

		await this._createOriginalWebview(generateUuid(), this._model.original.viewType, this._model.original.resource);
		if (this._originalWebview) {
			this._modifiedResourceDisposableStore.add(this._originalWebview);
		}
		await this._createModifiedWebview(generateUuid(), this._model.modified.viewType, this._model.modified.resource);
		if (this._modifiedWebview) {
			this._modifiedResourceDisposableStore.add(this._modifiedWebview);
		}

		await this.updateLayout(this._layoutCancellationTokenSource.token, options?.cellSelections ? cellRangesToIndexes(options.cellSelections) : undefined);
	}

	override setVisible(visible: boolean): void {
		super.setVisible(visible);
		if (!visible) {
			consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
			this.inlineDiffWidget?.hide();
			consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
		}
	}

	private _detachModel() {
		consoleObservableLogger.debug('>>> Entering _detachModel()');
		this._localStore.clear();
		this._originalWebview?.dispose();
		this._originalWebview?.element.remove();
		this._originalWebview = null;
		this._modifiedWebview?.dispose();
		consoleObservableLogger.debug(`_detachModel(): this._originalWebview → ${this._originalWebview}`);
		this._modifiedWebview?.element.remove();
		this._modifiedWebview = null;

		consoleObservableLogger.debug(`_detachModel(): this._modifiedWebview → ${this._modifiedWebview}`);
		this.notebookDiffViewModel?.dispose();
		this.notebookDiffViewModel = undefined;

		consoleObservableLogger.debug(`_detachModel(): this.notebookDiffViewModel → ${this.notebookDiffViewModel}`);
		this._modifiedResourceDisposableStore.clear();
		consoleObservableLogger.debug('<<< Exiting _detachModel()');
		this._list.clear();

	}
	private _attachModel(model: INotebookDiffEditorModel) {
		consoleObservableLogger.debug(`>>> Entering _attachModel(model=${model})`);
		this._model = model;
		this._eventDispatcher = new NotebookDiffEditorEventDispatcher();
		const updateInsets = () => {
			consoleObservableLogger.debug('>>> Entering updateInsets()');
			DOM.scheduleAtNextAnimationFrame(this.window, () => {
				if (this._isDisposed) {
				consoleObservableLogger.debug(`_attachModel(model=${model}): this._model → ${this._model}`);
					return;
				}

				if (this._modifiedWebview) {
					this._updateOutputsOffsetsInWebview(this._list.scrollTop, this._list.scrollHeight, this._modifiedWebview, (diffElement: DiffElementCellViewModelBase) => {
						return diffElement.modified;
					}, DiffSide.Modified);
				}

				if (this._originalWebview) {
					this._updateOutputsOffsetsInWebview(this._list.scrollTop, this._list.scrollHeight, this._originalWebview, (diffElement: DiffElementCellViewModelBase) => {
					consoleObservableLogger.debug('<<< Exiting updateInsets()');
						return diffElement.original;
					}, DiffSide.Original);
				}
			});
		};

		this._localStore.add(this._list.onDidChangeContentHeight(() => {
			updateInsets();
		}));

		this._localStore.add(this._list.onDidChangeFocus((e) => {
			if (e.indexes.length && this.notebookDiffViewModel && e.indexes[0] < this.notebookDiffViewModel.items.length) {
				const selectedItem = this.notebookDiffViewModel.items[e.indexes[0]];
				const changedItems = this.notebookDiffViewModel.items.filter(item => item.type !== 'unchanged' && item.type !== 'unchangedMetadata' && item.type !== 'placeholder');
				consoleObservableLogger.debug(`_attachModel(model=${model}): changedItems → ${changedItems}`);
				if (selectedItem && selectedItem?.type !== 'placeholder' && selectedItem?.type !== 'unchanged' && selectedItem?.type !== 'unchangedMetadata') {
					return this._currentChangedIndex.set(changedItems.indexOf(selectedItem), undefined);
				}
			}
			return this._currentChangedIndex.set(-1, undefined);
		}));

		this._localStore.add(this._eventDispatcher.onDidChangeCellLayout(() => {
			updateInsets();
		}));

		const vm = this.notebookDiffViewModel = this._register(new NotebookDiffViewModel(this._model, this.notebookEditorWorkerService, this.configurationService, this._eventDispatcher!, this.notebookService, this.diffEditorCalcuator, this.fontInfo, undefined));
		consoleObservableLogger.debug(`_attachModel(model=${model}): vm → ${vm}`);
		this._localStore.add(this.notebookDiffViewModel.onDidChangeItems(e => {
			this._originalWebview?.removeInsets([...this._originalWebview?.insetMapping.keys()]);
			this._modifiedWebview?.removeInsets([...this._modifiedWebview?.insetMapping.keys()]);

			if (this._revealFirst && typeof e.firstChangeIndex === 'number' && e.firstChangeIndex > -1 && e.firstChangeIndex < this._list.length) {
				this._revealFirst = false;
				this._list.setFocus([e.firstChangeIndex]);
				consoleObservableLogger.debug(`_attachModel(model=${model}): this._revealFirst → ${this._revealFirst}`);
				this._list.reveal(e.firstChangeIndex, 0.3);
			}

			this._list.splice(e.start, e.deleteCount, e.elements);

			if (this.isOverviewRulerEnabled()) {
				this._overviewRuler.updateViewModels(vm.items, this._eventDispatcher);
				consoleObservableLogger.debug(`<<< Exiting _attachModel(model=${model})`);
			}
		}));
	}

	private async _createModifiedWebview(id: string, viewType: string, resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _createModifiedWebview(id=${id},viewType=${viewType},resource=${resource})`);
		this._modifiedWebview?.dispose();

		this._modifiedWebview = this.instantiationService.createInstance(BackLayerWebView, this, id, viewType, resource, {
			...this._notebookOptions.computeDiffWebviewOptions(),
			fontFamily: this._generateFontFamily()
		}, undefined) as BackLayerWebView<IDiffCellInfo>;
		// attach the webview container to the DOM tree first
		this._list.rowsContainer.insertAdjacentElement('afterbegin', this._modifiedWebview.element);
		this._modifiedWebview.createWebview(this.window);
		this._modifiedWebview.element.style.width = `calc(50% - 16px)`;
		this._modifiedWebview.element.style.left = `calc(50%)`;
		consoleObservableLogger.debug(`<<< Exiting _createModifiedWebview(id=${id},viewType=${viewType},resource=${resource})`);
	}
	_generateFontFamily(): string {
		consoleObservableLogger.debug('>>> Entering _generateFontFamily()');
		consoleObservableLogger.debug('<<< Exiting _generateFontFamily()');
		return this.fontInfo.fontFamily ?? `"SF Mono", Monaco, Menlo, Consolas, "Ubuntu Mono", "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace`;
	}

	private async _createOriginalWebview(id: string, viewType: string, resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _createOriginalWebview(id=${id},viewType=${viewType},resource=${resource})`);
		this._originalWebview?.dispose();

		this._originalWebview = this.instantiationService.createInstance(BackLayerWebView, this, id, viewType, resource, {
			...this._notebookOptions.computeDiffWebviewOptions(),
			fontFamily: this._generateFontFamily()
		}, undefined) as BackLayerWebView<IDiffCellInfo>;
		// attach the webview container to the DOM tree first
		this._list.rowsContainer.insertAdjacentElement('afterbegin', this._originalWebview.element);
		this._originalWebview.createWebview(this.window);
		this._originalWebview.element.style.width = `calc(50% - 16px)`;
		this._originalWebview.element.style.left = `16px`;
		consoleObservableLogger.debug(`<<< Exiting _createOriginalWebview(id=${id},viewType=${viewType},resource=${resource})`);
	}

	override setOptions(options: INotebookEditorOptions | undefined): void {
		const selections = options?.cellSelections ? cellRangesToIndexes(options.cellSelections) : undefined;
		consoleObservableLogger.debug(`setOptions(options=${options}): selections → ${selections}`);
		if (selections) {
			consoleObservableLogger.debug(`>>> Entering setOptions(options=${options})`);
			this._list.setFocus(selections);
			consoleObservableLogger.debug(`<<< Exiting setOptions(options=${options})`);
		}
	}

	async updateLayout(token: CancellationToken, selections?: number[]) {
		if (!this._model || !this.notebookDiffViewModel) {
			return;
		}

		await this.notebookDiffViewModel.computeDiff(token);
		if (token.isCancellationRequested) {
			// after await the editor might be disposed.
			return;
		}

		if (selections) {
			this._list.setFocus(selections);
		}
	}

	scheduleOutputHeightAck(cellInfo: IDiffCellInfo, outputId: string, height: number) {
		consoleObservableLogger.debug(`>>> Entering scheduleOutputHeightAck(cellInfo=${cellInfo},outputId=${outputId},height=${height})`);
		const diffElement = cellInfo.diffElement;
		// const activeWebview = diffSide === DiffSide.Modified ? this._modifiedWebview : this._originalWebview;
		let diffSide = DiffSide.Original;
		consoleObservableLogger.debug(`scheduleOutputHeightAck(cellInfo=${cellInfo},outputId=${outputId},height=${height}): diffSide → ${diffSide}`);

		if (diffElement instanceof SideBySideDiffElementViewModel) {
			const info = CellUri.parse(cellInfo.cellUri);
			consoleObservableLogger.debug(`scheduleOutputHeightAck(cellInfo=${cellInfo},outputId=${outputId},height=${height}): info → ${info}`);
			if (!info) {
				return;
			}

			diffSide = info.notebook.toString() === this._model?.original.resource.toString() ? DiffSide.Original : DiffSide.Modified;
		} else {
			diffSide = diffElement.type === 'insert' ? DiffSide.Modified : DiffSide.Original;
		}

		const webview = diffSide === DiffSide.Modified ? this._modifiedWebview : this._originalWebview;

		DOM.scheduleAtNextAnimationFrame(this.window, () => {
			webview?.ackHeight([{ cellId: cellInfo.cellId, outputId, height }]);
		}, 10);
		consoleObservableLogger.debug(`<<< Exiting scheduleOutputHeightAck(cellInfo=${cellInfo},outputId=${outputId},height=${height})`);
	}

	private pendingLayouts = new WeakMap<IDiffElementViewModelBase, IDisposable>();


	layoutNotebookCell(cell: IDiffElementViewModelBase, height: number) {
		consoleObservableLogger.debug(`>>> Entering layoutNotebookCell(cell=${cell},height=${height})`);
		const relayout = (cell: IDiffElementViewModelBase, height: number) => {
			consoleObservableLogger.debug(`>>> Entering relayout(cell=${cell},height=${height})`);
			this._list.updateElementHeight2(cell, height);
			consoleObservableLogger.debug(`<<< Exiting relayout(cell=${cell},height=${height})`);
		};

		let disposable = this.pendingLayouts.get(cell);
		consoleObservableLogger.debug(`layoutNotebookCell(cell=${cell},height=${height}): disposable → ${disposable}`);
		if (disposable) {
			this._localStore.delete(disposable);
		}

		let r: () => void;
		const layoutDisposable = DOM.scheduleAtNextAnimationFrame(this.window, () => {
			this.pendingLayouts.delete(cell);

			relayout(cell, height);
			r();
		});
		disposable = toDisposable(() => {
			consoleObservableLogger.debug(`layoutNotebookCell(cell=${cell},height=${height}): layoutDisposable → ${layoutDisposable}`);
			layoutDisposable.dispose();
			r();
		});
		this._localStore.add(disposable);

		this.pendingLayouts.set(cell, disposable);

		consoleObservableLogger.debug(`<<< Exiting layoutNotebookCell(cell=${cell},height=${height})`);
		return new Promise<void>(resolve => { r = resolve; });
	}

	setScrollTop(scrollTop: number): void {
		consoleObservableLogger.debug(`>>> Entering setScrollTop(scrollTop=${scrollTop})`);
		this._list.scrollTop = scrollTop;
		consoleObservableLogger.debug(`<<< Exiting setScrollTop(scrollTop=${scrollTop})`);
	}

	triggerScroll(event: IMouseWheelEvent) {
		consoleObservableLogger.debug(`>>> Entering triggerScroll(event=${event})`);
		this._list.triggerScrollFromMouseWheelEvent(event);
		consoleObservableLogger.debug(`<<< Exiting triggerScroll(event=${event})`);
	}

	firstChange(): void {
		if (!this.notebookDiffViewModel) {
			consoleObservableLogger.debug('>>> Entering firstChange()');
			consoleObservableLogger.debug('<<< Exiting firstChange()');
			return;
		}
		// go to the first one
		const currentViewModels = this.notebookDiffViewModel.items;
		const index = currentViewModels.findIndex(vm => vm.type !== 'unchanged' && vm.type !== 'unchangedMetadata' && vm.type !== 'placeholder');
		if (index >= 0) {
			this._list.setFocus([index]);
			this._list.reveal(index);
		}
	}

	lastChange(): void {
		if (!this.notebookDiffViewModel) {
			consoleObservableLogger.debug('>>> Entering lastChange()');
			consoleObservableLogger.debug('<<< Exiting lastChange()');
			return;
		}
		// go to the first one
		const currentViewModels = this.notebookDiffViewModel.items;
		const item = currentViewModels.slice().reverse().find(vm => vm.type !== 'unchanged' && vm.type !== 'unchangedMetadata' && vm.type !== 'placeholder');
		consoleObservableLogger.debug(`lastChange(): item → ${item}`);
		const index = item ? currentViewModels.indexOf(item) : -1;
		if (index >= 0) {
			this._list.setFocus([index]);
			this._list.reveal(index);
		}
	}

	previousChange(): void {
		if (!this.notebookDiffViewModel) {
			consoleObservableLogger.debug('>>> Entering previousChange()');
			consoleObservableLogger.debug('<<< Exiting previousChange()');
			return;
		}
		let currFocus = this._list.getFocus()[0];
		consoleObservableLogger.debug(`previousChange(): currFocus → ${currFocus}`);

		if (isNaN(currFocus) || currFocus < 0) {
			currFocus = 0;
		}

		// find the index of previous change
		let prevChangeIndex = currFocus - 1;
		const currentViewModels = this.notebookDiffViewModel.items;
		while (prevChangeIndex >= 0) {
			const vm = currentViewModels[prevChangeIndex];
			if (vm.type !== 'unchanged' && vm.type !== 'unchangedMetadata' && vm.type !== 'placeholder') {
				break;
			}

			prevChangeIndex--;
		}

		if (prevChangeIndex >= 0) {
			this._list.setFocus([prevChangeIndex]);
			this._list.reveal(prevChangeIndex);
		} else {
			// go to the last one
			const index = currentViewModels.findLastIndex(vm => vm.type !== 'unchanged' && vm.type !== 'unchangedMetadata' && vm.type !== 'placeholder');
			if (index >= 0) {
				this._list.setFocus([index]);
				this._list.reveal(index);
			}
		}
	}

	nextChange(): void {
		if (!this.notebookDiffViewModel) {
			consoleObservableLogger.debug('>>> Entering nextChange()');
			consoleObservableLogger.debug('<<< Exiting nextChange()');
			return;
		}
		let currFocus = this._list.getFocus()[0];
		consoleObservableLogger.debug(`nextChange(): currFocus → ${currFocus}`);

		if (isNaN(currFocus) || currFocus < 0) {
			currFocus = 0;
		}

		// find the index of next change
		let nextChangeIndex = currFocus + 1;
		const currentViewModels = this.notebookDiffViewModel.items;
		while (nextChangeIndex < currentViewModels.length) {
			const vm = currentViewModels[nextChangeIndex];
			if (vm.type !== 'unchanged' && vm.type !== 'unchangedMetadata' && vm.type !== 'placeholder') {
				break;
			}

			nextChangeIndex++;
		}

		if (nextChangeIndex < currentViewModels.length) {
			this._list.setFocus([nextChangeIndex]);
			this._list.reveal(nextChangeIndex);
		} else {
			// go to the first one
			const index = currentViewModels.findIndex(vm => vm.type !== 'unchanged' && vm.type !== 'unchangedMetadata' && vm.type !== 'placeholder');
			if (index >= 0) {
				this._list.setFocus([index]);
				this._list.reveal(index);
			}
		}
	}

	createOutput(cellDiffViewModel: DiffElementCellViewModelBase, cellViewModel: DiffNestedCellViewModel, output: IInsetRenderOutput, getOffset: () => number, diffSide: DiffSide): void {
		this._insetModifyQueueByOutputId.queue(output.source.model.outputId + (diffSide === DiffSide.Modified ? '-right' : 'left'), async () => {
			const activeWebview = diffSide === DiffSide.Modified ? this._modifiedWebview : this._originalWebview;
			if (!activeWebview) {
				return;
			}

			if (!activeWebview.insetMapping.has(output.source)) {
				const cellTop = this._list.getCellViewScrollTop(cellDiffViewModel);
				await activeWebview.createOutput({ diffElement: cellDiffViewModel, cellHandle: cellViewModel.handle, cellId: cellViewModel.id, cellUri: cellViewModel.uri }, output, cellTop, getOffset());
			} else {
				const cellTop = this._list.getCellViewScrollTop(cellDiffViewModel);
				const outputIndex = cellViewModel.outputsViewModels.indexOf(output.source);
				const outputOffset = cellDiffViewModel.getOutputOffsetInCell(diffSide, outputIndex);
				activeWebview.updateScrollTops([{
					cell: cellViewModel,
					output: output.source,
					cellTop,
					outputOffset,
					forceDisplay: true
				}], []);
			}
		});
	}

	updateMarkupCellHeight() {
		consoleObservableLogger.debug('>>> Entering updateMarkupCellHeight()');
		// TODO
		consoleObservableLogger.debug('<<< Exiting updateMarkupCellHeight()');
	}

	getCellByInfo(cellInfo: IDiffCellInfo): IGenericCellViewModel {
		consoleObservableLogger.debug(`>>> Entering getCellByInfo(cellInfo=${cellInfo})`);
		consoleObservableLogger.debug(`<<< Exiting getCellByInfo(cellInfo=${cellInfo})`);
		return cellInfo.diffElement.getCellByUri(cellInfo.cellUri);
	}

	getCellById(cellId: string): IGenericCellViewModel | undefined {
		consoleObservableLogger.debug(`>>> Entering getCellById(cellId=${cellId})`);
		consoleObservableLogger.debug(`<<< Exiting getCellById(cellId=${cellId})`);
		throw new Error('Not implemented');
	}

	removeInset(cellDiffViewModel: DiffElementCellViewModelBase, cellViewModel: DiffNestedCellViewModel, displayOutput: ICellOutputViewModel, diffSide: DiffSide) {
		consoleObservableLogger.debug(`>>> Entering removeInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},displayOutput=${displayOutput},diffSide=${diffSide})`);
		this._insetModifyQueueByOutputId.queue(displayOutput.model.outputId + (diffSide === DiffSide.Modified ? '-right' : 'left'), async () => {
			const activeWebview = diffSide === DiffSide.Modified ? this._modifiedWebview : this._originalWebview;
			if (!activeWebview) {
				return;
			}

			if (!activeWebview.insetMapping.has(displayOutput)) {
				return;
			}

			activeWebview.removeInsets([displayOutput]);
		});
		consoleObservableLogger.debug(`<<< Exiting removeInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},displayOutput=${displayOutput},diffSide=${diffSide})`);
	}

	showInset(cellDiffViewModel: DiffElementCellViewModelBase, cellViewModel: DiffNestedCellViewModel, displayOutput: ICellOutputViewModel, diffSide: DiffSide) {
		consoleObservableLogger.debug(`>>> Entering showInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},displayOutput=${displayOutput},diffSide=${diffSide})`);
		this._insetModifyQueueByOutputId.queue(displayOutput.model.outputId + (diffSide === DiffSide.Modified ? '-right' : 'left'), async () => {
			const activeWebview = diffSide === DiffSide.Modified ? this._modifiedWebview : this._originalWebview;
			if (!activeWebview) {
				return;
			}

			if (!activeWebview.insetMapping.has(displayOutput)) {
				return;
			}

			const cellTop = this._list.getCellViewScrollTop(cellDiffViewModel);
			const outputIndex = cellViewModel.outputsViewModels.indexOf(displayOutput);
			consoleObservableLogger.debug(`showInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},displayOutput=${displayOutput},diffSide=${diffSide}): cellTop → ${cellTop}`);
			const outputOffset = cellDiffViewModel.getOutputOffsetInCell(diffSide, outputIndex);
			activeWebview.updateScrollTops([{
				cell: cellViewModel,
				output: displayOutput,
				cellTop,
				outputOffset,
				forceDisplay: true,
			}], []);
				consoleObservableLogger.debug(`<<< Exiting showInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},displayOutput=${displayOutput},diffSide=${diffSide})`);
		});
	}

	hideInset(cellDiffViewModel: DiffElementCellViewModelBase, cellViewModel: DiffNestedCellViewModel, output: ICellOutputViewModel) {
		consoleObservableLogger.debug(`>>> Entering hideInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},output=${output})`);
		this._modifiedWebview?.hideInset(output);
		this._originalWebview?.hideInset(output);
		consoleObservableLogger.debug(`<<< Exiting hideInset(cellDiffViewModel=${cellDiffViewModel},cellViewModel=${cellViewModel},output=${output})`);
	}

	// private async _resolveWebview(rightEditor: boolean): Promise<BackLayerWebView | null> {
	// 	if (rightEditor) {

	// 	}
	// }

	getDomNode() {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._rootElement;
	}

	getOverflowContainerDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getOverflowContainerDomNode()');
		consoleObservableLogger.debug('<<< Exiting getOverflowContainerDomNode()');
		return this._overflowContainer;
	}

	override getControl(): INotebookTextDiffEditor | undefined {
		consoleObservableLogger.debug('>>> Entering getControl()');
		consoleObservableLogger.debug('<<< Exiting getControl()');
		return this;
	}

	override clearInput(): void {
		consoleObservableLogger.debug('>>> Entering clearInput()');
		this.inlineDiffWidget?.hide();

		super.clearInput();

		this._modifiedResourceDisposableStore.clear();
		this._list?.splice(0, this._list?.length || 0);
		this._model = null;
		this.notebookDiffViewModel?.dispose();
		consoleObservableLogger.debug(`clearInput(): this._model → ${this._model}`);
		consoleObservableLogger.debug(`clearInput(): this.notebookDiffViewModel → ${this.notebookDiffViewModel}`);
		this.notebookDiffViewModel = undefined;
	}

	deltaCellOutputContainerClassNames(diffSide: DiffSide, cellId: string, added: string[], removed: string[]) {
		consoleObservableLogger.debug(`>>> Entering deltaCellOutputContainerClassNames(diffSide=${diffSide},cellId=${cellId},added=${added},removed=${removed})`);
		if (diffSide === DiffSide.Original) {
			this._originalWebview?.deltaCellOutputContainerClassNames(cellId, added, removed);
		} else {
			this._modifiedWebview?.deltaCellOutputContainerClassNames(cellId, added, removed);
			consoleObservableLogger.debug(`<<< Exiting deltaCellOutputContainerClassNames(diffSide=${diffSide},cellId=${cellId},added=${added},removed=${removed})`);
		}
	}

	getLayoutInfo(): NotebookLayoutInfo {
		if (!this._list) {
			consoleObservableLogger.debug('>>> Entering getLayoutInfo()');
		consoleObservableLogger.debug('<<< Exiting getLayoutInfo()');
			throw new Error('Editor is not initalized successfully');
		}

		return {
			width: this._dimension!.width,
			height: this._dimension!.height,
			fontInfo: this.fontInfo,
			scrollHeight: this._list?.getScrollHeight() ?? 0,
			stickyHeight: 0,
			listViewOffsetTop: 0,
		};
	}

	layout(dimension: DOM.Dimension, position: DOM.IDomPosition): void {
		this._rootElement.classList.toggle('mid-width', dimension.width < 1000 && dimension.width >= 600);
		this._rootElement.classList.toggle('narrow-width', dimension.width < 600);
		const overviewRulerEnabled = this.isOverviewRulerEnabled();
		consoleObservableLogger.debug(`layout(dimension=${dimension},position=${position}): overviewRulerEnabled → ${overviewRulerEnabled}`);
		this._dimension = dimension.with(dimension.width - (overviewRulerEnabled ? NotebookTextDiffEditor.ENTIRE_DIFF_OVERVIEW_WIDTH : 0));

		this._listViewContainer.style.height = `${dimension.height}px`;
		this._listViewContainer.style.width = `${this._dimension.width}px`;

		if (this._inlineView) {
			consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension},position=${position})`);
			this._listViewContainer.style.display = 'none';
			consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension},position=${position})`);
			this.inlineDiffWidget?.setLayout(dimension, position);
		} else {
			this.inlineDiffWidget?.hide();
			this._listViewContainer.style.display = 'block';
			this._list?.layout(this._dimension.height, this._dimension.width);

			if (this._modifiedWebview) {
				this._modifiedWebview.element.style.width = `calc(50% - 16px)`;
				this._modifiedWebview.element.style.left = `calc(50%)`;
			}

			if (this._originalWebview) {
				this._originalWebview.element.style.width = `calc(50% - 16px)`;
				this._originalWebview.element.style.left = `16px`;
			}

			if (this._webviewTransparentCover) {
				this._webviewTransparentCover.style.height = `${this._dimension.height}px`;
				this._webviewTransparentCover.style.width = `${this._dimension.width}px`;
			}

			if (overviewRulerEnabled) {
				this._overviewRuler.layout();
			}
		}

		this._lastLayoutProperties = { dimension, position };

		consoleObservableLogger.debug(`layout(dimension=${dimension},position=${position}): this._lastLayoutProperties → ${this._lastLayoutProperties}`);
		this._eventDispatcher?.emit([new NotebookDiffLayoutChangedEvent({ width: true, fontInfo: true }, this.getLayoutInfo())]);
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._isDisposed = true;
		this._layoutCancellationTokenSource?.dispose();
		this._detachModel();
		consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

registerZIndex(ZIndex.Base, 10, 'notebook-diff-view-viewport-slider');

registerThemingParticipant((theme, collector) => {
	const diffDiagonalFillColor = theme.getColor(diffDiagonalFill);
	collector.addRule(`
	.notebook-text-diff-editor .diagonal-fill {
		background-image: linear-gradient(
			-45deg,
			${diffDiagonalFillColor} 12.5%,
			#0000 12.5%, #0000 50%,
			${diffDiagonalFillColor} 50%, ${diffDiagonalFillColor} 62.5%,
			#0000 62.5%, #0000 100%
		);
		background-size: 8px 8px;
	}
	`);

	collector.addRule(`.notebook-text-diff-editor .cell-body { margin: ${DIFF_CELL_MARGIN}px; }`);
	// We do not want a left margin, as we add an overlay for expanind the collapsed/hidden cells.
	collector.addRule(`.notebook-text-diff-editor .cell-placeholder-body { margin: ${DIFF_CELL_MARGIN}px 0; }`);
});
