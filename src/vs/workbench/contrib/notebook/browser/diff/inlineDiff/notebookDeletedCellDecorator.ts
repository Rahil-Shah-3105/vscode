/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createTrustedTypesPolicy } from '../../../../../../base/browser/trustedTypes.js';
import { Disposable, DisposableStore, dispose, toDisposable } from '../../../../../../base/common/lifecycle.js';
import { splitLines } from '../../../../../../base/common/strings.js';
import { EditorOption } from '../../../../../../editor/common/config/editorOptions.js';
import { ILanguageService } from '../../../../../../editor/common/languages/language.js';
import { tokenizeToString } from '../../../../../../editor/common/languages/textToHtmlTokenizer.js';
import { NotebookCellTextModel } from '../../../common/model/notebookCellTextModel.js';
import { NotebookTextModel } from '../../../common/model/notebookTextModel.js';
import { DefaultLineHeight } from '../diffElementViewModel.js';
import { CellDiffInfo } from '../notebookDiffViewModel.js';
import { INotebookEditor, NotebookOverviewRulerLane } from '../../notebookBrowser.js';
import * as DOM from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { MenuWorkbenchToolBar, HiddenItemStrategy } from '../../../../../../platform/actions/browser/toolbar.js';
import { MenuId } from '../../../../../../platform/actions/common/actions.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../../../platform/instantiation/common/serviceCollection.js';
import { IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { overviewRulerDeletedForeground } from '../../../../scm/common/quickDiff.js';
import { IActionViewItemProvider } from '../../../../../../base/browser/ui/actionbar/actionbar.js';

const ttPolicy = createTrustedTypesPolicy('notebookRenderer', { createHTML: value => value });

export interface INotebookDeletedCellDecorator {
	getTop(deletedIndex: number): number | undefined;
}


export class NotebookDeletedCellDecorator extends Disposable implements INotebookDeletedCellDecorator {
	private readonly zoneRemover = this._register(new DisposableStore());
	private readonly createdViewZones = new Map<number, string>();
	private readonly deletedCellInfos = new Map<number, { height: number; previousIndex: number; offset: number }>();
	constructor(
		private readonly _notebookEditor: INotebookEditor,
		private readonly toolbar: { menuId: MenuId; className: string; telemetrySource?: string; argFactory: (deletedCellIndex: number) => any; actionViewItemProvider?: IActionViewItemProvider } | undefined,
		@ILanguageService private readonly languageService: ILanguageService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`constructor(_notebookEditor=${_notebookEditor},_toolbarOptions=${_toolbarOptions},code=${code},language=${language},container=${container},_originalIndex=${_originalIndex},languageService=${languageService},instantiationService=${instantiationService}): container → ${container}`);
	}

	public getTop(deletedIndex: number) {
		consoleObservableLogger.debug(`>>> Entering getTop(deletedIndex=${deletedIndex})`);
		const info = this.deletedCellInfos.get(deletedIndex);
		if (!info) {
			consoleObservableLogger.debug(`getTop(deletedIndex=${deletedIndex}): info → ${info}`);
			return;
		}
		if (info.previousIndex === -1) {
			// deleted cell is before the first real cell
			return 0;
		}
		const cells = this._notebookEditor.getCellsInRange({ start: info.previousIndex, end: info.previousIndex + 1 });
		consoleObservableLogger.debug(`getTop(deletedIndex=${deletedIndex}): cells → ${cells}`);
		if (!cells.length) {
			return this._notebookEditor.getLayoutInfo().height + info.offset;
		}
		const cell = cells[0];
		const cellHeight = this._notebookEditor.getHeightOfElement(cell);
		consoleObservableLogger.debug(`getTop(deletedIndex=${deletedIndex}): cellHeight → ${cellHeight}`);
		const top = this._notebookEditor.getAbsoluteTopOfElement(cell);
		consoleObservableLogger.debug(`getTop(deletedIndex=${deletedIndex}): top → ${top}`);
		return top + cellHeight + info.offset;
	}

	reveal(deletedIndex: number) {
		consoleObservableLogger.debug(`>>> Entering reveal(deletedIndex=${deletedIndex})`);
		const top = this.getTop(deletedIndex);
		if (typeof top === 'number') {
			consoleObservableLogger.debug(`reveal(deletedIndex=${deletedIndex}): top → ${top}`);
			this._notebookEditor.focusContainer();
			this._notebookEditor.revealOffsetInCenterIfOutsideViewport(top);

			const info = this.deletedCellInfos.get(deletedIndex);
			consoleObservableLogger.debug(`reveal(deletedIndex=${deletedIndex}): info → ${info}`);

			if (info) {
				const prevIndex = info.previousIndex === -1 ? 0 : info.previousIndex;
				this._notebookEditor.setFocus({ start: prevIndex, end: prevIndex });
				this._notebookEditor.setSelections([{ start: prevIndex, end: prevIndex }]);
				consoleObservableLogger.debug(`<<< Exiting reveal(deletedIndex=${deletedIndex})`);
			}
		}
	}

	public apply(diffInfo: CellDiffInfo[], original: NotebookTextModel): void {
		this.clear();

		let currentIndex = -1;
		consoleObservableLogger.debug(`apply(diffInfo=${diffInfo},original=${original}): currentIndex → ${currentIndex}`);
		const deletedCellsToRender: { cells: { cell: NotebookCellTextModel; originalIndex: number; previousIndex: number }[]; index: number } = { cells: [], index: 0 };
		diffInfo.forEach(diff => {
			consoleObservableLogger.debug(`>>> Entering apply(diffInfo=${diffInfo},original=${original})`);
			if (diff.type === 'delete') {
				const deletedCell = original.cells[diff.originalCellIndex];
				if (deletedCell) {
					deletedCellsToRender.cells.push({ cell: deletedCell, originalIndex: diff.originalCellIndex, previousIndex: currentIndex });
					deletedCellsToRender.index = currentIndex;
					consoleObservableLogger.debug(`apply(diffInfo=${diffInfo},original=${original}): deletedCellsToRender.index → ${deletedCellsToRender.index}`);
				}
			} else {
				if (deletedCellsToRender.cells.length) {
					this._createWidget(deletedCellsToRender.index + 1, deletedCellsToRender.cells);
					deletedCellsToRender.cells.length = 0;
				}
				currentIndex = diff.modifiedCellIndex;
			consoleObservableLogger.debug(`<<< Exiting apply(diffInfo=${diffInfo},original=${original})`);
			}
		});
		if (deletedCellsToRender.cells.length) {
			this._createWidget(deletedCellsToRender.index + 1, deletedCellsToRender.cells);
		}
	}

	public clear() {
		consoleObservableLogger.debug('>>> Entering clear()');
		this.deletedCellInfos.clear();
		this.zoneRemover.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}


	private _createWidget(index: number, cells: { cell: NotebookCellTextModel; originalIndex: number; previousIndex: number }[]) {
		consoleObservableLogger.debug(`>>> Entering _createWidget(index=${index},cells=${cells})`);
		this._createWidgetImpl(index, cells);
		consoleObservableLogger.debug(`<<< Exiting _createWidget(index=${index},cells=${cells})`);
	}
	private async _createWidgetImpl(index: number, cells: { cell: NotebookCellTextModel; originalIndex: number; previousIndex: number }[]) {
		consoleObservableLogger.debug(`>>> Entering _createWidgetImpl(index=${index},cells=${cells})`);
		const rootContainer = document.createElement('div');
		const widgets: NotebookDeletedCellWidget[] = [];
		consoleObservableLogger.debug(`_createWidgetImpl(index=${index},cells=${cells}): rootContainer → ${rootContainer}`);
		const heights = await Promise.all(cells.map(async cell => {
			const widget = new NotebookDeletedCellWidget(this._notebookEditor, this.toolbar, cell.cell.getValue(), cell.cell.language, rootContainer, cell.originalIndex, this.languageService, this.instantiationService);
			widgets.push(widget);
			const height = await widget.render();
			this.deletedCellInfos.set(cell.originalIndex, { height, previousIndex: cell.previousIndex, offset: 0 });
			return height;
		}));

		Array.from(this.deletedCellInfos.keys()).sort((a, b) => a - b).forEach((originalIndex) => {
			const previousDeletedCell = this.deletedCellInfos.get(originalIndex - 1);
			consoleObservableLogger.debug(`_createWidgetImpl(index=${index},cells=${cells}): previousDeletedCell → ${previousDeletedCell}`);
			if (previousDeletedCell) {
				const deletedCell = this.deletedCellInfos.get(originalIndex);
				consoleObservableLogger.debug(`_createWidgetImpl(index=${index},cells=${cells}): deletedCell → ${deletedCell}`);
				if (deletedCell) {
					deletedCell.offset = previousDeletedCell.height + previousDeletedCell.offset;
					consoleObservableLogger.debug(`_createWidgetImpl(index=${index},cells=${cells}): deletedCell.offset → ${deletedCell.offset}`);
				}
			}
		});

		const totalHeight = heights.reduce<number>((prev, curr) => prev + curr, 0);
		consoleObservableLogger.debug(`_createWidgetImpl(index=${index},cells=${cells}): totalHeight → ${totalHeight}`);

		this._notebookEditor.changeViewZones(accessor => {
			const notebookViewZone = {
				afterModelPosition: index,
				heightInPx: totalHeight + 4,
				domNode: rootContainer
			};

			const id = accessor.addZone(notebookViewZone);
			consoleObservableLogger.debug(`_createWidgetImpl(index=${index},cells=${cells}): id → ${id}`);
			accessor.layoutZone(id);
			this.createdViewZones.set(index, id);

			const deletedCellOverviewRulereDecorationIds = this._notebookEditor.deltaCellDecorations([], [{
				viewZoneId: id,
				options: {
					overviewRuler: {
						color: overviewRulerDeletedForeground,
						position: NotebookOverviewRulerLane.Center,
					}
				}
			}]);
			this.zoneRemover.add(toDisposable(() => {
				if (this.createdViewZones.get(index) === id) {
					this.createdViewZones.delete(index);
				}
				if (!this._notebookEditor.isDisposed) {
					this._notebookEditor.changeViewZones(accessor => {
						accessor.removeZone(id);
						dispose(widgets);
					});

					this._notebookEditor.deltaCellDecorations(deletedCellOverviewRulereDecorationIds, []);
					consoleObservableLogger.debug(`<<< Exiting _createWidgetImpl(index=${index},cells=${cells})`);
				}
			}));
		});
	}

}

