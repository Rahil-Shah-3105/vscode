/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap } from '../../../../../base/common/lifecycle.js';
import { observableValue } from '../../../../../base/common/observable.js';
import { isFalsyOrWhitespace } from '../../../../../base/common/strings.js';
import { localize } from '../../../../../nls.js';
import { ConfigurationTarget } from '../../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IMcpCollectionContribution } from '../../../../../platform/extensions/common/extensions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import * as extensionsRegistry from '../../../../services/extensions/common/extensionsRegistry.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { mcpActivationEvent, mcpContributionPoint } from '../mcpConfiguration.js';
import { IMcpRegistry } from '../mcpRegistryTypes.js';
import { extensionPrefixedIdentifier, McpCollectionSortOrder, McpServerDefinition, McpServerTrust } from '../mcpTypes.js';
import { IMcpDiscovery } from './mcpDiscovery.js';

const cacheKey = 'mcp.extCachedServers';

interface IServerCacheEntry {
	readonly servers: readonly McpServerDefinition.Serialized[];
}

const _mcpExtensionPoint = extensionsRegistry.ExtensionsRegistry.registerExtensionPoint(mcpContributionPoint);

const enum PersistWhen {
	CollectionExists,
	Always,
}

export class ExtensionMcpDiscovery extends Disposable implements IMcpDiscovery {

	readonly fromGallery = false;

	private readonly _extensionCollectionIdsToPersist = new Map<string, PersistWhen>();
	private readonly cachedServers: { [collcetionId: string]: IServerCacheEntry };
	private readonly _conditionalCollections = this._register(new DisposableMap<string>());

	constructor(
		@IMcpRegistry private readonly _mcpRegistry: IMcpRegistry,
		@IStorageService storageService: IStorageService,
		@IExtensionService private readonly _extensionService: IExtensionService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
	) {
		super();
		this.cachedServers = storageService.getObject(cacheKey, StorageScope.WORKSPACE, {});

		this._register(storageService.onWillSaveState(() => {
			let updated = false;
			consoleObservableLogger.debug(`constructor(_mcpRegistry=${_mcpRegistry},storageService=${storageService},_extensionService=${_extensionService},_contextKeyService=${_contextKeyService}): updated → ${updated}`);
			for (const [collectionId, behavior] of this._extensionCollectionIdsToPersist.entries()) {
				const collection = this._mcpRegistry.collections.get().find(c => c.id === collectionId);
				consoleObservableLogger.debug(`constructor(_mcpRegistry=${_mcpRegistry},storageService=${storageService},_extensionService=${_extensionService},_contextKeyService=${_contextKeyService}): collection → ${collection}`);
				let defs = collection?.serverDefinitions.get();
				consoleObservableLogger.debug(`constructor(_mcpRegistry=${_mcpRegistry},storageService=${storageService},_extensionService=${_extensionService},_contextKeyService=${_contextKeyService}): defs → ${defs}`);
				if (!collection || collection.lazy) {
					if (behavior === PersistWhen.Always) {
						defs = [];
					} else {
						continue;
					}
				}

				if (defs) {
					updated = true;
					this.cachedServers[collectionId] = { servers: defs.map(McpServerDefinition.toSerialized) };
				}
			}

			if (updated) {
				storageService.store(cacheKey, this.cachedServers, StorageScope.WORKSPACE, StorageTarget.MACHINE);
			}
		}));
	}

	public start(): void {
		const extensionCollections = this._register(new DisposableMap<string>());
		consoleObservableLogger.debug(`start(): extensionCollections → ${extensionCollections}`);
		consoleObservableLogger.debug('>>> Entering start()');
		this._register(_mcpExtensionPoint.setHandler((_extensions, delta) => {
			const { added, removed } = delta;

			for (const collections of removed) {
				for (const coll of collections.value) {
					const id = extensionPrefixedIdentifier(collections.description.identifier, coll.id);
					extensionCollections.deleteAndDispose(id);
					this._conditionalCollections.deleteAndDispose(id);
				}
			}

			for (const collections of added) {

				if (!ExtensionMcpDiscovery._validate(collections)) {
					continue;
				}

				for (const coll of collections.value) {
					const id = extensionPrefixedIdentifier(collections.description.identifier, coll.id);
					consoleObservableLogger.debug(`start(): id → ${id}`);
					this._extensionCollectionIdsToPersist.set(id, PersistWhen.CollectionExists);

					// Handle conditional collections with 'when' clause
					if (coll.when) {
						this._registerConditionalCollection(id, coll, collections, extensionCollections);
					} else {
						// Register collection immediately if no 'when' clause
						this._registerCollection(id, coll, collections, extensionCollections);
						consoleObservableLogger.debug('<<< Exiting start()');
					}
				}
			}
		}));
	}

