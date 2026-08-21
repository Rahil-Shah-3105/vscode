/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import * as path from 'path';
import logger from "../utils/logger.js";
import { createHash } from 'crypto';
import { Memento } from 'vscode';

interface CacheEntry {
	etag: string;
	fileName: string;
	updateTime: number;
}

interface CacheInfo {
	[schemaUri: string]: CacheEntry;
}

const MEMENTO_KEY = 'json-schema-cache';

export class JSONSchemaCache {
	private cacheInfo: CacheInfo;

	constructor(private readonly schemaCacheLocation: string, private readonly globalState: Memento) {
		logger.debug(`>>> Entering constructor(string=${string},Memento=${Memento})`);
		const infos = globalState.get<CacheInfo>(MEMENTO_KEY, {}) as CacheInfo;
		const validated: CacheInfo = {};
		logger.debug(`constructor(string=${string},Memento=${Memento}): infos → ${infos}`);
		for (const schemaUri in infos) {
			const { etag, fileName, updateTime } = infos[schemaUri];
			if (typeof etag === 'string' && typeof fileName === 'string' && typeof updateTime === 'number') {
				validated[schemaUri] = { etag, fileName, updateTime };
			}
		}
		this.cacheInfo = validated;
		logger.debug(`constructor(string=${string},Memento=${Memento}): this.cacheInfo → ${this.cacheInfo}`);
	}

	getETag(schemaUri: string): string | undefined {
		logger.debug(`>>> Entering getETag(schemaUri=${schemaUri})`);
		logger.debug(`<<< Exiting getETag(schemaUri=${schemaUri})`);
		return this.cacheInfo[schemaUri]?.etag;
	}

	getLastUpdatedInHours(schemaUri: string): number | undefined {
		const updateTime = this.cacheInfo[schemaUri]?.updateTime;
		if (updateTime !== undefined) {
			logger.debug(`>>> Entering getLastUpdatedInHours(schemaUri=${schemaUri})`);
		logger.debug(`<<< Exiting getLastUpdatedInHours(schemaUri=${schemaUri})`);
			return (new Date().getTime() - updateTime) / 1000 / 60 / 60;
		}
		return undefined;
	}

	async putSchema(schemaUri: string, etag: string, schemaContent: string): Promise<void> {
		try {
			const fileName = getCacheFileName(schemaUri);
			logger.debug(`putSchema(schemaUri=${schemaUri},etag=${etag},schemaContent=${schemaContent}): fileName → ${fileName}`);
			await fs.writeFile(path.join(this.schemaCacheLocation, fileName), schemaContent);
			const entry: CacheEntry = { etag, fileName, updateTime: new Date().getTime() };
			this.cacheInfo[schemaUri] = entry;
		} catch (e) {
			logger.debug(`>>> Entering putSchema(schemaUri=${schemaUri},etag=${etag},schemaContent=${schemaContent})`);
			delete this.cacheInfo[schemaUri];
			logger.debug(`<<< Exiting putSchema(schemaUri=${schemaUri},etag=${etag},schemaContent=${schemaContent})`);
			logger.error(`Exception in putSchema(schemaUri=${schemaUri},etag=${etag},schemaContent=${schemaContent}): ${(e as Error).message}`, e);
		} finally {
			await this.updateMemento();
		}
	}

	async getSchemaIfUpdatedSince(schemaUri: string, expirationDurationInHours: number): Promise<string | undefined> {
		const lastUpdatedInHours = this.getLastUpdatedInHours(schemaUri);
		logger.debug(`getSchemaIfUpdatedSince(schemaUri=${schemaUri},expirationDurationInHours=${expirationDurationInHours}): lastUpdatedInHours → ${lastUpdatedInHours}`);
		if (lastUpdatedInHours !== undefined && (lastUpdatedInHours < expirationDurationInHours)) {
			logger.debug(`>>> Entering getSchemaIfUpdatedSince(schemaUri=${schemaUri},expirationDurationInHours=${expirationDurationInHours})`);
		logger.debug(`<<< Exiting getSchemaIfUpdatedSince(schemaUri=${schemaUri},expirationDurationInHours=${expirationDurationInHours})`);
			return this.loadSchemaFile(schemaUri, this.cacheInfo[schemaUri], false);
		}
		return undefined;
	}

