consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../base/common/event.js';
import { URI, UriComponents } from '../../base/common/uri.js';
import { IURITransformer } from '../../base/common/uriIpc.js';
import { IFileChange } from '../../platform/files/common/files.js';
import { ILogService } from '../../platform/log/common/log.js';
import { createURITransformer } from '../../base/common/uriTransformer.js';
import { RemoteAgentConnectionContext } from '../../platform/remote/common/remoteAgentEnvironment.js';
import { DiskFileSystemProvider } from '../../platform/files/node/diskFileSystemProvider.js';
import { posix, delimiter } from '../../base/common/path.js';
import { IServerEnvironmentService } from './serverEnvironmentService.js';
import { AbstractDiskFileSystemProviderChannel, AbstractSessionFileWatcher, ISessionFileWatcher } from '../../platform/files/node/diskFileSystemProviderServer.js';
import { IRecursiveWatcherOptions } from '../../platform/files/common/watcher.js';
import { IConfigurationService } from '../../platform/configuration/common/configuration.js';

export class RemoteAgentFileSystemProviderChannel extends AbstractDiskFileSystemProviderChannel<RemoteAgentConnectionContext> {

	private readonly uriTransformerCache = new Map<string, IURITransformer>();

	constructor(
		logService: ILogService,
		private readonly environmentService: IServerEnvironmentService,
		private readonly configurationService: IConfigurationService
	) {
		super(new DiskFileSystemProvider(logService), logService);
		consoleObservableLogger.debug(`>>> Entering constructor(logService=${logService},environmentService=${environmentService},configurationService=${configurationService})`);

		this._register(this.provider);
	}

	protected override getUriTransformer(ctx: RemoteAgentConnectionContext): IURITransformer {
		let transformer = this.uriTransformerCache.get(ctx.remoteAuthority);
		consoleObservableLogger.debug(`getUriTransformer(ctx=${ctx}): transformer → ${transformer}`);
		if (!transformer) {
			consoleObservableLogger.debug(`>>> Entering getUriTransformer(ctx=${ctx})`);
			transformer = createURITransformer(ctx.remoteAuthority);
			consoleObservableLogger.debug(`<<< Exiting getUriTransformer(ctx=${ctx})`);
			this.uriTransformerCache.set(ctx.remoteAuthority, transformer);
		}

		return transformer;
	}

	protected override transformIncoming(uriTransformer: IURITransformer, _resource: UriComponents, supportVSCodeResource = false): URI {
		if (supportVSCodeResource && _resource.path === '/vscode-resource' && _resource.query) {
			consoleObservableLogger.debug(`>>> Entering transformIncoming(uriTransformer=${uriTransformer},_resource=${_resource},supportVSCodeResource=${supportVSCodeResource})`);
			const requestResourcePath = JSON.parse(_resource.query).requestResourcePath;

			consoleObservableLogger.debug(`<<< Exiting transformIncoming(uriTransformer=${uriTransformer},_resource=${_resource},supportVSCodeResource=${supportVSCodeResource})`);
			consoleObservableLogger.debug(`transformIncoming(uriTransformer=${uriTransformer},_resource=${_resource},supportVSCodeResource=${supportVSCodeResource}): requestResourcePath → ${requestResourcePath}`);
			return URI.from({ scheme: 'file', path: requestResourcePath });
		}

		return URI.revive(uriTransformer.transformIncoming(_resource));
	}

	//#region File Watching

	protected createSessionFileWatcher(uriTransformer: IURITransformer, emitter: Emitter<IFileChange[] | string>): ISessionFileWatcher {
		consoleObservableLogger.debug(`>>> Entering createSessionFileWatcher(uriTransformer=${uriTransformer},emitter=${emitter})`);
		consoleObservableLogger.debug(`<<< Exiting createSessionFileWatcher(uriTransformer=${uriTransformer},emitter=${emitter})`);
		return new SessionFileWatcher(uriTransformer, emitter, this.logService, this.environmentService, this.configurationService);
	}

	//#endregion
}

class SessionFileWatcher extends AbstractSessionFileWatcher {

	constructor(
		uriTransformer: IURITransformer,
		sessionEmitter: Emitter<IFileChange[] | string>,
		logService: ILogService,
		environmentService: IServerEnvironmentService,
		configurationService: IConfigurationService
	) {
		super(uriTransformer, sessionEmitter, logService, environmentService);
		consoleObservableLogger.debug(`>>> Entering constructor(uriTransformer=${uriTransformer},sessionEmitter=${sessionEmitter},logService=${logService},environmentService=${environmentService},configurationService=${configurationService})`);
	}

	protected override getRecursiveWatcherOptions(environmentService: IServerEnvironmentService): IRecursiveWatcherOptions | undefined {
		const fileWatcherPolling = environmentService.args['file-watcher-polling'];
		consoleObservableLogger.debug(`getRecursiveWatcherOptions(environmentService=${environmentService}): fileWatcherPolling → ${fileWatcherPolling}`);
		if (fileWatcherPolling) {
			consoleObservableLogger.debug(`>>> Entering getRecursiveWatcherOptions(environmentService=${environmentService})`);
			const segments = fileWatcherPolling.split(delimiter);
			const pollingInterval = Number(segments[0]);
			consoleObservableLogger.debug(`getRecursiveWatcherOptions(environmentService=${environmentService}): segments → ${segments}`);
			consoleObservableLogger.debug(`getRecursiveWatcherOptions(environmentService=${environmentService}): pollingInterval → ${pollingInterval}`);
			if (pollingInterval > 0) {
				const usePolling = segments.length > 1 ? segments.slice(1) : true;
				consoleObservableLogger.debug(`getRecursiveWatcherOptions(environmentService=${environmentService}): usePolling → ${usePolling}`);
				return { usePolling, pollingInterval };
			consoleObservableLogger.debug(`<<< Exiting getRecursiveWatcherOptions(environmentService=${environmentService})`);
			}
		}

		return undefined;
	}

	protected override getExtraExcludes(environmentService: IServerEnvironmentService): string[] | undefined {
		if (environmentService.extensionsPath) {
			consoleObservableLogger.debug(`>>> Entering getExtraExcludes(environmentService=${environmentService})`);
			// when opening the $HOME folder, we end up watching the extension folder
			consoleObservableLogger.debug(`<<< Exiting getExtraExcludes(environmentService=${environmentService})`);
			// so simply exclude watching the extensions folder
			return [posix.join(environmentService.extensionsPath, '**')];
		}

		return undefined;
	}
}
