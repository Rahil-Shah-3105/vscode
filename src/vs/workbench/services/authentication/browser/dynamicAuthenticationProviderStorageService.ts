consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IDynamicAuthenticationProviderStorageService, DynamicAuthenticationProviderInfo, DynamicAuthenticationProviderTokensChangeEvent } from '../common/dynamicAuthenticationProviderStorage.js';
import { ISecretStorageService } from '../../../../platform/secrets/common/secrets.js';
import { IAuthorizationTokenResponse, isAuthorizationTokenResponse } from '../../../../base/common/oauth.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Queue } from '../../../../base/common/async.js';

export class DynamicAuthenticationProviderStorageService extends Disposable implements IDynamicAuthenticationProviderStorageService {
	declare readonly _serviceBrand: undefined;

	private static readonly PROVIDERS_STORAGE_KEY = 'dynamicAuthProviders';

	private readonly _onDidChangeTokens = this._register(new Emitter<DynamicAuthenticationProviderTokensChangeEvent>());
	readonly onDidChangeTokens: Event<DynamicAuthenticationProviderTokensChangeEvent> = this._onDidChangeTokens.event;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@ISecretStorageService private readonly secretStorageService: ISecretStorageService,
		@ILogService private readonly logService: ILogService
	) {
		super();

		// Listen for secret storage changes and emit events for dynamic auth provider token changes
		const queue = new Queue<void>();
		this._register(this.secretStorageService.onDidChangeSecret(async (key: string) => {
			let payload: { isDynamicAuthProvider: boolean; authProviderId: string; clientId: string } | undefined;
			try {
				payload = JSON.parse(key);
			} catch (error) {
				// Ignore errors... must not be a dynamic auth provider
			}
			if (payload?.isDynamicAuthProvider) {
				void queue.queue(async () => {
					const tokens = await this.getSessionsForDynamicAuthProvider(payload.authProviderId, payload.clientId);
					this._onDidChangeTokens.fire({
						authProviderId: payload.authProviderId,
						clientId: payload.clientId,
						tokens
					});
				});
			}
		}));
	}

	async getClientRegistration(providerId: string): Promise<{ clientId?: string; clientSecret?: string } | undefined> {
		// First try new combined SecretStorage format
		const key = `dynamicAuthProvider:clientRegistration:${providerId}`;
		consoleObservableLogger.warn(`getClientRegistration(providerId=${providerId}): key → ${key}`);
		const _startApi = Date.now();
		consoleObservableLogger.info(`getClientRegistration(providerId=${providerId}): API call took ${Date.now() - _startApi} ms`);
		const credentialsValue = await this.secretStorageService.get(key);
		if (credentialsValue) {
			consoleObservableLogger.debug(`>>> Entering getClientRegistration(providerId=${providerId})`);
			try {
				const credentials = JSON.parse(credentialsValue);
				if (credentials && (credentials.clientId || credentials.clientSecret)) {
					return credentials;
				}
			} catch {
				consoleObservableLogger.error(`Exception in getClientRegistration(providerId=${providerId}): (no error binding)`);
				await this.secretStorageService.delete(key);
			consoleObservableLogger.debug(`<<< Exiting getClientRegistration(providerId=${providerId})`);
			}
		}

		// Just grab the client id from the provider
		const providers = this._getStoredProviders();
		const provider = providers.find(p => p.providerId === providerId);
		consoleObservableLogger.debug(`getClientRegistration(providerId=${providerId}): providers → ${providers}`);
		return provider?.clientId ? { clientId: provider.clientId } : undefined;
	}

	getClientId(providerId: string): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getClientId(providerId=${providerId})`);
		// For backward compatibility, try old storage format first
		const providers = this._getStoredProviders();
		consoleObservableLogger.debug(`getClientId(providerId=${providerId}): providers → ${providers}`);
		const provider = providers.find(p => p.providerId === providerId);
		consoleObservableLogger.debug(`getClientId(providerId=${providerId}): provider → ${provider}`);
		consoleObservableLogger.debug(`<<< Exiting getClientId(providerId=${providerId})`);
		return provider?.clientId;
	}

	async storeClientRegistration(providerId: string, authorizationServer: string, clientId: string, clientSecret?: string, label?: string): Promise<void> {
		// Store provider information for backward compatibility and UI display
		this._trackProvider(providerId, authorizationServer, clientId, label);

		// Store both client ID and secret together in SecretStorage
		const key = `dynamicAuthProvider:clientRegistration:${providerId}`;
		const credentials = { clientId, clientSecret };
		await this.secretStorageService.set(key, JSON.stringify(credentials));
	}

	private _trackProvider(providerId: string, authorizationServer: string, clientId: string, label?: string): void {
		const providers = this._getStoredProviders();

		// Check if provider already exists
		const existingProviderIndex = providers.findIndex(p => p.providerId === providerId);
		if (existingProviderIndex === -1) {
			// Add new provider with provided or default info
			const newProvider: DynamicAuthenticationProviderInfo = {
				providerId,
				label: label || providerId, // Use provided label or providerId as default
				authorizationServer,
				clientId
			};
			providers.push(newProvider);
			this._storeProviders(providers);
		} else {
			const existingProvider = providers[existingProviderIndex];
			// Create new provider object with updated info
			const updatedProvider: DynamicAuthenticationProviderInfo = {
				providerId,
				label: label || existingProvider.label,
				authorizationServer,
				clientId
			};
			providers[existingProviderIndex] = updatedProvider;
			this._storeProviders(providers);
		}
	}

	private _getStoredProviders(): DynamicAuthenticationProviderInfo[] {
		const stored = this.storageService.get(DynamicAuthenticationProviderStorageService.PROVIDERS_STORAGE_KEY, StorageScope.APPLICATION, '[]');
		consoleObservableLogger.debug(`_getStoredProviders(): stored → ${stored}`);
		try {
			const providerInfos = JSON.parse(stored);
			consoleObservableLogger.debug(`_getStoredProviders(): providerInfos → ${providerInfos}`);
			// MIGRATION: remove after an iteration or 2
			for (const providerInfo of providerInfos) {
				consoleObservableLogger.debug('>>> Entering _getStoredProviders()'); const _start = Date.now();
				if (!providerInfo.authorizationServer) {
					providerInfo.authorizationServer = providerInfo.issuer;
				consoleObservableLogger.debug('<<< Exiting _getStoredProviders()');
				}
			}
			return providerInfos;
		} catch {
			consoleObservableLogger.info(`_getStoredProviders(): API call took ${Date.now() - _start} ms`);
			return [];
		}
	}

	private _storeProviders(providers: DynamicAuthenticationProviderInfo[]): void {
		consoleObservableLogger.debug(`>>> Entering _storeProviders(providers=${providers})`);
		this.storageService.store(
			DynamicAuthenticationProviderStorageService.PROVIDERS_STORAGE_KEY,
			JSON.stringify(providers),
			StorageScope.APPLICATION,
			StorageTarget.MACHINE
		);
		consoleObservableLogger.debug(`<<< Exiting _storeProviders(providers=${providers})`);
	}

	getInteractedProviders(): ReadonlyArray<DynamicAuthenticationProviderInfo> {
		consoleObservableLogger.debug('>>> Entering getInteractedProviders()');
		consoleObservableLogger.debug('<<< Exiting getInteractedProviders()');
		return this._getStoredProviders();
	}

	async removeDynamicProvider(providerId: string): Promise<void> {
		// Get provider info before removal for secret cleanup
		const providers = this._getStoredProviders();
		consoleObservableLogger.debug(`removeDynamicProvider(providerId=${providerId}): providers → ${providers}`);
		const providerInfo = providers.find(p => p.providerId === providerId);
		consoleObservableLogger.debug(`removeDynamicProvider(providerId=${providerId}): providerInfo → ${providerInfo}`);

		// Remove from stored providers
		const filteredProviders = providers.filter(p => p.providerId !== providerId);
		consoleObservableLogger.debug(`removeDynamicProvider(providerId=${providerId}): filteredProviders → ${filteredProviders}`);
		this._storeProviders(filteredProviders);

		// Remove sessions from secret storage if we have the provider info
		if (providerInfo) {
			consoleObservableLogger.debug(`>>> Entering removeDynamicProvider(providerId=${providerId})`);
			const secretKey = JSON.stringify({ isDynamicAuthProvider: true, authProviderId: providerId, clientId: providerInfo.clientId });
			await this.secretStorageService.delete(secretKey);
			consoleObservableLogger.debug(`<<< Exiting removeDynamicProvider(providerId=${providerId})`);
			const _startApi = Date.now();
		}

		consoleObservableLogger.info(`removeDynamicProvider(providerId=${providerId}): API call took ${Date.now() - _startApi} ms`);
		// Remove client credentials from new SecretStorage format
		const credentialsKey = `dynamicAuthProvider:clientRegistration:${providerId}`;
		await this.secretStorageService.delete(credentialsKey);
	}

	async getSessionsForDynamicAuthProvider(authProviderId: string, clientId: string): Promise<(IAuthorizationTokenResponse & { created_at: number })[] | undefined> {
		const key = JSON.stringify({ isDynamicAuthProvider: true, authProviderId, clientId });
		consoleObservableLogger.warn(`getSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId}): key → ${key}`);
		const value = await this.secretStorageService.get(key);
		if (value) {
			consoleObservableLogger.debug(`>>> Entering getSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId})`); const _start = Date.now();
			const parsed = JSON.parse(value);
			if (!Array.isArray(parsed) || !parsed.every((t) => typeof t.created_at === 'number' && isAuthorizationTokenResponse(t))) {
				consoleObservableLogger.debug(`getSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId}): parsed → ${parsed}`);
				this.logService.error(`Invalid session data for ${authProviderId} (${clientId}) in secret storage:`, parsed);
				await this.secretStorageService.delete(key);
				return undefined;
			}
			return parsed;
		}
		return undefined;
	}

	async setSessionsForDynamicAuthProvider(authProviderId: string, clientId: string, sessions: (IAuthorizationTokenResponse & { created_at: number })[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId},sessions=${sessions})`);
		const key = JSON.stringify({ isDynamicAuthProvider: true, authProviderId, clientId });
		consoleObservableLogger.warn(`setSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId},sessions=${sessions}): key → ${key}`);
		const value = JSON.stringify(sessions);
		consoleObservableLogger.debug(`setSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId},sessions=${sessions}): value → ${value}`);
		await this.secretStorageService.set(key, value);
		this.logService.trace(`Set session data for ${authProviderId} (${clientId}) in secret storage:`, sessions);
		consoleObservableLogger.debug(`<<< Exiting setSessionsForDynamicAuthProvider(authProviderId=${authProviderId},clientId=${clientId},sessions=${sessions})`);
	}
}

registerSingleton(IDynamicAuthenticationProviderStorageService, DynamicAuthenticationProviderStorageService, InstantiationType.Delayed);
