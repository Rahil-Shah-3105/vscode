consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap, IDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable, ISettableObservable, ITransaction, autorun, derived, observableValue, transaction } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { IActiveSession } from '../common/sessionsManagement.js';
import { ChatInteractivity, ChatOriginKind, IChat, ISession, SessionStatus } from '../common/session.js';

/**
 * Wraps an {@link ISession} with an active chat observable to form an
 * {@link IActiveSession}. Delegates all {@link ISession} property accesses
 * to the wrapped session so the active session always reflects the latest
 * session state without a stale shallow copy.
 *
 * One instance exists per session currently in the visibility model
 * (active, transient, or sticky). Each instance owns its own active-chat
 * observable so visible-but-not-active sessions retain their per-session
 * chat selection.
 */
export class VisibleSession extends Disposable implements IActiveSession {

	private readonly _isCreated;
	readonly isCreated: IObservable<boolean>;

	private readonly _sticky = observableValue<boolean>('activeSessionSticky', false);
	readonly sticky: IObservable<boolean> = this._sticky;

	private readonly _activeChat: ISettableObservable<IChat>;
	readonly activeChat: IObservable<IChat>;

	/**
	 * Model and mode are scoped to the active chat so the Agents window pickers
	 * read and write the selection of the currently focused chat, not the
	 * session/default chat. Sessions with multiple peer chats keep an
	 * independent model/agent per chat.
	 */
	private readonly _activeChatModelId: IObservable<string | undefined>;
	private readonly _activeChatMode: IObservable<{ readonly id: string; readonly kind: string } | undefined>;

	/** Resource strings of chats that have been closed (hidden from the tab strip). */
	private readonly _closedChatUris: ISettableObservable<ReadonlySet<string>>;
	/**
	 * Resource strings of subagent (tool-origin) chats the user explicitly opened,
	 * so they surface as tabs. Subagents are hidden from the tab strip by default;
	 * this set is not persisted, so they revert to hidden on reload.
	 */
	private readonly _shownSubagentUris: ISettableObservable<ReadonlySet<string>>;
	/** Append-only list tracking close order; last element is the most recently closed. */
	private readonly _closedChatOrder: IChat[] = [];
	readonly openChats: IObservable<readonly IChat[]>;
	readonly closedChats: IObservable<readonly IChat[]>;
	readonly visibleChatTabs: IObservable<readonly IChat[]>;
	readonly shouldShowChatTabs: IObservable<boolean>;

