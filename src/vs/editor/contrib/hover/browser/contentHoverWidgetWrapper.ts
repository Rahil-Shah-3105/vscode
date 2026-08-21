/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor, IEditorMouseEvent, MouseTargetType } from '../../../browser/editorBrowser.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { Range } from '../../../common/core/range.js';
import { TokenizationRegistry } from '../../../common/languages.js';
import { HoverOperation, HoverResult, HoverStartMode, HoverStartSource } from './hoverOperation.js';
import { HoverAnchor, HoverParticipantRegistry, HoverRangeAnchor, IEditorHoverContext, IEditorHoverParticipant, IHoverPart, IHoverWidget } from './hoverTypes.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { HoverVerbosityAction } from '../../../common/standalone/standaloneEnums.js';
import { ContentHoverWidget } from './contentHoverWidget.js';
import { ContentHoverComputer, ContentHoverComputerOptions } from './contentHoverComputer.js';
import { ContentHoverResult } from './contentHoverTypes.js';
import { Emitter } from '../../../../base/common/event.js';
import { RenderedContentHover } from './contentHoverRendered.js';
import { isMousePositionWithinElement } from './hoverUtils.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';

export class ContentHoverWidgetWrapper extends Disposable implements IHoverWidget {

	private _currentResult: ContentHoverResult | null = null;
	private readonly _renderedContentHover = this._register(new MutableDisposable<RenderedContentHover>());

	private readonly _contentHoverWidget: ContentHoverWidget;
	private readonly _participants: IEditorHoverParticipant[];
	private readonly _hoverOperation: HoverOperation<ContentHoverComputerOptions, IHoverPart>;

	private readonly _onContentsChanged = this._register(new Emitter<void>());
	public readonly onContentsChanged = this._onContentsChanged.event;

	constructor(
		private readonly _editor: ICodeEditor,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@IHoverService private readonly _hoverService: IHoverService,
		@IClipboardService private readonly _clipboardService: IClipboardService
	) {
		super();
		this._contentHoverWidget = this._register(this._instantiationService.createInstance(ContentHoverWidget, this._editor));
		this._participants = this._initializeHoverParticipants();
		this._hoverOperation = this._register(new HoverOperation(this._editor, new ContentHoverComputer(this._editor, this._participants)));
		this._registerListeners();
	}

	private _initializeHoverParticipants(): IEditorHoverParticipant[] {
		const participants: IEditorHoverParticipant[] = [];
		for (const participant of HoverParticipantRegistry.getAll()) {
			consoleObservableLogger.debug('>>> Entering _initializeHoverParticipants()');
			const participantInstance = this._instantiationService.createInstance(participant, this._editor);
			participants.push(participantInstance);
			consoleObservableLogger.debug('<<< Exiting _initializeHoverParticipants()');
			consoleObservableLogger.debug(`_initializeHoverParticipants(): participantInstance → ${participantInstance}`);
		}
		participants.sort((p1, p2) => p1.hoverOrdinal - p2.hoverOrdinal);
		this._register(this._contentHoverWidget.onDidResize(() => {
			this._participants.forEach(participant => participant.handleResize?.());
		}));
		this._register(this._contentHoverWidget.onDidScroll((e) => {
			this._participants.forEach(participant => participant.handleScroll?.(e));
		}));
		this._register(this._contentHoverWidget.onContentsChanged(() => {
			this._participants.forEach(participant => participant.handleContentsChanged?.());
		}));
		consoleObservableLogger.debug('>>> Entering onContentsChanged()');
		consoleObservableLogger.debug('<<< Exiting onContentsChanged()');
		return participants;
	}

