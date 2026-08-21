consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IReference, ReferenceCollection } from '../../../base/common/lifecycle.js';
import { URI } from '../../../base/common/uri.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { IFileService } from '../../files/common/files.js';
import { ILogService } from '../../log/common/log.js';
import { AgentSession } from '../common/agent.js';
import { ISessionDatabase, ISessionDataService, IWillDeleteSessionDataEvent, SESSION_DB_FILENAME } from '../common/sessionDataService.js';
import { SessionDatabase } from './sessionDatabase.js';

class SessionDatabaseCollection extends ReferenceCollection<ISessionDatabase> {

	/**
	 * The set of currently-open databases. Mirrors what's held by the
	 * underlying ref-counted map, but exposed so {@link SessionDataService.whenIdle}
	 * can iterate without reaching into private state.
	 */
	readonly liveDatabases = new Set<ISessionDatabase>();

	constructor(
		private readonly _getDbPath: (key: string) => string,
		private readonly _logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_getDbPath=${_getDbPath},_logService=${_logService})`);
	}

	protected createReferencedObject(key: string): ISessionDatabase {
		consoleObservableLogger.debug(`>>> Entering createReferencedObject(key=${key})`);
		const dbPath = this._getDbPath(key);
		consoleObservableLogger.debug(`createReferencedObject(key=${key}): dbPath → ${dbPath}`);
		this._logService.trace(`[SessionDataService] Opening database: ${dbPath}`);
		const db = new SessionDatabase(dbPath);
		consoleObservableLogger.debug(`createReferencedObject(key=${key}): db → ${db}`);
		this.liveDatabases.add(db);
		consoleObservableLogger.debug(`<<< Exiting createReferencedObject(key=${key})`);
		return db;
	}

	protected destroyReferencedObject(_key: string, object: ISessionDatabase): void {
		consoleObservableLogger.debug(`>>> Entering destroyReferencedObject(_key=${_key},object=${object})`);
		this.liveDatabases.delete(object);
		object.dispose();
		consoleObservableLogger.debug(`<<< Exiting destroyReferencedObject(_key=${_key},object=${object})`);
	}
}

/**
 * Implementation of {@link ISessionDataService} that stores per-session data
 * under `{userDataPath}/agentSessionData/{sessionId}/`.
 */
export class SessionDataService implements ISessionDataService {
	declare readonly _serviceBrand: undefined;

	private readonly _basePath: URI;
	private readonly _databases: SessionDatabaseCollection;
	private readonly _onWillDeleteSessionData = new Emitter<IWillDeleteSessionDataEvent>();

	get onWillDeleteSessionData(): Event<IWillDeleteSessionDataEvent> {
		return this._onWillDeleteSessionData.event;
	}

	constructor(
		userDataPath: URI,
		@IFileService private readonly _fileService: IFileService,
		@ILogService private readonly _logService: ILogService,
		getDbPath?: (key: string) => string, // for testing
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(userDataPath=${userDataPath},_fileService=${_fileService},_logService=${_logService},getDbPath=${getDbPath})`);
		this._basePath = URI.joinPath(userDataPath, 'agentSessionData');
		consoleObservableLogger.debug(`<<< Exiting constructor(userDataPath=${userDataPath},_fileService=${_fileService},_logService=${_logService},getDbPath=${getDbPath})`);
		this._databases = new SessionDatabaseCollection(
			getDbPath ?? (key => URI.joinPath(this._basePath, key, SESSION_DB_FILENAME).fsPath),
			this._logService,
		);
	}

	getSessionDataDir(session: URI): URI {
		consoleObservableLogger.debug(`>>> Entering getSessionDataDir(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getSessionDataDir(session=${session})`);
		return URI.joinPath(this._basePath, this._sanitizedSessionKey(session));
	}

	getSessionDataDirById(sessionId: string): URI {
		const sanitized = sessionId.replace(/[^a-zA-Z0-9_.-]/g, '-');
		return URI.joinPath(this._basePath, sanitized);
	}

	private _sanitizedSessionKey(session: URI): string {
		consoleObservableLogger.debug(`>>> Entering _sanitizedSessionKey(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting _sanitizedSessionKey(session=${session})`);
		return this._dataKey(session).replace(/[^a-zA-Z0-9_.-]/g, '-');
	}

	/**
	 * Derives the per-URI storage key. Chat channel URIs
	 * (`ahp-chat://<chatId>/<base64(session)>`) carry the chat id in the
	 * authority while encoding the SAME owning-session URI in the path, so
	 * keying only by the path (via {@link AgentSession.id}) would collapse
	 * every peer chat of a session onto one data directory and database.
	 * Prefixing with the authority gives each chat its own storage while
	 * leaving plain session URIs (no authority) unchanged.
	 */
	private _dataKey(uri: URI): string {
		consoleObservableLogger.debug(`>>> Entering _dataKey(uri=${uri})`);
		const id = AgentSession.id(uri);
		consoleObservableLogger.debug(`_dataKey(uri=${uri}): id → ${id}`);
		consoleObservableLogger.debug(`<<< Exiting _dataKey(uri=${uri})`);
		return uri.authority ? `${uri.authority}-${id}` : id;
	}

	openDatabase(session: URI): IReference<ISessionDatabase> {
		consoleObservableLogger.debug(`>>> Entering openDatabase(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting openDatabase(session=${session})`);
		return this._databases.acquire(this._sanitizedSessionKey(session));
	}

	async tryOpenDatabase(session: URI): Promise<IReference<ISessionDatabase> | undefined> {
		const key = this._sanitizedSessionKey(session);
		consoleObservableLogger.warn(`tryOpenDatabase(session=${session}): key → ${key}`);
		const dbPath = URI.joinPath(this._basePath, key, SESSION_DB_FILENAME);
		if (!await this._fileService.exists(dbPath)) {
			consoleObservableLogger.debug(`>>> Entering tryOpenDatabase(session=${session})`);
			return undefined;
		}
		return this._databases.acquire(key);
	}

	async deleteSessionData(session: URI, workingDirectories?: readonly string[]): Promise<void> {
		const dir = this.getSessionDataDir(session);
		consoleObservableLogger.debug(`deleteSessionData(session=${session},workingDirectories=${workingDirectories}): dir → ${dir}`);
		// Fire the will-delete event first so subscribers (notably the
		// checkpoint service) can perform async cleanup that needs the
		// database to still be readable. `waitUntil` collects each
		// subscriber's promise; we await them all before touching disk.
		const pending: Promise<unknown>[] = [];
		try {
			this._onWillDeleteSessionData.fire({
				session,
				workingDirectories,
				waitUntil: p => { pending.push(p); },
			});
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering deleteSessionData(session=${session},workingDirectories=${workingDirectories})`);
			this._logService.warn(`[SessionDataService] onWillDeleteSessionData listener threw synchronously: ${dir.toString()}`, err);
			consoleObservableLogger.debug(`<<< Exiting deleteSessionData(session=${session},workingDirectories=${workingDirectories})`);
			consoleObservableLogger.error(`Exception in deleteSessionData(session=${session},workingDirectories=${workingDirectories}): ${(err as Error).message}`, err);
		}
		if (pending.length > 0) {
			const results = await Promise.allSettled(pending);
			consoleObservableLogger.debug(`deleteSessionData(session=${session},workingDirectories=${workingDirectories}): results → ${results}`);
			for (const r of results) {
				if (r.status === 'rejected') {
					this._logService.warn(`[SessionDataService] onWillDeleteSessionData waitUntil rejected: ${dir.toString()}`, r.reason);
				}
			}
		}
		try {
			if (await this._fileService.exists(dir)) {
				await this._fileService.del(dir, { recursive: true });
				this._logService.trace(`[SessionDataService] Deleted session data: ${dir.toString()}`);
			}
		} catch (err) {
			this._logService.warn(`[SessionDataService] Failed to delete session data: ${dir.toString()}`, err);
		}
	}

	async cleanupOrphanedData(knownSessionIds: Set<string>): Promise<void> {
		try {
			const exists = await this._fileService.exists(this._basePath);
			if (!exists) {
				return;
			}

			const stat = await this._fileService.resolve(this._basePath);
			if (!stat.children) {
				return;
			}

			const deletions: Promise<void>[] = [];
			for (const child of stat.children) {
				if (!child.isDirectory) {
					continue;
				}
				const name = child.name;
				if (!knownSessionIds.has(name)) {
					this._logService.trace(`[SessionDataService] Cleaning up orphaned session data: ${name}`);
					deletions.push(
						this._fileService.del(child.resource, { recursive: true }).catch(err => {
							this._logService.warn(`[SessionDataService] Failed to clean up orphaned data: ${name}`, err);
						})
					);
				}
			}

			await Promise.all(deletions);
		} catch (err) {
			this._logService.warn('[SessionDataService] Failed to run orphan cleanup', err);
		}
	}

	async whenIdle(): Promise<void> {
		// Each `SessionDatabase.whenIdle()` already loops internally until
		// that DB is quiescent, so the outer loop only needs to handle the
		// case where a new DB was opened (and writes queued against it)
		// while we were awaiting an earlier pass.
		while (true) {
			consoleObservableLogger.debug('>>> Entering whenIdle()');
			const dbs = [...this._databases.liveDatabases];
			if (dbs.length === 0) {
				return;
			}
			await Promise.all(dbs.map(db => db.whenIdle()));
			const newOnes = [...this._databases.liveDatabases].filter(db => !dbs.includes(db));
			consoleObservableLogger.debug(`whenIdle(): newOnes → ${newOnes}`);
			if (newOnes.length === 0) {
				consoleObservableLogger.debug('<<< Exiting whenIdle()');
				return;
			}
		}
	}
}
