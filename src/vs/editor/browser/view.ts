/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../base/browser/dom.js';
import { FastDomNode, createFastDomNode } from '../../base/browser/fastDomNode.js';
import { IMouseWheelEvent } from '../../base/browser/mouseEvent.js';
import { inputLatency } from '../../base/browser/performance.js';
import { CodeWindow } from '../../base/browser/window.js';
import { BugIndicatingError, onUnexpectedError } from '../../base/common/errors.js';
import { Disposable, DisposableStore, IDisposable } from '../../base/common/lifecycle.js';
import { IPointerHandlerHelper } from './controller/mouseHandler.js';
import { PointerHandlerLastRenderData } from './controller/mouseTarget.js';
import { PointerHandler } from './controller/pointerHandler.js';
import { IContentWidget, IContentWidgetPosition, IEditorAriaOptions, IGlyphMarginWidget, IGlyphMarginWidgetPosition, IMouseTarget, IOverlayWidget, IOverlayWidgetPosition, IViewZoneChangeAccessor } from './editorBrowser.js';
import { LineVisibleRanges, RenderingContext, RestrictedRenderingContext } from './view/renderingContext.js';
import { ICommandDelegate, ViewController } from './view/viewController.js';
import { ContentViewOverlays, MarginViewOverlays } from './view/viewOverlays.js';
import { PartFingerprint, PartFingerprints, ViewPart } from './view/viewPart.js';
import { ViewUserInputEvents } from './view/viewUserInputEvents.js';
import { BlockDecorations } from './viewParts/blockDecorations/blockDecorations.js';
import { ViewContentWidgets } from './viewParts/contentWidgets/contentWidgets.js';
import { CurrentLineHighlightOverlay, CurrentLineMarginHighlightOverlay } from './viewParts/currentLineHighlight/currentLineHighlight.js';
import { DecorationsOverlay } from './viewParts/decorations/decorations.js';
import { EditorScrollbar } from './viewParts/editorScrollbar/editorScrollbar.js';
import { GlyphMarginWidgets } from './viewParts/glyphMargin/glyphMargin.js';
import { IndentGuidesOverlay } from './viewParts/indentGuides/indentGuides.js';
import { LineNumbersOverlay } from './viewParts/lineNumbers/lineNumbers.js';
import { ViewLines } from './viewParts/viewLines/viewLines.js';
import { LinesDecorationsOverlay } from './viewParts/linesDecorations/linesDecorations.js';
import { Margin } from './viewParts/margin/margin.js';
import { MarginViewLineDecorationsOverlay } from './viewParts/marginDecorations/marginDecorations.js';
import { Minimap } from './viewParts/minimap/minimap.js';
import { ViewOverlayWidgets } from './viewParts/overlayWidgets/overlayWidgets.js';
import { DecorationsOverviewRuler } from './viewParts/overviewRuler/decorationsOverviewRuler.js';
import { OverviewRuler } from './viewParts/overviewRuler/overviewRuler.js';
import { Rulers } from './viewParts/rulers/rulers.js';
import { ScrollDecorationViewPart } from './viewParts/scrollDecoration/scrollDecoration.js';
import { SelectionsOverlay } from './viewParts/selections/selections.js';
import { ViewCursors } from './viewParts/viewCursors/viewCursors.js';
import { ViewZones } from './viewParts/viewZones/viewZones.js';
import { WhitespaceOverlay } from './viewParts/whitespace/whitespace.js';
import { IEditorConfiguration } from '../common/config/editorConfiguration.js';
import { EditorOption } from '../common/config/editorOptions.js';
import { Position } from '../common/core/position.js';
import { Range } from '../common/core/range.js';
import { Selection } from '../common/core/selection.js';
import { ScrollType } from '../common/editorCommon.js';
import { GlyphMarginLane, IGlyphMarginLanesModel } from '../common/model.js';
import { ViewEventHandler } from '../common/viewEventHandler.js';
import * as viewEvents from '../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ViewportData } from '../common/viewLayout/viewLinesViewportData.js';
import { IViewModel } from '../common/viewModel.js';
import { ViewContext } from '../common/viewModel/viewContext.js';
import { IInstantiationService } from '../../platform/instantiation/common/instantiation.js';
import { IColorTheme, getThemeTypeSelector } from '../../platform/theme/common/themeService.js';
import { ViewGpuContext } from './gpu/viewGpuContext.js';
import { ViewLinesGpu } from './viewParts/viewLinesGpu/viewLinesGpu.js';
import { AbstractEditContext } from './controller/editContext/editContext.js';
import { IClipboardCopyEvent, IClipboardPasteEvent } from './controller/editContext/clipboardUtils.js';
import { IVisibleRangeProvider, TextAreaEditContext } from './controller/editContext/textArea/textAreaEditContext.js';
import { NativeEditContext } from './controller/editContext/native/nativeEditContext.js';
import { RulersGpu } from './viewParts/rulersGpu/rulersGpu.js';
import { GpuMarkOverlay } from './viewParts/gpuMark/gpuMark.js';
import { AccessibilitySupport } from '../../platform/accessibility/common/accessibility.js';
import { Event, Emitter } from '../../base/common/event.js';
import { IUserInteractionService } from '../../platform/userInteraction/browser/userInteractionService.js';


export interface IContentWidgetData {
	widget: IContentWidget;
	position: IContentWidgetPosition | null;
}

export interface IOverlayWidgetData {
	widget: IOverlayWidget;
	position: IOverlayWidgetPosition | null;
}

export interface IGlyphMarginWidgetData {
	widget: IGlyphMarginWidget;
	position: IGlyphMarginWidgetPosition;
}

export class View extends ViewEventHandler {

	private _widgetFocusTracker: CodeEditorWidgetFocusTracker;

	private readonly _scrollbar: EditorScrollbar;
	private readonly _context: ViewContext;
	private readonly _viewGpuContext?: ViewGpuContext;
	private _selections: Selection[];

	// The view lines
	private readonly _viewLines: ViewLines;
	private readonly _viewLinesGpu?: ViewLinesGpu;

	// These are parts, but we must do some API related calls on them, so we keep a reference
	private readonly _viewZones: ViewZones;
	private readonly _contentWidgets: ViewContentWidgets;
	private readonly _overlayWidgets: ViewOverlayWidgets;
	private readonly _glyphMarginWidgets: GlyphMarginWidgets;
	private readonly _viewCursors: ViewCursors;
	private readonly _viewParts: ViewPart[];
	private readonly _viewController: ViewController;

	private _editContextEnabled: boolean;
	private _accessibilitySupport: AccessibilitySupport;
	private _editContext: AbstractEditContext;
	private readonly _editContextClipboardListeners = new DisposableStore();
	private readonly _pointerHandler: PointerHandler;