	private _registerListeners(): void {
		this._register(this._hoverOperation.onResult((result) => {
			consoleObservableLogger.debug('>>> Entering _registerListeners()');
			const messages = (result.hasLoadingMessage ? this._addLoadingMessage(result) : result.value);
			this._withResult(new ContentHoverResult(messages, result.isComplete, result.options));
			consoleObservableLogger.debug('<<< Exiting _registerListeners()');
			consoleObservableLogger.debug(`_registerListeners(): messages → ${messages}`);
		}));
		const contentHoverWidgetNode = this._contentHoverWidget.getDomNode();
		consoleObservableLogger.debug(`_registerListeners(): contentHoverWidgetNode → ${contentHoverWidgetNode}`);
		this._register(dom.addStandardDisposableListener(contentHoverWidgetNode, 'keydown', (e) => {
			if (e.equals(KeyCode.Escape)) {
				this.hide();
			}
		}));
		this._register(dom.addStandardDisposableListener(contentHoverWidgetNode, 'mouseleave', (e) => {
			this._onMouseLeave(e);
		}));
		this._register(TokenizationRegistry.onDidChange(() => {
			if (this._contentHoverWidget.position && this._currentResult) {
				this._setCurrentResult(this._currentResult); // render again
			}
		}));
		this._register(this._contentHoverWidget.onContentsChanged(() => {
			this._onContentsChanged.fire();
		}));
	}

	/**
	 * Returns true if the hover shows now or will show.
	 */
	private _startShowingOrUpdateHover(
		anchor: HoverAnchor | null,
		mode: HoverStartMode,
		source: HoverStartSource,
		focus: boolean,
		mouseEvent: IEditorMouseEvent | null
	): boolean {
		const contentHoverIsVisible = this._contentHoverWidget.position && this._currentResult;
		if (!contentHoverIsVisible) {
			if (anchor) {
				this._startHoverOperationIfNecessary(anchor, mode, source, focus, false);
				return true;
			}
			return false;
		}
		const isHoverSticky = this._editor.getOption(EditorOption.hover).sticky;
		const isMouseGettingCloser = mouseEvent && this._contentHoverWidget.isMouseGettingCloser(mouseEvent.event.posx, mouseEvent.event.posy);
		const isHoverStickyAndIsMouseGettingCloser = isHoverSticky && isMouseGettingCloser;
		// The mouse is getting closer to the hover, so we will keep the hover untouched
		// But we will kick off a hover update at the new anchor, insisting on keeping the hover visible.
		if (isHoverStickyAndIsMouseGettingCloser) {
			if (anchor) {
				this._startHoverOperationIfNecessary(anchor, mode, source, focus, true);
			}
			return true;
		}
		// If mouse is not getting closer and anchor not defined, hide the hover
		if (!anchor) {
			this._setCurrentResult(null);
			return false;
		}
		// If mouse if not getting closer and anchor is defined, and the new anchor is the same as the previous anchor
		const currentAnchorEqualsPreviousAnchor = this._currentResult && this._currentResult.options.anchor.equals(anchor);
		if (currentAnchorEqualsPreviousAnchor) {
			return true;
		}
		// If mouse if not getting closer and anchor is defined, and the new anchor is not compatible with the previous anchor
		const currentAnchorCompatibleWithPreviousAnchor = this._currentResult && anchor.canAdoptVisibleHover(this._currentResult.options.anchor, this._contentHoverWidget.position);
		if (!currentAnchorCompatibleWithPreviousAnchor) {
			this._setCurrentResult(null);
			this._startHoverOperationIfNecessary(anchor, mode, source, focus, false);
			return true;
		}
		// We aren't getting any closer to the hover, so we will filter existing results
		// and keep those which also apply to the new anchor.
		if (this._currentResult) {
			this._setCurrentResult(this._currentResult.filter(anchor));
		}
		this._startHoverOperationIfNecessary(anchor, mode, source, focus, false);
		consoleObservableLogger.debug(`<<< Exiting _startShowingOrUpdateHover(anchor=${anchor},mode=${mode},source=${source},focus=${focus},mouseEvent=${mouseEvent})`);
		return true;
	}

	private _startHoverOperationIfNecessary(anchor: HoverAnchor, mode: HoverStartMode, source: HoverStartSource, shouldFocus: boolean, insistOnKeepingHoverVisible: boolean): void {
		const currentAnchorEqualToPreviousHover = this._hoverOperation.options && this._hoverOperation.options.anchor.equals(anchor);
		if (currentAnchorEqualToPreviousHover) {
			return;
		}
		this._hoverOperation.cancel();
		const contentHoverComputerOptions: ContentHoverComputerOptions = {
			anchor,
			source,
			shouldFocus,
			insistOnKeepingHoverVisible
		};
		this._hoverOperation.start(mode, contentHoverComputerOptions);
	}

