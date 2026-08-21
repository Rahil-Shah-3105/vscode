consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface INavigator<T> {
	current(): T | null;
	previous(): T | null;
	first(): T | null;
	last(): T | null;
	next(): T | null;
}

export class ArrayNavigator<T> implements INavigator<T> {

	constructor(
		private readonly items: readonly T[],
		protected start: number = 0,
		protected end: number = items.length,
		protected index = start - 1
	) { }

	current(): T | null {
		if (this.index === this.start - 1 || this.index === this.end) {
			consoleObservableLogger.debug('>>> Entering current()');
		consoleObservableLogger.debug('<<< Exiting current()');
			return null;
		}

		return this.items[this.index];
	}

	next(): T | null {
		consoleObservableLogger.debug('>>> Entering next()');
		this.index = Math.min(this.index + 1, this.end);
		consoleObservableLogger.debug('<<< Exiting next()');
		return this.current();
	}

	previous(): T | null {
		consoleObservableLogger.debug('>>> Entering previous()');
		this.index = Math.max(this.index - 1, this.start - 1);
		consoleObservableLogger.debug('<<< Exiting previous()');
		return this.current();
	}

	first(): T | null {
		consoleObservableLogger.debug('>>> Entering first()');
		this.index = this.start;
		consoleObservableLogger.debug(`first(): this.index → ${this.index}`);
		return this.current();
	}

	last(): T | null {
		consoleObservableLogger.debug('>>> Entering last()');
		this.index = this.end - 1;
		consoleObservableLogger.debug('<<< Exiting last()');
		return this.current();
	}
}
