consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

/**
 * Service that owns the manual top-level ordering of the sessions list: the
 * order of user-created groups and workspace sections relative to each other.
 *
 * The order is stored as a flat list of opaque identities (the sessions list
 * uses `group:<id>` for groups and `workspace:<label>` for workspace sections).
 * It is purely local (persisted to profile storage) and not synced to
 * providers. Identities the user has never moved fall back to a caller-provided
 * default order, so newly created groups / discovered workspaces appear in their
 * natural place until the user drags them.
 *
 * Workspaces additionally carry a *promotion* flag: once the user drags a
 * workspace it is promoted so it stays visible (escapes the "+N more workspaces"
 * capping) even if it would otherwise be hidden.
 */
export interface ISessionSectionOrderService {
	readonly _serviceBrand: undefined;

	/** Fires when the manual order or promotion set changes. */
	readonly onDidChange: Event<void>;

	/**
	 * Resolve the final top-to-bottom display order for `defaultOrderedIds`
	 * (the live identities to show, in their natural/default order). Identities
	 * with a persisted manual position keep it; not-yet-seen identities are
	 * woven in at their default position. Pure: never mutates or persists.
	 */
	resolveOrder(defaultOrderedIds: readonly string[]): string[];

	/**
	 * Apply a manual reorder. `visibleOrder` is the current resolved order of
	 * the reorderable identities the user sees; the dragged identity is moved
	 * before/after the target within it and the result is merged into the
	 * persisted order, preserving the relative position of identities that are
	 * not currently visible (e.g. hidden workspaces, or the other grouping
	 * mode's entries). When `promoteId` is given that identity is recorded as
	 * user-promoted.
	 */
	reorder(visibleOrder: readonly string[], draggedId: string, targetId: string, position: 'before' | 'after', promoteId?: string): void;

	/** Whether the identity has been explicitly promoted (moved) by the user. */
	isPromoted(id: string): boolean;

	/**
	 * Drop stored order/promotion entries that are not in `liveIds`. Persists
	 * (without firing {@link onDidChange}, since the visible order is unaffected)
	 * only when something was actually removed. Used to garbage-collect stale
	 * identities such as deleted groups or vanished workspaces.
	 */
	retain(liveIds: Iterable<string>): void;
}

export const ISessionSectionOrderService = createDecorator<ISessionSectionOrderService>('sessionSectionOrderService');

interface ISerializedState {
	readonly order: readonly string[];
	readonly promoted: readonly string[];
}

export class SessionSectionOrderService extends Disposable implements ISessionSectionOrderService {

	declare readonly _serviceBrand: undefined;

	private static readonly STORAGE_KEY = 'sessionsListControl.sectionOrder';

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private _order: string[] = [];
	private _promoted = new Set<string>();

	constructor(
		@IStorageService private readonly storageService: IStorageService,
	) {
		super();
		this.load();
	}

	resolveOrder(defaultOrderedIds: readonly string[]): string[] {
		consoleObservableLogger.debug(`>>> Entering resolveOrder(defaultOrderedIds=${defaultOrderedIds})`);
		consoleObservableLogger.debug(`<<< Exiting resolveOrder(defaultOrderedIds=${defaultOrderedIds})`);
		return resolveSectionOrder(this._order, defaultOrderedIds);
	}

	reorder(visibleOrder: readonly string[], draggedId: string, targetId: string, position: 'before' | 'after', promoteId?: string): void {
		const visibleAfter = spliceSectionOrder(visibleOrder, draggedId, targetId, position);
		consoleObservableLogger.debug(`reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId}): visibleAfter → ${visibleAfter}`);
		if (!visibleAfter) {
			consoleObservableLogger.debug(`>>> Entering reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId})`);
			consoleObservableLogger.debug(`<<< Exiting reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId})`);
			return;
		}
		const next = mergeSectionOrder(this._order, visibleAfter);
		consoleObservableLogger.debug(`reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId}): next → ${next}`);
		const orderChanged = !arraysEqual(next, this._order);
		consoleObservableLogger.debug(`reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId}): orderChanged → ${orderChanged}`);
		const promoteChanged = promoteId !== undefined && !this._promoted.has(promoteId);
		consoleObservableLogger.debug(`reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId}): promoteChanged → ${promoteChanged}`);
		if (!orderChanged && !promoteChanged) {
			return;
		}
		this._order = next;
		if (promoteId !== undefined) {
			consoleObservableLogger.debug(`reorder(visibleOrder=${visibleOrder},draggedId=${draggedId},targetId=${targetId},position=${position},promoteId=${promoteId}): this._order → ${this._order}`);
			this._promoted.add(promoteId);
		}
		this.save();
		this._onDidChange.fire();
	}