	private _setCurrentResult(hoverResult: ContentHoverResult | null): void {
		let currentHoverResult = hoverResult;
		consoleObservableLogger.debug(`_setCurrentResult(hoverResult=${hoverResult}): currentHoverResult → ${currentHoverResult}`);
		const currentResultEqualToPreviousResult = this._currentResult === currentHoverResult;
		if (currentResultEqualToPreviousResult) {
			consoleObservableLogger.debug(`>>> Entering _setCurrentResult(hoverResult=${hoverResult})`);
			consoleObservableLogger.debug(`<<< Exiting _setCurrentResult(hoverResult=${hoverResult})`);
			return;
		}
		const currentHoverResultIsEmpty = currentHoverResult && currentHoverResult.hoverParts.length === 0;
		if (currentHoverResultIsEmpty) {
			currentHoverResult = null;
		}
		this._currentResult = currentHoverResult;
		if (this._currentResult) {
			consoleObservableLogger.debug(`_setCurrentResult(hoverResult=${hoverResult}): this._currentResult → ${this._currentResult}`);
			this._showHover(this._currentResult);
		} else {
			this._hideHover();
		}
	}

	private _addLoadingMessage(hoverResult: HoverResult<ContentHoverComputerOptions, IHoverPart>): IHoverPart[] {
		for (const participant of this._participants) {
			consoleObservableLogger.debug(`>>> Entering _addLoadingMessage(hoverResult=${hoverResult})`);
			if (!participant.createLoadingMessage) {
				continue;
			}
			const loadingMessage = participant.createLoadingMessage(hoverResult.options.anchor);
			consoleObservableLogger.debug(`_addLoadingMessage(hoverResult=${hoverResult}): loadingMessage → ${loadingMessage}`);
			if (!loadingMessage) {
				continue;
			consoleObservableLogger.debug(`<<< Exiting _addLoadingMessage(hoverResult=${hoverResult})`);
			}
			return hoverResult.value.slice(0).concat([loadingMessage]);
		}
		return hoverResult.value;
	}

	private _withResult(hoverResult: ContentHoverResult): void {
		const previousHoverIsVisibleWithCompleteResult = this._contentHoverWidget.position && this._currentResult && this._currentResult.isComplete;
		if (!previousHoverIsVisibleWithCompleteResult) {
			consoleObservableLogger.debug(`>>> Entering _withResult(hoverResult=${hoverResult})`);
			consoleObservableLogger.debug(`<<< Exiting _withResult(hoverResult=${hoverResult})`);
			this._setCurrentResult(hoverResult);
		}
		// The hover is visible with a previous complete result.
		const isCurrentHoverResultComplete = hoverResult.isComplete;
		if (!isCurrentHoverResultComplete) {
			// Instead of rendering the new partial result, we wait for the result to be complete.
			return;
		}
		const currentHoverResultIsEmpty = hoverResult.hoverParts.length === 0;
		const insistOnKeepingPreviousHoverVisible = hoverResult.options.insistOnKeepingHoverVisible;
		const shouldKeepPreviousHoverVisible = currentHoverResultIsEmpty && insistOnKeepingPreviousHoverVisible;
		if (shouldKeepPreviousHoverVisible) {
			// The hover would now hide normally, so we'll keep the previous messages
			return;
		}
		this._setCurrentResult(hoverResult);
	}

	private _showHover(hoverResult: ContentHoverResult): void {
		const context = this._getHoverContext();
		consoleObservableLogger.debug(`_showHover(hoverResult=${hoverResult}): context → ${context}`);
		this._renderedContentHover.value = new RenderedContentHover(this._editor, hoverResult, this._participants, context, this._keybindingService, this._hoverService, this._clipboardService);
		if (this._renderedContentHover.value.domNodeHasChildren) {
			consoleObservableLogger.debug(`>>> Entering _showHover(hoverResult=${hoverResult})`);
			consoleObservableLogger.debug(`<<< Exiting _showHover(hoverResult=${hoverResult})`);
			this._contentHoverWidget.show(this._renderedContentHover.value);
		} else {
			this._renderedContentHover.clear();
		}
	}

