/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getZoomFactor, isChrome } from '../../browser.js';
import * as dom from '../../dom.js';
import { FastDomNode, createFastDomNode } from '../../fastDomNode.js';
import { IMouseEvent, IMouseWheelEvent, StandardWheelEvent } from '../../mouseEvent.js';
import { ScrollbarHost } from './abstractScrollbar.js';
import { HorizontalScrollbar } from './horizontalScrollbar.js';
import { ScrollableElementChangeOptions, ScrollableElementCreationOptions, ScrollableElementResolvedOptions } from './scrollableElementOptions.js';
import { VerticalScrollbar } from './verticalScrollbar.js';
import { Widget } from '../widget.js';
import { TimeoutTimer } from '../../../common/async.js';
import { Emitter, Event } from '../../../common/event.js';
import { IDisposable, dispose } from '../../../common/lifecycle.js';
import * as platform from '../../../common/platform.js';
import { INewScrollDimensions, INewScrollPosition, IScrollDimensions, IScrollPosition, ScrollEvent, Scrollable, ScrollbarVisibility } from '../../../common/scrollable.js';
import './media/scrollbars.css';
consoleObservableLogger = new ConsoleObservableLogger();

const HIDE_TIMEOUT = 500;
const SCROLL_WHEEL_SENSITIVITY = 50;
const SCROLL_WHEEL_SMOOTH_SCROLL_ENABLED = true;

/** The default size (px) used when a scrollbar element does not pass an explicit size. */
export const DEFAULT_SCROLLBAR_SIZE = 10;
let globalDefaultScrollbarSize = DEFAULT_SCROLLBAR_SIZE;
const _onDidChangeDefaultScrollbarSizeEmitter = new Emitter<number>();
export const onDidChangeDefaultScrollbarSize: Event<number> = _onDidChangeDefaultScrollbarSizeEmitter.event;

/**
 * Update the default scrollbar size used by all scrollable elements that were
 * created without an explicit horizontal/vertical scrollbar size option.
 * Elements with explicit sizes (e.g. the editor, menus) are unaffected.
 */
export function setGlobalDefaultScrollbarSize(size: number): void {
	if (size !== globalDefaultScrollbarSize) {
		consoleObservableLogger.debug(`>>> Entering setGlobalDefaultScrollbarSize(size=${size})`);
		globalDefaultScrollbarSize = size;
		_onDidChangeDefaultScrollbarSizeEmitter.fire(size);
		consoleObservableLogger.debug(`setGlobalDefaultScrollbarSize(size=${size}): globalDefaultScrollbarSize → ${globalDefaultScrollbarSize}`);
	}
}

export interface IOverviewRulerLayoutInfo {
	parent: HTMLElement;
	insertBefore: HTMLElement;
}

class MouseWheelClassifierItem {
	public timestamp: number;
	public deltaX: number;
	public deltaY: number;
	public score: number;

