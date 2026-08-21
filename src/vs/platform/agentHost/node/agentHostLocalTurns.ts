/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IReference } from '../../../base/common/lifecycle.js';
import { URI } from '../../../base/common/uri.js';
import { ILogService } from '../../log/common/log.js';
import type { ILocalTurnRecord, ISessionDatabase, ISessionDataService } from '../common/sessionDataService.js';
import type { Turn } from '../common/state/sessionState.js';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * Tracks host-injected ("local") turns — completed protocol turns the agent SDK
 * never saw, such as the `/rename` acknowledgement or a `!command` terminal run.
 *
 * These turns exist only in the agent host: they are never forwarded to the
 * agent SDK, so they are absent from the SDK transcript that
 * {@link AgentService} replays on restore. This registry persists them (so they
 * survive reload) and remembers, for each, the id of the preceding concrete
 * (SDK-backed) turn — the *anchor* — so that fork/truncate operations targeting
 * a local turn can be redirected to the concrete SDK message before it.
 *
 * Everything is scoped to a **chat** (its channel URI): a session's default
 * chat and each of its peer chats are handled identically. Persistence lives in
 * the owning session's database (one per session, shared across its chats),
 * discriminated by {@link ILocalTurnRecord.chatUri}.
 */
export class AgentHostLocalTurns {

	/** chat URI → (localTurnId → { anchorTurnId, seq }). */
	private readonly _byChat = new Map<string, Map<string, { readonly anchorTurnId: string | undefined; readonly seq: number }>>();
	/** session URI → highest `seq` assigned so far (seq is session-global for stable ordering). */
	private readonly _seqBySession = new Map<string, number>();

	constructor(
		private readonly _sessionDataService: ISessionDataService,
		private readonly _logService: ILogService,
	) { }

	/** Whether `turnId` is a known host-injected local turn in `chat`. */
	isLocal(chat: string, turnId: string): boolean {
		consoleObservableLogger.debug(`>>> Entering isLocal(chat=${chat},turnId=${turnId})`);
		consoleObservableLogger.debug(`<<< Exiting isLocal(chat=${chat},turnId=${turnId})`);
		return this._byChat.get(chat)?.has(turnId) ?? false;
	}

	/** All known local turn ids for `chat`. */
	getLocalTurnIds(chat: string): string[] {
		consoleObservableLogger.debug(`>>> Entering getLocalTurnIds(chat=${chat})`);
		const map = this._byChat.get(chat);
		consoleObservableLogger.debug(`getLocalTurnIds(chat=${chat}): map → ${map}`);
		return map ? [...map.keys()] : [];
	}

	/**
	 * Resolves `turnId` to the concrete (SDK-backed) turn a fork/truncate should
	 * operate on within `chat`. For a local turn this is its anchor (the
	 * preceding real turn, or `undefined` when it precedes any real turn); for a
	 * concrete turn it is the turn itself.
	 */
	resolveConcreteTurnId(chat: string, turnId: string): string | undefined {
		consoleObservableLogger.debug(`>>> Entering resolveConcreteTurnId(chat=${chat},turnId=${turnId})`);
		const entry = this._byChat.get(chat)?.get(turnId);
		consoleObservableLogger.debug(`resolveConcreteTurnId(chat=${chat},turnId=${turnId}): entry → ${entry}`);
		consoleObservableLogger.debug(`<<< Exiting resolveConcreteTurnId(chat=${chat},turnId=${turnId})`);
		return entry ? entry.anchorTurnId : turnId;
	}

