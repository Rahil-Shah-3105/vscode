consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Disposable, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { extUri } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { CHAT_DEBUG_ACTIVE_SESSION_IS_AGENT_HOST, CHAT_DEBUG_HAS_ACTIVE_SESSION, ChatDebugLogLevel, IChatDebugEvent, IChatDebugLogProvider, IChatDebugResolvedEventContent, IChatDebugService } from './chatDebugService.js';
import { isAgentHostTarget, localChatSessionType } from './chatSessionsService.js';
import { getChatSessionType } from './model/chatUri.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { AgentHostAgentDebugLogMaxEventsSettingId } from './promptSyntax/promptTypes.js';

/**
 * Per-session circular buffer for debug events.
 * Stores up to `capacity` events using a ring buffer.
 */
class SessionEventBuffer {
	private readonly _buffer: (IChatDebugEvent | undefined)[];
	private _head = 0;
	private _size = 0;

	constructor(readonly capacity: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(number=${number})`);
		this._buffer = new Array(capacity);
		consoleObservableLogger.debug(`<<< Exiting constructor(number=${number})`);
	}

	get size(): number {
		return this._size;
	}

	push(event: IChatDebugEvent): void {
		const idx = (this._head + this._size) % this.capacity;
		consoleObservableLogger.debug(`push(event=${event}): idx → ${idx}`);
		this._buffer[idx] = event;
		if (this._size < this.capacity) {
			consoleObservableLogger.debug(`>>> Entering push(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting push(event=${event})`);
			this._size++;
		} else {
			this._head = (this._head + 1) % this.capacity;
		}
	}

	/** Return events in insertion order. */
	toArray(): IChatDebugEvent[] {
		const result: IChatDebugEvent[] = [];
		for (let i = 0; i < this._size; i++) {
			consoleObservableLogger.debug('>>> Entering toArray()');
			const event = this._buffer[(this._head + i) % this.capacity];
			if (event) {
				result.push(event);
			}
		}
		return result;
	}

	/** Remove events matching the predicate and compact in-place. */
	removeWhere(predicate: (event: IChatDebugEvent) => boolean): void {
		let write = 0;
		for (let i = 0; i < this._size; i++) {
			const idx = (this._head + i) % this.capacity;
			consoleObservableLogger.debug(`removeWhere(predicate=${predicate}): idx → ${idx}`);
			const event = this._buffer[idx];
			if (event && predicate(event)) {
				continue;
			}
			if (write !== i) {
				const writeIdx = (this._head + write) % this.capacity;
				consoleObservableLogger.debug(`removeWhere(predicate=${predicate}): writeIdx → ${writeIdx}`);
				this._buffer[writeIdx] = event;
			}
			write++;
		}
		for (let i = write; i < this._size; i++) {
			this._buffer[(this._head + i) % this.capacity] = undefined;
		}
		this._size = write;
		consoleObservableLogger.debug(`removeWhere(predicate=${predicate}): this._size → ${this._size}`);
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._buffer.fill(undefined);
		this._head = 0;
		this._size = 0;
		consoleObservableLogger.debug(`clear(): this._size → ${this._size}`);
	}
}

export class ChatDebugServiceImpl extends Disposable implements IChatDebugService {
	declare readonly _serviceBrand: undefined;

	static readonly MAX_EVENTS_PER_SESSION = 10_000;
	static readonly MAX_SESSIONS = 5;

	/** Per-session event buffers. Ordered from oldest to newest session (LRU). */
	private readonly _sessionBuffers = new ResourceMap<SessionEventBuffer>();
	/** Ordered list of session URIs for LRU eviction. */
	private readonly _sessionOrder: URI[] = [];
	/** Per-session tracking of seen event IDs to deduplicate events
	 *  that share the same ID (e.g. subagentInvocation + userMessage
	 *  emitted from the same span). Stores id → event kind so we can
	 *  keep the richer event kind on collision. */
	private readonly _seenEventIds = new ResourceMap<Map<string, IChatDebugEvent['kind']>>();

	private readonly _onDidAddEvent = this._register(new Emitter<IChatDebugEvent>());
	readonly onDidAddEvent: Event<IChatDebugEvent> = this._onDidAddEvent.event;

	private readonly _onDidClearProviderEvents = this._register(new Emitter<URI>());
	readonly onDidClearProviderEvents: Event<URI> = this._onDidClearProviderEvents.event;

	private readonly _onDidEndSession = this._register(new Emitter<URI>());
	readonly onDidEndSession: Event<URI> = this._onDidEndSession.event;

	private readonly _onDidChangeAvailableSessionResources = this._register(new Emitter<void>());
	readonly onDidChangeAvailableSessionResources: Event<void> = this._onDidChangeAvailableSessionResources.event;

	private readonly _providers = new Set<IChatDebugLogProvider>();
	private readonly _invocationCts = new ResourceMap<CancellationTokenSource>();

	/**
	 * Sessions whose provider events should be cleared before the next batch of
	 * provider events is applied. The clear is deferred until the first new
	 * provider event actually arrives so that a provider which transiently
	 * returns nothing (e.g. an Agent Host `events.jsonl` mid-rewrite) does not
	 * wipe the events currently shown.
	 */
	private readonly _pendingProviderClear = new ResourceMap<boolean>();

	/** Events that were returned by providers (not internally logged). */
	private readonly _providerEvents = new WeakSet<IChatDebugEvent>();

	/** Session URIs created via import. */
	private readonly _importedSessions = new ResourceMap<boolean>();

	/** Session URIs reported by providers as available on disk (historical sessions). */
	private readonly _availableSessionResources: URI[] = [];
	private readonly _availableSessionResourceSet = new Set<string>();

	/** Titles for historical sessions discovered from disk. */
	private readonly _historicalSessionTitles = new ResourceMap<string>();

	/** Human-readable titles for imported sessions. */
	private readonly _importedSessionTitles = new ResourceMap<string>();

	private readonly _hasActiveSessionContextKey: IContextKey<boolean>;
	private readonly _activeSessionIsAgentHostContextKey: IContextKey<boolean>;
	private _activeSessionResource: URI | undefined;

	get activeSessionResource(): URI | undefined {
		consoleObservableLogger.debug(`>>> Entering activeSessionResource(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting activeSessionResource(value=${value})`);
		return this._activeSessionResource;
	}

	set activeSessionResource(value: URI | undefined) {
		this._activeSessionResource = value;
		this._hasActiveSessionContextKey.set(value !== undefined);
		this._activeSessionIsAgentHostContextKey.set(value ? isAgentHostTarget(getChatSessionType(value)) : false);
	}

	constructor(
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_configurationService=${_configurationService},contextKeyService=${contextKeyService})`);
		this._hasActiveSessionContextKey = CHAT_DEBUG_HAS_ACTIVE_SESSION.bindTo(contextKeyService);
		this._activeSessionIsAgentHostContextKey = CHAT_DEBUG_ACTIVE_SESSION_IS_AGENT_HOST.bindTo(contextKeyService);
		this._register(toDisposable(() => {
			this._hasActiveSessionContextKey.reset();
			this._activeSessionIsAgentHostContextKey.reset();
			consoleObservableLogger.debug(`<<< Exiting constructor(_configurationService=${_configurationService},contextKeyService=${contextKeyService})`);
		}));
	}

	/** Priority for deduplicating events with the same ID: lower = richer. */
	private static readonly _eventKindPriority: Record<string, number> = {
		subagentInvocation: 0,
		modelTurn: 1,
		toolCall: 2,
		agentResponse: 3,
		userMessage: 4,
		generic: 5,
	};

	/** Session types eligible for debug logging and provider invocation. */
	private static readonly _debugEligibleSessionTypes = new Set([
		localChatSessionType,			// local sessions
		'copilotcli',				// Copilot CLI background sessions
		'agent-host-copilotcli',		// local Agent Host Copilot CLI sessions
	]);

	private _isDebugEligibleSession(sessionResource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering _isDebugEligibleSession(sessionResource=${sessionResource})`);
		const sessionType = getChatSessionType(sessionResource);
		consoleObservableLogger.debug(`_isDebugEligibleSession(sessionResource=${sessionResource}): sessionType → ${sessionType}`);
		consoleObservableLogger.debug(`<<< Exiting _isDebugEligibleSession(sessionResource=${sessionResource})`);
		return ChatDebugServiceImpl._debugEligibleSessionTypes.has(sessionType)
			// Remote Agent Host Copilot CLI sessions use a dynamic
			// `remote-<authority>-copilotcli` scheme; see copilotCliEventsUri.ts.
			|| (sessionType.startsWith('remote-') && sessionType.endsWith('-copilotcli'))
			|| this._importedSessions.has(sessionResource);
	}

	/**
	 * The in-memory event capacity for a session. Agent host (Copilot CLI)
	 * sessions honor a dedicated, configurable cap so their (potentially large)
	 * on-disk logs can be surfaced without changing the local-session default;
	 * all other sessions use {@link ChatDebugServiceImpl.MAX_EVENTS_PER_SESSION}.
	 */
	private _capacityForSession(sessionResource: URI): number {
		if (!isAgentHostTarget(getChatSessionType(sessionResource))) {
			consoleObservableLogger.debug(`>>> Entering _capacityForSession(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _capacityForSession(sessionResource=${sessionResource})`);
			return ChatDebugServiceImpl.MAX_EVENTS_PER_SESSION;
		}
		const configured = this._configurationService.getValue<number>(AgentHostAgentDebugLogMaxEventsSettingId);
		consoleObservableLogger.debug(`_capacityForSession(sessionResource=${sessionResource}): configured → ${configured}`);
		if (typeof configured === 'number' && Number.isFinite(configured) && configured >= 1) {
			return Math.floor(configured);
		}
		return ChatDebugServiceImpl.MAX_EVENTS_PER_SESSION;
	}

	log(sessionResource: URI, name: string, details?: string, level: ChatDebugLogLevel = ChatDebugLogLevel.Info, options?: { id?: string; category?: string; parentEventId?: string }): void {
		if (!this._isDebugEligibleSession(sessionResource)) {
			consoleObservableLogger.debug(`>>> Entering log(sessionResource=${sessionResource},name=${name},details=${details},level=${level},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting log(sessionResource=${sessionResource},name=${name},details=${details},level=${level},options=${options})`);
			return;
		}
		this.addEvent({
			kind: 'generic',
			id: options?.id,
			sessionResource,
			created: new Date(),
			name,
			details,
			level,
			category: options?.category,
			parentEventId: options?.parentEventId,
		});
	}

	addEvent(event: IChatDebugEvent): void {
		// Resolve the session's buffer (if any) once, and its capacity. New
		// events during streaming target an existing buffer, so we reuse its
		// capacity and avoid re-reading configuration on the hot path.
		let buffer = this._sessionBuffers.get(event.sessionResource);
		consoleObservableLogger.debug(`addEvent(event=${event}): buffer → ${buffer}`);
		const capacity = buffer?.capacity ?? this._capacityForSession(event.sessionResource);
		consoleObservableLogger.debug(`addEvent(event=${event}): capacity → ${capacity}`);

		// Deduplicate events that share the same ID. The extension may emit
		// both a subagentInvocation and a userMessage from the same span;
		// keep the richer kind and discard the duplicate.
		if (event.id) {
			consoleObservableLogger.debug(`>>> Entering addEvent(event=${event})`);
			let seen = this._seenEventIds.get(event.sessionResource);
			if (!seen) {
				consoleObservableLogger.debug(`addEvent(event=${event}): seen → ${seen}`);
				seen = new Map();
				this._seenEventIds.set(event.sessionResource, seen);
			}
			const existingKind = seen.get(event.id);
			consoleObservableLogger.debug(`addEvent(event=${event}): existingKind → ${existingKind}`);
			if (existingKind !== undefined) {
				const priority = ChatDebugServiceImpl._eventKindPriority;
				consoleObservableLogger.debug(`addEvent(event=${event}): priority → ${priority}`);
				if ((priority[event.kind] ?? 5) >= (priority[existingKind] ?? 5)) {
					return; // existing is richer or equal; skip this event
				}
				// New event is richer — we can't remove the old one from
				// the ring buffer, but the duplicate will be filtered out
				// in getEvents(). Update the tracked kind.
			}
			seen.set(event.id, event.kind);
			// Cap the dedup map to prevent unbounded growth in long sessions.
			if (seen.size > capacity) {
				// Delete the oldest entry (first key in insertion order).
				const firstKey = seen.keys().next().value;
				consoleObservableLogger.debug(`addEvent(event=${event}): firstKey → ${firstKey}`);
				if (firstKey !== undefined) {
					seen.delete(firstKey);
				}
			consoleObservableLogger.debug(`<<< Exiting addEvent(event=${event})`);
			}
		}

		if (!buffer) {
			// Evict least-recently-used session if we are at the session cap.
			if (this._sessionOrder.length >= ChatDebugServiceImpl.MAX_SESSIONS) {
				const evicted = this._sessionOrder.shift()!;
				consoleObservableLogger.debug(`addEvent(event=${event}): evicted → ${evicted}`);
				this._evictSession(evicted);
			}
			buffer = new SessionEventBuffer(capacity);
			this._sessionBuffers.set(event.sessionResource, buffer);
			this._sessionOrder.push(event.sessionResource);
		} else {
			// Move to end of LRU order so actively-used sessions are not evicted.
			// Fast-path: during streaming/backfill all events target the same
			// session which is already at the tail — skip the linear scan.
			const last = this._sessionOrder.length - 1;
			if (last < 0 || !extUri.isEqual(this._sessionOrder[last], event.sessionResource)) {
				const idx = this._sessionOrder.findIndex(u => extUri.isEqual(u, event.sessionResource));
				consoleObservableLogger.debug(`addEvent(event=${event}): idx → ${idx}`);
				if (idx !== -1 && idx !== last) {
					this._sessionOrder.splice(idx, 1);
					this._sessionOrder.push(event.sessionResource);
				}
			}
		}
		buffer.push(event);
		this._onDidAddEvent.fire(event);
	}

	addProviderEvent(event: IChatDebugEvent): void {
		// If a re-invocation is pending for this session, clear the previously
		// loaded provider events now that fresh data has actually arrived. This
		// is deferred (rather than done up front in invokeProviders) so that a
		// provider which returns nothing this cycle keeps the current events.
		if (this._pendingProviderClear.has(event.sessionResource)) {
			consoleObservableLogger.debug(`>>> Entering addProviderEvent(event=${event})`);
			this._pendingProviderClear.delete(event.sessionResource);
			consoleObservableLogger.debug(`<<< Exiting addProviderEvent(event=${event})`);
			this._clearProviderEvents(event.sessionResource);
		}
		this._providerEvents.add(event);
		this.addEvent(event);
	}

	getEvents(sessionResource?: URI): readonly IChatDebugEvent[] {
		if (sessionResource) {
			consoleObservableLogger.debug(`>>> Entering getEvents(sessionResource=${sessionResource})`);
			const buffer = this._sessionBuffers.get(sessionResource);
			if (!buffer) {
				consoleObservableLogger.debug(`getEvents(sessionResource=${sessionResource}): buffer → ${buffer}`);
				return [];
			}
			let result = buffer.toArray();
			consoleObservableLogger.debug(`getEvents(sessionResource=${sessionResource}): result → ${result}`);
			// Sort only when the buffer is not in chronological order,
			// which can happen when events arrive out of order (e.g.
			// tail-first backfill). When events arrive in
			// order (the common case) the check is O(n) with no sort.
			if (!this._isSorted(result)) {
				result.sort((a, b) => a.created.getTime() - b.created.getTime());
			}
			// Deduplicate: when multiple events share the same ID (e.g.
			// subagentInvocation + userMessage from the same span), keep
			// the one with the richest kind.
			result = this._deduplicateEvents(result);
			consoleObservableLogger.debug(`<<< Exiting getEvents(sessionResource=${sessionResource})`);
			return result;
		}

		// Cross-session query: merge all buffers and sort to interleave.
		const result: IChatDebugEvent[] = [];
		for (const buffer of this._sessionBuffers.values()) {
			result.push(...buffer.toArray());
		}
		result.sort((a, b) => a.created.getTime() - b.created.getTime());
		return result;
	}

	private _isSorted(events: IChatDebugEvent[]): boolean {
		for (let i = 1; i < events.length; i++) {
			consoleObservableLogger.debug(`>>> Entering _isSorted(events=${events})`);
			if (events[i].created.getTime() < events[i - 1].created.getTime()) {
				return false;
			consoleObservableLogger.debug(`<<< Exiting _isSorted(events=${events})`);
			}
		}
		return true;
	}

	private _deduplicateEvents(events: IChatDebugEvent[]): IChatDebugEvent[] {
		const seen = new Map<string, number>(); // id → index in result
		consoleObservableLogger.debug(`_deduplicateEvents(events=${events}): seen → ${seen}`);
		const priority = ChatDebugServiceImpl._eventKindPriority;
		consoleObservableLogger.debug(`_deduplicateEvents(events=${events}): priority → ${priority}`);
		const result: IChatDebugEvent[] = [];
		for (const event of events) {
			consoleObservableLogger.debug(`>>> Entering _deduplicateEvents(events=${events})`);
			if (!event.id) {
				result.push(event);
				continue;
			}
			const existingIdx = seen.get(event.id);
			if (existingIdx === undefined) {
				seen.set(event.id, result.length);
				result.push(event);
			} else {
				const existing = result[existingIdx];
				if ((priority[event.kind] ?? 5) < (priority[existing.kind] ?? 5)) {
					result[existingIdx] = event;
				}
			}
		}
		return result;
	}

	getSessionResources(): readonly URI[] {
		consoleObservableLogger.debug('>>> Entering getSessionResources()');
		consoleObservableLogger.debug('<<< Exiting getSessionResources()');
		return [...this._sessionOrder];
	}

	clear(): void {
		this._sessionBuffers.clear();
		this._sessionOrder.length = 0;
		this._seenEventIds.clear();
		this._importedSessions.clear();
		this._importedSessionTitles.clear();
		this._availableSessionResources.length = 0;
		this._availableSessionResourceSet.clear();
		this._historicalSessionTitles.clear();
	}

	/** Remove all ancillary state for an evicted session. */
	private _evictSession(sessionResource: URI): void {
		this._sessionBuffers.delete(sessionResource);
		this._seenEventIds.delete(sessionResource);
		this._importedSessions.delete(sessionResource);
		this._importedSessionTitles.delete(sessionResource);
		const cts = this._invocationCts.get(sessionResource);
		consoleObservableLogger.debug(`_evictSession(sessionResource=${sessionResource}): cts → ${cts}`);
		if (cts) {
			consoleObservableLogger.debug(`>>> Entering _evictSession(sessionResource=${sessionResource})`);
			cts.cancel();
			cts.dispose();
			this._invocationCts.delete(sessionResource);
			consoleObservableLogger.debug(`<<< Exiting _evictSession(sessionResource=${sessionResource})`);
		}
	}

	registerProvider(provider: IChatDebugLogProvider): IDisposable {
		this._providers.add(provider);

		// Invoke the new provider for all sessions that already have active
		// pipelines. This handles the case where invokeProviders() was called
		// before this provider was registered (e.g. extension activated late).
		for (const [sessionResource, cts] of this._invocationCts) {
			consoleObservableLogger.debug(`>>> Entering registerProvider(provider=${provider})`);
			if (!cts.token.isCancellationRequested) {
				this._invokeProvider(provider, sessionResource, cts.token).catch(onUnexpectedError);
				consoleObservableLogger.error(`Exception in registerProvider(provider=${provider}): ${(onUnexpectedError as Error).message}`, onUnexpectedError);
			consoleObservableLogger.debug(`<<< Exiting registerProvider(provider=${provider})`);
			}
		}

		return toDisposable(() => {
			this._providers.delete(provider);
		});
	}

	hasInvokedProviders(sessionResource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering hasInvokedProviders(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting hasInvokedProviders(sessionResource=${sessionResource})`);
		return this._invocationCts.has(sessionResource);
	}

	async invokeProviders(sessionResource: URI): Promise<void> {

		if (!this._isDebugEligibleSession(sessionResource)) {
			consoleObservableLogger.debug(`>>> Entering invokeProviders(sessionResource=${sessionResource})`);
			consoleObservableLogger.error(`Exception in invokeProviders(sessionResource=${sessionResource}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting invokeProviders(sessionResource=${sessionResource})`);
			return;
		}
		// Cancel only the previous invocation for THIS session, not others.
		// Each session has its own pipeline so events from multiple sessions
		// can be streamed concurrently.
		const existingCts = this._invocationCts.get(sessionResource);
		consoleObservableLogger.debug(`invokeProviders(sessionResource=${sessionResource}): existingCts → ${existingCts}`);
		if (existingCts) {
			existingCts.cancel();
			existingCts.dispose();
		}

		// Mark provider events for this session to be cleared before the next
		// batch is applied. The clear is deferred to addProviderEvent so that a
		// provider returning nothing this cycle preserves the current events;
		// see _pendingProviderClear.
		this._pendingProviderClear.set(sessionResource, true);

		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`invokeProviders(sessionResource=${sessionResource}): cts → ${cts}`);
		this._invocationCts.set(sessionResource, cts);

		try {
			const promises = [...this._providers].map(provider =>
				this._invokeProvider(provider, sessionResource, cts.token)
			);
			await Promise.allSettled(promises);
		} catch (err) {
			onUnexpectedError(err);
		}
		// Note: do NOT dispose the CTS here - the token is used by the
		// extension-side progress pipeline which stays alive for streaming.
		// It will be cancelled+disposed when re-invoking the same session
		// or when the service is disposed.
	}

	private async _invokeProvider(provider: IChatDebugLogProvider, sessionResource: URI, token: CancellationToken): Promise<void> {
		try {
			const events = await provider.provideChatDebugLog(sessionResource, token);
			if (events) {
				// Yield to the event loop periodically so the UI stays
				// responsive when a provider returns a large batch of events
				// (e.g. importing a multi-MB log file).
				const BATCH_SIZE = 500;
				for (let i = 0; i < events.length; i++) {
					if (token.isCancellationRequested) {
						break;
					}
					this.addProviderEvent({
						...events[i],
						sessionResource: events[i].sessionResource ?? sessionResource,
					});
					if (i > 0 && i % BATCH_SIZE === 0) {
						await timeout(0);
					}
				}
			}
		} catch (err) {
			onUnexpectedError(err);
		}
	}

	endSession(sessionResource: URI): void {
		const cts = this._invocationCts.get(sessionResource);
		if (cts) {
			consoleObservableLogger.debug(`>>> Entering endSession(sessionResource=${sessionResource})`);
			cts.cancel();
			cts.dispose();
			this._invocationCts.delete(sessionResource);
		}
		this._onDidEndSession.fire(sessionResource);
	}

	private _clearProviderEvents(sessionResource: URI): void {
		const buffer = this._sessionBuffers.get(sessionResource);
		consoleObservableLogger.debug(`_clearProviderEvents(sessionResource=${sessionResource}): buffer → ${buffer}`);
		if (buffer) {
			consoleObservableLogger.debug(`>>> Entering _clearProviderEvents(sessionResource=${sessionResource})`);
			// Provider events are typically the vast majority (90%+).
			// Instead of iterating to remove them, extract the few core
			// events, clear the buffer, and re-add them.
			const coreEvents = buffer.toArray().filter(e => !this._providerEvents.has(e));
			consoleObservableLogger.debug(`_clearProviderEvents(sessionResource=${sessionResource}): coreEvents → ${coreEvents}`);
			buffer.clear();
			for (const e of coreEvents) {
				buffer.push(e);
			consoleObservableLogger.debug(`<<< Exiting _clearProviderEvents(sessionResource=${sessionResource})`);
			}
		}
		// Reset dedup tracking so re-invoked provider events are accepted
		this._seenEventIds.delete(sessionResource);
		this._onDidClearProviderEvents.fire(sessionResource);
	}

	async resolveEvent(eventId: string): Promise<IChatDebugResolvedEventContent | undefined> {
		for (const provider of this._providers) {
			consoleObservableLogger.debug(`>>> Entering resolveEvent(eventId=${eventId})`);
			if (provider.resolveChatDebugLogEvent) {
				try {
					const resolved = await provider.resolveChatDebugLogEvent(eventId, CancellationToken.None);
					consoleObservableLogger.debug(`resolveEvent(eventId=${eventId}): resolved → ${resolved}`);
					if (resolved !== undefined) {
						return resolved;
					}
				} catch (err) {
					consoleObservableLogger.error(`Exception in resolveEvent(eventId=${eventId}): ${(err as Error).message}`, err);
					onUnexpectedError(err);
				}
			consoleObservableLogger.debug(`<<< Exiting resolveEvent(eventId=${eventId})`);
			}
		}
		return undefined;
	}

	isCoreEvent(event: IChatDebugEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering isCoreEvent(event=${event})`);
		consoleObservableLogger.debug(`<<< Exiting isCoreEvent(event=${event})`);
		return !this._providerEvents.has(event);
	}

	setImportedSessionTitle(sessionResource: URI, title: string): void {
		consoleObservableLogger.debug(`>>> Entering setImportedSessionTitle(sessionResource=${sessionResource},title=${title})`);
		this._importedSessionTitles.set(sessionResource, title);
		consoleObservableLogger.debug(`<<< Exiting setImportedSessionTitle(sessionResource=${sessionResource},title=${title})`);
	}

	getImportedSessionTitle(sessionResource: URI): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getImportedSessionTitle(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getImportedSessionTitle(sessionResource=${sessionResource})`);
		return this._importedSessionTitles.get(sessionResource);
	}