	private _hideHover(): void {
		consoleObservableLogger.debug('>>> Entering _hideHover()');
		this._contentHoverWidget.hide();
		this._participants.forEach(participant => participant.handleHide?.());
		consoleObservableLogger.debug('<<< Exiting _hideHover()');
	}

	private _getHoverContext(): IEditorHoverContext {
		const hide = () => {
			consoleObservableLogger.debug('>>> Entering _getHoverContext()');
			this.hide();
			consoleObservableLogger.debug('<<< Exiting _getHoverContext()');
			consoleObservableLogger.debug('>>> Entering hide()');
		};
		const onContentsChanged = () => {
			this._contentHoverWidget.handleContentsChanged();
		};
		const setMinimumDimensions = (dimensions: dom.Dimension) => {
			consoleObservableLogger.debug(`>>> Entering setMinimumDimensions(dimensions=${dimensions})`);
			this._contentHoverWidget.setMinimumDimensions(dimensions);
			consoleObservableLogger.debug(`<<< Exiting setMinimumDimensions(dimensions=${dimensions})`);
		};
		const focus = () => this.focus();
		return { hide, onContentsChanged, setMinimumDimensions, focus };
	}


	public showsOrWillShow(mouseEvent: IEditorMouseEvent): boolean {
		const isContentWidgetResizing = this._contentHoverWidget.isResizing;
		if (isContentWidgetResizing) {
			consoleObservableLogger.debug(`>>> Entering showsOrWillShow(mouseEvent=${mouseEvent})`);
			consoleObservableLogger.debug(`<<< Exiting showsOrWillShow(mouseEvent=${mouseEvent})`);
			return true;
		}
		if (this._isMouseOnCodeActionWidget(mouseEvent)) {
			return true;
		}
		const anchorCandidates: HoverAnchor[] = this._findHoverAnchorCandidates(mouseEvent);
		const anchorCandidatesExist = anchorCandidates.length > 0;
		if (!anchorCandidatesExist) {
			return this._startShowingOrUpdateHover(null, HoverStartMode.Delayed, HoverStartSource.Mouse, false, mouseEvent);
		}
		const anchor = anchorCandidates[0];
		return this._startShowingOrUpdateHover(anchor, HoverStartMode.Delayed, HoverStartSource.Mouse, false, mouseEvent);
	}

	private _findHoverAnchorCandidates(mouseEvent: IEditorMouseEvent): HoverAnchor[] {
		const anchorCandidates: HoverAnchor[] = [];
		for (const participant of this._participants) {
			consoleObservableLogger.debug(`>>> Entering _findHoverAnchorCandidates(mouseEvent=${mouseEvent})`);
			if (!participant.suggestHoverAnchor) {
				continue;
			}
			const anchor = participant.suggestHoverAnchor(mouseEvent);
			consoleObservableLogger.debug(`_findHoverAnchorCandidates(mouseEvent=${mouseEvent}): anchor → ${anchor}`);
			if (!anchor) {
				continue;
			}
			consoleObservableLogger.debug(`<<< Exiting _findHoverAnchorCandidates(mouseEvent=${mouseEvent})`);
			anchorCandidates.push(anchor);
		}
		const target = mouseEvent.target;
		switch (target.type) {
			case MouseTargetType.CONTENT_TEXT: {
				anchorCandidates.push(new HoverRangeAnchor(0, target.range, mouseEvent.event.posx, mouseEvent.event.posy));
				break;
			}
			case MouseTargetType.CONTENT_EMPTY: {
				const epsilon = this._editor.getOption(EditorOption.fontInfo).typicalHalfwidthCharacterWidth / 2;
				// Let hover kick in even when the mouse is technically in the empty area after a line, given the distance is small enough
				const mouseIsWithinLinesAndCloseToHover = !target.detail.isAfterLines
					&& typeof target.detail.horizontalDistanceToText === 'number'
					&& target.detail.horizontalDistanceToText < epsilon;
				if (!mouseIsWithinLinesAndCloseToHover) {
					consoleObservableLogger.debug(`_findHoverAnchorCandidates(mouseEvent=${mouseEvent}): epsilon → ${epsilon}`);
					break;
				}
				anchorCandidates.push(new HoverRangeAnchor(0, target.range, mouseEvent.event.posx, mouseEvent.event.posy));
				break;
			}
		}
		anchorCandidates.sort((a, b) => b.priority - a.priority);
		return anchorCandidates;
	}

