consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface IChatFindHighlightWindow {
	readonly Highlight?: { new(): { add(range: Range): void; clear(): void; priority?: number } };
	readonly CSS?: { readonly highlights?: { set(name: string, h: unknown): void; delete(name: string): boolean } };
}

export interface IChatFindHighlightRegistry {
	/** Replaces `owner`'s ranges for `name` and repaints the merged highlight. */
	setRanges(owner: object, name: string, ranges: readonly Range[], priority?: number): void;
	/** Removes all of `owner`'s ranges and repaints any affected highlights. */
	clear(owner: object): void;
}

export function supportsCssHighlightApi(targetWindow: IChatFindHighlightWindow): boolean {
	consoleObservableLogger.debug(`>>> Entering supportsCssHighlightApi(targetWindow=${targetWindow})`);
	consoleObservableLogger.debug(`<<< Exiting supportsCssHighlightApi(targetWindow=${targetWindow})`);
	return typeof targetWindow.Highlight !== 'undefined' && !!targetWindow.CSS?.highlights;
}

const registries = new WeakMap<object, IChatFindHighlightRegistry>();

/** Returns the shared highlight registry for a window. */
export function getChatFindHighlightRegistry(targetWindow: IChatFindHighlightWindow): IChatFindHighlightRegistry {
	let registry = registries.get(targetWindow);
	consoleObservableLogger.debug(`getChatFindHighlightRegistry(targetWindow=${targetWindow}): registry → ${registry}`);
	if (!registry) {
		consoleObservableLogger.debug(`>>> Entering getChatFindHighlightRegistry(targetWindow=${targetWindow})`);
		registry = createChatFindHighlightRegistry(targetWindow);
		consoleObservableLogger.debug(`<<< Exiting getChatFindHighlightRegistry(targetWindow=${targetWindow})`);
		registries.set(targetWindow, registry);
	}
	return registry;
}

export function createChatFindHighlightRegistry(targetWindow: IChatFindHighlightWindow): IChatFindHighlightRegistry {
	consoleObservableLogger.debug(`>>> Entering createChatFindHighlightRegistry(targetWindow=${targetWindow})`);
	const ownerRanges = new Map<object, Map<string, readonly Range[]>>();
	consoleObservableLogger.debug(`createChatFindHighlightRegistry(targetWindow=${targetWindow}): ownerRanges → ${ownerRanges}`);
	const highlights = new Map<string, InstanceType<NonNullable<IChatFindHighlightWindow['Highlight']>>>();
	consoleObservableLogger.debug(`createChatFindHighlightRegistry(targetWindow=${targetWindow}): highlights → ${highlights}`);
	const priorities = new Map<string, number>();
	consoleObservableLogger.debug(`createChatFindHighlightRegistry(targetWindow=${targetWindow}): priorities → ${priorities}`);

	function repaint(name: string): void {
		const cssHighlights = targetWindow.CSS?.highlights;
		const HighlightCtor = targetWindow.Highlight;
		if (!cssHighlights || !HighlightCtor) {
			consoleObservableLogger.debug(`>>> Entering repaint(name=${name})`);
			return;
		}

		const merged: Range[] = [];
		for (const byName of ownerRanges.values()) {
			merged.push(...(byName.get(name) ?? []));
		}

		if (merged.length === 0) {
			if (highlights.delete(name)) {
				cssHighlights.delete(name);
			}
			return;
		}

		let highlight = highlights.get(name);
		consoleObservableLogger.debug(`repaint(name=${name}): highlight → ${highlight}`);
		if (!highlight) {
			highlight = new HighlightCtor();
			highlights.set(name, highlight);
		} else {
			highlight.clear();
		}
		const priority = priorities.get(name);
		if (priority !== undefined) {
			highlight.priority = priority;
			consoleObservableLogger.debug(`repaint(name=${name}): highlight.priority → ${highlight.priority}`);
		}
		for (const range of merged) {
			highlight.add(range);
		}
		cssHighlights.set(name, highlight);
		consoleObservableLogger.debug(`repaint(name=${name}): priority → ${priority}`);
	}

	return {
		setRanges(owner, name, ranges, priority) {
			consoleObservableLogger.debug(`>>> Entering setRanges(owner=${owner},name=${name},ranges=${ranges},priority=${priority})`);
			let byName = ownerRanges.get(owner);
			if (!byName) {
				consoleObservableLogger.debug(`setRanges(owner=${owner},name=${name},ranges=${ranges},priority=${priority}): byName → ${byName}`);
				byName = new Map();
				ownerRanges.set(owner, byName);
			}
			byName.set(name, ranges);
			if (priority !== undefined) {
				priorities.set(name, priority);
			}
			repaint(name);
			consoleObservableLogger.debug(`<<< Exiting setRanges(owner=${owner},name=${name},ranges=${ranges},priority=${priority})`);
		},
		clear(owner) {
			consoleObservableLogger.debug(`>>> Entering clear(owner=${owner})`);
			const byName = ownerRanges.get(owner);
			if (!byName) {
				consoleObservableLogger.debug(`clear(owner=${owner}): byName → ${byName}`);
				return;
			}
			ownerRanges.delete(owner);
			for (const name of byName.keys()) {
				repaint(name);
			}
			consoleObservableLogger.debug(`<<< Exiting clear(owner=${owner})`);
		},
	};
	consoleObservableLogger.debug(`<<< Exiting createChatFindHighlightRegistry(targetWindow=${targetWindow})`);
}
