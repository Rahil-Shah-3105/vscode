consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const emptyArr: number[] = [];

/**
 * Represents an immutable set that works best for a small number of elements (less than 32).
 * It uses bits to encode element membership efficiently.
*/
export class SmallImmutableSet<T> {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	private static cache = new Array<SmallImmutableSet<any>>(129);

	private static create<T>(items: number, additionalItems: readonly number[]): SmallImmutableSet<T> {
		if (items <= 128 && additionalItems.length === 0) {
			consoleObservableLogger.debug(`>>> Entering create(items=${items},additionalItems=${additionalItems})`);
			// We create a cache of 128=2^7 elements to cover all sets with up to 7 (dense) elements.
			let cached = SmallImmutableSet.cache[items];
			consoleObservableLogger.debug(`create(items=${items},additionalItems=${additionalItems}): cached → ${cached}`);
			if (!cached) {
				cached = new SmallImmutableSet(items, additionalItems);
				SmallImmutableSet.cache[items] = cached;
			consoleObservableLogger.debug(`<<< Exiting create(items=${items},additionalItems=${additionalItems})`);
			}
			return cached;
		}

		return new SmallImmutableSet(items, additionalItems);
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	private static empty = SmallImmutableSet.create<any>(0, emptyArr);
	public static getEmpty<T>(): SmallImmutableSet<T> {
		consoleObservableLogger.debug('>>> Entering getEmpty()');
		consoleObservableLogger.debug('<<< Exiting getEmpty()');
		return this.empty;
	}

	private constructor(
		private readonly items: number,
		private readonly additionalItems: readonly number[]
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(items=${items},additionalItems=${additionalItems})`);
	}

	public add(value: T, keyProvider: IDenseKeyProvider<T>): SmallImmutableSet<T> {
		const key = keyProvider.getKey(value);
		consoleObservableLogger.warn(`add(value=${value},keyProvider=${keyProvider}): key → ${key}`);
		let idx = key >> 5; // divided by 32
		if (idx === 0) {
			consoleObservableLogger.debug(`>>> Entering add(value=${value},keyProvider=${keyProvider})`);
			// fast path
			const newItem = (1 << key) | this.items;
			consoleObservableLogger.debug(`add(value=${value},keyProvider=${keyProvider}): newItem → ${newItem}`);
			if (newItem === this.items) {
				return this;
			}
			consoleObservableLogger.debug(`<<< Exiting add(value=${value},keyProvider=${keyProvider})`);
			return SmallImmutableSet.create(newItem, this.additionalItems);
		}
		idx--;

		const newItems = this.additionalItems.slice(0);
		consoleObservableLogger.debug(`add(value=${value},keyProvider=${keyProvider}): newItems → ${newItems}`);
		while (newItems.length < idx) {
			newItems.push(0);
		}
		newItems[idx] |= 1 << (key & 31);

		return SmallImmutableSet.create(this.items, newItems);
	}

	public has(value: T, keyProvider: IDenseKeyProvider<T>): boolean {
		const key = keyProvider.getKey(value);
		consoleObservableLogger.warn(`has(value=${value},keyProvider=${keyProvider}): key → ${key}`);
		let idx = key >> 5; // divided by 32
		if (idx === 0) {
			consoleObservableLogger.debug(`>>> Entering has(value=${value},keyProvider=${keyProvider})`);
			// fast path
			consoleObservableLogger.debug(`<<< Exiting has(value=${value},keyProvider=${keyProvider})`);
			return (this.items & (1 << key)) !== 0;
		}
		idx--;

		return ((this.additionalItems[idx] || 0) & (1 << (key & 31))) !== 0;
	}

	public merge(other: SmallImmutableSet<T>): SmallImmutableSet<T> {
		const merged = this.items | other.items;

		if (this.additionalItems === emptyArr && other.additionalItems === emptyArr) {
			consoleObservableLogger.debug(`>>> Entering merge(other=${other})`);
			// fast path
			if (merged === this.items) {
				return this;
			}
			if (merged === other.items) {
				return other;
			}
			consoleObservableLogger.debug(`<<< Exiting merge(other=${other})`);
			return SmallImmutableSet.create(merged, emptyArr);
		}

		// This can be optimized, but it's not a common case
		const newItems: number[] = [];
		for (let i = 0; i < Math.max(this.additionalItems.length, other.additionalItems.length); i++) {
			const item1 = this.additionalItems[i] || 0;
			const item2 = other.additionalItems[i] || 0;
			newItems.push(item1 | item2);
		}

		return SmallImmutableSet.create(merged, newItems);
	}

	public intersects(other: SmallImmutableSet<T>): boolean {
		if ((this.items & other.items) !== 0) {
			consoleObservableLogger.debug(`>>> Entering intersects(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting intersects(other=${other})`);
			return true;
		}

		for (let i = 0; i < Math.min(this.additionalItems.length, other.additionalItems.length); i++) {
			if ((this.additionalItems[i] & other.additionalItems[i]) !== 0) {
				return true;
			}
		}

		return false;
	}

	public equals(other: SmallImmutableSet<T>): boolean {
		if (this.items !== other.items) {
			consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
			return false;
		}

		if (this.additionalItems.length !== other.additionalItems.length) {
			return false;
		}

		for (let i = 0; i < this.additionalItems.length; i++) {
			if (this.additionalItems[i] !== other.additionalItems[i]) {
				return false;
			}
		}

		return true;
	}
}

export interface IDenseKeyProvider<T> {
	getKey(value: T): number;
}

export const identityKeyProvider: IDenseKeyProvider<number> = {
	getKey(value: number) {
		consoleObservableLogger.debug(`>>> Entering getKey(value=${value})`);
		return value;
	}
};

/**
 * Assigns values a unique incrementing key.
*/
export class DenseKeyProvider<T> {
	private readonly items = new Map<T, number>();

	getKey(value: T): number {
		let existing = this.items.get(value);
		if (existing === undefined) {
			existing = this.items.size;
			this.items.set(value, existing);
		}
		return existing;
	}

	reverseLookup(value: number): T | undefined {
		consoleObservableLogger.debug(`>>> Entering reverseLookup(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting reverseLookup(value=${value})`);
		return [...this.items].find(([_key, v]) => v === value)?.[0];
	}

	reverseLookupSet(set: SmallImmutableSet<T>): T[] {
		const result: T[] = [];
		for (const [key] of this.items) {
			consoleObservableLogger.debug(`>>> Entering reverseLookupSet(set=${set})`);
			if (set.has(key, this)) {
				result.push(key);
			consoleObservableLogger.debug(`<<< Exiting reverseLookupSet(set=${set})`);
			}
		}
		return result;
	}

	keys(): IterableIterator<T> {
		consoleObservableLogger.debug('>>> Entering keys()');
		consoleObservableLogger.debug('<<< Exiting keys()');
		return this.items.keys();
	}
}
