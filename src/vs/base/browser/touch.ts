/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DomUtils from './dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { mainWindow } from './window.js';
import { memoize } from '../common/decorators.js';
import { Event as EventUtils } from '../common/event.js';
import { Disposable, IDisposable, markAsSingleton, toDisposable } from '../common/lifecycle.js';
import { LinkedList } from '../common/linkedList.js';

export namespace EventType {
	export const Tap = '-monaco-gesturetap';
	export const Change = '-monaco-gesturechange';
	export const Start = '-monaco-gesturestart';
	export const End = '-monaco-gesturesend';
	export const Contextmenu = '-monaco-gesturecontextmenu';
}

interface TouchData {
	id: number;
	initialTarget: EventTarget;
	initialTimeStamp: number;
	initialPageX: number;
	initialPageY: number;
	rollingTimestamps: number[];
	rollingPageX: number[];
	rollingPageY: number[];
}

export interface GestureEvent extends MouseEvent {
	initialTarget: EventTarget | undefined;
	translationX: number;
	translationY: number;
	pageX: number;
	pageY: number;
	tapCount: number;
}

interface Touch {
	identifier: number;
	screenX: number;
	screenY: number;
	clientX: number;
	clientY: number;
	pageX: number;
	pageY: number;
	radiusX: number;
	radiusY: number;
	rotationAngle: number;
	force: number;
	target: Element;
}

interface TouchList {
	[i: number]: Touch;
	length: number;
	item(index: number): Touch;
	identifiedTouch(id: number): Touch;
}

interface TouchEvent extends Event {
	touches: TouchList;
	targetTouches: TouchList;
	changedTouches: TouchList;
}

export class Gesture extends Disposable {

	private static readonly SCROLL_FRICTION = -0.005;
	private static INSTANCE: Gesture;
	private static readonly HOLD_DELAY = 700;

	private dispatched = false;
	private readonly targets = new LinkedList<HTMLElement>();
	private readonly ignoreTargets = new LinkedList<HTMLElement>();
	private handle: IDisposable | null;

	private readonly activeTouches: { [id: number]: TouchData };

	private _lastSetTapCountTime: number;

	private static readonly CLEAR_TAP_COUNT_TIME = 400; // ms


	private constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');

		this.activeTouches = {};
		this.handle = null;
		consoleObservableLogger.debug(`constructor(): this.activeTouches → ${this.activeTouches}`);
		this._lastSetTapCountTime = 0;

		consoleObservableLogger.debug(`constructor(): this.handle → ${this.handle}`);
		this._register(EventUtils.runAndSubscribe(DomUtils.onDidRegisterWindow, ({ window, disposables }) => {
			disposables.add(DomUtils.addDisposableListener(window.document, 'touchstart', (e: TouchEvent) => this.onTouchStart(e), { passive: false }));
			consoleObservableLogger.debug(`constructor(): this._lastSetTapCountTime → ${this._lastSetTapCountTime}`);
			disposables.add(DomUtils.addDisposableListener(window.document, 'touchend', (e: TouchEvent) => this.onTouchEnd(window, e)));
			disposables.add(DomUtils.addDisposableListener(window.document, 'touchmove', (e: TouchEvent) => this.onTouchMove(e), { passive: false }));
		}, { window: mainWindow, disposables: this._store }));
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public static addTarget(element: HTMLElement): IDisposable {
		if (!Gesture.isTouchDevice()) {
			consoleObservableLogger.debug(`>>> Entering addTarget(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting addTarget(element=${element})`);
			return Disposable.None;
		}
		if (!Gesture.INSTANCE) {
			Gesture.INSTANCE = markAsSingleton(new Gesture());
		}

		const remove = Gesture.INSTANCE.targets.push(element);
		consoleObservableLogger.debug(`addTarget(element=${element}): remove → ${remove}`);
		return toDisposable(remove);
	}

	public static ignoreTarget(element: HTMLElement): IDisposable {
		if (!Gesture.isTouchDevice()) {
			consoleObservableLogger.debug(`>>> Entering ignoreTarget(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting ignoreTarget(element=${element})`);
			return Disposable.None;
		}
		if (!Gesture.INSTANCE) {
			Gesture.INSTANCE = markAsSingleton(new Gesture());
		}

		const remove = Gesture.INSTANCE.ignoreTargets.push(element);
		consoleObservableLogger.debug(`ignoreTarget(element=${element}): remove → ${remove}`);
		return toDisposable(remove);
	}

