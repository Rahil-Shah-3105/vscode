consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { IDimension } from '../../common/core/2d/dimension.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { getWindow, scheduleAtNextAnimationFrame } from '../../../base/browser/dom.js';

export class ElementSizeObserver extends Disposable {

	private _onDidChange = this._register(new Emitter<void>());
	public readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly _referenceDomElement: HTMLElement | null;
	private _width: number;
	private _height: number;
	private _resizeObserver: ResizeObserver | null;

	constructor(referenceDomElement: HTMLElement | null, dimension: IDimension | undefined) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(referenceDomElement=${referenceDomElement},dimension=${dimension})`);
		this._referenceDomElement = referenceDomElement;
		this._width = -1;
		consoleObservableLogger.debug(`constructor(referenceDomElement=${referenceDomElement},dimension=${dimension}): this._referenceDomElement → ${this._referenceDomElement}`);
		this._height = -1;
		this._resizeObserver = null;
		consoleObservableLogger.debug(`constructor(referenceDomElement=${referenceDomElement},dimension=${dimension}): this._width → ${this._width}`);
		consoleObservableLogger.debug(`constructor(referenceDomElement=${referenceDomElement},dimension=${dimension}): this._height → ${this._height}`);
		this.measureReferenceDomElement(false, dimension);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.stopObserving();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public getWidth(): number {
		consoleObservableLogger.debug('>>> Entering getWidth()');
		consoleObservableLogger.debug('<<< Exiting getWidth()');
		return this._width;
	}

	public getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return this._height;
	}

	public startObserving(): void {
		if (!this._resizeObserver && this._referenceDomElement) {
			consoleObservableLogger.debug('>>> Entering startObserving()');
			// We want to react to the resize observer only once per animation frame
			// The first time the resize observer fires, we will react to it immediately.
			// Otherwise we will postpone to the next animation frame.
			// We'll use `observeContentRect` to store the content rect we received.

			let observedDimension: IDimension | null = null;
			const observeNow = () => {
				consoleObservableLogger.debug('>>> Entering observeNow()');
				if (observedDimension) {
					this.observe({ width: observedDimension.width, height: observedDimension.height });
				} else {
					this.observe();
					consoleObservableLogger.debug('<<< Exiting observeNow()');
				}
			};

			let shouldObserve = false;
			consoleObservableLogger.debug(`startObserving(): shouldObserve → ${shouldObserve}`);
			let alreadyObservedThisAnimationFrame = false;
			consoleObservableLogger.debug(`startObserving(): alreadyObservedThisAnimationFrame → ${alreadyObservedThisAnimationFrame}`);

			const update = () => {
				consoleObservableLogger.debug('>>> Entering update()');
				if (shouldObserve && !alreadyObservedThisAnimationFrame) {
					try {
						shouldObserve = false;
						alreadyObservedThisAnimationFrame = true;
						observeNow();
					} finally {
						scheduleAtNextAnimationFrame(getWindow(this._referenceDomElement), () => {
							alreadyObservedThisAnimationFrame = false;
							update();
						});
						consoleObservableLogger.debug('<<< Exiting update()');
					}
				}
			};

			this._resizeObserver = new ResizeObserver((entries) => {
				if (entries && entries[0] && entries[0].contentRect) {
					observedDimension = { width: entries[0].contentRect.width, height: entries[0].contentRect.height };
				} else {
					observedDimension = null;
				}
				shouldObserve = true;
				update();
			});
			this._resizeObserver.observe(this._referenceDomElement);
			consoleObservableLogger.debug('<<< Exiting startObserving()');
		}
	}

	public stopObserving(): void {
		if (this._resizeObserver) {
			consoleObservableLogger.debug('>>> Entering stopObserving()');
			this._resizeObserver.disconnect();
			this._resizeObserver = null;
			consoleObservableLogger.debug(`stopObserving(): this._resizeObserver → ${this._resizeObserver}`);
		}
	}

	public observe(dimension?: IDimension): void {
		consoleObservableLogger.debug(`>>> Entering observe(dimension=${dimension})`);
		this.measureReferenceDomElement(true, dimension);
		consoleObservableLogger.debug(`<<< Exiting observe(dimension=${dimension})`);
	}

	private measureReferenceDomElement(emitEvent: boolean, dimension?: IDimension): void {
		let observedWidth = 0;
		consoleObservableLogger.debug(`measureReferenceDomElement(emitEvent=${emitEvent},dimension=${dimension}): observedWidth → ${observedWidth}`);
		let observedHeight = 0;
		consoleObservableLogger.debug(`measureReferenceDomElement(emitEvent=${emitEvent},dimension=${dimension}): observedHeight → ${observedHeight}`);
		if (dimension) {
			consoleObservableLogger.debug(`>>> Entering measureReferenceDomElement(emitEvent=${emitEvent},dimension=${dimension})`);
			observedWidth = dimension.width;
			observedHeight = dimension.height;
		} else if (this._referenceDomElement) {
			observedWidth = this._referenceDomElement.clientWidth;
			observedHeight = this._referenceDomElement.clientHeight;
		}
		observedWidth = Math.max(5, observedWidth);
		observedHeight = Math.max(5, observedHeight);
		if (this._width !== observedWidth || this._height !== observedHeight) {
			this._width = observedWidth;
			this._height = observedHeight;
			consoleObservableLogger.debug(`measureReferenceDomElement(emitEvent=${emitEvent},dimension=${dimension}): this._width → ${this._width}`);
			if (emitEvent) {
				this._onDidChange.fire();
				consoleObservableLogger.debug(`measureReferenceDomElement(emitEvent=${emitEvent},dimension=${dimension}): this._height → ${this._height}`);
			}
		}
	}
}
