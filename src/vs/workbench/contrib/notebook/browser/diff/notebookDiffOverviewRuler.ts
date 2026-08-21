/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { createFastDomNode, FastDomNode } from '../../../../../base/browser/fastDomNode.js';
import { PixelRatio } from '../../../../../base/browser/pixelRatio.js';
import { Color } from '../../../../../base/common/color.js';
import { DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { defaultInsertColor, defaultRemoveColor, diffInserted, diffOverviewRulerInserted, diffOverviewRulerRemoved, diffRemoved } from '../../../../../platform/theme/common/colorRegistry.js';
import { IColorTheme, IThemeService, Themable } from '../../../../../platform/theme/common/themeService.js';
import { IDiffElementViewModelBase } from './diffElementViewModel.js';
import { NotebookDiffEditorEventDispatcher } from './eventDispatcher.js';
import { INotebookTextDiffEditor } from './notebookDiffEditorBrowser.js';

const MINIMUM_SLIDER_SIZE = 20;

export class NotebookDiffOverviewRuler extends Themable {
	private readonly _domNode: FastDomNode<HTMLCanvasElement>;
	private readonly _overviewViewportDomElement: FastDomNode<HTMLElement>;

	private _diffElementViewModels: readonly IDiffElementViewModelBase[] = [];
	private _lanes = 2;

	private _insertColor: Color | null;
	private _insertColorHex: string | null;
	private _removeColor: Color | null;
	private _removeColorHex: string | null;

	private readonly _disposables: DisposableStore;
	private _renderAnimationFrame: IDisposable | null;

	constructor(readonly notebookEditor: INotebookTextDiffEditor, readonly width: number, container: HTMLElement, @IThemeService themeService: IThemeService) {
		super(themeService);
		consoleObservableLogger.debug(`>>> Entering constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService})`);
		this._insertColor = null;
		this._removeColor = null;
		consoleObservableLogger.debug(`constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService}): this._insertColor → ${this._insertColor}`);
		this._insertColorHex = null;
		this._removeColorHex = null;
		consoleObservableLogger.debug(`constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService}): this._removeColor → ${this._removeColor}`);
		this._disposables = this._register(new DisposableStore());
		this._renderAnimationFrame = null;
		this._domNode = createFastDomNode(document.createElement('canvas'));
		consoleObservableLogger.debug(`constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService}): this._insertColorHex → ${this._insertColorHex}`);
		this._domNode.setPosition('relative');
		this._domNode.setLayerHinting(true);
		this._domNode.setContain('strict');
		consoleObservableLogger.debug(`constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService}): this._removeColorHex → ${this._removeColorHex}`);

		container.appendChild(this._domNode.domNode);

		consoleObservableLogger.debug(`constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService}): this._renderAnimationFrame → ${this._renderAnimationFrame}`);
		this._overviewViewportDomElement = createFastDomNode(document.createElement('div'));
		this._overviewViewportDomElement.setClassName('diffViewport');
		this._overviewViewportDomElement.setPosition('absolute');
		this._overviewViewportDomElement.setWidth(width);
		container.appendChild(this._overviewViewportDomElement.domNode);

		this._register(PixelRatio.getInstance(DOM.getWindow(this._domNode.domNode)).onDidChange(() => {
			this._scheduleRender();
		}));

		this._register(this.themeService.onDidColorThemeChange(e => {
			const colorChanged = this.applyColors(e);
			consoleObservableLogger.debug(`constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService}): colorChanged → ${colorChanged}`);
			if (colorChanged) {
				this._scheduleRender();
			}
		}));
		this.applyColors(this.themeService.getColorTheme());

		this._register(this.notebookEditor.onDidScroll(() => {
			this._renderOverviewViewport();
		}));

		this._register(DOM.addStandardDisposableListener(container, DOM.EventType.POINTER_DOWN, (e) => {
			this.notebookEditor.delegateVerticalScrollbarPointerDown(e);
			consoleObservableLogger.debug(`<<< Exiting constructor(INotebookTextDiffEditor=${INotebookTextDiffEditor},number=${number},container=${container},IThemeService=${IThemeService})`);
		}));
	}

	private applyColors(theme: IColorTheme): boolean {
		const newInsertColor = theme.getColor(diffOverviewRulerInserted) || (theme.getColor(diffInserted) || defaultInsertColor).transparent(2);
		consoleObservableLogger.debug(`applyColors(theme=${theme}): newInsertColor → ${newInsertColor}`);
		const newRemoveColor = theme.getColor(diffOverviewRulerRemoved) || (theme.getColor(diffRemoved) || defaultRemoveColor).transparent(2);
		consoleObservableLogger.debug(`applyColors(theme=${theme}): newRemoveColor → ${newRemoveColor}`);
		const hasChanges = !newInsertColor.equals(this._insertColor) || !newRemoveColor.equals(this._removeColor);
		consoleObservableLogger.debug(`applyColors(theme=${theme}): hasChanges → ${hasChanges}`);
		this._insertColor = newInsertColor;
		this._removeColor = newRemoveColor;
		if (this._insertColor) {
			consoleObservableLogger.debug(`>>> Entering applyColors(theme=${theme})`);
			consoleObservableLogger.debug(`applyColors(theme=${theme}): this._insertColor → ${this._insertColor}`);
			consoleObservableLogger.debug(`<<< Exiting applyColors(theme=${theme})`);
			this._insertColorHex = Color.Format.CSS.formatHexA(this._insertColor);
		}

		consoleObservableLogger.debug(`applyColors(theme=${theme}): this._removeColor → ${this._removeColor}`);
		if (this._removeColor) {
			this._removeColorHex = Color.Format.CSS.formatHexA(this._removeColor);
		}

		return hasChanges;
	}

	layout() {
		consoleObservableLogger.debug('>>> Entering layout()');
		this._layoutNow();
		consoleObservableLogger.debug('<<< Exiting layout()');
	}

	updateViewModels(elements: readonly IDiffElementViewModelBase[], eventDispatcher: NotebookDiffEditorEventDispatcher | undefined) {
		consoleObservableLogger.debug(`>>> Entering updateViewModels(elements=${elements},eventDispatcher=${eventDispatcher})`);
		this._disposables.clear();

		this._diffElementViewModels = elements;

		consoleObservableLogger.debug(`updateViewModels(elements=${elements},eventDispatcher=${eventDispatcher}): this._diffElementViewModels → ${this._diffElementViewModels}`);
		if (eventDispatcher) {
			this._disposables.add(eventDispatcher.onDidChangeLayout(() => {
				this._scheduleRender();
			}));

			this._disposables.add(eventDispatcher.onDidChangeCellLayout(() => {
				this._scheduleRender();
			}));
		}

		this._scheduleRender();
		consoleObservableLogger.debug(`<<< Exiting updateViewModels(elements=${elements},eventDispatcher=${eventDispatcher})`);
	}

	private _scheduleRender(): void {
		if (this._renderAnimationFrame === null) {
			consoleObservableLogger.debug('>>> Entering _scheduleRender()');
			this._renderAnimationFrame = DOM.runAtThisOrScheduleAtNextAnimationFrame(DOM.getWindow(this._domNode.domNode), this._onRenderScheduled.bind(this), 16);
			consoleObservableLogger.debug('<<< Exiting _scheduleRender()');
		}
	}

	private _onRenderScheduled(): void {
		consoleObservableLogger.debug('>>> Entering _onRenderScheduled()');
		this._renderAnimationFrame = null;
		this._layoutNow();
		consoleObservableLogger.debug(`_onRenderScheduled(): this._renderAnimationFrame → ${this._renderAnimationFrame}`);
	}

	private _layoutNow() {
		consoleObservableLogger.debug('>>> Entering _layoutNow()');
		const layoutInfo = this.notebookEditor.getLayoutInfo();
		const height = layoutInfo.height;
		consoleObservableLogger.debug(`_layoutNow(): layoutInfo → ${layoutInfo}`);
		const contentHeight = this._diffElementViewModels.map(view => view.totalHeight).reduce((a, b) => a + b, 0);
		consoleObservableLogger.debug(`_layoutNow(): contentHeight → ${contentHeight}`);
		const ratio = PixelRatio.getInstance(DOM.getWindow(this._domNode.domNode)).value;
		consoleObservableLogger.debug(`_layoutNow(): ratio → ${ratio}`);
		this._domNode.setWidth(this.width);
		this._domNode.setHeight(height);
		this._domNode.domNode.width = this.width * ratio;
		this._domNode.domNode.height = height * ratio;
		const ctx = this._domNode.domNode.getContext('2d')!;
		consoleObservableLogger.debug(`_layoutNow(): ctx → ${ctx}`);
		ctx.clearRect(0, 0, this.width * ratio, height * ratio);
		this._renderCanvas(ctx, this.width * ratio, height * ratio, contentHeight * ratio, ratio);
		this._renderOverviewViewport();
		consoleObservableLogger.debug('<<< Exiting _layoutNow()');
	}

	private _renderOverviewViewport(): void {
		const layout = this._computeOverviewViewport();
		if (!layout) {
			consoleObservableLogger.debug('>>> Entering _renderOverviewViewport()');
			this._overviewViewportDomElement.setTop(0);
			consoleObservableLogger.debug('<<< Exiting _renderOverviewViewport()');
			this._overviewViewportDomElement.setHeight(0);
		} else {
			this._overviewViewportDomElement.setTop(layout.top);
			this._overviewViewportDomElement.setHeight(layout.height);
		}
	}

	private _computeOverviewViewport(): { height: number; top: number } | null {
		const layoutInfo = this.notebookEditor.getLayoutInfo();
		consoleObservableLogger.debug(`_computeOverviewViewport(): layoutInfo → ${layoutInfo}`);
		consoleObservableLogger.debug('>>> Entering _computeOverviewViewport()');
		if (!layoutInfo) {
			return null;
		}

		const scrollTop = this.notebookEditor.getScrollTop();
		consoleObservableLogger.debug(`_computeOverviewViewport(): scrollTop → ${scrollTop}`);
		const scrollHeight = this.notebookEditor.getScrollHeight();
		consoleObservableLogger.debug(`_computeOverviewViewport(): scrollHeight → ${scrollHeight}`);

		const computedAvailableSize = Math.max(0, layoutInfo.height);
		consoleObservableLogger.debug(`_computeOverviewViewport(): computedAvailableSize → ${computedAvailableSize}`);
		const computedRepresentableSize = Math.max(0, computedAvailableSize - 2 * 0);
		consoleObservableLogger.debug(`_computeOverviewViewport(): computedRepresentableSize → ${computedRepresentableSize}`);
		const visibleSize = layoutInfo.height;
		const computedSliderSize = Math.round(Math.max(MINIMUM_SLIDER_SIZE, Math.floor(visibleSize * computedRepresentableSize / scrollHeight)));
		consoleObservableLogger.debug(`_computeOverviewViewport(): computedSliderSize → ${computedSliderSize}`);
		const computedSliderRatio = (computedRepresentableSize - computedSliderSize) / (scrollHeight - visibleSize);
		consoleObservableLogger.debug(`_computeOverviewViewport(): computedSliderRatio → ${computedSliderRatio}`);
		const computedSliderPosition = Math.round(scrollTop * computedSliderRatio);

		consoleObservableLogger.debug('<<< Exiting _computeOverviewViewport()');
		return {
			height: computedSliderSize,
			top: computedSliderPosition
		};
	}

	private _renderCanvas(ctx: CanvasRenderingContext2D, width: number, height: number, scrollHeight: number, ratio: number) {
		consoleObservableLogger.debug(`>>> Entering _renderCanvas(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio})`);
		if (!this._insertColorHex || !this._removeColorHex) {
			// no op when colors are not yet known
			return;
		}

		const laneWidth = width / this._lanes;
		let currentFrom = 0;
		for (let i = 0; i < this._diffElementViewModels.length; i++) {
			const element = this._diffElementViewModels[i];

			const cellHeight = Math.round((element.totalHeight / scrollHeight) * ratio * height);
			switch (element.type) {
				case 'insert':
					ctx.fillStyle = this._insertColorHex;
					consoleObservableLogger.debug(`_renderCanvas(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): cellHeight → ${cellHeight}`);
					consoleObservableLogger.debug(`_renderCanvas(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): ctx.fillStyle → ${ctx.fillStyle}`);
					ctx.fillRect(laneWidth, currentFrom, laneWidth, cellHeight);
					break;
				case 'delete':
					ctx.fillStyle = this._removeColorHex;
					ctx.fillRect(0, currentFrom, laneWidth, cellHeight);
					break;
				case 'unchanged':
				case 'unchangedMetadata':
					break;
				case 'modified':
				case 'modifiedMetadata':
					ctx.fillStyle = this._removeColorHex;
					ctx.fillRect(0, currentFrom, laneWidth, cellHeight);
					ctx.fillStyle = this._insertColorHex;
					ctx.fillRect(laneWidth, currentFrom, laneWidth, cellHeight);
					break;
			}


			currentFrom += cellHeight;
		}
		consoleObservableLogger.debug(`<<< Exiting _renderCanvas(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio})`);
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		if (this._renderAnimationFrame !== null) {
			this._renderAnimationFrame.dispose();
			this._renderAnimationFrame = null;
		}

		consoleObservableLogger.debug(`dispose(): this._renderAnimationFrame → ${this._renderAnimationFrame}`);
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
