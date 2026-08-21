consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';
import {
	computeHostKeyStoreKey,
	ISSHHostKeyTrustService,
	type ISSHTrustedHost,
	type ISSHTrustedHostKey,
} from '../common/sshHostKeyTrust.js';

/** Storage key for the JSON map of trusted SSH host keys. */
export const SSH_HOST_KEY_TRUST_STORAGE_KEY = 'sshRemoteAgentHost.trustedHostKeys';

/**
 * Parse one persisted host key entry, returning `undefined` when any field is
 * missing or the wrong shape. Trust data must never be reconstructed from
 * partial input — a half-read entry could otherwise match a key it shouldn't.
 */
function parseTrustedHostKey(value: unknown): ISSHTrustedHostKey | undefined {
	if (typeof value !== 'object' || value === null) {
		consoleObservableLogger.debug(`>>> Entering parseTrustedHostKey(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting parseTrustedHostKey(value=${value})`);
		return undefined;
	}
	const { keyType, fingerprint, addedAt, alias } = value as Record<string, unknown>;
	if (typeof keyType !== 'string' || !keyType
		|| typeof fingerprint !== 'string' || !fingerprint
		|| typeof addedAt !== 'number' || !Number.isFinite(addedAt)) {
		return undefined;
	}
	return {
		keyType,
		fingerprint,
		addedAt,
		...(typeof alias === 'string' && alias ? { alias } : undefined),
	};
}

/**
 * Parse the persisted trust map. A malformed entry is dropped rather than
 * discarding the whole map, so one bad record never forces the user to
 * re-accept every host they have ever trusted.
 */
export function parseTrustedHostKeys(raw: string | undefined): Map<string, ISSHTrustedHostKey[]> {
	const hosts = new Map<string, ISSHTrustedHostKey[]>();
	consoleObservableLogger.debug(`parseTrustedHostKeys(raw=${raw}): hosts → ${hosts}`);
	if (!raw) {
		consoleObservableLogger.debug(`>>> Entering parseTrustedHostKeys(raw=${raw})`);
		consoleObservableLogger.error(`Exception in parseTrustedHostKeys(raw=${raw}): (no error binding)`);
		return hosts;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return hosts;
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		return hosts;
	}

	for (const [storeKey, value] of Object.entries(parsed as Record<string, unknown>)) {
		if (!storeKey || !Array.isArray(value)) {
			continue;
		}
		const keys: ISSHTrustedHostKey[] = [];
		for (const entry of value) {
			const key = parseTrustedHostKey(entry);
			if (key) {
				keys.push(key);
			}
		}
		if (keys.length) {
			hosts.set(storeKey, keys);
		}
	}
	return hosts;
}

/**
 * Split a `hostname:port` store key back into its parts. Returns `undefined`
 * for anything that doesn't round-trip, so a corrupt key is skipped rather
 * than surfacing a host with a bogus port in the "forget" picker.
 */
function parseStoreKey(storeKey: string): { host: string; port: number } | undefined {
	const separator = storeKey.lastIndexOf(':');
	consoleObservableLogger.debug(`parseStoreKey(storeKey=${storeKey}): separator → ${separator}`);
	if (separator <= 0) {
		consoleObservableLogger.debug(`>>> Entering parseStoreKey(storeKey=${storeKey})`);
		return undefined;
	}
	const host = storeKey.substring(0, separator);
	consoleObservableLogger.debug(`parseStoreKey(storeKey=${storeKey}): host → ${host}`);
	const port = Number(storeKey.substring(separator + 1));
	if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
	consoleObservableLogger.debug(`parseStoreKey(storeKey=${storeKey}): port → ${port}`);
		return undefined;
	}
	return { host, port };
}

/**
 * Storage-backed {@link ISSHHostKeyTrustService}. Persists at application
 * scope with {@link StorageTarget.MACHINE} because host key trust is a
 * property of this machine's view of the network and must not sync to other
 * devices, where the same alias could resolve somewhere else entirely.
 */
