/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { DomScrollableElement } from '../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { ResizableHTMLElement } from '../../../../base/browser/ui/resizable/resizable.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { SimpleCompletionItem } from './simpleCompletionItem.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { IMarkdownRendererService } from '../../../../platform/markdown/browser/markdownRenderer.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ISimpleSuggestWidgetFontInfo } from './simpleSuggestWidgetRenderer.js';

export function canExpandCompletionItem(item: SimpleCompletionItem | undefined): boolean {
	consoleObservableLogger.debug(`>>> Entering canExpandCompletionItem(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting canExpandCompletionItem(item=${item})`);
	return !!item && Boolean(item.completion.documentation || item.completion.detail && item.completion.detail !== item.completion.label);
}

export const SuggestDetailsClassName = 'suggest-details';

export const enum SimpleSuggestDetailsPlacement {
	East = 0,
	West = 1,
	South = 2,
	North = 3
}

export class SimpleSuggestDetailsWidget {

	readonly domNode: HTMLDivElement;

	private readonly _onDidClose = new Emitter<void>();
	readonly onDidClose: Event<void> = this._onDidClose.event;

	private readonly _onDidChangeContents = new Emitter<this>();
	readonly onDidChangeContents: Event<this> = this._onDidChangeContents.event;

	private readonly _close: HTMLElement;
	private readonly _scrollbar: DomScrollableElement;
	private readonly _body: HTMLElement;
	private readonly _header: HTMLElement;
	private readonly _type: HTMLElement;
	private readonly _docs: HTMLElement;
	private readonly _disposables = new DisposableStore();

	private readonly _renderDisposeable = this._disposables.add(new DisposableStore());
	private _borderWidth: number = 1;
	private _size = new dom.Dimension(330, 0);

	constructor(
		private readonly _getFontInfo: () => ISimpleSuggestWidgetFontInfo,
		onDidFontInfoChange: Event<void>,
		private readonly _getAdvancedExplainModeDetails: () => string | undefined,
		@IInstantiationService instaService: IInstantiationService,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
	) {
		this.domNode = dom.$('.suggest-details');
		this.domNode.classList.add('no-docs');

		this._body = dom.$('.body');

		this._scrollbar = new DomScrollableElement(this._body, {
			alwaysConsumeMouseWheel: true,
		});
		dom.append(this.domNode, this._scrollbar.getDomNode());
		this._disposables.add(this._scrollbar);

		this._header = dom.append(this._body, dom.$('.header'));
		this._close = dom.append(this._header, dom.$('span' + ThemeIcon.asCSSSelector(Codicon.close)));
		this._close.title = nls.localize('details.close', "Close");
		this._close.role = 'button';
		this._close.tabIndex = -1;
		this._type = dom.append(this._header, dom.$('p.type'));

		this._docs = dom.append(this._body, dom.$('p.docs'));

		this._configureFont();

		this._disposables.add(onDidFontInfoChange(() => this._configureFont()));
	}

