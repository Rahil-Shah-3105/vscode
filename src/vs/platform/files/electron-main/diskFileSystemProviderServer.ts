consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { shell } from 'electron';
import { localize } from '../../../nls.js';
import { isWindows } from '../../../base/common/platform.js';
import { Emitter } from '../../../base/common/event.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { IFileDeleteOptions, IFileChange, IWatchOptions, createFileSystemProviderError, FileSystemProviderErrorCode } from '../common/files.js';
import { DiskFileSystemProvider } from '../node/diskFileSystemProvider.js';
import { basename, normalize } from '../../../base/common/path.js';
import { IDisposable } from '../../../base/common/lifecycle.js';
import { ILogService } from '../../log/common/log.js';
import { AbstractDiskFileSystemProviderChannel, AbstractSessionFileWatcher, ISessionFileWatcher } from '../node/diskFileSystemProviderServer.js';
import { DefaultURITransformer, IURITransformer } from '../../../base/common/uriIpc.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { toErrorMessage } from '../../../base/common/errorMessage.js';

export class DiskFileSystemProviderChannel extends AbstractDiskFileSystemProviderChannel<unknown> {

	constructor(
		provider: DiskFileSystemProvider,
		logService: ILogService,
		private readonly environmentService: IEnvironmentService
	) {
		super(provider, logService);
	}

	protected override getUriTransformer(ctx: unknown): IURITransformer {
		consoleObservableLogger.debug(`>>> Entering getUriTransformer(ctx=${ctx})`);
		consoleObservableLogger.debug(`<<< Exiting getUriTransformer(ctx=${ctx})`);
		return DefaultURITransformer;
	}

	protected override transformIncoming(uriTransformer: IURITransformer, _resource: UriComponents): URI {
		consoleObservableLogger.debug(`>>> Entering transformIncoming(uriTransformer=${uriTransformer},_resource=${_resource})`);
		consoleObservableLogger.debug(`<<< Exiting transformIncoming(uriTransformer=${uriTransformer},_resource=${_resource})`);
		return URI.revive(_resource);
	}

	//#region Delete: override to support Electron's trash support

	protected override async delete(uriTransformer: IURITransformer, _resource: UriComponents, opts: IFileDeleteOptions): Promise<void> {
		if (!opts.useTrash) {
			consoleObservableLogger.debug(`>>> Entering delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
			consoleObservableLogger.error(`Exception in delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts})`);
			return super.delete(uriTransformer, _resource, opts);
		}

		const resource = this.transformIncoming(uriTransformer, _resource);
		consoleObservableLogger.debug(`delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): resource → ${resource}`);
		const filePath = normalize(resource.fsPath);
		consoleObservableLogger.debug(`delete(uriTransformer=${uriTransformer},_resource=${_resource},opts=${opts}): filePath → ${filePath}`);
		try {
			await shell.trashItem(filePath);
		} catch (error) {
			throw createFileSystemProviderError(isWindows ? localize('binFailed', "Failed to move '{0}' to the recycle bin ({1})", basename(filePath), toErrorMessage(error)) : localize('trashFailed', "Failed to move '{0}' to the trash ({1})", basename(filePath), toErrorMessage(error)), FileSystemProviderErrorCode.Unknown);
		}
	}

	//#endregion

	//#region File Watching

	protected createSessionFileWatcher(uriTransformer: IURITransformer, emitter: Emitter<IFileChange[] | string>): ISessionFileWatcher {
		consoleObservableLogger.debug(`>>> Entering createSessionFileWatcher(uriTransformer=${uriTransformer},emitter=${emitter})`);
		consoleObservableLogger.debug(`<<< Exiting createSessionFileWatcher(uriTransformer=${uriTransformer},emitter=${emitter})`);
		return new SessionFileWatcher(uriTransformer, emitter, this.logService, this.environmentService);
	}

	//#endregion

}

class SessionFileWatcher extends AbstractSessionFileWatcher {

	override watch(req: number, resource: URI, opts: IWatchOptions): IDisposable {
		if (opts.recursive) {
			consoleObservableLogger.debug(`>>> Entering watch(req=${req},resource=${resource},opts=${opts})`);
		consoleObservableLogger.debug(`<<< Exiting watch(req=${req},resource=${resource},opts=${opts})`);
			throw createFileSystemProviderError('Recursive file watching is not supported from main process for performance reasons.', FileSystemProviderErrorCode.Unavailable);
		}

		return super.watch(req, resource, opts);
	}
}