	constructor(
		private readonly _session: ISession,
		initialChat: IChat,
		initialClosedChatUris?: Iterable<string>,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_session=${_session},initialChat=${initialChat},initialClosedChatUris=${initialClosedChatUris})`);
		this._activeChat = observableValue<IChat>(`activeChat-${_session.sessionId}`, initialChat);
		this.activeChat = this._activeChat;

		this._activeChatModelId = derived(this, reader => this._activeChat.read(reader).modelId.read(reader));
		consoleObservableLogger.debug(`constructor(_session=${_session},initialChat=${initialChat},initialClosedChatUris=${initialClosedChatUris}): this.activeChat → ${this.activeChat}`);
		this._activeChatMode = derived(this, reader => this._activeChat.read(reader).mode.read(reader));

		// Seed the closed set from persisted state, but never hide the chat that
		// is being restored as active, nor the main chat (which can never be
		// closed and must always remain in the tab strip).
		const seed = new Set(initialClosedChatUris);
		consoleObservableLogger.debug(`constructor(_session=${_session},initialChat=${initialChat},initialClosedChatUris=${initialClosedChatUris}): seed → ${seed}`);
		seed.delete(_session.mainChat.get().resource.toString());
		const activeUri = initialChat?.resource.toString();
		consoleObservableLogger.debug(`constructor(_session=${_session},initialChat=${initialChat},initialClosedChatUris=${initialClosedChatUris}): activeUri → ${activeUri}`);
		if (activeUri) {
			seed.delete(activeUri);
		}
		this._closedChatUris = observableValue<ReadonlySet<string>>('closedChatUris', seed);

		// Subagents are hidden by default; if the restored active chat is one,
		// surface its tab so the session opens where the user left off.
		const shownSubagents = new Set<string>();
		consoleObservableLogger.debug(`constructor(_session=${_session},initialChat=${initialChat},initialClosedChatUris=${initialClosedChatUris}): shownSubagents → ${shownSubagents}`);
		if (initialChat?.origin?.kind === ChatOriginKind.Tool) {
			shownSubagents.add(initialChat.resource.toString());
		}
		this._shownSubagentUris = observableValue<ReadonlySet<string>>('shownSubagentUris', shownSubagents);

		this._isCreated = _session.status.map(status => status !== SessionStatus.Untitled);
		this.isCreated = this._isCreated;

		this.openChats = derived(this, reader => {
			const closed = this._closedChatUris.read(reader);
			const chats = this._session.chats.read(reader);
			// Hidden chats are internal workers that must never be surfaced in the
			// conversation tab strip; closed chats are user-dismissed.
			return chats.filter(c =>
				c.interactivity.read(reader) !== ChatInteractivity.Hidden &&
				!closed.has(c.resource.toString()));
		});
		consoleObservableLogger.debug(`constructor(_session=${_session},initialChat=${initialChat},initialClosedChatUris=${initialClosedChatUris}): this.isCreated → ${this.isCreated}`);
		this.closedChats = derived(this, reader => {
			const closed = this._closedChatUris.read(reader);
			if (closed.size === 0) {
				return [];
			}
			return this._session.chats.read(reader).filter(c => closed.has(c.resource.toString()));
		});
		// Tab strip contents: the open chats in the provider's order, with subagent
		// (tool-origin) chats hidden by default. A subagent surfaces as a tab only
		// once explicitly opened (e.g. from the Conversations menu), tracked in
		// `_shownSubagentUris`. Hidden and closed chats are excluded by `openChats`.
		this.visibleChatTabs = derived(this, reader => {
			const shownSubagents = this._shownSubagentUris.read(reader);
			return this.openChats.read(reader).filter(c =>
				c.origin?.kind !== ChatOriginKind.Tool ||
				shownSubagents.has(c.resource.toString()));
		});
		// Shown only when there is more than one chat actually showing as a tab.
		// A single visible tab (even if other chats are closed, or its title
		// diverged from the session title, or subagents exist) always hides the
		// strip; the Conversations menu surfaces in the session header instead.
		this.shouldShowChatTabs = derived(this, reader => {
			return this.visibleChatTabs.read(reader).length > 1;
		});
	}

	setActiveChat(chat: IChat): void {
		consoleObservableLogger.debug(`>>> Entering setActiveChat(chat=${chat})`);
		this._activeChat.set(chat, undefined);
		consoleObservableLogger.debug(`<<< Exiting setActiveChat(chat=${chat})`);
		consoleObservableLogger.debug(`>>> Entering setActiveChat(session=${session},chat=${chat})`);
		consoleObservableLogger.debug(`<<< Exiting setActiveChat(session=${session},chat=${chat})`);
	}

	closeChat(chat: IChat): void {
		const chatUri = chat.resource.toString();
		consoleObservableLogger.debug(`closeChat(chat=${chat}): chatUri → ${chatUri}`);
		// The main chat represents the session itself and is never closed.
		if (chatUri === this._session.mainChat.get().resource.toString()) {
			consoleObservableLogger.debug(`>>> Entering closeChat(chat=${chat})`);
			return;
		}
		// Closing a subagent (tool-origin) tab just hides it again; it stays
		// reachable from the Conversations menu and is not added to the
		// reopenable closed set.
		if (chat.origin?.kind === ChatOriginKind.Tool) {
			const shown = this._shownSubagentUris.get();
			consoleObservableLogger.debug(`closeChat(chat=${chat}): shown → ${shown}`);
			if (!shown.has(chatUri)) {
				return;
			}
			const nextShown = new Set(shown);
			consoleObservableLogger.debug(`closeChat(chat=${chat}): nextShown → ${nextShown}`);
			nextShown.delete(chatUri);
			transaction(tx => {
				this._shownSubagentUris.set(nextShown, tx);
				if (this._activeChat.get().resource.toString() === chatUri) {
					this._activeChat.set(this._defaultActiveChat(this._closedChatUris.get(), nextShown), tx);
				}
			});
			return;
		}
		const closed = this._closedChatUris.get();
		consoleObservableLogger.debug(`closeChat(chat=${chat}): closed → ${closed}`);
		if (closed.has(chatUri)) {
			return;
		}
		const next = new Set(closed);
		consoleObservableLogger.debug(`closeChat(chat=${chat}): next → ${next}`);
		next.add(chatUri);
		this._closedChatOrder.push(chat);
		transaction(tx => {
			this._closedChatUris.set(next, tx);
			// If the closed chat was active, fall back to another visible tab.
			if (this._activeChat.get().resource.toString() === chatUri) {
				this._activeChat.set(this._defaultActiveChat(next, this._shownSubagentUris.get()), tx);
			}
		});
		consoleObservableLogger.debug(`>>> Entering closeChat(session=${session},chat=${chat})`);
		consoleObservableLogger.debug(`<<< Exiting closeChat(chat=${chat})`);
	}

	openChat(chat: IChat): void {
		// Opening a subagent (tool-origin) chat surfaces it as a tab.
		if (chat.origin?.kind === ChatOriginKind.Tool) {
			consoleObservableLogger.debug(`>>> Entering openChat(chat=${chat})`);
			const shown = this._shownSubagentUris.get();
			if (shown.has(chat.resource.toString())) {
				consoleObservableLogger.debug(`openChat(chat=${chat}): shown → ${shown}`);
				return;
			}
			const next = new Set(shown);
			consoleObservableLogger.debug(`openChat(chat=${chat}): next → ${next}`);
			next.add(chat.resource.toString());
			this._shownSubagentUris.set(next, undefined);
			return;
		}
		const closed = this._closedChatUris.get();
		consoleObservableLogger.debug(`openChat(chat=${chat}): closed → ${closed}`);
		if (!closed.has(chat.resource.toString())) {
			return;
		}
		const next = new Set(closed);
		next.delete(chat.resource.toString());
		this._closedChatUris.set(next, undefined);
		const idx = this._closedChatOrder.findLastIndex(c => c.resource.toString() === chat.resource.toString());
		consoleObservableLogger.debug(`openChat(chat=${chat}): idx → ${idx}`);
		if (idx !== -1) {
			this._closedChatOrder.splice(idx, 1);
		}
		consoleObservableLogger.debug(`>>> Entering openChat(session=${session},chat=${chat})`);
		consoleObservableLogger.debug(`<<< Exiting openChat(chat=${chat})`);
	}

	/**
	 * Pick the active chat to fall back to when the current one is closed: the
	 * last chat that would appear as a visible tab given the closed and shown-
	 * subagent sets, or the main chat.
	 */
	private _defaultActiveChat(closed: ReadonlySet<string>, shownSubagents: ReadonlySet<string>): IChat {
		consoleObservableLogger.debug(`>>> Entering _defaultActiveChat(closed=${closed},shownSubagents=${shownSubagents})`);
		const candidates = this._session.chats.get().filter(c =>
			c.interactivity.get() !== ChatInteractivity.Hidden &&
			!closed.has(c.resource.toString()) &&
			(c.origin?.kind !== ChatOriginKind.Tool || shownSubagents.has(c.resource.toString())));
		consoleObservableLogger.debug(`_defaultActiveChat(closed=${closed},shownSubagents=${shownSubagents}): candidates → ${candidates}`);
		return candidates[candidates.length - 1] ?? this._session.mainChat.get();
	}

	get lastClosedChat(): IChat | undefined {
		// Filter out stale entries whose chat has since been deleted from the session.
		const currentChats = this._session.chats.get();
		const closed = this._closedChatUris.get();
		for (let i = this._closedChatOrder.length - 1; i >= 0; i--) {
			const chat = this._closedChatOrder[i];
			const uri = chat.resource.toString();
			if (closed.has(uri) && currentChats.some(c => c.resource.toString() === uri)) {
				return chat;
			}
		}
		return undefined;
	}

	setSticky(value: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setSticky(value=${value})`);
		this._sticky.set(value, undefined);
		consoleObservableLogger.debug(`<<< Exiting setSticky(value=${value})`);
	}

	/** Register a disposable that lives as long as this wrapper. */
	addDisposable(disposable: IDisposable): IDisposable {
		consoleObservableLogger.debug(`>>> Entering addDisposable(disposable=${disposable})`);
		consoleObservableLogger.debug(`<<< Exiting addDisposable(disposable=${disposable})`);
		return this._register(disposable);
	}

	get sessionId() { return this._session.sessionId; }
	get resource() { return this._session.resource; }
	get providerId() { return this._session.providerId; }
	get sessionType() { return this._session.sessionType; }
	get icon() { return this._session.icon; }
	get createdAt() { return this._session.createdAt; }
	get workspace() { return this._session.workspace; }
	get hasGitRepository() { return this._session.hasGitRepository; }
	get worktreePending() { return this._session.worktreePending; }
	get isQuickChat() { return this._session.isQuickChat; }
	get isAutomation() { return this._session.isAutomation; }
	get isExternal() { return this._session.isExternal; }
	get title() { return this._session.title; }
	get updatedAt() { return this._session.updatedAt; }
	get status() { return this._session.status; }
	get completedStateIcon() { return this._session.completedStateIcon; }
	get changesSummary() { return this._session.changesSummary; }
	get changesets() { return this._session.changesets; }
	get changes() { return this._session.changes; }
	get externalChanges() { return this._session.externalChanges; }
	get modelId() { return this._activeChatModelId; }
	get mode() { return this._activeChatMode; }
	get loading() { return this._session.loading; }
	get isArchived() { return this._session.isArchived; }
	get isRead() { return this._session.isRead; }
	get description() { return this._session.description; }
	get lastTurnEnd() { return this._session.lastTurnEnd; }
	get chats() { return this._session.chats; }
	get mainChat() { return this._session.mainChat; }
	get capabilities() { return this._session.capabilities; }

	/** The wrapped session, which outlives this wrapper. */
	get session(): ISession { return this._session; }
}

