/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { coalesce } from '../../../../../../base/common/arrays.js';
import { DisposableMap, DisposableStore } from '../../../../../../base/common/lifecycle.js';
import * as languages from '../../../../../../editor/common/languages.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IThemeService } from '../../../../../../platform/theme/common/themeService.js';
import { ICommentService, INotebookCommentInfo } from '../../../../comments/browser/commentService.js';
import { CommentThreadWidget } from '../../../../comments/browser/commentThreadWidget.js';
import { ICellViewModel, INotebookEditorDelegate } from '../../notebookBrowser.js';
import { CellContentPart } from '../cellPart.js';
import { ICellRange } from '../../../common/notebookRange.js';

export class CellComments extends CellContentPart {
	// keyed by threadId
	private readonly _commentThreadWidgets: DisposableMap<string, { widget: CommentThreadWidget<ICellRange>; dispose: () => void }>;
	private currentElement: ICellViewModel | undefined;

	constructor(
		private readonly notebookEditor: INotebookEditorDelegate,
		private readonly container: HTMLElement,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IThemeService private readonly themeService: IThemeService,
		@ICommentService private readonly commentService: ICommentService,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super();
		this.container.classList.add('review-widget');

		this._register(this._commentThreadWidgets = new DisposableMap<string, { widget: CommentThreadWidget<ICellRange>; dispose: () => void }>());

		this._register(this.themeService.onDidColorThemeChange(this._applyTheme, this));
		// TODO @rebornix onDidChangeLayout (font change)
		// this._register(this.notebookEditor.onDidchangeLa)
		this._applyTheme();
	}

