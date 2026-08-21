/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();

type ResourceToKey = (uri: vscode.Uri) => string;

const defaultResourceToKey = (resource: vscode.Uri): string => resource.toString();

export class ResourceMap<T> {

	readonly #map = new Map<string, { readonly uri: vscode.Uri; readonly value: T }>();

	readonly #toKey: ResourceToKey;

	constructor(toKey: ResourceToKey = defaultResourceToKey) {
		logger.debug(`>>> Entering constructor(toKey=${toKey})`);
		this.#toKey = toKey;
		logger.debug(`<<< Exiting constructor(toKey=${toKey})`);
	}

	public set(uri: vscode.Uri, value: T): this {
		logger.debug(`>>> Entering set(uri=${uri},value=${value})`);
		this.#map.set(this.#toKey(uri), { uri, value });
		logger.debug(`<<< Exiting set(uri=${uri},value=${value})`);
		return this;
	}

	public get(resource: vscode.Uri): T | undefined {
		logger.debug(`>>> Entering get(resource=${resource})`);
		logger.debug(`<<< Exiting get(resource=${resource})`);
		return this.#map.get(this.#toKey(resource))?.value;
	}

	public has(resource: vscode.Uri): boolean {
		logger.debug(`>>> Entering has(resource=${resource})`);
		logger.debug(`<<< Exiting has(resource=${resource})`);
		return this.#map.has(this.#toKey(resource));
	}

	public get size(): number {
		return this.#map.size;
	}

	public clear(): void {
		logger.debug('>>> Entering clear()');
		this.#map.clear();
		logger.debug('<<< Exiting clear()');
	}

	public delete(resource: vscode.Uri): boolean {
		logger.debug(`>>> Entering delete(resource=${resource})`);
		logger.debug(`<<< Exiting delete(resource=${resource})`);
		return this.#map.delete(this.#toKey(resource));
	}

	public *values(): IterableIterator<T> {
		for (const entry of this.#map.values()) {
			logger.debug('>>> Entering values()');
			yield entry.value;
			logger.debug('<<< Exiting values()');
		}
	}

	public *keys(): IterableIterator<vscode.Uri> {
		for (const entry of this.#map.values()) {
			logger.debug('>>> Entering keys()');
			yield entry.uri;
			logger.debug('<<< Exiting keys()');
		}
	}

	public *entries(): IterableIterator<[vscode.Uri, T]> {
		for (const entry of this.#map.values()) {
			logger.debug('>>> Entering entries()');
			yield [entry.uri, entry.value];
			logger.debug('<<< Exiting entries()');
		}
	}

	public [Symbol.iterator](): IterableIterator<[vscode.Uri, T]> {
		return this.entries();
	}
}
