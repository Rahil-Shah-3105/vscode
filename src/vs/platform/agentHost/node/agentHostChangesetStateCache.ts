consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LinkedMap, Touch } from '../../../base/common/map.js';
import { ChangesetStatus, type ChangesetState, type URI } from '../common/state/sessionState.js';

/**
 * Default number of expanded changeset states kept hot in memory.
 *
 * This cache only stores the subscribable `ChangesetState` payloads. The
 * lightweight catalogue on `SessionSummary.changesets` remains on the session
 * summary, and static changesets can be rehydrated from persisted metadata or
 * recomputed on demand. The limit is intentionally a soft cap: subscribed or
 * actively-computing changesets may pin the cache above this value until they
 * become evictable.
 */
const DEFAULT_CHANGESET_STATE_SOFT_LIMIT = 500;

export interface IAgentHostChangesetStateRetentionOptions {
	/**
	 * Number of expanded changeset states kept hot in memory. The limit is soft:
	 * entries for which {@link canEvict} returns false may temporarily keep the
	 * cache above this value.
	 */
	readonly softLimit?: number;

	/**
	 * Returns whether a changeset state can be silently evicted from the cache.
	 * Production callers should provide this from `AgentService`, which owns
	 * protocol subscription refcounts and can ask the changeset service about
	 * active producers. Return false for changesets that are subscribed or have
	 * an active producer that may still publish into the changeset URI.
	 */
	readonly canEvict?: (changeset: URI) => boolean;
}

/**
 * Owns the memory policy for expanded changeset states.
 *
 * The state manager owns protocol sequencing and reducer application; this
 * helper owns the cache mechanics needed to keep dormant changesets bounded.
 * Eviction here is deliberately silent: protocol-visible teardown still goes
 * through `AgentHostStateManager.disposeChangeset`, which emits
 * `ChangesetCleared` before removing state.
 */
export class AgentHostChangesetStateCache {

	private readonly _states = new Map<string, ChangesetState>();
	private readonly _lru = new LinkedMap<string, true>();
	private readonly _softLimit: number;
	private readonly _canEvict: (changeset: URI) => boolean;

	constructor(options: IAgentHostChangesetStateRetentionOptions = {}) {
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options})`);
		this._softLimit = Math.max(0, options.softLimit ?? DEFAULT_CHANGESET_STATE_SOFT_LIMIT);
		this._canEvict = options.canEvict ?? (() => true);
	}

	keys(): IterableIterator<string> {
		consoleObservableLogger.debug('>>> Entering keys()');
		consoleObservableLogger.debug('<<< Exiting keys()');
		return this._states.keys();
	}

	has(changeset: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering has(changeset=${changeset})`);
		consoleObservableLogger.debug(`<<< Exiting has(changeset=${changeset})`);
		return this._states.has(changeset);
	}

	get(changeset: URI): ChangesetState | undefined {
		consoleObservableLogger.debug(`>>> Entering get(changeset=${changeset})`);
		this._touch(changeset);
		consoleObservableLogger.debug(`<<< Exiting get(changeset=${changeset})`);
		return this._states.get(changeset);
	}

	set(changeset: URI, state: ChangesetState): void {
		consoleObservableLogger.debug(`>>> Entering set(changeset=${changeset},state=${state})`);
		this._states.set(changeset, state);
		this._touch(changeset);
		this._evictIfOverLimit();
		consoleObservableLogger.debug(`<<< Exiting set(changeset=${changeset},state=${state})`);
	}

	delete(changeset: URI): void {
		consoleObservableLogger.debug(`>>> Entering delete(changeset=${changeset})`);
		this._states.delete(changeset);
		this._lru.delete(changeset);
		consoleObservableLogger.debug(`<<< Exiting delete(changeset=${changeset})`);
	}

	register(changeset: URI, initialStatus: ChangesetStatus = ChangesetStatus.Computing): void {
		if (this._states.has(changeset)) {
			consoleObservableLogger.debug(`>>> Entering register(changeset=${changeset},initialStatus=${initialStatus})`);
			this._touch(changeset);
			consoleObservableLogger.debug(`<<< Exiting register(changeset=${changeset},initialStatus=${initialStatus})`);
			return;
		}
		this.set(changeset, { status: initialStatus, files: [] });
	}

	/** Re-runs eviction after external liveness changes, such as unsubscribe or compute completion. */
	trimEvictableEntries(): void {
		consoleObservableLogger.debug('>>> Entering trimEvictableEntries()');
		this._evictIfOverLimit();
		consoleObservableLogger.debug('<<< Exiting trimEvictableEntries()');
	}

	private _touch(changeset: URI): void {
		if (this._states.has(changeset)) {
			consoleObservableLogger.debug(`>>> Entering _touch(changeset=${changeset})`);
			this._lru.set(changeset, true, Touch.AsNew);
			consoleObservableLogger.debug(`<<< Exiting _touch(changeset=${changeset})`);
		}
	}

	private _evictIfOverLimit(): void {
		if (this._softLimit === 0) {
			consoleObservableLogger.debug('>>> Entering _evictIfOverLimit()');
			for (const changeset of [...this._lru.keys()]) {
				if (this._canEvict(changeset)) {
					this.delete(changeset);
				}
			}
			consoleObservableLogger.debug('<<< Exiting _evictIfOverLimit()');
			return;
		}

		for (const changeset of [...this._lru.keys()]) {
			if (this._states.size <= this._softLimit) {
				return;
			}
			if (!this._states.has(changeset)) {
				this._lru.delete(changeset);
				continue;
			}
			if (this._canEvict(changeset)) {
				this.delete(changeset);
			}
		}
	}
}