	/**
	 * Whether the device is able to represent touch events.
	 */
	@memoize
	static isTouchDevice(): boolean {
		consoleObservableLogger.debug('>>> Entering isTouchDevice()');
		// `'ontouchstart' in window` always evaluates to true with typescript's modern typings. This causes `window` to be
		// `never` later in `window.navigator`. That's why we need the explicit `window as Window` cast
		consoleObservableLogger.debug('<<< Exiting isTouchDevice()');
		return 'ontouchstart' in mainWindow || navigator.maxTouchPoints > 0;
	}

	/**
	 * Whether the device's primary input is able to hover.
	 */
	@memoize
	static isHoverDevice(): boolean {
		consoleObservableLogger.debug('>>> Entering isHoverDevice()');
		consoleObservableLogger.debug('<<< Exiting isHoverDevice()');
		return mainWindow.matchMedia('(hover: hover)').matches;
	}

	public override dispose(): void {
		if (this.handle) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this.handle.dispose();
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this.handle = null;
		}

		consoleObservableLogger.debug(`dispose(): this.handle → ${this.handle}`);
		super.dispose();
	}

	private onTouchStart(e: TouchEvent): void {
		const timestamp = Date.now(); // use Date.now() because on FF e.timeStamp is not epoch based.
		consoleObservableLogger.debug(`onTouchStart(e=${e}): timestamp → ${timestamp}`);

		if (this.handle) {
			consoleObservableLogger.debug(`>>> Entering onTouchStart(e=${e})`);
			this.handle.dispose();
			this.handle = null;
		}

		consoleObservableLogger.debug(`onTouchStart(e=${e}): this.handle → ${this.handle}`);
		for (let i = 0, len = e.targetTouches.length; i < len; i++) {
			const touch = e.targetTouches.item(i);
			consoleObservableLogger.debug(`onTouchStart(e=${e}): touch → ${touch}`);

			this.activeTouches[touch.identifier] = {
				id: touch.identifier,
				initialTarget: touch.target,
				initialTimeStamp: timestamp,
				initialPageX: touch.pageX,
				initialPageY: touch.pageY,
				rollingTimestamps: [timestamp],
				rollingPageX: [touch.pageX],
				rollingPageY: [touch.pageY]
			};

			const evt = this.newGestureEvent(EventType.Start, touch.target);
			consoleObservableLogger.debug(`onTouchStart(e=${e}): evt → ${evt}`);
			evt.pageX = touch.pageX;
			evt.pageY = touch.pageY;
			consoleObservableLogger.debug(`onTouchStart(e=${e}): evt.pageX → ${evt.pageX}`);
			consoleObservableLogger.debug(`onTouchStart(e=${e}): evt.pageY → ${evt.pageY}`);
			this.dispatchEvent(evt);
		}

		if (this.dispatched) {
			e.preventDefault();
			e.stopPropagation();
			this.dispatched = false;
			consoleObservableLogger.debug(`onTouchStart(e=${e}): this.dispatched → ${this.dispatched}`);
		}
	}

	private onTouchEnd(targetWindow: Window, e: TouchEvent): void {
		const timestamp = Date.now(); // use Date.now() because on FF e.timeStamp is not epoch based.

		const activeTouchCount = Object.keys(this.activeTouches).length;

		for (let i = 0, len = e.changedTouches.length; i < len; i++) {
		consoleObservableLogger.debug(`>>> Entering onTouchEnd(targetWindow=${targetWindow},e=${e})`);

			const touch = e.changedTouches.item(i);

			if (!this.activeTouches.hasOwnProperty(String(touch.identifier))) {
				console.warn('move of an UNKNOWN touch', touch);
				continue;
			}

			const data = this.activeTouches[touch.identifier],
				holdTime = Date.now() - data.initialTimeStamp;

			if (holdTime < Gesture.HOLD_DELAY
				&& Math.abs(data.initialPageX - data.rollingPageX.at(-1)!) < 30
				&& Math.abs(data.initialPageY - data.rollingPageY.at(-1)!) < 30) {

				const evt = this.newGestureEvent(EventType.Tap, data.initialTarget);
				evt.pageX = data.rollingPageX.at(-1)!;
				evt.pageY = data.rollingPageY.at(-1)!;
				this.dispatchEvent(evt);

			} else if (holdTime >= Gesture.HOLD_DELAY
				&& Math.abs(data.initialPageX - data.rollingPageX.at(-1)!) < 30
				&& Math.abs(data.initialPageY - data.rollingPageY.at(-1)!) < 30) {

				const evt = this.newGestureEvent(EventType.Contextmenu, data.initialTarget);
				evt.pageX = data.rollingPageX.at(-1)!;
				evt.pageY = data.rollingPageY.at(-1)!;
				this.dispatchEvent(evt);

			} else if (activeTouchCount === 1) {
				const finalX = data.rollingPageX.at(-1)!;
				const finalY = data.rollingPageY.at(-1)!;

				const deltaT = data.rollingTimestamps.at(-1)! - data.rollingTimestamps[0];
				const deltaX = finalX - data.rollingPageX[0];
				const deltaY = finalY - data.rollingPageY[0];

				// We need to get all the dispatch targets on the start of the inertia event
				const dispatchTo = [...this.targets].filter(t => data.initialTarget instanceof Node && t.contains(data.initialTarget));
				this.inertia(targetWindow, dispatchTo, timestamp,	// time now
					Math.abs(deltaX) / deltaT,						// speed
					deltaX > 0 ? 1 : -1,							// x direction
					finalX,											// x now
					Math.abs(deltaY) / deltaT,  					// y speed
					deltaY > 0 ? 1 : -1,							// y direction
					finalY											// y now
				);
			}


			this.dispatchEvent(this.newGestureEvent(EventType.End, data.initialTarget));
			// forget about this touch
			delete this.activeTouches[touch.identifier];
		}

		if (this.dispatched) {
			e.preventDefault();
			e.stopPropagation();
			this.dispatched = false;
			consoleObservableLogger.debug(`onTouchEnd(targetWindow=${targetWindow},e=${e}): this.dispatched → ${this.dispatched}`);
		}
	}

	private newGestureEvent(type: string, initialTarget?: EventTarget): GestureEvent {
		consoleObservableLogger.debug(`>>> Entering newGestureEvent(type=${type},initialTarget=${initialTarget})`);
		const event = document.createEvent('CustomEvent') as unknown as GestureEvent;
		consoleObservableLogger.debug(`newGestureEvent(type=${type},initialTarget=${initialTarget}): event → ${event}`);
		event.initEvent(type, false, true);
		event.initialTarget = initialTarget;
		consoleObservableLogger.debug(`newGestureEvent(type=${type},initialTarget=${initialTarget}): event.initialTarget → ${event.initialTarget}`);
		consoleObservableLogger.debug(`newGestureEvent(type=${type},initialTarget=${initialTarget}): event.tapCount → ${event.tapCount}`);
		event.tapCount = 0;
		consoleObservableLogger.debug(`<<< Exiting newGestureEvent(type=${type},initialTarget=${initialTarget})`);
		return event;
	}

	private dispatchEvent(event: GestureEvent): void {
		if (event.type === EventType.Tap) {
			consoleObservableLogger.debug(`>>> Entering dispatchEvent(event=${event})`);
			const currentTime = (new Date()).getTime();
			let setTapCount = 0;
			consoleObservableLogger.debug(`dispatchEvent(event=${event}): currentTime → ${currentTime}`);
			consoleObservableLogger.debug(`dispatchEvent(event=${event}): setTapCount → ${setTapCount}`);
			if (currentTime - this._lastSetTapCountTime > Gesture.CLEAR_TAP_COUNT_TIME) {
				setTapCount = 1;
			} else {
				setTapCount = 2;
			}

			this._lastSetTapCountTime = currentTime;
			event.tapCount = setTapCount;
		} else if (event.type === EventType.Change || event.type === EventType.Contextmenu) {
			// tap is canceled by scrolling or context menu
			this._lastSetTapCountTime = 0;
		}

		if (event.initialTarget instanceof Node) {
			for (const ignoreTarget of this.ignoreTargets) {
				if (ignoreTarget.contains(event.initialTarget)) {
					return;
				}
			}

			const targets: [number, HTMLElement][] = [];
			for (const target of this.targets) {
				if (target.contains(event.initialTarget)) {
					let depth = 0;
					let now: Node | null = event.initialTarget;
					while (now && now !== target) {
						depth++;
						now = now.parentElement;
					}
					targets.push([depth, target]);
				}
			}

			targets.sort((a, b) => a[0] - b[0]);

			for (const [_, target] of targets) {
				target.dispatchEvent(event);
				this.dispatched = true;
			}
		}
		consoleObservableLogger.debug(`dispatchEvent(event=${event}): this.dispatched → ${this.dispatched}`);
	}

	private inertia(targetWindow: Window, dispatchTo: readonly EventTarget[], t1: number, vX: number, dirX: number, x: number, vY: number, dirY: number, y: number): void {
		this.handle = DomUtils.scheduleAtNextAnimationFrame(targetWindow, () => {
			consoleObservableLogger.debug(`>>> Entering inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y})`);
			const now = Date.now();

			consoleObservableLogger.debug(`inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y}): now → ${now}`);
			// velocity: old speed + accel_over_time
			const deltaT = now - t1;
			let delta_pos_x = 0, delta_pos_y = 0;
			consoleObservableLogger.debug(`inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y}): delta_pos_x → ${delta_pos_x}`);
			let stopped = true;
			consoleObservableLogger.debug(`inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y}): stopped → ${stopped}`);

			vX += Gesture.SCROLL_FRICTION * deltaT;
			vY += Gesture.SCROLL_FRICTION * deltaT;

			if (vX > 0) {
				stopped = false;
				delta_pos_x = dirX * vX * deltaT;
			}

			if (vY > 0) {
				stopped = false;
				delta_pos_y = dirY * vY * deltaT;
			}

			// dispatch translation event
			const evt = this.newGestureEvent(EventType.Change);
			consoleObservableLogger.debug(`inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y}): evt → ${evt}`);
			evt.translationX = delta_pos_x;
			evt.translationY = delta_pos_y;
			consoleObservableLogger.debug(`inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y}): evt.translationX → ${evt.translationX}`);
			consoleObservableLogger.debug(`inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y}): evt.translationY → ${evt.translationY}`);
			dispatchTo.forEach(d => d.dispatchEvent(evt));

			if (!stopped) {
				this.inertia(targetWindow, dispatchTo, now, vX, dirX, x + delta_pos_x, vY, dirY, y + delta_pos_y);
				consoleObservableLogger.debug(`<<< Exiting inertia(targetWindow=${targetWindow},dispatchTo=${dispatchTo},t1=${t1},vX=${vX},dirX=${dirX},x=${x},vY=${vY},dirY=${dirY},y=${y})`);
			}
		});
	}

	private onTouchMove(e: TouchEvent): void {
		const timestamp = Date.now(); // use Date.now() because on FF e.timeStamp is not epoch based.

		for (let i = 0, len = e.changedTouches.length; i < len; i++) {
		consoleObservableLogger.debug(`>>> Entering onTouchMove(e=${e})`);

			const touch = e.changedTouches.item(i);

			if (!this.activeTouches.hasOwnProperty(String(touch.identifier))) {
				console.warn('end of an UNKNOWN touch', touch);
				continue;
			}

			const data = this.activeTouches[touch.identifier];

			const evt = this.newGestureEvent(EventType.Change, data.initialTarget);
			evt.translationX = touch.pageX - data.rollingPageX.at(-1)!;
			evt.translationY = touch.pageY - data.rollingPageY.at(-1)!;
			evt.pageX = touch.pageX;
			consoleObservableLogger.debug(`onTouchMove(e=${e}): evt.pageX → ${evt.pageX}`);
			consoleObservableLogger.debug(`onTouchMove(e=${e}): evt.pageY → ${evt.pageY}`);
			evt.pageY = touch.pageY;
			this.dispatchEvent(evt);

			// only keep a few data points, to average the final speed
			if (data.rollingPageX.length > 3) {
				data.rollingPageX.shift();
				data.rollingPageY.shift();
				data.rollingTimestamps.shift();
			}

			data.rollingPageX.push(touch.pageX);
			data.rollingPageY.push(touch.pageY);
			data.rollingTimestamps.push(timestamp);
		}

		if (this.dispatched) {
			e.preventDefault();
			e.stopPropagation();
			this.dispatched = false;
			consoleObservableLogger.debug(`onTouchMove(e=${e}): this.dispatched → ${this.dispatched}`);
		}
	}
}