export class NotebookDeletedCellWidget extends Disposable {
	private readonly container: HTMLElement;
	// private readonly toolbar: HTMLElement;

	constructor(
		private readonly _notebookEditor: INotebookEditor,
		private readonly _toolbarOptions: { menuId: MenuId; className: string; telemetrySource?: string; argFactory: (deletedCellIndex: number) => any; actionViewItemProvider?: IActionViewItemProvider } | undefined,
		private readonly code: string,
		private readonly language: string,
		container: HTMLElement,
		private readonly _originalIndex: number,
		@ILanguageService private readonly languageService: ILanguageService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		this.container = DOM.append(container, document.createElement('div'));
		this._register(toDisposable(() => {
			container.removeChild(this.container);
		}));
	}

	public async render() {
		consoleObservableLogger.debug('>>> Entering render()');
		const code = this.code;
		const languageId = this.language;
		const codeHtml = await tokenizeToString(this.languageService, code, languageId);
		consoleObservableLogger.debug(`render(): codeHtml → ${codeHtml}`);

		// const colorMap = this.getDefaultColorMap();
		const fontInfo = this._notebookEditor.getBaseCellEditorOptions(languageId).value;
		consoleObservableLogger.debug(`render(): fontInfo → ${fontInfo}`);
		const fontFamilyVar = '--notebook-editor-font-family';
		consoleObservableLogger.debug(`render(): fontFamilyVar → ${fontFamilyVar}`);
		const fontSizeVar = '--notebook-editor-font-size';
		consoleObservableLogger.debug(`render(): fontSizeVar → ${fontSizeVar}`);
		const fontWeightVar = '--notebook-editor-font-weight';
		consoleObservableLogger.debug(`render(): fontWeightVar → ${fontWeightVar}`);
		// If we have any editors, then use left layout of one of those.
		const editor = this._notebookEditor.codeEditors.map(c => c[1]).find(c => c);
		consoleObservableLogger.debug(`render(): editor → ${editor}`);
		const layoutInfo = editor?.getOptions().get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`render(): layoutInfo → ${layoutInfo}`);