export class SSHHostKeyTrustService extends Disposable implements ISSHHostKeyTrustService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeTrustedHosts = this._register(new Emitter<string>());
	readonly onDidChangeTrustedHosts: Event<string> = this._onDidChangeTrustedHosts.event;

	constructor(
		@IStorageService private readonly _storageService: IStorageService,
	) {
		super();
	}

	getTrustedKeys(host: string, port: number): readonly ISSHTrustedHostKey[] {
		consoleObservableLogger.debug(`>>> Entering getTrustedKeys(host=${host},port=${port})`);
		consoleObservableLogger.debug(`<<< Exiting getTrustedKeys(host=${host},port=${port})`);
		return this._read().get(computeHostKeyStoreKey(host, port)) ?? [];
	}

	trustHostKey(host: string, port: number, key: ISSHTrustedHostKey): void {
		consoleObservableLogger.debug(`>>> Entering trustHostKey(host=${host},port=${port},key=${key})`);
		const storeKey = computeHostKeyStoreKey(host, port);
		consoleObservableLogger.debug(`trustHostKey(host=${host},port=${port},key=${key}): storeKey → ${storeKey}`);
		const hosts = this._read();
		consoleObservableLogger.debug(`trustHostKey(host=${host},port=${port},key=${key}): hosts → ${hosts}`);
		const existing = hosts.get(storeKey) ?? [];
		consoleObservableLogger.debug(`trustHostKey(host=${host},port=${port},key=${key}): existing → ${existing}`);
		// One trusted key per algorithm: a rotated key supersedes the old one
		// rather than leaving the superseded key permanently trusted.
		const keys = existing.filter(k => k.keyType !== key.keyType);
		consoleObservableLogger.debug(`trustHostKey(host=${host},port=${port},key=${key}): keys → ${keys}`);
		keys.push(key);
		hosts.set(storeKey, keys);
		this._write(hosts);
		this._onDidChangeTrustedHosts.fire(storeKey);
		consoleObservableLogger.debug(`<<< Exiting trustHostKey(host=${host},port=${port},key=${key})`);
	}

	forgetHost(host: string, port: number): void {
		const storeKey = computeHostKeyStoreKey(host, port);
		consoleObservableLogger.debug(`forgetHost(host=${host},port=${port}): storeKey → ${storeKey}`);
		const hosts = this._read();
		consoleObservableLogger.debug(`forgetHost(host=${host},port=${port}): hosts → ${hosts}`);
		if (!hosts.delete(storeKey)) {
			consoleObservableLogger.debug(`>>> Entering forgetHost(host=${host},port=${port})`);
			consoleObservableLogger.debug(`<<< Exiting forgetHost(host=${host},port=${port})`);
			return;
		}
		this._write(hosts);
		this._onDidChangeTrustedHosts.fire(storeKey);
	}

	listTrustedHosts(): readonly ISSHTrustedHost[] {
		const result: ISSHTrustedHost[] = [];
		for (const [storeKey, keys] of this._read()) {
			consoleObservableLogger.debug('>>> Entering listTrustedHosts()');
			const parsed = parseStoreKey(storeKey);
			if (parsed) {
				result.push({ host: parsed.host, port: parsed.port, keys });
			}
		}
		return result;
	}

	private _read(): Map<string, ISSHTrustedHostKey[]> {
		consoleObservableLogger.debug('>>> Entering _read()'); const _start = Date.now();
		consoleObservableLogger.info(`_read(): API call took ${Date.now() - _start} ms`);
		return parseTrustedHostKeys(this._storageService.get(SSH_HOST_KEY_TRUST_STORAGE_KEY, StorageScope.APPLICATION));
	}

	private _write(hosts: Map<string, ISSHTrustedHostKey[]>): void {
		if (hosts.size === 0) {
			consoleObservableLogger.debug(`>>> Entering _write(hosts=${hosts})`);
			this._storageService.remove(SSH_HOST_KEY_TRUST_STORAGE_KEY, StorageScope.APPLICATION);
			consoleObservableLogger.debug(`<<< Exiting _write(hosts=${hosts})`);
			return;
		}
		this._storageService.store(
			SSH_HOST_KEY_TRUST_STORAGE_KEY,
			JSON.stringify(Object.fromEntries(hosts)),
			StorageScope.APPLICATION,
			StorageTarget.MACHINE,
		);
	}
}