	// Clipboard events relayed from editContext
	private readonly _onWillCopy = this._register(new Emitter<IClipboardCopyEvent>());
	public readonly onWillCopy: Event<IClipboardCopyEvent> = this._onWillCopy.event;

	private readonly _onWillCut = this._register(new Emitter<IClipboardCopyEvent>());
	public readonly onWillCut: Event<IClipboardCopyEvent> = this._onWillCut.event;

	private readonly _onWillPaste = this._register(new Emitter<IClipboardPasteEvent>());
	public readonly onWillPaste: Event<IClipboardPasteEvent> = this._onWillPaste.event;

	// Dom nodes
	private readonly _linesContent: FastDomNode<HTMLElement>;
	public readonly domNode: FastDomNode<HTMLElement>;
	private readonly _overflowGuardContainer: FastDomNode<HTMLElement>;

	// Actual mutable state
	private _shouldRecomputeGlyphMarginLanes: boolean = false;
	private _renderAnimationFrame: IDisposable | null;
	private _ownerID: string;

	constructor(
		editorContainer: HTMLElement,
		ownerID: string,
		commandDelegate: ICommandDelegate,
		configuration: IEditorConfiguration,
		colorTheme: IColorTheme,
		model: IViewModel,
		userInputEvents: ViewUserInputEvents,
		overflowWidgetsDomNode: HTMLElement | undefined,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IUserInteractionService private readonly _userInteractionService: IUserInteractionService,
	) {
		super();
		this._ownerID = ownerID;

		this._widgetFocusTracker = this._register(
			new CodeEditorWidgetFocusTracker(editorContainer, overflowWidgetsDomNode, this._userInteractionService)
		);
		this._register(this._widgetFocusTracker.onChange(() => {
			this._context.viewModel.setHasWidgetFocus(this._widgetFocusTracker.hasFocus());
		}));

		this._selections = [new Selection(1, 1, 1, 1)];
		this._renderAnimationFrame = null;

		this._overflowGuardContainer = createFastDomNode(document.createElement('div'));
		PartFingerprints.write(this._overflowGuardContainer, PartFingerprint.OverflowGuard);
		this._overflowGuardContainer.setClassName('overflow-guard');

		this._viewController = new ViewController(configuration, model, userInputEvents, commandDelegate);

		// The view context is passed on to most classes (basically to reduce param. counts in ctors)
		this._context = new ViewContext(configuration, colorTheme, model);

		// Ensure the view is the first event handler in order to update the layout
		this._context.addEventHandler(this);

		this._viewParts = [];

		// Keyboard handler
		this._editContextEnabled = this._context.configuration.options.get(EditorOption.effectiveEditContext);
		this._accessibilitySupport = this._context.configuration.options.get(EditorOption.accessibilitySupport);
		this._editContext = this._instantiateEditContext();
		this._connectEditContextClipboardEvents();

		this._viewParts.push(this._editContext);

		// These two dom nodes must be constructed up front, since references are needed in the layout provider (scrolling & co.)
		this._linesContent = createFastDomNode(document.createElement('div'));
		this._linesContent.setClassName('lines-content' + ' monaco-editor-background');
		this._linesContent.setPosition('absolute');

		this.domNode = createFastDomNode(document.createElement('div'));
		this.domNode.setClassName(this._getEditorClassName());
		// Set role 'code' for better screen reader support https://github.com/microsoft/vscode/issues/93438
		this.domNode.setAttribute('role', 'code');

		if (this._context.configuration.options.get(EditorOption.experimentalGpuAcceleration) === 'on') {
			this._viewGpuContext = this._instantiationService.createInstance(ViewGpuContext, this._context);
		}

		this._scrollbar = new EditorScrollbar(this._context, this._linesContent, this.domNode, this._overflowGuardContainer);
		this._viewParts.push(this._scrollbar);

		// View Lines
		this._viewLines = new ViewLines(this._context, this._viewGpuContext, this._linesContent);
		if (this._viewGpuContext) {
			this._viewLinesGpu = this._instantiationService.createInstance(ViewLinesGpu, this._context, this._viewGpuContext);
		}

		// View Zones
		this._viewZones = new ViewZones(this._context);
		this._viewParts.push(this._viewZones);

		// Decorations overview ruler
		const decorationsOverviewRuler = new DecorationsOverviewRuler(this._context);
		this._viewParts.push(decorationsOverviewRuler);


		const scrollDecoration = new ScrollDecorationViewPart(this._context);
		this._viewParts.push(scrollDecoration);

		const contentViewOverlays = new ContentViewOverlays(this._context);
		this._viewParts.push(contentViewOverlays);
		contentViewOverlays.addDynamicOverlay(new CurrentLineHighlightOverlay(this._context));
		contentViewOverlays.addDynamicOverlay(new SelectionsOverlay(this._context));
		contentViewOverlays.addDynamicOverlay(new IndentGuidesOverlay(this._context));
		contentViewOverlays.addDynamicOverlay(new DecorationsOverlay(this._context));
		contentViewOverlays.addDynamicOverlay(new WhitespaceOverlay(this._context));

		const marginViewOverlays = new MarginViewOverlays(this._context);
		this._viewParts.push(marginViewOverlays);
		marginViewOverlays.addDynamicOverlay(new CurrentLineMarginHighlightOverlay(this._context));
		marginViewOverlays.addDynamicOverlay(new MarginViewLineDecorationsOverlay(this._context));
		marginViewOverlays.addDynamicOverlay(new LinesDecorationsOverlay(this._context));
		marginViewOverlays.addDynamicOverlay(new LineNumbersOverlay(this._context));
		if (this._viewGpuContext) {
			marginViewOverlays.addDynamicOverlay(new GpuMarkOverlay(this._context, this._viewGpuContext));
		}

		// Glyph margin widgets
		this._glyphMarginWidgets = new GlyphMarginWidgets(this._context);
		this._viewParts.push(this._glyphMarginWidgets);

		const margin = new Margin(this._context);
		margin.getDomNode().appendChild(this._viewZones.marginDomNode);
		margin.getDomNode().appendChild(marginViewOverlays.getDomNode());
		margin.getDomNode().appendChild(this._glyphMarginWidgets.domNode);
		this._viewParts.push(margin);

		// Content widgets
		this._contentWidgets = new ViewContentWidgets(this._context, this.domNode);
		this._viewParts.push(this._contentWidgets);

		this._viewCursors = new ViewCursors(this._context);
		this._viewParts.push(this._viewCursors);

		// Overlay widgets
		this._overlayWidgets = new ViewOverlayWidgets(this._context, this.domNode);
		this._viewParts.push(this._overlayWidgets);

		const rulers = this._viewGpuContext
			? new RulersGpu(this._context, this._viewGpuContext)
			: new Rulers(this._context);
		this._viewParts.push(rulers);

		const blockOutline = new BlockDecorations(this._context);
		this._viewParts.push(blockOutline);

		const minimap = new Minimap(this._context);
		this._viewParts.push(minimap);

		// -------------- Wire dom nodes up

		if (decorationsOverviewRuler) {
			const overviewRulerData = this._scrollbar.getOverviewRulerLayoutInfo();
			overviewRulerData.parent.insertBefore(decorationsOverviewRuler.getDomNode(), overviewRulerData.insertBefore);
		}

		this._linesContent.appendChild(contentViewOverlays.getDomNode());
		if ('domNode' in rulers) {
			this._linesContent.appendChild(rulers.domNode);
		}
		this._linesContent.appendChild(this._viewZones.domNode);
		this._linesContent.appendChild(this._viewLines.getDomNode());
		this._linesContent.appendChild(this._contentWidgets.domNode);
		this._linesContent.appendChild(this._viewCursors.getDomNode());
		this._overflowGuardContainer.appendChild(margin.getDomNode());
		this._overflowGuardContainer.appendChild(this._scrollbar.getDomNode());
		if (this._viewGpuContext) {
			this._overflowGuardContainer.appendChild(this._viewGpuContext.canvas);
		}
		this._overflowGuardContainer.appendChild(scrollDecoration.getDomNode());
		this._overflowGuardContainer.appendChild(this._overlayWidgets.getDomNode());
		this._overflowGuardContainer.appendChild(minimap.getDomNode());
		this._overflowGuardContainer.appendChild(blockOutline.domNode);
		this.domNode.appendChild(this._overflowGuardContainer);

		if (overflowWidgetsDomNode) {
			overflowWidgetsDomNode.appendChild(this._contentWidgets.overflowingContentWidgetsDomNode.domNode);
			overflowWidgetsDomNode.appendChild(this._overlayWidgets.overflowingOverlayWidgetsDomNode.domNode);
		} else {
			this.domNode.appendChild(this._contentWidgets.overflowingContentWidgetsDomNode);
			this.domNode.appendChild(this._overlayWidgets.overflowingOverlayWidgetsDomNode);
		}

		this._applyLayout();

		// Pointer handler
		this._pointerHandler = this._register(new PointerHandler(this._context, this._viewController, this._createPointerHandlerHelper()));
	}

