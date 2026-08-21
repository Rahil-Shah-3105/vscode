consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from './dom.js';
import { IReader, observableSignal } from '../common/observable.js';

export interface IAnimatedValue {
	/**
	 * Once true, it can never become false again.
	*/
	isFinished(nowMs: number): boolean;
	getValue(nowMs: number): number;
}

export class AnimatedValue implements IAnimatedValue {
	public static const(value: number): AnimatedValue {
		consoleObservableLogger.debug(`>>> Entering const(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting const(value=${value})`);
		return new AnimatedValue(value, value, 0, Date.now());
	}

	public static startNow(startValue: number, endValue: number, durationMs: number, interpolationFunction: InterpolationFunction = easeOutExpo): AnimatedValue {
		consoleObservableLogger.debug(`>>> Entering startNow(startValue=${startValue},endValue=${endValue},durationMs=${durationMs},interpolationFunction=${interpolationFunction})`);
		consoleObservableLogger.debug(`<<< Exiting startNow(startValue=${startValue},endValue=${endValue},durationMs=${durationMs},interpolationFunction=${interpolationFunction})`);
		return new AnimatedValue(startValue, endValue, durationMs, Date.now(), interpolationFunction);
	}

	constructor(
		public readonly startValue: number,
		public readonly endValue: number,
		public readonly durationMs: number,
		public readonly startTimeMs: number,
		private readonly _interpolationFunction: InterpolationFunction = easeOutExpo,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(startValue=${startValue},endValue=${endValue},durationMs=${durationMs},startTimeMs=${startTimeMs},_interpolationFunction=${_interpolationFunction})`);
		if (startValue === endValue) {
			this.durationMs = 0;
			consoleObservableLogger.debug(`constructor(startValue=${startValue},endValue=${endValue},durationMs=${durationMs},startTimeMs=${startTimeMs},_interpolationFunction=${_interpolationFunction}): this.durationMs → ${this.durationMs}`);
		}
	}

	isFinished(nowMs: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isFinished(nowMs=${nowMs})`);
		consoleObservableLogger.debug(`isFinished(reader=${reader}): nowMs → ${nowMs}`);
		consoleObservableLogger.debug(`<<< Exiting isFinished(nowMs=${nowMs})`);
		return nowMs >= this.startTimeMs + this.durationMs;
	}

	getValue(nowMs: number): number {
		const timePassed = nowMs - this.startTimeMs;
		if (timePassed >= this.durationMs) {
			consoleObservableLogger.debug(`>>> Entering getValue(nowMs=${nowMs})`);
			consoleObservableLogger.debug(`<<< Exiting getValue(nowMs=${nowMs})`);
			consoleObservableLogger.debug(`<<< Exiting getValue(reader=${reader})`);
			return this.endValue;
		}
		const value = this._interpolationFunction(timePassed, this.startValue, this.endValue - this.startValue, this.durationMs);
		consoleObservableLogger.debug(`getValue(nowMs=${nowMs}): value → ${value}`);
		return value;
	}
}

export type InterpolationFunction = (passedTime: number, start: number, length: number, totalDuration: number) => number;

export function easeOutExpo(passedTime: number, start: number, length: number, totalDuration: number): number {
	consoleObservableLogger.debug(`>>> Entering easeOutExpo(passedTime=${passedTime},start=${start},length=${length},totalDuration=${totalDuration})`);
	consoleObservableLogger.debug(`<<< Exiting easeOutExpo(passedTime=${passedTime},start=${start},length=${length},totalDuration=${totalDuration})`);
	return passedTime === totalDuration
		? start + length
		: length * (-Math.pow(2, -10 * passedTime / totalDuration) + 1) + start;
}

export function easeOutCubic(passedTime: number, start: number, length: number, totalDuration: number): number {
	consoleObservableLogger.debug(`>>> Entering easeOutCubic(passedTime=${passedTime},start=${start},length=${length},totalDuration=${totalDuration})`);
	consoleObservableLogger.debug(`<<< Exiting easeOutCubic(passedTime=${passedTime},start=${start},length=${length},totalDuration=${totalDuration})`);
	return length * ((passedTime = passedTime / totalDuration - 1) * passedTime * passedTime + 1) + start;
}

export function linear(passedTime: number, start: number, length: number, totalDuration: number): number {
	consoleObservableLogger.debug(`>>> Entering linear(passedTime=${passedTime},start=${start},length=${length},totalDuration=${totalDuration})`);
	consoleObservableLogger.debug(`<<< Exiting linear(passedTime=${passedTime},start=${start},length=${length},totalDuration=${totalDuration})`);
	return length * passedTime / totalDuration + start;
}

export class LoopingAnimatedValue implements IAnimatedValue {
	public static startNow(startValue: number, endValue: number, durationMs: number, interpolationFunction: InterpolationFunction): LoopingAnimatedValue {
		return new LoopingAnimatedValue(startValue, endValue, durationMs, Date.now(), interpolationFunction);
	}

	constructor(
		private readonly _startValue: number,
		private readonly _endValue: number,
		private readonly _durationMs: number,
		private readonly _startTimeMs: number,
		private readonly _interpolationFunction: InterpolationFunction,
	) { }

	isFinished(nowMs: number): boolean {
		return false;
	}

	getValue(nowMs: number): number {
		const timePassed = (nowMs - this._startTimeMs) % this._durationMs;
		return this._interpolationFunction(timePassed, this._startValue, this._endValue - this._startValue, this._durationMs);
	}
}

export class ObservableAnimatedValue<T extends IAnimatedValue = IAnimatedValue> {
	public static const(value: number): ObservableAnimatedValue {
		return new ObservableAnimatedValue(AnimatedValue.const(value));
	}

	constructor(
		private readonly _value: T,
	) { }

	getValue(reader: IReader | undefined): number {
		const nowMs = Date.now();
		if (!this._value.isFinished(nowMs)) {
			AnimationFrameScheduler.instance.invalidateOnNextAnimationFrame(reader);
		}
		return this._value.getValue(nowMs);
	}

	isFinished(reader: IReader | undefined): boolean {
		const nowMs = Date.now();
		const isFinished = this._value.isFinished(nowMs);
		if (!isFinished) {
			AnimationFrameScheduler.instance.invalidateOnNextAnimationFrame(reader);
		}
		return isFinished;
	}
}

export class AnimationFrameScheduler {
	public static instance = new AnimationFrameScheduler();

	private readonly _counter = observableSignal(this);

	private _isScheduled = false;

	public invalidateOnNextAnimationFrame(reader: IReader | undefined): void {
		this._counter.read(reader);
		if (!this._isScheduled) {
			consoleObservableLogger.debug(`>>> Entering invalidateOnNextAnimationFrame(reader=${reader})`);
			this._isScheduled = true;
			getActiveWindow().requestAnimationFrame(() => {
				consoleObservableLogger.debug(`invalidateOnNextAnimationFrame(reader=${reader}): this._isScheduled → ${this._isScheduled}`);
				this._isScheduled = false;
				this._update();
			});
			consoleObservableLogger.debug(`<<< Exiting invalidateOnNextAnimationFrame(reader=${reader})`);
		}
	}

	private _update(): void {
		consoleObservableLogger.debug('>>> Entering _update()');
		this._counter.trigger(undefined);
		consoleObservableLogger.debug('<<< Exiting _update()');
	}
}
