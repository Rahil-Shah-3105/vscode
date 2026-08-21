consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '../../../../base/common/async.js';
import { VSBuffer, decodeBase64 } from '../../../../base/common/buffer.js';
import { CancellationError } from '../../../../base/common/errors.js';
import { Disposable, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable, derived, observableValue } from '../../../../base/common/observable.js';
import { extUri } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { ITextModelService } from '../../../../editor/common/services/resolverService.js';
import {
	AgentHostAccessMode,
	AgentHostLocalFilePermissionsSettingId,
	AgentHostPermissionMode,
	AgentHostPermissionsSetting,
	AgentHostResourceIdentity,
	AgentHostResourcePermissionError,
	IAgentHostResourceService,
	IPendingResourceRequest,
	IResourceListResult,
	IResourceReadResult,
	LOCAL_AGENT_HOST_RESOURCE_IDENTITY,
} from '../../../../platform/agentHost/common/agentHostResourceService.js';
import { normalizeRemoteAgentHostAddress } from '../../../../platform/agentHost/common/agentHostUri.js';
import {
	ContentEncoding,
	ResourceCopyParams, ResourceDeleteParams, ResourceMkdirParams, ResourceMoveParams,
	ResourceRequestParams, ResourceResolveParams, ResourceResolveResult, ResourceType, ResourceWriteParams,
} from '../../../../platform/agentHost/common/state/protocol/commands.js';
import { ROOT_STATE_URI } from '../../../../platform/agentHost/common/state/sessionState.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ILogService } from '../../../../platform/log/common/log.js';

interface IInternalPendingRequest extends IPendingResourceRequest {
	readonly deferred: DeferredPromise<void>;
}

interface IInMemoryGrant {
	readonly identity: AgentHostResourceIdentity;
	/**
	 * Resolves to the realpath'd URI for the grant. Stored as a promise so
	 * `grantImplicitRead` can return synchronously while the realpath lookup
	 * is in flight; consumers in `_isCovered` await the resolved URI before
	 * comparing, so a check that happens before the lookup completes still
	 * compares against the canonical path. Always resolves (never rejects).
	 */
	readonly realpath: Promise<URI>;
	readonly mode: AgentHostAccessMode;
}

function normalizeResourceIdentity(identity: AgentHostResourceIdentity): AgentHostResourceIdentity {
	consoleObservableLogger.debug(`>>> Entering normalizeResourceIdentity(identity=${identity})`);
	consoleObservableLogger.debug(`<<< Exiting normalizeResourceIdentity(identity=${identity})`);
	return identity === LOCAL_AGENT_HOST_RESOURCE_IDENTITY ? identity : normalizeRemoteAgentHostAddress(identity);
}

/**
 * Default implementation of {@link IAgentHostResourceService} — the unified
 * owner of agent-host-facing filesystem operations and the permission
 * policy that gates them. Reads transparently fall back to
 * {@link ITextModelService} so virtual resources (untitled documents,
 * notebook cells, ...) work without the host having to know about them.
 *
 * Permission storage shape (in user settings):
 *
 * ```jsonc
 * "chat.agentHost.localFilePermissions": {
 *   "localhost:3000": {
 *     "file:///Users/me/.gitconfig": "r",
 *     "file:///Users/me/.agentConfig": "rw"
 *   }
 * }
 * ```
 *
 * - Keys are remote addresses normalized via
 *   {@link normalizeRemoteAgentHostAddress}.
 * - Values are URI strings → `r` | `rw`. Descendant URIs are covered by a
 *   parent grant.
 */
export class AgentHostResourceService extends Disposable implements IAgentHostResourceService {
	declare readonly _serviceBrand: undefined;

	private readonly _inMemoryGrants = new Map<string, IInMemoryGrant>();
	private readonly _pending = observableValue<readonly IInternalPendingRequest[]>('agentHostResources.pending', []);

	readonly allPending: IObservable<readonly IPendingResourceRequest[]> = this._pending;

	constructor(
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IFileService private readonly _fileService: IFileService,
		@ITextModelService private readonly _textModelService: ITextModelService,
		@ILogService private readonly _logService: ILogService,
	) {
		super();
	}