	private _instantiateEditContext(): AbstractEditContext {
		const usingExperimentalEditContext = this._context.configuration.options.get(EditorOption.effectiveEditContext);
		consoleObservableLogger.debug(`_instantiateEditContext(): usingExperimentalEditContext → ${usingExperimentalEditContext}`);
		consoleObservableLogger.debug('>>> Entering _instantiateEditContext()');
		if (usingExperimentalEditContext) {
			return this._instantiationService.createInstance(NativeEditContext, this._ownerID, this._context, this._overflowGuardContainer, this._viewController, this._createTextAreaHandlerHelper());
		} else {
			consoleObservableLogger.debug('<<< Exiting _instantiateEditContext()');
			return this._instantiationService.createInstance(TextAreaEditContext, this._ownerID, this._context, this._overflowGuardContainer, this._viewController, this._createTextAreaHandlerHelper());
		}
	}

	private _updateEditContext(): void {
		const editContextEnabled = this._context.configuration.options.get(EditorOption.effectiveEditContext);
		consoleObservableLogger.debug(`_updateEditContext(): editContextEnabled → ${editContextEnabled}`);
		consoleObservableLogger.debug('>>> Entering _updateEditContext()');
		const accessibilitySupport = this._context.configuration.options.get(EditorOption.accessibilitySupport);
		consoleObservableLogger.debug(`_updateEditContext(): accessibilitySupport → ${accessibilitySupport}`);
		if (this._editContextEnabled === editContextEnabled && this._accessibilitySupport === accessibilitySupport) {
			return;
		}
		this._editContextEnabled = editContextEnabled;
		this._accessibilitySupport = accessibilitySupport;
		consoleObservableLogger.debug(`_updateEditContext(): this._editContextEnabled → ${this._editContextEnabled}`);
		const isEditContextFocused = this._editContext.isFocused();
		const indexOfEditContext = this._viewParts.indexOf(this._editContext);
		consoleObservableLogger.debug(`_updateEditContext(): isEditContextFocused → ${isEditContextFocused}`);
		consoleObservableLogger.debug(`_updateEditContext(): indexOfEditContext → ${indexOfEditContext}`);
		consoleObservableLogger.debug(`_updateEditContext(): this._accessibilitySupport → ${this._accessibilitySupport}`);
		this._editContext.dispose();
		this._editContext = this._instantiateEditContext();
		this._connectEditContextClipboardEvents();
		if (isEditContextFocused) {
			this._editContext.focus();
		}
		if (indexOfEditContext !== -1) {
			this._viewParts.splice(indexOfEditContext, 1, this._editContext);
		}
		consoleObservableLogger.debug('<<< Exiting _updateEditContext()');
	}

	private _connectEditContextClipboardEvents(): void {
		consoleObservableLogger.debug('>>> Entering _connectEditContextClipboardEvents()');
		// Dispose old listeners
		this._editContextClipboardListeners.clear();

		// Connect to current edit context's clipboard events
		this._editContextClipboardListeners.add(this._editContext.onWillCopy(e => this._onWillCopy.fire(e)));
		this._editContextClipboardListeners.add(this._editContext.onWillCut(e => this._onWillCut.fire(e)));
		this._editContextClipboardListeners.add(this._editContext.onWillPaste(e => this._onWillPaste.fire(e)));
		consoleObservableLogger.debug('<<< Exiting _connectEditContextClipboardEvents()');
	}