/**
 * Lightweight {@link ISession} adapter that delegates every property to a
 * wrapped session but exposes a different {@link ISession.resource} value.
 *
 * Used as a transient session instance during the create-chat / send-request
 * transition, so the visibility model can reflect the new chat resource on
 * the same grid slot before the provider has produced a final session.
 */
class ResourceOverrideSession implements ISession {

	constructor(
		private readonly _session: ISession,
		readonly resource: URI,
	) { }

	get sessionId() { return this._session.sessionId; }
	get providerId() { return this._session.providerId; }
	get sessionType() { return this._session.sessionType; }
	get icon() { return this._session.icon; }
	get createdAt() { return this._session.createdAt; }
	get workspace() { return this._session.workspace; }
	get hasGitRepository() { return this._session.hasGitRepository; }
	get worktreePending() { return this._session.worktreePending; }
	get isQuickChat() { return this._session.isQuickChat; }
	get isAutomation() { return this._session.isAutomation; }
	get isExternal() { return this._session.isExternal; }
	get title() { return this._session.title; }
	get updatedAt() { return this._session.updatedAt; }
	get status() { return this._session.status; }
	get completedStateIcon() { return this._session.completedStateIcon; }
	get changesSummary() { return this._session.changesSummary; }
	get changes() { return this._session.changes; }
	get changesets() { return this._session.changesets; }
	get externalChanges() { return this._session.externalChanges; }
	get modelId() { return this._session.modelId; }
	get mode() { return this._session.mode; }
	get loading() { return this._session.loading; }
	get isArchived() { return this._session.isArchived; }
	get isRead() { return this._session.isRead; }
	get description() { return this._session.description; }
	get lastTurnEnd() { return this._session.lastTurnEnd; }
	get chats() { return this._session.chats; }
	get mainChat() { return this._session.mainChat; }
	get capabilities() { return this._session.capabilities; }
}

/**
 * Sentinel used to distinguish "no slot tracked" from the empty slot
 * (which is itself represented by `undefined` in the visible list).
 */
const NO_RECENT = Symbol('no-recent');

/**
 * Encapsulates the visibility model used by the
 * {@link SessionsManagementService}.
 *
 * The model tracks:
 * - The currently active session.
 * - An ordered list of slots to display in the sessions part's grid. A slot
 *   is either a session id (string) or `undefined` (the "empty" / new-session
 *   placeholder). At most one slot may be `undefined` at a time.
 * - A "sticky" set: sessions the user has explicitly pinned. Non-sticky
 *   sessions also live in the grid but get replaced when new sessions open.
 *   The empty slot is always non-sticky.
 *
 * Each tracked session has a single {@link VisibleSession} wrapper owned by
 * this class. Wrappers are disposed automatically when their session leaves
 * the visibility model.
 */
export class VisibleSessions extends Disposable {

	private readonly _activeSession = observableValue<IActiveSession | undefined>(this, undefined);
	readonly activeSession: IObservable<IActiveSession | undefined> = this._activeSession;