	addAvailableSessionResources(resources: readonly { uri: URI; title?: string }[]): void {
		let added = false;
		consoleObservableLogger.debug(`addAvailableSessionResources(resources=${resources}): added → ${added}`);
		for (const { uri, title } of resources) {
			consoleObservableLogger.debug(`>>> Entering addAvailableSessionResources(resources=${resources})`);
			const key = uri.toString();
			if (!this._availableSessionResourceSet.has(key)) {
				consoleObservableLogger.warn(`addAvailableSessionResources(resources=${resources}): key → ${key}`);
				this._availableSessionResourceSet.add(key);
				this._availableSessionResources.push(uri);
				added = true;
			}
			if (title) {
				this._historicalSessionTitles.set(uri, title);
			consoleObservableLogger.debug(`<<< Exiting addAvailableSessionResources(resources=${resources})`);
			}
		}
		if (added) {
			this._onDidChangeAvailableSessionResources.fire();
		}
	}

	/** Lazy fetchers for available sessions from providers. Each is invoked at most once. */
	private readonly _availableSessionsFetchers = new Set<{ readonly fetcher: (token: CancellationToken) => Promise<{ uri: URI; title?: string }[]>; started: boolean }>();
	private _availableSessionsRequested = false;

	getAvailableSessionResources(): readonly URI[] {
		// Trigger lazy fetch when both a fetcher is registered and this getter is called.
		this._availableSessionsRequested = true;
		this._tryFetchAvailableSessions();
		consoleObservableLogger.debug(`getAvailableSessionResources(): this._availableSessionsRequested → ${this._availableSessionsRequested}`);

		const known = new Set(this._sessionOrder.map(u => u.toString()));
		consoleObservableLogger.debug(`getAvailableSessionResources(): known → ${known}`);
		const result = [...this._sessionOrder];
		for (const uri of this._availableSessionResources) {
			consoleObservableLogger.debug('>>> Entering getAvailableSessionResources()');
			if (!known.has(uri.toString())) {
				known.add(uri.toString());
				result.push(uri);
			}
		}
		return result;
	}