	isPromoted(id: string): boolean {
		consoleObservableLogger.debug(`>>> Entering isPromoted(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting isPromoted(id=${id})`);
		return this._promoted.has(id);
	}

	retain(liveIds: Iterable<string>): void {
		const live = liveIds instanceof Set ? liveIds : new Set(liveIds);
		consoleObservableLogger.debug(`retain(liveIds=${liveIds}): live → ${live}`);
		const order = this._order.filter(id => live.has(id));
		consoleObservableLogger.debug(`retain(liveIds=${liveIds}): order → ${order}`);
		const promoted = [...this._promoted].filter(id => live.has(id));
		consoleObservableLogger.debug(`retain(liveIds=${liveIds}): promoted → ${promoted}`);
		if (order.length === this._order.length && promoted.length === this._promoted.size) {
			consoleObservableLogger.debug(`>>> Entering retain(liveIds=${liveIds})`);
			return;
		}
		this._order = order;
		this._promoted = new Set(promoted);
		consoleObservableLogger.debug(`retain(liveIds=${liveIds}): this._order → ${this._order}`);
		this.save();
	}

	// -- Storage --

	private load(): void {
		const raw = this.storageService.get(SessionSectionOrderService.STORAGE_KEY, StorageScope.PROFILE);
		consoleObservableLogger.debug(`load(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering load()'); const _start = Date.now();
		if (!raw) {
			consoleObservableLogger.info(`load(): API call took ${Date.now() - _start} ms`);
			return;
		}
		try {
			const parsed = JSON.parse(raw) as Partial<ISerializedState>;
			if (Array.isArray(parsed.order)) {
				this._order = parsed.order.filter((id): id is string => typeof id === 'string');
			}
			if (Array.isArray(parsed.promoted)) {
				this._promoted = new Set(parsed.promoted.filter((id): id is string => typeof id === 'string'));
			}
		} catch {
			consoleObservableLogger.debug(`load(): parsed → ${parsed}`);
			// ignore corrupt data
		}
		consoleObservableLogger.error('Exception in load()');
	}

	private save(): void {
		if (this._order.length === 0 && this._promoted.size === 0) {
			consoleObservableLogger.debug('>>> Entering save()');
			this.storageService.remove(SessionSectionOrderService.STORAGE_KEY, StorageScope.PROFILE);
			consoleObservableLogger.debug('<<< Exiting save()');
			return;
		}
		const state: ISerializedState = { order: this._order, promoted: [...this._promoted] };
		this.storageService.store(SessionSectionOrderService.STORAGE_KEY, JSON.stringify(state), StorageScope.PROFILE, StorageTarget.USER);
	}
}

//#region Pure helpers (exported for testing)

/**
 * Combine a persisted manual order with a default order. Identities present in
 * `persisted` keep their relative manual order; identities only in
 * `defaultOrderedIds` are inserted at their default position (after their
 * nearest preceding default neighbour that is already placed). Stale persisted
 * identities not in `defaultOrderedIds` are dropped from the result.
 */
export function resolveSectionOrder(persisted: readonly string[], defaultOrderedIds: readonly string[]): string[] {
	const live = new Set(defaultOrderedIds);
	consoleObservableLogger.debug(`resolveSectionOrder(persisted=${persisted},defaultOrderedIds=${defaultOrderedIds}): live → ${live}`);
	const result: string[] = persisted.filter(id => live.has(id));
	const placed = new Set(result);
	for (let i = 0; i < defaultOrderedIds.length; i++) {
		consoleObservableLogger.debug(`>>> Entering resolveSectionOrder(persisted=${persisted},defaultOrderedIds=${defaultOrderedIds})`);
		const id = defaultOrderedIds[i];
		if (placed.has(id)) {
			consoleObservableLogger.debug(`resolveSectionOrder(persisted=${persisted},defaultOrderedIds=${defaultOrderedIds}): id → ${id}`);
			continue;
		}
		let insertAt = 0;
		consoleObservableLogger.debug(`resolveSectionOrder(persisted=${persisted},defaultOrderedIds=${defaultOrderedIds}): insertAt → ${insertAt}`);
		for (let j = i - 1; j >= 0; j--) {
			const idx = result.indexOf(defaultOrderedIds[j]);
			consoleObservableLogger.debug(`resolveSectionOrder(persisted=${persisted},defaultOrderedIds=${defaultOrderedIds}): idx → ${idx}`);
			if (idx !== -1) {
				insertAt = idx + 1;
				break;
			}
		}
		result.splice(insertAt, 0, id);
		placed.add(id);
	}
	return result;
}

/**
 * Move `draggedId` before/after `targetId` within `order`. Returns the new
 * array, or `undefined` when the target is not present.
 */
export function spliceSectionOrder(order: readonly string[], draggedId: string, targetId: string, position: 'before' | 'after'): string[] | undefined {
	const without = order.filter(id => id !== draggedId);
	consoleObservableLogger.debug(`spliceSectionOrder(order=${order},draggedId=${draggedId},targetId=${targetId},position=${position}): without → ${without}`);
	const targetIndex = without.indexOf(targetId);
	consoleObservableLogger.debug(`spliceSectionOrder(order=${order},draggedId=${draggedId},targetId=${targetId},position=${position}): targetIndex → ${targetIndex}`);
	if (targetIndex === -1) {
		consoleObservableLogger.debug(`>>> Entering spliceSectionOrder(order=${order},draggedId=${draggedId},targetId=${targetId},position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting spliceSectionOrder(order=${order},draggedId=${draggedId},targetId=${targetId},position=${position})`);
		return undefined;
	}
	const insertIndex = position === 'before' ? targetIndex : targetIndex + 1;
	consoleObservableLogger.debug(`spliceSectionOrder(order=${order},draggedId=${draggedId},targetId=${targetId},position=${position}): insertIndex → ${insertIndex}`);
	without.splice(insertIndex, 0, draggedId);
	return without;
}

/**
 * Merge a new order for a subset of identities (`visibleAfter`) into the full
 * persisted order. Identities not in `visibleAfter` keep their relative
 * position by staying anchored to the visible identity they previously
 * followed (or the head, if they preceded all visible identities).
 */
export function mergeSectionOrder(persisted: readonly string[], visibleAfter: readonly string[]): string[] {
	const scope = new Set(visibleAfter);
	consoleObservableLogger.debug(`mergeSectionOrder(persisted=${persisted},visibleAfter=${visibleAfter}): scope → ${scope}`);
	const head: string[] = [];
	const trailing = new Map<string, string[]>();
	consoleObservableLogger.debug(`mergeSectionOrder(persisted=${persisted},visibleAfter=${visibleAfter}): trailing → ${trailing}`);
	let lastInScope: string | undefined;
	for (const id of persisted) {
		consoleObservableLogger.debug(`>>> Entering mergeSectionOrder(persisted=${persisted},visibleAfter=${visibleAfter})`);
		if (scope.has(id)) {
			lastInScope = id;
			continue;
		}
		if (lastInScope === undefined) {
			head.push(id);
		} else {
			let arr = trailing.get(lastInScope);
			consoleObservableLogger.debug(`mergeSectionOrder(persisted=${persisted},visibleAfter=${visibleAfter}): arr → ${arr}`);
			if (!arr) {
				arr = [];
				trailing.set(lastInScope, arr);
			}
			arr.push(id);
		}
	}
	const result: string[] = [...head];
	for (const id of visibleAfter) {
		result.push(id);
		const t = trailing.get(id);
		if (t) {
			result.push(...t);
		}
	}
	return result;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) {
		consoleObservableLogger.debug(`>>> Entering arraysEqual(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting arraysEqual(a=${a},b=${b})`);
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
}

//#endregion

registerSingleton(ISessionSectionOrderService, SessionSectionOrderService, InstantiationType.Delayed);
