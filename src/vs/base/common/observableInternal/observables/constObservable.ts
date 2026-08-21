consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable, IObserver, IObservableWithChange } from '../base.js';
import { ConvenientObservable } from './baseObservable.js';

/**
 * Represents an efficient observable whose value never changes.
 */

export function constObservable<T>(value: T): IObservable<T> {
	return new ConstObservable(value);
}
class ConstObservable<T> extends ConvenientObservable<T, void> {
	constructor(private readonly value: T) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(T=${T})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(T=${T})`);
	}

	public override get debugName(): string {
		return this.toString();
	}

	public get(): T {
		consoleObservableLogger.debug('>>> Entering get()');
		consoleObservableLogger.debug('<<< Exiting get()');
		return this.value;
	}
	public addObserver(observer: IObserver): void {
		consoleObservableLogger.debug(`>>> Entering addObserver(observer=${observer})`);
		// NO OP
		consoleObservableLogger.debug(`<<< Exiting addObserver(observer=${observer})`);
	}
	public removeObserver(observer: IObserver): void {
		consoleObservableLogger.debug(`>>> Entering removeObserver(observer=${observer})`);
		// NO OP
		consoleObservableLogger.debug(`<<< Exiting removeObserver(observer=${observer})`);
	}

	override log(): IObservableWithChange<T, void> {
		consoleObservableLogger.debug('>>> Entering log()');
		consoleObservableLogger.debug('<<< Exiting log()');
		return this;
	}

	override toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `Const: ${this.value}`;
	}
}