	/**
	 * Whether the most recent active-session change asked to preserve keyboard
	 * focus (i.e. show the session without moving focus into it). Always set in
	 * the **same transaction** as {@link _activeSession} via
	 * {@link _setActiveSession} so the pair can never go stale, and read
	 * reactively by the consumer that drives focus.
	 */
	private readonly _activePreserveFocus = observableValue<boolean>(this, false);
	readonly activePreserveFocus: IObservable<boolean> = this._activePreserveFocus;

	private readonly _visibleSessions = observableValue<readonly (IActiveSession | undefined)[]>(this, [undefined]);
	readonly visibleSessions: IObservable<readonly (IActiveSession | undefined)[]> = this._visibleSessions;

	private readonly _wrappers = this._register(new DisposableMap<string, VisibleSession>());
	/**
	 * Ordered slot ids in the grid (left-to-right). Each entry is either a
	 * session id or `undefined` (the empty slot). The invariant is that at
	 * most one entry is `undefined` at any time.
	 */
	private _visibleList: (string | undefined)[] = [];
	/** Subset of {@link _visibleList} the user has marked sticky. */
	private readonly _stickyIds = new Set<string>();
	/**
	 * Slot id of the most recently opened (or toggled-to-non-sticky) entry in
	 * the grid. Used to choose which non-sticky slot to replace when opening a
	 * new session while the active one is sticky.
	 * - `NO_RECENT` means none is tracked.
	 * - `undefined` refers to the empty slot.
	 * - A string refers to that session id.
	 */
	private _mostRecentNonStickySlot: string | undefined | typeof NO_RECENT = NO_RECENT;