	private _configureFont(): void {
		consoleObservableLogger.debug('>>> Entering _configureFont()');
		const fontInfo = this._getFontInfo();
		consoleObservableLogger.debug(`_configureFont(): fontInfo → ${fontInfo}`);
		const fontFamily = fontInfo.fontFamily;

		const fontSize = fontInfo.fontSize;
		const lineHeight = fontInfo.lineHeight;
		const fontWeight = fontInfo.fontWeight;
		const fontSizePx = `${fontSize}px`;
		const lineHeightPx = `${lineHeight}px`;

		this.domNode.style.fontSize = fontSizePx;
		this.domNode.style.lineHeight = `${lineHeight / fontSize}`;
		this.domNode.style.fontWeight = fontWeight;
		// this.domNode.style.fontFeatureSettings = fontInfo.fontFeatureSettings;
		this._type.style.fontFamily = fontFamily;
		this._close.style.height = lineHeightPx;
		consoleObservableLogger.debug('<<< Exiting _configureFont()');
		this._close.style.width = lineHeightPx;

	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		this._onDidClose.dispose();
		this._onDidChangeContents.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	getLayoutInfo() {
		consoleObservableLogger.debug('>>> Entering getLayoutInfo()');
		const lineHeight = this._getFontInfo().lineHeight;
		const borderWidth = this._borderWidth;
		consoleObservableLogger.debug(`getLayoutInfo(): lineHeight → ${lineHeight}`);
		const borderHeight = borderWidth * 2;
		consoleObservableLogger.debug('<<< Exiting getLayoutInfo()');
		return {
			lineHeight,
			borderWidth,
			borderHeight,
			verticalPadding: 22,
			horizontalPadding: 14
		};
	}

	renderLoading(): void {
		consoleObservableLogger.debug('>>> Entering renderLoading()');
		this._type.textContent = nls.localize('loading', "Loading...");
		this._docs.textContent = '';
		this.domNode.classList.remove('no-docs', 'no-type');
		this.layout(this.size.width, this.getLayoutInfo().lineHeight * 2);
		this._onDidChangeContents.fire(this);
		consoleObservableLogger.debug('<<< Exiting renderLoading()');
	}

	renderItem(item: SimpleCompletionItem, explainMode: boolean): void {
		this._renderDisposeable.clear();

		let { detail, documentation } = item.completion;

		let md = '';
		consoleObservableLogger.debug(`renderItem(item=${item},explainMode=${explainMode}): md → ${md}`);

		if (explainMode) {
			consoleObservableLogger.debug(`>>> Entering renderItem(item=${item},explainMode=${explainMode})`);
			md += `score: ${item.score[0]}\n`;
			md += `prefix: ${item.word ?? '(no prefix)'}\n`;
			const vs = item.completion.replacementRange;
			md += `valueSelection: ${vs ? `[${vs[0]}, ${vs[1]}]` : 'undefined'}\n`;
			md += `index: ${item.idx}\n`;
			if (this._getAdvancedExplainModeDetails) {
				const advancedDetails = this._getAdvancedExplainModeDetails();
				consoleObservableLogger.debug(`renderItem(item=${item},explainMode=${explainMode}): advancedDetails → ${advancedDetails}`);
				if (advancedDetails) {
					md += `${advancedDetails}\n`;
				}
			}
			detail = `Provider: ${item.completion.provider}`;
			consoleObservableLogger.debug(`<<< Exiting renderItem(item=${item},explainMode=${explainMode})`);
			documentation = new MarkdownString().appendCodeblock('empty', md);
		}

		const hasDetail = typeof detail === 'string' ? detail.trim().length > 0 : !!detail;
		consoleObservableLogger.debug(`renderItem(item=${item},explainMode=${explainMode}): hasDetail → ${hasDetail}`);
		const hasDocs = typeof documentation === 'string'
			? documentation.trim().length > 0
			: !!(documentation && documentation.value?.trim().length > 0);

		consoleObservableLogger.debug(`renderItem(item=${item},explainMode=${explainMode}): hasDocs → ${hasDocs}`);
		const updateSize = () => {
			consoleObservableLogger.debug('>>> Entering updateSize()');
			this.layout(this._size.width, this._type.clientHeight + this._docs.clientHeight);
			this._onDidChangeContents.fire(this);
			consoleObservableLogger.debug('<<< Exiting updateSize()');
		};

		if (!explainMode && (!canExpandCompletionItem(item) || (!hasDetail && !hasDocs))) {
			this.clearContents();
			return;
		}

		this.domNode.classList.remove('no-docs', 'no-type');

		// --- details

		if (hasDetail && detail) {
			const cappedDetail = detail.length > 100000 ? `${detail.substr(0, 100000)}…` : detail;
			consoleObservableLogger.debug(`renderItem(item=${item},explainMode=${explainMode}): cappedDetail → ${cappedDetail}`);
			this._type.textContent = cappedDetail;
			this._type.title = cappedDetail;
			dom.show(this._type);
			this._type.classList.toggle('auto-wrap', !/\r?\n^\s+/gmi.test(cappedDetail));
		} else {
			dom.clearNode(this._type);
			this._type.title = '';
			dom.hide(this._type);
			this.domNode.classList.add('no-type');
		}

		// // --- documentation

		dom.clearNode(this._docs);
		if (hasDocs && typeof documentation === 'string') {
			this._docs.classList.remove('markdown-docs');
			this._docs.textContent = documentation;

		} else if (hasDocs && documentation && typeof documentation !== 'string') {
			this._docs.classList.add('markdown-docs');
			dom.clearNode(this._docs);
			const renderedContents = this.markdownRendererService.render(documentation, {
				asyncRenderCallback: () => {
					updateSize();
				}
			});
			this._docs.appendChild(renderedContents.element);
			consoleObservableLogger.debug(`renderItem(item=${item},explainMode=${explainMode}): renderedContents → ${renderedContents}`);
			this._renderDisposeable.add(renderedContents);
		} else {
			this._docs.classList.remove('markdown-docs');
		}

		this.domNode.classList.toggle('detail-and-doc', hasDetail && hasDocs);

		this.domNode.style.userSelect = 'text';
		this.domNode.tabIndex = -1;

		this._close.onmousedown = e => {
			e.preventDefault();
			e.stopPropagation();
		};
		this._close.onclick = e => {
			e.preventDefault();
			e.stopPropagation();
			this._onDidClose.fire();
		};

		this._body.scrollTop = 0;

		updateSize();
	}

	clearContents() {
		consoleObservableLogger.debug('>>> Entering clearContents()');
		this.domNode.classList.add('no-docs');
		this._type.textContent = '';
		this._docs.textContent = '';
		consoleObservableLogger.debug('<<< Exiting clearContents()');
	}

	get isEmpty(): boolean {
		return this.domNode.classList.contains('no-docs');
	}

	get size() {
		consoleObservableLogger.debug('>>> Entering size()');
		consoleObservableLogger.debug('<<< Exiting size()');
		return this._size;
	}

	layout(width: number, height: number): void {
		const newSize = new dom.Dimension(width, height);
		if (!dom.Dimension.equals(newSize, this._size)) {
			consoleObservableLogger.debug(`>>> Entering layout(width=${width},height=${height})`);
			this._size = newSize;
			dom.size(this.domNode, width, height);
			consoleObservableLogger.debug(`layout(width=${width},height=${height}): this._size → ${this._size}`);
		}
		this._scrollbar.scanDomNode();
	}

	scrollDown(much = 8): void {
		consoleObservableLogger.debug(`>>> Entering scrollDown(much=${much})`);
		this._body.scrollTop += much;
		consoleObservableLogger.debug(`<<< Exiting scrollDown(much=${much})`);
	}

	scrollUp(much = 8): void {
		consoleObservableLogger.debug(`>>> Entering scrollUp(much=${much})`);
		this._body.scrollTop -= much;
		consoleObservableLogger.debug(`<<< Exiting scrollUp(much=${much})`);
	}

	scrollTop(): void {
		consoleObservableLogger.debug('>>> Entering scrollTop()');
		this._body.scrollTop = 0;
		consoleObservableLogger.debug('<<< Exiting scrollTop()');
	}

	scrollBottom(): void {
		consoleObservableLogger.debug('>>> Entering scrollBottom()');
		this._body.scrollTop = this._body.scrollHeight;
		consoleObservableLogger.debug('<<< Exiting scrollBottom()');
	}

	pageDown(): void {
		consoleObservableLogger.debug('>>> Entering pageDown()');
		this.scrollDown(80);
		consoleObservableLogger.debug('<<< Exiting pageDown()');
	}

	pageUp(): void {
		consoleObservableLogger.debug('>>> Entering pageUp()');
		this.scrollUp(80);
		consoleObservableLogger.debug('<<< Exiting pageUp()');
	}

	set borderWidth(width: number) {
		consoleObservableLogger.debug(`>>> Entering borderWidth(width=${width})`);
		this._borderWidth = width;
		consoleObservableLogger.debug(`<<< Exiting borderWidth(width=${width})`);
		consoleObservableLogger.debug('>>> Entering borderWidth()');
		consoleObservableLogger.debug('<<< Exiting borderWidth()');
	}

	get borderWidth() {
		return this._borderWidth;
	}

	focus() {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.domNode.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}
}

export class SimpleSuggestDetailsOverlay {

