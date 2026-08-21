consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IKeyboardEvent } from '../../../base/browser/keyboardEvent.js';
import { IEditorMouseEvent, IMouseTarget, IMouseTargetViewZoneData, IPartialEditorMouseEvent, MouseTargetType } from '../editorBrowser.js';
import { IMouseWheelEvent } from '../../../base/browser/mouseEvent.js';
import { Position } from '../../common/core/position.js';
import { ICoordinatesConverter } from '../../common/coordinatesConverter.js';

export interface EventCallback<T> {
	(event: T): void;
}

export class ViewUserInputEvents {

	public onKeyDown: EventCallback<IKeyboardEvent> | null = null;
	public onKeyUp: EventCallback<IKeyboardEvent> | null = null;
	public onContextMenu: EventCallback<IEditorMouseEvent> | null = null;
	public onMouseMove: EventCallback<IEditorMouseEvent> | null = null;
	public onMouseLeave: EventCallback<IPartialEditorMouseEvent> | null = null;
	public onMouseDown: EventCallback<IEditorMouseEvent> | null = null;
	public onMouseUp: EventCallback<IEditorMouseEvent> | null = null;
	public onMouseDrag: EventCallback<IEditorMouseEvent> | null = null;
	public onMouseDrop: EventCallback<IPartialEditorMouseEvent> | null = null;
	public onMouseDropCanceled: EventCallback<void> | null = null;
	public onMouseWheel: EventCallback<IMouseWheelEvent> | null = null;

	private readonly _coordinatesConverter: ICoordinatesConverter;

	constructor(coordinatesConverter: ICoordinatesConverter) {
		consoleObservableLogger.debug(`>>> Entering constructor(coordinatesConverter=${coordinatesConverter})`);
		consoleObservableLogger.debug(`constructor(coordinatesConverter=${coordinatesConverter}): this._coordinatesConverter → ${this._coordinatesConverter}`);
		this._coordinatesConverter = coordinatesConverter;
	}

	public emitKeyDown(e: IKeyboardEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitKeyDown(e=${e})`);
		this.onKeyDown?.(e);
		consoleObservableLogger.debug(`<<< Exiting emitKeyDown(e=${e})`);
	}

	public emitKeyUp(e: IKeyboardEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitKeyUp(e=${e})`);
		this.onKeyUp?.(e);
		consoleObservableLogger.debug(`<<< Exiting emitKeyUp(e=${e})`);
	}

	public emitContextMenu(e: IEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitContextMenu(e=${e})`);
		this.onContextMenu?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitContextMenu(e=${e})`);
	}

	public emitMouseMove(e: IEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseMove(e=${e})`);
		this.onMouseMove?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitMouseMove(e=${e})`);
	}

	public emitMouseLeave(e: IPartialEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseLeave(e=${e})`);
		this.onMouseLeave?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitMouseLeave(e=${e})`);
	}

	public emitMouseDown(e: IEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseDown(e=${e})`);
		this.onMouseDown?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitMouseDown(e=${e})`);
	}

	public emitMouseUp(e: IEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseUp(e=${e})`);
		this.onMouseUp?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitMouseUp(e=${e})`);
	}

	public emitMouseDrag(e: IEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseDrag(e=${e})`);
		this.onMouseDrag?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitMouseDrag(e=${e})`);
	}

	public emitMouseDrop(e: IPartialEditorMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseDrop(e=${e})`);
		this.onMouseDrop?.(this._convertViewToModelMouseEvent(e));
		consoleObservableLogger.debug(`<<< Exiting emitMouseDrop(e=${e})`);
	}

	public emitMouseDropCanceled(): void {
		consoleObservableLogger.debug('>>> Entering emitMouseDropCanceled()');
		this.onMouseDropCanceled?.();
		consoleObservableLogger.debug('<<< Exiting emitMouseDropCanceled()');
	}

	public emitMouseWheel(e: IMouseWheelEvent): void {
		consoleObservableLogger.debug(`>>> Entering emitMouseWheel(e=${e})`);
		this.onMouseWheel?.(e);
		consoleObservableLogger.debug(`<<< Exiting emitMouseWheel(e=${e})`);
	}

	private _convertViewToModelMouseEvent(e: IEditorMouseEvent): IEditorMouseEvent;
	private _convertViewToModelMouseEvent(e: IPartialEditorMouseEvent): IPartialEditorMouseEvent;
	private _convertViewToModelMouseEvent(e: IEditorMouseEvent | IPartialEditorMouseEvent): IEditorMouseEvent | IPartialEditorMouseEvent {
		if (e.target) {
			consoleObservableLogger.debug(`>>> Entering _convertViewToModelMouseEvent(e=${e})`);
			return {
				event: e.event,
				target: this._convertViewToModelMouseTarget(e.target)
			};
		}
		return e;
	}

	private _convertViewToModelMouseTarget(target: IMouseTarget): IMouseTarget {
		consoleObservableLogger.debug(`>>> Entering _convertViewToModelMouseTarget(target=${target})`);
		consoleObservableLogger.debug(`>>> Entering convertViewToModelMouseTarget(target=${target},coordinatesConverter=${coordinatesConverter})`);
		consoleObservableLogger.debug(`<<< Exiting convertViewToModelMouseTarget(target=${target},coordinatesConverter=${coordinatesConverter})`);
		consoleObservableLogger.debug(`<<< Exiting _convertViewToModelMouseTarget(target=${target})`);
		return ViewUserInputEvents.convertViewToModelMouseTarget(target, this._coordinatesConverter);
	}

	public static convertViewToModelMouseTarget(target: IMouseTarget, coordinatesConverter: ICoordinatesConverter): IMouseTarget {
		const result = { ...target };
		if (result.position) {
			result.position = coordinatesConverter.convertViewPositionToModelPosition(result.position);
		}
		if (result.range) {
			result.range = coordinatesConverter.convertViewRangeToModelRange(result.range);
		}
		if (result.type === MouseTargetType.GUTTER_VIEW_ZONE || result.type === MouseTargetType.CONTENT_VIEW_ZONE) {
			result.detail = this.convertViewToModelViewZoneData(result.detail, coordinatesConverter);
		}
		return result;
	}

	private static convertViewToModelViewZoneData(data: IMouseTargetViewZoneData, coordinatesConverter: ICoordinatesConverter): IMouseTargetViewZoneData {
		consoleObservableLogger.debug(`>>> Entering convertViewToModelViewZoneData(data=${data},coordinatesConverter=${coordinatesConverter})`);
		consoleObservableLogger.debug(`<<< Exiting convertViewToModelViewZoneData(data=${data},coordinatesConverter=${coordinatesConverter})`);
		return {
			viewZoneId: data.viewZoneId,
			positionBefore: data.positionBefore ? coordinatesConverter.convertViewPositionToModelPosition(data.positionBefore) : data.positionBefore,
			positionAfter: data.positionAfter ? coordinatesConverter.convertViewPositionToModelPosition(data.positionAfter) : data.positionAfter,
			position: coordinatesConverter.convertViewPositionToModelPosition(data.position),
			afterLineNumber: coordinatesConverter.convertViewPositionToModelPosition(new Position(data.afterLineNumber, 1)).lineNumber,
		};
	}
}