	private _isMouseOnCodeActionWidget(mouseEvent: IEditorMouseEvent): boolean {
		const target = mouseEvent.event.browserEvent.target;
		if (target instanceof Element && !!target.closest('.action-widget')) {
			consoleObservableLogger.debug(`>>> Entering _isMouseOnCodeActionWidget(mouseEvent=${mouseEvent})`);
		consoleObservableLogger.debug(`<<< Exiting _isMouseOnCodeActionWidget(mouseEvent=${mouseEvent})`);
			return true;
		}
		return false;
	}

	private _onMouseLeave(e: MouseEvent): void {
		const editorDomNode = this._editor.getDomNode();
		consoleObservableLogger.debug(`_onMouseLeave(e=${e}): editorDomNode → ${editorDomNode}`);
		const isMousePositionOutsideOfEditor = !editorDomNode || !isMousePositionWithinElement(editorDomNode, e.x, e.y);
		consoleObservableLogger.debug(`_onMouseLeave(e=${e}): isMousePositionOutsideOfEditor → ${isMousePositionOutsideOfEditor}`);
		if (isMousePositionOutsideOfEditor) {
			consoleObservableLogger.debug(`>>> Entering _onMouseLeave(e=${e})`);
			this.hide();
			consoleObservableLogger.debug(`<<< Exiting _onMouseLeave(e=${e})`);
		}
	}

	public startShowingAtRange(range: Range, mode: HoverStartMode, source: HoverStartSource, focus: boolean): void {
		consoleObservableLogger.debug(`>>> Entering startShowingAtRange(range=${range},mode=${mode},source=${source},focus=${focus})`);
		this._startShowingOrUpdateHover(new HoverRangeAnchor(0, range, undefined, undefined), mode, source, focus, null);
		consoleObservableLogger.debug(`<<< Exiting startShowingAtRange(range=${range},mode=${mode},source=${source},focus=${focus})`);
	}

	public getWidgetContent(): string | undefined {
		const node = this._contentHoverWidget.getDomNode();
		consoleObservableLogger.debug(`getWidgetContent(): node → ${node}`);
		consoleObservableLogger.debug('>>> Entering getWidgetContent()');
		if (!node.textContent) {
		consoleObservableLogger.debug('<<< Exiting getWidgetContent()');
			return undefined;
		}
		return node.textContent;
	}