		const style = ``
			+ `font-family: var(${fontFamilyVar});`
			+ `font-weight: var(${fontWeightVar});`
			+ `font-size: var(${fontSizeVar});`
			+ fontInfo.lineHeight ? `line-height: ${fontInfo.lineHeight}px;` : ''
				+ layoutInfo?.contentLeft ? `margin-left: ${layoutInfo}px;` : ''
		+ `white-space: pre;`;
		consoleObservableLogger.debug(`render(): style → ${style}`);

		const rootContainer = this.container;
		rootContainer.classList.add('code-cell-row');

		if (this._toolbarOptions) {
			const toolbar = document.createElement('div');
			consoleObservableLogger.debug(`render(): toolbar → ${toolbar}`);
			toolbar.className = this._toolbarOptions.className;
			rootContainer.appendChild(toolbar);
			consoleObservableLogger.debug(`render(): toolbar.className → ${toolbar.className}`);

			const scopedInstaService = this._register(this.instantiationService.createChild(new ServiceCollection([IContextKeyService, this._notebookEditor.scopedContextKeyService])));
			const toolbarWidget = scopedInstaService.createInstance(MenuWorkbenchToolBar, toolbar, this._toolbarOptions.menuId, {
				telemetrySource: this._toolbarOptions.telemetrySource,
				hiddenItemStrategy: HiddenItemStrategy.NoHide,
				toolbarOptions: { primaryGroup: () => true },
				menuOptions: {
					renderShortTitle: true,
					arg: this._toolbarOptions.argFactory(this._originalIndex),
				},
				actionViewItemProvider: this._toolbarOptions.actionViewItemProvider
			});
			this._store.add(toolbarWidget);
			consoleObservableLogger.debug(`render(): scopedInstaService → ${scopedInstaService}`);
			consoleObservableLogger.debug(`render(): toolbarWidget → ${toolbarWidget}`);

			toolbar.style.position = 'absolute';
			toolbar.style.right = '40px';
			toolbar.style.zIndex = '10';
			toolbar.classList.add('hover'); // Show by default
		}

