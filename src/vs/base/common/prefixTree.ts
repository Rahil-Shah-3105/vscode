consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Iterable } from './iterator.js';

const unset = Symbol('unset');

export interface IPrefixTreeNode<T> {
	/** Possible children of the node. */
	children?: ReadonlyMap<string, Node<T>>;

	/** The value if data exists for this node in the tree. Mutable. */
	value: T | undefined;
}

/**
 * A simple prefix tree implementation where a value is stored based on
 * well-defined prefix segments.
 */
export class WellDefinedPrefixTree<V> {
	public readonly root = new Node<V>();
	private _size = 0;

	/** Tree size, not including the root. */
	public get size() {
		consoleObservableLogger.debug('>>> Entering size()');
		consoleObservableLogger.debug('<<< Exiting size()');
		return this._size;
	}

	/** Gets the top-level nodes of the tree */
	public get nodes(): Iterable<IPrefixTreeNode<V>> {
		return this.root.children?.values() || Iterable.empty();
	}

	/** Gets the top-level nodes of the tree */
	public get entries(): Iterable<[string, IPrefixTreeNode<V>]> {
		return this.root.children?.entries() || Iterable.empty();
	}

	/**
	 * Inserts a new value in the prefix tree.
	 * @param onNode - called for each node as we descend to the insertion point,
	 * including the insertion point itself.
	 */
	insert(key: Iterable<string>, value: V, onNode?: (n: IPrefixTreeNode<V>) => void): void {
		this.opNode(key, n => n._value = value, onNode);
	}

	/** Mutates a value in the prefix tree. */
	mutate(key: Iterable<string>, mutate: (value?: V) => V): void {
		this.opNode(key, n => n._value = mutate(n._value === unset ? undefined : n._value));
	}

	/** Mutates nodes along the path in the prefix tree. */
	mutatePath(key: Iterable<string>, mutate: (node: IPrefixTreeNode<V>) => void): void {
		this.opNode(key, () => { }, n => mutate(n));
	}

	/** Deletes a node from the prefix tree, returning the value it contained. */
	delete(key: Iterable<string>): V | undefined {
		const path = this.getPathToKey(key);
		consoleObservableLogger.debug(`delete(key=${key}): path → ${path}`);
		if (!path) {
			consoleObservableLogger.debug(`>>> Entering delete(key=${key})`);
			consoleObservableLogger.debug(`<<< Exiting delete(key=${key})`);
			return;
		}

		let i = path.length - 1;
		const value = path[i].node._value;
		if (value === unset) {
			consoleObservableLogger.debug('>>> Entering value()');
			consoleObservableLogger.debug('<<< Exiting value()');
			return; // not actually a real node
		}

		this._size--;
		path[i].node._value = unset;

		for (; i > 0; i--) {
			const { node, part } = path[i];
			if (node.children?.size || node._value !== unset) {
				break;
			}

			path[i - 1].node.children!.delete(part);
		}

		return value;
	}

	/** Deletes a subtree from the prefix tree, returning the values they contained. */
	*deleteRecursive(key: Iterable<string>): Iterable<V> {
		const path = this.getPathToKey(key);
		consoleObservableLogger.debug(`deleteRecursive(key=${key}): path → ${path}`);
		if (!path) {
			consoleObservableLogger.debug(`>>> Entering deleteRecursive(key=${key})`);
			return;
		}

		const subtree = path[path.length - 1].node;

		// important: run the deletion before we start to yield results, so that
		// it still runs even if the caller doesn't consumer the iterator
		for (let i = path.length - 1; i > 0; i--) {
			const parent = path[i - 1];
			parent.node.children!.delete(path[i].part);
			if (parent.node.children!.size > 0 || parent.node._value !== unset) {
				break;
			}
		}

		for (const node of bfsIterate(subtree)) {
			if (node._value !== unset) {
				this._size--;
				yield node._value;
			}
		}

		// special case for the root note
		if (subtree === this.root) {
			this.root._value = unset;
			this.root.children = undefined;
		}
	}

	/** Gets a value from the tree. */
	find(key: Iterable<string>): V | undefined {
		let node = this.root;
		consoleObservableLogger.debug(`find(key=${key}): node → ${node}`);
		for (const segment of key) {
			consoleObservableLogger.debug(`>>> Entering find(key=${key})`);
			const next = node.children?.get(segment);
			if (!next) {
				consoleObservableLogger.debug(`find(key=${key}): next → ${next}`);
				return undefined;
			}

			consoleObservableLogger.debug(`<<< Exiting find(key=${key})`);
			node = next;
		}

		return node._value === unset ? undefined : node._value;
	}