	/**
	 * Persist a local turn and remember it in memory. `anchorTurnId` is the id
	 * of the preceding concrete turn in `chat` (or `undefined` when there is
	 * none). `session` identifies the database to persist into.
	 */
	record(session: string, chat: string, turn: Turn, anchorTurnId: string | undefined): void {
		const seq = (this._seqBySession.get(session) ?? 0) + 1;
		consoleObservableLogger.debug(`record(session=${session},chat=${chat},turn=${turn},anchorTurnId=${anchorTurnId}): seq → ${seq}`);
		this._noteInMemory(session, chat, turn.id, anchorTurnId, seq);
		const record: ILocalTurnRecord = { turnId: turn.id, chatUri: chat, anchorTurnId, seq, payload: JSON.stringify(turn) };
		let ref: IReference<ISessionDatabase>;
		try {
			ref = this._sessionDataService.openDatabase(URI.parse(session));
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering record(session=${session},chat=${chat},turn=${turn},anchorTurnId=${anchorTurnId})`);
			this._logService.warn(`[AgentHostLocalTurns] Failed to open database to persist local turn ${turn.id}`, err);
			consoleObservableLogger.error(`Exception in record(session=${session},chat=${chat},turn=${turn},anchorTurnId=${anchorTurnId}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting record(session=${session},chat=${chat},turn=${turn},anchorTurnId=${anchorTurnId})`);
			return;
		}
		ref.object.insertLocalTurn(record).catch(err => {
			this._logService.warn(`[AgentHostLocalTurns] Failed to persist local turn ${turn.id}`, err);
		}).finally(() => ref.dispose());
	}

	/**
	 * Loads persisted local turns for `session`, populating the in-memory index
	 * (keyed by each record's chat), and returns the records for `chat` in
	 * `seq` order so the caller can interleave them into that chat's SDK-derived
	 * turns during restore.
	 */
	async loadForChat(session: string, chat: string): Promise<ILocalTurnRecord[]> {
		consoleObservableLogger.debug(`>>> Entering loadForChat(session=${session},chat=${chat})`);
		const records = await this._load(session);
		consoleObservableLogger.debug(`loadForChat(session=${session},chat=${chat}): records → ${records}`);
		return records.filter(r => r.chatUri === chat);
	}

	/** Note a local turn in memory only (used by fork seeding). */
	noteInMemory(session: string, chat: string, turnId: string, anchorTurnId: string | undefined, seq: number): void {
		consoleObservableLogger.debug(`>>> Entering noteInMemory(session=${session},chat=${chat},turnId=${turnId},anchorTurnId=${anchorTurnId},seq=${seq})`);
		this._noteInMemory(session, chat, turnId, anchorTurnId, seq);
		consoleObservableLogger.debug(`<<< Exiting noteInMemory(session=${session},chat=${chat},turnId=${turnId},anchorTurnId=${anchorTurnId},seq=${seq})`);
	}

	/** Delete the given local turns from memory and the session database. */
	deleteLocals(session: string, turnIds: readonly string[]): void {
		if (turnIds.length === 0) {
			consoleObservableLogger.debug(`>>> Entering deleteLocals(session=${session},turnIds=${turnIds})`);
			consoleObservableLogger.error(`Exception in deleteLocals(session=${session},turnIds=${turnIds}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting deleteLocals(session=${session},turnIds=${turnIds})`);
			return;
		}
		const idSet = new Set(turnIds);
		consoleObservableLogger.debug(`deleteLocals(session=${session},turnIds=${turnIds}): idSet → ${idSet}`);
		for (const map of this._byChat.values()) {
			for (const id of idSet) {
				map.delete(id);
			}
		}
		let ref: IReference<ISessionDatabase>;
		try {
			ref = this._sessionDataService.openDatabase(URI.parse(session));
		} catch (err) {
			this._logService.warn(`[AgentHostLocalTurns] Failed to open database to delete local turns for ${session}`, err);
			return;
		}
		ref.object.deleteLocalTurns(turnIds).catch(err => {
			this._logService.warn(`[AgentHostLocalTurns] Failed to delete local turns for ${session}`, err);
		}).finally(() => ref.dispose());
	}

	/** Drop all in-memory state for a chat. */
	forgetChat(chat: string): void {
		consoleObservableLogger.debug(`>>> Entering forgetChat(chat=${chat})`);
		this._byChat.delete(chat);
		consoleObservableLogger.debug(`<<< Exiting forgetChat(chat=${chat})`);
	}

	private async _load(session: string): Promise<ILocalTurnRecord[]> {
		const ref = this._sessionDataService.tryOpenDatabase?.(URI.parse(session));
		if (!ref) {
			consoleObservableLogger.debug(`>>> Entering _load(session=${session})`);
			consoleObservableLogger.error(`Exception in _load(session=${session}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _load(session=${session})`);
			return [];
		}
		try {
			const db = await ref;
			if (!db) {
				return [];
			}
			try {
				const records = await db.object.getLocalTurns();
				consoleObservableLogger.debug(`_load(session=${session}): records → ${records}`);
				for (const r of records) {
					this._noteInMemory(session, r.chatUri, r.turnId, r.anchorTurnId, r.seq);
				}
				return records;
			} finally {
				db.dispose();
			}
		} catch (err) {
			this._logService.warn(`[AgentHostLocalTurns] Failed to load local turns for ${session}`, err);
			return [];
		}
	}

	private _noteInMemory(session: string, chat: string, turnId: string, anchorTurnId: string | undefined, seq: number): void {
		let map = this._byChat.get(chat);
		consoleObservableLogger.debug(`_noteInMemory(session=${session},chat=${chat},turnId=${turnId},anchorTurnId=${anchorTurnId},seq=${seq}): map → ${map}`);
		if (!map) {
			consoleObservableLogger.debug(`>>> Entering _noteInMemory(session=${session},chat=${chat},turnId=${turnId},anchorTurnId=${anchorTurnId},seq=${seq})`);
			map = new Map();
			consoleObservableLogger.debug(`<<< Exiting _noteInMemory(session=${session},chat=${chat},turnId=${turnId},anchorTurnId=${anchorTurnId},seq=${seq})`);
			this._byChat.set(chat, map);
		}
		map.set(turnId, { anchorTurnId, seq });
		this._seqBySession.set(session, Math.max(this._seqBySession.get(session) ?? 0, seq));
	}
}