	/**
	 * @param _onSlotReplaced Reports a session that left the grid because a
	 * newly opened slot took its place, with the slot state it lost. Explicit
	 * removals ({@link removeMany}) and grid restores are not reported.
	 */
	constructor(
		private readonly _resolveInitialChat: (session: ISession) => IChat,
		private readonly _resolveInitialClosedChats: (session: ISession) => Iterable<string>,
		private readonly _onSlotReplaced: (replaced: ISession, index: number, sticky: boolean, replacedBySessionId: string | undefined) => void,
		@IUriIdentityService private readonly _uriIdentityService: IUriIdentityService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_resolveInitialChat=${_resolveInitialChat},_resolveInitialClosedChats=${_resolveInitialClosedChats},_onSlotReplaced=${_onSlotReplaced},_uriIdentityService=${_uriIdentityService})`);
	}

	/**
	 * Set the active session together with its preserve-focus intent in a
	 * single transaction. Routing every active-session change through here
	 * guarantees the two observables are always consistent and that the intent
	 * never goes stale (callers that do not preserve focus pass `false`).
	 */
	private _setActiveSession(session: IActiveSession | undefined, preserveFocus: boolean, tsx: ITransaction): void {
		consoleObservableLogger.debug(`>>> Entering _setActiveSession(session=${session},preserveFocus=${preserveFocus},tsx=${tsx})`);
		this._activeSession.set(session, tsx);
		this._activePreserveFocus.set(preserveFocus, tsx);
		consoleObservableLogger.debug(`<<< Exiting _setActiveSession(session=${session},preserveFocus=${preserveFocus},tsx=${tsx})`);
	}

	/**
	 * Set the active session, updating the visibility model accordingly.
	 *
	 * - Passing `undefined` places (or keeps) the single empty slot in the
	 *   grid and makes it active. The empty slot is always non-sticky.
	 * - If the session is already in the grid, its slot is preserved and only
	 *   the active observable is updated.
	 * - Otherwise the session is placed as non-sticky:
	 *   - If the active slot is non-sticky, the new one replaces it in
	 *     place.
	 *   - Else if a non-sticky slot exists, the most-recently opened
	 *     non-sticky is replaced.
	 *   - Else the session is appended at the end of the grid.
	 *
	 * Returns the wrapper for the active session, or `undefined` when the
	 * active slot is the empty slot.
	 */
	setActive(session: ISession | undefined, preserveFocus: boolean = false): VisibleSession | undefined {
		const targetId: string | undefined = session?.sessionId;
		const targetHasVisibleSlot = this._visibleList.includes(targetId);
		consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): targetHasVisibleSlot → ${targetHasVisibleSlot}`);

		if (!targetHasVisibleSlot) {
			consoleObservableLogger.debug(`>>> Entering setActive(session=${session},preserveFocus=${preserveFocus})`);
			const activeSlot = this._currentActiveSlot();
			const activeIsNonSticky = activeSlot !== NO_RECENT && !this._isStickySlot(activeSlot);
			consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): activeSlot → ${activeSlot}`);
			consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): activeIsNonSticky → ${activeIsNonSticky}`);

			let replaceSlot: string | undefined | typeof NO_RECENT;
			if (activeIsNonSticky) {
				replaceSlot = activeSlot;
			} else if (this._mostRecentNonStickySlot !== NO_RECENT
				&& this._visibleList.includes(this._mostRecentNonStickySlot)
				&& !this._isStickySlot(this._mostRecentNonStickySlot)) {
				replaceSlot = this._mostRecentNonStickySlot;
			} else {
				replaceSlot = this._findLastNonSticky();
			}

			if (replaceSlot !== NO_RECENT) {
				const idx = this._visibleList.indexOf(replaceSlot);
				consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): idx → ${idx}`);
				this._visibleList.splice(idx, 1, targetId);
				if (replaceSlot !== undefined) {
					const replaced = this._wrappers.get(replaceSlot)?.session;
					consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): replaced → ${replaced}`);
					const sticky = this._stickyIds.has(replaceSlot);
					consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): sticky → ${sticky}`);
					this._wrappers.deleteAndDispose(replaceSlot);
					if (replaced) {
						this._onSlotReplaced(replaced, idx, sticky, targetId);
					}
				}
			} else {
				this._visibleList.push(targetId);
			}
			consoleObservableLogger.debug(`<<< Exiting setActive(session=${session},preserveFocus=${preserveFocus})`);
			this._mostRecentNonStickySlot = targetId;
		}

		consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): this._mostRecentNonStickySlot → ${this._mostRecentNonStickySlot}`);
		const visibleSession = session ? this._getOrCreateVisibleSession(session) : undefined;
		consoleObservableLogger.debug(`setActive(session=${session},preserveFocus=${preserveFocus}): visibleSession → ${visibleSession}`);
		transaction((tsx) => {
			this._setActiveSession(visibleSession, preserveFocus, tsx);
			if (!targetHasVisibleSlot) {
				this._refresh(tsx);
			}
		});
		return visibleSession;
	}

	/**
	 * Insert (or move) a slot into the grid positioned next to a target
	 * session that is already visible. Used by drag-and-drop and by
	 * "open at position" entry points.
	 *
	 * - If the slot is not yet visible, a new non-sticky entry is created
	 *   at the computed position. For an `undefined` session (empty slot),
	 *   this is a no-op when an empty slot already exists in the grid.
	 * - If the slot is already visible, it is moved to the computed
	 *   position; its sticky / non-sticky state is preserved.
	 *
	 * When `activate` is `true` (default), the inserted slot also becomes
	 * the active session. When `false`, the active session is left
	 * unchanged.
	 *
	 * `targetSessionId` may be `undefined` to position relative to the empty
	 * (new-session) slot. No-op if the target slot is not currently visible.
	 */
	insertAt(session: ISession | undefined, targetSessionId: string | undefined, side: 'left' | 'right', activate: boolean = true): void {
		const id: string | undefined = session?.sessionId;
		const targetIdx = this._visibleList.indexOf(targetSessionId);
		if (targetIdx < 0) {
			return;
		}

		// Invariant: at most one empty slot. If inserting the empty slot and
		// one already exists, do not add or move another.
		if (id === undefined && this._visibleList.includes(undefined)) {
			return;
		}

		let destIdx = side === 'left' ? targetIdx : targetIdx + 1;

		const currentIdx = this._visibleList.indexOf(id);
		if (currentIdx >= 0) {
			// Already visible: move only if the destination differs from the
			// current position (dropping to the right of the previous slot or
			// to the left of the next slot are both no-ops).
			if (currentIdx !== destIdx && currentIdx + 1 !== destIdx) {
				this._visibleList.splice(currentIdx, 1);
				if (currentIdx < destIdx) {
					destIdx--;
				}
				this._visibleList.splice(destIdx, 0, id);
			}
			if (!this._isStickySlot(id)) {
				this._mostRecentNonStickySlot = id;
			}
		} else {
			if (session) {
				this._getOrCreateVisibleSession(session);
			}
			this._visibleList.splice(destIdx, 0, id);
			this._mostRecentNonStickySlot = id;
		}

		transaction((tsx) => {
			if (activate) {
				const wrapper = id !== undefined ? this._wrappers.get(id) : undefined;
				this._setActiveSession(wrapper, false, tsx);
			}
			this._refresh(tsx);
		});
	}

	/**
	 * Atomically (re)build the entire grid from a persisted snapshot.
	 *
	 * Slots are given left-to-right; a `session` of `undefined` denotes the
	 * empty new-session slot. The whole model — slot order, stickiness and the
	 * active slot — is published in a single transaction so restoring multiple
	 * sessions does not produce intermediate layouts (which would otherwise
	 * cause the grid to visibly flicker as sessions are restored one by one).
	 *
	 * Any wrappers for sessions no longer present in the snapshot are disposed.
	 *
	 * @param slots Ordered grid slots to restore.
	 * @param activeIndex Index into `slots` of the slot that should be active,
	 * or `-1` for none.
	 */
	restoreGrid(slots: ReadonlyArray<{ readonly session: ISession | undefined; readonly sticky: boolean }>, activeIndex: number): void {
		this._visibleList = [];
		this._stickyIds.clear();

		consoleObservableLogger.debug(`restoreGrid(slots=${slots},activeIndex=${activeIndex}): this._visibleList → ${this._visibleList}`);
		let activeWrapper: VisibleSession | undefined;
		let lastNonStickySlot: string | undefined | typeof NO_RECENT = NO_RECENT;
		for (let i = 0; i < slots.length; i++) {
			consoleObservableLogger.debug(`>>> Entering restoreGrid(slots=${slots},activeIndex=${activeIndex})`);
			const { session, sticky } = slots[i];
			const id = session?.sessionId;
			consoleObservableLogger.debug(`restoreGrid(slots=${slots},activeIndex=${activeIndex}): id → ${id}`);
			this._visibleList.push(id);
			if (session) {
				const wrapper = this._getOrCreateVisibleSession(session);
				consoleObservableLogger.debug(`restoreGrid(slots=${slots},activeIndex=${activeIndex}): wrapper → ${wrapper}`);
				if (sticky) {
					this._stickyIds.add(session.sessionId);
				}
				if (i === activeIndex) {
					activeWrapper = wrapper;
				}
			}
			if (!this._isStickySlot(id)) {
				lastNonStickySlot = id;
			consoleObservableLogger.debug(`<<< Exiting restoreGrid(slots=${slots},activeIndex=${activeIndex})`);
			}
		}

		// Dispose wrappers for sessions that are no longer part of the grid so
		// the model does not leak entries from a previous (e.g. transient
		// new-session) state.
		for (const existingId of [...this._wrappers.keys()]) {
			if (!this._visibleList.includes(existingId)) {
				this._wrappers.deleteAndDispose(existingId);
			}
		}

		// Mirror the slot-replacement bookkeeping used elsewhere: prefer the
		// active slot when it is non-sticky, otherwise the last non-sticky slot.
		const activeId = activeWrapper?.sessionId;
		this._mostRecentNonStickySlot = (activeId !== undefined && !this._isStickySlot(activeId))
			? activeId
			: lastNonStickySlot;

		transaction(tsx => {
			this._setActiveSession(activeWrapper, false, tsx);
			this._refresh(tsx);
		});
	}

	/**
	 * The grid slot state of a currently visible session (or of the empty slot
	 * when `sessionId` is `undefined`), or `undefined` when it is not visible.
	 */
	getSlot(sessionId: string | undefined): { readonly index: number; readonly sticky: boolean } | undefined {
		const index = this._visibleList.indexOf(sessionId);
		return index < 0 ? undefined : { index, sticky: this._isStickySlot(sessionId) };
	}

	/** The session behind a visible slot, or `undefined` for the empty slot / an unknown id. */
	getSession(sessionId: string | undefined): ISession | undefined {
		return sessionId === undefined ? undefined : this._wrappers.get(sessionId)?.session;
	}

	/**
	 * Put a session (back) into the grid at `index`, shifting the slots at and
	 * after it to the right, and make it active. The index is clamped to the
	 * current grid size, so a stale index appends instead of failing. No-op
	 * when the session is already visible.
	 */
	insertAtIndex(session: ISession, index: number, sticky: boolean): VisibleSession | undefined {
		const id = session.sessionId;
		consoleObservableLogger.debug(`insertAtIndex(session=${session},index=${index},sticky=${sticky}): id → ${id}`);
		if (this._visibleList.includes(id)) {
			consoleObservableLogger.debug(`>>> Entering insertAtIndex(session=${session},index=${index},sticky=${sticky})`);
			const existing = this._wrappers.get(id);
			transaction(tsx => this._setActiveSession(existing, false, tsx));
			consoleObservableLogger.debug(`insertAtIndex(session=${session},index=${index},sticky=${sticky}): existing → ${existing}`);
			consoleObservableLogger.debug(`<<< Exiting insertAtIndex(session=${session},index=${index},sticky=${sticky})`);
			return existing;
		}

		const destIdx = Math.max(0, Math.min(index, this._visibleList.length));
		consoleObservableLogger.debug(`insertAtIndex(session=${session},index=${index},sticky=${sticky}): destIdx → ${destIdx}`);
		const wrapper = this._getOrCreateVisibleSession(session);
		consoleObservableLogger.debug(`insertAtIndex(session=${session},index=${index},sticky=${sticky}): wrapper → ${wrapper}`);
		this._visibleList.splice(destIdx, 0, id);
		if (sticky) {
			this._stickyIds.add(id);
		} else {
			this._mostRecentNonStickySlot = id;
		}

		consoleObservableLogger.debug(`insertAtIndex(session=${session},index=${index},sticky=${sticky}): this._mostRecentNonStickySlot → ${this._mostRecentNonStickySlot}`);
		transaction((tsx) => {
			this._setActiveSession(wrapper, false, tsx);
			this._refresh(tsx);
		});
		return wrapper;
	}

	/**
	 * Replace the slot currently held by `slotId` (`undefined` for the empty
	 * slot) with `session`, and make it active. Used to undo a grid
	 * replacement, so the restored session lands exactly where it was and the
	 * session that took its place leaves the grid. No-op when the slot is not
	 * visible or the session is already visible elsewhere.
	 */
	replaceSlot(slotId: string | undefined, session: ISession, sticky: boolean): VisibleSession | undefined {
		const id = session.sessionId;
		consoleObservableLogger.debug(`replaceSlot(slotId=${slotId},session=${session},sticky=${sticky}): id → ${id}`);
		const idx = this._visibleList.indexOf(slotId);
		consoleObservableLogger.debug(`replaceSlot(slotId=${slotId},session=${session},sticky=${sticky}): idx → ${idx}`);
		if (idx < 0 || this._visibleList.includes(id)) {
			consoleObservableLogger.debug(`>>> Entering replaceSlot(slotId=${slotId},session=${session},sticky=${sticky})`);
			consoleObservableLogger.debug(`<<< Exiting replaceSlot(slotId=${slotId},session=${session},sticky=${sticky})`);
			return undefined;
		}

		this._visibleList.splice(idx, 1, id);
		if (slotId !== undefined) {
			this._stickyIds.delete(slotId);
			this._wrappers.deleteAndDispose(slotId);
		}
		if (sticky) {
			this._stickyIds.add(id);
		}
		if (this._mostRecentNonStickySlot === slotId) {
			this._mostRecentNonStickySlot = sticky ? this._findLastNonSticky() : id;
		}

		const wrapper = this._getOrCreateVisibleSession(session);
		consoleObservableLogger.debug(`replaceSlot(slotId=${slotId},session=${session},sticky=${sticky}): wrapper → ${wrapper}`);
		transaction((tsx) => {
			this._setActiveSession(wrapper, false, tsx);
			this._refresh(tsx);
		});
		return wrapper;
	}

	/**
	 * Toggle a session's stickiness in the grid. The session keeps its grid
	 * slot when toggled.
	 * - If the session is not currently visible, it is appended at the end as
	 *   sticky.
	 *
	 * Returns the session's stickiness state after the toggle.
	 */
	toggleStickiness(session: ISession): boolean {
		const id = session.sessionId;
		if (!this._visibleList.includes(id)) {
			consoleObservableLogger.debug(`>>> Entering toggleStickiness(session=${session})`);
			this._stickyIds.add(id);
			this._getOrCreateVisibleSession(session);
			this._visibleList.push(id);
		} else if (this._stickyIds.has(id)) {
			this._stickyIds.delete(id);
			this._mostRecentNonStickySlot = id;
		} else {
			this._stickyIds.add(id);
			consoleObservableLogger.debug(`toggleStickiness(session=${session}): this._mostRecentNonStickySlot → ${this._mostRecentNonStickySlot}`);
			if (this._mostRecentNonStickySlot === id) {
				this._mostRecentNonStickySlot = this._findLastNonSticky();
			}
		}
		this._refresh(undefined);
		return this._stickyIds.has(id);
	}

	/**
	 * Remove the given session ids from the visibility model and dispose their
	 * wrappers. Passing `undefined` removes the empty (new-session) slot if
	 * present. If the active slot is among the removed entries, the active
	 * observable falls back to the slot at the active's original position
	 * (or the slot to its left if it was at the end of the grid); when no
	 * visible slot remains, the active observable is cleared. Observables
	 * are refreshed once if anything changed.
	 */
	removeMany(sessionIds: Iterable<string | undefined>): void {
		transaction((tsx) => {
			let changed = false;
			const activeId = this._activeSession.get()?.sessionId;
			// activeSession.get() is undefined both when the empty slot is active
			// and when no slot is active; disambiguate via the visible list.
			const emptySlotIsActive = activeId === undefined && this._visibleList.includes(undefined);
			const activeSlotId = emptySlotIsActive ? undefined : activeId;
			const activeIdx = activeId !== undefined || emptySlotIsActive
				? this._visibleList.indexOf(activeSlotId)
				: -1;
			let activeRemoved = false;
			for (const id of sessionIds) {
				if (this._removeFromModel(id)) {
					changed = true;
					if (id === undefined ? emptySlotIsActive : id === activeId) {
						activeRemoved = true;
					}
				}
			}
			if (activeRemoved) {
				if (this._visibleList.length === 0) {
					this._setActiveSession(undefined, false, tsx);
				} else {
					const fallbackIdx = Math.max(0, Math.min(activeIdx - 1, this._visibleList.length - 1));
					const fallbackId = this._visibleList[fallbackIdx];
					const fallbackWrapper = fallbackId !== undefined ? this._wrappers.get(fallbackId) : undefined;
					this._setActiveSession(fallbackWrapper, false, tsx);
				}
			}
			if (changed) {
				this._refresh(tsx);
			}
		});
	}

	/**
	 * Set the active chat for the given session's wrapper. No-op if the
	 * session is not currently tracked in the visibility model.
	 */
	setActiveChat(session: ISession, chat: IChat): void {
		this._wrappers.get(session.sessionId)?.setActiveChat(chat);
	}

	/**
	 * Close (hide from the tab strip) the given chat in the session's wrapper.
	 * No-op if the session is not currently tracked in the visibility model.
	 */
	closeChat(session: ISession, chat: IChat): void {
		this._wrappers.get(session.sessionId)?.closeChat(chat);
	}

	/**
	 * Open (un-hide from the tab strip) a previously closed chat in the session's
	 * wrapper. No-op if the session is not currently tracked in the visibility model.
	 */
	openChat(session: ISession, chat: IChat): void {
		this._wrappers.get(session.sessionId)?.openChat(chat);
	}

	/**
	 * Replace the given session in the visibility model with `updatedSession`,
	 * preserving the grid slot, sticky state, and active state. The wrapper
	 * for the old session is disposed; a fresh wrapper is created for the
	 * updated session. No-op if `session` is not currently in the grid.
	 */
	updateSession(session: ISession, updatedSession: ISession): void {
		const fromId = session.sessionId;
		if (!this._visibleList.includes(fromId)) {
			consoleObservableLogger.debug(`>>> Entering updateSession(session=${session},updatedSession=${updatedSession})`);
			consoleObservableLogger.debug(`<<< Exiting updateSession(session=${session},updatedSession=${updatedSession})`);
			return;
		}

		const wasActive = this._activeSession.get()?.sessionId === fromId;
		consoleObservableLogger.debug(`updateSession(session=${session},updatedSession=${updatedSession}): wasActive → ${wasActive}`);
		this.replaceId(fromId, updatedSession.sessionId);
		// `replaceId` is a no-op when ids match — dispose the old wrapper
		// directly so a fresh one is created against `updatedSession`.
		if (fromId === updatedSession.sessionId && this._wrappers.has(fromId)) {
			this._wrappers.deleteAndDispose(fromId);
		}

		transaction((tsx) => {
			const visibleSession = this._getOrCreateVisibleSession(updatedSession);
			consoleObservableLogger.debug(`updateSession(session=${session},updatedSession=${updatedSession}): visibleSession → ${visibleSession}`);
			if (wasActive) {
				this._setActiveSession(visibleSession, false, tsx);
			}
			this._refresh(tsx);
		});
	}

	/**
	 * Create a transient {@link ISession} that mirrors the given session but
	 * exposes a different {@link ISession.resource}. The visibility model's
	 * wrapper for the same session id is rebuilt against this transient
	 * session so consumers observe the new resource. Returns the transient
	 * session so callers can pass it to a subsequent {@link updateSession}
	 * once the provider produces the final session.
	 *
	 * No-op (but still returns the transient session) if the session is not
	 * currently in the grid.
	 */
	updateResourceOfSession(session: ISession, resource: URI): ISession {
		consoleObservableLogger.debug(`>>> Entering updateResourceOfSession(session=${session},resource=${resource})`);
		const tmpSession = new ResourceOverrideSession(session, resource);
		consoleObservableLogger.debug(`updateResourceOfSession(session=${session},resource=${resource}): tmpSession → ${tmpSession}`);
		this.updateSession(session, tmpSession);
		consoleObservableLogger.debug(`<<< Exiting updateResourceOfSession(session=${session},resource=${resource})`);
		return tmpSession;
	}

	/**
	 * Rename a session id in the visibility model so the same grid slot is
	 * reused for the replacement. The old wrapper is disposed; a fresh one is
	 * created lazily on next access. Does not auto-refresh — callers should
	 * call {@link refresh} or {@link setActive} as appropriate.
	 */
	replaceId(fromId: string, toId: string): void {
		if (fromId === toId) {
			consoleObservableLogger.debug(`>>> Entering replaceId(fromId=${fromId},toId=${toId})`);
			consoleObservableLogger.debug(`<<< Exiting replaceId(fromId=${fromId},toId=${toId})`);
			return;
		}
		const idx = this._visibleList.indexOf(fromId);
		consoleObservableLogger.debug(`replaceId(fromId=${fromId},toId=${toId}): idx → ${idx}`);
		if (idx >= 0) {
			this._visibleList.splice(idx, 1, toId);
		}
		if (this._stickyIds.delete(fromId)) {
			this._stickyIds.add(toId);
		}
		if (this._mostRecentNonStickySlot === fromId) {
			this._mostRecentNonStickySlot = toId;
		}
		if (this._wrappers.has(fromId)) {
			consoleObservableLogger.debug(`replaceId(fromId=${fromId},toId=${toId}): this._mostRecentNonStickySlot → ${this._mostRecentNonStickySlot}`);
			this._wrappers.deleteAndDispose(fromId);
		}
	}

	/** Re-publish the visible sessions and sticky ids observables. */
	refresh(): void {
		consoleObservableLogger.debug('>>> Entering refresh()');
		this._refresh(undefined);
		consoleObservableLogger.debug('<<< Exiting refresh()');
	}

	private _findLastNonSticky(): string | undefined | typeof NO_RECENT {
		for (let i = this._visibleList.length - 1; i >= 0; i--) {
			consoleObservableLogger.debug('>>> Entering _findLastNonSticky()');
			const sid = this._visibleList[i];
			if (!this._isStickySlot(sid)) {
				return sid;
			consoleObservableLogger.debug('<<< Exiting _findLastNonSticky()');
			}
		}
		return NO_RECENT;
	}

	/** True if the given slot id refers to a sticky session. The empty slot is never sticky. */
	private _isStickySlot(id: string | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering _isStickySlot(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting _isStickySlot(id=${id})`);
		return id !== undefined && this._stickyIds.has(id);
	}

	/**
	 * Returns the slot id of the currently active entry in the grid, or
	 * {@link NO_RECENT} if no entry in the grid is active.
	 */
	private _currentActiveSlot(): string | undefined | typeof NO_RECENT {
		const activeId = this._activeSession.get()?.sessionId;
		consoleObservableLogger.debug(`_currentActiveSlot(): activeId → ${activeId}`);
		consoleObservableLogger.debug('>>> Entering _currentActiveSlot()');
		if (activeId !== undefined) {
		consoleObservableLogger.debug('<<< Exiting _currentActiveSlot()');
			return this._visibleList.includes(activeId) ? activeId : NO_RECENT;
		}
		return this._visibleList.includes(undefined) ? undefined : NO_RECENT;
	}

	private _removeFromModel(sessionId: string | undefined): boolean {
		let changed = false;
		const idx = this._visibleList.indexOf(sessionId);
		if (idx >= 0) {
			this._visibleList.splice(idx, 1);
			changed = true;
		}
		if (sessionId !== undefined && this._stickyIds.delete(sessionId)) {
			changed = true;
		}
		if (this._mostRecentNonStickySlot === sessionId) {
			this._mostRecentNonStickySlot = this._findLastNonSticky();
			changed = true;
		}
		if (sessionId !== undefined && this._wrappers.has(sessionId)) {
			this._wrappers.deleteAndDispose(sessionId);
			changed = true;
		}
		return changed;
	}

	private _refresh(tsx: ITransaction | undefined): void {
		const wrappers: (IActiveSession | undefined)[] = [];
		for (const id of this._visibleList) {
			consoleObservableLogger.debug(`>>> Entering _refresh(tsx=${tsx})`);
			if (id === undefined) {
				wrappers.push(undefined);
				continue;
			}
			const visibleSession = this._wrappers.get(id);
			if (visibleSession) {
				visibleSession.setSticky(this._stickyIds.has(id));
				wrappers.push(visibleSession);
			}
		}
		this._visibleSessions.set(wrappers, tsx);
	}

	private _getOrCreateVisibleSession(session: ISession): VisibleSession {
		let visibleSession = this._wrappers.get(session.sessionId);
		consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): visibleSession → ${visibleSession}`);
		if (visibleSession) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateVisibleSession(session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting _getOrCreateVisibleSession(session=${session})`);
			return visibleSession;
		}

		const initialChat = this._resolveInitialChat(session);
		consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): initialChat → ${initialChat}`);
		visibleSession = new VisibleSession(session, initialChat, this._resolveInitialClosedChats(session));
		const visibleSessionRef = visibleSession;
		consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): visibleSessionRef → ${visibleSessionRef}`);

		// Track chat list changes — if the active chat is removed, fall back to the last visible tab.
		visibleSession.addDisposable(autorun(reader => {
			const chats = session.chats.read(reader);
			consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): chats → ${chats}`);
			const activeChat = visibleSessionRef.activeChat.read(reader);
			consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): activeChat → ${activeChat}`);
			if (activeChat && !chats.some(c => this._uriIdentityService.extUri.isEqual(c.resource, activeChat.resource))) {
				const visibleChatTabs = visibleSessionRef.visibleChatTabs.read(reader);
				consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): visibleChatTabs → ${visibleChatTabs}`);
				const fallback = visibleChatTabs[visibleChatTabs.length - 1] ?? session.mainChat.read(reader);
				consoleObservableLogger.debug(`_getOrCreateVisibleSession(session=${session}): fallback → ${fallback}`);
				if (fallback) {
					visibleSessionRef.setActiveChat(fallback);
				}
			}
		}));

		this._wrappers.set(session.sessionId, visibleSession);
		return visibleSession;
	}
}