		const container = DOM.append(rootContainer, DOM.$('.cell-inner-container'));
		consoleObservableLogger.debug(`render(): container → ${container}`);
		container.style.position = 'relative'; // Add this line

		const focusIndicatorLeft = DOM.append(container, DOM.$('.cell-focus-indicator.cell-focus-indicator-side.cell-focus-indicator-left'));
		consoleObservableLogger.debug(`render(): focusIndicatorLeft → ${focusIndicatorLeft}`);
		const cellContainer = DOM.append(container, DOM.$('.cell.code'));
		consoleObservableLogger.debug(`render(): cellContainer → ${cellContainer}`);
		DOM.append(focusIndicatorLeft, DOM.$('div.execution-count-label'));
		const editorPart = DOM.append(cellContainer, DOM.$('.cell-editor-part'));
		consoleObservableLogger.debug(`render(): editorPart → ${editorPart}`);
		let editorContainer = DOM.append(editorPart, DOM.$('.cell-editor-container'));
		consoleObservableLogger.debug(`render(): editorContainer → ${editorContainer}`);
		editorContainer = DOM.append(editorContainer, DOM.$('.code', { style }));
		if (fontInfo.fontFamily) {
			editorContainer.style.setProperty(fontFamilyVar, fontInfo.fontFamily);
		}
		if (fontInfo.fontSize) {
			editorContainer.style.setProperty(fontSizeVar, `${fontInfo.fontSize}px`);
		}
		if (fontInfo.fontWeight) {
			editorContainer.style.setProperty(fontWeightVar, fontInfo.fontWeight);
		}
		editorContainer.innerHTML = (ttPolicy?.createHTML(codeHtml) || codeHtml) as string;

		const lineCount = splitLines(code).length;
		consoleObservableLogger.debug(`render(): lineCount → ${lineCount}`);
		const height = (lineCount * (fontInfo.lineHeight || DefaultLineHeight)) + 12 + 12; // We have 12px top and bottom in generated code HTML;
		consoleObservableLogger.debug(`render(): height → ${height}`);
		const totalHeight = height + 16 + 16;

		consoleObservableLogger.debug('<<< Exiting render()');
		return totalHeight;
	}
}
