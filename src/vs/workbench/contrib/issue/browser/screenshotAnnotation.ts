consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, EventType, getWindow } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Button } from '../../../../base/browser/ui/button/button.js';
import { renderIcon } from '../../../../base/browser/ui/iconLabel/iconLabels.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { defaultButtonStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { IScreenshot } from './issueReporterOverlay.js';

const enum AnnotationTool {
	Select = 'select',
	Freehand = 'freehand',
	Rectangle = 'rectangle',
	Ellipse = 'ellipse',
	Arrow = 'arrow',
	Text = 'text',
	Eraser = 'eraser',
	Pan = 'pan',
	Crop = 'crop',
	Move = 'move',
}

const COLORS = [
	'#ff3b30', // red
	'#007aff', // blue
	'#34c759', // green
	'#ffcc00', // yellow
	'#000000', // black
	'#ffffff', // white
];

const LIGHT_SWATCH_COLORS = new Set(['#34c759', '#ffcc00', '#ffffff', 'transparent']);

const FONT_FAMILIES = [
	{ label: 'Sans-serif', value: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
	{ label: 'Monospace', value: '"Cascadia Code", "Fira Code", Consolas, monospace' },
	{ label: 'Serif', value: 'Georgia, "Times New Roman", serif' },
];

const DEFAULT_TEXT_BOX_WIDTH = 240;
const MIN_TEXT_BOX_WIDTH = 48;
const TEXT_DRAG_THRESHOLD = 4;
/** Padding on each side of the displayed image inside the canvas container at fit-to-window scale. */
const CANVAS_BREATHING_ROOM = 64;
const FILL_COLORS = ['transparent', ...COLORS];
const STROKE_WIDTHS = [2, 4, 8, 12];
const TEXT_SIZES = [14, 18, 24, 32, 48];

export interface IAnnotationDrawAction {
	readonly type: AnnotationTool;
	strokeColor: string;
	fillColor?: string;
	opacity: number;
	lineWidth: number;
	fontSize?: number;
	fontFamily?: string;
	points?: { x: number; y: number }[];
	rect?: { x: number; y: number; width: number; height: number };
	ellipseRect?: { x: number; y: number; width: number; height: number };
	arrowStart?: { x: number; y: number };
	arrowEnd?: { x: number; y: number };
	text?: string;
	textPos?: { x: number; y: number };
	textWidth?: number;
	/** Only set for type === AnnotationTool.Eraser: the batch of actions removed in one stroke. */
	erasedActions?: IAnnotationDrawAction[];
	/** Only set for type === AnnotationTool.Eraser: the original index (in `actions[]`) of each erased action at the moment it was removed. */
	erasedIndices?: number[];
	/** Only set for type === AnnotationTool.Crop: the crop active before this action. null means no crop (full original image). */
	cropFrom?: { x: number; y: number; width: number; height: number } | null;
	/** Only set for type === AnnotationTool.Crop: the crop active after this action. null means no crop (full original image). */
	cropTo?: { x: number; y: number; width: number; height: number } | null;
	/** Only set for type === AnnotationTool.Move: the action that was moved or resized. */
	moveTarget?: IAnnotationDrawAction;
	/** Only set for type === AnnotationTool.Move: snapshot of geometric fields before the change. */
	moveBefore?: IAnnotationMoveSnapshot;
	/** Only set for type === AnnotationTool.Move: snapshot of geometric fields after the change. */
	moveAfter?: IAnnotationMoveSnapshot;
}

interface IAnnotationMoveSnapshot {
	points?: { x: number; y: number }[];
	rect?: { x: number; y: number; width: number; height: number };
	ellipseRect?: { x: number; y: number; width: number; height: number };
	arrowStart?: { x: number; y: number };
	arrowEnd?: { x: number; y: number };
	textPos?: { x: number; y: number };
	textWidth?: number;
}

type DrawAction = IAnnotationDrawAction;

export interface IAnnotationEditorState {
	readonly actions: readonly IAnnotationDrawAction[];
	readonly undoneActions: readonly IAnnotationDrawAction[];
	readonly crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
}

export interface IAnnotationSaveResult {
	readonly dataUrl: string;
	readonly state: IAnnotationEditorState;
}

function cloneDrawAction(action: IAnnotationDrawAction, identityMap: Map<IAnnotationDrawAction, IAnnotationDrawAction> = new Map()): IAnnotationDrawAction {
	const existing = identityMap.get(action);
	consoleObservableLogger.debug(`cloneDrawAction(action=${action},identityMap=${identityMap}): existing → ${existing}`);
	if (existing) {
		consoleObservableLogger.debug(`>>> Entering cloneDrawAction(action=${action},identityMap=${identityMap})`);
		consoleObservableLogger.debug(`<<< Exiting cloneDrawAction(action=${action},identityMap=${identityMap})`);
		return existing;
	}
	const clone: IAnnotationDrawAction = {
		type: action.type,
		strokeColor: action.strokeColor,
		fillColor: action.fillColor,
		opacity: action.opacity,
		lineWidth: action.lineWidth,
		fontSize: action.fontSize,
		fontFamily: action.fontFamily,
		points: action.points ? action.points.map(p => ({ x: p.x, y: p.y })) : undefined,
		rect: action.rect ? { ...action.rect } : undefined,
		ellipseRect: action.ellipseRect ? { ...action.ellipseRect } : undefined,
		arrowStart: action.arrowStart ? { ...action.arrowStart } : undefined,
		arrowEnd: action.arrowEnd ? { ...action.arrowEnd } : undefined,
		text: action.text,
		textPos: action.textPos ? { ...action.textPos } : undefined,
		textWidth: action.textWidth,
		cropFrom: action.cropFrom === undefined ? undefined : action.cropFrom === null ? null : { ...action.cropFrom },
		cropTo: action.cropTo === undefined ? undefined : action.cropTo === null ? null : { ...action.cropTo },
		moveBefore: action.moveBefore ? cloneMoveSnapshot(action.moveBefore) : undefined,
		moveAfter: action.moveAfter ? cloneMoveSnapshot(action.moveAfter) : undefined,
	};
	identityMap.set(action, clone);
	// Resolve references after registering self so cyclic structures don't recurse forever.
	clone.erasedActions = action.erasedActions ? action.erasedActions.map(a => cloneDrawAction(a, identityMap)) : undefined;
	clone.erasedIndices = action.erasedIndices ? action.erasedIndices.slice() : undefined;
	clone.moveTarget = action.moveTarget ? cloneDrawAction(action.moveTarget, identityMap) : undefined;
	return clone;
}

function cloneMoveSnapshot(s: IAnnotationMoveSnapshot): IAnnotationMoveSnapshot {
	consoleObservableLogger.debug(`>>> Entering cloneMoveSnapshot(s=${s})`);
	consoleObservableLogger.debug(`<<< Exiting cloneMoveSnapshot(s=${s})`);
	return {
		points: s.points ? s.points.map(p => ({ x: p.x, y: p.y })) : undefined,
		rect: s.rect ? { ...s.rect } : undefined,
		ellipseRect: s.ellipseRect ? { ...s.ellipseRect } : undefined,
		arrowStart: s.arrowStart ? { ...s.arrowStart } : undefined,
		arrowEnd: s.arrowEnd ? { ...s.arrowEnd } : undefined,
		textPos: s.textPos ? { ...s.textPos } : undefined,
		textWidth: s.textWidth,
	};
}

function captureMoveSnapshot(action: IAnnotationDrawAction): IAnnotationMoveSnapshot {
	consoleObservableLogger.debug(`>>> Entering captureMoveSnapshot(action=${action})`);
	consoleObservableLogger.debug(`<<< Exiting captureMoveSnapshot(action=${action})`);
	return cloneMoveSnapshot({
		points: action.points,
		rect: action.rect,
		ellipseRect: action.ellipseRect,
		arrowStart: action.arrowStart,
		arrowEnd: action.arrowEnd,
		textPos: action.textPos,
		textWidth: action.textWidth,
	});
}

function applyMoveSnapshot(action: IAnnotationDrawAction, snapshot: IAnnotationMoveSnapshot): void {
	consoleObservableLogger.debug(`>>> Entering applyMoveSnapshot(action=${action},snapshot=${snapshot})`);
	const fresh = cloneMoveSnapshot(snapshot);
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): fresh → ${fresh}`);
	action.points = fresh.points;
	action.rect = fresh.rect;
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): action.points → ${action.points}`);
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): action.rect → ${action.rect}`);
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): action.ellipseRect → ${action.ellipseRect}`);
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): action.arrowStart → ${action.arrowStart}`);
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): action.arrowEnd → ${action.arrowEnd}`);
	consoleObservableLogger.debug(`applyMoveSnapshot(action=${action},snapshot=${snapshot}): action.textPos → ${action.textPos}`);
	action.ellipseRect = fresh.ellipseRect;
	action.arrowStart = fresh.arrowStart;
	action.arrowEnd = fresh.arrowEnd;
	action.textPos = fresh.textPos;
	action.textWidth = fresh.textWidth;
}

function moveSnapshotsEqual(a: IAnnotationMoveSnapshot, b: IAnnotationMoveSnapshot): boolean {
	consoleObservableLogger.debug(`>>> Entering moveSnapshotsEqual(a=${a},b=${b})`);
	consoleObservableLogger.debug(`<<< Exiting moveSnapshotsEqual(a=${a},b=${b})`);
	return JSON.stringify(a) === JSON.stringify(b);
}

export class ScreenshotAnnotationEditor {

	private readonly disposables = new DisposableStore();
	private readonly toolOptionsDisposables = new DisposableStore();
	private readonly _onDidSave = new Emitter<IAnnotationSaveResult>();
	readonly onDidSave: Event<IAnnotationSaveResult> = this._onDidSave.event;
	private readonly _onDidCancel = new Emitter<void>();
	readonly onDidCancel: Event<void> = this._onDidCancel.event;

	private container!: HTMLElement;
	private canvas!: HTMLCanvasElement;
	private ctx!: CanvasRenderingContext2D;

	private activeTool: AnnotationTool = AnnotationTool.Freehand;
	private activeStrokeColor = COLORS[0];
	private activeFillColor = 'transparent';
	private activeLineWidth = 4;
	private activeOpacity = 1;
	private readonly actions: DrawAction[] = [];
	private readonly undoneActions: DrawAction[] = [];
	private currentAction: DrawAction | null = null;
	private isDrawing = false;
	private isErasing = false;
	/** Actions erased during the current pointer drag; committed to undo stack on pointer-up. */
	private pendingEraseActions: DrawAction[] = [];
	/** Original index (in `actions[]`) of each entry in `pendingEraseActions`, captured at the moment it was removed. */
	private pendingEraseIndices: number[] = [];

	private imageElement: HTMLImageElement | null = null;
	private imageWidth = 0;
	private imageHeight = 0;
	private scale = 1;

	// Pan & zoom
	private panX = 0;
	private panY = 0;
	private isPanning = false;
	private lastPanPoint = { x: 0, y: 0 };

	// Crop with handles
	private cropMode = false;
	private cropRegion: { x: number; y: number; width: number; height: number } | null = null;
	private cropDragHandle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move' | null = null;
	private cropDragStart = { x: 0, y: 0 };
	private cropRegionStart: { x: number; y: number; width: number; height: number } | null = null;
	private hasUserZoomed = false;
	/** Pending wheel-zoom delta accumulated across rapid wheel events; flushed on rAF. */
	private pendingZoom: { factor: number; cx: number; cy: number } | null = null;
	private pendingZoomRaf = 0;

	// Original image preserved so crops can be expanded back
	private originalImage: { element: HTMLImageElement; width: number; height: number } | null = null;
	// Current crop region in original-image coords (null = no crop applied)
	private currentCrop: { x: number; y: number; width: number; height: number } | null = null;
	// Pre-crop state restored on Cancel
	private preCropState: { element: HTMLImageElement; width: number; height: number; currentCrop: { x: number; y: number; width: number; height: number } | null } | null = null;
	private mainToolbar: HTMLElement | null = null;
	private cropToolbar: HTMLElement | null = null;

	/** Annotations are stored in original-image coords. While in crop mode the canvas already shows the original image, so the offset is 0. */
	private get cropOffsetX(): number { return this.cropMode ? 0 : (this.currentCrop?.x ?? 0); }
	private get cropOffsetY(): number { return this.cropMode ? 0 : (this.currentCrop?.y ?? 0); }

	// Selection (Select tool)
	private selectedActionIndex = -1;
	private isDraggingSelected = false;
	private isResizingSelectedText = false;
	private dragStart = { x: 0, y: 0 };
	private selectedTextResizeStartWidth = DEFAULT_TEXT_BOX_WIDTH;
	/** Captured at the start of a Select-tool drag/resize so a Move sentinel can be committed on pointer-up. */
	private pendingMove: { target: DrawAction; before: IAnnotationMoveSnapshot } | null = null;

	// Text configuration
	private activeFontSize = 18;
	private activeFontFamily = FONT_FAMILIES[0].value;
	private textPlacementState: {
		start: { x: number; y: number };
		current: { x: number; y: number };
		pointerId: number;
	} | null = null;
	private textEditState: {
		pos: { x: number; y: number };
		text: string;
		caretIndex: number;
		strokeColor: string;
		fillColor: string;
		opacity: number;
		fontSize: number;
		fontFamily: string;
		width: number;
		showBoxOutline: boolean;
	} | null = null;
	private textEditor: HTMLTextAreaElement | null = null;
	private textCaretVisible = true;
	private textCaretInterval: number | null = null;

	// Tool buttons (for active state management)
	private readonly toolButtons: { element: HTMLElement; tool: AnnotationTool }[] = [];
	private undoBtn: HTMLButtonElement | null = null;
	private redoBtn: HTMLButtonElement | null = null;
	private toolOptionsPopover: HTMLElement | null = null;


	constructor(
		private readonly screenshot: IScreenshot,
		private readonly parentElement: HTMLElement,
		private readonly initialState?: IAnnotationEditorState,
	) {
		this.createUI();
		this.loadImage();
	}

