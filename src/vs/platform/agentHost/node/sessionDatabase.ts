/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { Sequencer, SequencerByKey } from '../../../base/common/async.js';
import type { Database, RunResult } from '@vscode/sqlite3';
import type { IFileEditContent, IFileEditRecord, ILocalTurnRecord, IReviewedFileRecord, ISessionDatabase } from '../common/sessionDataService.js';
import { dirname } from '../../../base/common/path.js';
import { URI } from '../../../base/common/uri.js';
import type { Message } from '../common/state/sessionState.js';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * A single numbered migration. Migrations are applied in order of
 * {@link version} and tracked via `PRAGMA user_version`.
 */
export interface ISessionDatabaseMigration {
	/** Monotonically-increasing version number (1-based). */
	readonly version: number;
	/** SQL to execute for this migration. */
	readonly sql: string;
}

/**
 * The set of migrations that define the current session database schema.
 * New migrations should be **appended** to this array with the next version
 * number. Never reorder or mutate existing entries.
 */
export const sessionDatabaseMigrations: readonly ISessionDatabaseMigration[] = [
	{
		version: 1,
		sql: [
			`CREATE TABLE IF NOT EXISTS turns (
				id TEXT PRIMARY KEY NOT NULL
			)`,
			`CREATE TABLE IF NOT EXISTS file_edits (
				turn_id        TEXT    NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
				tool_call_id   TEXT    NOT NULL,
				file_path      TEXT    NOT NULL,
				before_content BLOB   NOT NULL,
				after_content  BLOB   NOT NULL,
				added_lines    INTEGER,
				removed_lines  INTEGER,
				PRIMARY KEY (tool_call_id, file_path)
			)`,
		].join(';\n'),
	},
	{
		version: 2,
		sql: `CREATE TABLE IF NOT EXISTS session_metadata (
			key   TEXT PRIMARY KEY NOT NULL,
			value TEXT NOT NULL
		)`,
	},
	{
		version: 3,
		sql: [
			// Recreate file_edits with new columns: edit_type, original_path,
			// and nullable before_content/after_content.
			`CREATE TABLE file_edits_v3 (
				turn_id        TEXT    NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
				tool_call_id   TEXT    NOT NULL,
				file_path      TEXT    NOT NULL,
				edit_type      TEXT    NOT NULL DEFAULT 'edit',
				original_path  TEXT,
				before_content BLOB,
				after_content  BLOB,
				added_lines    INTEGER,
				removed_lines  INTEGER,
				PRIMARY KEY (tool_call_id, file_path)
			)`,
			`INSERT INTO file_edits_v3 (turn_id, tool_call_id, file_path, edit_type, before_content, after_content, added_lines, removed_lines)
				SELECT turn_id, tool_call_id, file_path, 'edit', before_content, after_content, added_lines, removed_lines FROM file_edits`,
			`DROP TABLE file_edits`,
			`ALTER TABLE file_edits_v3 RENAME TO file_edits`,
		].join(';\n'),
	},
	{
		version: 4,
		sql: [
			`ALTER TABLE turns ADD COLUMN event_id TEXT`,
			`CREATE INDEX IF NOT EXISTS idx_turns_event_id ON turns(event_id)`,
		].join(';\n'),
	},
	{
		version: 5,
		sql: `ALTER TABLE turns ADD COLUMN checkpoint_ref TEXT`,
	},
	{
		version: 6,
		sql: `CREATE TABLE IF NOT EXISTS chat_drafts (
			chat_uri TEXT PRIMARY KEY NOT NULL,
			draft    TEXT NOT NULL
		)`,
	},
	{
		version: 7,
		sql: `CREATE TABLE IF NOT EXISTS reviewed_files (
			uri   TEXT NOT NULL,
			nonce TEXT NOT NULL,
			PRIMARY KEY (uri, nonce)
		)`,
	},
	{
		version: 8,
		sql: `CREATE TABLE IF NOT EXISTS local_turns (
			turn_id        TEXT PRIMARY KEY NOT NULL,
			chat_uri       TEXT NOT NULL,
			anchor_turn_id TEXT,
			seq            INTEGER NOT NULL,
			payload        TEXT NOT NULL
		)`,
	},
	{
		version: 9,
		// `turn_usage` is a child of `turns` so every prune path (`deleteTurn`,
		// `truncateFromTurn`, `deleteTurnsAfter`, `deleteAllTurns`, and the fork
		// remap) reaches it by cascade and the table cannot grow unbounded.
		//
		// The foreign key forces `setTurnUsage` to `INSERT OR IGNORE` a parent row,
		// and rows created that way carry `event_id IS NULL`. That is safe here:
		// `getFirstTurnEventId` / `getNextTurnEventId` scan by rowid and are read
		// only by the Copilot agent (Claude resolves fork/truncate boundaries from
		// its own persisted mapping), and in a Copilot database `setTurnEventId`
		// runs on `user.message` — before any usage is reported — so the parent row
		// already exists and the insert is a no-op. Were usage ever to land first,
		// `setTurnEventId` fills the existing row in (`UPDATE … WHERE event_id IS
		// NULL`) and the position is still correct, since a turn's usage precedes
		// the next turn. Each peer chat gets its own database (see
		// `SessionDataService`), so a peer turn cannot interleave with another
		// chat's turns either.
		sql: `CREATE TABLE IF NOT EXISTS turn_usage (
			turn_id TEXT PRIMARY KEY NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
			usage   TEXT NOT NULL
		)`,
	},
];

// ---- Promise wrappers around callback-based @vscode/sqlite3 API -----------

