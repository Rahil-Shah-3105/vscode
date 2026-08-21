consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow } from '../../../../../base/browser/dom.js';
import { createFastDomNode, FastDomNode } from '../../../../../base/browser/fastDomNode.js';
import { PixelRatio } from '../../../../../base/browser/pixelRatio.js';
import { IThemeService, Themable } from '../../../../../platform/theme/common/themeService.js';
import { INotebookEditorDelegate, NotebookOverviewRulerLane } from '../notebookBrowser.js';

export class NotebookOverviewRuler extends Themable {
	private readonly _domNode: FastDomNode<HTMLCanvasElement>;
	private _lanes = 3;

	constructor(readonly notebookEditor: INotebookEditorDelegate, container: HTMLElement, @IThemeService themeService: IThemeService) {
		super(themeService);
		consoleObservableLogger.debug(`>>> Entering constructor(INotebookEditorDelegate=${INotebookEditorDelegate},container=${container},IThemeService=${IThemeService})`);
		this._domNode = createFastDomNode(document.createElement('canvas'));
		this._domNode.setPosition('relative');
		this._domNode.setLayerHinting(true);
		this._domNode.setContain('strict');

		container.appendChild(this._domNode.domNode);

		this._register(notebookEditor.onDidChangeDecorations(() => {
			this.layout();
		}));

		this._register(PixelRatio.getInstance(getWindow(this._domNode.domNode)).onDidChange(() => {
			this.layout();
			consoleObservableLogger.debug(`<<< Exiting constructor(INotebookEditorDelegate=${INotebookEditorDelegate},container=${container},IThemeService=${IThemeService})`);
		}));
	}

	layout() {
		consoleObservableLogger.debug('>>> Entering layout()');
		const width = 10;
		const layoutInfo = this.notebookEditor.getLayoutInfo();
		consoleObservableLogger.debug(`layout(): layoutInfo → ${layoutInfo}`);
		const scrollHeight = layoutInfo.scrollHeight;
		const height = layoutInfo.height;
		const ratio = PixelRatio.getInstance(getWindow(this._domNode.domNode)).value;
		consoleObservableLogger.debug(`layout(): ratio → ${ratio}`);
		this._domNode.setWidth(width);
		this._domNode.setHeight(height);
		this._domNode.domNode.width = width * ratio;
		this._domNode.domNode.height = height * ratio;
		const ctx = this._domNode.domNode.getContext('2d')!;
		consoleObservableLogger.debug(`layout(): ctx → ${ctx}`);
		ctx.clearRect(0, 0, width * ratio, height * ratio);
		this._render(ctx, width * ratio, height * ratio, scrollHeight * ratio, ratio);
		consoleObservableLogger.debug('<<< Exiting layout()');
	}

