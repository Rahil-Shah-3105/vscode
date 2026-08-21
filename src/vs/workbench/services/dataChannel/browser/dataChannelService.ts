consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { disposableTimeout } from '../../../../base/common/async.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableMap, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { autorun, ISettableObservable, observableValue } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { CoreDataChannel, IDataChannelEvent, IDataChannelService, ILinkPresentation, ILinkPresentationProvider, ILinkPresentationProviderRegistration, ILinkPresentationRule, ILinkPresentationService, ILinkPresentationWatcher, LinkPresentationKind, parseLinkPresentation } from '../../../../platform/dataChannel/common/dataChannel.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { ExtensionsRegistry } from '../../extensions/common/extensionsRegistry.js';

const cachedPresentationLimit = 100;
const cachedPresentationStorageKey = 'linkPresentation.cache.v1';
const watcherReleaseDelay = 5_000;
const uriPatternLengthLimit = 1_024;

export interface ILinkPresentationProviderContribution {
	readonly id: string;
	readonly uriPattern: string;
	readonly initialKind: LinkPresentationKind;
	readonly enablement?: string;
}

interface IDeclaredLinkPresentationProvider extends ILinkPresentationProviderContribution {
	readonly extensionId: string;
	readonly regexp: RegExp;
}

interface IRegisteredExtensionLinkPresentationProvider {
	readonly extensionId: string;
	readonly provider: ILinkPresentationProvider;
}

interface ICoreLinkPresentationProvider {
	readonly registration: ILinkPresentationProviderRegistration;
	readonly regexp: RegExp;
	readonly provider: ILinkPresentationProvider;
}

interface ISelectedLinkPresentationProvider {
	readonly id: string;
	readonly regexp: RegExp;
	readonly initialKind: LinkPresentationKind;
	readonly enablement?: string;
	readonly coreProvider?: ILinkPresentationProvider;
	readonly extensionId?: string;
}

interface ICachedLinkPresentation {
	readonly providerId: string;
	readonly presentation: ILinkPresentation;
}

export const linkPresentationProviderInitialKinds: LinkPresentationKind[] = [
	'resource',
	'issue',
	'pullRequest',
	'commit',
	'file',
	'folder',
	'session',
	'chat',
	'repository',
	'branch',
];

const linkPresentationProviderExtensionPoint = ExtensionsRegistry.registerExtensionPoint<ILinkPresentationProviderContribution[]>({
	extensionPoint: 'linkPresentationProviders',
	jsonSchema: {
		description: localize('linkPresentationProviderExtensionPoint', "Contributes link presentation providers selected by URI regular expressions."),
		type: 'array',
		items: {
			type: 'object',
			additionalProperties: false,
			required: ['id', 'uriPattern', 'initialKind'],
			properties: {
				id: {
					type: 'string',
					description: localize('linkPresentationProvider.id', "Unique identifier used to register this link presentation provider."),
				},
				uriPattern: {
					type: 'string',
					description: localize('linkPresentationProvider.uriPattern', "Anchored regular expression matched against the canonical URI string before the extension is activated."),
				},
				initialKind: {
					type: 'string',
					enum: linkPresentationProviderInitialKinds,
					description: localize('linkPresentationProvider.initialKind', "The initial semantic kind shown while the provider resolves its first presentation."),
				},
				enablement: {
					type: 'string',
					description: localize('linkPresentationProvider.enablement', "Configuration key that must be enabled before this provider is selected."),
				},
			},
		},
	},
	activationEventsGenerator: function* (providers) {
		for (const provider of providers) {
			if (provider.id) {
				yield `onLinkPresentation:${provider.id}`;
			}
		}
	},
});

export class DataChannelService extends Disposable implements IDataChannelService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidSendData = this._register(new Emitter<IDataChannelEvent>());
	readonly onDidSendData = this._onDidSendData.event;

	getDataChannel<T>(channelId: string): CoreDataChannel<T> {
		consoleObservableLogger.debug(`>>> Entering getDataChannel(channelId=${channelId})`);
		consoleObservableLogger.debug(`<<< Exiting getDataChannel(channelId=${channelId})`);
		return new CoreDataChannelImpl<T>(channelId, this._onDidSendData);
	}
}

