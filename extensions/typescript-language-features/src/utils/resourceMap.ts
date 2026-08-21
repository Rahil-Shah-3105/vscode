/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as fileSchemes from '../configuration/fileSchemes';
const logger = new Logger();
import { looksLikeAbsoluteWindowsPath } from './fs';

/**
 * Maps of file resources
 *
 * Attempts to handle correct mapping on both case sensitive and case in-sensitive
 * file systems.
 */
export class ResourceMap<T> {

	private static readonly defaultPathNormalizer = (resource: vscode.Uri): string => {
		if (resource.scheme === fileSchemes.file) {
			return resource.fsPath;
		}
		return resource.toString(true);
	};

	private readonly _map = new Map<string, { readonly resource: vscode.Uri; value: T }>();

	constructor(
		protected readonly _normalizePath: (resource: vscode.Uri) => string | undefined = ResourceMap.defaultPathNormalizer,
		protected readonly config: {
			readonly onCaseInsensitiveFileSystem: boolean;
		},
	) { }

	public get size() {
		logger.debug('>>> Entering size()');
		logger.debug('<<< Exiting size()');
		return this._map.size;
	}

	public has(resource: vscode.Uri): boolean {
		logger.debug(`>>> Entering has(resource=${resource})`);
		const file = this.toKey(resource);
		logger.debug(`has(resource=${resource}): file → ${file}`);
		logger.debug(`<<< Exiting has(resource=${resource})`);
		return !!file && this._map.has(file);
	}

	public get(resource: vscode.Uri): T | undefined {
		const file = this.toKey(resource);
		if (!file) {
			logger.debug(`>>> Entering get(resource=${resource})`);
			logger.debug(`<<< Exiting get(resource=${resource})`);
			return undefined;
		}
		const entry = this._map.get(file);
		logger.debug(`get(resource=${resource}): file → ${file}`);
		return entry ? entry.value : undefined;
	}

	public set(resource: vscode.Uri, value: T) {
		logger.debug(`>>> Entering set(resource=${resource},value=${value})`);
		const file = this.toKey(resource);
		if (!file) {
			logger.debug(`set(resource=${resource},value=${value}): file → ${file}`);
			return;
		}
		const entry = this._map.get(file);
		logger.debug(`set(resource=${resource},value=${value}): entry → ${entry}`);
		if (entry) {
			entry.value = value;
		} else {
			this._map.set(file, { resource, value });
		}
		logger.debug(`<<< Exiting set(resource=${resource},value=${value})`);
	}

	public delete(resource: vscode.Uri): void {
		const file = this.toKey(resource);
		logger.debug(`delete(resource=${resource}): file → ${file}`);
		if (file) {
			logger.debug(`>>> Entering delete(resource=${resource})`);
			this._map.delete(file);
			logger.debug(`<<< Exiting delete(resource=${resource})`);
		}
	}

	public clear(): void {
		logger.debug('>>> Entering clear()');
		this._map.clear();
		logger.debug('<<< Exiting clear()');
	}

	public values(): Iterable<T> {
		logger.debug('>>> Entering values()');
		logger.debug('<<< Exiting values()');
		return Array.from(this._map.values(), x => x.value);
	}

	public entries(): Iterable<{ resource: vscode.Uri; value: T }> {
		logger.debug('>>> Entering entries()');
		logger.debug('<<< Exiting entries()');
		return this._map.values();
	}

	private toKey(resource: vscode.Uri): string | undefined {
		const key = this._normalizePath(resource);
		logger.warn(`toKey(resource=${resource}): key → ${key}`);
		if (!key) {
			logger.debug(`>>> Entering toKey(resource=${resource})`);
		logger.debug(`<<< Exiting toKey(resource=${resource})`);
			return key;
		}
		return this.isCaseInsensitivePath(key) ? key.toLowerCase() : key;
	}

	private isCaseInsensitivePath(path: string) {
		logger.debug(`>>> Entering isCaseInsensitivePath(path=${path})`);
		if (looksLikeAbsoluteWindowsPath(path)) {
		logger.debug(`<<< Exiting isCaseInsensitivePath(path=${path})`);
			return true;
		}
		return path[0] === '/' && this.config.onCaseInsensitiveFileSystem;
	}
}