	constructor(timestamp: number, deltaX: number, deltaY: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY})`);
		this.timestamp = timestamp;
		this.deltaX = deltaX;
		this.deltaY = deltaY;
		consoleObservableLogger.debug(`constructor(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY}): this.timestamp → ${this.timestamp}`);
		consoleObservableLogger.debug(`constructor(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY}): this.score → ${this.score}`);
		this.score = 0;
	}
}

export class MouseWheelClassifier {

	public static readonly INSTANCE = new MouseWheelClassifier();

	private readonly _capacity: number;
	private _memory: MouseWheelClassifierItem[];
	private _front: number;
	private _rear: number;

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._capacity = 5;
		this._memory = [];
		this._front = -1;
		consoleObservableLogger.debug(`constructor(): this._capacity → ${this._capacity}`);
		consoleObservableLogger.debug(`constructor(): this._rear → ${this._rear}`);
		this._rear = -1;
	}

	public isPhysicalMouseWheel(): boolean {
		if (this._front === -1 && this._rear === -1) {
			consoleObservableLogger.debug('>>> Entering isPhysicalMouseWheel()');
			// no elements
			consoleObservableLogger.debug('<<< Exiting isPhysicalMouseWheel()');
			return false;
		}

		// 0.5 * last + 0.25 * 2nd last + 0.125 * 3rd last + ...
		let remainingInfluence = 1;
		let score = 0;
		let iteration = 1;

		let index = this._rear;
		do {
			const influence = (index === this._front ? remainingInfluence : Math.pow(2, -iteration));
			consoleObservableLogger.debug(`isPhysicalMouseWheel(): influence → ${influence}`);
			remainingInfluence -= influence;
			score += this._memory[index].score * influence;

			if (index === this._front) {
				break;
			}

			index = (this._capacity + index - 1) % this._capacity;
			iteration++;
		} while (true);

		return (score <= 0.5);
	}

	public acceptStandardWheelEvent(e: StandardWheelEvent): void {
		if (isChrome) {
			consoleObservableLogger.debug(`>>> Entering acceptStandardWheelEvent(e=${e})`);
			const targetWindow = dom.getWindow(e.browserEvent);
			const pageZoomFactor = getZoomFactor(targetWindow);
			consoleObservableLogger.debug(`acceptStandardWheelEvent(e=${e}): targetWindow → ${targetWindow}`);
			// On Chrome, the incoming delta events are multiplied with the OS zoom factor.
			// The OS zoom factor can be reverse engineered by using the device pixel ratio and the configured zoom factor into account.
			this.accept(Date.now(), e.deltaX * pageZoomFactor, e.deltaY * pageZoomFactor);
		} else {
			this.accept(Date.now(), e.deltaX, e.deltaY);
		}
	}

	public accept(timestamp: number, deltaX: number, deltaY: number): void {
		let previousItem = null;
		consoleObservableLogger.debug(`accept(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY}): previousItem → ${previousItem}`);
		const item = new MouseWheelClassifierItem(timestamp, deltaX, deltaY);
		consoleObservableLogger.debug(`accept(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY}): item → ${item}`);

		if (this._front === -1 && this._rear === -1) {
			consoleObservableLogger.debug(`>>> Entering accept(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY})`);
			this._memory[0] = item;
			this._front = 0;
			consoleObservableLogger.debug(`<<< Exiting accept(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY})`);
			this._rear = 0;
		} else {
			consoleObservableLogger.debug(`accept(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY}): this._front → ${this._front}`);
			previousItem = this._memory[this._rear];

			this._rear = (this._rear + 1) % this._capacity;
			consoleObservableLogger.debug(`accept(timestamp=${timestamp},deltaX=${deltaX},deltaY=${deltaY}): this._rear → ${this._rear}`);
			if (this._rear === this._front) {
				// Drop oldest
				this._front = (this._front + 1) % this._capacity;
			}
			this._memory[this._rear] = item;
		}

		item.score = this._computeScore(item, previousItem);
	}

	/**
	 * A score between 0 and 1 for `item`.
	 *  - a score towards 0 indicates that the source appears to be a physical mouse wheel
	 *  - a score towards 1 indicates that the source appears to be a touchpad or magic mouse, etc.
	 */
	private _computeScore(item: MouseWheelClassifierItem, previousItem: MouseWheelClassifierItem | null): number {

		if (Math.abs(item.deltaX) > 0 && Math.abs(item.deltaY) > 0) {
			consoleObservableLogger.debug(`>>> Entering _computeScore(item=${item},previousItem=${previousItem})`);
			// both axes exercised => definitely not a physical mouse wheel
			return 1;
		}

		let score: number = 0.5;

		if (!this._isAlmostInt(item.deltaX) || !this._isAlmostInt(item.deltaY)) {
			// non-integer deltas => indicator that this is not a physical mouse wheel
			score += 0.25;
		}

		// Non-accelerating scroll => indicator that this is a physical mouse wheel
		// These can be identified by seeing whether they are the module of one another.
		if (previousItem) {
			const absDeltaX = Math.abs(item.deltaX);
			consoleObservableLogger.debug(`_computeScore(item=${item},previousItem=${previousItem}): absDeltaX → ${absDeltaX}`);
			const absDeltaY = Math.abs(item.deltaY);
			consoleObservableLogger.debug(`_computeScore(item=${item},previousItem=${previousItem}): absDeltaY → ${absDeltaY}`);

			const absPreviousDeltaX = Math.abs(previousItem.deltaX);
			consoleObservableLogger.debug(`_computeScore(item=${item},previousItem=${previousItem}): absPreviousDeltaX → ${absPreviousDeltaX}`);
			const absPreviousDeltaY = Math.abs(previousItem.deltaY);
			consoleObservableLogger.debug(`_computeScore(item=${item},previousItem=${previousItem}): absPreviousDeltaY → ${absPreviousDeltaY}`);

			// Min 1 to avoid division by zero, module 1 will still be 0.
			const minDeltaX = Math.max(Math.min(absDeltaX, absPreviousDeltaX), 1);
			const minDeltaY = Math.max(Math.min(absDeltaY, absPreviousDeltaY), 1);

			const maxDeltaX = Math.max(absDeltaX, absPreviousDeltaX);
			consoleObservableLogger.debug(`_computeScore(item=${item},previousItem=${previousItem}): maxDeltaX → ${maxDeltaX}`);
			const maxDeltaY = Math.max(absDeltaY, absPreviousDeltaY);
			consoleObservableLogger.debug(`_computeScore(item=${item},previousItem=${previousItem}): maxDeltaY → ${maxDeltaY}`);

			const isSameModulo = (maxDeltaX % minDeltaX === 0 && maxDeltaY % minDeltaY === 0);
			if (isSameModulo) {
				score -= 0.5;
			}
		}

		return Math.min(Math.max(score, 0), 1);
	}

	private _isAlmostInt(value: number): boolean {
		consoleObservableLogger.debug(`>>> Entering _isAlmostInt(value=${value})`);
		const epsilon = Number.EPSILON * 100; // Use a small tolerance factor for floating-point errors
		const delta = Math.abs(Math.round(value) - value);
		consoleObservableLogger.debug(`_isAlmostInt(value=${value}): delta → ${delta}`);
		consoleObservableLogger.debug(`<<< Exiting _isAlmostInt(value=${value})`);
		return (delta < 0.01 + epsilon);
	}
}

export abstract class AbstractScrollableElement extends Widget {

	private readonly _options: ScrollableElementResolvedOptions;
	protected readonly _scrollable: Scrollable;
	private readonly _verticalScrollbar: VerticalScrollbar;
	private readonly _horizontalScrollbar: HorizontalScrollbar;
	private readonly _domNode: HTMLElement;

	private readonly _leftShadowDomNode: FastDomNode<HTMLElement> | null;
	private readonly _topShadowDomNode: FastDomNode<HTMLElement> | null;
	private readonly _topLeftShadowDomNode: FastDomNode<HTMLElement> | null;

	private readonly _listenOnDomNode: HTMLElement;

	private _mouseWheelToDispose: IDisposable[];

	private _isDragging: boolean;
	private _mouseIsOver: boolean;

	private readonly _hideTimeout: TimeoutTimer;
	private _shouldRender: boolean;

	private _revealOnScroll: boolean;

	private _inertialTimeout: TimeoutTimer | null = null;
	private _inertialSpeed: { X: number; Y: number } = { X: 0, Y: 0 };

	private readonly _onScroll = this._register(new Emitter<ScrollEvent>());
	public get onScroll(): Event<ScrollEvent> { return this._onScroll.event; }

	private readonly _onWillScroll = this._register(new Emitter<ScrollEvent>());
	public get onWillScroll(): Event<ScrollEvent> { return this._onWillScroll.event; }

	public get options(): Readonly<ScrollableElementResolvedOptions> {
		return this._options;
	}

	protected constructor(element: HTMLElement, options: ScrollableElementCreationOptions, scrollable: Scrollable) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(element=${element},options=${options},scrollable=${scrollable})`);
		element.style.overflow = 'hidden';
		this._options = resolveOptions(options);
		this._scrollable = scrollable;

		this._register(this._scrollable.onScroll((e) => {
			consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._scrollable → ${this._scrollable}`);
			this._onWillScroll.fire(e);
			this._onDidScroll(e);
			this._onScroll.fire(e);
		}));

		const scrollbarHost: ScrollbarHost = {
			onMouseWheel: (mouseWheelEvent: StandardWheelEvent) => this._onMouseWheel(mouseWheelEvent),
			onDragStart: () => this._onDragStart(),
			onDragEnd: () => this._onDragEnd(),
		};
		this._verticalScrollbar = this._register(new VerticalScrollbar(this._scrollable, this._options, scrollbarHost));
		this._horizontalScrollbar = this._register(new HorizontalScrollbar(this._scrollable, this._options, scrollbarHost));

		this._domNode = document.createElement('div');
		this._domNode.className = 'monaco-scrollable-element ' + this._options.className;
		this._domNode.setAttribute('role', 'presentation');
		this._domNode.style.position = 'relative';
		this._domNode.style.overflow = 'hidden';
		this._domNode.appendChild(element);
		this._domNode.appendChild(this._horizontalScrollbar.domNode.domNode);
		this._domNode.appendChild(this._verticalScrollbar.domNode.domNode);

		if (this._options.useShadows) {
			this._leftShadowDomNode = createFastDomNode(document.createElement('div'));
			this._leftShadowDomNode.setClassName('shadow');
			this._domNode.appendChild(this._leftShadowDomNode.domNode);

			this._topShadowDomNode = createFastDomNode(document.createElement('div'));
			this._topShadowDomNode.setClassName('shadow');
			this._domNode.appendChild(this._topShadowDomNode.domNode);

			this._topLeftShadowDomNode = createFastDomNode(document.createElement('div'));
			this._topLeftShadowDomNode.setClassName('shadow');
			this._domNode.appendChild(this._topLeftShadowDomNode.domNode);
		} else {
			this._leftShadowDomNode = null;
			this._topShadowDomNode = null;
			consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._leftShadowDomNode → ${this._leftShadowDomNode}`);
			this._topLeftShadowDomNode = null;
		}

		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._topShadowDomNode → ${this._topShadowDomNode}`);
		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._topLeftShadowDomNode → ${this._topLeftShadowDomNode}`);
		this._listenOnDomNode = this._options.listenOnDomNode || this._domNode;

		this._mouseWheelToDispose = [];
		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._listenOnDomNode → ${this._listenOnDomNode}`);
		this._setListeningToMouseWheel(this._options.handleMouseWheel);

		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._mouseWheelToDispose → ${this._mouseWheelToDispose}`);
		this.onmouseover(this._listenOnDomNode, (e) => this._onMouseOver(e));
		this.onmouseleave(this._listenOnDomNode, (e) => this._onMouseLeave(e));

		this._hideTimeout = this._register(new TimeoutTimer());
		this._isDragging = false;
		this._mouseIsOver = false;

		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._isDragging → ${this._isDragging}`);
		this._shouldRender = true;

		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._mouseIsOver → ${this._mouseIsOver}`);
		this._revealOnScroll = true;

		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._shouldRender → ${this._shouldRender}`);
		// Subscribe to global default size changes, but only for axes whose size
		// was NOT explicitly provided. Elements with explicit sizes (editor,
		// menus, peek, chat input, etc.) use a fixed size and must not be updated.
		const hSizeExplicit = typeof options.horizontalScrollbarSize !== 'undefined';
		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): hSizeExplicit → ${hSizeExplicit}`);
		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): this._revealOnScroll → ${this._revealOnScroll}`);
		const vSizeExplicit = typeof options.verticalScrollbarSize !== 'undefined';
		consoleObservableLogger.debug(`constructor(element=${element},options=${options},scrollable=${scrollable}): vSizeExplicit → ${vSizeExplicit}`);
		if (!hSizeExplicit || !vSizeExplicit) {
			this._register(onDidChangeDefaultScrollbarSize(newSize => {
				consoleObservableLogger.debug(`<<< Exiting constructor(element=${element},options=${options},scrollable=${scrollable})`);
				this.updateOptions({
					...(!hSizeExplicit ? { horizontalScrollbarSize: newSize } : {}),
					...(!vSizeExplicit ? { verticalScrollbarSize: newSize } : {}),
				});
			}));
		}
	}

	public override dispose(): void {
		this._mouseWheelToDispose = dispose(this._mouseWheelToDispose);
		if (this._inertialTimeout) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this._inertialTimeout.dispose();
			this._inertialTimeout = null;
		}
		super.dispose();
	}

	/**
	 * Get the generated 'scrollable' dom node
	 */
	public getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode;
	}

	public getOverviewRulerLayoutInfo(): IOverviewRulerLayoutInfo {
		consoleObservableLogger.debug('>>> Entering getOverviewRulerLayoutInfo()');
		consoleObservableLogger.debug('<<< Exiting getOverviewRulerLayoutInfo()');
		return {
			parent: this._domNode,
			insertBefore: this._verticalScrollbar.domNode.domNode,
		};
	}

	/**
	 * Delegate a pointer down event to the vertical scrollbar.
	 * This is to help with clicking somewhere else and having the scrollbar react.
	 */
	public delegateVerticalScrollbarPointerDown(browserEvent: PointerEvent): void {
		consoleObservableLogger.debug(`>>> Entering delegateVerticalScrollbarPointerDown(browserEvent=${browserEvent})`);
		this._verticalScrollbar.delegatePointerDown(browserEvent);
		consoleObservableLogger.debug(`<<< Exiting delegateVerticalScrollbarPointerDown(browserEvent=${browserEvent})`);
	}

	public getScrollDimensions(): IScrollDimensions {
		consoleObservableLogger.debug('>>> Entering getScrollDimensions()');
		consoleObservableLogger.debug('<<< Exiting getScrollDimensions()');
		return this._scrollable.getScrollDimensions();
	}

	public setScrollDimensions(dimensions: INewScrollDimensions): void {
		consoleObservableLogger.debug(`>>> Entering setScrollDimensions(dimensions=${dimensions})`);
		this._scrollable.setScrollDimensions(dimensions, false);
		consoleObservableLogger.debug(`<<< Exiting setScrollDimensions(dimensions=${dimensions})`);
	}

	/**
	 * Update the class name of the scrollable element.
	 */
	public updateClassName(newClassName: string): void {
		this._options.className = newClassName;
		// Defaults are different on Macs
		if (platform.isMacintosh) {
			this._options.className += ' mac';
		}
		this._domNode.className = 'monaco-scrollable-element ' + this._options.className;
	}

	/**
	 * Update configuration options for the scrollbar.
	 */
	public updateOptions(newOptions: ScrollableElementChangeOptions): void {
		if (typeof newOptions.handleMouseWheel !== 'undefined') {
			consoleObservableLogger.debug(`>>> Entering updateOptions(newOptions=${newOptions})`);
			this._options.handleMouseWheel = newOptions.handleMouseWheel;
			consoleObservableLogger.debug(`<<< Exiting updateOptions(newOptions=${newOptions})`);
			this._setListeningToMouseWheel(this._options.handleMouseWheel);
		}
		if (typeof newOptions.mouseWheelScrollSensitivity !== 'undefined') {
			this._options.mouseWheelScrollSensitivity = newOptions.mouseWheelScrollSensitivity;
		}
		if (typeof newOptions.fastScrollSensitivity !== 'undefined') {
			this._options.fastScrollSensitivity = newOptions.fastScrollSensitivity;
		}
		if (typeof newOptions.scrollPredominantAxis !== 'undefined') {
			this._options.scrollPredominantAxis = newOptions.scrollPredominantAxis;
		}
		if (typeof newOptions.horizontal !== 'undefined') {
			this._options.horizontal = newOptions.horizontal;
		}
		if (typeof newOptions.vertical !== 'undefined') {
			this._options.vertical = newOptions.vertical;
		}
		if (typeof newOptions.horizontalScrollbarSize !== 'undefined') {
			this._options.horizontalScrollbarSize = newOptions.horizontalScrollbarSize;
		}
		if (typeof newOptions.verticalScrollbarSize !== 'undefined') {
			this._options.verticalScrollbarSize = newOptions.verticalScrollbarSize;
		}
		if (typeof newOptions.scrollByPage !== 'undefined') {
			this._options.scrollByPage = newOptions.scrollByPage;
		}
		this._horizontalScrollbar.updateOptions(this._options);
		this._verticalScrollbar.updateOptions(this._options);

		if (!this._options.lazyRender) {
			this._render();
		}
	}

	public setRevealOnScroll(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering setRevealOnScroll(value=${value})`);
		consoleObservableLogger.debug(`setRevealOnScroll(value=${value}): this._revealOnScroll → ${this._revealOnScroll}`);
		this._revealOnScroll = value;
	}

	public delegateScrollFromMouseWheelEvent(browserEvent: IMouseWheelEvent) {
		consoleObservableLogger.debug(`>>> Entering delegateScrollFromMouseWheelEvent(browserEvent=${browserEvent})`);
		this._onMouseWheel(new StandardWheelEvent(browserEvent));
		consoleObservableLogger.debug(`<<< Exiting delegateScrollFromMouseWheelEvent(browserEvent=${browserEvent})`);
	}

	private async _periodicSync(): Promise<void> {
		let scheduleAgain = false;
		consoleObservableLogger.debug(`_periodicSync(): scheduleAgain → ${scheduleAgain}`);

		if (this._inertialSpeed.X !== 0 || this._inertialSpeed.Y !== 0) {
			consoleObservableLogger.debug('>>> Entering _periodicSync()');
			this._scrollable.setScrollPositionNow({
				scrollTop: this._scrollable.getCurrentScrollPosition().scrollTop - this._inertialSpeed.Y * 100,
				scrollLeft: this._scrollable.getCurrentScrollPosition().scrollLeft - this._inertialSpeed.X * 100
			});
			this._inertialSpeed.X *= 0.9;
			this._inertialSpeed.Y *= 0.9;
			if (Math.abs(this._inertialSpeed.X) < 0.01) {
				this._inertialSpeed.X = 0;
			}
			if (Math.abs(this._inertialSpeed.Y) < 0.01) {
				this._inertialSpeed.Y = 0;
			}

			scheduleAgain = (this._inertialSpeed.X !== 0 || this._inertialSpeed.Y !== 0);
		}

		if (scheduleAgain) {
			if (!this._inertialTimeout) {
				this._inertialTimeout = new TimeoutTimer();
			}
			this._inertialTimeout.cancelAndSet(() => this._periodicSync(), 1000 / 60);
		} else {
			this._inertialTimeout?.dispose();
			this._inertialTimeout = null;
			consoleObservableLogger.debug(`_periodicSync(): this._inertialTimeout → ${this._inertialTimeout}`);
		}
	}

	// -------------------- mouse wheel scrolling --------------------

	private _setListeningToMouseWheel(shouldListen: boolean): void {
		const isListening = (this._mouseWheelToDispose.length > 0);
		consoleObservableLogger.debug(`_setListeningToMouseWheel(shouldListen=${shouldListen}): isListening → ${isListening}`);

		if (isListening === shouldListen) {
			consoleObservableLogger.debug(`>>> Entering _setListeningToMouseWheel(shouldListen=${shouldListen})`);
			// No change
			consoleObservableLogger.debug(`<<< Exiting _setListeningToMouseWheel(shouldListen=${shouldListen})`);
			return;
		}

		// Stop listening (if necessary)
		this._mouseWheelToDispose = dispose(this._mouseWheelToDispose);

		// Start listening (if necessary)
		if (shouldListen) {
			const onMouseWheel = (browserEvent: IMouseWheelEvent) => {
				consoleObservableLogger.debug(`>>> Entering onMouseWheel(browserEvent=${browserEvent})`);
				this._onMouseWheel(new StandardWheelEvent(browserEvent));
				consoleObservableLogger.debug(`<<< Exiting onMouseWheel(browserEvent=${browserEvent})`);
			};

			this._mouseWheelToDispose.push(dom.addDisposableListener(this._listenOnDomNode, dom.EventType.MOUSE_WHEEL, onMouseWheel, { passive: false }));
		}
	}

	private _onMouseWheel(e: StandardWheelEvent): void {
		if (e.browserEvent?.defaultPrevented) {
			consoleObservableLogger.debug(`>>> Entering _onMouseWheel(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _onMouseWheel(e=${e})`);
			return;
		}

		const classifier = MouseWheelClassifier.INSTANCE;
		if (SCROLL_WHEEL_SMOOTH_SCROLL_ENABLED) {
			classifier.acceptStandardWheelEvent(e);
		}

		// useful for creating unit tests:
		// console.log(`${Date.now()}, ${e.deltaY}, ${e.deltaX}`);

		let didScroll = false;

		if (e.deltaY || e.deltaX) {
			let deltaY = e.deltaY * this._options.mouseWheelScrollSensitivity;
			let deltaX = e.deltaX * this._options.mouseWheelScrollSensitivity;

			if (this._options.scrollPredominantAxis) {
				if (this._options.scrollYToX && deltaX + deltaY === 0) {
					// when configured to map Y to X and we both see
					// no dominant axis and X and Y are competing with
					// identical values into opposite directions, we
					// ignore the delta as we cannot make a decision then
					deltaX = deltaY = 0;
				} else if (Math.abs(deltaY) >= Math.abs(deltaX)) {
					deltaX = 0;
				} else {
					deltaY = 0;
				}
			}

			if (this._options.flipAxes) {
				[deltaY, deltaX] = [deltaX, deltaY];
			}

			// Convert vertical scrolling to horizontal if shift is held, this
			// is handled at a higher level on Mac
			const shiftConvert = !platform.isMacintosh && e.browserEvent && e.browserEvent.shiftKey;
			if ((this._options.scrollYToX || shiftConvert) && !deltaX) {
				deltaX = deltaY;
				deltaY = 0;
			}

			if (e.browserEvent && e.browserEvent.altKey) {
				// fastScrolling
				deltaX = deltaX * this._options.fastScrollSensitivity;
				deltaY = deltaY * this._options.fastScrollSensitivity;
			}

			const futureScrollPosition = this._scrollable.getFutureScrollPosition();

			let desiredScrollPosition: INewScrollPosition = {};
			if (deltaY) {
				const deltaScrollTop = SCROLL_WHEEL_SENSITIVITY * deltaY;
				// Here we convert values such as -0.3 to -1 or 0.3 to 1, otherwise low speed scrolling will never scroll
				const desiredScrollTop = futureScrollPosition.scrollTop - (deltaScrollTop < 0 ? Math.floor(deltaScrollTop) : Math.ceil(deltaScrollTop));
				this._verticalScrollbar.writeScrollPosition(desiredScrollPosition, desiredScrollTop);
			}
			if (deltaX) {
				const deltaScrollLeft = SCROLL_WHEEL_SENSITIVITY * deltaX;
				// Here we convert values such as -0.3 to -1 or 0.3 to 1, otherwise low speed scrolling will never scroll
				const desiredScrollLeft = futureScrollPosition.scrollLeft - (deltaScrollLeft < 0 ? Math.floor(deltaScrollLeft) : Math.ceil(deltaScrollLeft));
				this._horizontalScrollbar.writeScrollPosition(desiredScrollPosition, desiredScrollLeft);
			}

			// Check that we are scrolling towards a location which is valid
			desiredScrollPosition = this._scrollable.validateScrollPosition(desiredScrollPosition);

			if (this._options.inertialScroll && (deltaX || deltaY) && !classifier.isPhysicalMouseWheel()) {
				let startPeriodic = false;
				// Only start periodic if it's not running
				if (this._inertialSpeed.X === 0 && this._inertialSpeed.Y === 0) {
					startPeriodic = true;
				}
				this._inertialSpeed.Y = (deltaY < 0 ? -1 : 1) * (Math.abs(deltaY) ** 1.02);
				this._inertialSpeed.X = (deltaX < 0 ? -1 : 1) * (Math.abs(deltaX) ** 1.02);
				if (startPeriodic) {
					this._periodicSync();
				}
			}

			if (futureScrollPosition.scrollLeft !== desiredScrollPosition.scrollLeft || futureScrollPosition.scrollTop !== desiredScrollPosition.scrollTop) {

				const canPerformSmoothScroll = (
					SCROLL_WHEEL_SMOOTH_SCROLL_ENABLED
					&& this._options.mouseWheelSmoothScroll
					&& classifier.isPhysicalMouseWheel()
				);

				if (canPerformSmoothScroll) {
					this._scrollable.setScrollPositionSmooth(desiredScrollPosition);
				} else {
					this._scrollable.setScrollPositionNow(desiredScrollPosition);
				}

				didScroll = true;
			}
		}

		let consumeMouseWheel = didScroll;
		if (!consumeMouseWheel && this._options.alwaysConsumeMouseWheel) {
			consumeMouseWheel = true;
		}
		if (!consumeMouseWheel && this._options.consumeMouseWheelIfScrollbarIsNeeded && (this._verticalScrollbar.isNeeded() || this._horizontalScrollbar.isNeeded())) {
			consumeMouseWheel = true;
		}

		if (consumeMouseWheel) {
			e.preventDefault();
			e.stopPropagation();
		}
	}

	private _onDidScroll(e: ScrollEvent): void {
		this._shouldRender = this._horizontalScrollbar.onDidScroll(e) || this._shouldRender;
		this._shouldRender = this._verticalScrollbar.onDidScroll(e) || this._shouldRender;

		if (this._options.useShadows) {
			consoleObservableLogger.debug(`>>> Entering _onDidScroll(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _onDidScroll(e=${e})`);
			this._shouldRender = true;
		}

		consoleObservableLogger.debug(`_onDidScroll(e=${e}): this._shouldRender → ${this._shouldRender}`);
		if (this._revealOnScroll) {
			this._reveal();
		}

		if (!this._options.lazyRender) {
			this._render();
		}
	}

	/**
	 * Render / mutate the DOM now.
	 * Should be used together with the ctor option `lazyRender`.
	 */
	public renderNow(): void {
		if (!this._options.lazyRender) {
			consoleObservableLogger.debug('>>> Entering renderNow()');
			consoleObservableLogger.debug('<<< Exiting renderNow()');
			throw new Error('Please use `lazyRender` together with `renderNow`!');
		}

		this._render();
	}

	private _render(): void {
		if (!this._shouldRender) {
			consoleObservableLogger.debug('>>> Entering _render()');
			consoleObservableLogger.debug('<<< Exiting _render()');
			return;
		}

		this._shouldRender = false;

		consoleObservableLogger.debug(`_render(): this._shouldRender → ${this._shouldRender}`);
		this._horizontalScrollbar.render();
		this._verticalScrollbar.render();

		if (this._options.useShadows) {
			const scrollState = this._scrollable.getCurrentScrollPosition();
			consoleObservableLogger.debug(`_render(): scrollState → ${scrollState}`);
			const enableTop = scrollState.scrollTop > 0;
			const enableLeft = scrollState.scrollLeft > 0;

			const leftClassName = (enableLeft ? ' left' : '');
			const topClassName = (enableTop ? ' top' : '');
			const topLeftClassName = (enableLeft || enableTop ? ' top-left-corner' : '');
			this._leftShadowDomNode!.setClassName(`shadow${leftClassName}`);
			this._topShadowDomNode!.setClassName(`shadow${topClassName}`);
			this._topLeftShadowDomNode!.setClassName(`shadow${topLeftClassName}${topClassName}${leftClassName}`);
		}
	}

	// -------------------- fade in / fade out --------------------

	private _onDragStart(): void {
		consoleObservableLogger.debug('>>> Entering _onDragStart()');
		this._isDragging = true;
		this._reveal();
		consoleObservableLogger.debug(`_onDragStart(): this._isDragging → ${this._isDragging}`);
	}

	private _onDragEnd(): void {
		consoleObservableLogger.debug('>>> Entering _onDragEnd()');
		this._isDragging = false;
		this._hide();
		consoleObservableLogger.debug(`_onDragEnd(): this._isDragging → ${this._isDragging}`);
	}

	private _onMouseLeave(e: IMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering _onMouseLeave(e=${e})`);
		this._mouseIsOver = false;
		this._hide();
		consoleObservableLogger.debug(`_onMouseLeave(e=${e}): this._mouseIsOver → ${this._mouseIsOver}`);
	}

	private _onMouseOver(e: IMouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering _onMouseOver(e=${e})`);
		this._mouseIsOver = true;
		this._reveal();
		consoleObservableLogger.debug(`_onMouseOver(e=${e}): this._mouseIsOver → ${this._mouseIsOver}`);
	}

	private _reveal(): void {
		consoleObservableLogger.debug('>>> Entering _reveal()');
		this._verticalScrollbar.beginReveal();
		this._horizontalScrollbar.beginReveal();
		this._scheduleHide();
		consoleObservableLogger.debug('<<< Exiting _reveal()');
	}

	private _hide(): void {
		if (!this._mouseIsOver && !this._isDragging) {
			consoleObservableLogger.debug('>>> Entering _hide()');
			this._verticalScrollbar.beginHide();
			this._horizontalScrollbar.beginHide();
			consoleObservableLogger.debug('<<< Exiting _hide()');
		}
	}

	private _scheduleHide(): void {
		if (!this._mouseIsOver && !this._isDragging) {
			consoleObservableLogger.debug('>>> Entering _scheduleHide()');
			this._hideTimeout.cancelAndSet(() => this._hide(), HIDE_TIMEOUT);
			consoleObservableLogger.debug('<<< Exiting _scheduleHide()');
		}
	}
}

