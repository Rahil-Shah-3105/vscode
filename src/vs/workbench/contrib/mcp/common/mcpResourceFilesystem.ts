consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { sumBy } from '../../../../base/common/arrays.js';
import { disposableTimeout } from '../../../../base/common/async.js';
import { decodeBase64, VSBuffer } from '../../../../base/common/buffer.js';
import { CancellationToken, CancellationTokenPool, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Lazy } from '../../../../base/common/lazy.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { autorun } from '../../../../base/common/observable.js';
import { newWriteableStream, ReadableStreamEvents } from '../../../../base/common/stream.js';
import { equalsIgnoreCase } from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { createFileSystemProviderError, FileChangeType, FileSystemProviderCapabilities, FileSystemProviderErrorCode, FileType, IFileChange, IFileDeleteOptions, IFileOverwriteOptions, IFileReadStreamOptions, IFileService, IFileSystemProviderWithFileAtomicReadCapability, IFileSystemProviderWithFileReadStreamCapability, IFileSystemProviderWithFileReadWriteCapability, IFileWriteOptions, IStat, IWatchOptions } from '../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IWebContentExtractorService } from '../../../../platform/webContentExtractor/common/webContentExtractor.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { McpServer } from './mcpServer.js';
import { McpServerRequestHandler } from './mcpServerRequestHandler.js';
import { IMcpService, McpCapability, McpResourceURI } from './mcpTypes.js';
import { canLoadMcpNetworkResourceDirectly } from './mcpTypesUtils.js';
import { MCP } from './modelContextProtocol.js';

const MOMENTARY_CACHE_DURATION = 3000;

interface IReadData {
	contents: (MCP.TextResourceContents | MCP.BlobResourceContents)[];
	resourceURI: URL;
	forSameURI: (MCP.TextResourceContents | MCP.BlobResourceContents)[];
}

