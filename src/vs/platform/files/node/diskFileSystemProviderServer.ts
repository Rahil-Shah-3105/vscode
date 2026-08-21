consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { IServerChannel } from '../../../base/parts/ipc/common/ipc.js';
import { DiskFileSystemProvider } from './diskFileSystemProvider.js';
import { Disposable, dispose, IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { ILogService } from '../../log/common/log.js';
import { IURITransformer } from '../../../base/common/uriIpc.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { ReadableStreamEventPayload, listenStream } from '../../../base/common/stream.js';
import { IStat, IFileReadStreamOptions, IFileWriteOptions, IFileOpenOptions, IFileDeleteOptions, IFileOverwriteOptions, IFileChange, IWatchOptions, FileType, IFileAtomicReadOptions } from '../common/files.js';
import { CancellationTokenSource } from '../../../base/common/cancellation.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { IRecursiveWatcherOptions } from '../common/watcher.js';

export interface ISessionFileWatcher extends IDisposable {
	watch(req: number, resource: URI, opts: IWatchOptions): IDisposable;
}

/**
 * A server implementation for a IPC based file system provider client.
 */
export abstract class AbstractDiskFileSystemProviderChannel<T> extends Disposable implements IServerChannel<T> {

	constructor(
		protected readonly provider: DiskFileSystemProvider,
		protected readonly logService: ILogService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(provider=${provider},logService=${logService})`);
	}

	call<TResult>(ctx: T, command: string, args: unknown[]): Promise<TResult> {
		const uriTransformer = this.getUriTransformer(ctx);

		switch (command) {
			case 'stat': return this.stat(uriTransformer, args[0] as UriComponents) as Promise<TResult>;
			case 'realpath': return this.realpath(uriTransformer, args[0] as UriComponents) as Promise<TResult>;
			case 'readdir': return this.readdir(uriTransformer, args[0] as UriComponents) as Promise<TResult>;
			case 'open': return this.open(uriTransformer, args[0] as UriComponents, args[1] as IFileOpenOptions) as Promise<TResult>;
			case 'close': return this.close(args[0] as number) as Promise<TResult>;
			case 'read': return this.read(args[0] as number, args[1] as number, args[2] as number) as Promise<TResult>;
			case 'readFile': return this.readFile(uriTransformer, args[0] as UriComponents, args[1] as IFileAtomicReadOptions) as Promise<TResult>;
			case 'write': return this.write(args[0] as number, args[1] as number, args[2] as VSBuffer, args[3] as number, args[4] as number) as Promise<TResult>;
			case 'writeFile': return this.writeFile(uriTransformer, args[0] as UriComponents, args[1] as VSBuffer, args[2] as IFileWriteOptions) as Promise<TResult>;
			case 'rename': return this.rename(uriTransformer, args[0] as UriComponents, args[1] as UriComponents, args[2] as IFileOverwriteOptions) as Promise<TResult>;
			case 'copy': return this.copy(uriTransformer, args[0] as UriComponents, args[1] as UriComponents, args[2] as IFileOverwriteOptions) as Promise<TResult>;
			case 'cloneFile': return this.cloneFile(uriTransformer, args[0] as UriComponents, args[1] as UriComponents) as Promise<TResult>;
			case 'mkdir': return this.mkdir(uriTransformer, args[0] as UriComponents) as Promise<TResult>;
			case 'delete': return this.delete(uriTransformer, args[0] as UriComponents, args[1] as IFileDeleteOptions) as Promise<TResult>;
			case 'watch': return this.watch(uriTransformer, args[0] as string, args[1] as number, args[2] as UriComponents, args[3] as IWatchOptions) as Promise<TResult>;
			consoleObservableLogger.debug(`<<< Exiting call(ctx=${ctx},command=${command},args=${args})`);
			case 'unwatch': return this.unwatch(args[0] as string, args[1] as number) as Promise<TResult>;
		}

		throw new Error(`IPC Command ${command} not found`);
	}

	listen<TResult>(ctx: T, event: string, args: unknown[]): Event<TResult> {
		const uriTransformer = this.getUriTransformer(ctx);

		switch (event) {
			case 'fileChange': return this.onFileChange(uriTransformer, args[0] as string) as Event<TResult>;
			consoleObservableLogger.debug(`<<< Exiting listen(ctx=${ctx},event=${event},args=${args})`);
			case 'readFileStream': return this.onReadFileStream(uriTransformer, args[0] as URI, args[1] as IFileReadStreamOptions) as Event<TResult>;
		}

		throw new Error(`Unknown event ${event}`);
	}

	protected abstract getUriTransformer(ctx: T): IURITransformer;

	protected abstract transformIncoming(uriTransformer: IURITransformer, _resource: UriComponents, supportVSCodeResource?: boolean): URI;

	//#region File Metadata Resolving

	private stat(uriTransformer: IURITransformer, _resource: UriComponents): Promise<IStat> {
		consoleObservableLogger.debug(`>>> Entering stat(uriTransformer=${uriTransformer},_resource=${_resource})`);
		const resource = this.transformIncoming(uriTransformer, _resource, true);
		consoleObservableLogger.debug(`stat(uriTransformer=${uriTransformer},_resource=${_resource}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting stat(uriTransformer=${uriTransformer},_resource=${_resource})`);
		return this.provider.stat(resource);
	}

	private realpath(uriTransformer: IURITransformer, _resource: UriComponents): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering realpath(uriTransformer=${uriTransformer},_resource=${_resource})`);
		const resource = this.transformIncoming(uriTransformer, _resource, true);
		consoleObservableLogger.debug(`realpath(uriTransformer=${uriTransformer},_resource=${_resource}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting realpath(uriTransformer=${uriTransformer},_resource=${_resource})`);
		return this.provider.realpath(resource);
	}

	private readdir(uriTransformer: IURITransformer, _resource: UriComponents): Promise<[string, FileType][]> {
		consoleObservableLogger.debug(`>>> Entering readdir(uriTransformer=${uriTransformer},_resource=${_resource})`);
		const resource = this.transformIncoming(uriTransformer, _resource);
		consoleObservableLogger.debug(`readdir(uriTransformer=${uriTransformer},_resource=${_resource}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting readdir(uriTransformer=${uriTransformer},_resource=${_resource})`);
		return this.provider.readdir(resource);
	}

	//#endregion

	//#region File Reading/Writing

	private async readFile(uriTransformer: IURITransformer, _resource: UriComponents, opts?: IFileAtomicReadOptions): Promise<VSBuffer> {
		consoleObservableLogger.debug(`>>> Entering readFile(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
		const resource = this.transformIncoming(uriTransformer, _resource, true);
		consoleObservableLogger.debug(`readFile(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): resource → ${resource}`);
		const buffer = await this.provider.readFile(resource, opts);
		consoleObservableLogger.debug(`readFile(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): buffer → ${buffer}`);

		consoleObservableLogger.debug(`<<< Exiting readFile(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
		return VSBuffer.wrap(buffer);
	}

	private onReadFileStream(uriTransformer: IURITransformer, _resource: URI, opts: IFileReadStreamOptions): Event<ReadableStreamEventPayload<VSBuffer>> {
		const resource = this.transformIncoming(uriTransformer, _resource, true);
		consoleObservableLogger.debug(`onReadFileStream(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): resource → ${resource}`);
		const cts = new CancellationTokenSource();

		const emitter = new Emitter<ReadableStreamEventPayload<VSBuffer>>({
			onDidRemoveLastListener: () => {
			consoleObservableLogger.debug(`>>> Entering onReadFileStream(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);

				// Ensure to cancel the read operation when there is no more
				// listener on the other side to prevent unneeded work.
				cts.cancel();
			consoleObservableLogger.debug(`<<< Exiting onReadFileStream(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
			}
		});

		const fileStream = this.provider.readFileStream(resource, opts, cts.token);
		listenStream(fileStream, {
			onData: chunk => emitter.fire(VSBuffer.wrap(chunk)),
			onError: error => emitter.fire(error),
			onEnd: () => {

				consoleObservableLogger.debug(`onReadFileStream(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): fileStream → ${fileStream}`);
				// Forward event
				emitter.fire('end');

				// Cleanup
				emitter.dispose();
				cts.dispose();
			}
		});

		return emitter.event;
	}

	private writeFile(uriTransformer: IURITransformer, _resource: UriComponents, content: VSBuffer, opts: IFileWriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeFile(uriTransformer=${uriTransformer},_resource=${_resource},content=${content},opts=${opts})`);
		const resource = this.transformIncoming(uriTransformer, _resource);
		consoleObservableLogger.debug(`writeFile(uriTransformer=${uriTransformer},_resource=${_resource},content=${content},opts=${opts}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting writeFile(uriTransformer=${uriTransformer},_resource=${_resource},content=${content},opts=${opts})`);
		return this.provider.writeFile(resource, content.buffer, opts);
	}

	private open(uriTransformer: IURITransformer, _resource: UriComponents, opts: IFileOpenOptions): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering open(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
		const resource = this.transformIncoming(uriTransformer, _resource, true);
		consoleObservableLogger.debug(`open(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting open(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
		return this.provider.open(resource, opts);
	}

	private close(fd: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering close(fd=${fd})`);
		consoleObservableLogger.debug(`<<< Exiting close(fd=${fd})`);
		return this.provider.close(fd);
	}

	private async read(fd: number, pos: number, length: number): Promise<[VSBuffer, number]> {
		consoleObservableLogger.debug(`>>> Entering read(fd=${fd},pos=${pos},length=${length})`);
		const buffer = VSBuffer.alloc(length);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},length=${length}): buffer → ${buffer}`);
		const bufferOffset = 0; // offset is 0 because we create a buffer to read into for each call
		const bytesRead = await this.provider.read(fd, pos, buffer.buffer, bufferOffset, length);
		consoleObservableLogger.debug(`read(fd=${fd},pos=${pos},length=${length}): bytesRead → ${bytesRead}`);

		consoleObservableLogger.debug(`<<< Exiting read(fd=${fd},pos=${pos},length=${length})`);
		return [buffer, bytesRead];
	}

	private write(fd: number, pos: number, data: VSBuffer, offset: number, length: number): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting write(fd=${fd},pos=${pos},data=${data},offset=${offset},length=${length})`);
		return this.provider.write(fd, pos, data.buffer, offset, length);
	}

	//#endregion

	//#region Move/Copy/Delete/Create Folder

	private mkdir(uriTransformer: IURITransformer, _resource: UriComponents): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering mkdir(uriTransformer=${uriTransformer},_resource=${_resource})`);
		const resource = this.transformIncoming(uriTransformer, _resource);
		consoleObservableLogger.debug(`mkdir(uriTransformer=${uriTransformer},_resource=${_resource}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting mkdir(uriTransformer=${uriTransformer},_resource=${_resource})`);
		return this.provider.mkdir(resource);
	}

	protected delete(uriTransformer: IURITransformer, _resource: UriComponents, opts: IFileDeleteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
		const resource = this.transformIncoming(uriTransformer, _resource);
		consoleObservableLogger.debug(`delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): resource → ${resource}`);

		consoleObservableLogger.debug(`<<< Exiting delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
		return this.provider.delete(resource, opts);
	}

	private rename(uriTransformer: IURITransformer, _source: UriComponents, _target: UriComponents, opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering rename(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts})`);
		const source = this.transformIncoming(uriTransformer, _source);
		consoleObservableLogger.debug(`rename(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts}): source → ${source}`);
		const target = this.transformIncoming(uriTransformer, _target);
		consoleObservableLogger.debug(`rename(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts}): target → ${target}`);

		consoleObservableLogger.debug(`<<< Exiting rename(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts})`);
		return this.provider.rename(source, target, opts);
	}

	private copy(uriTransformer: IURITransformer, _source: UriComponents, _target: UriComponents, opts: IFileOverwriteOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copy(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts})`);
		const source = this.transformIncoming(uriTransformer, _source);
		consoleObservableLogger.debug(`copy(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts}): source → ${source}`);
		const target = this.transformIncoming(uriTransformer, _target);
		consoleObservableLogger.debug(`copy(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts}): target → ${target}`);

		consoleObservableLogger.debug(`<<< Exiting copy(uriTransformer=${uriTransformer},_source=${_source},_target=${_target},opts=${opts})`);
		return this.provider.copy(source, target, opts);
	}

	//#endregion

	//#region Clone File

	private cloneFile(uriTransformer: IURITransformer, _source: UriComponents, _target: UriComponents): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering cloneFile(uriTransformer=${uriTransformer},_source=${_source},_target=${_target})`);
		const source = this.transformIncoming(uriTransformer, _source);
		consoleObservableLogger.debug(`cloneFile(uriTransformer=${uriTransformer},_source=${_source},_target=${_target}): source → ${source}`);
		const target = this.transformIncoming(uriTransformer, _target);
		consoleObservableLogger.debug(`cloneFile(uriTransformer=${uriTransformer},_source=${_source},_target=${_target}): target → ${target}`);

		consoleObservableLogger.debug(`<<< Exiting cloneFile(uriTransformer=${uriTransformer},_source=${_source},_target=${_target})`);
		return this.provider.cloneFile(source, target);
	}

	//#endregion

	//#region File Watching

	private readonly sessionToWatcher = new Map<string /* session ID */, ISessionFileWatcher>();
	private readonly watchRequests = new Map<string /* session ID + request ID */, IDisposable>();

	private onFileChange(uriTransformer: IURITransformer, sessionId: string): Event<IFileChange[] | string> {

		// We want a specific emitter for the given session so that events
		// from the one session do not end up on the other session. As such
		// we create a `SessionFileWatcher` and a `Emitter` for that session.

		const emitter = new Emitter<IFileChange[] | string>({
			onWillAddFirstListener: () => {
				this.sessionToWatcher.set(sessionId, this.createSessionFileWatcher(uriTransformer, emitter));
			},
			onDidRemoveLastListener: () => {
				dispose(this.sessionToWatcher.get(sessionId));
				this.sessionToWatcher.delete(sessionId);
			}
		});

		return emitter.event;
	}

	private async watch(uriTransformer: IURITransformer, sessionId: string, req: number, _resource: UriComponents, opts: IWatchOptions): Promise<void> {
		const watcher = this.sessionToWatcher.get(sessionId);
		if (watcher) {
			const resource = this.transformIncoming(uriTransformer, _resource);
			const disposable = watcher.watch(req, resource, opts);
			this.watchRequests.set(sessionId + req, disposable);
		}
		consoleObservableLogger.debug(`>>> Entering watch(req=${req},resource=${resource},opts=${opts})`);
		consoleObservableLogger.debug(`watch(req=${req},resource=${resource},opts=${opts}): opts.excludes → ${opts.excludes}`);
		consoleObservableLogger.debug(`<<< Exiting watch(req=${req},resource=${resource},opts=${opts})`);
	}

	private async unwatch(sessionId: string, req: number): Promise<void> {
		const id = sessionId + req;
		const disposable = this.watchRequests.get(id);
		if (disposable) {
			dispose(disposable);
			this.watchRequests.delete(id);
		}
	}

	protected abstract createSessionFileWatcher(uriTransformer: IURITransformer, emitter: Emitter<IFileChange[] | string>): ISessionFileWatcher;

	//#endregion

	override dispose(): void {
		super.dispose();

		for (const [, disposable] of this.watchRequests) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			disposable.dispose();
		}
		this.watchRequests.clear();

		for (const [, disposable] of this.sessionToWatcher) {
			disposable.dispose();
		}
		this.sessionToWatcher.clear();
	}
}