export class ScrollableElement extends AbstractScrollableElement {

	constructor(element: HTMLElement, options: ScrollableElementCreationOptions) {
		consoleObservableLogger.debug(`>>> Entering constructor(element=${element},options=${options})`);
		options = options || {};
		options.mouseWheelSmoothScroll = false;
		const scrollable = new Scrollable({
			forceIntegerValues: true,
			smoothScrollDuration: 0,
			scheduleAtNextAnimationFrame: (callback) => dom.scheduleAtNextAnimationFrame(dom.getWindow(element), callback)
		});
		super(element, options, scrollable);
		this._register(scrollable);
		consoleObservableLogger.debug(`<<< Exiting constructor(element=${element},options=${options})`);
	}

	public setScrollPosition(update: INewScrollPosition): void {
		consoleObservableLogger.debug(`>>> Entering setScrollPosition(update=${update})`);
		this._scrollable.setScrollPositionNow(update);
		consoleObservableLogger.debug(`<<< Exiting setScrollPosition(update=${update})`);
	}

	public getScrollPosition(): IScrollPosition {
		consoleObservableLogger.debug('>>> Entering getScrollPosition()');
		consoleObservableLogger.debug('<<< Exiting getScrollPosition()');
		return this._scrollable.getCurrentScrollPosition();
	}
}

