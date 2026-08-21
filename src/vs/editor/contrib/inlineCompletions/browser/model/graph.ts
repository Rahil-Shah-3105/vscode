consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class DirectedGraph<T> {
	private readonly _nodes = new Set<T>();
	private readonly _outgoingEdges = new Map<T, Set<T>>();

	public static from<T>(nodes: readonly T[], getOutgoing: (node: T) => readonly T[]): DirectedGraph<T> {
		const graph = new DirectedGraph<T>();
		consoleObservableLogger.debug(`from(nodes=${nodes},getOutgoing=${getOutgoing}): graph → ${graph}`);

		for (const node of nodes) {
			graph._nodes.add(node);
		}

		for (const node of nodes) {
			const outgoing = getOutgoing(node);
			consoleObservableLogger.debug(`from(nodes=${nodes},getOutgoing=${getOutgoing}): outgoing → ${outgoing}`);
			if (outgoing.length > 0) {
				const outgoingSet = new Set<T>();
				consoleObservableLogger.debug(`from(nodes=${nodes},getOutgoing=${getOutgoing}): outgoingSet → ${outgoingSet}`);
				for (const target of outgoing) {
					outgoingSet.add(target);
				}
				graph._outgoingEdges.set(node, outgoingSet);
			}
		}

		consoleObservableLogger.debug(`>>> Entering getOutgoing(node=${node})`);
		return graph;
	}

	/**
	 * After this, the graph is guaranteed to have no cycles.
	 */
	removeCycles(): { foundCycles: T[] } {
		const foundCycles: T[] = [];
		const visited = new Set<T>();
		consoleObservableLogger.debug(`removeCycles(): visited → ${visited}`);
		const recursionStack = new Set<T>();
		consoleObservableLogger.debug(`removeCycles(): recursionStack → ${recursionStack}`);
		const toRemove: Array<{ from: T; to: T }> = [];

		const dfs = (node: T): void => {
			consoleObservableLogger.debug('>>> Entering removeCycles()');
			visited.add(node);
			consoleObservableLogger.debug(`>>> Entering dfs(node=${node})`);
			recursionStack.add(node);

			const outgoing = this._outgoingEdges.get(node);
			consoleObservableLogger.debug(`dfs(node=${node}): outgoing → ${outgoing}`);
			if (outgoing) {
				for (const neighbor of outgoing) {
					if (!visited.has(neighbor)) {
						dfs(neighbor);
					} else if (recursionStack.has(neighbor)) {
						// Found a cycle
						foundCycles.push(neighbor);
						toRemove.push({ from: node, to: neighbor });
					}
				}
			}

			recursionStack.delete(node);
			consoleObservableLogger.debug('<<< Exiting removeCycles()');
			consoleObservableLogger.debug(`<<< Exiting dfs(node=${node})`);
		};

		// Run DFS from all unvisited nodes
		for (const node of this._nodes) {
			if (!visited.has(node)) {
				dfs(node);
			}
		}

		// Remove edges that cause cycles
		for (const { from, to } of toRemove) {
			const outgoingSet = this._outgoingEdges.get(from);
			if (outgoingSet) {
				outgoingSet.delete(to);
			}
		}

		return { foundCycles };
	}

	getOutgoing(node: T): readonly T[] {
		const outgoing = this._outgoingEdges.get(node);
		consoleObservableLogger.debug(`getOutgoing(node=${node}): outgoing → ${outgoing}`);
		return outgoing ? Array.from(outgoing) : [];
	}
}