	private readonly _disposables = new DisposableStore();
	private readonly _resizable: ResizableHTMLElement;

	private _added: boolean = false;
	private _anchorBox?: dom.IDomNodePagePosition;
	// private _preferAlignAtTop: boolean = true;
	private _userSize?: dom.Dimension;
	private _topLeft?: TopLeftPosition;
	private readonly _preventPlacements?: ReadonlySet<SimpleSuggestDetailsPlacement>;

	constructor(
		readonly widget: SimpleSuggestDetailsWidget,
		private _container: HTMLElement,
		preventPlacements?: readonly SimpleSuggestDetailsPlacement[]
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(widget=${widget},_container=${_container},preventPlacements=${preventPlacements})`);

		this._resizable = this._disposables.add(new ResizableHTMLElement());
		this._resizable.domNode.classList.add('suggest-details-container');
		this._resizable.domNode.appendChild(widget.domNode);
		this._resizable.enableSashes(false, true, true, false);
		this._preventPlacements = preventPlacements && preventPlacements.length ? new Set(preventPlacements) : undefined;

		let topLeftNow: TopLeftPosition | undefined;
		let sizeNow: dom.Dimension | undefined;
		let deltaTop: number = 0;
		let deltaLeft: number = 0;
		this._disposables.add(this._resizable.onDidWillResize(() => {
			topLeftNow = this._topLeft;
			sizeNow = this._resizable.size;
		}));

		this._disposables.add(this._resizable.onDidResize(e => {
			if (topLeftNow && sizeNow) {
				this.widget.layout(e.dimension.width, e.dimension.height);

				let updateTopLeft = false;
				consoleObservableLogger.debug(`constructor(widget=${widget},_container=${_container},preventPlacements=${preventPlacements}): updateTopLeft → ${updateTopLeft}`);
				if (e.west) {
					deltaLeft = sizeNow.width - e.dimension.width;
					updateTopLeft = true;
				}
				if (e.north) {
					deltaTop = sizeNow.height - e.dimension.height;
					updateTopLeft = true;
				}
				if (updateTopLeft) {
					this._applyTopLeft({
						top: topLeftNow.top + deltaTop,
						left: topLeftNow.left + deltaLeft,
					});
				}
			}
			if (e.done) {
				topLeftNow = undefined;
				sizeNow = undefined;
				deltaTop = 0;
				deltaLeft = 0;
				this._userSize = e.dimension;
			}
		}));

		this._disposables.add(this.widget.onDidChangeContents(() => {
			if (this._anchorBox) {
				consoleObservableLogger.debug(`constructor(widget=${widget},_container=${_container},preventPlacements=${preventPlacements}): this._userSize → ${this._userSize}`);
				this._placeAtAnchor(this._anchorBox, this._userSize ?? this.widget.size);
				consoleObservableLogger.debug(`<<< Exiting constructor(widget=${widget},_container=${_container},preventPlacements=${preventPlacements})`);
			}
		}));
	}

	dispose(): void {
		this.widget.dispose();
		this._disposables.dispose();
		this.hide();
	}

	getId(): string {
		consoleObservableLogger.debug('>>> Entering getId()');
		consoleObservableLogger.debug('<<< Exiting getId()');
		return 'suggest.details';
	}

	getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._resizable.domNode;
	}

	show(): void {
		if (!this._added) {
			consoleObservableLogger.debug('>>> Entering show()');
			this._container.appendChild(this._resizable.domNode);
			this._added = true;
			consoleObservableLogger.debug(`show(): this._added → ${this._added}`);
		}
	}

	hide(sessionEnded: boolean = false): void {
		this._resizable.clearSashHoverState();

		if (this._added) {
			consoleObservableLogger.debug(`>>> Entering hide(sessionEnded=${sessionEnded})`);
			this._container.removeChild(this._resizable.domNode);
			this._added = false;
			this._anchorBox = undefined;
			consoleObservableLogger.debug(`hide(sessionEnded=${sessionEnded}): this._added → ${this._added}`);
			// this._topLeft = undefined;
		}
		if (sessionEnded) {
			consoleObservableLogger.debug(`hide(sessionEnded=${sessionEnded}): this._anchorBox → ${this._anchorBox}`);
			this._userSize = undefined;
			this.widget.clearContents();
			consoleObservableLogger.debug(`hide(sessionEnded=${sessionEnded}): this._userSize → ${this._userSize}`);
		}
	}

	placeAtAnchor(anchor: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering placeAtAnchor(anchor=${anchor})`);
		const anchorBox = anchor.getBoundingClientRect();
		this._anchorBox = anchorBox;
		consoleObservableLogger.debug(`placeAtAnchor(anchor=${anchor}): anchorBox → ${anchorBox}`);
		this.widget.layout(this._resizable.size.width, this._resizable.size.height);
		this._placeAtAnchor(this._anchorBox, this._userSize ?? this.widget.size);
		consoleObservableLogger.debug(`placeAtAnchor(anchor=${anchor}): this._anchorBox → ${this._anchorBox}`);
	}