	private _render(ctx: CanvasRenderingContext2D, width: number, height: number, scrollHeight: number, ratio: number) {
		consoleObservableLogger.debug(`>>> Entering _render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio})`);
		const viewModel = this.notebookEditor.getViewModel();
		const fontInfo = this.notebookEditor.getLayoutInfo().fontInfo;
		consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): viewModel → ${viewModel}`);
		consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): fontInfo → ${fontInfo}`);
		const laneWidth = width / this._lanes;

		let currentFrom = 0;

		if (viewModel) {
			for (let i = 0; i < viewModel.viewCells.length; i++) {
				const viewCell = viewModel.viewCells[i];
				const textBuffer = viewCell.textBuffer;
				const decorations = viewCell.getCellDecorations();
				consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): decorations → ${decorations}`);
				const cellHeight = (viewCell.layoutInfo.totalHeight / scrollHeight) * ratio * height;
				consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): cellHeight → ${cellHeight}`);

				decorations.filter(decoration => decoration.overviewRuler).forEach(decoration => {
					const overviewRuler = decoration.overviewRuler!;
					const fillStyle = this.getColor(overviewRuler.color) ?? '#000000';
					const lineHeight = Math.min(fontInfo.lineHeight, (viewCell.layoutInfo.editorHeight / scrollHeight / textBuffer.getLineCount()) * ratio * height);
					consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): lineHeight → ${lineHeight}`);
					const lineNumbers = overviewRuler.modelRanges.map(range => range.startLineNumber).reduce((previous: number[], current: number) => {
						if (previous.length === 0) {
							previous.push(current);
						} else {
							const last = previous[previous.length - 1];
							if (last !== current) {
								previous.push(current);
							}
						}

					consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): lineNumbers → ${lineNumbers}`);
						return previous;
					}, [] as number[]);

					let x = 0;
					switch (overviewRuler.position) {
						case NotebookOverviewRulerLane.Left:
							x = 0;
							break;
						case NotebookOverviewRulerLane.Center:
							x = laneWidth;
							break;
						case NotebookOverviewRulerLane.Right:
							x = laneWidth * 2;
							break;
						default:
							break;
					}

					const width = overviewRuler.position === NotebookOverviewRulerLane.Full ? laneWidth * 3 : laneWidth;

					for (let i = 0; i < lineNumbers.length; i++) {
						ctx.fillStyle = fillStyle;
						consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): ctx.fillStyle → ${ctx.fillStyle}`);
						const lineNumber = lineNumbers[i];
						const offset = (lineNumber - 1) * lineHeight;
						consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): offset → ${offset}`);
						ctx.fillRect(x, currentFrom + offset, width, lineHeight);
					}

					if (overviewRuler.includeOutput) {
						ctx.fillStyle = fillStyle;
						const outputOffset = (viewCell.layoutInfo.editorHeight / scrollHeight) * ratio * height;
						consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): outputOffset → ${outputOffset}`);
						const decorationHeight = (fontInfo.lineHeight / scrollHeight) * ratio * height;
						consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): decorationHeight → ${decorationHeight}`);
						ctx.fillRect(laneWidth, currentFrom + outputOffset, laneWidth, decorationHeight);
					}
				});

				currentFrom += cellHeight;
			}

			const overviewRulerDecorations = viewModel.getOverviewRulerDecorations();
			consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): overviewRulerDecorations → ${overviewRulerDecorations}`);

			for (let i = 0; i < overviewRulerDecorations.length; i++) {
				const decoration = overviewRulerDecorations[i];
				if (!decoration.options.overviewRuler) {
					continue;
				}
				const viewZoneInfo = this.notebookEditor.getViewZoneLayoutInfo(decoration.viewZoneId);
				consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): viewZoneInfo → ${viewZoneInfo}`);

				if (!viewZoneInfo) {
					continue;
				}

				const fillStyle = this.getColor(decoration.options.overviewRuler.color) ?? '#000000';
				consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): fillStyle → ${fillStyle}`);
				let x = 0;
				switch (decoration.options.overviewRuler.position) {
					case NotebookOverviewRulerLane.Left:
						x = 0;
						consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): x → ${x}`);
						break;
					case NotebookOverviewRulerLane.Center:
						x = laneWidth;
						break;
					case NotebookOverviewRulerLane.Right:
						x = laneWidth * 2;
						break;
					default:
						break;
				}

				const width = decoration.options.overviewRuler.position === NotebookOverviewRulerLane.Full ? laneWidth * 3 : laneWidth;

				ctx.fillStyle = fillStyle;

				const viewZoneHeight = (viewZoneInfo.height / scrollHeight) * ratio * height;
				consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): viewZoneHeight → ${viewZoneHeight}`);
				const viewZoneTop = (viewZoneInfo.top / scrollHeight) * ratio * height;
				consoleObservableLogger.debug(`_render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio}): viewZoneTop → ${viewZoneTop}`);

				ctx.fillRect(x, viewZoneTop, width, viewZoneHeight);
				consoleObservableLogger.debug(`<<< Exiting _render(ctx=${ctx},width=${width},height=${height},scrollHeight=${scrollHeight},ratio=${ratio})`);
			}
		}
	}
}