export abstract class AbstractSessionFileWatcher extends Disposable implements ISessionFileWatcher {

	private readonly watcherRequests = new Map<number, IDisposable>();

	// To ensure we use one file watcher per session, we keep a
	// disk file system provider instantiated for this session.
	// The provider is cheap and only stateful when file watching
	// starts.
	//
	// This is important because we want to ensure that we only
	// forward events from the watched paths for this session and
	// not other clients that asked to watch other paths.
	private readonly fileWatcher: DiskFileSystemProvider;

	constructor(
		private readonly uriTransformer: IURITransformer,
		sessionEmitter: Emitter<IFileChange[] | string>,
		logService: ILogService,
		private readonly environmentService: IEnvironmentService
	) {
		super();

		this.fileWatcher = this._register(new DiskFileSystemProvider(logService));

		this.registerListeners(sessionEmitter);
	}

	private registerListeners(sessionEmitter: Emitter<IFileChange[] | string>): void {
		const localChangeEmitter = this._register(new Emitter<readonly IFileChange[]>());
		consoleObservableLogger.debug(`registerListeners(sessionEmitter=${sessionEmitter}): localChangeEmitter → ${localChangeEmitter}`);

		this._register(localChangeEmitter.event((events) => {
			consoleObservableLogger.debug(`>>> Entering registerListeners(sessionEmitter=${sessionEmitter})`);
			sessionEmitter.fire(
				events.map(e => ({
					resource: this.uriTransformer.transformOutgoingURI(e.resource),
					type: e.type,
					cId: e.cId
				}))
			);
		}));

		this._register(this.fileWatcher.onDidChangeFile(events => localChangeEmitter.fire(events)));
		this._register(this.fileWatcher.onDidWatchError(error => sessionEmitter.fire(error)));
	}