export class SmoothScrollableElement extends AbstractScrollableElement {

	constructor(element: HTMLElement, options: ScrollableElementCreationOptions, scrollable: Scrollable) {
		super(element, options, scrollable);
	}

	public setScrollPosition(update: INewScrollPosition & { reuseAnimation?: boolean }): void {
		if (update.reuseAnimation) {
			this._scrollable.setScrollPositionSmooth(update, update.reuseAnimation);
		} else {
			this._scrollable.setScrollPositionNow(update);
		}
	}

	public getScrollPosition(): IScrollPosition {
		return this._scrollable.getCurrentScrollPosition();
	}

}

export class DomScrollableElement extends AbstractScrollableElement {

	private _element: HTMLElement;

	constructor(element: HTMLElement, options: ScrollableElementCreationOptions) {
		options = options || {};
		options.mouseWheelSmoothScroll = false;
		const scrollable = new Scrollable({
			forceIntegerValues: false, // See https://github.com/microsoft/vscode/issues/139877
			smoothScrollDuration: 0,
			scheduleAtNextAnimationFrame: (callback) => dom.scheduleAtNextAnimationFrame(dom.getWindow(element), callback)
		});
		super(element, options, scrollable);
		this._register(scrollable);
		this._element = element;
		this._register(this.onScroll((e) => {
			consoleObservableLogger.debug(`constructor(element=${element},options=${options}): this._element → ${this._element}`);
			if (e.scrollTopChanged) {
				this._element.scrollTop = e.scrollTop;
			}
			if (e.scrollLeftChanged) {
				this._element.scrollLeft = e.scrollLeft;
			}
		}));
		this.scanDomNode();
	}

