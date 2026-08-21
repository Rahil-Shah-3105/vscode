/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memoize } from './decorators.js';
import { PathIterator } from './ternarySearchTree.js';
import * as paths from './path.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { extUri as defaultExtUri, IExtUri } from './resources.js';
import { URI } from './uri.js';

export interface IResourceNode<T, C = void> {
	readonly uri: URI;
	readonly relativePath: string;
	readonly name: string;
	readonly element: T | undefined;
	readonly children: Iterable<IResourceNode<T, C>>;
	readonly childrenCount: number;
	readonly parent: IResourceNode<T, C> | undefined;
	readonly context: C;
	get(childName: string): IResourceNode<T, C> | undefined;
}

class Node<T, C> implements IResourceNode<T, C> {

	private _children = new Map<string, Node<T, C>>();

	get childrenCount(): number {
		return this._children.size;
	}

	get children(): Iterable<Node<T, C>> {
		return this._children.values();
	}

	@memoize
	get name(): string {
		return paths.posix.basename(this.relativePath);
	}

	constructor(
		readonly uri: URI,
		readonly relativePath: string,
		readonly context: C,
		public element: T | undefined = undefined,
		readonly parent: IResourceNode<T, C> | undefined = undefined
	) { }

	get(path: string): Node<T, C> | undefined {
		consoleObservableLogger.debug(`>>> Entering get(path=${path})`);
		consoleObservableLogger.debug(`<<< Exiting get(path=${path})`);
		return this._children.get(path);
	}

	set(path: string, child: Node<T, C>): void {
		consoleObservableLogger.debug(`>>> Entering set(path=${path},child=${child})`);
		this._children.set(path, child);
		consoleObservableLogger.debug(`<<< Exiting set(path=${path},child=${child})`);
	}

	delete(path: string): void {
		consoleObservableLogger.debug(`>>> Entering delete(path=${path})`);
		this._children.delete(path);
		consoleObservableLogger.debug(`<<< Exiting delete(path=${path})`);
		consoleObservableLogger.debug(`>>> Entering delete(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting delete(uri=${uri})`);
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._children.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}
}

function collect<T, C>(node: IResourceNode<T, C>, result: T[]): T[] {
	if (typeof node.element !== 'undefined') {
		result.push(node.element);
	}

	for (const child of node.children) {
		collect(child, result);
	}

	consoleObservableLogger.debug(`<<< Exiting collect(node=${node})`);
	return result;
}

export class ResourceTree<T extends NonNullable<unknown>, C> {

	readonly root: Node<T, C>;

	static getRoot<T, C>(node: IResourceNode<T, C>): IResourceNode<T, C> {
		while (node.parent) {
			node = node.parent;
		}

		return node;
	}

	static collect<T, C>(node: IResourceNode<T, C>): T[] {
		return collect(node, []);
	}

	static isResourceNode<T, C>(obj: unknown): obj is IResourceNode<T, C> {
		consoleObservableLogger.debug(`>>> Entering isResourceNode(obj=${obj})`);
		consoleObservableLogger.debug(`<<< Exiting isResourceNode(obj=${obj})`);
		return obj instanceof Node;
	}

	constructor(context: C, rootURI: URI = URI.file('/'), private extUri: IExtUri = defaultExtUri) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},rootURI=${rootURI},extUri=${extUri})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},rootURI=${rootURI},extUri=${extUri})`);
		this.root = new Node(rootURI, '', context);
	}

	add(uri: URI, element: T): void {
		const key = this.extUri.relativePath(this.root.uri, uri) || uri.path;
		consoleObservableLogger.warn(`add(uri=${uri},element=${element}): key → ${key}`);
		const iterator = new PathIterator(false).reset(key);
		consoleObservableLogger.debug(`add(uri=${uri},element=${element}): iterator → ${iterator}`);
		let node = this.root;
		consoleObservableLogger.debug(`add(uri=${uri},element=${element}): node → ${node}`);
		let path = '';
		consoleObservableLogger.debug(`add(uri=${uri},element=${element}): path → ${path}`);

		while (true) {
			consoleObservableLogger.debug(`>>> Entering add(uri=${uri},element=${element})`);
			const name = iterator.value();
			path = path + '/' + name;
			consoleObservableLogger.debug(`add(uri=${uri},element=${element}): name → ${name}`);

			let child = node.get(name);
			consoleObservableLogger.debug(`add(uri=${uri},element=${element}): child → ${child}`);

			if (!child) {
				child = new Node(
					this.extUri.joinPath(this.root.uri, path),
					path,
					this.root.context,
					iterator.hasNext() ? undefined : element,
					node
				);

				node.set(name, child);
			} else if (!iterator.hasNext()) {
				child.element = element;
				consoleObservableLogger.debug(`add(uri=${uri},element=${element}): child.element → ${child.element}`);
			}

			node = child;

			if (!iterator.hasNext()) {
				return;
			}

			consoleObservableLogger.debug(`<<< Exiting add(uri=${uri},element=${element})`);
			iterator.next();
		}
	}

	delete(uri: URI): T | undefined {
		const key = this.extUri.relativePath(this.root.uri, uri) || uri.path;
		consoleObservableLogger.warn(`delete(uri=${uri}): key → ${key}`);
		const iterator = new PathIterator(false).reset(key);
		consoleObservableLogger.debug(`delete(uri=${uri}): iterator → ${iterator}`);
		return this._delete(this.root, iterator);
	}

	private _delete(node: Node<T, C>, iterator: PathIterator): T | undefined {
		const name = iterator.value();
		consoleObservableLogger.debug(`_delete(node=${node},iterator=${iterator}): name → ${name}`);
		const child = node.get(name);
		consoleObservableLogger.debug(`_delete(node=${node},iterator=${iterator}): child → ${child}`);

		if (!child) {
			consoleObservableLogger.debug(`>>> Entering _delete(node=${node},iterator=${iterator})`);
			consoleObservableLogger.debug(`<<< Exiting _delete(node=${node},iterator=${iterator})`);
			return undefined;
		}

		if (iterator.hasNext()) {
			const result = this._delete(child, iterator.next());
			consoleObservableLogger.debug(`_delete(node=${node},iterator=${iterator}): result → ${result}`);

			if (typeof result !== 'undefined' && child.childrenCount === 0) {
				node.delete(name);
			}

			return result;
		}

		node.delete(name);
		return child.element;
	}

	clear(): void {
		this.root.clear();
	}

	getNode(uri: URI): IResourceNode<T, C> | undefined {
		const key = this.extUri.relativePath(this.root.uri, uri) || uri.path;
		consoleObservableLogger.warn(`getNode(uri=${uri}): key → ${key}`);
		const iterator = new PathIterator(false).reset(key);
		consoleObservableLogger.debug(`getNode(uri=${uri}): iterator → ${iterator}`);
		let node = this.root;

		while (true) {
			consoleObservableLogger.debug(`>>> Entering getNode(uri=${uri})`);
			const name = iterator.value();
			const child = node.get(name);
			consoleObservableLogger.debug(`getNode(uri=${uri}): name → ${name}`);
			consoleObservableLogger.debug(`getNode(uri=${uri}): child → ${child}`);

			if (!child || !iterator.hasNext()) {
				return child;
			}

			node = child;
			iterator.next();
			consoleObservableLogger.debug(`getNode(uri=${uri}): node → ${node}`);
		}
	}
}