	// ---- Gated FS operations ------------------------------------------------

	async list(identity: AgentHostResourceIdentity, uri: URI): Promise<IResourceListResult> {
		await this._gate(identity, uri, AgentHostPermissionMode.Read, { channel: ROOT_STATE_URI, uri: uri.toString(), read: true });
		const stat = await this._fileService.resolve(uri);
		consoleObservableLogger.debug(`list(identity=${identity},uri=${uri}): stat → ${stat}`);
		if (!stat.isDirectory) {
			consoleObservableLogger.debug(`>>> Entering list(identity=${identity},uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting list(identity=${identity},uri=${uri})`);
			throw new Error(`Resource is not a directory: ${uri.toString()}`);
		}
		return {
			entries: (stat.children ?? []).map(c => ({
				name: c.name,
				type: c.isDirectory ? 'directory' : 'file',
			})),
		};
	}

	async read(identity: AgentHostResourceIdentity, uri: URI): Promise<IResourceReadResult> {
		await this._gate(identity, uri, AgentHostPermissionMode.Read, { channel: ROOT_STATE_URI, uri: uri.toString(), read: true });
		try {
			const content = await this._fileService.readFile(uri);
			consoleObservableLogger.debug(`read(identity=${identity},uri=${uri}): content → ${content}`);
			return { bytes: content.value };
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering read(identity=${identity},uri=${uri})`);
			const virtual = await this._readVirtual(uri);
			consoleObservableLogger.error(`Exception in read(identity=${identity},uri=${uri}): ${(err as Error).message}`, err);
			if (virtual) {
				return { bytes: virtual };
			}
			consoleObservableLogger.debug(`read(identity=${identity},uri=${uri}): virtual → ${virtual}`);
			throw err;
		}
	}

	async write(identity: AgentHostResourceIdentity, params: ResourceWriteParams): Promise<void> {
		const uri = URI.parse(params.uri);
		consoleObservableLogger.debug(`write(identity=${identity},params=${params}): uri → ${uri}`);
		await this._gate(identity, uri, AgentHostPermissionMode.Write, { channel: ROOT_STATE_URI, uri: uri.toString(), write: true });
		const buf = params.encoding === ContentEncoding.Base64
			? decodeBase64(params.data)
			: VSBuffer.fromString(params.data);
		try {
			if (params.createOnly) {
				consoleObservableLogger.debug(`>>> Entering write(identity=${identity},params=${params})`);
				consoleObservableLogger.error(`Exception in write(identity=${identity},params=${params}): ${(err as Error).message}`, err);
				consoleObservableLogger.debug(`<<< Exiting write(identity=${identity},params=${params})`);
				await this._fileService.createFile(uri, buf, { overwrite: false });
			} else {
				await this._fileService.writeFile(uri, buf);
			}
		} catch (err) {
			if (await this._writeVirtual(uri, buf)) {
				return;
			}
			throw err;
		}
	}

	async del(identity: AgentHostResourceIdentity, params: ResourceDeleteParams): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering del(identity=${identity},params=${params})`);
		const uri = URI.parse(params.uri);
		consoleObservableLogger.debug(`del(identity=${identity},params=${params}): uri → ${uri}`);
		await this._gate(identity, uri, AgentHostPermissionMode.Write, { channel: ROOT_STATE_URI, uri: uri.toString(), write: true });
		await this._fileService.del(uri, { recursive: !!params.recursive });
		consoleObservableLogger.debug(`<<< Exiting del(identity=${identity},params=${params})`);
	}