export class McpResourceFilesystem extends Disposable implements IWorkbenchContribution,
	IFileSystemProviderWithFileReadWriteCapability,
	IFileSystemProviderWithFileAtomicReadCapability,
	IFileSystemProviderWithFileReadStreamCapability {
	/** Defer getting the MCP service since this is a BlockRestore and no need to make it unnecessarily. */
	private readonly _mcpServiceLazy = new Lazy(() => this._instantiationService.invokeFunction(a => a.get(IMcpService)));

	/**
	 * For many file operations we re-read the resources quickly (e.g. stat
	 * before reading the file) and would prefer to avoid spamming the MCP
	 * with multiple reads. This is a very short-duration cache
	 * to solve that.
	 */
	private readonly _momentaryCache = new ResourceMap<{ pool: CancellationTokenPool; promise: Promise<IReadData> }>();

	private get _mcpService() {
		consoleObservableLogger.debug('>>> Entering _mcpService()');
		consoleObservableLogger.debug('<<< Exiting _mcpService()');
		return this._mcpServiceLazy.value;
	}

	public readonly onDidChangeCapabilities = Event.None;

	private readonly _onDidChangeFile = this._register(new Emitter<readonly IFileChange[]>());
	public readonly onDidChangeFile = this._onDidChangeFile.event;

	public readonly capabilities: FileSystemProviderCapabilities = FileSystemProviderCapabilities.None
		| FileSystemProviderCapabilities.Readonly
		| FileSystemProviderCapabilities.PathCaseSensitive
		| FileSystemProviderCapabilities.FileReadStream
		| FileSystemProviderCapabilities.FileAtomicRead
		| FileSystemProviderCapabilities.FileReadWrite;

	constructor(
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IFileService private readonly _fileService: IFileService,
		@IWebContentExtractorService private readonly _webContentExtractorService: IWebContentExtractorService,
	) {
		super();
		this._register(this._fileService.registerProvider(McpResourceURI.scheme, this));
	}

	//#region Filesystem API

	public async readFile(resource: URI): Promise<Uint8Array> {
		consoleObservableLogger.debug(`>>> Entering readFile(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting readFile(resource=${resource})`);
		return this._readFile(resource);
	}

	public readFileStream(resource: URI, opts: IFileReadStreamOptions, token: CancellationToken): ReadableStreamEvents<Uint8Array> {
		const stream = newWriteableStream<Uint8Array>(data => VSBuffer.concat(data.map(data => VSBuffer.wrap(data))).buffer);

		this._readFile(resource, token).then(
			data => {
				if (opts.position) {
					data = data.slice(opts.position);
				}

				if (opts.length) {
					data = data.slice(0, opts.length);
				}

				stream.end(data);
			},
			err => stream.error(err),
		);

		return stream;
	}

	public watch(uri: URI, _opts: IWatchOptions): IDisposable {
		const { resourceURI, server } = this._decodeURI(uri);
		const cap = server.capabilities.get();
		consoleObservableLogger.debug(`watch(uri=${uri},_opts=${_opts}): cap → ${cap}`);
		if (cap !== undefined && !(cap & McpCapability.ResourcesSubscribe)) {
			consoleObservableLogger.debug(`>>> Entering watch(uri=${uri},_opts=${_opts})`);
			return Disposable.None;
		}

		server.start();

		const store = new DisposableStore();
		consoleObservableLogger.debug(`watch(uri=${uri},_opts=${_opts}): store → ${store}`);
		let watchedOnHandler: McpServerRequestHandler | undefined;
		const watchListener = store.add(new MutableDisposable());
		consoleObservableLogger.debug(`watch(uri=${uri},_opts=${_opts}): watchListener → ${watchListener}`);
		const callCts = store.add(new MutableDisposable<CancellationTokenSource>());
		store.add(autorun(reader => {
			const connection = server.connection.read(reader);
			consoleObservableLogger.debug(`watch(uri=${uri},_opts=${_opts}): connection → ${connection}`);
			if (!connection) {
				return;
			}

			const handler = connection.handler.read(reader);
			consoleObservableLogger.debug(`watch(uri=${uri},_opts=${_opts}): handler → ${handler}`);
			if (!handler || watchedOnHandler === handler) {
				return;
			}

			callCts.value?.dispose(true);
			callCts.value = new CancellationTokenSource();
			watchedOnHandler = handler;

			const token = callCts.value.token;
			handler.subscribe({ uri: resourceURI.toString() }, token).then(
				() => {
					if (!token.isCancellationRequested) {
						watchListener.value = handler.onDidUpdateResource(e => {
							if (equalsUrlPath(e.params.uri, resourceURI)) {
								this._onDidChangeFile.fire([{ resource: uri, type: FileChangeType.UPDATED }]);
							}
						});
					}
				}, err => {
					handler.logger.warn(`Failed to subscribe to resource changes for ${resourceURI}: ${err}`);
					watchedOnHandler = undefined;
				},
			);
		}));

		consoleObservableLogger.debug(`watch(uri=${uri},_opts=${_opts}): callCts → ${callCts}`);
		return store;
	}

	public async stat(resource: URI): Promise<IStat> {
		const { forSameURI, contents } = await this._readURI(resource);
		if (!contents.length) {
			consoleObservableLogger.debug(`>>> Entering stat(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting stat(resource=${resource})`);
			throw createFileSystemProviderError(`File not found`, FileSystemProviderErrorCode.FileNotFound);
		}

		return {
			ctime: 0,
			mtime: 0,
			size: sumBy(contents, c => contentToBuffer(c).byteLength),
			type: forSameURI.length ? FileType.File : FileType.Directory,
		};
	}

	public async readdir(resource: URI): Promise<[string, FileType][]> {
		const { forSameURI, contents, resourceURI } = await this._readURI(resource);
		if (forSameURI.length > 0) {
			consoleObservableLogger.debug(`>>> Entering readdir(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting readdir(resource=${resource})`);
			throw createFileSystemProviderError(`File is not a directory`, FileSystemProviderErrorCode.FileNotADirectory);
		}
		const resourcePathParts = resourceURI.pathname.split('/');
		consoleObservableLogger.debug(`readdir(resource=${resource}): resourcePathParts → ${resourcePathParts}`);

		const output = new Map<string, FileType>();
		consoleObservableLogger.debug(`readdir(resource=${resource}): output → ${output}`);
		for (const content of contents) {
			const contentURI = URI.parse(content.uri);
			consoleObservableLogger.debug(`readdir(resource=${resource}): contentURI → ${contentURI}`);
			const contentPathParts = contentURI.path.split('/');
			consoleObservableLogger.debug(`readdir(resource=${resource}): contentPathParts → ${contentPathParts}`);

			// Skip contents that are not in the same directory
			if (contentPathParts.length <= resourcePathParts.length || !resourcePathParts.every((part, index) => equalsIgnoreCase(part, contentPathParts[index]))) {
				continue;
			}

			// nested resource in a directory, just emit a directory to output
			else if (contentPathParts.length > resourcePathParts.length + 1) {
				output.set(contentPathParts[resourcePathParts.length], FileType.Directory);
			}

			else {
				// resource in the same directory, emit the file
				const name = contentPathParts[contentPathParts.length - 1];
				consoleObservableLogger.debug(`readdir(resource=${resource}): name → ${name}`);
				output.set(name, contentToBuffer(content).byteLength > 0 ? FileType.File : FileType.Directory);
			}
		}

		consoleObservableLogger.debug(`>>> Entering contentToBuffer(content=${content})`);
		consoleObservableLogger.debug(`<<< Exiting contentToBuffer(content=${content})`);
		return [...output];
	}

	public mkdir(resource: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering mkdir(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting mkdir(resource=${resource})`);
		throw createFileSystemProviderError('write is not supported', FileSystemProviderErrorCode.NoPermissions);
	}
	public writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeFile(resource=${resource},content=${content},opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting writeFile(resource=${resource},content=${content},opts=${opts})`);
		throw createFileSystemProviderError('write is not supported', FileSystemProviderErrorCode.NoPermissions);
	}
	public delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(resource=${resource},opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting delete(resource=${resource},opts=${opts})`);
		throw createFileSystemProviderError('delete is not supported', FileSystemProviderErrorCode.NoPermissions);
	}
	public rename(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering rename(from=${from},to=${to},opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting rename(from=${from},to=${to},opts=${opts})`);
		throw createFileSystemProviderError('rename is not supported', FileSystemProviderErrorCode.NoPermissions);
	}

	//#endregion

	private async _readFile(resource: URI, token?: CancellationToken): Promise<Uint8Array> {
		const { forSameURI, contents } = await this._readURI(resource);

		// MCP does not distinguish between files and directories, and says that
		// servers should just return multiple when 'reading' a directory.
		if (!forSameURI.length) {
			if (!contents.length) {
				throw createFileSystemProviderError(`File not found`, FileSystemProviderErrorCode.FileNotFound);
			} else {
				throw createFileSystemProviderError(`File is a directory`, FileSystemProviderErrorCode.FileIsADirectory);
			}
		}

		consoleObservableLogger.debug(`<<< Exiting _readFile(resource=${resource},token=<redacted>)`);
		return contentToBuffer(forSameURI[0]);
	}

	private _decodeURI(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering _decodeURI(uri=${uri})`);
		let definitionId: string;
		let resourceURL: URL;
		try {
			({ definitionId, resourceURL } = McpResourceURI.toServer(uri));
		} catch (e) {
			consoleObservableLogger.error(`Exception in _decodeURI(uri=${uri}): ${(e as Error).message}`, e);
			throw createFileSystemProviderError(String(e), FileSystemProviderErrorCode.FileNotFound);
		}

		if (resourceURL.pathname.endsWith('/')) {
			resourceURL.pathname = resourceURL.pathname.slice(0, -1);
		}

		const server = this._mcpService.servers.get().find(s => s.definition.id === definitionId);
		consoleObservableLogger.debug(`_decodeURI(uri=${uri}): server → ${server}`);
		if (!server) {
			throw createFileSystemProviderError(`MCP server ${definitionId} not found`, FileSystemProviderErrorCode.FileNotFound);
		}

		const cap = server.capabilities.get();
		consoleObservableLogger.debug(`_decodeURI(uri=${uri}): cap → ${cap}`);
		if (cap !== undefined && !(cap & McpCapability.Resources)) {
		consoleObservableLogger.debug(`<<< Exiting _decodeURI(uri=${uri})`);
			throw createFileSystemProviderError(`MCP server ${definitionId} does not support resources`, FileSystemProviderErrorCode.FileNotFound);
		}

		return { definitionId, resourceURI: resourceURL, server };
	}

	private async _readURI(uri: URI, token?: CancellationToken) {
		const cached = this._momentaryCache.get(uri);
		if (cached) {
			cached.pool.add(token || CancellationToken.None);
			return cached.promise;
		}

		const pool = this._store.add(new CancellationTokenPool());
		pool.add(token || CancellationToken.None);

		const promise = this._readURIInner(uri, pool.token);
		this._momentaryCache.set(uri, { pool, promise });

		const disposable = this._store.add(disposableTimeout(() => {
			this._momentaryCache.delete(uri);
			this._store.delete(disposable);
			this._store.delete(pool);
		}, MOMENTARY_CACHE_DURATION));

		return promise;
	}

	private async _readURIInner(uri: URI, token?: CancellationToken): Promise<IReadData> {
		const { resourceURI, server } = this._decodeURI(uri);
		const matchedServer = this._mcpService.servers.get().find(s => s.definition.id === server.definition.id);

		//check for http/https resources and use web content extractor service to fetch the contents.
		if (canLoadMcpNetworkResourceDirectly(resourceURI, matchedServer)) {
			const extractURI = URI.parse(resourceURI.toString());
			const result = (await this._webContentExtractorService.extract([extractURI], { followRedirects: false })).at(0);
			if (result?.status === 'ok') {
				return {
					contents: [{ uri: resourceURI.toString(), text: result.result }],
					resourceURI,
					forSameURI: [{ uri: resourceURI.toString(), text: result.result }]
				};
			}
		}

		const res = await McpServer.callOn(server, r => r.readResource({ uri: resourceURI.toString() }, token), token);
		return {
			contents: res.contents,
			resourceURI,
			forSameURI: res.contents.filter(c => equalsUrlPath(c.uri, resourceURI))
		};
	}
}

function equalsUrlPath(a: string, b: URL): boolean {
	consoleObservableLogger.debug(`>>> Entering equalsUrlPath(a=${a},b=${b})`);
	// MCP doesn't specify either way, but underlying systems may can be case-sensitive.
	// It's better to treat case-sensitive paths as case-insensitive than vise-versa.
	consoleObservableLogger.debug(`<<< Exiting equalsUrlPath(a=${a},b=${b})`);
	return equalsIgnoreCase(new URL(a).pathname, b.pathname);
}

function contentToBuffer(content: MCP.TextResourceContents | MCP.BlobResourceContents): Uint8Array {
	if ('text' in content) {
		return VSBuffer.fromString(content.text).buffer;
	} else if ('blob' in content) {
		return decodeBase64(content.blob).buffer;
	} else {
		throw createFileSystemProviderError('Unknown content type', FileSystemProviderErrorCode.Unknown);
	}
}
