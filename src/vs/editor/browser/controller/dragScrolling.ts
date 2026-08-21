/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import { EditorOption } from '../../common/config/editorOptions.js';
import { Position } from '../../common/core/position.js';
import { ViewContext } from '../../common/viewModel/viewContext.js';
import { NavigationCommandRevealType } from '../coreCommands.js';
import { IMouseTarget, IMouseTargetOutsideEditor } from '../editorBrowser.js';
import { createCoordinatesRelativeToEditor, createEditorPagePosition, EditorMouseEvent, PageCoordinates } from '../editorDom.js';
import { IPointerHandlerHelper } from './mouseHandler.js';
import { MouseTarget, MouseTargetFactory } from './mouseTarget.js';

export abstract class DragScrolling extends Disposable {

	private _operation: DragScrollingOperation | null;

	constructor(
		protected readonly _context: ViewContext,
		protected readonly _viewHelper: IPointerHandlerHelper,
		protected readonly _mouseTargetFactory: MouseTargetFactory,
		protected readonly _dispatchMouse: (position: IMouseTarget, inSelectionMode: boolean, revealType: NavigationCommandRevealType) => void
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_context=${_context},_viewHelper=${_viewHelper},_mouseTargetFactory=${_mouseTargetFactory},_dispatchMouse=${_dispatchMouse})`);
		this._operation = null;
		consoleObservableLogger.debug(`constructor(_context=${_context},_viewHelper=${_viewHelper},_mouseTargetFactory=${_mouseTargetFactory},_dispatchMouse=${_dispatchMouse},position=${position},mouseEvent=${mouseEvent}): this._mouseEvent → ${this._mouseEvent}`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this.stop();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public start(position: IMouseTargetOutsideEditor, mouseEvent: EditorMouseEvent): void {
		if (this._operation) {
			consoleObservableLogger.debug(`>>> Entering start(position=${position},mouseEvent=${mouseEvent})`);
			consoleObservableLogger.debug(`<<< Exiting start(position=${position},mouseEvent=${mouseEvent})`);
			this._operation.setPosition(position, mouseEvent);
		} else {
			this._operation = this._createDragScrollingOperation(position, mouseEvent);
		}
	}

	public stop(): void {
		if (this._operation) {
			consoleObservableLogger.debug('>>> Entering stop()');
			this._operation.dispose();
			this._operation = null;
			consoleObservableLogger.debug(`stop(): this._operation → ${this._operation}`);
		}
	}

	protected abstract _createDragScrollingOperation(position: IMouseTargetOutsideEditor, mouseEvent: EditorMouseEvent): DragScrollingOperation;
}

export abstract class DragScrollingOperation extends Disposable {

	protected _position: IMouseTargetOutsideEditor;
	protected _mouseEvent: EditorMouseEvent;
	private _lastTime: number;
	protected _animationFrameDisposable: IDisposable;

	constructor(
		protected readonly _context: ViewContext,
		protected readonly _viewHelper: IPointerHandlerHelper,
		protected readonly _mouseTargetFactory: MouseTargetFactory,
		protected readonly _dispatchMouse: (position: IMouseTarget, inSelectionMode: boolean, revealType: NavigationCommandRevealType) => void,
		position: IMouseTargetOutsideEditor,
		mouseEvent: EditorMouseEvent
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_context=${_context},_viewHelper=${_viewHelper},_mouseTargetFactory=${_mouseTargetFactory},_dispatchMouse=${_dispatchMouse},position=${position},mouseEvent=${mouseEvent})`);
		this._position = position;
		this._mouseEvent = mouseEvent;
		consoleObservableLogger.debug(`constructor(_context=${_context},_viewHelper=${_viewHelper},_mouseTargetFactory=${_mouseTargetFactory},_dispatchMouse=${_dispatchMouse},position=${position},mouseEvent=${mouseEvent}): this._position → ${this._position}`);
		this._lastTime = Date.now();
		this._animationFrameDisposable = dom.scheduleAtNextAnimationFrame(dom.getWindow(mouseEvent.browserEvent), () => this._execute());
	}

	public override dispose(): void {
		this._animationFrameDisposable.dispose();
		super.dispose();
	}

	public setPosition(position: IMouseTargetOutsideEditor, mouseEvent: EditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering setPosition(position=${position},mouseEvent=${mouseEvent})`);
		this._position = position;
		this._mouseEvent = mouseEvent;
		consoleObservableLogger.debug(`setPosition(position=${position},mouseEvent=${mouseEvent}): this._position → ${this._position}`);
	}

	/**
	 * update internal state and return elapsed ms since last time
	 */
	protected _tick(): number {
		consoleObservableLogger.debug('>>> Entering _tick()');
		const now = Date.now();
		consoleObservableLogger.debug(`_tick(): now → ${now}`);
		const elapsed = now - this._lastTime;
		this._lastTime = now;
		consoleObservableLogger.debug(`_tick(): this._lastTime → ${this._lastTime}`);
		return elapsed;
	}

	protected abstract _execute(): void;

}

export class TopBottomDragScrolling extends DragScrolling {
	protected _createDragScrollingOperation(position: IMouseTargetOutsideEditor, mouseEvent: EditorMouseEvent): DragScrollingOperation {
		consoleObservableLogger.debug(`>>> Entering _createDragScrollingOperation(position=${position},mouseEvent=${mouseEvent})`);
		consoleObservableLogger.debug(`<<< Exiting _createDragScrollingOperation(position=${position},mouseEvent=${mouseEvent})`);
		return new TopBottomDragScrollingOperation(this._context, this._viewHelper, this._mouseTargetFactory, this._dispatchMouse, position, mouseEvent);
	}
}

export class TopBottomDragScrollingOperation extends DragScrollingOperation {

	/**
	 * get the number of lines per second to auto-scroll
	 */
	private _getScrollSpeed(): number {
		const lineHeight = this._context.configuration.options.get(EditorOption.lineHeight);
		consoleObservableLogger.debug(`_getScrollSpeed(): lineHeight → ${lineHeight}`);
		const viewportInLines = this._context.configuration.options.get(EditorOption.layoutInfo).height / lineHeight;
		consoleObservableLogger.debug(`_getScrollSpeed(): viewportInLines → ${viewportInLines}`);
		const outsideDistanceInLines = this._position.outsideDistance / lineHeight;

		if (outsideDistanceInLines <= 1.5) {
			consoleObservableLogger.debug('>>> Entering _getScrollSpeed()');
			consoleObservableLogger.debug('<<< Exiting _getScrollSpeed()');
			return Math.max(30, viewportInLines * (1 + outsideDistanceInLines));
		}
		if (outsideDistanceInLines <= 3) {
			return Math.max(60, viewportInLines * (2 + outsideDistanceInLines));
		}
		return Math.max(200, viewportInLines * (7 + outsideDistanceInLines));
	}

	protected _execute(): void {
		const lineHeight = this._context.configuration.options.get(EditorOption.lineHeight);
		consoleObservableLogger.debug(`_execute(): lineHeight → ${lineHeight}`);
		const scrollSpeedInLines = this._getScrollSpeed();
		consoleObservableLogger.debug(`_execute(): scrollSpeedInLines → ${scrollSpeedInLines}`);
		const elapsed = this._tick();
		const scrollInPixels = scrollSpeedInLines * (elapsed / 1000) * lineHeight;
		const scrollValue = (this._position.outsidePosition === 'above' ? -scrollInPixels : scrollInPixels);

		this._context.viewModel.viewLayout.deltaScrollNow(0, scrollValue);
		this._viewHelper.renderNow();

		const viewportData = this._context.viewLayout.getLinesViewportData();
		consoleObservableLogger.debug(`_execute(): viewportData → ${viewportData}`);
		const edgeLineNumber = (this._position.outsidePosition === 'above' ? viewportData.startLineNumber : viewportData.endLineNumber);
		const cannotScrollAnymore = (this._position.outsidePosition === 'above' ? viewportData.startLineNumber === 1 : viewportData.endLineNumber === this._context.viewModel.getLineCount());
		consoleObservableLogger.debug(`_execute(): cannotScrollAnymore → ${cannotScrollAnymore}`);

		// First, try to find a position that matches the horizontal position of the mouse
		let mouseTarget: IMouseTarget;
		{
			const editorPos = createEditorPagePosition(this._viewHelper.viewDomNode);
			const horizontalScrollbarHeight = this._context.configuration.options.get(EditorOption.layoutInfo).horizontalScrollbarHeight;
			const pos = new PageCoordinates(this._mouseEvent.pos.x, editorPos.y + editorPos.height - horizontalScrollbarHeight - 0.1);
			const relativePos = createCoordinatesRelativeToEditor(this._viewHelper.viewDomNode, editorPos, pos);
			mouseTarget = this._mouseTargetFactory.createMouseTarget(this._viewHelper.getLastRenderData(), editorPos, pos, relativePos, null);
		}
		if (!mouseTarget.position || mouseTarget.position.lineNumber !== edgeLineNumber || cannotScrollAnymore) {
			consoleObservableLogger.debug('>>> Entering _execute()');
			if (this._position.outsidePosition === 'above') {
				mouseTarget = MouseTarget.createOutsideEditor(this._position.mouseColumn, new Position(edgeLineNumber, 1), 'above', this._position.outsideDistance);
			} else {
				mouseTarget = MouseTarget.createOutsideEditor(this._position.mouseColumn, new Position(edgeLineNumber, this._context.viewModel.getLineMaxColumn(edgeLineNumber)), 'below', this._position.outsideDistance);
			}
		}

		this._dispatchMouse(mouseTarget, true, NavigationCommandRevealType.None);
		this._animationFrameDisposable = dom.scheduleAtNextAnimationFrame(dom.getWindow(mouseTarget.element), () => this._execute());
		consoleObservableLogger.debug('<<< Exiting _execute()');
	}
}

export class LeftRightDragScrolling extends DragScrolling {
	protected _createDragScrollingOperation(position: IMouseTargetOutsideEditor, mouseEvent: EditorMouseEvent): DragScrollingOperation {
		return new LeftRightDragScrollingOperation(this._context, this._viewHelper, this._mouseTargetFactory, this._dispatchMouse, position, mouseEvent);
	}
}

export class LeftRightDragScrollingOperation extends DragScrollingOperation {

	/**
	 * get the number of cols per second to auto-scroll
	 */
	private _getScrollSpeed(): number {
		const charWidth = this._context.configuration.options.get(EditorOption.fontInfo).typicalFullwidthCharacterWidth;
		const viewportInChars = this._context.configuration.options.get(EditorOption.layoutInfo).contentWidth / charWidth;
		const outsideDistanceInChars = this._position.outsideDistance / charWidth;
		if (outsideDistanceInChars <= 1.5) {
			return Math.max(30, viewportInChars * (1 + outsideDistanceInChars));
		}
		if (outsideDistanceInChars <= 3) {
			return Math.max(60, viewportInChars * (2 + outsideDistanceInChars));
		}
		return Math.max(200, viewportInChars * (7 + outsideDistanceInChars));
	}

	protected _execute(): void {
		const charWidth = this._context.configuration.options.get(EditorOption.fontInfo).typicalFullwidthCharacterWidth;
		consoleObservableLogger.debug(`_execute(): charWidth → ${charWidth}`);
		const scrollSpeedInChars = this._getScrollSpeed();
		consoleObservableLogger.debug(`_execute(): scrollSpeedInChars → ${scrollSpeedInChars}`);
		const elapsed = this._tick();
		consoleObservableLogger.debug(`_execute(): elapsed → ${elapsed}`);
		const scrollInPixels = scrollSpeedInChars * (elapsed / 1000) * charWidth * 0.5;
		consoleObservableLogger.debug(`_execute(): scrollInPixels → ${scrollInPixels}`);
		const scrollValue = (this._position.outsidePosition === 'left' ? -scrollInPixels : scrollInPixels);
		consoleObservableLogger.debug(`_execute(): scrollValue → ${scrollValue}`);

		this._context.viewModel.viewLayout.deltaScrollNow(scrollValue, 0);
		this._viewHelper.renderNow();

		if (!this._position.position) {
			return;
		}
		const edgeLineNumber = this._position.position.lineNumber;
		consoleObservableLogger.debug(`_execute(): edgeLineNumber → ${edgeLineNumber}`);

		// First, try to find a position that matches the horizontal position of the mouse
		let mouseTarget: IMouseTarget;
		{
			const editorPos = createEditorPagePosition(this._viewHelper.viewDomNode);
			consoleObservableLogger.debug(`_execute(): editorPos → ${editorPos}`);
			const horizontalScrollbarHeight = this._context.configuration.options.get(EditorOption.layoutInfo).horizontalScrollbarHeight;
			consoleObservableLogger.debug(`_execute(): horizontalScrollbarHeight → ${horizontalScrollbarHeight}`);
			const pos = new PageCoordinates(this._mouseEvent.pos.x, editorPos.y + editorPos.height - horizontalScrollbarHeight - 0.1);
			consoleObservableLogger.debug(`_execute(): pos → ${pos}`);
			const relativePos = createCoordinatesRelativeToEditor(this._viewHelper.viewDomNode, editorPos, pos);
			consoleObservableLogger.debug(`_execute(): relativePos → ${relativePos}`);
			mouseTarget = this._mouseTargetFactory.createMouseTarget(this._viewHelper.getLastRenderData(), editorPos, pos, relativePos, null);
		}

		if (this._position.outsidePosition === 'left') {
			mouseTarget = MouseTarget.createOutsideEditor(mouseTarget.mouseColumn, new Position(edgeLineNumber, mouseTarget.mouseColumn), 'left', this._position.outsideDistance);
		} else {
			mouseTarget = MouseTarget.createOutsideEditor(mouseTarget.mouseColumn, new Position(edgeLineNumber, mouseTarget.mouseColumn), 'right', this._position.outsideDistance);
		}

		this._dispatchMouse(mouseTarget, true, NavigationCommandRevealType.None);
		this._animationFrameDisposable = dom.scheduleAtNextAnimationFrame(dom.getWindow(mouseTarget.element), () => this._execute());
	}
}