	_placeAtAnchor(anchorBox: dom.IDomNodePagePosition, size: dom.Dimension) {
		consoleObservableLogger.debug(`>>> Entering _placeAtAnchor(anchorBox=${anchorBox},size=${size})`);
		const bodyBox = dom.getClientArea(this.getDomNode().ownerDocument.body);

		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): bodyBox → ${bodyBox}`);
		const info = this.widget.getLayoutInfo();
		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): info → ${info}`);

		const defaultMinSize = new dom.Dimension(220, 2 * info.lineHeight);
		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): defaultMinSize → ${defaultMinSize}`);
		const defaultTop = anchorBox.top;

		type Placement = { top: number; left: number; fit: number; maxSizeTop: dom.Dimension; maxSizeBottom: dom.Dimension; minSize: dom.Dimension };

		// EAST
		const eastPlacement: Placement = (function () {
			const width = bodyBox.width - (anchorBox.left + anchorBox.width + info.borderWidth + info.horizontalPadding);
			const left = -info.borderWidth + anchorBox.left + anchorBox.width;
			consoleObservableLogger.debug(`>>> Entering function(left=${left})`);
			const maxSizeTop = new dom.Dimension(width, bodyBox.height - anchorBox.top - info.borderHeight - info.verticalPadding);
			const maxSizeBottom = maxSizeTop.with(undefined, anchorBox.top + anchorBox.height - info.borderHeight - info.verticalPadding);
			consoleObservableLogger.debug(`<<< Exiting function(left=${left})`);
			return { top: defaultTop, left, fit: width - size.width, maxSizeTop, maxSizeBottom, minSize: defaultMinSize.with(Math.min(width, defaultMinSize.width)) };
		})();

		// WEST
		const westPlacement: Placement = (function () {
			const width = anchorBox.left - info.borderWidth - info.horizontalPadding;
			const left = Math.max(info.horizontalPadding, anchorBox.left - size.width - info.borderWidth);
			const maxSizeTop = new dom.Dimension(width, bodyBox.height - anchorBox.top - info.borderHeight - info.verticalPadding);
			consoleObservableLogger.debug(`function(width=${width}): maxSizeTop → ${maxSizeTop}`);
			const maxSizeBottom = maxSizeTop.with(undefined, anchorBox.top + anchorBox.height - info.borderHeight - info.verticalPadding);
			return { top: defaultTop, left, fit: width - size.width, maxSizeTop, maxSizeBottom, minSize: defaultMinSize.with(Math.min(width, defaultMinSize.width)) };
		})();

		// SOUTH
		const southPlacement: Placement = (function () {
			const left = anchorBox.left;
			const top = -info.borderWidth + anchorBox.top + anchorBox.height;
			const maxSizeBottom = new dom.Dimension(anchorBox.width - info.borderHeight, bodyBox.height - anchorBox.top - anchorBox.height - info.verticalPadding);
			consoleObservableLogger.debug(`function(left=${left}): maxSizeBottom → ${maxSizeBottom}`);
			return { top, left, fit: maxSizeBottom.height - size.height, maxSizeBottom, maxSizeTop: maxSizeBottom, minSize: defaultMinSize.with(maxSizeBottom.width) };
		})();

		// NORTH
		const northPlacement: Placement = (function () {
			const width = Math.max(anchorBox.width - info.borderHeight, 0);
			consoleObservableLogger.debug(`function(width=${width}): width → ${width}`);
			const left = anchorBox.left;
			consoleObservableLogger.debug(`function(width=${width}): left → ${left}`);
			const maxHeightAbove = Math.max(anchorBox.top - info.verticalPadding, 0);
			consoleObservableLogger.debug(`function(width=${width}): maxHeightAbove → ${maxHeightAbove}`);
			const heightForTop = Math.min(size.height, maxHeightAbove);
			consoleObservableLogger.debug(`function(width=${width}): heightForTop → ${heightForTop}`);
			const top = anchorBox.top - info.borderWidth - heightForTop;
			const maxSize = new dom.Dimension(width, Math.max(maxHeightAbove, 0));
			consoleObservableLogger.debug(`function(width=${width}): maxSize → ${maxSize}`);
			return { top, left, fit: maxSize.height - size.height, maxSizeTop: maxSize, maxSizeBottom: maxSize, minSize: defaultMinSize.with(maxSize.width) };
		})();

		// take first placement that fits or the first with "least bad" fit
		const placementEntries: [SimpleSuggestDetailsPlacement, Placement][] = [
			[SimpleSuggestDetailsPlacement.East, eastPlacement],
			[SimpleSuggestDetailsPlacement.South, southPlacement],
			[SimpleSuggestDetailsPlacement.North, northPlacement],
			[SimpleSuggestDetailsPlacement.West, westPlacement]
		];
		const orientations = (this._preventPlacements
			? placementEntries.filter(([direction]) => !this._preventPlacements!.has(direction))
			: placementEntries).map(([, entry]) => entry);
		const candidates = orientations.length ? orientations : placementEntries.map(([, entry]) => entry);
		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): candidates → ${candidates}`);
		const placement = candidates.find(p => p.fit >= 0)
			?? candidates.reduce<Placement | undefined>((best, current) => !best || current.fit > best.fit ? current : best, undefined)
			?? eastPlacement;

		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): placement → ${placement}`);
		// top/bottom placement
		const bottom = anchorBox.top + anchorBox.height - info.borderHeight;
		let alignAtTop: boolean;
		let height = size.height;
		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): height → ${height}`);
		const maxHeight = Math.max(placement.maxSizeTop.height, placement.maxSizeBottom.height);
		consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): maxHeight → ${maxHeight}`);
		if (height > maxHeight) {
			height = maxHeight;
		}
		let maxSize: dom.Dimension;
		// if (preferAlignAtTop) {
		if (height <= placement.maxSizeTop.height) {
			alignAtTop = true;
			maxSize = placement.maxSizeTop;
		} else {
			alignAtTop = false;
			maxSize = placement.maxSizeBottom;
		}
		// } else {
		// 	if (height <= placement.maxSizeBottom.height) {
		// 		alignAtTop = false;
		// 		maxSize = placement.maxSizeBottom;
		// 	} else {
		// 		alignAtTop = true;
		// 		maxSize = placement.maxSizeTop;
		// 	}
		// }

		let { top, left } = placement;
		if (!alignAtTop && height > anchorBox.height) {
			top = bottom - height;
		}
		const editorDomNode = this._container;
		if (editorDomNode) {
			// get bounding rectangle of the suggest widget relative to the editor
			const editorBoundingBox = editorDomNode.getBoundingClientRect();
			consoleObservableLogger.debug(`_placeAtAnchor(anchorBox=${anchorBox},size=${size}): editorBoundingBox → ${editorBoundingBox}`);
			top -= editorBoundingBox.top;
			left -= editorBoundingBox.left;
		}
		this._applyTopLeft({ left, top });

		this._resizable.enableSashes(!alignAtTop, placement === eastPlacement, alignAtTop, placement !== eastPlacement);

		this._resizable.minSize = placement.minSize;
		this._resizable.maxSize = maxSize;
		this._resizable.layout(height, Math.min(maxSize.width, size.width));
		this.widget.layout(this._resizable.size.width, this._resizable.size.height);
		consoleObservableLogger.debug(`<<< Exiting _placeAtAnchor(anchorBox=${anchorBox},size=${size})`);
	}

	private _applyTopLeft(topLeft: { left: number; top: number }): void {
		consoleObservableLogger.debug(`>>> Entering _applyTopLeft(topLeft=${topLeft})`);
		this._topLeft = topLeft;
		// this._editor.layoutOverlayWidget(this);
		this._resizable.domNode.style.top = `${topLeft.top}px`;
		consoleObservableLogger.debug(`_applyTopLeft(topLeft=${topLeft}): this._topLeft → ${this._topLeft}`);
		this._resizable.domNode.style.left = `${topLeft.left}px`;
		this._resizable.domNode.style.position = 'absolute';
		consoleObservableLogger.debug(`<<< Exiting _applyTopLeft(topLeft=${topLeft})`);
	}
}

interface TopLeftPosition {
	top: number;
	left: number;
}
