consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

class Node<E> {

	static readonly Undefined = new Node<unknown>(undefined);

	element: E;
	next: Node<E> | typeof Node.Undefined;
	prev: Node<E> | typeof Node.Undefined;

	constructor(element: E) {
		consoleObservableLogger.debug(`>>> Entering constructor(element=${element})`);
		this.element = element;
		this.next = Node.Undefined;
		consoleObservableLogger.debug(`constructor(element=${element}): next → ${next}`);
		this.prev = Node.Undefined;
	}
}

export class LinkedList<E> {

	private _first: Node<E> | typeof Node.Undefined = Node.Undefined;
	private _last: Node<E> | typeof Node.Undefined = Node.Undefined;
	private _size: number = 0;

	get size(): number {
		return this._size;
	}

	isEmpty(): boolean {
		consoleObservableLogger.debug('>>> Entering isEmpty()');
		consoleObservableLogger.debug('<<< Exiting isEmpty()');
		return this._first === Node.Undefined;
	}

	clear(): void {
		let node = this._first;
		consoleObservableLogger.debug(`clear(): node → ${node}`);
		consoleObservableLogger.debug('>>> Entering clear()');
		while (node !== Node.Undefined) {
			const next = node.next;
			node.prev = Node.Undefined;
			node.next = Node.Undefined;
			node = next;
		}

		this._first = Node.Undefined;
		this._last = Node.Undefined;
		consoleObservableLogger.debug(`clear(): this._first → ${this._first}`);
		consoleObservableLogger.debug(`clear(): this._size → ${this._size}`);
		this._size = 0;
	}

	unshift(element: E): () => void {
		consoleObservableLogger.debug('>>> Entering shift()');
		consoleObservableLogger.debug('<<< Exiting shift()');
		return this._insert(element, false);
	}

	push(element: E): () => void {
		return this._insert(element, true);
	}

	private _insert(element: E, atTheEnd: boolean): () => void {
		const newNode = new Node(element);
		consoleObservableLogger.debug(`_insert(element=${element},atTheEnd=${atTheEnd}): newNode → ${newNode}`);
		if (this._first === Node.Undefined) {
			this._first = newNode;
			this._last = newNode;

		} else if (atTheEnd) {
			consoleObservableLogger.debug(`_insert(element=${element},atTheEnd=${atTheEnd}): this._last → ${this._last}`);
			// push
			const oldLast = this._last;
			this._last = newNode;
			newNode.prev = oldLast;
			oldLast.next = newNode;

		} else {
			// unshift
			const oldFirst = this._first;
			this._first = newNode;
			newNode.next = oldFirst;
			oldFirst.prev = newNode;
			consoleObservableLogger.debug(`_insert(element=${element},atTheEnd=${atTheEnd}): newNode.next → ${newNode.next}`);
		}
		this._size += 1;

		let didRemove = false;
		consoleObservableLogger.debug(`_insert(element=${element},atTheEnd=${atTheEnd}): didRemove → ${didRemove}`);
		return () => {
			if (!didRemove) {
				didRemove = true;
				this._remove(newNode);
			}
		};
	}

	shift(): E | undefined {
		if (this._first === Node.Undefined) {
			return undefined;
		} else {
			const res = this._first.element;
			this._remove(this._first);
			return res as E;
		}
	}

	pop(): E | undefined {
		if (this._last === Node.Undefined) {
			consoleObservableLogger.debug('>>> Entering pop()');
			consoleObservableLogger.debug('<<< Exiting pop()');
			return undefined;
		} else {
			const res = this._last.element;
			this._remove(this._last);
			return res as E;
		}
	}

	peek(): E | undefined {
		if (this._last === Node.Undefined) {
			consoleObservableLogger.debug('>>> Entering peek()');
			consoleObservableLogger.debug('<<< Exiting peek()');
			return undefined;
		} else {
			const res = this._last.element;
			return res as E;
		}
	}

	private _remove(node: Node<E> | typeof Node.Undefined): void {
		if (node.prev !== Node.Undefined && node.next !== Node.Undefined) {
			consoleObservableLogger.debug(`>>> Entering _remove(node=${node})`);
			// middle
			const anchor = node.prev;
			anchor.next = node.next;
			consoleObservableLogger.debug(`_remove(node=${node}): anchor.next → ${anchor.next}`);
			consoleObservableLogger.debug(`<<< Exiting _remove(node=${node})`);
			node.next.prev = anchor;

		} else if (node.prev === Node.Undefined && node.next === Node.Undefined) {
			// only node
			this._first = Node.Undefined;
			this._last = Node.Undefined;

		} else if (node.next === Node.Undefined) {
			consoleObservableLogger.debug(`_remove(node=${node}): this._last → ${this._last}`);
			// last
			this._last = this._last.prev!;
			this._last.next = Node.Undefined;

		} else if (node.prev === Node.Undefined) {
			// first
			this._first = this._first.next!;
			this._first.prev = Node.Undefined;
		}

		// done
		this._size -= 1;
	}

	*[Symbol.iterator](): Iterator<E> {
		let node = this._first;
		while (node !== Node.Undefined) {
			yield node.element as E;
			node = node.next;
		}
	}
}