	private _registerCollection(
		id: string,
		coll: IMcpCollectionContribution,
		collections: extensionsRegistry.IExtensionPointUser<IMcpCollectionContribution[]>,
		extensionCollections: DisposableMap<string>
	) {
		consoleObservableLogger.debug(`>>> Entering _registerCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections})`);
		const serverDefs = this.cachedServers.hasOwnProperty(id) ? this.cachedServers[id].servers : undefined;
		const dispo = this._mcpRegistry.registerCollection({
			id,
			label: coll.label,
			remoteAuthority: null,
			trustBehavior: McpServerTrust.Kind.Trusted,
			scope: StorageScope.WORKSPACE,
			configTarget: ConfigurationTarget.USER,
			order: McpCollectionSortOrder.Extension,
			serverDefinitions: observableValue<McpServerDefinition[]>(this, serverDefs?.map(McpServerDefinition.fromSerialized) || []),
			lazy: {
				isCached: !!serverDefs,
				load: () => this._activateExtensionServers(coll.id).then(() => {
					// persist (an empty collection) in case the extension doesn't end up publishing one
					this._extensionCollectionIdsToPersist.set(id, PersistWhen.Always);
					consoleObservableLogger.debug(`_registerCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections}): serverDefs → ${serverDefs}`);
				}),
				removed: () => {
					extensionCollections.deleteAndDispose(id);
					this._conditionalCollections.deleteAndDispose(id);
				},
			},
			source: collections.description.identifier
		});

		extensionCollections.set(id, dispo);
		consoleObservableLogger.debug(`<<< Exiting _registerCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections})`);
	}

	private _registerConditionalCollection(
		id: string,
		coll: IMcpCollectionContribution,
		collections: extensionsRegistry.IExtensionPointUser<IMcpCollectionContribution[]>,
		extensionCollections: DisposableMap<string>
	) {
		consoleObservableLogger.debug(`>>> Entering _registerConditionalCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections})`);
		const whenClause = ContextKeyExpr.deserialize(coll.when!);
		if (!whenClause) {
			consoleObservableLogger.debug(`_registerConditionalCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections}): whenClause → ${whenClause}`);
			// Invalid when clause, treat as always false
			return;
		}

		const evaluate = () => {
			consoleObservableLogger.debug('>>> Entering evaluate()');
			const nowSatisfied = this._contextKeyService.contextMatchesRules(whenClause);
			const isRegistered = extensionCollections.has(id);
			consoleObservableLogger.debug(`evaluate(): nowSatisfied → ${nowSatisfied}`);
			consoleObservableLogger.debug(`evaluate(): isRegistered → ${isRegistered}`);
			if (nowSatisfied && !isRegistered) {
				this._registerCollection(id, coll, collections, extensionCollections);
			} else if (!nowSatisfied && isRegistered) {
				extensionCollections.deleteAndDispose(id);
				consoleObservableLogger.debug('<<< Exiting evaluate()');
			}
		};

		const contextKeyListener = this._contextKeyService.onDidChangeContext(evaluate);
		consoleObservableLogger.debug(`_registerConditionalCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections}): contextKeyListener → ${contextKeyListener}`);
		evaluate();

		// Store disposable for this conditional collection
		this._conditionalCollections.set(id, contextKeyListener);
		consoleObservableLogger.debug(`<<< Exiting _registerConditionalCollection(id=${id},coll=${coll},collections=${collections},extensionCollections=${extensionCollections})`);
	}

	private async _activateExtensionServers(collectionId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _activateExtensionServers(collectionId=${collectionId})`);
		await this._extensionService.activateByEvent(mcpActivationEvent(collectionId));
		await Promise.all(this._mcpRegistry.delegates.get()
			.map(r => r.waitForInitialProviderPromises()));
			consoleObservableLogger.debug(`<<< Exiting _activateExtensionServers(collectionId=${collectionId})`);
	}

	private static _validate(user: extensionsRegistry.IExtensionPointUser<IMcpCollectionContribution[]>): boolean {

		if (!Array.isArray(user.value)) {
			consoleObservableLogger.debug(`>>> Entering _validate(user=${user})`);
			user.collector.error(localize('invalidData', "Expected an array of MCP collections"));
			consoleObservableLogger.debug(`<<< Exiting _validate(user=${user})`);
			return false;
		}

		for (const contribution of user.value) {
			if (typeof contribution.id !== 'string' || isFalsyOrWhitespace(contribution.id)) {
				user.collector.error(localize('invalidId', "Expected 'id' to be a non-empty string."));
				return false;
			}
			if (typeof contribution.label !== 'string' || isFalsyOrWhitespace(contribution.label)) {
				user.collector.error(localize('invalidLabel', "Expected 'label' to be a non-empty string."));
				return false;
			}
			if (contribution.when !== undefined && (typeof contribution.when !== 'string' || isFalsyOrWhitespace(contribution.when))) {
				user.collector.error(localize('invalidWhen', "Expected 'when' to be a non-empty string."));
				return false;
			}
		}

		return true;
	}
}