	private async initialize(element: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering initialize(element=${element})`);
		if (this.currentElement === element) {
			return;
		}

		this.currentElement = element;
		await this._updateThread();
	}

	private async _createCommentTheadWidget(owner: string, commentThread: languages.CommentThread<ICellRange>) {
		consoleObservableLogger.debug(`>>> Entering _createCommentTheadWidget(owner=${owner},commentThread=${commentThread})`);
		const widgetDisposables = new DisposableStore();
		const widget = this.instantiationService.createInstance(
			CommentThreadWidget,
			this.container,
			this.notebookEditor,
			owner,
			this.notebookEditor.textModel!.uri,
			this.contextKeyService,
			this.instantiationService,
			commentThread,
			undefined,
			undefined,
			{},
			undefined,
			{
				actionRunner: () => {
				},
				collapse: async () => { return true; }
			}
		) as unknown as CommentThreadWidget<ICellRange>;
		consoleObservableLogger.debug(`_createCommentTheadWidget(owner=${owner},commentThread=${commentThread}): widgetDisposables → ${widgetDisposables}`);
		consoleObservableLogger.debug(`_createCommentTheadWidget(owner=${owner},commentThread=${commentThread}): widget → ${widget}`);
		widgetDisposables.add(widget);
		this._commentThreadWidgets.set(commentThread.threadId, { widget, dispose: () => widgetDisposables.dispose() });

		const layoutInfo = this.notebookEditor.getLayoutInfo();
		consoleObservableLogger.debug(`_createCommentTheadWidget(owner=${owner},commentThread=${commentThread}): layoutInfo → ${layoutInfo}`);

		await widget.display(layoutInfo.fontInfo.lineHeight, true);
		this._applyTheme();

		widgetDisposables.add(widget.onDidResize(() => {
			if (this.currentElement) {
				this.currentElement.commentHeight = this._calculateCommentThreadHeight(widget.getDimensions().height);
				consoleObservableLogger.debug(`<<< Exiting _createCommentTheadWidget(owner=${owner},commentThread=${commentThread})`);
			}
		}));
	}

	private _bindListeners() {
		consoleObservableLogger.debug('>>> Entering _bindListeners()');
		this.cellDisposables.add(this.commentService.onDidUpdateCommentThreads(async () => this._updateThread()));
		consoleObservableLogger.debug('<<< Exiting _bindListeners()');
	}

	private async _updateThread() {
		consoleObservableLogger.debug('>>> Entering _updateThread()');
		if (!this.currentElement) {
			return;
		}
		const infos = await this._getCommentThreadsForCell(this.currentElement);
		consoleObservableLogger.debug(`_updateThread(): infos → ${infos}`);
		const widgetsToDelete = new Set(this._commentThreadWidgets.keys());
		consoleObservableLogger.debug(`_updateThread(): widgetsToDelete → ${widgetsToDelete}`);
		const layoutInfo = this.currentElement.layoutInfo;
		this.container.style.top = `${layoutInfo.commentOffset}px`;
		for (const info of infos) {
			if (!info) { continue; }
			for (const thread of info.threads) {
				widgetsToDelete.delete(thread.threadId);
				const widget = this._commentThreadWidgets.get(thread.threadId)?.widget;
				consoleObservableLogger.debug(`_updateThread(): widget → ${widget}`);
				if (widget) {
					await widget.updateCommentThread(thread);
				} else {
					await this._createCommentTheadWidget(info.uniqueOwner, thread);
				}
			}
		}
		for (const threadId of widgetsToDelete) {
			this._commentThreadWidgets.deleteAndDispose(threadId);
		}
		consoleObservableLogger.debug('<<< Exiting _updateThread()');
		this._updateHeight();

	}

	private _calculateCommentThreadHeight(bodyHeight: number) {
		consoleObservableLogger.debug(`>>> Entering _calculateCommentThreadHeight(bodyHeight=${bodyHeight})`);
		const layoutInfo = this.notebookEditor.getLayoutInfo();

		consoleObservableLogger.debug(`_calculateCommentThreadHeight(bodyHeight=${bodyHeight}): layoutInfo → ${layoutInfo}`);
		const headHeight = Math.ceil(layoutInfo.fontInfo.lineHeight * 1.2);
		consoleObservableLogger.debug(`_calculateCommentThreadHeight(bodyHeight=${bodyHeight}): headHeight → ${headHeight}`);
		const lineHeight = layoutInfo.fontInfo.lineHeight;
		const arrowHeight = Math.round(lineHeight / 3);
		consoleObservableLogger.debug(`_calculateCommentThreadHeight(bodyHeight=${bodyHeight}): arrowHeight → ${arrowHeight}`);
		const frameThickness = Math.round(lineHeight / 9) * 2;
		consoleObservableLogger.debug(`_calculateCommentThreadHeight(bodyHeight=${bodyHeight}): frameThickness → ${frameThickness}`);

		const computedHeight = headHeight + bodyHeight + arrowHeight + frameThickness + 8 /** margin bottom to avoid margin collapse */;
		consoleObservableLogger.debug(`<<< Exiting _calculateCommentThreadHeight(bodyHeight=${bodyHeight})`);
		return computedHeight;
	}

	private _updateHeight() {
		consoleObservableLogger.debug('>>> Entering _updateHeight()');
		if (!this.currentElement) {
			return;
		}
		let height = 0;
		for (const { widget } of this._commentThreadWidgets.values()) {
			height += this._calculateCommentThreadHeight(widget.getDimensions().height);
		}
		this.currentElement.commentHeight = height;
		consoleObservableLogger.debug('<<< Exiting _updateHeight()');
	}

	private async _getCommentThreadsForCell(element: ICellViewModel): Promise<(INotebookCommentInfo | null)[]> {
		if (this.notebookEditor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering _getCommentThreadsForCell(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting _getCommentThreadsForCell(element=${element})`);
			return coalesce(await this.commentService.getNotebookComments(element.uri));
		}

		return [];
	}

	private _applyTheme() {
		consoleObservableLogger.debug('>>> Entering _applyTheme()');
		const fontInfo = this.notebookEditor.getLayoutInfo().fontInfo;
		for (const { widget } of this._commentThreadWidgets.values()) {
			consoleObservableLogger.debug(`_applyTheme(): fontInfo → ${fontInfo}`);
			widget.applyTheme(fontInfo);
			consoleObservableLogger.debug('<<< Exiting _applyTheme()');
		}
	}

	override didRenderCell(element: ICellViewModel): void {
		consoleObservableLogger.debug(`>>> Entering didRenderCell(element=${element})`);
		this.initialize(element);
		this._bindListeners();
		consoleObservableLogger.debug(`<<< Exiting didRenderCell(element=${element})`);
	}

	override prepareLayout(): void {
		consoleObservableLogger.debug('>>> Entering prepareLayout()');
		this._updateHeight();
		consoleObservableLogger.debug('<<< Exiting prepareLayout()');
	}

	override updateInternalLayoutNow(element: ICellViewModel): void {
		if (this.currentElement) {
			consoleObservableLogger.debug(`>>> Entering updateInternalLayoutNow(element=${element})`);
			this.container.style.top = `${element.layoutInfo.commentOffset}px`;
			consoleObservableLogger.debug(`<<< Exiting updateInternalLayoutNow(element=${element})`);
		}
	}
}