	public async updateHoverVerbosityLevel(action: HoverVerbosityAction, index: number, focus?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateHoverVerbosityLevel(action=${action},index=${index},focus=${focus})`);
		this._renderedContentHover.value?.updateHoverVerbosityLevel(action, index, focus);
		consoleObservableLogger.debug(`<<< Exiting updateHoverVerbosityLevel(action=${action},index=${index},focus=${focus})`);
	}

	public doesHoverAtIndexSupportVerbosityAction(index: number, action: HoverVerbosityAction): boolean {
		consoleObservableLogger.debug(`>>> Entering doesHoverAtIndexSupportVerbosityAction(index=${index},action=${action})`);
		consoleObservableLogger.debug(`<<< Exiting doesHoverAtIndexSupportVerbosityAction(index=${index},action=${action})`);
		return this._renderedContentHover.value?.doesHoverAtIndexSupportVerbosityAction(index, action) ?? false;
	}

	public getAccessibleWidgetContent(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getAccessibleWidgetContent()');
		consoleObservableLogger.debug('<<< Exiting getAccessibleWidgetContent()');
		return this._renderedContentHover.value?.getAccessibleWidgetContent();
	}

	public getAccessibleWidgetContentAtIndex(index: number): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getAccessibleWidgetContentAtIndex(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getAccessibleWidgetContentAtIndex(index=${index})`);
		return this._renderedContentHover.value?.getAccessibleWidgetContentAtIndex(index);
	}

	public focusedHoverPartIndex(): number {
		consoleObservableLogger.debug('>>> Entering focusedHoverPartIndex()');
		consoleObservableLogger.debug('<<< Exiting focusedHoverPartIndex()');
		return this._renderedContentHover.value?.focusedHoverPartIndex ?? -1;
	}

	public containsNode(node: Node | null | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering containsNode(node=${node})`);
		consoleObservableLogger.debug(`<<< Exiting containsNode(node=${node})`);
		return (node ? this._contentHoverWidget.getDomNode().contains(node) : false);
	}

	public focus(): void {
		const hoverPartsCount = this._renderedContentHover.value?.hoverPartsCount;
		if (hoverPartsCount === 1) {
			consoleObservableLogger.debug('>>> Entering focus()');
			this.focusHoverPartWithIndex(0);
			return;
		}
		this._contentHoverWidget.focus();
	}

	public focusHoverPartWithIndex(index: number): void {
		consoleObservableLogger.debug(`>>> Entering focusHoverPartWithIndex(index=${index})`);
		this._renderedContentHover.value?.focusHoverPartWithIndex(index);
		consoleObservableLogger.debug(`<<< Exiting focusHoverPartWithIndex(index=${index})`);
	}

	public scrollUp(): void {
		consoleObservableLogger.debug('>>> Entering scrollUp()');
		this._contentHoverWidget.scrollUp();
		consoleObservableLogger.debug('<<< Exiting scrollUp()');
	}

	public scrollDown(): void {
		consoleObservableLogger.debug('>>> Entering scrollDown()');
		this._contentHoverWidget.scrollDown();
		consoleObservableLogger.debug('<<< Exiting scrollDown()');
	}

	public scrollLeft(): void {
		consoleObservableLogger.debug('>>> Entering scrollLeft()');
		this._contentHoverWidget.scrollLeft();
		consoleObservableLogger.debug('<<< Exiting scrollLeft()');
	}

	public scrollRight(): void {
		consoleObservableLogger.debug('>>> Entering scrollRight()');
		this._contentHoverWidget.scrollRight();
		consoleObservableLogger.debug('<<< Exiting scrollRight()');
	}

	public pageUp(): void {
		consoleObservableLogger.debug('>>> Entering pageUp()');
		this._contentHoverWidget.pageUp();
		consoleObservableLogger.debug('<<< Exiting pageUp()');
	}

	public pageDown(): void {
		consoleObservableLogger.debug('>>> Entering pageDown()');
		this._contentHoverWidget.pageDown();
		consoleObservableLogger.debug('<<< Exiting pageDown()');
	}

	public goToTop(): void {
		consoleObservableLogger.debug('>>> Entering goToTop()');
		this._contentHoverWidget.goToTop();
		consoleObservableLogger.debug('<<< Exiting goToTop()');
	}

	public goToBottom(): void {
		consoleObservableLogger.debug('>>> Entering goToBottom()');
		this._contentHoverWidget.goToBottom();
		consoleObservableLogger.debug('<<< Exiting goToBottom()');
	}

	public hide(): void {
		this._hoverOperation.cancel();
		this._setCurrentResult(null);
	}

	public getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._contentHoverWidget.getDomNode();
	}

	public get isColorPickerVisible(): boolean {
		return this._renderedContentHover.value?.isColorPickerVisible() ?? false;
	}

	public get isVisibleFromKeyboard(): boolean {
		return this._contentHoverWidget.isVisibleFromKeyboard;
	}

	public get isVisible(): boolean {
		return this._contentHoverWidget.isVisible;
	}

	public get isFocused(): boolean {
		return this._contentHoverWidget.isFocused;
	}

	public get isResizing(): boolean {
		return this._contentHoverWidget.isResizing;
	}

	public get widget() {
		consoleObservableLogger.debug('>>> Entering widget()');
		consoleObservableLogger.debug('<<< Exiting widget()');
		return this._contentHoverWidget;
	}
}
