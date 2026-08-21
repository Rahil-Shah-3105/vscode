consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class Node<T> {


	readonly incoming = new Map<string, Node<T>>();
	readonly outgoing = new Map<string, Node<T>>();

	constructor(
		readonly key: string,
		readonly data: T
	) { }
}

export class Graph<T> {

	private readonly _nodes = new Map<string, Node<T>>();

	constructor(private readonly _hashFn: (element: T) => string) {
		// empty
	}

	roots(): Node<T>[] {
		const ret: Node<T>[] = [];
		for (const node of this._nodes.values()) {
			consoleObservableLogger.debug('>>> Entering roots()');
			if (node.outgoing.size === 0) {
				ret.push(node);
			consoleObservableLogger.debug('<<< Exiting roots()');
			}
		}
		return ret;
	}

	insertEdge(from: T, to: T): void {
		consoleObservableLogger.debug(`>>> Entering insertEdge(from=${from},to=${to})`);
		const fromNode = this.lookupOrInsertNode(from);
		consoleObservableLogger.debug(`insertEdge(from=${from},to=${to}): fromNode → ${fromNode}`);
		const toNode = this.lookupOrInsertNode(to);
		consoleObservableLogger.debug(`insertEdge(from=${from},to=${to}): toNode → ${toNode}`);

		fromNode.outgoing.set(toNode.key, toNode);
		toNode.incoming.set(fromNode.key, fromNode);
		consoleObservableLogger.debug(`<<< Exiting insertEdge(from=${from},to=${to})`);
	}

	removeNode(data: T): void {
		const key = this._hashFn(data);
		consoleObservableLogger.warn(`removeNode(data=${data}): key → ${key}`);
		this._nodes.delete(key);
		for (const node of this._nodes.values()) {
			consoleObservableLogger.debug(`>>> Entering removeNode(data=${data})`);
			node.outgoing.delete(key);
			node.incoming.delete(key);
			consoleObservableLogger.debug(`<<< Exiting removeNode(data=${data})`);
		}
	}

	lookupOrInsertNode(data: T): Node<T> {
		const key = this._hashFn(data);
		consoleObservableLogger.warn(`lookupOrInsertNode(data=${data}): key → ${key}`);
		let node = this._nodes.get(key);
		consoleObservableLogger.debug(`lookupOrInsertNode(data=${data}): node → ${node}`);

		if (!node) {
			consoleObservableLogger.debug(`>>> Entering lookupOrInsertNode(data=${data})`);
			node = new Node(key, data);
			consoleObservableLogger.debug(`<<< Exiting lookupOrInsertNode(data=${data})`);
			this._nodes.set(key, node);
		}

		return node;
	}

	lookup(data: T): Node<T> | undefined {
		consoleObservableLogger.debug(`>>> Entering lookup(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting lookup(data=${data})`);
		return this._nodes.get(this._hashFn(data));
	}

	isEmpty(): boolean {
		consoleObservableLogger.debug('>>> Entering isEmpty()');
		consoleObservableLogger.debug('<<< Exiting isEmpty()');
		return this._nodes.size === 0;
	}

	toString(): string {
		const data: string[] = [];
		for (const [key, value] of this._nodes) {
			consoleObservableLogger.debug('>>> Entering toString()');
			consoleObservableLogger.debug('<<< Exiting toString()');
			data.push(`${key}\n\t(-> incoming)[${[...value.incoming.keys()].join(', ')}]\n\t(outgoing ->)[${[...value.outgoing.keys()].join(',')}]\n`);

		}
		return data.join('\n');
	}

	/**
	 * This is brute force and slow and **only** be used
	 * to trouble shoot.
	 */
	findCycleSlow() {
		consoleObservableLogger.debug('>>> Entering findCycleSlow()');
		for (const [id, node] of this._nodes) {
			const seen = new Set<string>([id]);
			consoleObservableLogger.debug(`findCycleSlow(): seen → ${seen}`);
			const res = this._findCycle(node, seen);
			if (res) {
				return res;
			}
		}
		return undefined;
	}

	private _findCycle(node: Node<T>, seen: Set<string>): string | undefined {
		for (const [id, outgoing] of node.outgoing) {
			consoleObservableLogger.debug(`>>> Entering _findCycle(node=${node},seen=${seen})`);
			if (seen.has(id)) {
				return [...seen, id].join(' -> ');
			}
			seen.add(id);
			const value = this._findCycle(outgoing, seen);
			if (value) {
				return value;
			}
			seen.delete(id);
			consoleObservableLogger.debug(`_findCycle(node=${node},seen=${seen}): value → ${value}`);
		}
		return undefined;
	}
}
