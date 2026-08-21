consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SetWithKey } from './collections.js';
import { Event } from './event.js';
import { IDisposable } from './lifecycle.js';
import { ArrayNavigator, INavigator } from './navigator.js';

export interface IHistory<T> {
	delete(t: T): boolean;
	add(t: T): this;
	has(t: T): boolean;
	clear(): void;
	forEach(callbackfn: (value: T, value2: T, set: Set<T>) => void, thisArg?: unknown): void;
	replace?(t: T[]): void;
	readonly onDidChange?: Event<string[]>;
}

export class HistoryNavigator<T> implements INavigator<T> {
	private _limit: number;
	private _navigator!: ArrayNavigator<T>;
	private _disposable: IDisposable | undefined;

	constructor(
		private _history: IHistory<T> = new Set(),
		limit: number = 10,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_history=${_history},limit=${limit})`);
		this._limit = limit;
		this._onChange();
		if (this._history.onDidChange) {
			consoleObservableLogger.debug(`constructor(_history=${_history},limit=${limit}): this._limit → ${this._limit}`);
			this._disposable = this._history.onDidChange(() => this._onChange());
			consoleObservableLogger.debug(`<<< Exiting constructor(_history=${_history},limit=${limit})`);
		}
	}

	public getHistory(): T[] {
		consoleObservableLogger.debug('>>> Entering getHistory()');
		consoleObservableLogger.debug('<<< Exiting getHistory()');
		return this._elements;
	}

	public add(t: T) {
		consoleObservableLogger.debug(`>>> Entering add(t=${t})`);
		this._history.delete(t);
		this._history.add(t);
		this._onChange();
		consoleObservableLogger.debug(`<<< Exiting add(t=${t})`);
	}

	public next(): T | null {
		consoleObservableLogger.debug('>>> Entering next()');
		// This will navigate past the end of the last element, and in that case the input should be cleared
		return this._navigator.next();
	}

	public previous(): T | null {
		if (this._currentPosition() !== 0) {
			consoleObservableLogger.debug('>>> Entering previous()');
		consoleObservableLogger.debug('<<< Exiting previous()');
			return this._navigator.previous();
		}
		return null;
	}

	public current(): T | null {
		consoleObservableLogger.debug('>>> Entering current()');
		consoleObservableLogger.debug('<<< Exiting current()');
		return this._navigator.current();
	}

	public first(): T | null {
		consoleObservableLogger.debug('>>> Entering first()');
		consoleObservableLogger.debug('<<< Exiting first()');
		return this._navigator.first();
	}

	public last(): T | null {
		consoleObservableLogger.debug('>>> Entering last()');
		consoleObservableLogger.debug('<<< Exiting last()');
		return this._navigator.last();
	}

	public isFirst(): boolean {
		consoleObservableLogger.debug('>>> Entering isFirst()');
		consoleObservableLogger.debug('<<< Exiting isFirst()');
		return this._currentPosition() === 0;
	}

	public isLast(): boolean {
		consoleObservableLogger.debug('>>> Entering isLast()');
		consoleObservableLogger.debug('<<< Exiting isLast()');
		return this._currentPosition() >= this._elements.length - 1;
	}

	public isNowhere(): boolean {
		consoleObservableLogger.debug('>>> Entering isNowhere()');
		consoleObservableLogger.debug('<<< Exiting isNowhere()');
		return this._navigator.current() === null;
	}

	public has(t: T): boolean {
		consoleObservableLogger.debug(`>>> Entering has(t=${t})`);
		consoleObservableLogger.debug(`<<< Exiting has(t=${t})`);
		return this._history.has(t);
	}

	public clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._history.clear();
		this._onChange();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	private _onChange() {
		consoleObservableLogger.debug('>>> Entering _onChange()');
		this._reduceToLimit();
		const elements = this._elements;
		this._navigator = new ArrayNavigator(elements, 0, elements.length, elements.length);
		consoleObservableLogger.debug('<<< Exiting _onChange()');
	}

	private _reduceToLimit() {
		consoleObservableLogger.debug('>>> Entering _reduceToLimit()');
		const data = this._elements;
		if (data.length > this._limit) {
			consoleObservableLogger.debug(`_reduceToLimit(): data → ${data}`);
			const replaceValue = data.slice(data.length - this._limit);
			consoleObservableLogger.debug(`_reduceToLimit(): replaceValue → ${replaceValue}`);
			if (this._history.replace) {
				this._history.replace(replaceValue);
			} else {
				this._history = new Set(replaceValue);
				consoleObservableLogger.debug('<<< Exiting _reduceToLimit()');
			}
		}
	}

	private _currentPosition(): number {
		const currentElement = this._navigator.current();
		if (!currentElement) {
			consoleObservableLogger.debug('>>> Entering _currentPosition()');
		consoleObservableLogger.debug('<<< Exiting _currentPosition()');
			return -1;
		}

		return this._elements.indexOf(currentElement);
	}

	private get _elements(): T[] {
		const elements: T[] = [];
		this._history.forEach(e => elements.push(e));
		return elements;
	}

	public dispose(): void {
		if (this._disposable) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this._disposable.dispose();
			this._disposable = undefined;
			consoleObservableLogger.debug(`dispose(): this._disposable → ${this._disposable}`);
		}
	}
}

interface HistoryNode<T> {
	value: T;
	previous: HistoryNode<T> | undefined;
	next: HistoryNode<T> | undefined;
}

/**
 * The right way to use HistoryNavigator2 is for the last item in the list to be the user's uncommitted current text. eg empty string, or whatever has been typed. Then
 * the user can navigate away from the last item through the list, and back to it. When updating the last item, call replaceLast.
 */
export class HistoryNavigator2<T> {

	private valueSet: Set<T>;
	private head: HistoryNode<T>;
	private tail: HistoryNode<T>;
	private cursor: HistoryNode<T>;
	private _size: number;
	get size(): number { return this._size; }

	constructor(history: readonly T[], private capacity: number = 10, private identityFn: (t: T) => unknown = t => t) {
		if (history.length < 1) {
			throw new Error('not supported');
		}

		this._size = 1;
		this.head = this.tail = this.cursor = {
			value: history[0],
			previous: undefined,
			next: undefined
		};

		consoleObservableLogger.debug(`constructor(history=${history},capacity=${capacity},identityFn=${identityFn}): this._size → ${this._size}`);
		consoleObservableLogger.debug(`constructor(history=${history},capacity=${capacity},identityFn=${identityFn}): this.head → ${this.head}`);
		this.valueSet = new SetWithKey<T>([history[0]], identityFn);
		for (let i = 1; i < history.length; i++) {
			this.add(history[i]);
		}
	}

	add(value: T): void {
		const node: HistoryNode<T> = {
			value,
			previous: this.tail,
			next: undefined
		};

		this.tail.next = node;
		this.tail = node;
		this.cursor = this.tail;
		consoleObservableLogger.debug(`add(value=${value}): this.tail → ${this.tail}`);
		this._size++;

		consoleObservableLogger.debug(`add(value=${value}): this.cursor → ${this.cursor}`);
		if (this.valueSet.has(value)) {
			consoleObservableLogger.debug(`>>> Entering add(value=${value})`);
			this._deleteFromList(value);
		} else {
			this.valueSet.add(value);
		}

		while (this._size > this.capacity) {
			this.valueSet.delete(this.head.value);

			this.head = this.head.next!;
			this.head.previous = undefined;
			consoleObservableLogger.debug(`add(value=${value}): this.head → ${this.head}`);
			this._size--;
			consoleObservableLogger.debug(`<<< Exiting add(value=${value})`);
		}
	}

	/**
	 * @returns old last value
	 */
	replaceLast(value: T): T {
		if (this.identityFn(this.tail.value) === this.identityFn(value)) {
			consoleObservableLogger.debug(`>>> Entering replaceLast(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting replaceLast(value=${value})`);
			return value;
		}

		const oldValue = this.tail.value;
		this.valueSet.delete(oldValue);
		this.tail.value = value;

		if (this.valueSet.has(value)) {
			this._deleteFromList(value);
		} else {
			this.valueSet.add(value);
		}

		return oldValue;
	}

	prepend(value: T): void {
		if (this._size === this.capacity || this.valueSet.has(value)) {
			consoleObservableLogger.debug(`>>> Entering prepend(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting prepend(value=${value})`);
			return;
		}

		const node: HistoryNode<T> = {
			value,
			previous: undefined,
			next: this.head
		};

		this.head.previous = node;
		this.head = node;
		this._size++;
		consoleObservableLogger.debug(`prepend(value=${value}): this.head → ${this.head}`);

		this.valueSet.add(value);
	}

	isAtEnd(): boolean {
		consoleObservableLogger.debug('>>> Entering isAtEnd()');
		consoleObservableLogger.debug('<<< Exiting isAtEnd()');
		return this.cursor === this.tail;
	}

	current(): T {
		return this.cursor.value;
	}

	previous(): T {
		if (this.cursor.previous) {
			this.cursor = this.cursor.previous;
		}

		return this.cursor.value;
	}

	next(): T {
		if (this.cursor.next) {
			this.cursor = this.cursor.next;
		}

		return this.cursor.value;
	}

	has(t: T): boolean {
		return this.valueSet.has(t);
	}

	resetCursor(): T {
		consoleObservableLogger.debug('>>> Entering resetCursor()');
		this.cursor = this.tail;
		consoleObservableLogger.debug(`resetCursor(): this.cursor → ${this.cursor}`);
		return this.cursor.value;
	}

	*[Symbol.iterator](): Iterator<T> {
		let node: HistoryNode<T> | undefined = this.head;

		while (node) {
			yield node.value;
			node = node.next;
		}
	}

	private _deleteFromList(value: T): void {
		let temp = this.head;

		const valueKey = this.identityFn(value);
		consoleObservableLogger.debug(`_deleteFromList(value=${value}): valueKey → ${valueKey}`);
		while (temp !== this.tail) {
			consoleObservableLogger.debug(`>>> Entering _deleteFromList(value=${value})`);
			if (this.identityFn(temp.value) === valueKey) {
				if (temp === this.head) {
					this.head = this.head.next!;
					this.head.previous = undefined;
				} else {
					temp.previous!.next = temp.next;
					temp.next!.previous = temp.previous;
				}

				this._size--;
			}

			temp = temp.next!;
			consoleObservableLogger.debug(`<<< Exiting _deleteFromList(value=${value})`);
		}
	}
}