	public setScrollPosition(update: INewScrollPosition): void {
		this._scrollable.setScrollPositionNow(update);
	}

	public getScrollPosition(): IScrollPosition {
		return this._scrollable.getCurrentScrollPosition();
	}

	public scanDomNode(): void {
		consoleObservableLogger.debug('>>> Entering scanDomNode()');
		// width, scrollLeft, scrollWidth, height, scrollTop, scrollHeight
		this.setScrollDimensions({
			width: this._element.clientWidth,
			scrollWidth: this._element.scrollWidth,
			height: this._element.clientHeight,
			scrollHeight: this._element.scrollHeight
		});
		this.setScrollPosition({
			scrollLeft: this._element.scrollLeft,
			scrollTop: this._element.scrollTop,
		});
		consoleObservableLogger.debug('<<< Exiting scanDomNode()');
	}
}

function resolveOptions(opts: ScrollableElementCreationOptions): ScrollableElementResolvedOptions {
	const result: ScrollableElementResolvedOptions = {
		lazyRender: (typeof opts.lazyRender !== 'undefined' ? opts.lazyRender : false),
		className: (typeof opts.className !== 'undefined' ? opts.className : ''),
		useShadows: (typeof opts.useShadows !== 'undefined' ? opts.useShadows : true),
		handleMouseWheel: (typeof opts.handleMouseWheel !== 'undefined' ? opts.handleMouseWheel : true),
		flipAxes: (typeof opts.flipAxes !== 'undefined' ? opts.flipAxes : false),
		consumeMouseWheelIfScrollbarIsNeeded: (typeof opts.consumeMouseWheelIfScrollbarIsNeeded !== 'undefined' ? opts.consumeMouseWheelIfScrollbarIsNeeded : false),
		alwaysConsumeMouseWheel: (typeof opts.alwaysConsumeMouseWheel !== 'undefined' ? opts.alwaysConsumeMouseWheel : false),
		scrollYToX: (typeof opts.scrollYToX !== 'undefined' ? opts.scrollYToX : false),
		mouseWheelScrollSensitivity: (typeof opts.mouseWheelScrollSensitivity !== 'undefined' ? opts.mouseWheelScrollSensitivity : 1),
		fastScrollSensitivity: (typeof opts.fastScrollSensitivity !== 'undefined' ? opts.fastScrollSensitivity : 5),
		scrollPredominantAxis: (typeof opts.scrollPredominantAxis !== 'undefined' ? opts.scrollPredominantAxis : true),
		mouseWheelSmoothScroll: (typeof opts.mouseWheelSmoothScroll !== 'undefined' ? opts.mouseWheelSmoothScroll : true),
		inertialScroll: (typeof opts.inertialScroll !== 'undefined' ? opts.inertialScroll : false),
		arrowSize: (typeof opts.arrowSize !== 'undefined' ? opts.arrowSize : 11),

		listenOnDomNode: (typeof opts.listenOnDomNode !== 'undefined' ? opts.listenOnDomNode : null),

		horizontal: (typeof opts.horizontal !== 'undefined' ? opts.horizontal : ScrollbarVisibility.Auto),
		horizontalScrollbarSize: (typeof opts.horizontalScrollbarSize !== 'undefined' ? opts.horizontalScrollbarSize : globalDefaultScrollbarSize),
		horizontalSliderSize: (typeof opts.horizontalSliderSize !== 'undefined' ? opts.horizontalSliderSize : 0),
		horizontalHasArrows: (typeof opts.horizontalHasArrows !== 'undefined' ? opts.horizontalHasArrows : false),

		vertical: (typeof opts.vertical !== 'undefined' ? opts.vertical : ScrollbarVisibility.Auto),
		verticalScrollbarSize: (typeof opts.verticalScrollbarSize !== 'undefined' ? opts.verticalScrollbarSize : globalDefaultScrollbarSize),
		verticalHasArrows: (typeof opts.verticalHasArrows !== 'undefined' ? opts.verticalHasArrows : false),
		verticalSliderSize: (typeof opts.verticalSliderSize !== 'undefined' ? opts.verticalSliderSize : 0),

		scrollByPage: (typeof opts.scrollByPage !== 'undefined' ? opts.scrollByPage : false)
	};

	result.horizontalSliderSize = (typeof opts.horizontalSliderSize !== 'undefined' ? opts.horizontalSliderSize : result.horizontalScrollbarSize);
	result.verticalSliderSize = (typeof opts.verticalSliderSize !== 'undefined' ? opts.verticalSliderSize : result.verticalScrollbarSize);

	// Defaults are different on Macs
	if (platform.isMacintosh) {
		consoleObservableLogger.debug(`>>> Entering resolveOptions(opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting resolveOptions(opts=${opts})`);
		result.className += ' mac';
	}

	return result;
}
