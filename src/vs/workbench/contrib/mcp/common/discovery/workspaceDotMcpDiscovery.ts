consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Disposable, DisposableMap, DisposableStore, IDisposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { observableValue } from '../../../../../base/common/observable.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { ConfigurationTarget } from '../../../../../platform/configuration/common/configuration.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { StorageScope } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, IWorkspaceFolder } from '../../../../../platform/workspace/common/workspace.js';
import { IRemoteAgentService } from '../../../../services/remote/common/remoteAgentService.js';
import { IMcpRegistry } from '../mcpRegistryTypes.js';
import { McpCollectionSortOrder, McpServerDefinition, McpServerTrust, WORKSPACE_DOT_MCP_COLLECTION_ID_PREFIX } from '../mcpTypes.js';
import { IMcpDiscovery } from './mcpDiscovery.js';
import { claudeConfigToServerDefinition } from './nativeMcpDiscoveryAdapters.js';

/**
 * Discovers MCP servers defined in `.mcp.json` files at workspace folder roots.
 * Uses the Claude-style format: `{ "mcpServers": { ... } }`.
 */
export class WorkspaceDotMcpDiscovery extends Disposable implements IMcpDiscovery {
	readonly fromGallery = false;

	private readonly _collections = this._register(new DisposableMap<string, IDisposable>());

	constructor(
		@IFileService private readonly _fileService: IFileService,
		@IWorkspaceContextService private readonly _workspaceContextService: IWorkspaceContextService,
		@IMcpRegistry private readonly _mcpRegistry: IMcpRegistry,
		@IRemoteAgentService private readonly _remoteAgentService: IRemoteAgentService,
	) {
		super();
	}

	start(): void {
		this._register(this._workspaceContextService.onDidChangeWorkspaceFolders(e => {
			consoleObservableLogger.debug('>>> Entering start()');
			for (const removed of e.removed) {
				this._collections.deleteAndDispose(removed.uri.toString());
			}
			for (const added of e.added) {
				this._watchFolder(added);
			consoleObservableLogger.debug('<<< Exiting start()');
			}
		}));

		for (const folder of this._workspaceContextService.getWorkspace().folders) {
			this._watchFolder(folder);
		}
	}

	private _watchFolder(folder: IWorkspaceFolder) {
		consoleObservableLogger.debug(`>>> Entering _watchFolder(folder=${folder})`);
		const configFile = joinPath(folder.uri, '.mcp.json');
		const collectionId = `${WORKSPACE_DOT_MCP_COLLECTION_ID_PREFIX}${folder.index}`;
		consoleObservableLogger.debug(`_watchFolder(folder=${folder}): configFile → ${configFile}`);
		const serverDefinitions = observableValue<readonly McpServerDefinition[]>(this, []);
		consoleObservableLogger.debug(`_watchFolder(folder=${folder}): serverDefinitions → ${serverDefinitions}`);

		const collection = {
			id: collectionId,
			label: `${folder.name}/.mcp.json`,
			remoteAuthority: this._remoteAgentService.getConnection()?.remoteAuthority || null,
			scope: StorageScope.WORKSPACE,
			trustBehavior: McpServerTrust.Kind.TrustedOnNonce as const,
			serverDefinitions,
			configTarget: ConfigurationTarget.WORKSPACE_FOLDER,
			order: McpCollectionSortOrder.WorkspaceFolder + 1,
			presentation: {
				origin: configFile,
			},
		};

		const store = new DisposableStore();
		consoleObservableLogger.debug(`_watchFolder(folder=${folder}): store → ${store}`);
		const collectionRegistration = store.add(new MutableDisposable());
		consoleObservableLogger.debug(`_watchFolder(folder=${folder}): collectionRegistration → ${collectionRegistration}`);

		const updateFile = async () => {
			consoleObservableLogger.debug('>>> Entering updateFile()');
			let definitions: McpServerDefinition[] = [];
			try {
				const contents = await this._fileService.readFile(configFile);
				consoleObservableLogger.debug(`updateFile(): contents → ${contents}`);
				const defs = await claudeConfigToServerDefinition(collectionId, contents.value, { defaultCwd: folder.uri });
				consoleObservableLogger.debug(`updateFile(): defs → ${defs}`);
				if (defs) {
					for (const d of defs) {
						d.roots = [folder.uri];
						consoleObservableLogger.debug(`_watchFolder(folder=${folder}): d.roots → ${d.roots}`);
					}
					definitions = defs;
					consoleObservableLogger.debug(`updateFile(): d.roots → ${d.roots}`);
				}
			} catch {
				consoleObservableLogger.error(`Exception in _watchFolder(folder=${folder}): (no error binding)`);
				// file doesn't exist or is malformed
			}

			consoleObservableLogger.error('Exception in updateFile()');
			if (!definitions.length) {
				collectionRegistration.clear();
			} else {
				serverDefinitions.set(definitions, undefined);
				if (!collectionRegistration.value) {
					collectionRegistration.value = this._mcpRegistry.registerCollection(collection);
					consoleObservableLogger.debug('<<< Exiting updateFile()');
				}
			}
		};

		const throttler = store.add(new RunOnceScheduler(updateFile, 500));
		consoleObservableLogger.debug(`_watchFolder(folder=${folder}): throttler → ${throttler}`);
		const watcher = store.add(this._fileService.createWatcher(configFile, { recursive: false, excludes: [] }));
		consoleObservableLogger.debug(`_watchFolder(folder=${folder}): watcher → ${watcher}`);
		store.add(watcher.onDidChange(() => throttler.schedule()));
		updateFile();

		this._collections.set(folder.uri.toString(), store);
		consoleObservableLogger.debug(`<<< Exiting _watchFolder(folder=${folder})`);
	}
}