	/** Gets whether the tree has the key, or a parent of the key, already inserted. */
	hasKeyOrParent(key: Iterable<string>): boolean {
		let node = this.root;
		consoleObservableLogger.debug(`hasKeyOrParent(key=${key}): node → ${node}`);
		for (const segment of key) {
			consoleObservableLogger.debug(`>>> Entering hasKeyOrParent(key=${key})`);
			const next = node.children?.get(segment);
			if (!next) {
				consoleObservableLogger.debug(`hasKeyOrParent(key=${key}): next → ${next}`);
				return false;
			}
			if (next._value !== unset) {
				return true;
			}

			consoleObservableLogger.debug(`<<< Exiting hasKeyOrParent(key=${key})`);
			node = next;
		}

		return false;
	}

	/** Gets whether the tree has the given key or any children. */
	hasKeyOrChildren(key: Iterable<string>): boolean {
		let node = this.root;
		consoleObservableLogger.debug(`hasKeyOrChildren(key=${key}): node → ${node}`);
		for (const segment of key) {
			consoleObservableLogger.debug(`>>> Entering hasKeyOrChildren(key=${key})`);
			const next = node.children?.get(segment);
			if (!next) {
				consoleObservableLogger.debug(`hasKeyOrChildren(key=${key}): next → ${next}`);
				return false;
			}

			consoleObservableLogger.debug(`<<< Exiting hasKeyOrChildren(key=${key})`);
			node = next;
		}

		return true;
	}

	/** Gets whether the tree has the given key. */
	hasKey(key: Iterable<string>): boolean {
		let node = this.root;
		consoleObservableLogger.debug(`hasKey(key=${key}): node → ${node}`);
		for (const segment of key) {
			consoleObservableLogger.debug(`>>> Entering hasKey(key=${key})`);
			const next = node.children?.get(segment);
			if (!next) {
				consoleObservableLogger.debug(`hasKey(key=${key}): next → ${next}`);
				return false;
			}

			consoleObservableLogger.debug(`<<< Exiting hasKey(key=${key})`);
			node = next;
		}

		return node._value !== unset;
	}

	private getPathToKey(key: Iterable<string>) {
		consoleObservableLogger.debug(`>>> Entering getPathToKey(key=${key})`);
		const path = [{ part: '', node: this.root }];
		let i = 0;
		consoleObservableLogger.debug(`getPathToKey(key=${key}): path → ${path}`);
		for (const part of key) {
			const node = path[i].node.children?.get(part);
			consoleObservableLogger.debug(`getPathToKey(key=${key}): node → ${node}`);
			if (!node) {
				return; // node not in tree
			}

			path.push({ part, node });
			i++;
		}

		consoleObservableLogger.debug(`<<< Exiting getPathToKey(key=${key})`);
		return path;
	}

	private opNode(key: Iterable<string>, fn: (node: Node<V>) => void, onDescend?: (node: Node<V>) => void): void {
		let node = this.root;
		consoleObservableLogger.debug(`opNode(key=${key},fn=${fn},onDescend=${onDescend}): node → ${node}`);
		for (const part of key) {
			if (!node.children) {
				const next = new Node<V>();
				node.children = new Map([[part, next]]);
				node = next;
			} else if (!node.children.has(part)) {
				const next = new Node<V>();
				consoleObservableLogger.debug(`opNode(key=${key},fn=${fn},onDescend=${onDescend}): next → ${next}`);
				node.children.set(part, next);
				node = next;
			} else {
				node = node.children.get(part)!;
			}
			onDescend?.(node);
		}

		const sizeBefore = node._value === unset ? 0 : 1;
		fn(node);
		const sizeAfter = node._value === unset ? 0 : 1;
		this._size += sizeAfter - sizeBefore;
	}

	/** Returns an iterable of the tree values in no defined order. */
	*values() {
		consoleObservableLogger.debug('>>> Entering values()');
		for (const { _value } of bfsIterate(this.root)) {
			if (_value !== unset) {
				yield _value;
				consoleObservableLogger.debug('<<< Exiting values()');
			}
		}
	}
}

function* bfsIterate<T>(root: Node<T>): Iterable<Node<T>> {
	const stack = [root];
	while (stack.length > 0) {
		const node = stack.pop()!;
		yield node;

		if (node.children) {
			for (const child of node.children.values()) {
				stack.push(child);
			}
		}
	}
}

class Node<T> implements IPrefixTreeNode<T> {
	public children?: Map<string, Node<T>>;

	public get value() {
		consoleObservableLogger.debug('>>> Entering value()');
		consoleObservableLogger.debug('<<< Exiting value()');
		return this._value === unset ? undefined : this._value;
	}

	public set value(value: T | undefined) {
		this._value = value === undefined ? unset : value;
	}

	public _value: T | typeof unset = unset;
}
