consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDimension } from './dimension.js';

export class Size2D {
	static equals(a: Size2D, b: Size2D): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting equals(a=${a},b=${b})`);
		return a.width === b.width && a.height === b.height;
	}

	constructor(
		public readonly width: number,
		public readonly height: number,
	) { }

	public add(other: Size2D): Size2D {
		consoleObservableLogger.debug(`>>> Entering add(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting add(other=${other})`);
		return new Size2D(this.width + other.width, this.height + other.height);
	}

	public deltaX(delta: number): Size2D {
		consoleObservableLogger.debug(`>>> Entering deltaX(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaX(delta=${delta})`);
		return new Size2D(this.width + delta, this.height);
	}

	public deltaY(delta: number): Size2D {
		consoleObservableLogger.debug(`>>> Entering deltaY(delta=${delta})`);
		consoleObservableLogger.debug(`<<< Exiting deltaY(delta=${delta})`);
		return new Size2D(this.width, this.height + delta);
	}

	public toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `(${this.width},${this.height})`;
	}

	public subtract(other: Size2D): Size2D {
		consoleObservableLogger.debug(`>>> Entering subtract(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting subtract(other=${other})`);
		return new Size2D(this.width - other.width, this.height - other.height);
	}

	public scale(factor: number): Size2D {
		consoleObservableLogger.debug(`>>> Entering scale(factor=${factor})`);
		consoleObservableLogger.debug(`<<< Exiting scale(factor=${factor})`);
		return new Size2D(this.width * factor, this.height * factor);
	}

	public scaleWidth(factor: number): Size2D {
		consoleObservableLogger.debug(`>>> Entering scaleWidth(factor=${factor})`);
		consoleObservableLogger.debug(`<<< Exiting scaleWidth(factor=${factor})`);
		return new Size2D(this.width * factor, this.height);
	}

	public mapComponents(map: (value: number) => number): Size2D {
		return new Size2D(map(this.width), map(this.height));
	}

	public isZero(): boolean {
		consoleObservableLogger.debug('>>> Entering isZero()');
		consoleObservableLogger.debug('<<< Exiting isZero()');
		return this.width === 0 && this.height === 0;
	}

	public transpose(): Size2D {
		consoleObservableLogger.debug('>>> Entering transpose()');
		consoleObservableLogger.debug('<<< Exiting transpose()');
		return new Size2D(this.height, this.width);
	}

	public toDimension(): IDimension {
		consoleObservableLogger.debug('>>> Entering toDimension()');
		consoleObservableLogger.debug('<<< Exiting toDimension()');
		return { width: this.width, height: this.height };
	}
}
