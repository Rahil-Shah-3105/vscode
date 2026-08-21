consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class Point {
	static equals(a: Point, b: Point): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting equals(a=${a},b=${b})`);
		return a.x === b.x && a.y === b.y;
	}

	constructor(
		public readonly x: number,
		public readonly y: number,
	) { }

	public add(other: Point): Point {
		consoleObservableLogger.debug(`>>> Entering add(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting add(other=${other})`);
		return new Point(this.x + other.x, this.y + other.y);
	}

	public deltaX(delta: number): Point {
		consoleObservableLogger.debug(`>>> Entering deltaX(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaX(delta=${delta})`);
		return new Point(this.x + delta, this.y);
	}

	public deltaY(delta: number): Point {
		consoleObservableLogger.debug(`>>> Entering deltaY(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaY(delta=${delta})`);
		return new Point(this.x, this.y + delta);
	}

	public toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `(${this.x},${this.y})`;
	}

	public subtract(other: Point): Point {
		consoleObservableLogger.debug(`>>> Entering subtract(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting subtract(other=${other})`);
		return new Point(this.x - other.x, this.y - other.y);
	}

	public scale(factor: number): Point {
		consoleObservableLogger.debug(`>>> Entering scale(factor=${factor})`);
		consoleObservableLogger.debug(`<<< Exiting scale(factor=${factor})`);
		return new Point(this.x * factor, this.y * factor);
	}

	public mapComponents(map: (value: number) => number): Point {
		return new Point(map(this.x), map(this.y));
	}

	public isZero(): boolean {
		consoleObservableLogger.debug('>>> Entering isZero()');
		consoleObservableLogger.debug('<<< Exiting isZero()');
		return this.x === 0 && this.y === 0;
	}

	public withThreshold(threshold: number): Point {
		consoleObservableLogger.debug(`>>> Entering withThreshold(threshold=${threshold})`);
		return this.mapComponents(axisVal => {
			if (axisVal > threshold) {
				return axisVal - threshold;
			} else if (axisVal < -threshold) {
				consoleObservableLogger.debug(`<<< Exiting withThreshold(threshold=${threshold})`);
				return axisVal + threshold;
			}
			return 0;
		});
	}
}