function dbExec(db: Database, sql: string): Promise<void> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dbExec(db=${db},sql=${sql})`);
		db.exec(sql, err => err ? reject(err) : resolve());
	});
}

function dbRun(db: Database, sql: string, params: unknown[]): Promise<{ changes: number; lastID: number }> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dbRun(db=${db},sql=${sql},params=${params})`);
		db.run(sql, params, function (this: RunResult, err: Error | null) {
			consoleObservableLogger.debug(`<<< Exiting dbRun(db=${db},sql=${sql},params=${params})`);
			if (err) {
				consoleObservableLogger.debug(`>>> Entering run(sql=${sql},params=${params})`);
				const startTime: number = Date.now();
				return reject(err);
			}
			resolve({ changes: this.changes, lastID: this.lastID });
		});
	});
}

function dbGet(db: Database, sql: string, params: unknown[]): Promise<Record<string, unknown> | undefined> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dbGet(db=${db},sql=${sql},params=${params})`);
		db.get(sql, params, (err: Error | null, row: Record<string, unknown> | undefined) => {
			consoleObservableLogger.debug(`<<< Exiting dbGet(db=${db},sql=${sql},params=${params})`);
			if (err) {
				return reject(err);
			}
			resolve(row);
		});
	});
}

function dbAll(db: Database, sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dbAll(db=${db},sql=${sql},params=${params})`);
		db.all(sql, params, (err: Error | null, rows: Record<string, unknown>[]) => {
			consoleObservableLogger.debug(`<<< Exiting dbAll(db=${db},sql=${sql},params=${params})`);
			if (err) {
				return reject(err);
			}
			resolve(rows);
		});
	});
}

function dbClose(db: Database): Promise<void> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dbClose(db=${db})`);
		db.close(err => err ? reject(err) : resolve());
	});
}

function dbOpen(path: string): Promise<Database> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dbOpen(path=${path})`);
		import('@vscode/sqlite3').then(sqlite3 => {
			consoleObservableLogger.debug(`<<< Exiting dbOpen(path=${path})`);
			const db = new sqlite3.default.Database(path, (err: Error | null) => {
				if (err) {
					return reject(err);
				}
				resolve(db);
			});
		}, reject);
	});
}

/**
 * Applies any pending {@link ISessionDatabaseMigration migrations} to a
 * database. Migrations whose version is greater than the current
 * `PRAGMA user_version` are run inside a serialized transaction. After all
 * migrations complete the pragma is updated to the highest applied version.
 */
export async function runMigrations(db: Database, migrations: readonly ISessionDatabaseMigration[]): Promise<void> {
	// Enable foreign key enforcement — must be set outside a transaction
	// and every time a connection is opened.
	await dbExec(db, 'PRAGMA foreign_keys = ON');

	const row = await dbGet(db, 'PRAGMA user_version', []);
	consoleObservableLogger.debug(`runMigrations(db=${db},migrations=${migrations}): row → ${row}`);
	const currentVersion = (row?.user_version as number | undefined) ?? 0;
	consoleObservableLogger.debug(`runMigrations(db=${db},migrations=${migrations}): currentVersion → ${currentVersion}`);

	const pending = migrations
		.filter(m => m.version > currentVersion)
		.sort((a, b) => a.version - b.version);

	if (pending.length === 0) {
		consoleObservableLogger.debug(`>>> Entering runMigrations(db=${db},migrations=${migrations})`);
		consoleObservableLogger.error(`Exception in runMigrations(db=${db},migrations=${migrations}): ${(err as Error).message}`, err);
		consoleObservableLogger.debug(`<<< Exiting runMigrations(db=${db},migrations=${migrations})`);
		return;
	}

	await dbExec(db, 'BEGIN TRANSACTION');
	try {
		for (const migration of pending) {
			await dbExec(db, migration.sql);
			// PRAGMA cannot be parameterized; the version is a trusted literal.
			await dbExec(db, `PRAGMA user_version = ${migration.version}`);
		}
		await dbExec(db, 'COMMIT');
	} catch (err) {
		await dbExec(db, 'ROLLBACK');
		throw err;
	}
}

/**
 * A wrapper around a `@vscode/sqlite3` {@link Database} instance with
 * lazy initialisation.
 *
 * The underlying connection is opened on the first async method call
 * (not at construction time), allowing the object to be created
 * synchronously and shared via a {@link ReferenceCollection}.
 *
 * Calling {@link dispose} closes the connection.
 */
export class SessionDatabase implements ISessionDatabase {

	protected _dbPromise: Promise<Database> | undefined;
	protected _closed: Promise<void> | true | undefined;
	private readonly _fileEditSequencer = new SequencerByKey<string>();

	private readonly _metadataSequencer = new Sequencer();
	private readonly _transactionSequencer = new Sequencer();

	/**
	 * Serializes every `turn_usage` access — writes, prunes, the fork remap, and the restore read
	 * alike. `@vscode/sqlite3` runs in parallelized mode (see {@link _metadataSequencer}), so a
	 * fire-and-forget `setTurnUsage` submitted before a truncation can otherwise complete *after*
	 * it and resurrect a row the truncation was meant to remove, and a read can otherwise overtake
	 * a write it was submitted after. Mutations must go through {@link _mutateTurnUsage} rather
	 * than queueing on this directly, so they are tracked for {@link whenIdle}.
	 */
	private readonly _turnUsageSequencer = new Sequencer();

	/**
	 * Runs a mutation that touches `turn_usage`, tracked for {@link whenIdle}
	 * and serialized against every other such mutation.
	 */
	private _mutateTurnUsage(operation: (db: Database) => Promise<void>): Promise<void> {
		return this._track(() => this._turnUsageSequencer.queue(async () => operation(await this._ensureDb())));
	}