	private _computeGlyphMarginLanes(): IGlyphMarginLanesModel {
		const model = this._context.viewModel.model;
		const laneModel = this._context.viewModel.glyphLanes;
		type Glyph = { range: Range; lane: GlyphMarginLane; persist?: boolean };
		let glyphs: Glyph[] = [];
		let maxLineNumber = 0;
		consoleObservableLogger.debug(`_computeGlyphMarginLanes(): maxLineNumber → ${maxLineNumber}`);

		// Add all margin decorations
		glyphs = glyphs.concat(model.getAllMarginDecorations().map((decoration) => {
			consoleObservableLogger.debug('>>> Entering _computeGlyphMarginLanes()');
			const lane = decoration.options.glyphMargin?.position ?? GlyphMarginLane.Center;
			maxLineNumber = Math.max(maxLineNumber, decoration.range.endLineNumber);
			consoleObservableLogger.debug('<<< Exiting _computeGlyphMarginLanes()');
			return { range: decoration.range, lane, persist: decoration.options.glyphMargin?.persistLane };
		}));

		// Add all glyph margin widgets
		glyphs = glyphs.concat(this._glyphMarginWidgets.getWidgets().map((widget) => {
			const range = model.validateRange(widget.preference.range);
			consoleObservableLogger.debug(`_computeGlyphMarginLanes(): range → ${range}`);
			maxLineNumber = Math.max(maxLineNumber, range.endLineNumber);
			return { range, lane: widget.preference.lane };
		}));

		// Sorted by their start position
		glyphs.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));

		laneModel.reset(maxLineNumber);
		for (const glyph of glyphs) {
			laneModel.push(glyph.lane, glyph.range, glyph.persist);
		}

		return laneModel;
	}

	private _createPointerHandlerHelper(): IPointerHandlerHelper {
		return {
			viewDomNode: this.domNode.domNode,
			linesContentDomNode: this._linesContent.domNode,
			viewLinesDomNode: this._viewLines.getDomNode().domNode,
			viewLinesGpu: this._viewLinesGpu,

			focusTextArea: () => {
				consoleObservableLogger.debug('>>> Entering _createPointerHandlerHelper()');
				consoleObservableLogger.debug('<<< Exiting _createPointerHandlerHelper()');
				this.focus();
			},

			dispatchTextAreaEvent: (event: CustomEvent) => {
				this._editContext.domNode.domNode.dispatchEvent(event);
			},

			getLastRenderData: (): PointerHandlerLastRenderData => {
				const lastViewCursorsRenderData = this._viewCursors.getLastRenderData() || [];
				consoleObservableLogger.debug(`_createPointerHandlerHelper(): lastViewCursorsRenderData → ${lastViewCursorsRenderData}`);
				const lastTextareaPosition = this._editContext.getLastRenderData();
				consoleObservableLogger.debug(`_createPointerHandlerHelper(): lastTextareaPosition → ${lastTextareaPosition}`);
				return new PointerHandlerLastRenderData(lastViewCursorsRenderData, lastTextareaPosition);
			},
			renderNow: (): void => {
				this.render(true, false);
			},
			shouldSuppressMouseDownOnViewZone: (viewZoneId: string) => {
				return this._viewZones.shouldSuppressMouseDownOnViewZone(viewZoneId);
			},
			shouldSuppressMouseDownOnWidget: (widgetId: string) => {
				return this._contentWidgets.shouldSuppressMouseDownOnWidget(widgetId);
			},
			getPositionFromDOMInfo: (spanNode: HTMLElement, offset: number) => {
				this._flushAccumulatedAndRenderNow();
				return this._viewLines.getPositionFromDOMInfo(spanNode, offset);
			},

			visibleRangeForPosition: (lineNumber: number, column: number) => {
				this._flushAccumulatedAndRenderNow();
				const position = new Position(lineNumber, column);
				consoleObservableLogger.debug(`_createPointerHandlerHelper(): position → ${position}`);
				return this._viewLines.visibleRangeForPosition(position) ?? this._viewLinesGpu?.visibleRangeForPosition(position) ?? null;
			},

			getLineWidth: (lineNumber: number) => {
				this._flushAccumulatedAndRenderNow();
				if (this._viewLinesGpu) {
					const result = this._viewLinesGpu.getLineWidth(lineNumber);
					consoleObservableLogger.debug(`_createPointerHandlerHelper(): result → ${result}`);
					if (result !== undefined) {
						return result;
					}
				}
				consoleObservableLogger.debug(`>>> Entering getLineWidth(modelLineNumber=${modelLineNumber})`);
				consoleObservableLogger.debug(`<<< Exiting getLineWidth(modelLineNumber=${modelLineNumber})`);
				return this._viewLines.getLineWidth(lineNumber);
			}
		};
	}

	private _createTextAreaHandlerHelper(): IVisibleRangeProvider {
		return {
			visibleRangeForPosition: (position: Position) => {
				consoleObservableLogger.debug('>>> Entering _createTextAreaHandlerHelper()');
				this._flushAccumulatedAndRenderNow();
				consoleObservableLogger.debug('<<< Exiting _createTextAreaHandlerHelper()');
				return this._viewLines.visibleRangeForPosition(position);
			},
			linesVisibleRangesForRange: (range: Range, includeNewLines: boolean): LineVisibleRanges[] | null => {
				this._flushAccumulatedAndRenderNow();
				return this._viewLines.linesVisibleRangesForRange(range, includeNewLines);
			}
		};
	}

	private _applyLayout(): void {
		consoleObservableLogger.debug('>>> Entering _applyLayout()');
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`_applyLayout(): layoutInfo → ${layoutInfo}`);

		this.domNode.setWidth(layoutInfo.width);
		this.domNode.setHeight(layoutInfo.height);

		this._overflowGuardContainer.setWidth(layoutInfo.width);
		this._overflowGuardContainer.setHeight(layoutInfo.height);

		// https://stackoverflow.com/questions/38905916/content-in-google-chrome-larger-than-16777216-px-not-being-rendered
		this._linesContent.setWidth(16777216);
		this._linesContent.setHeight(16777216);
		consoleObservableLogger.debug('<<< Exiting _applyLayout()');
	}

	private _getEditorClassName() {
		consoleObservableLogger.debug('>>> Entering _getEditorClassName()');
		const focused = this._editContext.isFocused() ? ' focused' : '';
		consoleObservableLogger.debug(`_getEditorClassName(): focused → ${focused}`);
		return this._context.configuration.options.get(EditorOption.editorClassName) + ' ' + getThemeTypeSelector(this._context.theme.type) + focused;
	}

	// --- begin event handlers
	public override handleEvents(events: viewEvents.ViewEvent[]): void {
		consoleObservableLogger.debug(`>>> Entering handleEvents(events=${events})`);
		super.handleEvents(events);
		this._scheduleRender();
		consoleObservableLogger.debug(`<<< Exiting handleEvents(events=${events})`);
	}
	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		this.domNode.setClassName(this._getEditorClassName());
		this._updateEditContext();
		this._applyLayout();
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return false;
	}
	public override onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
		this._selections = e.selections;
		consoleObservableLogger.debug(`onCursorStateChanged(e=${e}): this._selections → ${this._selections}`);
		return false;
	}
	public override onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		if (e.affectsGlyphMargin) {
			consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
			this._shouldRecomputeGlyphMarginLanes = true;
		}
		consoleObservableLogger.debug(`onDecorationsChanged(e=${e}): this._shouldRecomputeGlyphMarginLanes → ${this._shouldRecomputeGlyphMarginLanes}`);
		return false;
	}
	public override onFocusChanged(e: viewEvents.ViewFocusChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFocusChanged(e=${e})`);
		this.domNode.setClassName(this._getEditorClassName());
		consoleObservableLogger.debug(`<<< Exiting onFocusChanged(e=${e})`);
		return false;
	}
	public override onThemeChanged(e: viewEvents.ViewThemeChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onThemeChanged(e=${e})`);
		this._context.theme.update(e.theme);
		this.domNode.setClassName(this._getEditorClassName());
		consoleObservableLogger.debug(`<<< Exiting onThemeChanged(e=${e})`);
		return false;
	}

	// --- end event handlers

	public override dispose(): void {
		if (this._renderAnimationFrame !== null) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this._renderAnimationFrame.dispose();
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this._renderAnimationFrame = null;
		}

		consoleObservableLogger.debug(`dispose(): this._renderAnimationFrame → ${this._renderAnimationFrame}`);
		// Dispose clipboard event listeners
		this._editContextClipboardListeners.dispose();

		this._contentWidgets.overflowingContentWidgetsDomNode.domNode.remove();
		this._overlayWidgets.overflowingOverlayWidgetsDomNode.domNode.remove();

		this._context.removeEventHandler(this);
		this._viewGpuContext?.dispose();

		this._viewLines.dispose();
		this._viewLinesGpu?.dispose();

		// Destroy view parts
		for (const viewPart of this._viewParts) {
			viewPart.dispose();
		}

		super.dispose();
	}

	private _scheduleRender(): void {
		if (this._store.isDisposed) {
			consoleObservableLogger.debug('>>> Entering _scheduleRender()');
			throw new BugIndicatingError();
		}
		if (this._renderAnimationFrame === null) {
			// TODO: workaround fix for https://github.com/microsoft/vscode/issues/229825
			if (this._editContext instanceof NativeEditContext) {
				this._editContext.setEditContextOnDomNode();
			}
			const rendering = this._createCoordinatedRendering();
			this._renderAnimationFrame = EditorRenderingCoordinator.INSTANCE.scheduleCoordinatedRendering({
				window: dom.getWindow(this.domNode?.domNode),
				prepareRenderText: () => {
					if (this._store.isDisposed) {
						consoleObservableLogger.debug(`_scheduleRender(): rendering → ${rendering}`);
						throw new BugIndicatingError();
					}
					try {
						return rendering.prepareRenderText();
					} finally {
						this._renderAnimationFrame = null;
					}
				},
				renderText: (viewportData: ViewportData) => {
					if (this._store.isDisposed) {
						consoleObservableLogger.debug(`_scheduleRender(): this._renderAnimationFrame → ${this._renderAnimationFrame}`);
						throw new BugIndicatingError();
					}
					return rendering.renderText(viewportData);
				},
				prepareRender: (viewParts: ViewPart[], ctx: RenderingContext) => {
					if (this._store.isDisposed) {
						throw new BugIndicatingError();
					}
					return rendering.prepareRender(viewParts, ctx);
				},
				render: (viewParts: ViewPart[], ctx: RestrictedRenderingContext) => {
					if (this._store.isDisposed) {
						consoleObservableLogger.debug('<<< Exiting _scheduleRender()');
						throw new BugIndicatingError();
					}
					consoleObservableLogger.debug(`<<< Exiting render(now=${now},everything=${everything})`);
					return rendering.render(viewParts, ctx);
				}
			});
		}
		consoleObservableLogger.debug(`>>> Entering _scheduleRender(window=${window})`);
		consoleObservableLogger.debug(`<<< Exiting _scheduleRender(window=${window})`);
	}

	private _flushAccumulatedAndRenderNow(): void {
		const rendering = this._createCoordinatedRendering();
		consoleObservableLogger.debug(`_flushAccumulatedAndRenderNow(): rendering → ${rendering}`);
		consoleObservableLogger.debug('>>> Entering _flushAccumulatedAndRenderNow()');
		const viewportData = safeInvokeNoArg(() => rendering.prepareRenderText());
		consoleObservableLogger.debug(`_flushAccumulatedAndRenderNow(): viewportData → ${viewportData}`);
		if (!viewportData) {
			return;
		}
		const data = safeInvokeNoArg(() => rendering.renderText(viewportData));
		consoleObservableLogger.debug(`_flushAccumulatedAndRenderNow(): data → ${data}`);
		if (!data) {
			return;
		}
		const [viewParts, ctx] = data;
		safeInvokeNoArg(() => rendering.prepareRender(viewParts, ctx));
		safeInvokeNoArg(() => rendering.render(viewParts, ctx));
		consoleObservableLogger.debug('<<< Exiting _flushAccumulatedAndRenderNow()');
	}

	private _getViewPartsToRender(): ViewPart[] {
		const result: ViewPart[] = [];
		let resultLen = 0;
		for (const viewPart of this._viewParts) {
			consoleObservableLogger.debug('>>> Entering _getViewPartsToRender()');
			if (viewPart.shouldRender()) {
				result[resultLen++] = viewPart;
			}
		}
		return result;
	}

	private _createCoordinatedRendering() {
		consoleObservableLogger.debug('>>> Entering _createCoordinatedRendering()');
		return {
			prepareRenderText: () => {
				if (this._shouldRecomputeGlyphMarginLanes) {
					this._shouldRecomputeGlyphMarginLanes = false;
					const model = this._computeGlyphMarginLanes();
					consoleObservableLogger.debug(`_createCoordinatedRendering(): this._shouldRecomputeGlyphMarginLanes → ${this._shouldRecomputeGlyphMarginLanes}`);
					consoleObservableLogger.debug(`_createCoordinatedRendering(): model → ${model}`);
					this._context.configuration.setGlyphMarginDecorationLaneCount(model.requiredLanes);
				}
				inputLatency.onRenderStart();

				if (!this.domNode.domNode.isConnected) {
					return null;
				}

				const viewPartsToRender = this._getViewPartsToRender();
				const viewLinesShouldRender = this._viewLines.shouldRender();
				consoleObservableLogger.debug(`_createCoordinatedRendering(): viewLinesShouldRender → ${viewLinesShouldRender}`);
				if (!viewLinesShouldRender && viewPartsToRender.length === 0) {
					// Nothing to render
					return null;
				}

				const partialViewportData = this._context.viewLayout.getLinesViewportData();
				consoleObservableLogger.debug(`_createCoordinatedRendering(): partialViewportData → ${partialViewportData}`);
				this._context.viewModel.setViewport(partialViewportData.startLineNumber, partialViewportData.endLineNumber, partialViewportData.centeredLineNumber);

				const viewportData = new ViewportData(
					this._selections,
					partialViewportData,
					this._context.viewLayout.getWhitespaceViewportData(),
					this._context.viewModel
				);

				consoleObservableLogger.debug(`_createCoordinatedRendering(): viewportData → ${viewportData}`);
				for (const viewPart of this._viewParts) {
					if (viewPart.shouldRender()) {
						viewPart.onBeforeRender(viewportData);
					}
				}

				return viewportData;
			},
			renderText: (viewportData: ViewportData): [ViewPart[], RenderingContext] => {

				if (this._viewLines.shouldRender()) {
					this._viewLines.renderText(viewportData);
					this._viewLines.onDidRender();
				}

				if (this._viewLinesGpu?.shouldRender()) {
					this._viewLinesGpu.renderText(viewportData);
					this._viewLinesGpu.onDidRender();
				}

				// Rendering of viewLines might cause scroll events to occur, so collect view parts to render again
				const viewPartsToRender = this._getViewPartsToRender();
				consoleObservableLogger.debug(`_createCoordinatedRendering(): viewPartsToRender → ${viewPartsToRender}`);

				return [viewPartsToRender, new RenderingContext(this._context.viewLayout, viewportData, this._viewLines, this._viewLinesGpu)];
			},
			prepareRender: (viewPartsToRender: ViewPart[], ctx: RenderingContext) => {
				for (const viewPart of viewPartsToRender) {
					viewPart.prepareRender(ctx);
				}
			},
			render: (viewPartsToRender: ViewPart[], ctx: RestrictedRenderingContext) => {
				for (const viewPart of viewPartsToRender) {
					viewPart.render(ctx);
					viewPart.onDidRender();
				}
				consoleObservableLogger.debug(`>>> Entering render(now=${now},everything=${everything})`);
				consoleObservableLogger.debug(`<<< Exiting render(now=${now},everything=${everything})`);
			}
		};
		consoleObservableLogger.debug('<<< Exiting _createCoordinatedRendering()');
	}

	// --- BEGIN CodeEditor helpers

	public delegateVerticalScrollbarPointerDown(browserEvent: PointerEvent): void {
		consoleObservableLogger.debug(`>>> Entering delegateVerticalScrollbarPointerDown(browserEvent=${browserEvent})`);
		this._scrollbar.delegateVerticalScrollbarPointerDown(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting delegateVerticalScrollbarPointerDown(browserEvent=${browserEvent})`);
	}

	public delegateScrollFromMouseWheelEvent(browserEvent: IMouseWheelEvent) {
		consoleObservableLogger.debug(`>>> Entering delegateScrollFromMouseWheelEvent(browserEvent=${browserEvent})`);
		this._scrollbar.delegateScrollFromMouseWheelEvent(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting delegateScrollFromMouseWheelEvent(browserEvent=${browserEvent})`);
	}

	public restoreState(scrollPosition: { scrollLeft: number; scrollTop: number }): void {
		consoleObservableLogger.debug(`>>> Entering restoreState(scrollPosition=${scrollPosition})`);
		this._context.viewModel.viewLayout.setScrollPosition({
			scrollTop: scrollPosition.scrollTop,
			scrollLeft: scrollPosition.scrollLeft
		}, ScrollType.Immediate);
		this._context.viewModel.visibleLinesStabilized();
		consoleObservableLogger.debug(`<<< Exiting restoreState(scrollPosition=${scrollPosition})`);
	}

	public getOffsetForColumn(modelLineNumber: number, modelColumn: number): number {
		const modelPosition = this._context.viewModel.model.validatePosition({
			lineNumber: modelLineNumber,
			column: modelColumn
		});
		const viewPosition = this._context.viewModel.coordinatesConverter.convertModelPositionToViewPosition(modelPosition);
		consoleObservableLogger.debug(`getOffsetForColumn(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn}): viewPosition → ${viewPosition}`);
		this._flushAccumulatedAndRenderNow();
		const visibleRange = this._viewLines.visibleRangeForPosition(new Position(viewPosition.lineNumber, viewPosition.column));
		consoleObservableLogger.debug(`getOffsetForColumn(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn}): visibleRange → ${visibleRange}`);
		if (!visibleRange) {
			consoleObservableLogger.debug(`>>> Entering getOffsetForColumn(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn})`);
		consoleObservableLogger.debug(`<<< Exiting getOffsetForColumn(modelLineNumber=${modelLineNumber},modelColumn=${modelColumn})`);
			return -1;
		}
		return visibleRange.left;
	}

	public getLineWidth(modelLineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineWidth(modelLineNumber=${modelLineNumber})`);
		const model = this._context.viewModel.model;
		const viewLine = this._context.viewModel.coordinatesConverter.convertModelPositionToViewPosition(new Position(modelLineNumber, model.getLineMaxColumn(modelLineNumber))).lineNumber;
		consoleObservableLogger.debug(`getLineWidth(modelLineNumber=${modelLineNumber}): viewLine → ${viewLine}`);
		this._flushAccumulatedAndRenderNow();
		const width = this._viewLines.getLineWidth(viewLine);
		consoleObservableLogger.debug(`getLineWidth(modelLineNumber=${modelLineNumber}): width → ${width}`);

		consoleObservableLogger.debug(`<<< Exiting getLineWidth(modelLineNumber=${modelLineNumber})`);
		return width;
	}

	public resetLineWidthCaches(): void {
		consoleObservableLogger.debug('>>> Entering resetLineWidthCaches()');
		this._viewLines.resetLineWidthCaches();
		consoleObservableLogger.debug('<<< Exiting resetLineWidthCaches()');
	}

	public getTargetAtClientPoint(clientX: number, clientY: number): IMouseTarget | null {
		const mouseTarget = this._pointerHandler.getTargetAtClientPoint(clientX, clientY);
		consoleObservableLogger.debug(`getTargetAtClientPoint(clientX=${clientX},clientY=${clientY}): mouseTarget → ${mouseTarget}`);
		if (!mouseTarget) {
			consoleObservableLogger.debug(`>>> Entering getTargetAtClientPoint(clientX=${clientX},clientY=${clientY})`);
		consoleObservableLogger.debug(`<<< Exiting getTargetAtClientPoint(clientX=${clientX},clientY=${clientY})`);
			return null;
		}
		return ViewUserInputEvents.convertViewToModelMouseTarget(mouseTarget, this._context.viewModel.coordinatesConverter);
	}

	public createOverviewRuler(cssClassName: string): OverviewRuler {
		return new OverviewRuler(this._context, cssClassName);
	}

	public change(callback: (changeAccessor: IViewZoneChangeAccessor) => unknown): void {
		this._viewZones.changeViewZones(callback);
		this._scheduleRender();
	}

	public render(now: boolean, everything: boolean): void {
		if (everything) {
			consoleObservableLogger.debug(`>>> Entering render(now=${now},everything=${everything})`);
			// Force everything to render...
			this._viewLines.forceShouldRender();
			for (const viewPart of this._viewParts) {
				viewPart.forceShouldRender();
			}
		}
		if (now) {
			this._flushAccumulatedAndRenderNow();
		} else {
			this._scheduleRender();
			consoleObservableLogger.debug(`<<< Exiting render(now=${now},everything=${everything})`);
		}
	}

	public writeScreenReaderContent(reason: string): void {
		consoleObservableLogger.debug(`>>> Entering writeScreenReaderContent(reason=${reason})`);
		this._editContext.writeScreenReaderContent(reason);
		consoleObservableLogger.debug(`<<< Exiting writeScreenReaderContent(reason=${reason})`);
	}

	public focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this._editContext.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	public isFocused(): boolean {
		consoleObservableLogger.debug('>>> Entering isFocused()');
		consoleObservableLogger.debug('<<< Exiting isFocused()');
		return this._editContext.isFocused();
	}

	public isWidgetFocused(): boolean {
		consoleObservableLogger.debug('>>> Entering isWidgetFocused()');
		consoleObservableLogger.debug('<<< Exiting isWidgetFocused()');
		return this._widgetFocusTracker.hasFocus();
	}

	public refreshFocusState() {
		consoleObservableLogger.debug('>>> Entering refreshFocusState()');
		this._editContext.refreshFocusState();
		this._widgetFocusTracker.refreshState();
		consoleObservableLogger.debug('<<< Exiting refreshFocusState()');
	}

	public setAriaOptions(options: IEditorAriaOptions): void {
		consoleObservableLogger.debug(`>>> Entering setAriaOptions(options=${options})`);
		this._editContext.setAriaOptions(options);
		consoleObservableLogger.debug(`<<< Exiting setAriaOptions(options=${options})`);
	}

	public addContentWidget(widgetData: IContentWidgetData): void {
		consoleObservableLogger.debug(`>>> Entering addContentWidget(widgetData=${widgetData})`);
		this._contentWidgets.addWidget(widgetData.widget);
		this.layoutContentWidget(widgetData);
		this._scheduleRender();
		consoleObservableLogger.debug(`<<< Exiting addContentWidget(widgetData=${widgetData})`);
	}

	public layoutContentWidget(widgetData: IContentWidgetData): void {
		this._contentWidgets.setWidgetPosition(
			widgetData.widget,
			widgetData.position?.position ?? null,
			widgetData.position?.secondaryPosition ?? null,
			widgetData.position?.preference ?? null,
			widgetData.position?.positionAffinity ?? null
		);
		if (this._contentWidgets.shouldRender()) {
			consoleObservableLogger.debug(`>>> Entering layoutContentWidget(widgetData=${widgetData})`);
			this._scheduleRender();
			consoleObservableLogger.debug(`<<< Exiting layoutContentWidget(widgetData=${widgetData})`);
		}
	}

	public removeContentWidget(widgetData: IContentWidgetData): void {
		consoleObservableLogger.debug(`>>> Entering removeContentWidget(widgetData=${widgetData})`);
		this._contentWidgets.removeWidget(widgetData.widget);
		this._scheduleRender();
		consoleObservableLogger.debug(`<<< Exiting removeContentWidget(widgetData=${widgetData})`);
	}

	public addOverlayWidget(widgetData: IOverlayWidgetData): void {
		consoleObservableLogger.debug(`>>> Entering addOverlayWidget(widgetData=${widgetData})`);
		this._overlayWidgets.addWidget(widgetData.widget);
		this.layoutOverlayWidget(widgetData);
		this._scheduleRender();
		consoleObservableLogger.debug(`<<< Exiting addOverlayWidget(widgetData=${widgetData})`);
	}

	public layoutOverlayWidget(widgetData: IOverlayWidgetData): void {
		const shouldRender = this._overlayWidgets.setWidgetPosition(widgetData.widget, widgetData.position);
		consoleObservableLogger.debug(`layoutOverlayWidget(widgetData=${widgetData}): shouldRender → ${shouldRender}`);
		if (shouldRender) {
			consoleObservableLogger.debug(`>>> Entering layoutOverlayWidget(widgetData=${widgetData})`);
			this._scheduleRender();
			consoleObservableLogger.debug(`<<< Exiting layoutOverlayWidget(widgetData=${widgetData})`);
		}
	}

	public removeOverlayWidget(widgetData: IOverlayWidgetData): void {
		consoleObservableLogger.debug(`>>> Entering removeOverlayWidget(widgetData=${widgetData})`);
		this._overlayWidgets.removeWidget(widgetData.widget);
		this._scheduleRender();
		consoleObservableLogger.debug(`<<< Exiting removeOverlayWidget(widgetData=${widgetData})`);
	}

	public addGlyphMarginWidget(widgetData: IGlyphMarginWidgetData): void {
		consoleObservableLogger.debug(`>>> Entering addGlyphMarginWidget(widgetData=${widgetData})`);
		this._glyphMarginWidgets.addWidget(widgetData.widget);
		this._shouldRecomputeGlyphMarginLanes = true;
		this._scheduleRender();
		consoleObservableLogger.debug(`addGlyphMarginWidget(widgetData=${widgetData}): this._shouldRecomputeGlyphMarginLanes → ${this._shouldRecomputeGlyphMarginLanes}`);
	}

	public layoutGlyphMarginWidget(widgetData: IGlyphMarginWidgetData): void {
		const newPreference = widgetData.position;
		const shouldRender = this._glyphMarginWidgets.setWidgetPosition(widgetData.widget, newPreference);
		consoleObservableLogger.debug(`layoutGlyphMarginWidget(widgetData=${widgetData}): shouldRender → ${shouldRender}`);
		if (shouldRender) {
			consoleObservableLogger.debug(`>>> Entering layoutGlyphMarginWidget(widgetData=${widgetData})`);
			this._shouldRecomputeGlyphMarginLanes = true;
			this._scheduleRender();
			consoleObservableLogger.debug(`layoutGlyphMarginWidget(widgetData=${widgetData}): this._shouldRecomputeGlyphMarginLanes → ${this._shouldRecomputeGlyphMarginLanes}`);
		}
	}

	public removeGlyphMarginWidget(widgetData: IGlyphMarginWidgetData): void {
		consoleObservableLogger.debug(`>>> Entering removeGlyphMarginWidget(widgetData=${widgetData})`);
		this._glyphMarginWidgets.removeWidget(widgetData.widget);
		this._shouldRecomputeGlyphMarginLanes = true;
		this._scheduleRender();
		consoleObservableLogger.debug(`removeGlyphMarginWidget(widgetData=${widgetData}): this._shouldRecomputeGlyphMarginLanes → ${this._shouldRecomputeGlyphMarginLanes}`);
	}

	// --- END CodeEditor helpers

}

function safeInvokeNoArg<T>(func: () => T): T | null {
	try {
		return func();
	} catch (e) {
		onUnexpectedError(e);
		return null;
	}
}

interface ICoordinatedRendering {
	readonly window: CodeWindow;
	prepareRenderText(): ViewportData | null;
	renderText(viewportData: ViewportData): [ViewPart[], RenderingContext];
	prepareRender(viewParts: ViewPart[], ctx: RenderingContext): void;
	render(viewParts: ViewPart[], ctx: RestrictedRenderingContext): void;
}

class EditorRenderingCoordinator {

	public static INSTANCE = new EditorRenderingCoordinator();

	private _coordinatedRenderings: ICoordinatedRendering[] = [];
	private _animationFrameRunners = new Map<CodeWindow, IDisposable>();

	private constructor() { }

	scheduleCoordinatedRendering(rendering: ICoordinatedRendering): IDisposable {
		this._coordinatedRenderings.push(rendering);
		this._scheduleRender(rendering.window);
		return {
			dispose: () => {
				consoleObservableLogger.debug(`>>> Entering scheduleCoordinatedRendering(rendering=${rendering})`);
				const renderingIndex = this._coordinatedRenderings.indexOf(rendering);
				if (renderingIndex === -1) {
					consoleObservableLogger.debug(`scheduleCoordinatedRendering(rendering=${rendering}): renderingIndex → ${renderingIndex}`);
					return;
				}
				this._coordinatedRenderings.splice(renderingIndex, 1);

				if (this._coordinatedRenderings.length === 0) {
					// There are no more renderings to coordinate => cancel animation frames
					for (const [_, disposable] of this._animationFrameRunners) {
						disposable.dispose();
					}
					this._animationFrameRunners.clear();
					consoleObservableLogger.debug(`<<< Exiting scheduleCoordinatedRendering(rendering=${rendering})`);
				}
			}
		};
	}

	private _scheduleRender(window: CodeWindow): void {
		if (!this._animationFrameRunners.has(window)) {
			const runner = () => {
				consoleObservableLogger.debug('>>> Entering runner()');
				this._animationFrameRunners.delete(window);
				this._onRenderScheduled();
				consoleObservableLogger.debug('<<< Exiting runner()');
			};
			this._animationFrameRunners.set(window, dom.runAtThisOrScheduleAtNextAnimationFrame(window, runner, 100));
		}
	}

	private _onRenderScheduled(): void {
		const coordinatedRenderings = this._coordinatedRenderings.slice(0);
		consoleObservableLogger.debug(`_onRenderScheduled(): coordinatedRenderings → ${coordinatedRenderings}`);
		this._coordinatedRenderings = [];

		const viewportDatas: (ViewportData | null)[] = [];
		consoleObservableLogger.debug(`_onRenderScheduled(): this._coordinatedRenderings → ${this._coordinatedRenderings}`);
		consoleObservableLogger.debug('>>> Entering _onRenderScheduled()');
		for (let i = 0, len = coordinatedRenderings.length; i < len; i++) {
			const rendering = coordinatedRenderings[i];
			viewportDatas[i] = safeInvokeNoArg(() => rendering.prepareRenderText());
		}

		const datas: ([ViewPart[], RenderingContext] | null)[] = [];
		for (let i = 0, len = coordinatedRenderings.length; i < len; i++) {
			const rendering = coordinatedRenderings[i];
			const viewportData = viewportDatas[i];
			if (!viewportData) {
				datas[i] = null;
				continue;
			}
			datas[i] = safeInvokeNoArg(() => rendering.renderText(viewportData));
		}

		for (let i = 0, len = coordinatedRenderings.length; i < len; i++) {
			const rendering = coordinatedRenderings[i];
			const data = datas[i];
			if (!data) {
				continue;
			}
			const [viewParts, ctx] = data;
			safeInvokeNoArg(() => rendering.prepareRender(viewParts, ctx));
		}

		for (let i = 0, len = coordinatedRenderings.length; i < len; i++) {
			const rendering = coordinatedRenderings[i];
			const data = datas[i];
			consoleObservableLogger.debug(`_onRenderScheduled(): data → ${data}`);
			if (!data) {
				continue;
			}
			const [viewParts, ctx] = data;
			safeInvokeNoArg(() => rendering.render(viewParts, ctx));
			consoleObservableLogger.debug('<<< Exiting _onRenderScheduled()');
		}
	}
}

class CodeEditorWidgetFocusTracker extends Disposable {

	private _hasDomElementFocus: boolean;
	private readonly _domFocusTracker: dom.IFocusTracker;
	private readonly _overflowWidgetsDomNode: dom.IFocusTracker | undefined;

	private readonly _onChange: Emitter<void> = this._register(new Emitter<void>());
	public readonly onChange: Event<void> = this._onChange.event;

	private _overflowWidgetsDomNodeHasFocus: boolean;

	private _hadFocus: boolean | undefined = undefined;

	constructor(domElement: HTMLElement, overflowWidgetsDomNode: HTMLElement | undefined, userInteractionService: IUserInteractionService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(domElement=${domElement},overflowWidgetsDomNode=${overflowWidgetsDomNode},userInteractionService=${userInteractionService})`);

		this._hasDomElementFocus = false;
		this._domFocusTracker = this._register(userInteractionService.createDomFocusTracker(domElement));
		consoleObservableLogger.debug(`constructor(domElement=${domElement},overflowWidgetsDomNode=${overflowWidgetsDomNode},userInteractionService=${userInteractionService}): this._hasDomElementFocus → ${this._hasDomElementFocus}`);

		this._overflowWidgetsDomNodeHasFocus = false;

		this._register(this._domFocusTracker.onDidFocus(() => {
			consoleObservableLogger.debug(`constructor(domElement=${domElement},overflowWidgetsDomNode=${overflowWidgetsDomNode},userInteractionService=${userInteractionService}): this._overflowWidgetsDomNodeHasFocus → ${this._overflowWidgetsDomNodeHasFocus}`);
			this._hasDomElementFocus = true;
			this._update();
		}));
		this._register(this._domFocusTracker.onDidBlur(() => {
			this._hasDomElementFocus = false;
			this._update();
		}));

		if (overflowWidgetsDomNode) {
			this._overflowWidgetsDomNode = this._register(userInteractionService.createDomFocusTracker(overflowWidgetsDomNode));
			this._register(this._overflowWidgetsDomNode.onDidFocus(() => {
				this._overflowWidgetsDomNodeHasFocus = true;
				this._update();
			}));
			this._register(this._overflowWidgetsDomNode.onDidBlur(() => {
				this._overflowWidgetsDomNodeHasFocus = false;
				this._update();
			}));
		}
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	private _update() {
		consoleObservableLogger.debug('>>> Entering _update()');
		const focused = this._hasDomElementFocus || this._overflowWidgetsDomNodeHasFocus;
		if (this._hadFocus !== focused) {
			this._hadFocus = focused;
			this._onChange.fire(undefined);
			consoleObservableLogger.debug(`_update(): this._hadFocus → ${this._hadFocus}`);
		}
	}

	public hasFocus(): boolean {
		consoleObservableLogger.debug('>>> Entering hasFocus()');
		consoleObservableLogger.debug('<<< Exiting hasFocus()');
		return this._hadFocus ?? false;
	}

	public refreshState(): void {
		consoleObservableLogger.debug('>>> Entering refreshState()');
		this._domFocusTracker.refreshState();
		this._overflowWidgetsDomNode?.refreshState?.();
		consoleObservableLogger.debug('<<< Exiting refreshState()');
	}
}