class CoreDataChannelImpl<T> implements CoreDataChannel<T> {
	constructor(
		private readonly channelId: string,
		private readonly _onDidSendData: Emitter<IDataChannelEvent>
	) { }

	sendData(data: T): void {
		consoleObservableLogger.debug(`>>> Entering sendData(data=${data})`);
		this._onDidSendData.fire({
			channelId: this.channelId,
			data
		});
		consoleObservableLogger.debug(`<<< Exiting sendData(data=${data})`);
	}
}

export class LinkPresentationService extends Disposable implements ILinkPresentationService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeLinkPresentationRules = this._register(new Emitter<void>());
	readonly onDidChangeLinkPresentationRules = this._onDidChangeLinkPresentationRules.event;
	private readonly _coreProviders = new Map<string, ICoreLinkPresentationProvider>();
	private readonly _declaredExtensionProviders = new Map<string, IDeclaredLinkPresentationProvider>();
	private readonly _registeredExtensionProviders = new Map<string, IRegisteredExtensionLinkPresentationProvider>();
	private readonly _entries = this._register(new DisposableMap<string, SharedLinkPresentationEntry>());
	private readonly _cache = new Map<string, ICachedLinkPresentation>();

	get linkPresentationRules(): readonly ILinkPresentationRule[] {
		return [
			...Array.from(this._coreProviders.values())
				.filter(provider => this._isEnabled(provider.registration.enablement))
				.map(provider => ({ id: provider.registration.id, uriPattern: provider.regexp, initialKind: provider.registration.initialKind })),
			...Array.from(this._declaredExtensionProviders.values())
				.filter(provider => this._isEnabled(provider.enablement))
				.map(provider => ({ id: provider.id, uriPattern: provider.regexp, initialKind: provider.initialKind })),
		].map(rule => ({ ...rule, uriPattern: normalizeUriPattern(rule.uriPattern) }));
	}

	constructor(
		@IExtensionService private readonly _extensionService: IExtensionService,
		@ILogService private readonly _logService: ILogService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IStorageService private readonly _storageService: IStorageService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_extensionService=${_extensionService},_logService=${_logService},_configurationService=${_configurationService},_storageService=${_storageService})`);
		this._restoreCache();
		this._register(linkPresentationProviderExtensionPoint.setHandler(extensions => {
			this._declaredExtensionProviders.clear();
			for (const extension of extensions) {
				for (const contribution of extension.value) {
					const regexp = readUriPattern(contribution.uriPattern);
					consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_logService=${_logService},_configurationService=${_configurationService},_storageService=${_storageService}): regexp → ${regexp}`);
					if (!contribution.id || !regexp) {
						extension.collector.error(localize(
							'linkPresentationProvider.invalidPattern',
							"Link presentation provider '{0}' must use a valid anchored URI regular expression of at most {1} characters.",
							contribution.id,
							uriPatternLengthLimit,
						));
						continue;
					}
					if (this._coreProviders.has(contribution.id)) {
						extension.collector.error(localize(
							'linkPresentationProvider.coreDuplicateId',
							"Link presentation provider identifier '{0}' is already registered by the core.",
							contribution.id,
						));
						continue;
					}
					if (this._declaredExtensionProviders.has(contribution.id)) {
						extension.collector.error(localize(
							'linkPresentationProvider.duplicateId',
							"Link presentation provider identifier '{0}' is already contributed.",
							contribution.id,
						));
						continue;
					}
					this._declaredExtensionProviders.set(contribution.id, {
						...contribution,
						extensionId: extension.description.identifier.value,
						regexp,
					});
				}
			}
			this._refreshEntries();
			this._onDidChangeLinkPresentationRules.fire();
		}));
		this._register(this._configurationService.onDidChangeConfiguration(event => {
			const enablements = [
				...Array.from(this._coreProviders.values(), provider => provider.registration.enablement),
				...Array.from(this._declaredExtensionProviders.values(), provider => provider.enablement),
			];
			if (enablements.some(enablement => enablement && event.affectsConfiguration(enablement))) {
				this._refreshEntries();
				this._onDidChangeLinkPresentationRules.fire();
				consoleObservableLogger.debug(`<<< Exiting constructor(_extensionService=${_extensionService},_logService=${_logService},_configurationService=${_configurationService},_storageService=${_storageService})`);
			}
		}));
	}

	registerLinkPresentationProvider(registration: ILinkPresentationProviderRegistration, provider: ILinkPresentationProvider): IDisposable {
		if (this._coreProviders.has(registration.id) || this._declaredExtensionProviders.has(registration.id)) {
			consoleObservableLogger.debug(`>>> Entering registerLinkPresentationProvider(registration=${registration},provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting registerLinkPresentationProvider(registration=${registration},provider=${provider})`);
			throw new Error(`Link presentation provider '${registration.id}' is already registered.`);
		}
		const value: ICoreLinkPresentationProvider = {
			registration,
			regexp: normalizeUriPattern(registration.uriPattern),
			provider,
		};
		this._coreProviders.set(registration.id, value);
		this._refreshEntries();
		this._onDidChangeLinkPresentationRules.fire();
		return toDisposable(() => {
			if (this._coreProviders.get(registration.id) === value) {
				this._coreProviders.delete(registration.id);
				this._refreshEntries();
				this._onDidChangeLinkPresentationRules.fire();
			}
		});
	}

	registerExtensionLinkPresentationProvider(extensionId: string, providerId: string, provider: ILinkPresentationProvider): IDisposable {
		const declaration = this._declaredExtensionProviders.get(providerId);
		consoleObservableLogger.debug(`registerExtensionLinkPresentationProvider(extensionId=${extensionId},providerId=${providerId},provider=${provider}): declaration → ${declaration}`);
		if (!declaration) {
			consoleObservableLogger.debug(`>>> Entering registerExtensionLinkPresentationProvider(extensionId=${extensionId},providerId=${providerId},provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting registerExtensionLinkPresentationProvider(extensionId=${extensionId},providerId=${providerId},provider=${provider})`);
			throw new Error(`Link presentation provider '${providerId}' is not declared in the extension manifest.`);
		}
		if (!ExtensionIdentifier.equals(declaration.extensionId, extensionId)) {
			throw new Error(`Link presentation provider '${providerId}' was declared by extension '${declaration.extensionId}', not '${extensionId}'.`);
		}
		if (this._registeredExtensionProviders.has(providerId)) {
			throw new Error(`Link presentation provider '${providerId}' is already registered.`);
		}

		const registration = { extensionId, provider };
		this._registeredExtensionProviders.set(providerId, registration);
		return toDisposable(() => {
			if (this._registeredExtensionProviders.get(providerId) === registration) {
				this._registeredExtensionProviders.delete(providerId);
				this._refreshEntries(providerId);
			}
		});
	}

	declareExtensionLinkPresentationProvider(extensionId: string, contribution: ILinkPresentationProviderContribution): IDisposable {
		if (this._declaredExtensionProviders.has(contribution.id) || this._coreProviders.has(contribution.id)) {
			consoleObservableLogger.debug(`>>> Entering declareExtensionLinkPresentationProvider(extensionId=${extensionId},contribution=${contribution})`);
			consoleObservableLogger.debug(`<<< Exiting declareExtensionLinkPresentationProvider(extensionId=${extensionId},contribution=${contribution})`);
			throw new Error(`Link presentation provider '${contribution.id}' is already declared.`);
		}
		const regexp = readUriPattern(contribution.uriPattern);
		consoleObservableLogger.debug(`declareExtensionLinkPresentationProvider(extensionId=${extensionId},contribution=${contribution}): regexp → ${regexp}`);
		if (!regexp) {
			throw new Error(`Link presentation provider '${contribution.id}' has an invalid URI pattern.`);
		}
		const declaration: IDeclaredLinkPresentationProvider = { ...contribution, extensionId, regexp };
		this._declaredExtensionProviders.set(contribution.id, declaration);
		this._refreshEntries();
		this._onDidChangeLinkPresentationRules.fire();
		return toDisposable(() => {
			if (this._declaredExtensionProviders.get(contribution.id) === declaration) {
				this._declaredExtensionProviders.delete(contribution.id);
				this._refreshEntries();
				this._onDidChangeLinkPresentationRules.fire();
			}
		});
	}

	getLinkPresentationRule(resource: URI): ILinkPresentationRule | undefined {
		consoleObservableLogger.debug(`>>> Entering getLinkPresentationRule(resource=${resource})`);
		const provider = this._selectProvider(resource);
		consoleObservableLogger.debug(`getLinkPresentationRule(resource=${resource}): provider → ${provider}`);
		consoleObservableLogger.debug(`<<< Exiting getLinkPresentationRule(resource=${resource})`);
		return provider ? { id: provider.id, uriPattern: provider.regexp, initialKind: provider.initialKind } : undefined;
	}

	createLinkPresentationWatcher(providerId: string, resource: URI): ILinkPresentationWatcher | undefined {
		const provider = this._selectProvider(resource, providerId);
		consoleObservableLogger.debug(`createLinkPresentationWatcher(providerId=${providerId},resource=${resource}): provider → ${provider}`);
		if (!provider) {
			consoleObservableLogger.debug(`>>> Entering createLinkPresentationWatcher(providerId=${providerId},resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting createLinkPresentationWatcher(providerId=${providerId},resource=${resource})`);
			return undefined;
		}

		const key = canonicalizeResource(providerId, resource);
		consoleObservableLogger.warn(`createLinkPresentationWatcher(providerId=${providerId},resource=${resource}): key → ${key}`);
		let entry = this._entries.get(key);
		consoleObservableLogger.debug(`createLinkPresentationWatcher(providerId=${providerId},resource=${resource}): entry → ${entry}`);
		if (!entry) {
			entry = new SharedLinkPresentationEntry(providerId, resource, () => {
				if (this._entries.get(key) === entry) {
					this._entries.deleteAndDispose(key);
				}
			});
			this._entries.set(key, entry);
			this._refreshEntry(entry);
		}
		return entry.acquire();
	}

	private _refreshEntries(forceProviderId?: string): void {
		for (const entry of this._entries.values()) {
			consoleObservableLogger.debug(`>>> Entering _refreshEntries(forceProviderId=${forceProviderId})`);
			const selectedProviderId = this._selectProvider(entry.resource, entry.ruleId)?.id;
			if (selectedProviderId !== entry.providerId || forceProviderId === entry.providerId) {
				consoleObservableLogger.debug(`_refreshEntries(forceProviderId=${forceProviderId}): selectedProviderId → ${selectedProviderId}`);
				this._refreshEntry(entry);
				consoleObservableLogger.debug(`<<< Exiting _refreshEntries(forceProviderId=${forceProviderId})`);
			}
		}
	}

	private _refreshEntry(entry: SharedLinkPresentationEntry): void {
		const generation = entry.reset();
		consoleObservableLogger.debug(`_refreshEntry(entry=${entry}): generation → ${generation}`);
		const provider = this._selectProvider(entry.resource, entry.ruleId);
		consoleObservableLogger.debug(`_refreshEntry(entry=${entry}): provider → ${provider}`);
		entry.providerId = provider?.id;
		if (!provider) {
			consoleObservableLogger.debug(`>>> Entering _refreshEntry(entry=${entry})`);
			consoleObservableLogger.debug(`_refreshEntry(entry=${entry}): entry.providerId → ${entry.providerId}`);
			entry.setPresentation(undefined);
			consoleObservableLogger.error(`Exception in _refreshEntry(entry=${entry}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting _refreshEntry(entry=${entry})`);
			return;
		}

		const cached = this._getCachedPresentation(entry.key, provider.id);
		consoleObservableLogger.debug(`_refreshEntry(entry=${entry}): cached → ${cached}`);
		entry.setPresentation(cached ? { ...cached, isLoading: true } : undefined);
		if (provider.coreProvider) {
			try {
				this._attachProviderWatcher(entry, provider.coreProvider.createLinkPresentationWatcher(entry.resource), generation);
			} catch (error) {
				this._handleProviderError(entry, generation, error);
			}
			return;
		}
		void this._activateExtensionProvider(entry, provider, generation);
	}

	private async _activateExtensionProvider(entry: SharedLinkPresentationEntry, provider: ISelectedLinkPresentationProvider, generation: number): Promise<void> {
		try {
			await this._extensionService.activateByEvent(`onLinkPresentation:${provider.id}`);
			const registration = this._registeredExtensionProviders.get(provider.id);
			consoleObservableLogger.debug(`_activateExtensionProvider(entry=${entry},provider=${provider},generation=${generation}): registration → ${registration}`);
			if (!registration || !provider.extensionId || !ExtensionIdentifier.equals(registration.extensionId, provider.extensionId)) {
				consoleObservableLogger.debug(`>>> Entering _activateExtensionProvider(entry=${entry},provider=${provider},generation=${generation})`);
				consoleObservableLogger.error(`Exception in _activateExtensionProvider(entry=${entry},provider=${provider},generation=${generation}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting _activateExtensionProvider(entry=${entry},provider=${provider},generation=${generation})`);
				throw new Error(`Extension '${provider.extensionId}' did not register link presentation provider '${provider.id}'.`);
			}
			this._attachProviderWatcher(entry, registration.provider.createLinkPresentationWatcher(entry.resource), generation);
		} catch (error) {
			this._handleProviderError(entry, generation, error);
		}
	}

	private _attachProviderWatcher(entry: SharedLinkPresentationEntry, watcher: ILinkPresentationWatcher, generation: number): void {
		if (!entry.isCurrent(generation)) {
			consoleObservableLogger.debug(`>>> Entering _attachProviderWatcher(entry=${entry},watcher=${watcher},generation=${generation})`);
			watcher.dispose();
			return;
		}
		const store = new DisposableStore();
		consoleObservableLogger.debug(`_attachProviderWatcher(entry=${entry},watcher=${watcher},generation=${generation}): store → ${store}`);
		store.add(watcher);
		store.add(autorun(reader => {
			const presentation = watcher.presentation.read(reader);
			if (presentation && entry.isCurrent(generation) && entry.providerId) {
				entry.setPresentation(presentation);
				this._cachePresentation(entry.key, entry.providerId, presentation);
			}
		}));
		entry.attach(store, generation);
	}

	private _handleProviderError(entry: SharedLinkPresentationEntry, generation: number, error: unknown): void {
		if (!entry.isCurrent(generation)) {
			consoleObservableLogger.debug(`>>> Entering _handleProviderError(entry=${entry},generation=${generation},error=${error})`);
			consoleObservableLogger.debug(`<<< Exiting _handleProviderError(entry=${entry},generation=${generation},error=${error})`);
			return;
		}
		this._logService.error(`Failed to create a link presentation watcher for '${entry.resource.toString(true)}'.`, error);
		if (!entry.presentation.get()) {
			entry.setPresentation({
				kind: 'resource',
				status: { kind: 'error', label: localize('linkPresentation.unavailable', "Not available") },
				tooltip: localize('linkPresentation.unavailableTooltip', "The link presentation provider failed to load."),
				ariaLabel: localize('linkPresentation.unavailableAriaLabel', "Link presentation is not available"),
			});
		}
	}

	private _selectProvider(resource: URI, providerId?: string): ISelectedLinkPresentationProvider | undefined {
		const value = resource.toString(true);
		consoleObservableLogger.debug(`_selectProvider(resource=${resource},providerId=${providerId}): value → ${value}`);
		for (const candidate of this._coreProviders.values()) {
			consoleObservableLogger.debug(`>>> Entering _selectProvider(resource=${resource},providerId=${providerId})`);
			if (providerId !== undefined && candidate.registration.id !== providerId) {
				continue;
			}
			if (this._isEnabled(candidate.registration.enablement) && matchesUriPattern(candidate.regexp, value)) {
				return {
					id: candidate.registration.id,
					regexp: candidate.regexp,
					initialKind: candidate.registration.initialKind,
					enablement: candidate.registration.enablement,
					coreProvider: candidate.provider,
				};
			consoleObservableLogger.debug(`<<< Exiting _selectProvider(resource=${resource},providerId=${providerId})`);
			}
		}
		for (const candidate of this._declaredExtensionProviders.values()) {
			if (providerId !== undefined && candidate.id !== providerId) {
				continue;
			}
			if (this._isEnabled(candidate.enablement) && matchesUriPattern(candidate.regexp, value)) {
				return {
					id: candidate.id,
					regexp: candidate.regexp,
					initialKind: candidate.initialKind,
					enablement: candidate.enablement,
					extensionId: candidate.extensionId,
				};
				consoleObservableLogger.debug(`>>> Entering matchesUriPattern(pattern=${pattern},value=${value})`);
				consoleObservableLogger.debug(`matchesUriPattern(pattern=${pattern},value=${value}): pattern.lastIndex → ${pattern.lastIndex}`);
			}
		}
		return undefined;
	}

	private _isEnabled(enablement: string | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering _isEnabled(enablement=${enablement})`);
		consoleObservableLogger.debug(`<<< Exiting _isEnabled(enablement=${enablement})`);
		return !enablement || this._configurationService.getValue<boolean>(enablement) === true;
	}

	private _getCachedPresentation(key: string, providerId: string): ILinkPresentation | undefined {
		const cached = this._cache.get(key);
		consoleObservableLogger.debug(`_getCachedPresentation(key=${key},providerId=${providerId}): cached → ${cached}`);
		if (!cached || cached.providerId !== providerId) {
			consoleObservableLogger.debug(`>>> Entering _getCachedPresentation(key=${key},providerId=${providerId})`);
			consoleObservableLogger.debug(`<<< Exiting _getCachedPresentation(key=${key},providerId=${providerId})`);
			return undefined;
		}
		this._cache.delete(key);
		this._cache.set(key, cached);
		return cached.presentation;
	}

	private _cachePresentation(key: string, providerId: string, presentation: ILinkPresentation): void {
		this._cache.delete(key);
		this._cache.set(key, { providerId, presentation: { ...presentation, isLoading: undefined } });
		while (this._cache.size > cachedPresentationLimit) {
			consoleObservableLogger.debug(`>>> Entering _cachePresentation(key=${key},providerId=${providerId},presentation=${presentation})`);
			const oldest = this._cache.keys().next().value;
			if (oldest === undefined) {
				consoleObservableLogger.debug(`_cachePresentation(key=${key},providerId=${providerId},presentation=${presentation}): oldest → ${oldest}`);
				break;
			}
			consoleObservableLogger.debug(`<<< Exiting _cachePresentation(key=${key},providerId=${providerId},presentation=${presentation})`);
			this._cache.delete(oldest);
		}
		this._persistCache();
	}

	private _restoreCache(): void {
		const stored = this._storageService.get(cachedPresentationStorageKey, StorageScope.PROFILE);
		consoleObservableLogger.debug(`_restoreCache(): stored → ${stored}`);
		consoleObservableLogger.debug('>>> Entering _restoreCache()'); const _start = Date.now();
		if (!stored) {
			consoleObservableLogger.info(`_restoreCache(): API call took ${Date.now() - _start} ms`);
			return;
		}
		try {
			const value: unknown = JSON.parse(stored);
			if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.entries)) {
				throw new Error('Invalid persisted link presentation cache.');
			}
			for (const entry of value.entries.slice(-cachedPresentationLimit)) {
				if (!isRecord(entry) || typeof entry.key !== 'string' || typeof entry.providerId !== 'string') {
					throw new Error('Invalid persisted link presentation cache entry.');
				}
				this._cache.set(entry.key, {
					providerId: entry.providerId,
					presentation: { ...parseLinkPresentation(entry.presentation), isLoading: undefined },
				});
			}
		} catch (error) {
			consoleObservableLogger.error('Exception in _restoreCache():', (error as Error).message, error);
			this._logService.error('Failed to restore the link presentation cache.', error);
			this._cache.clear();
		}
		consoleObservableLogger.debug('<<< Exiting _restoreCache()');
	}

	private _persistCache(): void {
		consoleObservableLogger.debug('>>> Entering _persistCache()');
		this._storageService.store(cachedPresentationStorageKey, JSON.stringify({
			version: 1,
			entries: Array.from(this._cache, ([key, entry]) => ({ key, ...entry })),
		}), StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug('<<< Exiting _persistCache()');
	}
}

class SharedLinkPresentationEntry extends Disposable {
	readonly key: string;
	readonly presentation: ISettableObservable<ILinkPresentation | undefined>;
	readonly resource: URI;
	readonly ruleId: string;
	providerId: string | undefined;

	private readonly _source = this._register(new MutableDisposable<DisposableStore>());
	private readonly _releaseTimer = this._register(new MutableDisposable<IDisposable>());
	private readonly _onDidBecomeUnused: () => void;
	private _generation = 0;
	private _references = 0;

	constructor(ruleId: string, resource: URI, onDidBecomeUnused: () => void) {
		super();
		this.ruleId = ruleId;
		this.resource = resource;
		consoleObservableLogger.debug(`constructor(ruleId=${ruleId},resource=${resource},onDidBecomeUnused=${onDidBecomeUnused}): this.ruleId → ${this.ruleId}`);
		consoleObservableLogger.debug(`constructor(ruleId=${ruleId},resource=${resource},onDidBecomeUnused=${onDidBecomeUnused}): this.resource → ${this.resource}`);
		this.key = canonicalizeResource(ruleId, resource);
		this._onDidBecomeUnused = onDidBecomeUnused;
		this.presentation = observableValue(`linkPresentation:${this.key}`, undefined);
	}

	acquire(): ILinkPresentationWatcher {
		this._releaseTimer.clear();
		this._references++;
		let disposed = false;
		return {
			presentation: this.presentation,
			dispose: () => {
				consoleObservableLogger.debug('>>> Entering acquire()');
				if (disposed) {
					return;
				}
				disposed = true;
				consoleObservableLogger.debug(`acquire(): disposed → ${disposed}`);
				this._references--;
				if (this._references === 0) {
					this._releaseTimer.value = disposableTimeout(this._onDidBecomeUnused, watcherReleaseDelay);
				consoleObservableLogger.debug('<<< Exiting acquire()');
				}
			},
		};
	}

	reset(): number {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._source.clear();
		consoleObservableLogger.debug('<<< Exiting reset()');
		return ++this._generation;
	}

	isCurrent(generation: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isCurrent(generation=${generation})`);
		consoleObservableLogger.debug(`<<< Exiting isCurrent(generation=${generation})`);
		return !this._store.isDisposed && generation === this._generation;
	}

	attach(source: DisposableStore, generation: number): void {
		if (!this.isCurrent(generation)) {
			consoleObservableLogger.debug(`>>> Entering attach(source=${source},generation=${generation})`);
			source.dispose();
			consoleObservableLogger.debug(`<<< Exiting attach(source=${source},generation=${generation})`);
			return;
		}
		this._source.value = source;
	}

	setPresentation(presentation: ILinkPresentation | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setPresentation(presentation=${presentation})`);
		this.presentation.set(presentation, undefined);
		consoleObservableLogger.debug(`<<< Exiting setPresentation(presentation=${presentation})`);
	}
}

function canonicalizeResource(providerId: string, resource: URI): string {
	consoleObservableLogger.debug(`>>> Entering canonicalizeResource(providerId=${providerId},resource=${resource})`);
	consoleObservableLogger.debug(`<<< Exiting canonicalizeResource(providerId=${providerId},resource=${resource})`);
	return `${providerId}\0${resource.toString(true)}`;
}

function readUriPattern(source: string): RegExp | undefined {
	if (source.length > uriPatternLengthLimit || !source.startsWith('^') || !source.endsWith('$')) {
		consoleObservableLogger.debug(`>>> Entering readUriPattern(source=${source})`);
		consoleObservableLogger.error(`Exception in readUriPattern(source=${source}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting readUriPattern(source=${source})`);
		return undefined;
	}
	try {
		return new RegExp(source, 'i');
	} catch {
		return undefined;
	}
}

function normalizeUriPattern(pattern: RegExp): RegExp {
	consoleObservableLogger.debug(`>>> Entering normalizeUriPattern(pattern=${pattern})`);
	const flags = pattern.flags.replace(/[gy]/g, '');
	consoleObservableLogger.debug(`normalizeUriPattern(pattern=${pattern}): flags → ${flags}`);
	return new RegExp(pattern.source, flags);
}

function matchesUriPattern(pattern: RegExp, value: string): boolean {
	consoleObservableLogger.debug(`>>> Entering matchesUriPattern(pattern=${pattern},value=${value})`);
	pattern.lastIndex = 0;
	return pattern.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering isRecord(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isRecord(value=${value})`);
	return typeof value === 'object' && value !== null;
}

registerSingleton(IDataChannelService, DataChannelService, InstantiationType.Delayed);
registerSingleton(ILinkPresentationService, LinkPresentationService, InstantiationType.Delayed);