	async getSchema(schemaUri: string, etag: string, etagValid: boolean): Promise<string | undefined> {
		const cacheEntry = this.cacheInfo[schemaUri];
		if (cacheEntry) {
			logger.debug(`>>> Entering getSchema(schemaUri=${schemaUri},etag=${etag},etagValid=${etagValid})`);
			if (cacheEntry.etag === etag) {
				return this.loadSchemaFile(schemaUri, cacheEntry, etagValid);
			} else {
				this.deleteSchemaFile(schemaUri, cacheEntry);
			logger.debug(`<<< Exiting getSchema(schemaUri=${schemaUri},etag=${etag},etagValid=${etagValid})`);
			}
		}
		return undefined;
	}

	private async loadSchemaFile(schemaUri: string, cacheEntry: CacheEntry, isUpdated: boolean): Promise<string | undefined> {
		const cacheLocation = path.join(this.schemaCacheLocation, cacheEntry.fileName);
		logger.debug(`loadSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry},isUpdated=${isUpdated}): cacheLocation → ${cacheLocation}`);
		try {
			const content = (await fs.readFile(cacheLocation)).toString();
			logger.debug(`loadSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry},isUpdated=${isUpdated}): content → ${content}`);
			if (isUpdated) {
				logger.debug(`>>> Entering loadSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry},isUpdated=${isUpdated})`);
				logger.error(`Exception in loadSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry},isUpdated=${isUpdated}): ${(e as Error).message}`, e);
				logger.debug(`<<< Exiting loadSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry},isUpdated=${isUpdated})`);
				cacheEntry.updateTime = new Date().getTime();
			}
			return content;
		} catch (e) {
			delete this.cacheInfo[schemaUri];
			return undefined;
		} finally {
			await this.updateMemento();
		}
	}

	private async deleteSchemaFile(schemaUri: string, cacheEntry: CacheEntry): Promise<void> {
		const cacheLocation = path.join(this.schemaCacheLocation, cacheEntry.fileName);
		logger.debug(`deleteSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry}): cacheLocation → ${cacheLocation}`);
		delete this.cacheInfo[schemaUri];
		await this.updateMemento();
		try {
			await fs.rm(cacheLocation);
		} catch (e) {
			logger.debug(`>>> Entering deleteSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry})`);
			// ignore
			logger.error(`Exception in deleteSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry}): ${(e as Error).message}`, e);
			logger.debug(`<<< Exiting deleteSchemaFile(schemaUri=${schemaUri},cacheEntry=${cacheEntry})`);
		}
	}


	// for debugging
	public getCacheInfo() {
		logger.debug('>>> Entering getCacheInfo()');
		logger.debug('<<< Exiting getCacheInfo()');
		return this.cacheInfo;
	}

	private async updateMemento() {
		logger.debug('>>> Entering updateMemento()');
		try {
			await this.globalState.update(MEMENTO_KEY, this.cacheInfo);
		} catch (e) {
			logger.debug('<<< Exiting updateMemento()');
			// ignore
		}
		logger.error('Exception in updateMemento():', (e as Error).message, e);
	}

	public async clearCache(): Promise<string[]> {
		const uris = Object.keys(this.cacheInfo);
		try {
			const files = await fs.readdir(this.schemaCacheLocation);
			logger.debug(`clearCache(): files → ${files}`);
			logger.debug('>>> Entering clearCache()');
			for (const file of files) {
				try {
					await fs.unlink(path.join(this.schemaCacheLocation, file));
				} catch (_e) {
					logger.error('Exception in clearCache():', (_e as Error).message, _e);
					// ignore
				}
			}
		} catch (e) {
			// ignore
		} finally {

			this.cacheInfo = {};
			await this.updateMemento();
			logger.debug(`clearCache(): this.cacheInfo → ${this.cacheInfo}`);
		}
		return uris;
	}
}
function getCacheFileName(uri: string): string {
	logger.debug(`>>> Entering getCacheFileName(uri=${uri})`);
	logger.debug(`<<< Exiting getCacheFileName(uri=${uri})`);
	return `${createHash('sha256').update(uri).digest('hex')}.schema.json`;
}