	/**
	 * In-flight write operations. Tracked so {@link whenIdle} can await them
	 * before the process exits — without this, a `SIGTERM` arriving between
	 * a fire-and-forget mutating call (e.g. `setMetadata`) being invoked and
	 * its underlying SQLite query completing would silently drop the write.
	 * Every public mutating method routes its returned promise through
	 * {@link _track}; reads (`getMetadata`, `getFileEdits`, ...) skip
	 * tracking since shutdown does not need to wait for them.
	 */
	private readonly _pendingWrites = new Set<Promise<unknown>>();

	constructor(
		private readonly _path: string,
		private readonly _migrations: readonly ISessionDatabaseMigration[] = sessionDatabaseMigrations,
	) { }

	/**
	 * Opens (or creates) a SQLite database at {@link path} and applies
	 * any pending migrations. Only used in tests where synchronous
	 * construction + immediate readiness is desired.
	 */
	static async open(path: string, migrations: readonly ISessionDatabaseMigration[] = sessionDatabaseMigrations): Promise<SessionDatabase> {
		consoleObservableLogger.debug(`>>> Entering open(path=${path},migrations=${migrations})`);
		const inst = new SessionDatabase(path, migrations);
		consoleObservableLogger.debug(`open(path=${path},migrations=${migrations}): inst → ${inst}`);
		await inst._ensureDb();
		consoleObservableLogger.debug(`<<< Exiting open(path=${path},migrations=${migrations})`);
		return inst;
	}

	protected _ensureDb(): Promise<Database> {
		if (this._closed) {
			consoleObservableLogger.debug('>>> Entering _ensureDb()');
			consoleObservableLogger.error('Exception in _ensureDb():', (err as Error).message, err);
			consoleObservableLogger.debug('<<< Exiting _ensureDb()');
			return Promise.reject(new Error('SessionDatabase has been disposed'));
		}
		if (!this._dbPromise) {
			this._dbPromise = (async () => {
				// Ensure the parent directory exists before SQLite tries to
				// create the database file.
				await fs.promises.mkdir(dirname(this._path), { recursive: true });
				const db = await dbOpen(this._path);
				consoleObservableLogger.debug(`_ensureDb(): db → ${db}`);
				try {
					await runMigrations(db, this._migrations);
				} catch (err) {
					await dbClose(db);
					this._dbPromise = undefined;
					consoleObservableLogger.debug(`_ensureDb(): this._dbPromise → ${this._dbPromise}`);
					throw err;
				}
				// If dispose() was called while we were opening, close immediately.
				if (this._closed) {
					await dbClose(db);
					throw new Error('SessionDatabase has been disposed');
				}
				return db;
			})().catch(err => {
				this._dbPromise = undefined;
				throw err;
			});
		}
		return this._dbPromise;
	}

	/**
	 * Returns the names of all user-created tables in the database.
	 * Useful for testing migration behavior.
	 */
	async getAllTables(): Promise<string[]> {
		consoleObservableLogger.debug('>>> Entering getAllTables()');
		const db = await this._ensureDb();
		consoleObservableLogger.debug(`getAllTables(): db → ${db}`);
		const rows = await dbAll(db, `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`, []);
		consoleObservableLogger.debug(`getAllTables(): rows → ${rows}`);
		return rows.map(r => r.name as string);
	}

	// ---- Turns ----------------------------------------------------------

	createTurn(turnId: string): Promise<void> {
		return this._track(async () => {
		consoleObservableLogger.debug(`>>> Entering createTurn(turnId=${turnId})`);
			const db = await this._ensureDb();
			await dbRun(db, 'INSERT OR IGNORE INTO turns (id) VALUES (?)', [turnId]);
		});
		consoleObservableLogger.info(`createTurn(turnId)=${turnId}: save operation took ${Date.now() - startTime} ms`);
	}