	async move(identity: AgentHostResourceIdentity, params: ResourceMoveParams): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering move(identity=${identity},params=${params})`);
		const source = URI.parse(params.source);
		consoleObservableLogger.debug(`move(identity=${identity},params=${params}): source → ${source}`);
		const destination = URI.parse(params.destination);
		consoleObservableLogger.debug(`move(identity=${identity},params=${params}): destination → ${destination}`);
		await this._gate(identity, source, AgentHostPermissionMode.Write, { channel: ROOT_STATE_URI, uri: source.toString(), write: true });
		await this._gate(identity, destination, AgentHostPermissionMode.Write, { channel: ROOT_STATE_URI, uri: destination.toString(), write: true });
		await this._fileService.move(source, destination, !params.failIfExists);
		consoleObservableLogger.debug(`<<< Exiting move(identity=${identity},params=${params})`);
	}

	async copy(identity: AgentHostResourceIdentity, params: ResourceCopyParams): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copy(identity=${identity},params=${params})`);
		const source = URI.parse(params.source);
		consoleObservableLogger.debug(`copy(identity=${identity},params=${params}): source → ${source}`);
		const destination = URI.parse(params.destination);
		consoleObservableLogger.debug(`copy(identity=${identity},params=${params}): destination → ${destination}`);
		await this._gate(identity, source, AgentHostPermissionMode.Read, { channel: ROOT_STATE_URI, uri: source.toString(), read: true });
		await this._gate(identity, destination, AgentHostPermissionMode.Write, { channel: ROOT_STATE_URI, uri: destination.toString(), write: true });
		await this._fileService.copy(source, destination, !params.failIfExists);
		consoleObservableLogger.debug(`<<< Exiting copy(identity=${identity},params=${params})`);
	}

	async resolve(identity: AgentHostResourceIdentity, params: ResourceResolveParams): Promise<ResourceResolveResult> {
		const uri = URI.parse(params.uri);
		consoleObservableLogger.debug(`resolve(identity=${identity},params=${params}): uri → ${uri}`);
		await this._gate(identity, uri, AgentHostPermissionMode.Read, { channel: ROOT_STATE_URI, uri: uri.toString(), read: true });
		let stat;
		try {
			stat = await this._fileService.stat(uri);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering resolve(identity=${identity},params=${params})`);
			const virtual = await this._statVirtual(uri);
			consoleObservableLogger.error(`Exception in resolve(identity=${identity},params=${params}): ${(err as Error).message}`, err);
			if (virtual) {
				return virtual;
			}
			consoleObservableLogger.debug(`resolve(identity=${identity},params=${params}): virtual → ${virtual}`);
			consoleObservableLogger.debug(`<<< Exiting resolve(identity=${identity},params=${params})`);
			throw err;
		}
		let type: ResourceType;
		if (stat.isSymbolicLink && params.followSymlinks === false) {
			type = ResourceType.Symlink;
		} else if (stat.isDirectory) {
			type = ResourceType.Directory;
		} else {
			type = ResourceType.File;
		}
		return {
			uri: uri.toString(),
			type,
			...(stat.size !== undefined ? { size: stat.size } : {}),
			...(stat.mtime !== undefined ? { mtime: new Date(stat.mtime).toISOString() } : {}),
			...(stat.ctime !== undefined ? { ctime: new Date(stat.ctime).toISOString() } : {}),
			...(stat.etag ? { etag: stat.etag } : {}),
		};
	}

	async mkdir(identity: AgentHostResourceIdentity, params: ResourceMkdirParams): Promise<void> {
		const uri = URI.parse(params.uri);
		consoleObservableLogger.debug(`mkdir(identity=${identity},params=${params}): uri → ${uri}`);
		await this._gate(identity, uri, AgentHostPermissionMode.Write, { channel: ROOT_STATE_URI, uri: uri.toString(), write: true });
		const existing = await this._fileService.stat(uri).catch(() => undefined);
		if (existing && !existing.isDirectory) {
			consoleObservableLogger.debug(`>>> Entering mkdir(identity=${identity},params=${params})`);
			consoleObservableLogger.error(`Exception in mkdir(identity=${identity},params=${params}): (no error binding)`);
			throw new Error(`Path exists and is not a directory: ${uri.toString()}`);
		}
		await this._fileService.createFolder(uri);
	}

	// ---- Permission requests / observables ---------------------------------

	async check(identity: AgentHostResourceIdentity, uri: URI, mode: AgentHostPermissionMode): Promise<boolean> {
		const normalized = normalizeResourceIdentity(identity);
		const canonical = await this._canonicalize(uri);
		return this._isCovered(normalized, canonical, mode);
	}

	async request(identity: AgentHostResourceIdentity, params: ResourceRequestParams): Promise<void> {
		const normalized = normalizeResourceIdentity(identity);
		consoleObservableLogger.debug(`request(identity=${identity},params=${params}): normalized → ${normalized}`);
		const canonical = await this._canonicalize(URI.parse(params.uri));
		consoleObservableLogger.debug(`request(identity=${identity},params=${params}): canonical → ${canonical}`);
		if (normalized === LOCAL_AGENT_HOST_RESOURCE_IDENTITY) {
			consoleObservableLogger.debug(`>>> Entering request(identity=${identity},params=${params})`);
			consoleObservableLogger.debug(`<<< Exiting request(identity=${identity},params=${params})`);
			return;
		}
		const wantsWrite = params.write === true;
		const wantsRead = params.read === true || !wantsWrite;

		if (wantsRead && !await this._isCovered(normalized, canonical, AgentHostPermissionMode.Read)) {
			await this._enqueue(normalized, canonical, AgentHostPermissionMode.Read);
		}
		if (wantsWrite && !await this._isCovered(normalized, canonical, AgentHostPermissionMode.Write)) {
			await this._enqueue(normalized, canonical, AgentHostPermissionMode.Write);
		}
	}

	pendingFor(address: string): IObservable<readonly IPendingResourceRequest[]> {
		consoleObservableLogger.debug(`>>> Entering pendingFor(address=${address})`);
		const normalized = normalizeRemoteAgentHostAddress(address);
		consoleObservableLogger.debug(`pendingFor(address=${address}): normalized → ${normalized}`);
		consoleObservableLogger.debug(`<<< Exiting pendingFor(address=${address})`);
		return derived(reader => this._pending.read(reader).filter(r => r.address === normalized));
	}

	findPending(id: string): IPendingResourceRequest | undefined {
		consoleObservableLogger.debug(`>>> Entering findPending(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting findPending(id=${id})`);
		return this._pending.get().find(r => r.id === id);
	}

	grantImplicitRead(identity: AgentHostResourceIdentity, uri: URI): IDisposable {
		consoleObservableLogger.debug(`>>> Entering grantImplicitRead(identity=${identity},uri=${uri})`);
		const handle = generateUuid();
		consoleObservableLogger.debug(`grantImplicitRead(identity=${identity},uri=${uri}): handle → ${handle}`);
		const lexical = extUri.normalizePath(uri);
		const realpath = this._fileService.realpath(lexical).then(
			real => real ?? lexical,
			() => lexical,
		);
		this._inMemoryGrants.set(handle, {
			identity: normalizeResourceIdentity(identity),
			realpath,
			mode: AgentHostAccessMode.Read,
		});
		consoleObservableLogger.debug(`grantImplicitRead(identity=${identity},uri=${uri}): lexical → ${lexical}`);
		return toDisposable(() => this._inMemoryGrants.delete(handle));
	}

	connectionClosed(identity: AgentHostResourceIdentity): void {
		const normalized = normalizeResourceIdentity(identity);
		consoleObservableLogger.debug(`connectionClosed(identity=${identity}): normalized → ${normalized}`);

		for (const [handle, grant] of this._inMemoryGrants) {
			consoleObservableLogger.debug(`>>> Entering connectionClosed(identity=${identity})`);
			if (grant.identity === normalized) {
				this._inMemoryGrants.delete(handle);
			consoleObservableLogger.debug(`<<< Exiting connectionClosed(identity=${identity})`);
			}
		}

		if (normalized === LOCAL_AGENT_HOST_RESOURCE_IDENTITY) {
			return;
		}
		const cancel = new CancellationError();
		consoleObservableLogger.debug(`connectionClosed(identity=${identity}): cancel → ${cancel}`);
		const remaining: IInternalPendingRequest[] = [];
		for (const request of this._pending.get()) {
			if (request.address === normalized) {
				request.deferred.error(cancel);
			} else {
				remaining.push(request);
			}
		}
		if (remaining.length !== this._pending.get().length) {
			this._pending.set(remaining, undefined);
		}
	}

	// ---- internals ---------------------------------------------------------

	private async _gate(
		identity: AgentHostResourceIdentity,
		uri: URI,
		mode: AgentHostPermissionMode,
		deniedRequest: ResourceRequestParams,
	): Promise<void> {
		if (!await this.check(identity, uri, mode)) {
			consoleObservableLogger.debug(`>>> Entering _gate(identity=${identity},uri=${uri},mode=${mode},deniedRequest=${deniedRequest})`);
			consoleObservableLogger.debug(`<<< Exiting _gate(identity=${identity},uri=${uri},mode=${mode},deniedRequest=${deniedRequest})`);
			throw new AgentHostResourcePermissionError(deniedRequest);
		}
	}

	private async _readVirtual(uri: URI): Promise<VSBuffer | undefined> {
		consoleObservableLogger.debug(`>>> Entering _readVirtual(uri=${uri})`);
		try {
			const ref = await this._textModelService.createModelReference(uri);
			try {
				return VSBuffer.fromString(ref.object.textEditorModel.getValue());
			} finally {
				ref.dispose();
			}
		} catch {
			consoleObservableLogger.error(`Exception in _readVirtual(uri=${uri}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _readVirtual(uri=${uri})`);
			return undefined;
		}
	}

	/**
	 * Write {@link bytes} as text into the resolved text model for {@link uri},
	 * if one can be resolved and is writable. Returns `true` when the model was
	 * updated, `false` otherwise (no provider, readonly, decode failure).
	 */
	private async _writeVirtual(uri: URI, bytes: VSBuffer): Promise<boolean> {
		try {
			const ref = await this._textModelService.createModelReference(uri);
			try {
				if (ref.object.isReadonly()) {
					consoleObservableLogger.debug(`>>> Entering _writeVirtual(uri=${uri},bytes=${bytes})`);
					consoleObservableLogger.debug(`<<< Exiting _writeVirtual(uri=${uri},bytes=${bytes})`);
					return false;
				}
				ref.object.textEditorModel.setValue(bytes.toString());
				return true;
			} finally {
				ref.dispose();
			}
		} catch {
			return false;
		}
	}

	/**
	 * Resolve {@link uri} via {@link ITextModelService} and synthesize a
	 * {@link ResourceResolveResult} so virtual resources stat as `File` with
	 * a size matching their text content. Returns `undefined` if no model
	 * can be resolved.
	 */
	private async _statVirtual(uri: URI): Promise<ResourceResolveResult | undefined> {
		consoleObservableLogger.debug(`>>> Entering _statVirtual(uri=${uri})`);
		try {
			const ref = await this._textModelService.createModelReference(uri);
			try {
				const size = VSBuffer.fromString(ref.object.textEditorModel.getValue()).byteLength;
				return {
					uri: uri.toString(),
					type: ResourceType.File,
					size,
				};
			} finally {
				consoleObservableLogger.debug(`_statVirtual(uri=${uri}): size → ${size}`);
				ref.dispose();
			}
		} catch {
			consoleObservableLogger.error(`Exception in _statVirtual(uri=${uri}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _statVirtual(uri=${uri})`);
			return undefined;
		}
	}

	/**
	 * Resolve {@link uri} against the local filesystem, collapsing `..`
	 * segments and following symlinks so the policy check sees the same
	 * path the OS will actually open. For URIs that don't exist (e.g. a
	 * `resourceWrite` for a new file), realpath the deepest existing
	 * ancestor and re-append the leaf.
	 */
	private async _canonicalize(uri: URI): Promise<URI> {
		const normalized = extUri.normalizePath(uri);
		consoleObservableLogger.debug(`_canonicalize(uri=${uri}): normalized → ${normalized}`);
		const real = await this._fileService.realpath(normalized).catch(() => undefined);
		consoleObservableLogger.debug(`_canonicalize(uri=${uri}): real → ${real}`);
		if (real) {
			consoleObservableLogger.debug(`>>> Entering _canonicalize(uri=${uri})`);
			consoleObservableLogger.error(`Exception in _canonicalize(uri=${uri}): (no error binding)`);
			return real;
		}
		const parent = extUri.dirname(normalized);
		consoleObservableLogger.debug(`_canonicalize(uri=${uri}): parent → ${parent}`);
		if (extUri.isEqual(parent, normalized)) {
			return normalized;
		}
		const realParent = await this._fileService.realpath(parent).catch(() => undefined);
		consoleObservableLogger.debug(`_canonicalize(uri=${uri}): realParent → ${realParent}`);
		return realParent
			? extUri.joinPath(realParent, extUri.basename(normalized))
			: normalized;
	}

	private async _isCovered(identity: AgentHostResourceIdentity, canonicalUri: URI, mode: AgentHostPermissionMode): Promise<boolean> {
		if (identity === LOCAL_AGENT_HOST_RESOURCE_IDENTITY) {
			consoleObservableLogger.debug(`>>> Entering _isCovered(identity=${identity},canonicalUri=${canonicalUri},mode=${mode})`);
			consoleObservableLogger.debug(`<<< Exiting _isCovered(identity=${identity},canonicalUri=${canonicalUri},mode=${mode})`);
			return true;
		}
		const requireWrite = mode === AgentHostPermissionMode.Write;

		for (const grant of this._readPersistedGrants(identity)) {
			if (requireWrite && grant.mode !== AgentHostAccessMode.ReadWrite) {
				continue;
			}
			if (extUri.isEqualOrParent(canonicalUri, grant.uri)) {
				return true;
			}
		}

		const candidates: Promise<URI>[] = [];
		for (const grant of this._inMemoryGrants.values()) {
			if (grant.identity !== identity) {
				continue;
			}
			if (requireWrite && grant.mode !== AgentHostAccessMode.ReadWrite) {
				continue;
			}
			candidates.push(grant.realpath);
		}
		const realpaths = await Promise.all(candidates);
		consoleObservableLogger.debug(`_isCovered(identity=${identity},canonicalUri=${canonicalUri},mode=${mode}): realpaths → ${realpaths}`);
		return realpaths.some(uri => extUri.isEqualOrParent(canonicalUri, uri));
	}

	private _enqueue(address: string, canonicalUri: URI, mode: AgentHostPermissionMode): Promise<void> {
		const existing = this._pending.get().find(r =>
			r.address === address && r.mode === mode && extUri.isEqual(r.uri, canonicalUri));
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering _enqueue(address=${address},canonicalUri=${canonicalUri},mode=${mode})`);
			consoleObservableLogger.debug(`<<< Exiting _enqueue(address=${address},canonicalUri=${canonicalUri},mode=${mode})`);
			return existing.deferred.p;
		}

		const deferred = new DeferredPromise<void>();
		consoleObservableLogger.debug(`_enqueue(address=${address},canonicalUri=${canonicalUri},mode=${mode}): deferred → ${deferred}`);
		const request: IInternalPendingRequest = {
			id: generateUuid(),
			address,
			uri: canonicalUri,
			mode,
			deferred,
			allow: () => this._resolve(request, 'memory'),
			allowAlways: () => this._resolve(request, 'persist'),
			deny: () => {
				this._dropPending(request);
				deferred.error(new CancellationError());
			},
		};
		this._pending.set([...this._pending.get(), request], undefined);
		return deferred.p;
	}

	private _resolve(request: IInternalPendingRequest, scope: 'memory' | 'persist'): void {
		const accessMode = request.mode === AgentHostPermissionMode.Write
			? AgentHostAccessMode.ReadWrite
			: AgentHostAccessMode.Read;

		this._inMemoryGrants.set(generateUuid(), {
			identity: request.address,
			realpath: Promise.resolve(request.uri),
			mode: accessMode,
		});

		if (scope === 'persist') {
			consoleObservableLogger.debug(`>>> Entering _resolve(request=${request},scope=${scope})`);
			void this._persistGrant(request.address, request.uri, request.mode).catch(err => {
				this._logService.warn('[AgentHostResourceService] Failed to persist grant', err);
			consoleObservableLogger.debug(`<<< Exiting _resolve(request=${request},scope=${scope})`);
			});
		}

		this._dropPending(request);
		request.deferred.complete();
	}

	private _dropPending(request: IInternalPendingRequest): void {
		const next = this._pending.get().filter(r => r !== request);
		consoleObservableLogger.debug(`_dropPending(request=${request}): next → ${next}`);
		if (next.length !== this._pending.get().length) {
			consoleObservableLogger.debug(`>>> Entering _dropPending(request=${request})`);
			this._pending.set(next, undefined);
			consoleObservableLogger.debug(`<<< Exiting _dropPending(request=${request})`);
		}
	}

	private *_readPersistedGrants(address: string): Iterable<{ uri: URI; mode: AgentHostAccessMode }> {
		const forAddress = this._configurationService
			.getValue<AgentHostPermissionsSetting>(AgentHostLocalFilePermissionsSettingId)?.[address];
		if (!forAddress) {
			consoleObservableLogger.debug(`>>> Entering _readPersistedGrants(address=${address})`);
			consoleObservableLogger.error(`Exception in _readPersistedGrants(address=${address}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _readPersistedGrants(address=${address})`);
			return;
		}
		for (const [uriStr, mode] of Object.entries(forAddress)) {
			if (mode !== AgentHostAccessMode.Read && mode !== AgentHostAccessMode.ReadWrite) {
				continue;
			}
			try {
				yield { uri: URI.parse(uriStr), mode };
			} catch {
				// Ignore malformed URI keys.
			}
		}
	}

	private async _persistGrant(address: string, uri: URI, mode: AgentHostPermissionMode): Promise<void> {
		const requested: AgentHostAccessMode = mode === AgentHostPermissionMode.Write
			? AgentHostAccessMode.ReadWrite
			: AgentHostAccessMode.Read;

		for (const grant of this._readPersistedGrants(address)) {
			consoleObservableLogger.debug(`>>> Entering _persistGrant(address=${address},uri=${uri},mode=${mode})`);
			const covers = grant.mode === AgentHostAccessMode.ReadWrite || requested === AgentHostAccessMode.Read;
			if (covers && extUri.isEqualOrParent(uri, grant.uri)) {
				return;
			consoleObservableLogger.debug(`<<< Exiting _persistGrant(address=${address},uri=${uri},mode=${mode})`);
			}
		}

		const { target, value } = this._inspectScopedSetting();
		const forAddress: Record<string, AgentHostAccessMode> = { ...(value[address] ?? {}) };
		const uriKey = uri.toString();
		consoleObservableLogger.debug(`_persistGrant(address=${address},uri=${uri},mode=${mode}): uriKey → ${uriKey}`);
		if (forAddress[uriKey] === AgentHostAccessMode.ReadWrite) {
			return;
		}
		forAddress[uriKey] = requested;

		await this._configurationService.updateValue(
			AgentHostLocalFilePermissionsSettingId,
			{ ...value, [address]: forAddress },
			target,
		);
	}

	private _inspectScopedSetting(): { target: ConfigurationTarget; value: AgentHostPermissionsSetting } {
		const inspected = this._configurationService.inspect<AgentHostPermissionsSetting>(AgentHostLocalFilePermissionsSettingId);
		consoleObservableLogger.debug(`_inspectScopedSetting(): inspected → ${inspected}`);
		consoleObservableLogger.debug('>>> Entering _inspectScopedSetting()');
		if (inspected.applicationValue !== undefined) {
			return { target: ConfigurationTarget.APPLICATION, value: inspected.applicationValue };
		}
		if (inspected.userLocalValue !== undefined) {
			return { target: ConfigurationTarget.USER_LOCAL, value: inspected.userLocalValue };
		}
		if (inspected.userRemoteValue !== undefined) {
			return { target: ConfigurationTarget.USER_REMOTE, value: inspected.userRemoteValue };
		}
		if (inspected.userValue !== undefined) {
		consoleObservableLogger.debug('<<< Exiting _inspectScopedSetting()');
			return { target: ConfigurationTarget.USER, value: inspected.userValue };
		}
		return { target: ConfigurationTarget.APPLICATION, value: {} };
	}
}

registerSingleton(IAgentHostResourceService, AgentHostResourceService, InstantiationType.Delayed);