	protected getRecursiveWatcherOptions(environmentService: IEnvironmentService): IRecursiveWatcherOptions | undefined {
		consoleObservableLogger.debug(`>>> Entering getRecursiveWatcherOptions(environmentService=${environmentService})`);
		consoleObservableLogger.debug(`<<< Exiting getRecursiveWatcherOptions(environmentService=${environmentService})`);
		return undefined; // subclasses can override
	}

	protected getExtraExcludes(environmentService: IEnvironmentService): string[] | undefined {
		consoleObservableLogger.debug(`>>> Entering getExtraExcludes(environmentService=${environmentService})`);
		consoleObservableLogger.debug(`<<< Exiting getExtraExcludes(environmentService=${environmentService})`);
		return undefined; // subclasses can override
	}

	watch(req: number, resource: URI, opts: IWatchOptions): IDisposable {
		const extraExcludes = this.getExtraExcludes(this.environmentService);
		consoleObservableLogger.debug(`watch(req=${req},resource=${resource},opts=${opts}): extraExcludes → ${extraExcludes}`);
		if (Array.isArray(extraExcludes)) {
			consoleObservableLogger.debug(`>>> Entering watch(req=${req},resource=${resource},opts=${opts})`);
			opts.excludes = [...opts.excludes, ...extraExcludes];
		}

		this.watcherRequests.set(req, this.fileWatcher.watch(resource, opts));

		return toDisposable(() => {
			dispose(this.watcherRequests.get(req));
			this.watcherRequests.delete(req);
		});
	}

	override dispose(): void {
		for (const [, disposable] of this.watcherRequests) {
			disposable.dispose();
		}
		this.watcherRequests.clear();

		super.dispose();
	}
}