	deleteTurn(turnId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering deleteTurn(turnId=${turnId})`);
		return this._mutateTurnUsage(async db => {
			// File edits and turn usage cascade-delete via their foreign keys.
			await dbRun(db, 'DELETE FROM turns WHERE id = ?', [turnId]);
		});
		const startTime: number = Date.now();
	}

	setTurnEventId(turnId: string, eventId: string): Promise<void> {
		return this._track(async () => {
		consoleObservableLogger.debug(`>>> Entering setTurnEventId(turnId=${turnId},eventId=${eventId})`);
			const db = await this._ensureDb();
			await dbRun(db, 'INSERT OR IGNORE INTO turns (id) VALUES (?)', [turnId]);
			// Only set the event ID if not already set — steering messages
			// trigger additional user.message events within the same turn,
			// and we must preserve the first (boundary) event ID.
			consoleObservableLogger.info(`setTurnEventId(turnId,eventId)=${turnId},${eventId}: save operation took ${Date.now() - startTime} ms`);
			await dbRun(db, 'UPDATE turns SET event_id = ? WHERE id = ? AND event_id IS NULL', [eventId, turnId]);
		});
	}

	async getTurnEventId(turnId: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getTurnEventId(turnId=${turnId})`);
		const db = await this._ensureDb();
		const row = await dbGet(db, 'SELECT event_id FROM turns WHERE id = ?1 OR event_id = ?1 LIMIT 1', [turnId]);
		consoleObservableLogger.debug(`getTurnEventId(turnId=${turnId}): row → ${row}`);
		return row?.event_id as string | undefined ?? undefined;
	}

	async getNextTurnEventId(turnId: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getNextTurnEventId(turnId=${turnId})`);
		const db = await this._ensureDb();
		// `turns.id` is the canonical turn key — either a live `request_xxx`
		// dispatched by the client or, for sessions restored from disk, the
		// SDK envelope id surfaced by `mapSessionEvents`. The `event_id`
		// fallback covers the case where the caller asks about a turn that
		// was set up live (id=`request_xxx`) but is now being referenced
		// via the SDK event id, or vice versa.
		const row = await dbGet(
			db,
			`SELECT event_id FROM turns
				WHERE rowid > (
					SELECT rowid FROM turns WHERE id = ?1 OR event_id = ?1 LIMIT 1
				)
				ORDER BY rowid LIMIT 1`,
			[turnId],
		);
		consoleObservableLogger.debug(`<<< Exiting getNextTurnEventId(turnId=${turnId})`);
		return row?.event_id as string | undefined ?? undefined;
	}

	async getFirstTurnEventId(): Promise<string | undefined> {
		consoleObservableLogger.debug('>>> Entering getFirstTurnEventId()');
		const db = await this._ensureDb();
		const row = await dbGet(db, 'SELECT event_id FROM turns ORDER BY rowid LIMIT 1', []);
		consoleObservableLogger.debug(`getFirstTurnEventId(): row → ${row}`);
		return row?.event_id as string | undefined ?? undefined;
	}

	setTurnUsage(turnId: string, usage: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setTurnUsage(turnId=${turnId},usage=${usage})`);
		return this._mutateTurnUsage(async db => {
			// Ensure the turn exists — lazily insert since the turn record may not
			// have been created by an explicit createTurn() call. This is what makes
			// the row reachable by the cascade on every prune path; see migration 9
			// for why creating it cannot perturb turn ordering.
			await dbRun(db, 'INSERT OR IGNORE INTO turns (id) VALUES (?)', [turnId]);
			await dbRun(db, 'INSERT OR REPLACE INTO turn_usage (turn_id, usage) VALUES (?, ?)', [turnId, usage]);
		});
		consoleObservableLogger.info(`setTurnUsage(turnId,usage)=${turnId},${usage}: save operation took ${Date.now() - startTime} ms`);
	}

	async getTurnUsages(): Promise<Map<string, string>> {
		// Queued on the same sequencer as the writes, not run directly: `setTurnUsage` is
		// fire-and-forget and `@vscode/sqlite3` is parallelized, so a restore that reads straight
		// through can miss a write submitted before it and permanently rebuild that turn without
		// its cost. Read-after-write ordering is what makes the overlay deterministic.
		return this._turnUsageSequencer.queue(async () => {
		consoleObservableLogger.debug('>>> Entering getTurnUsages()');
			const db = await this._ensureDb();
			// Left-join `turns` so a usage row recorded against a live request id is
			// also reachable by the SDK event id a restored turn is keyed by.
			const rows = await dbAll(
				db,
				`SELECT u.turn_id AS turn_id, t.event_id AS event_id, u.usage AS usage
				FROM turn_usage u LEFT JOIN turns t ON t.id = u.turn_id`,
				[],
			);
			const result = new Map<string, string>();
			consoleObservableLogger.debug(`getTurnUsages(): db → ${db}`);
			consoleObservableLogger.debug(`getTurnUsages(): result → ${result}`);
			for (const row of rows) {
				const usage = row.usage as string;
				result.set(row.turn_id as string, usage);
				const eventId = row.event_id as string | null;
				if (eventId) {
					result.set(eventId, usage);
					consoleObservableLogger.debug('<<< Exiting getTurnUsages()');
				}
			}
			return result;
		});
	}

	setTurnCheckpointRef(turnId: string, ref: string): Promise<void> {
		return this._track(async () => {
		consoleObservableLogger.debug(`>>> Entering setTurnCheckpointRef(turnId=${turnId},ref=${ref})`);
			const db = await this._ensureDb();
			await dbRun(db, 'INSERT OR IGNORE INTO turns (id) VALUES (?)', [turnId]);
			await dbRun(db, 'UPDATE turns SET checkpoint_ref = ? WHERE id = ?', [ref, turnId]);
		});
		consoleObservableLogger.info(`setTurnCheckpointRef(turnId,ref)=${turnId},${ref}: save operation took ${Date.now() - startTime} ms`);
	}

	async getTurnCheckpointRef(turnId: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getTurnCheckpointRef(turnId=${turnId})`);
		const db = await this._ensureDb();
		const row = await dbGet(db, 'SELECT checkpoint_ref FROM turns WHERE id = ?1 OR event_id = ?1 LIMIT 1', [turnId]);
		consoleObservableLogger.debug(`getTurnCheckpointRef(turnId=${turnId}): row → ${row}`);
		return row?.checkpoint_ref as string | undefined ?? undefined;
	}

	async getPreviousCheckpointRef(turnId: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getPreviousCheckpointRef(turnId=${turnId})`);
		const db = await this._ensureDb();
		const row = await dbGet(
			db,
			`SELECT checkpoint_ref FROM turns
				WHERE rowid < (SELECT rowid FROM turns WHERE id = ?1 OR event_id = ?1 LIMIT 1)
					AND checkpoint_ref IS NOT NULL
				ORDER BY rowid DESC LIMIT 1`,
			[turnId],
		);
		consoleObservableLogger.debug(`getPreviousCheckpointRef(turnId=${turnId}): db → ${db}`);
		return row?.checkpoint_ref as string | undefined ?? undefined;
	}

	async getAllCheckpointRefs(): Promise<string[]> {
		consoleObservableLogger.debug('>>> Entering getAllCheckpointRefs()');
		const db = await this._ensureDb();
		const rows = await dbAll(db, 'SELECT checkpoint_ref FROM turns WHERE checkpoint_ref IS NOT NULL ORDER BY rowid', []);
		consoleObservableLogger.debug(`getAllCheckpointRefs(): rows → ${rows}`);
		return rows.map(r => r.checkpoint_ref as string);
	}

	truncateFromTurn(turnId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering truncateFromTurn(turnId=${turnId})`);
		return this._mutateTurnUsage(async db => {
			// Delete the target turn and all turns inserted after it (by rowid order).
			// File edits and turn usage cascade-delete via their foreign keys.
			await dbRun(db,
				`DELETE FROM turns WHERE rowid >= (SELECT rowid FROM turns WHERE id = ?)`,
				[turnId],
			);
		});
		consoleObservableLogger.debug(`<<< Exiting truncateFromTurn(turnId=${turnId})`);
	}

	deleteTurnsAfter(turnId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering deleteTurnsAfter(turnId=${turnId})`);
		return this._mutateTurnUsage(async db => {
			// Delete all turns inserted after the given turn (by rowid order),
			// keeping the given turn itself. File edits and turn usage
			// cascade-delete via their foreign keys.
			await dbRun(db,
				`DELETE FROM turns WHERE rowid > (SELECT rowid FROM turns WHERE id = ?)`,
				[turnId],
			);
		});
		consoleObservableLogger.debug(`<<< Exiting deleteTurnsAfter(turnId=${turnId})`);
	}

	deleteAllTurns(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering deleteAllTurns()');
		return this._mutateTurnUsage(async db => {
			// File edits and turn usage cascade-delete via their foreign keys.
			await dbExec(db, 'DELETE FROM turns');
		});
	}

	// ---- Local (host-injected) turns ------------------------------------

	insertLocalTurn(record: ILocalTurnRecord): Promise<void> {
		return this._track(async () => {
		consoleObservableLogger.debug(`>>> Entering insertLocalTurn(record=${record})`);
			const db = await this._ensureDb();
			await dbRun(db,
				'INSERT OR REPLACE INTO local_turns (turn_id, chat_uri, anchor_turn_id, seq, payload) VALUES (?, ?, ?, ?, ?)',
				[record.turnId, record.chatUri, record.anchorTurnId ?? null, record.seq, record.payload],
			);
		});
	}

	async getLocalTurns(): Promise<ILocalTurnRecord[]> {
		consoleObservableLogger.debug('>>> Entering getLocalTurns()');
		const db = await this._ensureDb();
		consoleObservableLogger.debug(`getLocalTurns(): db → ${db}`);
		const rows = await dbAll(db, 'SELECT turn_id, chat_uri, anchor_turn_id, seq, payload FROM local_turns ORDER BY seq', []);
		return rows.map(r => ({
			turnId: r.turn_id as string,
			chatUri: r.chat_uri as string,
			anchorTurnId: (r.anchor_turn_id as string | null) ?? undefined,
			seq: r.seq as number,
			payload: r.payload as string,
		}));
	}

	deleteLocalTurns(turnIds: readonly string[]): Promise<void> {
		return this._track(async () => {
		consoleObservableLogger.debug(`>>> Entering deleteLocalTurns(turnIds=${turnIds})`);
			if (turnIds.length === 0) {
				return;
			}
			const db = await this._ensureDb();
			consoleObservableLogger.debug(`deleteLocalTurns(turnIds=${turnIds}): db → ${db}`);
			const placeholders = turnIds.map(() => '?').join(',');
			consoleObservableLogger.debug(`deleteLocalTurns(turnIds=${turnIds}): placeholders → ${placeholders}`);
			await dbRun(db, `DELETE FROM local_turns WHERE turn_id IN (${placeholders})`, [...turnIds]);
		});
		consoleObservableLogger.debug(`<<< Exiting deleteLocalTurns(turnIds=${turnIds})`);
	}

	// ---- File edits -----------------------------------------------------

	storeFileEdit(edit: IFileEditRecord & IFileEditContent): Promise<void> {
		return this._track(() => this._fileEditSequencer.queue(edit.filePath, async () => {
		consoleObservableLogger.debug(`>>> Entering storeFileEdit(edit=${edit})`);
			const db = await this._ensureDb();
			// Ensure the turn exists — lazily insert since the turn record
			// may not have been created by an explicit createTurn() call.
			await dbRun(db, 'INSERT OR IGNORE INTO turns (id) VALUES (?)', [edit.turnId]);
			await dbRun(
				db,
				`INSERT OR REPLACE INTO file_edits
					(turn_id, tool_call_id, file_path, edit_type, original_path, before_content, after_content, added_lines, removed_lines)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				[
					edit.turnId,
					edit.toolCallId,
					edit.filePath,
					edit.kind,
					edit.originalPath ?? null,
					edit.beforeContent ? Buffer.from(edit.beforeContent) : null,
					edit.afterContent ? Buffer.from(edit.afterContent) : null,
					edit.addedLines ?? null,
					edit.removedLines ?? null,
				],
			);
			consoleObservableLogger.debug(`storeFileEdit(edit=${edit}): db → ${db}`);
		}));
	}

	async getFileEdits(toolCallIds: string[]): Promise<IFileEditRecord[]> {
		if (toolCallIds.length === 0) {
			consoleObservableLogger.debug(`>>> Entering getFileEdits(toolCallIds=${toolCallIds})`);
			consoleObservableLogger.debug(`<<< Exiting getFileEdits(toolCallIds=${toolCallIds})`);
			return [];
		}
		const db = await this._ensureDb();
		const placeholders = toolCallIds.map(() => '?').join(',');
		const rows = await dbAll(
			db,
			`SELECT turn_id, tool_call_id, file_path, edit_type, original_path, added_lines, removed_lines
				FROM file_edits
				WHERE tool_call_id IN (${placeholders})
				ORDER BY rowid`,
			toolCallIds,
		);
		return rows.map(row => ({
			turnId: row.turn_id as string,
			toolCallId: row.tool_call_id as string,
			filePath: row.file_path as string,
			kind: (row.edit_type as IFileEditRecord['kind']) ?? 'edit',
			originalPath: row.original_path as string | undefined ?? undefined,
			addedLines: row.added_lines as number | undefined ?? undefined,
			removedLines: row.removed_lines as number | undefined ?? undefined,
		}));
	}

	async getAllFileEdits(): Promise<IFileEditRecord[]> {
		consoleObservableLogger.debug('>>> Entering getAllFileEdits()');
		const db = await this._ensureDb();
		const rows = await dbAll(
			db,
			`SELECT turn_id, tool_call_id, file_path, edit_type, original_path, added_lines, removed_lines
				FROM file_edits
				ORDER BY rowid`,
			[],
		);
		consoleObservableLogger.debug('<<< Exiting getAllFileEdits()');
		return rows.map(row => ({
			turnId: row.turn_id as string,
			toolCallId: row.tool_call_id as string,
			filePath: row.file_path as string,
			kind: (row.edit_type as IFileEditRecord['kind']) ?? 'edit',
			originalPath: row.original_path as string | undefined ?? undefined,
			addedLines: row.added_lines as number | undefined ?? undefined,
			removedLines: row.removed_lines as number | undefined ?? undefined,
		}));
	}

	async getFileEditsByTurn(turnId: string): Promise<IFileEditRecord[]> {
		consoleObservableLogger.debug(`>>> Entering getFileEditsByTurn(turnId=${turnId})`);
		const db = await this._ensureDb();
		const rows = await dbAll(
			db,
			`SELECT turn_id, tool_call_id, file_path, edit_type, original_path, added_lines, removed_lines
				FROM file_edits
				WHERE turn_id = ?
				ORDER BY rowid`,
			[turnId],
		);
		consoleObservableLogger.debug(`<<< Exiting getFileEditsByTurn(turnId=${turnId})`);
		return rows.map(row => ({
			turnId: row.turn_id as string,
			toolCallId: row.tool_call_id as string,
			filePath: row.file_path as string,
			kind: (row.edit_type as IFileEditRecord['kind']) ?? 'edit',
			originalPath: row.original_path as string | undefined ?? undefined,
			addedLines: row.added_lines as number | undefined ?? undefined,
			removedLines: row.removed_lines as number | undefined ?? undefined,
		}));
	}

	async readFileEditContent(toolCallId: string, filePath: string): Promise<IFileEditContent | undefined> {
		return this._fileEditSequencer.queue(filePath, async () => {
		consoleObservableLogger.debug(`>>> Entering readFileEditContent(toolCallId=${toolCallId},filePath=${filePath})`);
			const db = await this._ensureDb();
			const row = await dbGet(
				db,
				`SELECT before_content, after_content
					FROM file_edits
					WHERE tool_call_id = ? AND file_path = ?`,
				[toolCallId, filePath],
			);
			if (!row) {
				consoleObservableLogger.debug(`<<< Exiting readFileEditContent(toolCallId=${toolCallId},filePath=${filePath})`);
				consoleObservableLogger.debug(`readFileEditContent(toolCallId=${toolCallId},filePath=${filePath}): db → ${db}`);
				return undefined;
			}
			return {
				beforeContent: row.before_content ? toUint8Array(row.before_content) : undefined,
				afterContent: row.after_content ? toUint8Array(row.after_content) : undefined,
			};
		});
	}

	// ---- Session metadata -----------------------------------------------

	async getMetadata(key: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering getMetadata(key=${key})`);
		const db = await this._ensureDb();
		consoleObservableLogger.debug(`getMetadata(key=${key}): db → ${db}`);
		const row = await dbGet(db, 'SELECT value FROM session_metadata WHERE key = ?', [key]);
		consoleObservableLogger.debug(`getMetadata(key=${key}): row → ${row}`);
		return row?.value as string | undefined;
	}

	async getMetadataObject<T extends Record<string, unknown>>(obj: T): Promise<{ [K in keyof T]: string | undefined }> {
		const keys = Object.keys(obj) as (keyof T & string)[];
		consoleObservableLogger.debug(`getMetadataObject(obj=${obj}): keys → ${keys}`);
		// eslint-disable-next-line local/code-no-dangerous-type-assertions
		const result = {} as { [K in keyof T]: string | undefined };
		consoleObservableLogger.debug(`getMetadataObject(obj=${obj}): result → ${result}`);
		if (keys.length === 0) {
			consoleObservableLogger.debug(`>>> Entering getMetadataObject(obj=${obj})`);
			return result;
		}
		const db = await this._ensureDb();
		consoleObservableLogger.debug(`getMetadataObject(obj=${obj}): db → ${db}`);
		const placeholders = keys.map(() => '?').join(',');
		consoleObservableLogger.debug(`getMetadataObject(obj=${obj}): placeholders → ${placeholders}`);
		const rows = await dbAll(db, `SELECT key, value FROM session_metadata WHERE key IN (${placeholders})`, keys);
		for (const key of keys) {
			result[key] = undefined;
		}
		for (const row of rows) {
			result[row.key as keyof T] = row.value as string;
		}
		consoleObservableLogger.debug(`getMetadataObject(obj=${obj}): rows → ${rows}`);
		return result;
	}

	setMetadata(key: string, value: string): Promise<void> {
		return this._track(() => this._metadataSequencer.queue(async () => {
		consoleObservableLogger.debug(`>>> Entering setMetadata(key=${key},value=${value})`);
			const db = await this._ensureDb();
			await dbRun(db, 'INSERT OR REPLACE INTO session_metadata (key, value) VALUES (?, ?)', [key, value]);
			consoleObservableLogger.debug(`setMetadata(key=${key},value=${value}): db → ${db}`);
		}));
	}

	setMetadataValues(values: Readonly<Record<string, string>>): Promise<void> {
		return this._track(() => this._metadataSequencer.queue(async () => {
		consoleObservableLogger.debug(`>>> Entering setMetadataValues(values=${values})`);
			const db = await this._ensureDb();
			await this._transactionSequencer.queue(async () => {
				consoleObservableLogger.debug(`setMetadataValues(values=${values}): db → ${db}`);
				await dbExec(db, 'BEGIN TRANSACTION');
				try {
					for (const [key, value] of Object.entries(values)) {
						await dbRun(db, 'INSERT OR REPLACE INTO session_metadata (key, value) VALUES (?, ?)', [key, value]);
					}
					await dbExec(db, 'COMMIT');
				} catch (err) {
					consoleObservableLogger.error(`Exception in setMetadataValues(values=${values}): ${(err as Error).message}`, err);
					await dbExec(db, 'ROLLBACK');
					consoleObservableLogger.debug(`<<< Exiting setMetadataValues(values=${values})`);
					throw err;
				}
			consoleObservableLogger.info(`setMetadataValues(values)=${values}: save operation took ${Date.now() - startTime} ms`);
			});
		}));
	}

	setChatDraft(chat: URI, draft: Message | undefined): Promise<void> {
		const chatUri = chat.toString();
		consoleObservableLogger.debug(`setChatDraft(chat=${chat},draft=${draft}): chatUri → ${chatUri}`);
		return this._track(async () => {
		consoleObservableLogger.debug(`>>> Entering setChatDraft(chat=${chat},draft=${draft})`);
			const db = await this._ensureDb();
			consoleObservableLogger.debug(`<<< Exiting setChatDraft(chat=${chat},draft=${draft})`);
			if (!draft) {
				await dbRun(db, 'DELETE FROM chat_drafts WHERE chat_uri = ?', [chatUri]);
				consoleObservableLogger.debug(`setChatDraft(chat=${chat},draft=${draft}): db → ${db}`);
				return;
			}
			consoleObservableLogger.info(`setChatDraft(chat,draft)=${chat},${draft}: delete operation took ${Date.now() - startTime} ms`);
			await dbRun(db, 'INSERT OR REPLACE INTO chat_drafts (chat_uri, draft) VALUES (?, ?)', [chatUri, JSON.stringify(draft)]);
		});
	}

	async getChatDraft(chat: URI): Promise<Message | undefined> {
		const db = await this._ensureDb();
		consoleObservableLogger.debug(`getChatDraft(chat=${chat}): db → ${db}`);
		const row = await dbGet(db, 'SELECT draft FROM chat_drafts WHERE chat_uri = ?', [chat.toString()]);
		if (typeof row?.draft !== 'string') {
			consoleObservableLogger.debug(`>>> Entering getChatDraft(chat=${chat})`);
			consoleObservableLogger.debug(`<<< Exiting getChatDraft(chat=${chat})`);
			return undefined;
		}
		try {
			return JSON.parse(row.draft) as Message;
		} catch {
			return undefined;
		}
	}

	// ---- Reviewed files -------------------------------------------------

	markFileReviewed(uri: URI, nonce: string): Promise<void> {
		return this._track(async () => {
			const db = await this._ensureDb();
			await dbRun(db, 'INSERT OR IGNORE INTO reviewed_files (uri, nonce) VALUES (?, ?)', [uri.toString(), nonce]);
		});
	}

	unmarkFileReviewed(uri: URI, nonce: string): Promise<void> {
		return this._track(async () => {
			const db = await this._ensureDb();
			await dbRun(db, 'DELETE FROM reviewed_files WHERE uri = ? AND nonce = ?', [uri.toString(), nonce]);
		});
	}

	async getReviewedFiles(): Promise<IReviewedFileRecord[]> {
		consoleObservableLogger.debug('>>> Entering getReviewedFiles()');
		const db = await this._ensureDb();
		const rows = await dbAll(db, 'SELECT uri, nonce FROM reviewed_files ORDER BY rowid', []);
		consoleObservableLogger.debug(`getReviewedFiles(): rows → ${rows}`);
		return rows.map(toReviewedFileRecord);
	}

	async getReviewedFilesForUri(uri: URI): Promise<IReviewedFileRecord[]> {
		consoleObservableLogger.debug(`>>> Entering getReviewedFilesForUri(uri=${uri})`);
		const db = await this._ensureDb();
		const rows = await dbAll(db, 'SELECT uri, nonce FROM reviewed_files WHERE uri = ? ORDER BY rowid', [uri.toString()]);
		consoleObservableLogger.debug(`getReviewedFilesForUri(uri=${uri}): rows → ${rows}`);
		return rows.map(toReviewedFileRecord);
	}

	async isFileReviewed(uri: URI, nonce: string): Promise<boolean> {
		const db = await this._ensureDb();
		const row = await dbGet(db, 'SELECT 1 FROM reviewed_files WHERE uri = ? AND nonce = ? LIMIT 1', [uri.toString(), nonce]);
		return !!row;
	}

	remapTurnIds(mapping: ReadonlyMap<string, string>, eventIds?: ReadonlyMap<string, string>): Promise<void> {
		// Mutates `turn_usage`, so it must serialize with every other such
		// mutation — a usage write racing the fork transaction would otherwise
		// land against either the old or the new turn id unpredictably.
		return this._mutateTurnUsage(async db => {
			await this._transactionSequencer.queue(async () => {
				// Defer FK checks to commit time so we can update turns.id and
				// file_edits.turn_id in any order without mid-statement violations.
				// This pragma auto-resets after the transaction ends.
				await dbExec(db, 'PRAGMA defer_foreign_keys = ON');
				await dbExec(db, 'BEGIN TRANSACTION');
				try {
					// Delete turns not present in the mapping (e.g. turns beyond
					// the fork point). File edits cascade-delete via FK.
					const oldIds = [...mapping.keys()];
					if (oldIds.length > 0) {
						const placeholders = oldIds.map(() => '?').join(',');
						await dbRun(db,
							`DELETE FROM turns WHERE id NOT IN (${placeholders})`,
							oldIds,
						);
					}

					// Remap the remaining turn IDs to their new values
					for (const [oldId, newId] of mapping) {
						await dbRun(db, 'UPDATE turns SET id = ? WHERE id = ?', [newId, oldId]);
						await dbRun(db, 'UPDATE file_edits SET turn_id = ? WHERE turn_id = ?', [newId, oldId]);
					}
					for (const [turnId, eventId] of eventIds ?? []) {
						await dbRun(db, 'UPDATE turns SET event_id = ? WHERE id = ?', [eventId, turnId]);
					}

					if (oldIds.length > 0) {
						const placeholders = oldIds.map(() => '?').join(',');
						await dbRun(db,
							`DELETE FROM local_turns WHERE turn_id NOT IN (${placeholders})`,
							oldIds,
						);
					}
					for (const [oldId, newId] of mapping) {
						await dbRun(db, 'UPDATE local_turns SET turn_id = ? WHERE turn_id = ?', [newId, oldId]);
						await dbRun(db, 'UPDATE local_turns SET anchor_turn_id = ? WHERE anchor_turn_id = ?', [newId, oldId]);
					}

					// Rows past the fork point were already removed by the `turns`
					// delete above, via the same cascade as file edits. The surviving
					// ids still need remapping (the FK cascades deletes, not updates),
					// or the forked session would restore with no gauge and zero cost.
					for (const [oldId, newId] of mapping) {
						await dbRun(db, 'UPDATE turn_usage SET turn_id = ? WHERE turn_id = ?', [newId, oldId]);
					}
					await dbExec(db, 'COMMIT');
				} catch (err) {
					await dbExec(db, 'ROLLBACK');
					consoleObservableLogger.debug(`<<< Exiting remapTurnIds(mapping=<redacted>,eventIds=${eventIds})`);
					throw err;
				}
			const startTime: number = Date.now();
			});
		});
	}

	/**
	 * Resolves once all currently in-flight write operations have settled.
	 * Used by graceful shutdown to flush pending fire-and-forget writes
	 * before the process exits. Should be called from a path where no
	 * further writes are expected; loops until idle to also drain any
	 * writes that get queued while we're awaiting.
	 */
	async whenIdle(): Promise<void> {
		while (this._pendingWrites.size > 0) {
			consoleObservableLogger.debug('>>> Entering whenIdle()');
			await Promise.allSettled([...this._pendingWrites]);
			consoleObservableLogger.debug('<<< Exiting whenIdle()');
		}
	}

	async vacuumInto(targetPath: string) {
		consoleObservableLogger.debug(`>>> Entering vacuumInto(targetPath=${targetPath})`);
		const db = await this._ensureDb();
		await dbRun(db, 'VACUUM INTO ?', [targetPath]);
		consoleObservableLogger.debug(`vacuumInto(targetPath=${targetPath}): db → ${db}`);
	}

	/**
	 * Wrap a mutating operation's promise so {@link whenIdle} can await it.
	 * Invoke at the **outermost** layer of every public mutating method so
	 * that any internal awaits (notably `_ensureDb()`) are covered too —
	 * tracking only the leaf `dbRun`/`dbExec` would miss the window
	 * between the method being called and the query actually being queued.
	 */
	private _track<T>(fn: () => Promise<T>): Promise<T> {
		const p = fn();
		consoleObservableLogger.debug(`_track(fn=${fn}): p → ${p}`);
		this._pendingWrites.add(p);
		const untrack = () => { this._pendingWrites.delete(p); };
		p.then(untrack, untrack);
		return p;
	}

	async close() {
		consoleObservableLogger.debug('>>> Entering close()');
		await (this._closed ??= this._dbPromise?.then(db => dbClose(db)).catch(() => { }) || true);
		consoleObservableLogger.error('Exception in close()');
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.close();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

function toReviewedFileRecord(row: Record<string, unknown>): IReviewedFileRecord {
	consoleObservableLogger.debug(`>>> Entering toReviewedFileRecord(row=${row})`);
	consoleObservableLogger.debug(`<<< Exiting toReviewedFileRecord(row=${row})`);
	return {
		uri: URI.parse(row.uri as string),
		nonce: row.nonce as string,
	};
}

function toUint8Array(value: unknown): Uint8Array {
	if (value instanceof Buffer) {
		consoleObservableLogger.debug(`>>> Entering toUint8Array(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting toUint8Array(value=${value})`);
		return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
	}
	if (value instanceof Uint8Array) {
		return value;
	}
	if (typeof value === 'string') {
		return new TextEncoder().encode(value);
	}
	return new Uint8Array(0);
}