	private createUI(): void {
		this.container = append(this.parentElement, $('div.issue-reporter-annotation-overlay'));
		this.container.tabIndex = -1;

		// Main toolbar (hidden during crop mode)
		const toolbar = append(this.container, $('div.annotation-toolbar'));
		consoleObservableLogger.debug(`createUI(): toolbar → ${toolbar}`);
		this.mainToolbar = toolbar;

		// 1. Drawing tools: Select, Pan, Crop, Draw, Rectangle, Ellipse, Arrow
		const drawingTools: { tool: AnnotationTool; label: string; icon: HTMLSpanElement }[] = [
			{ tool: AnnotationTool.Select, label: localize('select', "Select / Move"), icon: renderIcon(Codicon.inspect) },
			{ tool: AnnotationTool.Pan, label: localize('pan', "Pan"), icon: renderIcon(Codicon.move) },
		];
		for (const { tool, label, icon } of drawingTools) {
			consoleObservableLogger.debug('>>> Entering createUI()');
			consoleObservableLogger.debug(`createUI(): this.mainToolbar → ${this.mainToolbar}`);
			consoleObservableLogger.debug('<<< Exiting createUI()');
			this.addToolButton(toolbar, tool, label, icon);
		}

		// 2. Crop tool
		const cropBtn = append(toolbar, $('button.tool-btn.crop-btn'));
		consoleObservableLogger.debug(`createUI(): cropBtn → ${cropBtn}`);
		cropBtn.appendChild(renderIcon(Codicon.screenCut));
		cropBtn.title = localize('crop', "Crop");
		cropBtn.setAttribute('aria-label', localize('crop', "Crop"));
		this.toolButtons.push({ element: cropBtn, tool: AnnotationTool.Crop });
		this.disposables.add(addDisposableListener(cropBtn, EventType.CLICK, () => {
			this.setActiveTool(AnnotationTool.Crop);
		}));

		// 3. More drawing tools
		const moreDrawingTools: { tool: AnnotationTool; label: string; icon: HTMLSpanElement }[] = [
			{ tool: AnnotationTool.Freehand, label: localize('freehand', "Draw"), icon: renderIcon(Codicon.edit) },
			{ tool: AnnotationTool.Rectangle, label: localize('rectangle', "Rectangle"), icon: renderIcon(Codicon.primitiveSquare) },
			{ tool: AnnotationTool.Ellipse, label: localize('ellipse', "Ellipse"), icon: renderIcon(Codicon.circle) },
			{ tool: AnnotationTool.Arrow, label: localize('arrow', "Arrow"), icon: renderIcon(Codicon.arrowRight) },
			{ tool: AnnotationTool.Eraser, label: localize('eraser', "Eraser"), icon: renderIcon(Codicon.eraser) },
		];
		for (const { tool, label, icon } of moreDrawingTools) {
			this.addToolButton(toolbar, tool, label, icon);
		}

		// 4. Text tool
		this.addToolButton(toolbar, AnnotationTool.Text, localize('text', "Text"), renderIcon(Codicon.symbolString));

		this.toolOptionsPopover = append(this.container, $('div.annotation-tool-options-popover'));
		this.toolOptionsPopover.style.display = 'none';
		this.disposables.add(addDisposableListener(this.container, EventType.CLICK, e => {
			if (!this.toolOptionsPopover || this.toolOptionsPopover.style.display === 'none') {
				return;
			}
			const target = e.target as Node;
			if (!this.toolOptionsPopover.contains(target) && !this.toolButtons.some(button => button.element.contains(target))) {
				this.hideToolOptions();
			}
		}));
		this.renderToolOptions();

		// 5. Separator
		append(toolbar, $('div.toolbar-separator'));

		// 6. Undo button
		const undoBtn = append(toolbar, $('button.tool-btn')) as HTMLButtonElement;
		consoleObservableLogger.debug(`createUI(): undoBtn → ${undoBtn}`);
		undoBtn.appendChild(renderIcon(Codicon.discard));
		undoBtn.title = localize('undo', "Undo");
		undoBtn.setAttribute('aria-label', localize('undo', "Undo"));
		this.disposables.add(addDisposableListener(undoBtn, EventType.CLICK, () => this.undo()));
		this.undoBtn = undoBtn;

		consoleObservableLogger.debug(`createUI(): this.undoBtn → ${this.undoBtn}`);
		// 7. Redo button
		const redoBtn = append(toolbar, $('button.tool-btn')) as HTMLButtonElement;
		consoleObservableLogger.debug(`createUI(): redoBtn → ${redoBtn}`);
		redoBtn.appendChild(renderIcon(Codicon.redo));
		redoBtn.title = localize('redo', "Redo");
		redoBtn.setAttribute('aria-label', localize('redo', "Redo"));
		this.disposables.add(addDisposableListener(redoBtn, EventType.CLICK, () => this.redo()));
		this.redoBtn = redoBtn;
		this.updateUndoRedoState();
		consoleObservableLogger.debug(`createUI(): this.redoBtn → ${this.redoBtn}`);

		// 8. Separator
		append(toolbar, $('div.toolbar-separator'));

		// 9. Discard button
		const discardBtn = this.disposables.add(new Button(toolbar, { ...defaultButtonStyles, secondary: true }));
		consoleObservableLogger.debug(`createUI(): discardBtn → ${discardBtn}`);
		discardBtn.label = localize('discard', "Discard");
		this.disposables.add(discardBtn.onDidClick(() => {
			this.cancelTextEdit();
			this._onDidCancel.fire();
			this.dispose();
		}));

		// 10. Save button
		const saveBtn = this.disposables.add(new Button(toolbar, defaultButtonStyles));
		consoleObservableLogger.debug(`createUI(): saveBtn → ${saveBtn}`);
		saveBtn.label = localize('save', "Save");
		this.disposables.add(saveBtn.onDidClick(() => {
			this.commitTextEdit();
			const dataUrl = this.compositeToDataUrl();
			consoleObservableLogger.debug(`createUI(): dataUrl → ${dataUrl}`);
			this._onDidSave.fire({ dataUrl, state: this.captureState() });
			this.dispose();
		}));

		// Crop toolbar (shown only during crop mode, hidden by default)
		const cropToolbar = append(this.container, $('div.annotation-toolbar.annotation-crop-toolbar'));
		consoleObservableLogger.debug(`createUI(): cropToolbar → ${cropToolbar}`);
		cropToolbar.style.display = 'none';
		this.cropToolbar = cropToolbar;

		consoleObservableLogger.debug(`createUI(): this.cropToolbar → ${this.cropToolbar}`);
		const cropCancelBtn = this.disposables.add(new Button(cropToolbar, { ...defaultButtonStyles, secondary: true }));
		consoleObservableLogger.debug(`createUI(): cropCancelBtn → ${cropCancelBtn}`);
		cropCancelBtn.label = localize('cancel', "Cancel");
		this.disposables.add(cropCancelBtn.onDidClick(() => {
			this.cancelCrop();
		}));

		const cropApplyBtn = this.disposables.add(new Button(cropToolbar, defaultButtonStyles));
		consoleObservableLogger.debug(`createUI(): cropApplyBtn → ${cropApplyBtn}`);
		cropApplyBtn.label = localize('apply', "Apply");
		this.disposables.add(cropApplyBtn.onDidClick(() => {
			this.commitCrop();
		}));

		// Hint label
		const hint = append(this.container, $('div.annotation-hint'));
		consoleObservableLogger.debug(`createUI(): hint → ${hint}`);
		hint.textContent = localize('annotationHint', "Edit screenshot to highlight the problem");

		// Canvas container
		const canvasContainer = append(this.container, $('div.annotation-canvas-container'));
		consoleObservableLogger.debug(`createUI(): canvasContainer → ${canvasContainer}`);
		this.canvas = append(canvasContainer, $('canvas')) as HTMLCanvasElement;
		const ctx = this.canvas.getContext('2d');
		if (!ctx) {
			consoleObservableLogger.debug(`createUI(): ctx → ${ctx}`);
			throw new Error('Failed to get 2D canvas context');
		}
		this.ctx = ctx;

		consoleObservableLogger.debug(`createUI(): this.ctx → ${this.ctx}`);
		// Canvas pointer events
		this.disposables.add(addDisposableListener(this.canvas, EventType.POINTER_DOWN, e => this.onPointerDown(e)));
		this.disposables.add(addDisposableListener(this.canvas, EventType.POINTER_MOVE, e => this.onPointerMove(e)));
		this.disposables.add(addDisposableListener(this.canvas, EventType.POINTER_UP, e => this.onPointerUp(e)));

		// Double-click to apply crop
		this.disposables.add(addDisposableListener(this.canvas, EventType.DBLCLICK, () => {
			this.commitCrop();
		}));

		// Wheel: touchpad two-finger scroll → pan; Ctrl+wheel or pinch → zoom around cursor
		this.disposables.add(addDisposableListener(canvasContainer, EventType.WHEEL, (e: WheelEvent) => {
			e.preventDefault();
			if (e.ctrlKey) {
				// Pinch-to-zoom on touchpad (browser synthesises ctrlKey) or Ctrl+scroll.
				// Wheel events can fire faster than we can redraw at high zoom levels,
				// so we coalesce the deltas and flush once per animation frame. This keeps
				// the canvas reallocation/redraw cost bounded and lets other input (like
				// drawing) interleave responsively.
				const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
				const factor = delta < 0 ? 1.1 : 0.9;
				const containerRect = canvasContainer.getBoundingClientRect();
				consoleObservableLogger.debug(`createUI(): containerRect → ${containerRect}`);
				const cx = e.clientX - (containerRect.left + containerRect.width / 2);
				consoleObservableLogger.debug(`createUI(): cx → ${cx}`);
				const cy = e.clientY - (containerRect.top + containerRect.height / 2);
				consoleObservableLogger.debug(`createUI(): cy → ${cy}`);
				if (this.pendingZoom) {
					this.pendingZoom.factor *= factor;
					this.pendingZoom.cx = cx;
					this.pendingZoom.cy = cy;
				} else {
					this.pendingZoom = { factor, cx, cy };
				}
				if (!this.pendingZoomRaf) {
					consoleObservableLogger.debug(`createUI(): this.pendingZoom → ${this.pendingZoom}`);
					const targetWindow = getWindow(this.canvas);
					consoleObservableLogger.debug(`createUI(): targetWindow → ${targetWindow}`);
					this.pendingZoomRaf = targetWindow.requestAnimationFrame(() => {
						this.pendingZoomRaf = 0;
						this.flushPendingZoom();
					});
				}
			} else {
				consoleObservableLogger.debug(`createUI(): this.pendingZoomRaf → ${this.pendingZoomRaf}`);
				// Two-finger scroll on touchpad (or plain scroll wheel) → pan
				this.panX -= e.deltaX;
				this.panY -= e.deltaY;
				this.clampPan();
				this.canvas.style.transform = `translate(${this.panX}px, ${this.panY}px)`;
			}
		}, { passive: false }));

		// Keyboard shortcuts
		this.disposables.add(addDisposableListener(this.container, EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if (this.textEditState) {
				return;
			}
			if (this.textPlacementState && e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				this.cancelTextPlacement();
				return;
			}
			if (e.key === 'Escape') {
				if (this.cropMode) {
					e.preventDefault();
					e.stopPropagation();
					this.cancelCrop();
					return;
				}
				if (this.selectedActionIndex >= 0) {
					this.selectedActionIndex = -1;
					this.redraw();
					consoleObservableLogger.debug(`createUI(): this.selectedActionIndex → ${this.selectedActionIndex}`);
					return;
				}
				e.preventDefault();
				e.stopPropagation();
				this._onDidCancel.fire();
				this.dispose();
			} else if (e.key === 'Enter' && this.cropMode) {
				e.preventDefault();
				this.commitCrop();
			} else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selectedActionIndex >= 0) {
				e.preventDefault();
				const removedIndex = this.selectedActionIndex;
				const [removed] = this.actions.splice(removedIndex, 1);
				this.selectedActionIndex = -1;
				// Record the deletion as an Eraser sentinel so undo/redo works just
				// like the eraser tool.
				this.actions.push({
					type: AnnotationTool.Eraser,
					strokeColor: '',
					opacity: 1,
					lineWidth: 0,
					erasedActions: [removed],
					erasedIndices: [removedIndex],
				});
				this.undoneActions.length = 0;
				this.updateUndoRedoState();
				this.redraw();
			}
		}));

		// Re-fit canvas when container resizes
		const resizeObserver = new ResizeObserver(() => {
			if (this.imageElement) {
				// On resize, ensure the user's current zoom is still at least the new fit-to-window
				// scale. Without this, growing the window after zooming out could leave the image
				// orphaned in the centre with empty space around it that can't be filled.
				if (this.hasUserZoomed) {
					const minScale = this.getFitScale();
					consoleObservableLogger.debug(`createUI(): minScale → ${minScale}`);
					if (this.scale < minScale) {
						this.scale = minScale;
					}
				}
				this.sizeCanvas();
				consoleObservableLogger.debug(`createUI(): this.scale → ${this.scale}`);
				this.clampPan();
				this.canvas.style.transform = `translate(${this.panX}px, ${this.panY}px)`;
				this.redraw();
			}
		});
		resizeObserver.observe(canvasContainer);
		consoleObservableLogger.debug(`createUI(): resizeObserver → ${resizeObserver}`);
		this.disposables.add({ dispose: () => resizeObserver.disconnect() });
	}

	private addToolButton(toolbar: HTMLElement, tool: AnnotationTool, label: string, icon: HTMLSpanElement): void {
		const btn = append(toolbar, $('button.tool-btn'));
		consoleObservableLogger.debug(`addToolButton(toolbar=${toolbar},tool=${tool},label=${label},icon=${icon}): btn → ${btn}`);
		btn.appendChild(icon);
		btn.title = label;
		consoleObservableLogger.debug(`addToolButton(toolbar=${toolbar},tool=${tool},label=${label},icon=${icon}): btn.title → ${btn.title}`);
		btn.setAttribute('aria-label', label);
		btn.setAttribute('aria-pressed', String(tool === this.activeTool));
		if (tool === this.activeTool) {
			consoleObservableLogger.debug(`>>> Entering addToolButton(toolbar=${toolbar},tool=${tool},label=${label},icon=${icon})`);
			consoleObservableLogger.debug(`<<< Exiting addToolButton(toolbar=${toolbar},tool=${tool},label=${label},icon=${icon})`);
			btn.classList.add('active');
		}
		this.toolButtons.push({ element: btn, tool });
		this.disposables.add(addDisposableListener(btn, EventType.CLICK, e => {
			e.stopPropagation();
			this.setActiveTool(tool);
		}));
		consoleObservableLogger.debug('>>> Entering dispose()');
		consoleObservableLogger.debug(`dispose(): this.pendingZoomRaf → ${this.pendingZoomRaf}`);
		consoleObservableLogger.debug(`dispose(): this.pendingZoom → ${this.pendingZoom}`);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private renderToolOptions(): void {
		if (!this.toolOptionsPopover) {
			consoleObservableLogger.debug('>>> Entering renderToolOptions()');
			consoleObservableLogger.debug('<<< Exiting renderToolOptions()');
			return;
		}
		this.toolOptionsDisposables.clear();
		this.toolOptionsPopover.textContent = '';
		this.toolOptionsPopover.setAttribute('role', 'group');
		this.toolOptionsPopover.setAttribute('aria-label', localize('toolOptions', "Tool Options"));

		this.appendColorOptions(
			this.toolOptionsPopover,
			this.activeTool === AnnotationTool.Text ? localize('textColor', "Text Color") : localize('strokeColor', "Stroke Color"),
			COLORS,
			this.activeStrokeColor,
			localize('setStrokeColor', "Set Stroke Color"),
			color => {
				this.activeStrokeColor = color;
				this.applyToolOptionsToTextEdit();
			}
		);
		consoleObservableLogger.debug(`renderToolOptions(): this.activeStrokeColor → ${this.activeStrokeColor}`);

		if (this.activeTool !== AnnotationTool.Freehand && this.activeTool !== AnnotationTool.Arrow) {
			this.appendColorOptions(
				this.toolOptionsPopover,
				this.activeTool === AnnotationTool.Text ? localize('textBackgroundColor', "Background Color") : localize('fillColor', "Fill Color"),
				FILL_COLORS,
				this.activeFillColor,
				localize('setFillColor', "Set Fill Color"),
				color => {
					this.activeFillColor = color;
					this.applyToolOptionsToTextEdit();
				}
			);
			consoleObservableLogger.debug(`renderToolOptions(): this.activeFillColor → ${this.activeFillColor}`);
		}

		this.appendSizeOptions(this.toolOptionsPopover);
		this.appendOpacityOptions(this.toolOptionsPopover);
	}

	private appendColorOptions(container: HTMLElement, label: string, colors: string[], selectedColor: string, ariaLabelPrefix: string, onSelect: (color: string) => void): void {
		const group = append(container, $('div.annotation-tool-options-group'));
		consoleObservableLogger.debug(`appendColorOptions(container=${container},label=${label},colors=${colors},selectedColor=${selectedColor},ariaLabelPrefix=${ariaLabelPrefix},onSelect=${onSelect}): group → ${group}`);
		append(group, $('span.annotation-tool-options-label')).textContent = label;
		const swatches = append(group, $('div.annotation-color-swatches'));
		consoleObservableLogger.debug(`appendColorOptions(container=${container},label=${label},colors=${colors},selectedColor=${selectedColor},ariaLabelPrefix=${ariaLabelPrefix},onSelect=${onSelect}): swatches → ${swatches}`);
		for (const color of colors) {
			const swatch = append(swatches, $('button.annotation-color-swatch')) as HTMLButtonElement;
			consoleObservableLogger.debug(`appendColorOptions(container=${container},label=${label},colors=${colors},selectedColor=${selectedColor},ariaLabelPrefix=${ariaLabelPrefix},onSelect=${onSelect}): swatch → ${swatch}`);
			const isTransparent = color === 'transparent';
			swatch.classList.toggle('transparent', isTransparent);
			swatch.classList.toggle('light-swatch', LIGHT_SWATCH_COLORS.has(color));
			swatch.style.backgroundColor = isTransparent ? 'transparent' : color;
			swatch.setAttribute('aria-label', isTransparent ? localize('transparentColor', "{0}: Transparent", ariaLabelPrefix) : localize('colorValue', "{0}: {1}", ariaLabelPrefix, color));
			swatch.setAttribute('aria-pressed', String(color === selectedColor));
			swatch.classList.toggle('active', color === selectedColor);
			this.toolOptionsDisposables.add(addDisposableListener(swatch, EventType.CLICK, e => {
				e.stopPropagation();
				onSelect(color);
				this.renderToolOptions();
				this.redraw();
			}));
		}
	}

	private appendSizeOptions(container: HTMLElement): void {
		const isText = this.activeTool === AnnotationTool.Text;
		const values = isText ? TEXT_SIZES : STROKE_WIDTHS;
		const selectedValue = isText ? this.activeFontSize : this.activeLineWidth;
		const group = append(container, $('div.annotation-tool-options-group'));
		consoleObservableLogger.debug(`appendSizeOptions(container=${container}): group → ${group}`);
		append(group, $('span.annotation-tool-options-label')).textContent = isText ? localize('textSize', "Text Size") : localize('strokeWidth', "Stroke Width");
		const buttons = append(group, $('div.annotation-size-buttons'));
		consoleObservableLogger.debug(`appendSizeOptions(container=${container}): buttons → ${buttons}`);
		for (const value of values) {
			consoleObservableLogger.debug(`>>> Entering appendSizeOptions(container=${container})`);
			const button = append(buttons, $('button.annotation-size-button')) as HTMLButtonElement;
			button.textContent = `${value}`;
			consoleObservableLogger.debug(`appendSizeOptions(container=${container}): button → ${button}`);
			consoleObservableLogger.debug(`appendSizeOptions(container=${container}): button.textContent → ${button.textContent}`);
			button.setAttribute('aria-label', isText ? localize('setTextSize', "Set Text Size to {0}px", value) : localize('setStrokeWidth', "Set Stroke Width to {0}px", value));
			button.setAttribute('aria-pressed', String(value === selectedValue));
			button.classList.toggle('active', value === selectedValue);
			this.toolOptionsDisposables.add(addDisposableListener(button, EventType.CLICK, e => {
				e.stopPropagation();
				if (isText) {
					this.activeFontSize = value;
				} else {
					consoleObservableLogger.debug(`appendSizeOptions(container=${container}): this.activeFontSize → ${this.activeFontSize}`);
					this.activeLineWidth = value;
				}
				this.applyToolOptionsToTextEdit();
				consoleObservableLogger.debug(`appendSizeOptions(container=${container}): this.activeLineWidth → ${this.activeLineWidth}`);
				this.renderToolOptions();
				this.redraw();
				consoleObservableLogger.debug(`<<< Exiting appendSizeOptions(container=${container})`);
			}));
		}
	}

	private appendOpacityOptions(container: HTMLElement): void {
		const group = append(container, $('div.annotation-tool-options-group.annotation-opacity-options'));
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): group → ${group}`);
		const label = append(group, $('label.annotation-tool-options-label'));
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): label → ${label}`);
		label.textContent = localize('opacity', "Opacity");
		const input = append(group, $('input.annotation-opacity-slider')) as HTMLInputElement;
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): input → ${input}`);
		input.type = 'range';
		input.min = '20';
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): input.type → ${input.type}`);
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): input.min → ${input.min}`);
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): input.max → ${input.max}`);
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): input.step → ${input.step}`);
		input.max = '100';
		input.step = '10';
		input.value = `${Math.round(this.activeOpacity * 100)}`;
		input.setAttribute('aria-label', localize('setOpacity', "Set Opacity"));
		const value = append(group, $('span.annotation-opacity-value'));
		consoleObservableLogger.debug(`appendOpacityOptions(container=${container}): value → ${value}`);
		value.textContent = `${input.value}%`;
		this.toolOptionsDisposables.add(addDisposableListener(input, EventType.INPUT, e => {
			consoleObservableLogger.debug(`>>> Entering appendOpacityOptions(container=${container})`);
			e.stopPropagation();
			this.activeOpacity = Number(input.value) / 100;
			value.textContent = `${input.value}%`;
			this.applyToolOptionsToTextEdit();
			this.redraw();
			consoleObservableLogger.debug(`<<< Exiting appendOpacityOptions(container=${container})`);
		}));
	}

	private applyToolOptionsToTextEdit(): void {
		if (!this.textEditState) {
			consoleObservableLogger.debug('>>> Entering applyToolOptionsToTextEdit()');
			consoleObservableLogger.debug('<<< Exiting applyToolOptionsToTextEdit()');
			return;
		}
		this.textEditState.strokeColor = this.activeStrokeColor;
		this.textEditState.fillColor = this.activeFillColor;
		this.textEditState.opacity = this.activeOpacity;
		this.textEditState.fontSize = this.activeFontSize;
	}

	private showToolOptions(anchor: HTMLElement): void {
		if (!this.toolOptionsPopover || !this.hasToolOptions(this.activeTool)) {
			consoleObservableLogger.debug(`>>> Entering showToolOptions(anchor=${anchor})`);
			this.hideToolOptions();
			return;
		}
		this.renderToolOptions();
		const containerRect = this.container.getBoundingClientRect();
		consoleObservableLogger.debug(`showToolOptions(anchor=${anchor}): containerRect → ${containerRect}`);
		const anchorRect = anchor.getBoundingClientRect();
		consoleObservableLogger.debug(`showToolOptions(anchor=${anchor}): anchorRect → ${anchorRect}`);
		this.toolOptionsPopover.style.top = `${anchorRect.bottom - containerRect.top + 6}px`;
		this.toolOptionsPopover.style.display = 'flex';
		const halfWidth = this.toolOptionsPopover.offsetWidth / 2;
		const desiredLeft = anchorRect.left + anchorRect.width / 2 - containerRect.left;
		const minLeft = halfWidth + 8;
		const maxLeft = Math.max(minLeft, containerRect.width - halfWidth - 8);
		this.toolOptionsPopover.style.left = `${Math.min(Math.max(desiredLeft, minLeft), maxLeft)}px`;
		consoleObservableLogger.debug(`showToolOptions(anchor=${anchor}): maxLeft → ${maxLeft}`);
	}

	private hideToolOptions(): void {
		if (this.toolOptionsPopover) {
			consoleObservableLogger.debug('>>> Entering hideToolOptions()');
			this.toolOptionsPopover.style.display = 'none';
			consoleObservableLogger.debug('<<< Exiting hideToolOptions()');
		}
	}

	private hasToolOptions(tool: AnnotationTool): boolean {
		consoleObservableLogger.debug(`>>> Entering hasToolOptions(tool=${tool})`);
		consoleObservableLogger.debug(`<<< Exiting hasToolOptions(tool=${tool})`);
		return tool === AnnotationTool.Freehand
			|| tool === AnnotationTool.Rectangle
			|| tool === AnnotationTool.Ellipse
			|| tool === AnnotationTool.Arrow
			|| tool === AnnotationTool.Text;
	}

	private setActiveTool(tool: AnnotationTool): void {
		if (this.textEditState && tool !== AnnotationTool.Text) {
			consoleObservableLogger.debug(`>>> Entering setActiveTool(tool=${tool})`);
			consoleObservableLogger.debug(`<<< Exiting setActiveTool(tool=${tool})`);
			this.commitTextEdit();
		}
		if (this.textPlacementState && tool !== AnnotationTool.Text) {
			this.cancelTextPlacement();
		}

		// Special handling for Crop: enter crop mode (don't change activeTool to Crop persistently)
		if (tool === AnnotationTool.Crop) {
			this.hideToolOptions();
			this.enterCropMode();
			return;
		}

		this.activeTool = tool;
		this.selectedActionIndex = -1;
		consoleObservableLogger.debug(`setActiveTool(tool=${tool}): this.activeTool → ${this.activeTool}`);
		for (const tb of this.toolButtons) {
			tb.element.classList.toggle('active', tb.tool === tool);
			consoleObservableLogger.debug(`setActiveTool(tool=${tool}): this.selectedActionIndex → ${this.selectedActionIndex}`);
			tb.element.setAttribute('aria-pressed', String(tb.tool === tool));
		}
		const activeToolButton = this.toolButtons.find(tb => tb.tool === tool)?.element;
		if (activeToolButton && this.hasToolOptions(tool)) {
			consoleObservableLogger.debug(`setActiveTool(tool=${tool}): activeToolButton → ${activeToolButton}`);
			this.showToolOptions(activeToolButton);
		} else {
			this.hideToolOptions();
		}
		this.canvas.style.cursor = tool === AnnotationTool.Select ? 'default' :
			tool === AnnotationTool.Pan ? 'grab' :
				tool === AnnotationTool.Eraser ? 'url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'24\' height=\'24\' viewport=\'0 0 24 24\'><circle cx=\'12\' cy=\'12\' r=\'9\' fill=\'none\' stroke=\'%23fff\' stroke-width=\'2\'/><circle cx=\'12\' cy=\'12\' r=\'9\' fill=\'none\' stroke=\'%23000\' stroke-width=\'1\' stroke-dasharray=\'2 2\'/></svg>") 12 12, cell' : 'crosshair';
		this.redraw();
	}

	private enterCropMode(): void {
		if (this.cropMode || !this.originalImage) {
			consoleObservableLogger.debug('>>> Entering enterCropMode()');
			consoleObservableLogger.debug('<<< Exiting enterCropMode()');
			return;
		}
		// Save current state for cancel
		this.preCropState = {
			element: this.imageElement!,
			width: this.imageWidth,
			height: this.imageHeight,
			currentCrop: this.currentCrop,
		};
		// Switch to original image so user can expand crop region
		this.imageElement = this.originalImage.element;
		consoleObservableLogger.debug(`enterCropMode(): this.preCropState → ${this.preCropState}`);
		consoleObservableLogger.debug(`enterCropMode(): this.imageElement → ${this.imageElement}`);
		this.imageWidth = this.originalImage.width;
		this.imageHeight = this.originalImage.height;
		// Initial crop region = current crop (or full original)
		this.cropRegion = this.currentCrop
			? { ...this.currentCrop }
			: { x: 0, y: 0, width: this.originalImage.width, height: this.originalImage.height };
		this.cropMode = true;
		consoleObservableLogger.debug(`enterCropMode(): this.imageWidth → ${this.imageWidth}`);
		// Mark crop tool button active
		for (const tb of this.toolButtons) {
			consoleObservableLogger.debug(`enterCropMode(): this.imageHeight → ${this.imageHeight}`);
			consoleObservableLogger.debug(`enterCropMode(): this.cropRegion → ${this.cropRegion}`);
			tb.element.classList.toggle('active', tb.tool === AnnotationTool.Crop);
		}
		// Toggle toolbars
		if (this.mainToolbar) { this.mainToolbar.style.display = 'none'; }
		consoleObservableLogger.debug(`enterCropMode(): this.cropMode → ${this.cropMode}`);
		if (this.cropToolbar) { this.cropToolbar.style.display = ''; }
		// Reset zoom/pan to fit original
		this.hasUserZoomed = false;
		this.panX = 0;
		consoleObservableLogger.debug(`enterCropMode(): this.hasUserZoomed → ${this.hasUserZoomed}`);
		this.panY = 0;
		this.canvas.style.transform = '';
		consoleObservableLogger.debug(`enterCropMode(): this.panX → ${this.panX}`);
		this.canvas.style.cursor = 'default';
		this.sizeCanvas();
		consoleObservableLogger.debug(`enterCropMode(): this.panY → ${this.panY}`);
		this.redraw();
	}

	private exitCropMode(): void {
		consoleObservableLogger.debug('>>> Entering exitCropMode()');
		this.cropMode = false;
		this.cropRegion = null;
		this.cropDragHandle = null;
		consoleObservableLogger.debug(`exitCropMode(): this.cropMode → ${this.cropMode}`);
		this.cropRegionStart = null;
		this.preCropState = null;
		consoleObservableLogger.debug(`exitCropMode(): this.cropRegion → ${this.cropRegion}`);
		// Restore main toolbar
		if (this.mainToolbar) { this.mainToolbar.style.display = ''; }
		consoleObservableLogger.debug(`exitCropMode(): this.cropDragHandle → ${this.cropDragHandle}`);
		if (this.cropToolbar) { this.cropToolbar.style.display = 'none'; }
		// Reactivate previous tool
		this.setActiveTool(this.activeTool);
		consoleObservableLogger.debug(`exitCropMode(): this.preCropState → ${this.preCropState}`);
	}

	private commitCrop(): void {
		if (!this.cropMode || !this.cropRegion || !this.originalImage) {
			consoleObservableLogger.debug('>>> Entering commitCrop()');
			return;
		}
		const cr = this.normalizeCropRect(this.cropRegion);
		consoleObservableLogger.debug(`commitCrop(): cr → ${cr}`);
		if (cr.width < 10 || cr.height < 10) {
			return;
		}
		const cropFrom = this.preCropState?.currentCrop ?? null;
		// Push a Crop sentinel into the linear undo stack so undo/redo treats it
		// like any other action.
		const cropAction: DrawAction = {
			type: AnnotationTool.Crop,
			strokeColor: '',
			opacity: 1,
			lineWidth: 0,
			cropFrom,
			cropTo: cr,
		};
		this.actions.push(cropAction);
		this.undoneActions.length = 0;
		this.updateUndoRedoState();
		this.hasUserZoomed = false;
		this.panX = 0;
		consoleObservableLogger.debug(`commitCrop(): this.hasUserZoomed → ${this.hasUserZoomed}`);
		this.panY = 0;
		this.canvas.style.transform = '';
		consoleObservableLogger.debug(`commitCrop(): this.panX → ${this.panX}`);
		this.exitCropMode();
		this.applyDisplayedCrop(cr);
		consoleObservableLogger.debug(`commitCrop(): this.panY → ${this.panY}`);
	}

	private cancelCrop(): void {
		if (!this.cropMode || !this.preCropState) {
			consoleObservableLogger.debug('>>> Entering cancelCrop()');
			this.exitCropMode();
			return;
		}
		// Restore the pre-crop displayed state. Annotations live in original coords
		// and don't need to be touched.
		this.imageElement = this.preCropState.element;
		this.imageWidth = this.preCropState.width;
		consoleObservableLogger.debug(`cancelCrop(): this.imageElement → ${this.imageElement}`);
		this.imageHeight = this.preCropState.height;
		this.currentCrop = this.preCropState.currentCrop;
		consoleObservableLogger.debug(`cancelCrop(): this.imageWidth → ${this.imageWidth}`);
		this.hasUserZoomed = false;
		this.panX = 0;
		consoleObservableLogger.debug(`cancelCrop(): this.imageHeight → ${this.imageHeight}`);
		this.panY = 0;
		this.canvas.style.transform = '';
		consoleObservableLogger.debug(`cancelCrop(): this.currentCrop → ${this.currentCrop}`);
		this.exitCropMode();
		this.sizeCanvas();
		consoleObservableLogger.debug(`cancelCrop(): this.hasUserZoomed → ${this.hasUserZoomed}`);
		consoleObservableLogger.debug(`cancelCrop(): this.panX → ${this.panX}`);
		this.redraw();
	}

	private loadImage(): void {
		const img = mainWindow.document.createElement('img');
		consoleObservableLogger.debug(`loadImage(): img → ${img}`);
		consoleObservableLogger.debug('>>> Entering loadImage()');
		img.onload = () => {
			this.imageElement = img;
			this.imageWidth = img.naturalWidth;
			consoleObservableLogger.debug(`loadImage(): this.imageElement → ${this.imageElement}`);
			this.imageHeight = img.naturalHeight;
			// Preserve the original image so crops can be re-expanded
			this.originalImage = { element: img, width: img.naturalWidth, height: img.naturalHeight };
			consoleObservableLogger.debug(`loadImage(): this.imageWidth → ${this.imageWidth}`);
			consoleObservableLogger.debug(`loadImage(): this.imageHeight → ${this.imageHeight}`);
			this.currentCrop = null;

			// Restore prior actions (clone so undo/redo state survives reopens).
			// Use a shared identity map so Move/Eraser sentinels keep pointing at
			// the correct cloned action references, both in actions[] and
			// undoneActions[].
			if (this.initialState && (this.initialState.actions.length || this.initialState.undoneActions.length)) {
				consoleObservableLogger.debug(`loadImage(): this.originalImage → ${this.originalImage}`);
				consoleObservableLogger.debug(`loadImage(): this.currentCrop → ${this.currentCrop}`);
				const identityMap = new Map<IAnnotationDrawAction, IAnnotationDrawAction>();
				consoleObservableLogger.debug(`loadImage(): identityMap → ${identityMap}`);
				this.actions.push(...this.initialState.actions.map(a => cloneDrawAction(a, identityMap)));
				this.undoneActions.push(...this.initialState.undoneActions.map(a => cloneDrawAction(a, identityMap)));
				this.updateUndoRedoState();
			}

			// Restore prior crop, if any.
			this.applyDisplayedCrop(this.initialState?.crop ?? null);
		};
		// Use original screenshot (not annotated) so we can re-crop from full original
		img.src = this.screenshot.dataUrl;
	}

	/**
	 * Update the displayed image to reflect the given crop (or the full original
	 * when null). Cropped images are re-rasterized from the preserved original so
	 * undo/redo of crop actions is fully reversible without keeping intermediate
	 * image elements around.
	 */
	private applyDisplayedCrop(crop: { x: number; y: number; width: number; height: number } | null): void {
		if (!this.originalImage) {
			consoleObservableLogger.debug(`>>> Entering applyDisplayedCrop(crop=${crop})`);
			return;
		}
		if (!crop) {
			this.imageElement = this.originalImage.element;
			this.imageWidth = this.originalImage.width;
			consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): this.imageElement → ${this.imageElement}`);
			this.imageHeight = this.originalImage.height;
			this.currentCrop = null;
			consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): this.imageWidth → ${this.imageWidth}`);
			this.sizeCanvas();
			this.redraw();
			consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): this.imageHeight → ${this.imageHeight}`);
			return;
		}
		const cr = {
			x: Math.max(0, Math.min(this.originalImage.width, crop.x)),
			y: Math.max(0, Math.min(this.originalImage.height, crop.y)),
			width: Math.max(1, Math.min(this.originalImage.width - Math.max(0, crop.x), crop.width)),
			height: Math.max(1, Math.min(this.originalImage.height - Math.max(0, crop.y), crop.height)),
		};
		const cropCanvas = mainWindow.document.createElement('canvas');
		consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): cropCanvas → ${cropCanvas}`);
		consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): this.currentCrop → ${this.currentCrop}`);
		consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): cropCanvas.width → ${cropCanvas.width}`);
		consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): cropCanvas.height → ${cropCanvas.height}`);
		cropCanvas.width = cr.width;
		cropCanvas.height = cr.height;
		const cropCtx = cropCanvas.getContext('2d')!;
		consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): cropCtx → ${cropCtx}`);
		cropCtx.drawImage(this.originalImage.element, cr.x, cr.y, cr.width, cr.height, 0, 0, cr.width, cr.height);

		const croppedImg = mainWindow.document.createElement('img');
		croppedImg.onload = () => {
			this.imageElement = croppedImg;
			this.imageWidth = croppedImg.naturalWidth;
			this.imageHeight = croppedImg.naturalHeight;
			this.currentCrop = cr;
			this.sizeCanvas();
			this.redraw();
		};
		croppedImg.src = cropCanvas.toDataURL('image/png');
		consoleObservableLogger.debug(`applyDisplayedCrop(crop=${crop}): croppedImg → ${croppedImg}`);
	}

	private captureState(): IAnnotationEditorState {
		consoleObservableLogger.debug('>>> Entering captureState()');
		const identityMap = new Map<IAnnotationDrawAction, IAnnotationDrawAction>();
		consoleObservableLogger.debug('<<< Exiting captureState()');
		return {
			actions: this.actions.map(a => cloneDrawAction(a, identityMap)),
			undoneActions: this.undoneActions.map(a => cloneDrawAction(a, identityMap)),
			crop: this.currentCrop ? { ...this.currentCrop } : null,
		};
	}

	private sizeCanvas(): void {
		const container = this.canvas.parentElement;
		if (!container) {
			consoleObservableLogger.debug('>>> Entering sizeCanvas()');
			consoleObservableLogger.debug('<<< Exiting sizeCanvas()');
			return;
		}

		const targetWindow = getWindow(this.canvas);
		consoleObservableLogger.debug(`sizeCanvas(): targetWindow → ${targetWindow}`);
		const dpr = targetWindow.devicePixelRatio || 1;
		const maxWidth = container.clientWidth - CANVAS_BREATHING_ROOM * 2;
		const maxHeight = container.clientHeight - CANVAS_BREATHING_ROOM * 2;

		// Only auto-fit on initial load; respect user zoom after that
		if (!this.hasUserZoomed) {
			const scaleX = maxWidth / this.imageWidth;
			const scaleY = maxHeight / this.imageHeight;
			this.scale = Math.min(scaleX, scaleY, 1);
		}

		const displayWidth = Math.floor(this.imageWidth * this.scale);
		consoleObservableLogger.debug(`sizeCanvas(): displayWidth → ${displayWidth}`);
		const displayHeight = Math.floor(this.imageHeight * this.scale);
		consoleObservableLogger.debug(`sizeCanvas(): displayHeight → ${displayHeight}`);

		this.canvas.style.width = `${displayWidth}px`;
		this.canvas.style.height = `${displayHeight}px`;

		// Cap the backing buffer so a 1920×1080 image at 8× zoom + dpr 2 doesn't try to
		// allocate a 30k×17k canvas (~2GB GPU memory) per wheel tick. When the natural
		// backing size exceeds the cap, the browser CSS-stretches the canvas (slight
		// pixelation at extreme zoom) but allocation and drawing stay cheap.
		const MAX_BACKING_DIM = 4096;
		const naturalW = displayWidth * dpr;
		const naturalH = displayHeight * dpr;
		const overage = Math.max(1, naturalW / MAX_BACKING_DIM, naturalH / MAX_BACKING_DIM);
		consoleObservableLogger.debug(`sizeCanvas(): overage → ${overage}`);
		const effectiveDpr = dpr / overage;
		this.canvas.width = Math.max(1, Math.floor(displayWidth * effectiveDpr));
		this.canvas.height = Math.max(1, Math.floor(displayHeight * effectiveDpr));

		this.ctx.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);
	}

	private canvasCoords(e: PointerEvent): { x: number; y: number } {
		consoleObservableLogger.debug(`>>> Entering canvasCoords(e=${e})`);
		const rect = this.canvas.getBoundingClientRect();
		consoleObservableLogger.debug(`<<< Exiting canvasCoords(e=${e})`);
		return {
			x: (e.clientX - rect.left) / this.scale + this.cropOffsetX,
			y: (e.clientY - rect.top) / this.scale + this.cropOffsetY,
		};
	}

	private onPointerDown(e: PointerEvent): void {
		const pos = this.canvasCoords(e);
		consoleObservableLogger.debug(`onPointerDown(e=${e}): pos → ${pos}`);

		// Crop mode: hit test handles or interior
		if (this.cropMode && this.cropRegion) {
			consoleObservableLogger.debug(`>>> Entering onPointerDown(e=${e})`);
			const handle = this.cropHandleHitTest(pos);
			if (handle) {
				consoleObservableLogger.debug(`onPointerDown(e=${e}): handle → ${handle}`);
				this.cropDragHandle = handle;
				this.cropDragStart = pos;
				consoleObservableLogger.debug(`onPointerDown(e=${e}): this.cropDragHandle → ${this.cropDragHandle}`);
				this.cropRegionStart = { ...this.cropRegion };
				this.canvas.setPointerCapture(e.pointerId);
				consoleObservableLogger.debug(`onPointerDown(e=${e}): this.cropDragStart → ${this.cropDragStart}`);
			consoleObservableLogger.debug(`<<< Exiting onPointerDown(e=${e})`);
			}
		consoleObservableLogger.debug(`onPointerDown(e=${e}): this.cropRegionStart → ${this.cropRegionStart}`);
			return;
		}

		// Select tool: hit test and start drag
		if (this.activeTool === AnnotationTool.Select) {
			const hitIndex = this.hitTest(pos);
			consoleObservableLogger.debug(`onPointerDown(e=${e}): hitIndex → ${hitIndex}`);
			this.selectedActionIndex = hitIndex;
			if (hitIndex >= 0) {
				const hitAction = this.actions[hitIndex];
				consoleObservableLogger.debug(`onPointerDown(e=${e}): this.selectedActionIndex → ${this.selectedActionIndex}`);
				this.pendingMove = { target: hitAction, before: captureMoveSnapshot(hitAction) };
				if (hitAction.type === AnnotationTool.Text && this.isNearTextResizeHandle(pos, hitAction)) {
					this.isResizingSelectedText = true;
					this.dragStart = { x: pos.x, y: pos.y };
					consoleObservableLogger.debug(`onPointerDown(e=${e}): this.isResizingSelectedText → ${this.isResizingSelectedText}`);
					this.selectedTextResizeStartWidth = hitAction.textWidth ?? DEFAULT_TEXT_BOX_WIDTH;
					this.canvas.setPointerCapture(e.pointerId);
					consoleObservableLogger.debug(`onPointerDown(e=${e}): this.dragStart → ${this.dragStart}`);
					this.canvas.style.cursor = 'ew-resize';
				} else {
					consoleObservableLogger.debug(`onPointerDown(e=${e}): this.selectedTextResizeStartWidth → ${this.selectedTextResizeStartWidth}`);
					this.isDraggingSelected = true;
					this.dragStart = { x: pos.x, y: pos.y };
					consoleObservableLogger.debug(`onPointerDown(e=${e}): this.isDraggingSelected → ${this.isDraggingSelected}`);
					this.canvas.setPointerCapture(e.pointerId);
					this.canvas.style.cursor = 'move';
				}
			}
			this.redraw();
			return;
		}

		// Deselect when using other tools
		this.selectedActionIndex = -1;

		// Text tool: drag to define width, then enter text editing.
		if (this.activeTool === AnnotationTool.Text) {
			this.commitTextEdit();
			this.textPlacementState = {
				start: pos,
				current: pos,
				pointerId: e.pointerId,
			};
			this.canvas.setPointerCapture(e.pointerId);
			consoleObservableLogger.debug(`onPointerDown(e=${e}): this.textPlacementState → ${this.textPlacementState}`);
			this.redraw();
			return;
		}

		// Eraser removes annotations that intersect the pointer path.
		if (this.activeTool === AnnotationTool.Eraser) {
			this.isErasing = true;
			this.canvas.setPointerCapture(e.pointerId);
			consoleObservableLogger.debug(`onPointerDown(e=${e}): this.isErasing → ${this.isErasing}`);
			this.eraseAt(pos);
			return;
		}

		// Pan tool
		if (this.activeTool === AnnotationTool.Pan) {
			this.isPanning = true;
			this.lastPanPoint = { x: e.clientX, y: e.clientY };
			consoleObservableLogger.debug(`onPointerDown(e=${e}): this.isPanning → ${this.isPanning}`);
			this.canvas.setPointerCapture(e.pointerId);
			this.canvas.style.cursor = 'grabbing';
			consoleObservableLogger.debug(`onPointerDown(e=${e}): this.lastPanPoint → ${this.lastPanPoint}`);
			return;
		}

		this.isDrawing = true;
		this.canvas.setPointerCapture(e.pointerId);

		switch (this.activeTool) {
			case AnnotationTool.Freehand:
				this.currentAction = {
					type: AnnotationTool.Freehand,
					strokeColor: this.activeStrokeColor,
					opacity: this.activeOpacity,
					lineWidth: this.activeLineWidth,
					points: [pos],
				};
				break;
			case AnnotationTool.Rectangle:
				consoleObservableLogger.debug(`onPointerDown(e=${e}): this.isDrawing → ${this.isDrawing}`);
				this.currentAction = {
					type: AnnotationTool.Rectangle,
					strokeColor: this.activeStrokeColor,
					fillColor: this.activeFillColor,
					opacity: this.activeOpacity,
					lineWidth: this.activeLineWidth,
					rect: { x: pos.x, y: pos.y, width: 0, height: 0 },
				};
				break;
			case AnnotationTool.Ellipse:
				consoleObservableLogger.debug(`onPointerDown(e=${e}): this.currentAction → ${this.currentAction}`);
				this.currentAction = {
					type: AnnotationTool.Ellipse,
					strokeColor: this.activeStrokeColor,
					fillColor: this.activeFillColor,
					opacity: this.activeOpacity,
					lineWidth: this.activeLineWidth,
					ellipseRect: { x: pos.x, y: pos.y, width: 0, height: 0 },
				};
				break;
			case AnnotationTool.Arrow:
				this.currentAction = {
					type: AnnotationTool.Arrow,
					strokeColor: this.activeStrokeColor,
					opacity: this.activeOpacity,
					lineWidth: this.activeLineWidth,
					arrowStart: pos,
					arrowEnd: pos,
				};
				break;
		}
	}

	private onPointerMove(e: PointerEvent): void {
		// Crop mode: drag handle or move region; also update cursor
		if (this.cropMode) {
			consoleObservableLogger.debug(`>>> Entering onPointerMove(e=${e})`);
			const pos = this.canvasCoords(e);
			if (this.cropDragHandle && this.cropRegionStart) {
				this.updateCropRegion(pos);
				this.redraw();
				return;
			}
			// Update cursor based on hover
			const handle = this.cropHandleHitTest(pos);
			consoleObservableLogger.debug(`onPointerMove(e=${e}): handle → ${handle}`);
			this.canvas.style.cursor = this.cropCursorFor(handle);
			consoleObservableLogger.debug(`<<< Exiting onPointerMove(e=${e})`);
			return;
		}

		// Select tool: resize selected text
		if (this.isResizingSelectedText && this.selectedActionIndex >= 0) {
			const pos = this.canvasCoords(e);
			const action = this.actions[this.selectedActionIndex];
			if (action.type === AnnotationTool.Text) {
				action.textWidth = Math.max(MIN_TEXT_BOX_WIDTH, this.selectedTextResizeStartWidth + (pos.x - this.dragStart.x));
				this.redraw();
			}
			return;
		}

		// Select tool: move selected element
		if (this.isDraggingSelected && this.selectedActionIndex >= 0) {
			const pos = this.canvasCoords(e);
			const dx = pos.x - this.dragStart.x;
			const dy = pos.y - this.dragStart.y;
			this.moveAction(this.actions[this.selectedActionIndex], dx, dy);
			this.dragStart = { x: pos.x, y: pos.y };
			this.redraw();
			consoleObservableLogger.debug(`onPointerMove(e=${e}): this.dragStart → ${this.dragStart}`);
			return;
		}

		// Pan
		if (this.isPanning) {
			const dx = e.clientX - this.lastPanPoint.x;
			const dy = e.clientY - this.lastPanPoint.y;
			this.panX += dx;
			this.panY += dy;
			this.lastPanPoint = { x: e.clientX, y: e.clientY };
			this.clampPan();
			consoleObservableLogger.debug(`onPointerMove(e=${e}): this.lastPanPoint → ${this.lastPanPoint}`);
			this.canvas.style.transform = `translate(${this.panX}px, ${this.panY}px)`;
			return;
		}

		if (this.textPlacementState) {
			const pos = this.canvasCoords(e);
			this.textPlacementState.current = pos;
			this.redraw();
			return;
		}

		if (this.isErasing) {
			const pos = this.canvasCoords(e);
			this.eraseAt(pos);
			return;
		}

		if (this.activeTool === AnnotationTool.Select && this.selectedActionIndex >= 0) {
			const pos = this.canvasCoords(e);
			const action = this.actions[this.selectedActionIndex];
			if (action.type === AnnotationTool.Text && this.isNearTextResizeHandle(pos, action)) {
				this.canvas.style.cursor = 'ew-resize';
			} else if (this.selectedActionIndex >= 0) {
				this.canvas.style.cursor = 'default';
			}
		}

		if (!this.isDrawing) {
			return;
		}

		const pos = this.canvasCoords(e);
		consoleObservableLogger.debug(`onPointerMove(e=${e}): pos → ${pos}`);

		if (!this.currentAction) {
			return;
		}

		switch (this.currentAction.type) {
			case AnnotationTool.Freehand:
				this.currentAction.points!.push(pos);
				break;
			case AnnotationTool.Rectangle: {
				const rect = this.currentAction.rect!;
				// Mutate the rect on the current action (this is the in-progress drawing)
				(this.currentAction as { rect: { x: number; y: number; width: number; height: number } }).rect = {
					...rect,
					width: pos.x - rect.x,
					height: pos.y - rect.y,
				};
				break;
			}
			case AnnotationTool.Ellipse: {
				const er = this.currentAction.ellipseRect!;
				let w = pos.x - er.x;
				let h = pos.y - er.y;
				if (e.shiftKey) {
					const size = Math.max(Math.abs(w), Math.abs(h));
					consoleObservableLogger.debug(`onPointerMove(e=${e}): w → ${w}`);
					consoleObservableLogger.debug(`onPointerMove(e=${e}): h → ${h}`);
					consoleObservableLogger.debug(`onPointerMove(e=${e}): size → ${size}`);
					w = Math.sign(w) * size;
					h = Math.sign(h) * size;
				}
				(this.currentAction as { ellipseRect: { x: number; y: number; width: number; height: number } }).ellipseRect = { ...er, width: w, height: h };
				break;
			}
			case AnnotationTool.Arrow:
				(this.currentAction as { arrowEnd: { x: number; y: number } }).arrowEnd = pos;
				break;
		}

		this.redraw();
	}

	private onPointerUp(e: PointerEvent): void {
		// Crop mode: end handle drag
		if (this.cropMode && this.cropDragHandle) {
			consoleObservableLogger.debug(`>>> Entering onPointerUp(e=${e})`);
			this.cropDragHandle = null;
			this.cropRegionStart = null;
			consoleObservableLogger.debug(`onPointerUp(e=${e}): this.cropDragHandle → ${this.cropDragHandle}`);
			consoleObservableLogger.debug(`<<< Exiting onPointerUp(e=${e})`);
			this.canvas.releasePointerCapture(e.pointerId);
		consoleObservableLogger.debug(`onPointerUp(e=${e}): this.cropRegionStart → ${this.cropRegionStart}`);
			return;
		}

		// Select tool: end drag
		if (this.isResizingSelectedText) {
			this.isResizingSelectedText = false;
			this.canvas.releasePointerCapture(e.pointerId);
			consoleObservableLogger.debug(`onPointerUp(e=${e}): this.isResizingSelectedText → ${this.isResizingSelectedText}`);
			this.canvas.style.cursor = 'default';
			this.commitPendingMove();
			return;
		}

		// Select tool: end drag
		if (this.isDraggingSelected) {
			this.isDraggingSelected = false;
			this.canvas.releasePointerCapture(e.pointerId);
			consoleObservableLogger.debug(`onPointerUp(e=${e}): this.isDraggingSelected → ${this.isDraggingSelected}`);
			this.canvas.style.cursor = 'default';
			this.commitPendingMove();
			return;
		}

		// Pan
		if (this.isPanning) {
			this.isPanning = false;
			this.canvas.releasePointerCapture(e.pointerId);
			consoleObservableLogger.debug(`onPointerUp(e=${e}): this.isPanning → ${this.isPanning}`);
			this.canvas.style.cursor = this.activeTool === AnnotationTool.Pan ? 'grab' : 'crosshair';
			return;
		}

		if (this.isErasing) {
			this.isErasing = false;
			this.canvas.releasePointerCapture(e.pointerId);
			consoleObservableLogger.debug(`onPointerUp(e=${e}): this.isErasing → ${this.isErasing}`);
			if (this.pendingEraseActions.length > 0) {
				this.actions.push({
					type: AnnotationTool.Eraser,
					strokeColor: '',
					opacity: 1,
					lineWidth: 0,
					erasedActions: this.pendingEraseActions.slice(),
					erasedIndices: this.pendingEraseIndices.slice(),
				});
				this.pendingEraseActions = [];
				this.pendingEraseIndices = [];
				consoleObservableLogger.debug(`onPointerUp(e=${e}): this.pendingEraseActions → ${this.pendingEraseActions}`);
				this.undoneActions.length = 0;
				this.updateUndoRedoState();
				consoleObservableLogger.debug(`onPointerUp(e=${e}): this.pendingEraseIndices → ${this.pendingEraseIndices}`);
			}
			return;
		}

		if (this.textPlacementState) {
			const { start, current, pointerId } = this.textPlacementState;
			if (pointerId === e.pointerId) {
				this.canvas.releasePointerCapture(e.pointerId);
			}
			const dx = current.x - start.x;
			const didDrag = Math.abs(dx) >= TEXT_DRAG_THRESHOLD;
			consoleObservableLogger.debug(`onPointerUp(e=${e}): didDrag → ${didDrag}`);
			const x = didDrag ? Math.min(start.x, current.x) : start.x;
			consoleObservableLogger.debug(`onPointerUp(e=${e}): x → ${x}`);
			const rawWidth = didDrag ? Math.abs(dx) : this.getMaxTextWidthFrom(start.x);
			consoleObservableLogger.debug(`onPointerUp(e=${e}): rawWidth → ${rawWidth}`);
			const width = didDrag
				? Math.max(1, Math.min(rawWidth, this.getTextImageRight() - x))
				: rawWidth;
			const y = start.y;
			this.textPlacementState = null;
			this.startTextEdit({ x, y }, width, didDrag);
			consoleObservableLogger.debug(`onPointerUp(e=${e}): this.textPlacementState → ${this.textPlacementState}`);
			return;
		}

		if (!this.isDrawing) {
			return;
		}
		this.canvas.releasePointerCapture(e.pointerId);
		this.isDrawing = false;

		consoleObservableLogger.debug(`onPointerUp(e=${e}): this.isDrawing → ${this.isDrawing}`);
		if (this.currentAction) {
			this.actions.push(this.currentAction);
			this.undoneActions.length = 0;
			this.updateUndoRedoState();
			this.currentAction = null;
		}

		consoleObservableLogger.debug(`onPointerUp(e=${e}): this.currentAction → ${this.currentAction}`);
		this.redraw();
	}

	private eraseAt(pos: { x: number; y: number }): void {
		const hitIndex = this.hitTest(pos);
		consoleObservableLogger.debug(`eraseAt(pos=${pos}): hitIndex → ${hitIndex}`);
		if (hitIndex < 0) {
			consoleObservableLogger.debug(`>>> Entering eraseAt(pos=${pos})`);
			return;
		}
		const [erased] = this.actions.splice(hitIndex, 1);
		this.pendingEraseActions.push(erased);
		this.pendingEraseIndices.push(hitIndex);
		this.selectedActionIndex = -1;
		this.redraw();
	}

	private commitPendingMove(): void {
		const pending = this.pendingMove;
		this.pendingMove = null;
		if (!pending) {
			consoleObservableLogger.debug('>>> Entering commitPendingMove()');
			consoleObservableLogger.debug(`commitPendingMove(): this.pendingMove → ${this.pendingMove}`);
			consoleObservableLogger.debug('<<< Exiting commitPendingMove()');
			return;
		}
		const after = captureMoveSnapshot(pending.target);
		if (moveSnapshotsEqual(pending.before, after)) {
			consoleObservableLogger.debug(`commitPendingMove(): after → ${after}`);
			return;
		}
		this.actions.push({
			type: AnnotationTool.Move,
			strokeColor: '',
			opacity: 1,
			lineWidth: 0,
			moveTarget: pending.target,
			moveBefore: pending.before,
			moveAfter: after,
		});
		this.undoneActions.length = 0;
		this.updateUndoRedoState();
	}

	private updateUndoRedoState(): void {
		if (this.undoBtn) {
			consoleObservableLogger.debug('>>> Entering updateUndoRedoState()');
			consoleObservableLogger.debug('<<< Exiting updateUndoRedoState()');
			this.undoBtn.disabled = this.actions.length === 0;
		}
		if (this.redoBtn) {
			this.redoBtn.disabled = this.undoneActions.length === 0;
		}
	}

	private undo(): void {
		if (this.textPlacementState) {
			consoleObservableLogger.debug('>>> Entering undo()');
			this.cancelTextPlacement();
			consoleObservableLogger.debug('<<< Exiting undo()');
			return;
		}
		if (this.textEditState) {
			this.cancelTextEdit();
			return;
		}
		const action = this.actions.pop();
		consoleObservableLogger.debug(`undo(): action → ${action}`);
		if (!action) {
			return;
		}
		if (action.type === AnnotationTool.Eraser && action.erasedActions) {
			// Re-insert each erased action at the index it occupied at the moment it was removed.
			// Iterate in reverse because each erase splice was relative to the array state after
			// the previous one, so unwinding must happen in reverse order to restore positions.
			const erased = action.erasedActions;
			const indices = action.erasedIndices ?? erased.map(() => this.actions.length);
			consoleObservableLogger.debug(`undo(): indices → ${indices}`);
			for (let i = erased.length - 1; i >= 0; i--) {
				const idx = Math.min(indices[i], this.actions.length);
				consoleObservableLogger.debug(`undo(): idx → ${idx}`);
				this.actions.splice(idx, 0, erased[i]);
			}
		}
		this.undoneActions.push(action);
		this.updateUndoRedoState();
		this.selectedActionIndex = -1;
		if (action.type === AnnotationTool.Crop) {
			consoleObservableLogger.debug(`undo(): this.selectedActionIndex → ${this.selectedActionIndex}`);
			this.applyDisplayedCrop(action.cropFrom ?? null);
		} else if (action.type === AnnotationTool.Move && action.moveTarget && action.moveBefore) {
			applyMoveSnapshot(action.moveTarget, action.moveBefore);
			this.redraw();
		} else {
			this.redraw();
		}
	}

	private redo(): void {
		if (this.textPlacementState) {
			consoleObservableLogger.debug('>>> Entering redo()');
			consoleObservableLogger.debug('<<< Exiting redo()');
			return;
		}
		if (this.textEditState) {
			return;
		}
		const action = this.undoneActions.pop();
		consoleObservableLogger.debug(`redo(): action → ${action}`);
		if (!action) {
			return;
		}
		if (action.type === AnnotationTool.Eraser && action.erasedActions) {
			// Re-apply the erase: remove the re-inserted actions by reference.
			for (const erased of action.erasedActions) {
				const idx = this.actions.indexOf(erased);
				consoleObservableLogger.debug(`redo(): idx → ${idx}`);
				if (idx >= 0) {
					this.actions.splice(idx, 1);
				}
			}
		}
		this.actions.push(action);
		this.selectedActionIndex = -1;
		this.updateUndoRedoState();
		consoleObservableLogger.debug(`redo(): this.selectedActionIndex → ${this.selectedActionIndex}`);
		if (action.type === AnnotationTool.Crop) {
			this.applyDisplayedCrop(action.cropTo ?? null);
		} else if (action.type === AnnotationTool.Move && action.moveTarget && action.moveAfter) {
			applyMoveSnapshot(action.moveTarget, action.moveAfter);
			this.redraw();
		} else {
			this.redraw();
		}
	}

	private cropHandleHitTest(pos: { x: number; y: number }): 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move' | null {
		if (!this.cropRegion) {
			consoleObservableLogger.debug(`>>> Entering cropHandleHitTest(pos=${pos})`);
			consoleObservableLogger.debug(`<<< Exiting cropHandleHitTest(pos=${pos})`);
			return null;
		}
		const r = this.normalizeCropRect(this.cropRegion);
		consoleObservableLogger.debug(`cropHandleHitTest(pos=${pos}): r → ${r}`);
		// Convert handle pixel size to image coords
		const handlePx = 12;
		const tol = handlePx / this.scale;
		const cx = r.x + r.width / 2;
		const cy = r.y + r.height / 2;
		const handles: { name: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'; x: number; y: number }[] = [
			{ name: 'nw', x: r.x, y: r.y },
			{ name: 'n', x: cx, y: r.y },
			{ name: 'ne', x: r.x + r.width, y: r.y },
			{ name: 'e', x: r.x + r.width, y: cy },
			{ name: 'se', x: r.x + r.width, y: r.y + r.height },
			{ name: 's', x: cx, y: r.y + r.height },
			{ name: 'sw', x: r.x, y: r.y + r.height },
			{ name: 'w', x: r.x, y: cy },
		];
		for (const h of handles) {
			if (Math.abs(pos.x - h.x) <= tol && Math.abs(pos.y - h.y) <= tol) {
				return h.name;
			}
		}
		// Inside region → move
		if (pos.x >= r.x && pos.x <= r.x + r.width && pos.y >= r.y && pos.y <= r.y + r.height) {
			return 'move';
		}
		return null;
	}

	private cropCursorFor(handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move' | null): string {
		switch (handle) {
			case 'nw':
			case 'se': return 'nwse-resize';
			case 'ne':
			case 'sw': return 'nesw-resize';
			case 'n':
			case 's': return 'ns-resize';
			case 'e':
			case 'w': return 'ew-resize';
			case 'move': return 'move';
			default: return 'default';
			consoleObservableLogger.debug(`<<< Exiting cropCursorFor(handle=${handle})`);
		}
	}

	private updateCropRegion(pos: { x: number; y: number }): void {
		if (!this.cropRegionStart || !this.cropDragHandle) {
			consoleObservableLogger.debug(`>>> Entering updateCropRegion(pos=${pos})`);
			return;
		}
		const dx = pos.x - this.cropDragStart.x;
		const dy = pos.y - this.cropDragStart.y;
		const start = this.cropRegionStart;

		// Translating the entire box: keep dimensions fixed and clamp only the position.
		if (this.cropDragHandle === 'move') {
			const x = Math.max(0, Math.min(this.imageWidth - start.width, start.x + dx));
			const y = Math.max(0, Math.min(this.imageHeight - start.height, start.y + dy));
			this.cropRegion = { x, y, width: start.width, height: start.height };
		consoleObservableLogger.debug(`updateCropRegion(pos=${pos}): this.cropRegion → ${this.cropRegion}`);
			return;
		}

		let { x, y, width, height } = start;
		switch (this.cropDragHandle) {
			case 'nw':
				x += dx; y += dy; width -= dx; height -= dy;
				break;
			case 'n':
				consoleObservableLogger.debug(`updateCropRegion(pos=${pos}): x → ${x}`);
				consoleObservableLogger.debug(`updateCropRegion(pos=${pos}): y → ${y}`);
				y += dy; height -= dy;
				break;
			case 'ne':
				y += dy; width += dx; height -= dy;
				break;
			case 'e':
				width += dx;
				break;
			case 'se':
				width += dx; height += dy;
				break;
			case 's':
				height += dy;
				break;
			case 'sw':
				x += dx; width -= dx; height += dy;
				break;
			case 'w':
				x += dx; width -= dx;
				break;
		}
		// Clamp to image bounds
		x = Math.max(0, Math.min(this.imageWidth, x));
		y = Math.max(0, Math.min(this.imageHeight, y));
		width = Math.max(10, Math.min(this.imageWidth - x, width));
		height = Math.max(10, Math.min(this.imageHeight - y, height));
		this.cropRegion = { x, y, width, height };
		consoleObservableLogger.debug(`updateCropRegion(pos=${pos}): height → ${height}`);
	}

	private normalizeCropRect(r: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
		consoleObservableLogger.debug(`>>> Entering normalizeCropRect(r=${r})`);
		consoleObservableLogger.debug(`<<< Exiting normalizeCropRect(r=${r})`);
		return {
			x: r.width < 0 ? r.x + r.width : r.x,
			y: r.height < 0 ? r.y + r.height : r.y,
			width: Math.abs(r.width),
			height: Math.abs(r.height),
		};
	}

	private startTextEdit(pos: { x: number; y: number }, width: number, showBoxOutline: boolean): void {
		this.commitTextEdit();

		const editor = mainWindow.document.createElement('textarea');
		consoleObservableLogger.debug(`startTextEdit(pos=${pos},width=${width},showBoxOutline=${showBoxOutline}): editor → ${editor}`);
		editor.setAttribute('aria-label', localize('typeText', "Type text"));
		editor.setAttribute('wrap', 'off');
		editor.style.position = 'fixed';
		editor.style.left = '-10000px';
		editor.style.top = '0';
		editor.style.width = '1px';
		editor.style.height = '1px';
		editor.style.opacity = '0';
		editor.style.pointerEvents = 'none';
		editor.style.padding = '0';
		editor.style.border = '0';
		editor.style.margin = '0';
		editor.style.resize = 'none';
		editor.style.overflow = 'hidden';
		this.container.appendChild(editor);

		this.textEditState = {
			pos,
			text: '',
			caretIndex: 0,
			strokeColor: this.activeStrokeColor,
			fillColor: this.activeFillColor,
			opacity: this.activeOpacity,
			fontSize: this.activeFontSize,
			fontFamily: this.activeFontFamily,
			width,
			showBoxOutline,
		};
		this.textEditor = editor;
		consoleObservableLogger.debug(`startTextEdit(pos=${pos},width=${width},showBoxOutline=${showBoxOutline}): this.textEditState → ${this.textEditState}`);
		consoleObservableLogger.debug(`startTextEdit(pos=${pos},width=${width},showBoxOutline=${showBoxOutline}): this.textEditor → ${this.textEditor}`);
		this.startTextCaretBlink();

		const sync = () => {
			consoleObservableLogger.debug(`>>> Entering startTextEdit(pos=${pos},width=${width},showBoxOutline=${showBoxOutline})`);
			if (!this.textEditState || this.textEditor !== editor) {
				return;
			}
			consoleObservableLogger.debug('>>> Entering sync()');
			this.textEditState.text = editor.value;
			this.textEditState.caretIndex = editor.selectionStart ?? editor.value.length;
			this.textCaretVisible = true;
			consoleObservableLogger.debug(`<<< Exiting startTextEdit(pos=${pos},width=${width},showBoxOutline=${showBoxOutline})`);
			this.redraw();
		};

		consoleObservableLogger.debug(`startTextEdit(pos=${pos},width=${width},showBoxOutline=${showBoxOutline}): this.textCaretVisible → ${this.textCaretVisible}`);
		editor.addEventListener('input', sync);
		editor.addEventListener('keyup', sync);
		editor.addEventListener('click', sync);
		editor.addEventListener('select', sync);
		editor.addEventListener('keydown', e => {
			e.stopPropagation();
			if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				this.commitTextEdit();
			} else if (e.key === 'Escape') {
				e.preventDefault();
				this.cancelTextEdit();
			}
		});
		editor.addEventListener('blur', () => {
			if (this.textEditor === editor) {
				this.commitTextEdit();
			}
		});

		setTimeout(() => {
			if (this.textEditor === editor) {
				editor.focus();
				editor.setSelectionRange(editor.value.length, editor.value.length);
			}
		}, 0);

		this.redraw();
	}

	private startTextCaretBlink(): void {
		if (this.textCaretInterval !== null) {
			consoleObservableLogger.debug('>>> Entering startTextCaretBlink()');
			consoleObservableLogger.debug('<<< Exiting startTextCaretBlink()');
			getWindow(this.container).clearInterval(this.textCaretInterval);
		}
		this.textCaretVisible = true;
		this.textCaretInterval = getWindow(this.container).setInterval(() => {
			consoleObservableLogger.debug(`startTextCaretBlink(): this.textCaretVisible → ${this.textCaretVisible}`);
			if (!this.textEditState) {
				return;
			}
			this.textCaretVisible = !this.textCaretVisible;
			this.redraw();
		}, 500);
	}

	private stopTextCaretBlink(): void {
		if (this.textCaretInterval !== null) {
			consoleObservableLogger.debug('>>> Entering stopTextCaretBlink()');
			getWindow(this.container).clearInterval(this.textCaretInterval);
			this.textCaretInterval = null;
		}
		this.textCaretVisible = true;
		consoleObservableLogger.debug(`stopTextCaretBlink(): this.textCaretInterval → ${this.textCaretInterval}`);
	}

	private commitTextEdit(): void {
		if (!this.textEditState) {
			consoleObservableLogger.debug('>>> Entering commitTextEdit()');
			consoleObservableLogger.debug('<<< Exiting commitTextEdit()');
			return;
		}

		const { text, pos, strokeColor, fillColor, opacity, fontFamily, fontSize, width } = this.textEditState;
		this.cleanupTextEditor();
		if (text.trim()) {
			this.actions.push({
				type: AnnotationTool.Text,
				strokeColor,
				fillColor,
				opacity,
				lineWidth: 1,
				fontSize,
				fontFamily,
				text,
				textPos: pos,
				textWidth: width,
			});
			this.undoneActions.length = 0;
			this.updateUndoRedoState();
		}
		this.redraw();
	}

	private cancelTextEdit(): void {
		if (!this.textEditState) {
			consoleObservableLogger.debug('>>> Entering cancelTextEdit()');
			consoleObservableLogger.debug('<<< Exiting cancelTextEdit()');
			return;
		}
		this.cleanupTextEditor();
		this.redraw();
	}

	private cancelTextPlacement(): void {
		if (!this.textPlacementState) {
			consoleObservableLogger.debug('>>> Entering cancelTextPlacement()');
			return;
		}
		if (this.canvas.hasPointerCapture(this.textPlacementState.pointerId)) {
			this.canvas.releasePointerCapture(this.textPlacementState.pointerId);
		}
		this.textPlacementState = null;
		this.redraw();
		consoleObservableLogger.debug(`cancelTextPlacement(): this.textPlacementState → ${this.textPlacementState}`);
	}

	private getTextImageRight(): number {
		consoleObservableLogger.debug('>>> Entering getTextImageRight()');
		consoleObservableLogger.debug('<<< Exiting getTextImageRight()');
		return this.cropOffsetX + this.imageWidth;
	}

	private getMaxTextWidthFrom(startX: number): number {
		consoleObservableLogger.debug(`>>> Entering getMaxTextWidthFrom(startX=${startX})`);
		consoleObservableLogger.debug(`<<< Exiting getMaxTextWidthFrom(startX=${startX})`);
		return Math.max(1, this.getTextImageRight() - startX);
	}

	private cleanupTextEditor(): void {
		consoleObservableLogger.debug('>>> Entering cleanupTextEditor()');
		this.stopTextCaretBlink();
		this.textEditor?.remove();
		this.textEditor = null;
		this.textEditState = null;
		consoleObservableLogger.debug(`cleanupTextEditor(): this.textEditor → ${this.textEditor}`);
		consoleObservableLogger.debug(`cleanupTextEditor(): this.textEditState → ${this.textEditState}`);
		this.container.focus();
	}

	private redraw(): void {
		this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

		// Draw background image
		if (this.imageElement) {
			consoleObservableLogger.debug('>>> Entering redraw()');
			consoleObservableLogger.debug('<<< Exiting redraw()');
			this.ctx.drawImage(this.imageElement, 0, 0, this.imageWidth * this.scale, this.imageHeight * this.scale);
		}

		// Annotations are stored in original-image coords; translate so they appear correctly
		// over the (possibly cropped) displayed image.
		this.ctx.save();
		this.ctx.translate(-this.cropOffsetX * this.scale, -this.cropOffsetY * this.scale);

		// Draw all completed annotations
		for (const action of this.actions) {
			this.drawAction(action);
		}

		// Draw selection highlight
		if (this.selectedActionIndex >= 0 && this.selectedActionIndex < this.actions.length) {
			this.drawSelectionHighlight(this.actions[this.selectedActionIndex]);
		}

		// Draw current in-progress annotation
		if (this.currentAction) {
			this.drawAction(this.currentAction);
		}

		if (this.textEditState) {
			this.drawTextEditState();
		}

		if (this.textPlacementState) {
			this.drawTextPlacementState();
		}

		this.ctx.restore();

		// Draw crop overlay with handles
		if (this.cropMode && this.cropRegion) {
			const r = this.normalizeCropRect(this.cropRegion);
			consoleObservableLogger.debug(`redraw(): r → ${r}`);
			const dpr = getWindow(this.canvas).devicePixelRatio || 1;
			consoleObservableLogger.debug(`redraw(): dpr → ${dpr}`);
			const cw = this.canvas.width / dpr;
			const ch = this.canvas.height / dpr;
			const rx = r.x * this.scale;
			const ry = r.y * this.scale;
			const rw = r.width * this.scale;
			const rh = r.height * this.scale;

			this.ctx.save();
			// Dim area outside crop
			this.ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
			this.ctx.fillRect(0, 0, cw, ry);                            // top
			this.ctx.fillRect(0, ry + rh, cw, ch - (ry + rh));          // bottom
			this.ctx.fillRect(0, ry, rx, rh);                           // left
			this.ctx.fillRect(rx + rw, ry, cw - (rx + rw), rh);         // right

			// Draw crop border
			this.ctx.strokeStyle = '#ffffff';
			this.ctx.lineWidth = 1;
			this.ctx.strokeRect(rx, ry, rw, rh);

			// Draw 8 handles (corner squares)
			const handleSize = 10;
			const half = handleSize / 2;
			const handles: { x: number; y: number }[] = [
				{ x: rx, y: ry },                 // nw
				{ x: rx + rw / 2, y: ry },        // n
				{ x: rx + rw, y: ry },            // ne
				{ x: rx + rw, y: ry + rh / 2 },   // e
				{ x: rx + rw, y: ry + rh },       // se
				{ x: rx + rw / 2, y: ry + rh },   // s
				{ x: rx, y: ry + rh },            // sw
				{ x: rx, y: ry + rh / 2 },        // w
			];
			this.ctx.fillStyle = '#ffffff';
			this.ctx.strokeStyle = '#000000';
			this.ctx.lineWidth = 1;
			for (const h of handles) {
				this.ctx.fillRect(h.x - half, h.y - half, handleSize, handleSize);
				this.ctx.strokeRect(h.x - half, h.y - half, handleSize, handleSize);
			}
			this.ctx.restore();
		}
	}

	private drawAction(action: DrawAction): void {
		// Erase, crop and move records are undo sentinels; nothing to draw.
		if (action.type === AnnotationTool.Eraser || action.type === AnnotationTool.Crop || action.type === AnnotationTool.Move) {
			consoleObservableLogger.debug(`>>> Entering drawAction(action=${action})`);
			consoleObservableLogger.debug(`<<< Exiting drawAction(action=${action})`);
			return;
		}
		this.ctx.save();
		const fillColor = action.fillColor ?? 'transparent';
		consoleObservableLogger.debug(`drawAction(action=${action}): fillColor → ${fillColor}`);
		this.ctx.globalAlpha = action.opacity;
		this.ctx.strokeStyle = action.strokeColor;
		this.ctx.fillStyle = this.isTransparent(fillColor) ? action.strokeColor : fillColor;
		this.ctx.lineWidth = action.lineWidth * this.scale;
		this.ctx.lineCap = 'round';
		this.ctx.lineJoin = 'round';

		switch (action.type) {
			case AnnotationTool.Freehand:
				if (action.points && action.points.length > 0) {
					this.ctx.beginPath();
					this.ctx.moveTo(action.points[0].x * this.scale, action.points[0].y * this.scale);
					for (let i = 1; i < action.points.length; i++) {
						this.ctx.lineTo(action.points[i].x * this.scale, action.points[i].y * this.scale);
					}
					this.ctx.stroke();
				}
				break;

			case AnnotationTool.Rectangle:
				if (action.rect) {
					if (!this.isTransparent(fillColor)) {
						this.ctx.fillRect(
							action.rect.x * this.scale,
							action.rect.y * this.scale,
							action.rect.width * this.scale,
							action.rect.height * this.scale,
						);
					}
					this.ctx.strokeRect(
						action.rect.x * this.scale,
						action.rect.y * this.scale,
						action.rect.width * this.scale,
						action.rect.height * this.scale,
					);
				}
				break;

			case AnnotationTool.Ellipse:
				if (action.ellipseRect) {
					const r = action.ellipseRect;
					const cx = (r.x + r.width / 2) * this.scale;
					consoleObservableLogger.debug(`drawAction(action=${action}): cx → ${cx}`);
					const cy = (r.y + r.height / 2) * this.scale;
					consoleObservableLogger.debug(`drawAction(action=${action}): cy → ${cy}`);
					const rx = Math.abs(r.width / 2) * this.scale;
					consoleObservableLogger.debug(`drawAction(action=${action}): rx → ${rx}`);
					const ry = Math.abs(r.height / 2) * this.scale;
					consoleObservableLogger.debug(`drawAction(action=${action}): ry → ${ry}`);
					this.ctx.beginPath();
					this.ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
					if (!this.isTransparent(fillColor)) {
						this.ctx.fill();
					}
					this.ctx.stroke();
				}
				break;

			case AnnotationTool.Arrow:
				if (action.arrowStart && action.arrowEnd) {
					this.drawArrow(
						action.arrowStart.x * this.scale,
						action.arrowStart.y * this.scale,
						action.arrowEnd.x * this.scale,
						action.arrowEnd.y * this.scale,
					);
				}
				break;

			case AnnotationTool.Text:
				if (action.text && action.textPos) {
					const fontSize = (action.fontSize || 16) * this.scale;
					consoleObservableLogger.debug(`drawAction(action=${action}): fontSize → ${fontSize}`);
					const fontFamily = action.fontFamily || 'sans-serif';
					consoleObservableLogger.debug(`drawAction(action=${action}): fontFamily → ${fontFamily}`);
					const width = (action.textWidth ?? DEFAULT_TEXT_BOX_WIDTH) * this.scale;
					consoleObservableLogger.debug(`drawAction(action=${action}): width → ${width}`);
					this.ctx.font = `${fontSize}px ${fontFamily}`;
					this.ctx.textBaseline = 'alphabetic';
					if (!this.isTransparent(fillColor)) {
						const layout = this.measureWrappedText(action.text, width, fontSize, fontFamily);
						this.ctx.fillRect(
							action.textPos.x * this.scale,
							action.textPos.y * this.scale - fontSize,
							width,
							Math.max(layout.height, fontSize * 1.2),
						);
					}
					this.ctx.fillStyle = action.strokeColor;
					this.drawWrappedText(action.text, action.textPos.x * this.scale, action.textPos.y * this.scale, width, fontSize, fontFamily);
				}
				break;
		}

		this.ctx.restore();
	}

	private drawTextEditState(): void {
		if (!this.textEditState) {
			consoleObservableLogger.debug('>>> Entering drawTextEditState()');
			consoleObservableLogger.debug('<<< Exiting drawTextEditState()');
			return;
		}

		const { pos, text, strokeColor, fillColor, opacity, fontFamily, fontSize, caretIndex, width, showBoxOutline } = this.textEditState;
		const scaledFontSize = fontSize * this.scale;
		const scaledWidth = width * this.scale;
		this.ctx.save();
		this.ctx.globalAlpha = opacity;
		this.ctx.fillStyle = strokeColor;
		this.ctx.strokeStyle = strokeColor;
		this.ctx.lineWidth = Math.max(1, this.scale);
		this.ctx.font = `${scaledFontSize}px ${fontFamily}`;
		this.ctx.textBaseline = 'alphabetic';
		if (!this.isTransparent(fillColor)) {
			const layout = this.measureWrappedText(text, scaledWidth, scaledFontSize, fontFamily);
			this.ctx.fillStyle = fillColor;
			this.ctx.fillRect(
				pos.x * this.scale,
				pos.y * this.scale - scaledFontSize,
				scaledWidth,
				Math.max(layout.height, scaledFontSize * 1.2),
			);
			this.ctx.fillStyle = strokeColor;
		}
		const layout = this.drawWrappedText(text, pos.x * this.scale, pos.y * this.scale, scaledWidth, scaledFontSize, fontFamily);
		consoleObservableLogger.debug(`drawTextEditState(): layout → ${layout}`);

		if (showBoxOutline) {
			this.ctx.setLineDash([4, 4]);
			this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
			this.ctx.strokeRect(
				pos.x * this.scale,
				pos.y * this.scale - scaledFontSize,
				scaledWidth,
				Math.max(layout.height, scaledFontSize * 1.2),
			);
			this.ctx.setLineDash([]);
		}

		if (this.textCaretVisible) {
			const caret = this.getTextCaretMetrics(text, caretIndex, scaledWidth, scaledFontSize, fontFamily);
			consoleObservableLogger.debug(`drawTextEditState(): caret → ${caret}`);
			const caretX = pos.x * this.scale + caret.x;
			const baselineY = pos.y * this.scale + caret.baselineOffsetY;
			this.ctx.beginPath();
			this.ctx.moveTo(caretX, baselineY - scaledFontSize);
			this.ctx.lineTo(caretX, baselineY + Math.max(2, this.scale));
			this.ctx.stroke();
		}
		this.ctx.restore();
	}

	private isTransparent(color: string): boolean {
		consoleObservableLogger.debug(`>>> Entering isTransparent(color=${color})`);
		consoleObservableLogger.debug(`<<< Exiting isTransparent(color=${color})`);
		return color === 'transparent';
	}

	private drawTextPlacementState(): void {
		if (!this.textPlacementState) {
			consoleObservableLogger.debug('>>> Entering drawTextPlacementState()');
			consoleObservableLogger.debug('<<< Exiting drawTextPlacementState()');
			return;
		}
		const { start, current } = this.textPlacementState;
		const dx = current.x - start.x;
		const didDrag = Math.abs(dx) >= TEXT_DRAG_THRESHOLD;
		consoleObservableLogger.debug(`drawTextPlacementState(): didDrag → ${didDrag}`);
		if (!didDrag) {
			return;
		}
		const x = Math.min(start.x, current.x);
		consoleObservableLogger.debug(`drawTextPlacementState(): x → ${x}`);
		const width = Math.max(1, Math.min(Math.abs(dx), this.getTextImageRight() - x));
		consoleObservableLogger.debug(`drawTextPlacementState(): width → ${width}`);
		const y = (start.y - this.activeFontSize) * this.scale;
		consoleObservableLogger.debug(`drawTextPlacementState(): y → ${y}`);
		const height = this.activeFontSize * this.scale * 1.2;
		this.ctx.save();
		this.ctx.setLineDash([4, 4]);
		this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
		this.ctx.lineWidth = Math.max(1, this.scale);
		this.ctx.strokeRect(x * this.scale, y, width * this.scale, height);
		this.ctx.setLineDash([]);
		this.ctx.restore();
	}

	private drawWrappedText(text: string, x: number, baselineY: number, maxWidth: number, fontSize: number, fontFamily: string): { width: number; height: number; lineHeight: number } {
		const layout = this.measureWrappedText(text, maxWidth, fontSize, fontFamily);
		consoleObservableLogger.debug(`drawWrappedText(text=${text},x=${x},baselineY=${baselineY},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): layout → ${layout}`);
		const lineHeight = layout.lineHeight;
		for (let i = 0; i < layout.lines.length; i++) {
			consoleObservableLogger.debug(`>>> Entering drawWrappedText(text=${text},x=${x},baselineY=${baselineY},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily})`);
			const line = layout.lines[i];
			consoleObservableLogger.debug(`<<< Exiting drawWrappedText(text=${text},x=${x},baselineY=${baselineY},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily})`);
			this.ctx.fillText(line.text, x, baselineY + i * lineHeight);
		}
		return {
			width: layout.width,
			height: layout.height,
			lineHeight,
		};
	}

	private getTextCaretMetrics(text: string, caretIndex: number, maxWidth: number, fontSize: number, fontFamily: string): { x: number; baselineOffsetY: number } {
		consoleObservableLogger.debug(`>>> Entering getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily})`);
		const layout = this.measureWrappedText(text, maxWidth, fontSize, fontFamily);
		consoleObservableLogger.debug(`getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): layout → ${layout}`);
		const line = [...layout.lines].reverse().find(candidate => candidate.startIndex <= caretIndex) ?? layout.lines[0];
		consoleObservableLogger.debug(`getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): line → ${line}`);
		const safeCaretIndex = Math.min(Math.max(caretIndex, line.startIndex), line.endIndex);
		consoleObservableLogger.debug(`getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): safeCaretIndex → ${safeCaretIndex}`);
		const beforeCaret = line.text.slice(0, safeCaretIndex - line.startIndex);
		consoleObservableLogger.debug(`getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): beforeCaret → ${beforeCaret}`);
		this.ctx.save();
		this.ctx.font = `${fontSize}px ${fontFamily}`;
		const x = this.ctx.measureText(beforeCaret).width;
		consoleObservableLogger.debug(`getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): x → ${x}`);
		this.ctx.restore();
		consoleObservableLogger.debug(`<<< Exiting getTextCaretMetrics(text=${text},caretIndex=${caretIndex},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily})`);
		return {
			x,
			baselineOffsetY: line.lineIndex * layout.lineHeight,
		};
	}

	private measureWrappedText(text: string, maxWidth: number, fontSize: number, fontFamily: string): { lines: { text: string; startIndex: number; endIndex: number; lineIndex: number }[]; width: number; height: number; lineHeight: number } {
		this.ctx.save();
		this.ctx.font = `${fontSize}px ${fontFamily}`;
		const lineHeight = fontSize * 1.2;
		const lines: { text: string; startIndex: number; endIndex: number; lineIndex: number }[] = [];
		const paragraphs = text.split('\n');
		consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): paragraphs → ${paragraphs}`);
		let globalIndex = 0;
		consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): globalIndex → ${globalIndex}`);
		let lineIndex = 0;
		let maxLineWidth = 0;
		consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): maxLineWidth → ${maxLineWidth}`);

		for (let p = 0; p < paragraphs.length; p++) {
			consoleObservableLogger.debug(`>>> Entering measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily})`);
			const paragraph = paragraphs[p];
			const paragraphStart = globalIndex;
			const paragraphEnd = paragraphStart + paragraph.length;

			if (paragraph.length === 0) {
				lines.push({ text: '', startIndex: paragraphStart, endIndex: paragraphStart, lineIndex });
				lineIndex++;
			} else {
				let lineStart = paragraphStart;
				consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): lineStart → ${lineStart}`);
				while (lineStart < paragraphEnd) {
					let bestEnd = lineStart + 1;
					consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): bestEnd → ${bestEnd}`);
					let lastWhitespaceBreak = -1;
					consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): lastWhitespaceBreak → ${lastWhitespaceBreak}`);
					for (let i = lineStart + 1; i <= paragraphEnd; i++) {
						const candidate = text.slice(lineStart, i);
						consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): candidate → ${candidate}`);
						if (this.ctx.measureText(candidate).width <= maxWidth) {
							bestEnd = i;
							if (/\s/.test(text[i - 1])) {
								lastWhitespaceBreak = i;
							}
						} else {
							break;
						}
					}

					let lineEnd = bestEnd;
					consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): lineEnd → ${lineEnd}`);
					if (bestEnd < paragraphEnd && lastWhitespaceBreak > lineStart) {
						lineEnd = lastWhitespaceBreak;
					}
					if (lineEnd <= lineStart) {
						lineEnd = lineStart + 1;
					}

					const rawLineText = text.slice(lineStart, lineEnd);
					consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): rawLineText → ${rawLineText}`);
					const lineText = rawLineText.replace(/\s+$/u, '');
					consoleObservableLogger.debug(`measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily}): lineText → ${lineText}`);
					lines.push({ text: lineText, startIndex: lineStart, endIndex: lineEnd, lineIndex });
					maxLineWidth = Math.max(maxLineWidth, this.ctx.measureText(lineText).width);
					lineIndex++;

					lineStart = lineEnd;
					while (lineStart < paragraphEnd && /\s/u.test(text[lineStart])) {
						lineStart++;
					}
				}
			}

			consoleObservableLogger.debug(`<<< Exiting measureWrappedText(text=${text},maxWidth=${maxWidth},fontSize=${fontSize},fontFamily=${fontFamily})`);
			globalIndex = paragraphEnd + 1;
		}

		if (lines.length === 0) {
			lines.push({ text: '', startIndex: 0, endIndex: 0, lineIndex: 0 });
		}

		if (maxLineWidth === 0) {
			for (const line of lines) {
				maxLineWidth = Math.max(maxLineWidth, this.ctx.measureText(line.text).width);
			}
		}
		this.ctx.restore();
		return {
			lines,
			width: Math.max(maxLineWidth, maxWidth),
			height: lines.length * lineHeight,
			lineHeight,
		};
	}

	private hitTest(pos: { x: number; y: number }): number {
		for (let i = this.actions.length - 1; i >= 0; i--) {
			consoleObservableLogger.debug(`>>> Entering hitTest(pos=${pos})`);
			if (this.isPointOnAction(pos, this.actions[i])) {
				return i;
			consoleObservableLogger.debug(`<<< Exiting hitTest(pos=${pos})`);
			}
		}
		return -1;
	}

	private isPointOnAction(pos: { x: number; y: number }, action: DrawAction): boolean {
		const threshold = 8;
		switch (action.type) {
			case AnnotationTool.Freehand:
				if (action.points) {
					for (let i = 1; i < action.points.length; i++) {
						if (this.pointToSegmentDist(pos, action.points[i - 1], action.points[i]) < threshold) {
							return true;
						}
					}
				}
				return false;
			case AnnotationTool.Rectangle:
				if (action.rect) {
					const r = action.rect;
					const nx = Math.min(r.x, r.x + r.width);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): nx → ${nx}`);
					const ny = Math.min(r.y, r.y + r.height);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): ny → ${ny}`);
					const nw = Math.abs(r.width);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): nw → ${nw}`);
					const nh = Math.abs(r.height);
					return pos.x >= nx - threshold && pos.x <= nx + nw + threshold &&
						pos.y >= ny - threshold && pos.y <= ny + nh + threshold;
						consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): nh → ${nh}`);
				}
				return false;
			case AnnotationTool.Ellipse:
				if (action.ellipseRect) {
					const er = action.ellipseRect;
					const cx = er.x + er.width / 2;
					const cy = er.y + er.height / 2;
					const rx = Math.abs(er.width / 2);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): rx → ${rx}`);
					const ry = Math.abs(er.height / 2);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): ry → ${ry}`);
					if (rx < 1 || ry < 1) {
						return false;
					}
					// Normalized distance from center
					const dx = (pos.x - cx) / rx;
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): dx → ${dx}`);
					const dy = (pos.y - cy) / ry;
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): dy → ${dy}`);
					const dist = Math.sqrt(dx * dx + dy * dy);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): dist → ${dist}`);
					if (!this.isTransparent(action.fillColor ?? 'transparent')) {
						return dist <= 1 + threshold / Math.min(rx, ry);
					}
					// Check if point is near the ellipse border (dist around 1)
					const normalizedThreshold = threshold / Math.min(rx, ry);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): normalizedThreshold → ${normalizedThreshold}`);
					return Math.abs(dist - 1) < normalizedThreshold;
				}
				return false;
			case AnnotationTool.Arrow:
				if (action.arrowStart && action.arrowEnd) {
					return this.pointToSegmentDist(pos, action.arrowStart, action.arrowEnd) < threshold;
				}
				return false;
			case AnnotationTool.Text:
				if (action.text && action.textPos) {
					const bounds = this.getActionBounds(action);
					consoleObservableLogger.debug(`isPointOnAction(pos=${pos},action=${action}): bounds → ${bounds}`);
					if (!bounds) {
						return false;
					}
					return pos.x >= action.textPos.x - threshold &&
						pos.x <= bounds.x + bounds.width + threshold &&
						pos.y >= bounds.y - threshold &&
						pos.y <= bounds.y + bounds.height + threshold;
			consoleObservableLogger.debug(`<<< Exiting isPointOnAction(pos=${pos},action=${action})`);
				}
				return false;
		}
		return false;
	}

	private pointToSegmentDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const lengthSq = dx * dx + dy * dy;
		if (lengthSq === 0) {
			consoleObservableLogger.debug(`>>> Entering pointToSegmentDist(p=${p},a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting pointToSegmentDist(p=${p},a=${a},b=${b})`);
			return Math.hypot(p.x - a.x, p.y - a.y);
		}
		let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
		consoleObservableLogger.debug(`pointToSegmentDist(p=${p},a=${a},b=${b}): t → ${t}`);
		t = Math.max(0, Math.min(1, t));
		const projX = a.x + t * dx;
		const projY = a.y + t * dy;
		return Math.hypot(p.x - projX, p.y - projY);
	}

	private moveAction(action: DrawAction, dx: number, dy: number): void {
		switch (action.type) {
			case AnnotationTool.Freehand:
				if (action.points) {
					for (const pt of action.points) {
						pt.x += dx;
						pt.y += dy;
					}
				}
				break;
			case AnnotationTool.Rectangle:
				if (action.rect) {
					action.rect.x += dx;
					action.rect.y += dy;
				}
				break;
			case AnnotationTool.Ellipse:
				if (action.ellipseRect) {
					action.ellipseRect.x += dx;
					action.ellipseRect.y += dy;
				}
				break;
			case AnnotationTool.Arrow:
				if (action.arrowStart) {
					action.arrowStart.x += dx;
					action.arrowStart.y += dy;
				}
				if (action.arrowEnd) {
					action.arrowEnd.x += dx;
					action.arrowEnd.y += dy;
				}
				break;
			case AnnotationTool.Text:
				if (action.textPos) {
					action.textPos.x += dx;
					action.textPos.y += dy;
				}
				consoleObservableLogger.debug(`<<< Exiting moveAction(action=${action},dx=${dx},dy=${dy})`);
				break;
		}
	}

	private drawSelectionHighlight(action: DrawAction): void {
		this.ctx.save();
		this.ctx.strokeStyle = '#007acc';
		this.ctx.lineWidth = 1;
		this.ctx.setLineDash([4, 4]);
		const pad = 6;
		const bounds = this.getActionBounds(action);
		consoleObservableLogger.debug(`drawSelectionHighlight(action=${action}): bounds → ${bounds}`);
		if (bounds) {
			consoleObservableLogger.debug(`>>> Entering drawSelectionHighlight(action=${action})`);
			this.ctx.strokeRect(
				(bounds.x - pad) * this.scale,
				(bounds.y - pad) * this.scale,
				(bounds.width + pad * 2) * this.scale,
				(bounds.height + pad * 2) * this.scale,
			);
			if (action.type === AnnotationTool.Text) {
				const handleSize = 8;
				const handleX = (bounds.x + bounds.width + pad) * this.scale;
				consoleObservableLogger.debug(`drawSelectionHighlight(action=${action}): handleX → ${handleX}`);
				const handleY = (bounds.y + bounds.height / 2) * this.scale;
				consoleObservableLogger.debug(`drawSelectionHighlight(action=${action}): handleY → ${handleY}`);
				this.ctx.fillStyle = '#007acc';
				this.ctx.fillRect(handleX - handleSize / 2, handleY - handleSize / 2, handleSize, handleSize);
			consoleObservableLogger.debug(`<<< Exiting drawSelectionHighlight(action=${action})`);
			}
		}
		this.ctx.setLineDash([]);
		this.ctx.restore();
	}

	private isNearTextResizeHandle(pos: { x: number; y: number }, action: DrawAction): boolean {
		if (action.type !== AnnotationTool.Text) {
			consoleObservableLogger.debug(`>>> Entering isNearTextResizeHandle(pos=${pos},action=${action})`);
			consoleObservableLogger.debug(`<<< Exiting isNearTextResizeHandle(pos=${pos},action=${action})`);
			return false;
		}
		const bounds = this.getActionBounds(action);
		consoleObservableLogger.debug(`isNearTextResizeHandle(pos=${pos},action=${action}): bounds → ${bounds}`);
		if (!bounds) {
			return false;
		}
		const threshold = 8;
		const handleX = bounds.x + bounds.width;
		const handleY = bounds.y + bounds.height / 2;
		return Math.abs(pos.x - handleX) <= threshold && Math.abs(pos.y - handleY) <= threshold * 2;
	}

	private getActionBounds(action: DrawAction): { x: number; y: number; width: number; height: number } | null {
		switch (action.type) {
			case AnnotationTool.Freehand:
				if (action.points && action.points.length > 0) {
					let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
					for (const pt of action.points) {
						minX = Math.min(minX, pt.x);
						minY = Math.min(minY, pt.y);
						maxX = Math.max(maxX, pt.x);
						maxY = Math.max(maxY, pt.y);
					}
					return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
				}
				return null;
			case AnnotationTool.Rectangle:
				if (action.rect) {
					const r = action.rect;
					return {
						x: Math.min(r.x, r.x + r.width),
						y: Math.min(r.y, r.y + r.height),
						width: Math.abs(r.width),
						height: Math.abs(r.height),
					};
				}
				return null;
			case AnnotationTool.Ellipse:
				if (action.ellipseRect) {
					const er = action.ellipseRect;
					return {
						x: Math.min(er.x, er.x + er.width),
						y: Math.min(er.y, er.y + er.height),
						width: Math.abs(er.width),
						height: Math.abs(er.height),
					};
				}
				return null;
			case AnnotationTool.Arrow:
				if (action.arrowStart && action.arrowEnd) {
					const minX = Math.min(action.arrowStart.x, action.arrowEnd.x);
					consoleObservableLogger.debug(`getActionBounds(action=${action}): minX → ${minX}`);
					const minY = Math.min(action.arrowStart.y, action.arrowEnd.y);
					consoleObservableLogger.debug(`getActionBounds(action=${action}): minY → ${minY}`);
					const maxX = Math.max(action.arrowStart.x, action.arrowEnd.x);
					consoleObservableLogger.debug(`getActionBounds(action=${action}): maxX → ${maxX}`);
					const maxY = Math.max(action.arrowStart.y, action.arrowEnd.y);
					consoleObservableLogger.debug(`getActionBounds(action=${action}): maxY → ${maxY}`);
					return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
				}
				return null;
			case AnnotationTool.Text:
				if (action.text && action.textPos) {
					const fontSize = action.fontSize || 16;
					const fontFamily = action.fontFamily || 'sans-serif';
					consoleObservableLogger.debug(`getActionBounds(action=${action}): fontFamily → ${fontFamily}`);
					const textWidth = action.textWidth ?? DEFAULT_TEXT_BOX_WIDTH;
					const layout = this.measureWrappedText(action.text, textWidth, fontSize, fontFamily);
					return {
						x: action.textPos.x,
						y: action.textPos.y - fontSize,
						width: textWidth,
						height: layout.height,
					};
			consoleObservableLogger.debug(`<<< Exiting getActionBounds(action=${action})`);
				}
				return null;
		}
		return null;
	}

	private drawArrow(fromX: number, fromY: number, toX: number, toY: number): void {
		const dx = toX - fromX;
		const dy = toY - fromY;
		const length = Math.hypot(dx, dy);
		consoleObservableLogger.debug(`drawArrow(fromX=${fromX},fromY=${fromY},toX=${toX},toY=${toY}): length → ${length}`);
		if (length === 0) {
			consoleObservableLogger.debug(`>>> Entering drawArrow(fromX=${fromX},fromY=${fromY},toX=${toX},toY=${toY})`);
			consoleObservableLogger.debug(`<<< Exiting drawArrow(fromX=${fromX},fromY=${fromY},toX=${toX},toY=${toY})`);
			return;
		}

		const unitX = dx / length;
		const unitY = dy / length;
		const normalX = -unitY;
		const normalY = unitX;
		const lineWidth = this.ctx.lineWidth;
		const headLength = Math.min(Math.max(12 * this.scale, lineWidth * 3), length);
		consoleObservableLogger.debug(`drawArrow(fromX=${fromX},fromY=${fromY},toX=${toX},toY=${toY}): headLength → ${headLength}`);
		const headWidth = Math.max(10 * this.scale, lineWidth * 2.5);
		consoleObservableLogger.debug(`drawArrow(fromX=${fromX},fromY=${fromY},toX=${toX},toY=${toY}): headWidth → ${headWidth}`);
		const baseX = toX - unitX * headLength;
		const baseY = toY - unitY * headLength;

		this.ctx.beginPath();
		this.ctx.moveTo(fromX, fromY);
		this.ctx.lineTo(baseX, baseY);
		this.ctx.stroke();

		this.ctx.beginPath();
		this.ctx.moveTo(toX, toY);
		this.ctx.lineTo(baseX + normalX * headWidth / 2, baseY + normalY * headWidth / 2);
		this.ctx.lineTo(baseX - normalX * headWidth / 2, baseY - normalY * headWidth / 2);
		this.ctx.closePath();
		this.ctx.fillStyle = this.ctx.strokeStyle;
		this.ctx.fill();
	}

	private flushPendingZoom(): void {
		const pending = this.pendingZoom;
		this.pendingZoom = null;
		if (!pending) {
			consoleObservableLogger.debug('>>> Entering flushPendingZoom()');
			consoleObservableLogger.debug(`flushPendingZoom(): this.pendingZoom → ${this.pendingZoom}`);
			consoleObservableLogger.debug('<<< Exiting flushPendingZoom()');
			return;
		}
		const minScale = this.getFitScale();
		const maxScale = 8;
		consoleObservableLogger.debug(`flushPendingZoom(): minScale → ${minScale}`);
		const desiredScale = this.scale * pending.factor;
		const newScale = Math.max(minScale, Math.min(maxScale, desiredScale));
		consoleObservableLogger.debug(`flushPendingZoom(): newScale → ${newScale}`);
		if (newScale === this.scale) {
			return;
		}
		// Cursor-anchored zoom: keep the image pixel under the cursor under the
		// cursor after zoom. Clamp the cursor's image-space coord to the actual
		// image extent so an off-image cursor (in breathing-room padding) still
		// pivots on the nearest real image pixel.
		const halfImgW = (this.imageWidth * this.scale) / 2;
		consoleObservableLogger.debug(`flushPendingZoom(): halfImgW → ${halfImgW}`);
		const halfImgH = (this.imageHeight * this.scale) / 2;
		consoleObservableLogger.debug(`flushPendingZoom(): halfImgH → ${halfImgH}`);
		const anchorCx = this.panX + Math.max(-halfImgW, Math.min(halfImgW, pending.cx - this.panX));
		consoleObservableLogger.debug(`flushPendingZoom(): anchorCx → ${anchorCx}`);
		const anchorCy = this.panY + Math.max(-halfImgH, Math.min(halfImgH, pending.cy - this.panY));
		consoleObservableLogger.debug(`flushPendingZoom(): anchorCy → ${anchorCy}`);
		const r = newScale / this.scale;
		this.panX = anchorCx * (1 - r) + this.panX * r;
		this.panY = anchorCy * (1 - r) + this.panY * r;
		this.scale = newScale;
		this.hasUserZoomed = true;
		consoleObservableLogger.debug(`flushPendingZoom(): this.scale → ${this.scale}`);
		// Deliberately do NOT call clampPan() here. With rAF-coalesced wheel events
		// a single flush can produce a large zoom factor (e.g. trackpad pinch firing
		// 10+ events in one frame -> r ~= 2-3); the cursor-anchored pan that needs to
		// be applied at large r can exceed the strict clamp, and clamping then
		// drifts the cursor away from the anchor pixel. The cursor anchor itself
		// ensures at least one image pixel stays visible (the one under the cursor),
		// so unbounded zoom pan is safe.
		// When zooming back out to fit, snap pan to centered so the breathing-room
		// layout looks symmetric instead of carrying over any accumulated offset.
		if (newScale === minScale) {
			consoleObservableLogger.debug(`flushPendingZoom(): this.hasUserZoomed → ${this.hasUserZoomed}`);
			this.panX = 0;
			this.panY = 0;
			consoleObservableLogger.debug(`flushPendingZoom(): this.panX → ${this.panX}`);
		}
		this.sizeCanvas();
		consoleObservableLogger.debug(`flushPendingZoom(): this.panY → ${this.panY}`);
		this.canvas.style.transform = `translate(${this.panX}px, ${this.panY}px)`;
		this.redraw();
	}

	private getFitScale(): number {
		const container = this.canvas.parentElement;
		if (!container || !this.imageWidth || !this.imageHeight) {
			consoleObservableLogger.debug('>>> Entering getFitScale()');
			consoleObservableLogger.debug('<<< Exiting getFitScale()');
			return 1;
		}
		const maxWidth = Math.max(1, container.clientWidth - CANVAS_BREATHING_ROOM * 2);
		const maxHeight = Math.max(1, container.clientHeight - CANVAS_BREATHING_ROOM * 2);
		consoleObservableLogger.debug(`getFitScale(): maxWidth → ${maxWidth}`);
		return Math.min(maxWidth / this.imageWidth, maxHeight / this.imageHeight, 1);
	}

	private clampPan(): void {
		const container = this.canvas.parentElement;
		if (!container) {
			consoleObservableLogger.debug('>>> Entering clampPan()');
			return;
		}
		const imgW = this.imageWidth * this.scale;
		const imgH = this.imageHeight * this.scale;
		const cW = container.clientWidth;
		const cH = container.clientHeight;
		// Manual-pan clamp: image edge can't travel past container edge in either
		// direction. When image is smaller than container (fit / zoomed-out), the
		// bound shrinks symmetrically toward 0 so pan can shift the image around
		// inside the container without sliding off either edge. When zoomed in,
		// allows full pan within the zoomed content.
		const maxPanX = Math.abs(cW - imgW) / 2;
		consoleObservableLogger.debug(`clampPan(): maxPanX → ${maxPanX}`);
		const maxPanY = Math.abs(cH - imgH) / 2;
		consoleObservableLogger.debug(`clampPan(): maxPanY → ${maxPanY}`);
		this.panX = Math.max(-maxPanX, Math.min(maxPanX, this.panX));
		this.panY = Math.max(-maxPanY, Math.min(maxPanY, this.panY));
	}

	private compositeToDataUrl(): string {
		// Create a final canvas at full resolution
		const finalCanvas = mainWindow.document.createElement('canvas');
		consoleObservableLogger.debug(`compositeToDataUrl(): finalCanvas → ${finalCanvas}`);
		finalCanvas.width = this.imageWidth;
		finalCanvas.height = this.imageHeight;
		consoleObservableLogger.debug(`compositeToDataUrl(): finalCanvas.width → ${finalCanvas.width}`);
		consoleObservableLogger.debug(`compositeToDataUrl(): finalCanvas.height → ${finalCanvas.height}`);
		const ctx = finalCanvas.getContext('2d')!;

		consoleObservableLogger.debug(`compositeToDataUrl(): ctx → ${ctx}`);
		// Draw background image
		if (this.imageElement) {
			consoleObservableLogger.debug('>>> Entering compositeToDataUrl()');
			consoleObservableLogger.debug('<<< Exiting compositeToDataUrl()');
			ctx.drawImage(this.imageElement, 0, 0, this.imageWidth, this.imageHeight);
		}

		// Replay annotations at full resolution. Actions are in original-image coords;
		// translate by -currentCrop offset so they land correctly on the cropped output.
		const savedScale = this.scale;
		this.scale = 1;
		const savedCtx = this.ctx;
		consoleObservableLogger.debug(`compositeToDataUrl(): this.scale → ${this.scale}`);
		this.ctx = ctx;

		consoleObservableLogger.debug(`compositeToDataUrl(): this.ctx → ${this.ctx}`);
		const offX = this.currentCrop?.x ?? 0;
		const offY = this.currentCrop?.y ?? 0;
		ctx.save();
		ctx.translate(-offX, -offY);
		for (const action of this.actions) {
			this.drawAction(action);
		}
		ctx.restore();

		this.ctx = savedCtx;
		this.scale = savedScale;

		return finalCanvas.toDataURL('image/png');
	}

	dispose(): void {
		if (this.pendingZoomRaf) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			getWindow(this.canvas).cancelAnimationFrame(this.pendingZoomRaf);
			this.pendingZoomRaf = 0;
			this.pendingZoom = null;
		}
		this.cancelTextPlacement();
		this.cleanupTextEditor();
		this.container.remove();
		this.toolOptionsDisposables.dispose();
		this.disposables.dispose();
		this._onDidSave.dispose();
		this._onDidCancel.dispose();
	}
}