	registerAvailableSessionsFetcher(fetcher: (token: CancellationToken) => Promise<{ uri: URI; title?: string }[]>): IDisposable {
		const entry = { fetcher, started: false };
		this._availableSessionsFetchers.add(entry);
		// If the UI already requested sessions before the fetcher was registered, fetch now.
		this._tryFetchAvailableSessions();
		return toDisposable(() => this._availableSessionsFetchers.delete(entry));
	}

	private _tryFetchAvailableSessions(): void {
		if (!this._availableSessionsRequested) {
			consoleObservableLogger.debug('>>> Entering _tryFetchAvailableSessions()');
			consoleObservableLogger.error('Exception in _tryFetchAvailableSessions():', (onUnexpectedError as Error).message, onUnexpectedError);
			consoleObservableLogger.debug('<<< Exiting _tryFetchAvailableSessions()');
			return;
		}
		for (const entry of this._availableSessionsFetchers) {
			if (entry.started) {
				continue;
			}
			entry.started = true;
			// Fire-and-forget: don't block the caller.
			entry.fetcher(CancellationToken.None).then(entries => {
				if (entries.length > 0) {
					this.addAvailableSessionResources(entries);
				}
			}).catch(onUnexpectedError);
		}
	}

	getHistoricalSessionTitle(sessionResource: URI): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getHistoricalSessionTitle(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getHistoricalSessionTitle(sessionResource=${sessionResource})`);
		return this._historicalSessionTitles.get(sessionResource);
	}

	async exportLog(sessionResource: URI): Promise<Uint8Array | undefined> {
		for (const provider of this._providers) {
			consoleObservableLogger.debug(`>>> Entering exportLog(sessionResource=${sessionResource})`);
			if (provider.provideChatDebugLogExport) {
				try {
					const data = await provider.provideChatDebugLogExport(sessionResource, CancellationToken.None);
					consoleObservableLogger.debug(`exportLog(sessionResource=${sessionResource}): data → ${data}`);
					if (data !== undefined) {
						return data;
					}
				} catch (err) {
					consoleObservableLogger.error(`Exception in exportLog(sessionResource=${sessionResource}): ${(err as Error).message}`, err);
					onUnexpectedError(err);
				}
			consoleObservableLogger.debug(`<<< Exiting exportLog(sessionResource=${sessionResource})`);
			}
		}
		return undefined;
	}

	async importLog(data: Uint8Array): Promise<URI | undefined> {
		for (const provider of this._providers) {
			consoleObservableLogger.debug(`>>> Entering importLog(data=${data})`);
			if (provider.resolveChatDebugLogImport) {
				try {
					const sessionUri = await provider.resolveChatDebugLogImport(data, CancellationToken.None);
					consoleObservableLogger.debug(`importLog(data=${data}): sessionUri → ${sessionUri}`);
					if (sessionUri !== undefined) {
						this._importedSessions.set(sessionUri, true);
						return sessionUri;
					}
				} catch (err) {
					consoleObservableLogger.error(`Exception in importLog(data=${data}): ${(err as Error).message}`, err);
					onUnexpectedError(err);
				}
			consoleObservableLogger.debug(`<<< Exiting importLog(data=${data})`);
			}
		}
		return undefined;
	}

	override dispose(): void {
		for (const cts of this._invocationCts.values()) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			cts.cancel();
			consoleObservableLogger.debug('<<< Exiting dispose()');
			cts.dispose();
		}
		this._invocationCts.clear();
		this.clear();
		this._providers.clear();
		super.dispose();
	}
}
