consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { distinct } from '../../../../base/common/arrays.js';
import { Barrier, RunOnceScheduler, ThrottledDelayer, timeout } from '../../../../base/common/async.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { ICopilotTokenInfo, IDefaultAccount, IDefaultAccountAuthenticationProvider, IEntitlementsData, IPolicyData } from '../../../../base/common/defaultAccount.js';
import { getErrorMessage } from '../../../../base/common/errors.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { equals } from '../../../../base/common/objects.js';
import { isWeb } from '../../../../base/common/platform.js';
import { IDefaultChatAgent } from '../../../../base/common/product.js';
import { isString, isUndefined, Mutable } from '../../../../base/common/types.js';
import { IRequestContext } from '../../../../base/parts/request/common/request.js';
import { localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { IDefaultAccountProvider, IDefaultAccountService, IManagedSettingsCompatibilityError, MANAGED_SETTINGS_UPDATE_REQUIRED_ERROR_CODE, ManagedSettingsFetchStatus } from '../../../../platform/defaultAccount/common/defaultAccount.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { asJson, asText, IRequestService, isClientError, isSuccess, readHeader, retryAfterFromHeaders } from '../../../../platform/request/common/request.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { AuthenticationSession, AuthenticationSessionAccount, IAuthenticationExtensionsService, IAuthenticationService } from '../../authentication/common/authentication.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { IHostService } from '../../host/browser/host.js';
import { adaptManagedSettings, appendManagedSettingsClientIdentity, IManagedSettingsResponse, parseManagedSettingsCompatibilityError } from './managedSettings.js';

interface IDefaultAccountConfig {
	readonly preferredExtensions: string[];
	readonly authenticationProvider: {
		readonly default: {
			readonly id: string;
			readonly name: string;
		};
		readonly enterprise: {
			readonly id: string;
			readonly name: string;
		};
		readonly enterpriseProviderConfig: string;
		readonly enterpriseProviderUriSetting: string;
		readonly scopes: string[][];
	};
	readonly tokenEntitlementUrl: string;
	readonly entitlementUrl: string;
	readonly mcpRegistryDataUrl: string;
	readonly managedSettingsUrl: string;
}

export const DEFAULT_ACCOUNT_SIGN_IN_COMMAND = 'workbench.actions.accounts.signIn';

export const enum DefaultAccountStatus {
	Uninitialized = 'uninitialized',
	Unavailable = 'unavailable',
	Available = 'available',
}

export const CONTEXT_DEFAULT_ACCOUNT_STATE = new RawContextKey<string>('defaultAccountStatus', DefaultAccountStatus.Uninitialized);
const CACHED_POLICY_DATA_KEY = 'defaultAccount.cachedPolicyData';
const ACCOUNT_DATA_POLL_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
const MANAGED_SETTINGS_REQUEST_TIMEOUT_MS = 5000;

interface ITokenEntitlementsResponse {
	token: string;
}

interface IMcpRegistryProvider {
	readonly url: string;
	readonly registry_access: 'allow_all' | 'registry_only';
	readonly owner?: {
		readonly login: string;
		readonly id: number;
		readonly type: string;
		readonly parent_login: string | null;
		readonly priority: number;
	};
}

interface IMcpRegistryResponse {
	readonly mcp_registries: ReadonlyArray<IMcpRegistryProvider>;
}

function toDefaultAccountConfig(defaultChatAgent: IDefaultChatAgent): IDefaultAccountConfig {
	consoleObservableLogger.debug(`>>> Entering toDefaultAccountConfig(defaultChatAgent=${defaultChatAgent})`);
	consoleObservableLogger.debug(`<<< Exiting toDefaultAccountConfig(defaultChatAgent=${defaultChatAgent})`);
	return {
		preferredExtensions: [
			defaultChatAgent.chatExtensionId,
			defaultChatAgent.extensionId,
		],
		authenticationProvider: {
			default: {
				id: defaultChatAgent.provider.default.id,
				name: defaultChatAgent.provider.default.name,
			},
			enterprise: {
				id: defaultChatAgent.provider.enterprise.id,
				name: defaultChatAgent.provider.enterprise.name,
			},
			enterpriseProviderConfig: `${defaultChatAgent.completionsAdvancedSetting}.authProvider`,
			enterpriseProviderUriSetting: defaultChatAgent.providerUriSetting,
			scopes: defaultChatAgent.providerScopes,
		},
		entitlementUrl: defaultChatAgent.entitlementUrl,
		tokenEntitlementUrl: defaultChatAgent.tokenEntitlementUrl,
		mcpRegistryDataUrl: defaultChatAgent.mcpRegistryDataUrl,
		managedSettingsUrl: defaultChatAgent.managedSettingsUrl,
	};
}

export class DefaultAccountService extends Disposable implements IDefaultAccountService {
	declare _serviceBrand: undefined;

	private defaultAccount: IDefaultAccount | null = null;
	get currentDefaultAccount(): IDefaultAccount | null { return this.defaultAccount; }
	get policyData(): IPolicyData | null { return this.defaultAccountProvider?.policyData ?? null; }
	get copilotTokenInfo(): ICopilotTokenInfo | null { return this.defaultAccountProvider?.copilotTokenInfo ?? null; }

	get managedSettingsFetchStatus(): ManagedSettingsFetchStatus { return this.defaultAccountProvider?.managedSettingsFetchStatus ?? null; }
	get managedSettingsFetchedAt(): number | null { return this.defaultAccountProvider?.managedSettingsFetchedAt ?? null; }
	get managedSettingsRawResponse(): unknown { return this.defaultAccountProvider?.managedSettingsRawResponse ?? null; }
	get managedSettingsCompatibilityError(): IManagedSettingsCompatibilityError | null { return this.defaultAccountProvider?.managedSettingsCompatibilityError ?? null; }

	private readonly initBarrier = new Barrier();

	private readonly _onDidChangeDefaultAccount = this._register(new Emitter<IDefaultAccount | null>());
	readonly onDidChangeDefaultAccount = this._onDidChangeDefaultAccount.event;

	private readonly _onDidChangePolicyData = this._register(new Emitter<IPolicyData | null>());
	readonly onDidChangePolicyData = this._onDidChangePolicyData.event;

	private readonly _onDidChangeCopilotTokenInfo = this._register(new Emitter<ICopilotTokenInfo | null>());
	readonly onDidChangeCopilotTokenInfo = this._onDidChangeCopilotTokenInfo.event;

	private readonly _onDidChangeManagedSettingsCompatibilityError = this._register(new Emitter<IManagedSettingsCompatibilityError | null>());
	readonly onDidChangeManagedSettingsCompatibilityError = this._onDidChangeManagedSettingsCompatibilityError.event;

	private readonly defaultAccountConfig: IDefaultAccountConfig;
	private defaultAccountProvider: IDefaultAccountProvider | null = null;

	constructor(
		@IProductService productService: IProductService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(productService=${productService})`);
		this.defaultAccountConfig = toDefaultAccountConfig(productService.defaultChatAgent);
		consoleObservableLogger.debug(`constructor(defaultAccountConfig=${defaultAccountConfig},configurationService=${configurationService},authenticationService=${authenticationService},authenticationExtensionsService=${authenticationExtensionsService},telemetryService=${telemetryService},extensionService=${extensionService},requestService=${requestService},logService=${logService},environmentService=${environmentService},productService=${productService},contextKeyService=${contextKeyService},storageService=${storageService},hostService=${hostService},commandService=${commandService}): this._managedSettingsCompatibilityError → ${this._managedSettingsCompatibilityError}`);
	}

	async getDefaultAccount(): Promise<IDefaultAccount | null> {
		consoleObservableLogger.debug('>>> Entering getDefaultAccount()');
		await this.initBarrier.wait();
		consoleObservableLogger.debug('<<< Exiting getDefaultAccount()');
		return this.defaultAccount;
	}

	getDefaultAccountAuthenticationProvider(): IDefaultAccountAuthenticationProvider {
		if (this.defaultAccountProvider) {
			consoleObservableLogger.debug('>>> Entering getDefaultAccountAuthenticationProvider()');
		consoleObservableLogger.debug('<<< Exiting getDefaultAccountAuthenticationProvider()');
			return this.defaultAccountProvider.getDefaultAccountAuthenticationProvider();
		}
		return {
			...this.defaultAccountConfig.authenticationProvider.default,
			enterprise: false
		};
	}

	setDefaultAccountProvider(provider: IDefaultAccountProvider): void {
		if (this.defaultAccountProvider) {
			consoleObservableLogger.debug(`>>> Entering setDefaultAccountProvider(provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting setDefaultAccountProvider(provider=${provider})`);
			throw new Error('Default account provider is already set');
		}

		this.defaultAccountProvider = provider;
		this._register(provider.onDidChangeManagedSettingsCompatibilityError(error => this._onDidChangeManagedSettingsCompatibilityError.fire(error)));
		consoleObservableLogger.debug(`setDefaultAccountProvider(provider=${provider}): this.defaultAccountProvider → ${this.defaultAccountProvider}`);
		if (this.defaultAccountProvider.policyData) {
			this._onDidChangePolicyData.fire(this.defaultAccountProvider.policyData);
		}
		if (this.defaultAccountProvider.managedSettingsCompatibilityError) {
			this._onDidChangeManagedSettingsCompatibilityError.fire(this.defaultAccountProvider.managedSettingsCompatibilityError);
		}
		const startTime: number = Date.now();
		provider.refresh().then(account => {
			this.defaultAccount = account;
		}).finally(() => {
			this.initBarrier.open();
			consoleObservableLogger.debug(`setDefaultAccountProvider(provider=${provider}): this.defaultAccount → ${this.defaultAccount}`);
			this._register(provider.onDidChangeDefaultAccount(account => this.setDefaultAccount(account)));
			this._register(provider.onDidChangePolicyData(policyData => this._onDidChangePolicyData.fire(policyData)));
			this._register(provider.onDidChangeCopilotTokenInfo(tokenInfo => this._onDidChangeCopilotTokenInfo.fire(tokenInfo)));
		});
	}

	async refresh(options?: { forceRefresh?: boolean }): Promise<IDefaultAccount | null> {
		consoleObservableLogger.debug(`>>> Entering refresh(options=${options})`);
		await this.initBarrier.wait();

		const account = await this.defaultAccountProvider?.refresh(options);
		consoleObservableLogger.debug(`refresh(options=${options}): account → ${account}`);
		this.setDefaultAccount(account ?? null);
		consoleObservableLogger.debug(`<<< Exiting refresh(options=${options})`);
		return this.defaultAccount;
	}

	async signIn(options?: { additionalScopes?: readonly string[];[key: string]: unknown }): Promise<IDefaultAccount | null> {
		consoleObservableLogger.debug(`>>> Entering signIn(options=${options})`);
		await this.initBarrier.wait();
		consoleObservableLogger.debug(`<<< Exiting signIn(options=${options})`);
		return this.defaultAccountProvider?.signIn(options) ?? null;
	}

	async signOut(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering signOut()');
		await this.initBarrier.wait();
		await this.defaultAccountProvider?.signOut();
		consoleObservableLogger.debug('<<< Exiting signOut()');
	}

	resolveGitHubUrl(path: string): string {
		if (this.defaultAccountProvider) {
			consoleObservableLogger.debug(`>>> Entering resolveGitHubUrl(path=${path})`);
		consoleObservableLogger.debug(`<<< Exiting resolveGitHubUrl(path=${path})`);
			return this.defaultAccountProvider.resolveGitHubUrl(path);
		}

		return `https://github.com/${path}`;
	}

	private setDefaultAccount(account: IDefaultAccount | null): void {
		if (equals(this.defaultAccount, account)) {
			consoleObservableLogger.debug(`>>> Entering setDefaultAccount(account=${account})`);
			return;
		}
		this.defaultAccount = account;
		this._onDidChangeDefaultAccount.fire(this.defaultAccount);
		consoleObservableLogger.debug(`setDefaultAccount(account=${account}): this._defaultAccount → ${this._defaultAccount}`);
	}
}

interface IAccountPolicyData {
	readonly accountId: string;
	readonly policyData: IPolicyData;
	readonly entitlementsFetchedAt?: number;
	readonly tokenEntitlementsFetchedAt?: number;
	readonly mcpRegistryDataFetchedAt?: number;
	readonly managedSettingsFetchedAt?: number;
	readonly managedSettingsCompatibilityError?: IManagedSettingsCompatibilityError;
}

interface ICachedAccountData {
	readonly accountPolicyData: IAccountPolicyData;
	readonly copilotTokenInfo?: ICopilotTokenInfo;
}

interface IDefaultAccountData {
	accountId: string;
	defaultAccount: IDefaultAccount;
	policyData: IAccountPolicyData | null;
	copilotTokenInfo: ICopilotTokenInfo | null;
}

type ManagedSettingsRequestResult =
	| { readonly kind: 'success'; readonly data: Partial<IPolicyData> }
	| { readonly kind: 'noSettings' }
	| { readonly kind: 'updateRequired'; readonly error: IManagedSettingsCompatibilityError }
	| { readonly kind: 'unavailable' };

type DefaultAccountStatusTelemetry = {
	status: string;
	initial: boolean;
};

type DefaultAccountStatusTelemetryClassification = {
	owner: 'sandy081';
	comment: 'Log default account availability status';
	status: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'Indicates whether default account is available or not.' };
	initial: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'Indicates whether this is the initial status report.' };
};

type ManagedSettingsFetchTelemetry = {
	outcome: string;
	rateLimitBackoffActive: boolean;
};

type ManagedSettingsFetchTelemetryClassification = {
	owner: 'joshspicer';
	comment: 'Outcome of a fetch against the enterprise managed_settings endpoint. Used to detect endpoint regressions and abnormal failure rates in the wild.';
	outcome: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'High-level outcome: a numeric HTTP status (`status:NNN`), or one of `ok` / `no-response` / `parse-error`.' };
	rateLimitBackoffActive: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; isMeasurement: true; comment: 'True when the request was short-circuited because a prior rate-limit Retry-After window was still active.' };
};

export class DefaultAccountProvider extends Disposable implements IDefaultAccountProvider {

	private _defaultAccount: IDefaultAccountData | null = null;
	get defaultAccount(): IDefaultAccount | null { return this._defaultAccount?.defaultAccount ?? null; }

	private _policyData: IAccountPolicyData | null = null;
	get policyData(): IPolicyData | null { return this._policyData?.policyData ?? null; }

	private _copilotTokenInfo: ICopilotTokenInfo | null = null;
	get copilotTokenInfo(): ICopilotTokenInfo | null { return this._copilotTokenInfo; }

	private _managedSettingsFetchStatus: ManagedSettingsFetchStatus = null;
	get managedSettingsFetchStatus(): ManagedSettingsFetchStatus { return this._managedSettingsFetchStatus; }
	get managedSettingsFetchedAt(): number | null { return this._policyData?.managedSettingsFetchedAt ?? null; }

	private _managedSettingsRawResponse: unknown = null;
	get managedSettingsRawResponse(): unknown { return this._managedSettingsRawResponse; }

	private _managedSettingsCompatibilityError: IManagedSettingsCompatibilityError | null = null;
	get managedSettingsCompatibilityError(): IManagedSettingsCompatibilityError | null { return this._managedSettingsCompatibilityError; }

	private readonly _onDidChangeDefaultAccount = this._register(new Emitter<IDefaultAccount | null>());
	readonly onDidChangeDefaultAccount = this._onDidChangeDefaultAccount.event;

	private readonly _onDidChangePolicyData = this._register(new Emitter<IPolicyData | null>());
	readonly onDidChangePolicyData = this._onDidChangePolicyData.event;

	private readonly _onDidChangeCopilotTokenInfo = this._register(new Emitter<ICopilotTokenInfo | null>());
	readonly onDidChangeCopilotTokenInfo = this._onDidChangeCopilotTokenInfo.event;

	private readonly _onDidChangeManagedSettingsCompatibilityError = this._register(new Emitter<IManagedSettingsCompatibilityError | null>());
	readonly onDidChangeManagedSettingsCompatibilityError = this._onDidChangeManagedSettingsCompatibilityError.event;

	private readonly accountStatusContext: IContextKey<string>;
	private initialized = false;
	private readonly initPromise: Promise<void>;
	private readonly updateThrottler = this._register(new ThrottledDelayer(100));
	private readonly accountDataPollScheduler = this._register(new RunOnceScheduler(() => this.refetchDefaultAccount(), ACCOUNT_DATA_POLL_INTERVAL_MS));
	private readonly managedSettingsFetchAttemptedAccounts = new Set<string>();

	constructor(
		private readonly defaultAccountConfig: IDefaultAccountConfig,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IAuthenticationService private readonly authenticationService: IAuthenticationService,
		@IAuthenticationExtensionsService private readonly authenticationExtensionsService: IAuthenticationExtensionsService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IRequestService private readonly requestService: IRequestService,
		@ILogService private readonly logService: ILogService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IProductService private readonly productService: IProductService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IStorageService private readonly storageService: IStorageService,
		@IHostService private readonly hostService: IHostService,
		@ICommandService private readonly commandService: ICommandService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(defaultAccountConfig=${defaultAccountConfig},configurationService=${configurationService},authenticationService=${authenticationService},authenticationExtensionsService=${authenticationExtensionsService},telemetryService=${telemetryService},extensionService=${extensionService},requestService=${requestService},logService=${logService},environmentService=${environmentService},productService=${productService},contextKeyService=${contextKeyService},storageService=${storageService},hostService=${hostService},commandService=${commandService})`);
		this.accountStatusContext = CONTEXT_DEFAULT_ACCOUNT_STATE.bindTo(contextKeyService);
		const cachedAccountData = this.getCachedAccountData();
		this._policyData = cachedAccountData?.accountPolicyData ?? null;
		consoleObservableLogger.debug(`constructor(defaultAccountConfig=${defaultAccountConfig},configurationService=${configurationService},authenticationService=${authenticationService},authenticationExtensionsService=${authenticationExtensionsService},telemetryService=${telemetryService},extensionService=${extensionService},requestService=${requestService},logService=${logService},environmentService=${environmentService},productService=${productService},contextKeyService=${contextKeyService},storageService=${storageService},hostService=${hostService},commandService=${commandService}): cachedAccountData → ${cachedAccountData}`);
		this._copilotTokenInfo = cachedAccountData?.copilotTokenInfo ?? null;
		this._managedSettingsCompatibilityError = cachedAccountData?.accountPolicyData.managedSettingsCompatibilityError ?? null;
		consoleObservableLogger.debug(`constructor(defaultAccountConfig=${defaultAccountConfig},configurationService=${configurationService},authenticationService=${authenticationService},authenticationExtensionsService=${authenticationExtensionsService},telemetryService=${telemetryService},extensionService=${extensionService},requestService=${requestService},logService=${logService},environmentService=${environmentService},productService=${productService},contextKeyService=${contextKeyService},storageService=${storageService},hostService=${hostService},commandService=${commandService}): this._policyData → ${this._policyData}`);
		this.initPromise = this.init()
			.finally(() => {
				this.telemetryService.publicLog2<DefaultAccountStatusTelemetry, DefaultAccountStatusTelemetryClassification>('defaultaccount:status', { status: this.defaultAccount ? 'available' : 'unavailable', initial: true });
				consoleObservableLogger.debug(`constructor(defaultAccountConfig=${defaultAccountConfig},configurationService=${configurationService},authenticationService=${authenticationService},authenticationExtensionsService=${authenticationExtensionsService},telemetryService=${telemetryService},extensionService=${extensionService},requestService=${requestService},logService=${logService},environmentService=${environmentService},productService=${productService},contextKeyService=${contextKeyService},storageService=${storageService},hostService=${hostService},commandService=${commandService}): this._copilotTokenInfo → ${this._copilotTokenInfo}`);
				this.initialized = true;
			});
			consoleObservableLogger.debug(`<<< Exiting constructor(defaultAccountConfig=${defaultAccountConfig},configurationService=${configurationService},authenticationService=${authenticationService},authenticationExtensionsService=${authenticationExtensionsService},telemetryService=${telemetryService},extensionService=${extensionService},requestService=${requestService},logService=${logService},environmentService=${environmentService},productService=${productService},contextKeyService=${contextKeyService},storageService=${storageService},hostService=${hostService},commandService=${commandService})`);
	}

	private getCachedAccountData(): ICachedAccountData | null {
		const cached = this.storageService.get(CACHED_POLICY_DATA_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`getCachedAccountData(): cached → ${cached}`);
		consoleObservableLogger.debug('>>> Entering getCachedAccountData()'); const _start = Date.now();
		if (cached) {
			try {
				const parsed = JSON.parse(cached);
				consoleObservableLogger.debug(`getCachedAccountData(): parsed → ${parsed}`);

				// TODO: Remove old format migration after August 2026.
				// Previously, the cache stored a flat IAccountPolicyData shape
				// (e.g. { accountId, policyData, ... }). We now wrap it inside
				// ICachedAccountData ({ accountPolicyData, copilotTokenInfo }).
				// This branch migrates the old flat format to the new shape and
				// re-stores it so subsequent reads use the new format directly.
				const { accountId, policyData, tokenEntitlementsFetchedAt, mcpRegistryDataFetchedAt, copilotTokenInfo } = parsed;
				if (accountId && policyData) {
					this.logService.debug('[DefaultAccount] Initializing with cached policy data (migrating old format)');
					const result: ICachedAccountData = { accountPolicyData: { accountId, policyData, tokenEntitlementsFetchedAt, mcpRegistryDataFetchedAt }, copilotTokenInfo };
					this.storageService.store(CACHED_POLICY_DATA_KEY, JSON.stringify(result), StorageScope.APPLICATION, StorageTarget.MACHINE);
					return result;
				}

				// New format
				const { accountPolicyData, copilotTokenInfo: wrappedCopilotTokenInfo } = parsed;
				if (accountPolicyData?.accountId && accountPolicyData?.policyData) {
					this.logService.debug('[DefaultAccount] Initializing with cached policy data');
					return { accountPolicyData, copilotTokenInfo: wrappedCopilotTokenInfo };
				}
			} catch (error) {
				this.logService.error('[DefaultAccount] Failed to parse cached policy data', getErrorMessage(error));
			}
		}
		consoleObservableLogger.info(`getCachedAccountData(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug('<<< Exiting getCachedAccountData()');
		return null;
	}

	private async init(): Promise<void> {
		// Skip initialization for classic web-no-remote (vscode.dev editor), but
		// still initialize for the agents web workbench (vscode.dev/agents) where
		// account state drives the title bar and the welcome walkthrough.
		if (isWeb && !this.environmentService.remoteAuthority && !this.environmentService.isSessionsWindow) {
			consoleObservableLogger.debug('>>> Entering init()');
			this.logService.debug('[DefaultAccount] Running in web without remote, skipping initialization');
			consoleObservableLogger.debug('<<< Exiting init()');
			return;
		}

		// Wait until the default account authentication provider is available instead of
		// waiting for all installed extensions to be registered. In desktop remote
		// connections extensions are only registered after the connection is established,
		// so waiting for `whenInstalledExtensionsRegistered` can deadlock initialization.
		await this.whenDefaultAccountAuthenticationProviderAvailable();

		this.logService.debug('[DefaultAccount] Starting initialization');
		await this.doUpdateDefaultAccount();
		this.logService.debug('[DefaultAccount] Initialization complete');

		this._register(this.onDidChangeDefaultAccount(account => {
			this.telemetryService.publicLog2<DefaultAccountStatusTelemetry, DefaultAccountStatusTelemetryClassification>('defaultaccount:status', { status: account ? 'available' : 'unavailable', initial: false });
		}));

		this._register(this.authenticationService.onDidChangeSessions(e => {
			const defaultAccountProvider = this.getDefaultAccountAuthenticationProvider();
			if (e.providerId !== defaultAccountProvider.id) {
				return;
			}
			if (this.defaultAccount && e.event.removed?.some(session => session.id === this.defaultAccount?.sessionId)) {
				this.setDefaultAccount(null);
			} else {
				this.logService.debug('[DefaultAccount] Sessions changed for default account provider, updating default account');
				this.updateDefaultAccount();
			}
		}));

		this._register(this.authenticationExtensionsService.onDidChangeAccountPreference(async e => {
			const defaultAccountProvider = this.getDefaultAccountAuthenticationProvider();
			if (e.providerId !== defaultAccountProvider.id) {
				return;
			}
			this.logService.debug('[DefaultAccount] Account preference changed for default account provider, updating default account');
			this.updateDefaultAccount();
		}));

		this._register(this.authenticationService.onDidRegisterAuthenticationProvider(e => {
			const defaultAccountProvider = this.getDefaultAccountAuthenticationProvider();
			if (e.id !== defaultAccountProvider.id) {
				return;
			}
			this.logService.debug('[DefaultAccount] Default account provider registered, updating default account');
			this.updateDefaultAccount();
		}));

		this._register(this.authenticationService.onDidUnregisterAuthenticationProvider(e => {
			const defaultAccountProvider = this.getDefaultAccountAuthenticationProvider();
			consoleObservableLogger.debug(`init(): defaultAccountProvider → ${defaultAccountProvider}`);
			if (e.id !== defaultAccountProvider.id) {
				return;
			}
			this.logService.debug('[DefaultAccount] Default account provider unregistered, updating default account');
			this.updateDefaultAccount();
		}));

		this._register(this.hostService.onDidChangeFocus(focused => {
			if (focused) {
				this.refetchDefaultAccount();
			}
		}));
	}

	private async whenDefaultAccountAuthenticationProviderAvailable(): Promise<void> {
		const provider = this.getDefaultAccountAuthenticationProvider();
		consoleObservableLogger.debug(`whenDefaultAccountAuthenticationProviderAvailable(): provider → ${provider}`);

		this.logService.debug('[DefaultAccount] Waiting for default account authentication provider to be available.');
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`whenDefaultAccountAuthenticationProviderAvailable(): disposables → ${disposables}`);
		try {
			await new Promise<void>(resolve => {
				consoleObservableLogger.debug('>>> Entering whenDefaultAccountAuthenticationProviderAvailable()');
				// Check if the provider is available.
				// If available, resolve immediately. Otherwise, wait for it to be declared or registered.
				if (this.isAccountProviderAvailable(provider)) {
					this.logService.debug('[DefaultAccount] Default account authentication provider is now available.');
					resolve();
					return;
				}

				// Resolve as soon as the default account authentication provider is declared or
				// registered, but wait no longer than installed extensions being registered.
				disposables.add(Event.any(this.authenticationService.onDidChangeDeclaredProviders, this.authenticationService.onDidRegisterAuthenticationProvider)(() => {
					if (this.isAccountProviderAvailable(provider)) {
						this.logService.debug('[DefaultAccount] Default account authentication provider is now available.');
						resolve();
					}
				}));

				// Explicitly activate the provider's extension so that the authentication
				// provider gets registered. In desktop remote connections extensions are only
				// registered after the connection is established, so without this the provider
				// would never become available.
				if (this.environmentService.remoteAuthority) {
					void this.authenticationService.getSessions(provider.id, undefined, {}, true);
				}

				this.extensionService.whenInstalledExtensionsRegistered().then(() => {
					disposables.dispose();
					this.logService.debug('[DefaultAccount] Installed extensions registered.');
					resolve();
				}, error => {
					this.logService.error('[DefaultAccount] Error while waiting for installed extensions to be registered', getErrorMessage(error));
					resolve();
				consoleObservableLogger.debug('<<< Exiting whenDefaultAccountAuthenticationProviderAvailable()');
				});
			});
		} finally {
			disposables.dispose();
		}
	}

	async refresh(options?: { forceRefresh?: boolean }): Promise<IDefaultAccount | null> {
		if (!this.initialized) {
			await this.initPromise;
			return this.defaultAccount;
		}

		this.logService.debug('[DefaultAccount] Refreshing default account');

		await this.updateDefaultAccount(options);
		return this.defaultAccount;
	}

	private async refetchDefaultAccount(): Promise<void> {
		if (this.accountDataPollScheduler.isScheduled()) {
			consoleObservableLogger.debug('>>> Entering refetchDefaultAccount()');
			consoleObservableLogger.debug('<<< Exiting refetchDefaultAccount()');
			this.accountDataPollScheduler.cancel();
		}
		if (!this.hostService.hasFocus || !this._defaultAccount) {
			this.scheduleAccountDataPoll();
			this.logService.debug('[DefaultAccount] Skipping refetching default account. Host is not focused or default account is not set');
			return;
		}
		this.logService.debug('[DefaultAccount] Refetching default account');
		await this.updateDefaultAccount();
	}

	private async updateDefaultAccount(options?: { forceRefresh?: boolean }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateDefaultAccount(options=${options})`);
		await this.updateThrottler.trigger(() => this.doUpdateDefaultAccount(options));
		consoleObservableLogger.debug(`<<< Exiting updateDefaultAccount(options=${options})`);
	}

	private async doUpdateDefaultAccount(options?: { forceRefresh?: boolean }): Promise<void> {
		try {
			const defaultAccount = await this.fetchDefaultAccount(options);
			consoleObservableLogger.debug(`doUpdateDefaultAccount(options=${options}): defaultAccount → ${defaultAccount}`);
			this.setDefaultAccount(defaultAccount);
			this.scheduleAccountDataPoll();
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering doUpdateDefaultAccount(options=${options})`);
			this.logService.error('[DefaultAccount] Error while updating default account', getErrorMessage(error));
			consoleObservableLogger.debug(`<<< Exiting doUpdateDefaultAccount(options=${options})`);
		}
	}

	private async fetchDefaultAccount(options?: { forceRefresh?: boolean }): Promise<IDefaultAccountData | null> {
		const defaultAccountProvider = this.getDefaultAccountAuthenticationProvider();
		consoleObservableLogger.debug(`fetchDefaultAccount(options=${options}): defaultAccountProvider → ${defaultAccountProvider}`);
		this.logService.debug('[DefaultAccount] Default account provider ID:', defaultAccountProvider.id);

		if (!this.isAccountProviderAvailable(defaultAccountProvider)) {
			consoleObservableLogger.debug(`>>> Entering fetchDefaultAccount(options=${options})`);
			this.logService.info(`[DefaultAccount] Authentication provider is not available.`, defaultAccountProvider);
			consoleObservableLogger.debug(`<<< Exiting fetchDefaultAccount(options=${options})`);
			return null;
		}

		return await this.getDefaultAccountForAuthenticationProvider(defaultAccountProvider, options);
	}

	private isAccountProviderAvailable(accountProvider: IDefaultAccountAuthenticationProvider): boolean {
		consoleObservableLogger.debug(`>>> Entering isAccountProviderAvailable(accountProvider=${accountProvider})`);
		consoleObservableLogger.debug(`<<< Exiting isAccountProviderAvailable(accountProvider=${accountProvider})`);
		return this.authenticationService.declaredProviders.some(p => p.id === accountProvider.id)
			|| this.authenticationService.isAuthenticationProviderRegistered(accountProvider.id);
	}

	private setDefaultAccount(account: IDefaultAccountData | null): void {
		if (equals(this._defaultAccount, account)) {
			return;
		}

		this.logService.trace('[DefaultAccount] Updating default account:', account);
		if (account) {
			this._defaultAccount = account;
			this.setCopilotTokenInfo(account.copilotTokenInfo);
			this.setPolicyData(account.policyData);
			this.setManagedSettingsCompatibilityError(account.policyData?.managedSettingsCompatibilityError ?? null);
			this._onDidChangeDefaultAccount.fire(this._defaultAccount.defaultAccount);
			this.accountStatusContext.set(DefaultAccountStatus.Available);
			this.logService.debug('[DefaultAccount] Account status set to Available');
		} else {
			this._defaultAccount = null;
			this.setPolicyData(null);
			this.setManagedSettingsCompatibilityError(null);
			this.setCopilotTokenInfo(null);
			this._onDidChangeDefaultAccount.fire(null);
			this.accountDataPollScheduler.cancel();
			this.accountStatusContext.set(DefaultAccountStatus.Unavailable);
			this.logService.debug('[DefaultAccount] Account status set to Unavailable');
		}
	}

	private setPolicyData(accountPolicyData: IAccountPolicyData | null): void {
		if (equals(this._policyData, accountPolicyData)) {
			consoleObservableLogger.debug(`>>> Entering setPolicyData(accountPolicyData=${accountPolicyData})`);
			consoleObservableLogger.debug(`<<< Exiting setPolicyData(accountPolicyData=${accountPolicyData})`);
			return;
		}
		this._policyData = accountPolicyData;
		this.cachePolicyData(accountPolicyData);
		consoleObservableLogger.debug(`setPolicyData(accountPolicyData=${accountPolicyData}): this._policyData → ${this._policyData}`);
		this._onDidChangePolicyData.fire(this._policyData?.policyData ?? null);
	}

	private setManagedSettingsCompatibilityError(error: IManagedSettingsCompatibilityError | null): void {
		if (equals(this._managedSettingsCompatibilityError, error)) {
			consoleObservableLogger.debug(`>>> Entering setManagedSettingsCompatibilityError(error=${error})`);
			return;
		}
		this._managedSettingsCompatibilityError = error;
		this._onDidChangeManagedSettingsCompatibilityError.fire(error);
	}

	private setCopilotTokenInfo(copilotTokenInfo: ICopilotTokenInfo | null): void {
		if (equals(this._copilotTokenInfo, copilotTokenInfo)) {
			return;
		}
		this._copilotTokenInfo = copilotTokenInfo;
		this._onDidChangeCopilotTokenInfo.fire(this._copilotTokenInfo);
	}

	private cachePolicyData(accountPolicyData: IAccountPolicyData | null): void {
		if (accountPolicyData) {
			consoleObservableLogger.debug(`>>> Entering cachePolicyData(accountPolicyData=${accountPolicyData})`);
			this.logService.debug('[DefaultAccount] Caching policy data for account:', accountPolicyData.accountId);
			const cachedAccountData: ICachedAccountData = {
				accountPolicyData,
				copilotTokenInfo: this._copilotTokenInfo ?? undefined,
			};
			consoleObservableLogger.debug(`<<< Exiting cachePolicyData(accountPolicyData=${accountPolicyData})`);
			this.storageService.store(CACHED_POLICY_DATA_KEY, JSON.stringify(cachedAccountData), StorageScope.APPLICATION, StorageTarget.MACHINE);
		} else {
			this.logService.debug('[DefaultAccount] Removing cached policy data');
			this.storageService.remove(CACHED_POLICY_DATA_KEY, StorageScope.APPLICATION);
		}
	}

	private scheduleAccountDataPoll(): void {
		if (!this._defaultAccount) {
			consoleObservableLogger.debug('>>> Entering scheduleAccountDataPoll()');
			consoleObservableLogger.debug('<<< Exiting scheduleAccountDataPoll()');
			return;
		}
		this.accountDataPollScheduler.schedule(ACCOUNT_DATA_POLL_INTERVAL_MS);
	}

	private extractFromToken(token: string): Map<string, string> {
		const result = new Map<string, string>();
		const firstPart = token?.split(':')[0];
		const fields = firstPart?.split(';');
		for (const field of fields) {
			const [key, value] = field.split('=');
			result.set(key, value);
		}
		this.logService.debug(`[DefaultAccount] extractFromToken: ${JSON.stringify(Object.fromEntries(result))}`);
		return result;
	}

	private async getDefaultAccountForAuthenticationProvider(authenticationProvider: IDefaultAccountAuthenticationProvider, options?: { forceRefresh?: boolean }): Promise<IDefaultAccountData | null> {
		try {
			this.logService.debug('[DefaultAccount] Getting Default Account from authenticated sessions for provider:', authenticationProvider.id);
			const sessions = await this.findMatchingProviderSession(authenticationProvider.id, this.defaultAccountConfig.authenticationProvider.scopes);
			consoleObservableLogger.debug(`getDefaultAccountForAuthenticationProvider(authenticationProvider=${authenticationProvider},options=${options}): sessions → ${sessions}`);

			if (!sessions?.length) {
				consoleObservableLogger.debug(`>>> Entering getDefaultAccountForAuthenticationProvider(authenticationProvider=${authenticationProvider},options=${options})`);
				this.logService.debug('[DefaultAccount] No matching session found for provider:', authenticationProvider.id);
				consoleObservableLogger.debug(`<<< Exiting getDefaultAccountForAuthenticationProvider(authenticationProvider=${authenticationProvider},options=${options})`);
				return null;
			}
			return this.getDefaultAccountFromAuthenticatedSessions(authenticationProvider, sessions, options);
		} catch (error) {
			this.logService.error('[DefaultAccount] Failed to get default account for provider:', authenticationProvider.id, getErrorMessage(error));
			return null;
		}
	}

	private async getDefaultAccountFromAuthenticatedSessions(authenticationProvider: IDefaultAccountAuthenticationProvider, sessions: AuthenticationSession[], options?: { forceRefresh?: boolean }): Promise<IDefaultAccountData | null> {
		try {
			const accountId = sessions[0].account.id;
			consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): accountId → ${accountId}`);
			const accountPolicyData = this._policyData?.accountId === accountId ? this._policyData : undefined;

			const entitlementsResult = await this.getEntitlements(sessions, accountPolicyData, options);
			consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): entitlementsResult → ${entitlementsResult}`);
			const entitlementsData = entitlementsResult?.data;
			const entitlementsFetchedAt = entitlementsResult?.fetchedAt;
			const [tokenEntitlementsResult, managedSettingsResult] = entitlementsData?.chat_enabled
				? await Promise.all([
					this.getTokenEntitlements(sessions, accountPolicyData, options),
					this.getManagedSettings(sessions, accountPolicyData, options),
				])
				: [undefined, undefined];

			const tokenEntitlementsFetchedAt: number | undefined = tokenEntitlementsResult?.fetchedAt;
			const managedSettingsFetchedAt: number | undefined = managedSettingsResult?.fetchedAt;
			const managedSettingsCompatibilityError = managedSettingsResult
				? managedSettingsResult.compatibilityError
				: this._managedSettingsCompatibilityError;
			let mcpRegistryDataFetchedAt: number | undefined;
			let policyData: Mutable<IPolicyData> | undefined = accountPolicyData?.policyData ? { ...accountPolicyData.policyData } : undefined;
			if (entitlementsData) {
				consoleObservableLogger.debug(`>>> Entering getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options})`);
				policyData = policyData ?? {};
				consoleObservableLogger.debug(`<<< Exiting getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options})`);
				policyData.cloud_session_storage_enabled = entitlementsData.cloud_session_storage_enabled;
			}
			if (tokenEntitlementsResult?.data) {
				consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): policyData.cloud_session_storage_enabled → ${policyData.cloud_session_storage_enabled}`);
				const tokenEntitlementsData = tokenEntitlementsResult.data;
				policyData = policyData ?? {};
				policyData.chat_agent_enabled = tokenEntitlementsData.policyData.chat_agent_enabled;
				policyData.chat_preview_features_enabled = tokenEntitlementsData.policyData.chat_preview_features_enabled;
				consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): policyData.chat_agent_enabled → ${policyData.chat_agent_enabled}`);
				consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): policyData.chat_preview_features_enabled → ${policyData.chat_preview_features_enabled}`);
				consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): policyData.mcp → ${policyData.mcp}`);
				policyData.mcp = tokenEntitlementsData.policyData.mcp;
				if (policyData.mcp) {
					const mcpRegistryResult = await this.getMcpRegistryProvider(sessions, accountPolicyData, options);
					consoleObservableLogger.debug(`getDefaultAccountFromAuthenticatedSessions(authenticationProvider=${authenticationProvider},sessions=${sessions},options=${options}): mcpRegistryResult → ${mcpRegistryResult}`);
					mcpRegistryDataFetchedAt = mcpRegistryResult?.fetchedAt;
					policyData.mcpRegistryUrl = mcpRegistryResult?.data?.url;
					policyData.mcpAccess = mcpRegistryResult?.data?.registry_access;
				} else {
					policyData.mcpRegistryUrl = undefined;
					policyData.mcpAccess = undefined;
				}
			}
			if (managedSettingsResult?.data) {
				policyData = { ...(policyData ?? {}), ...managedSettingsResult.data };
			}

			const defaultAccount: IDefaultAccount = {
				authenticationProvider,
				accountName: sessions[0].account.label,
				sessionId: sessions[0].id,
				enterprise: authenticationProvider.enterprise || sessions[0].account.label.includes('_'),
				entitlementsData,
			};
			this.logService.debug('[DefaultAccount] Successfully created default account for provider:', authenticationProvider.id);
			const accountPolicyResult: IAccountPolicyData | null = policyData || entitlementsFetchedAt
				? {
					accountId,
					policyData: policyData ?? {},
					entitlementsFetchedAt,
					tokenEntitlementsFetchedAt,
					mcpRegistryDataFetchedAt,
					managedSettingsFetchedAt,
					managedSettingsCompatibilityError: managedSettingsCompatibilityError ?? undefined,
				}
				: null;
			return {
				defaultAccount,
				accountId,
				policyData: accountPolicyResult,
				copilotTokenInfo: tokenEntitlementsResult?.data?.copilotTokenInfo ?? null,
			};
		} catch (error) {
			this.logService.error('[DefaultAccount] Failed to create default account for provider:', authenticationProvider.id, getErrorMessage(error));
			return null;
		}
	}

	private async findMatchingProviderSession(authProviderId: string, allScopes: string[][]): Promise<AuthenticationSession[] | undefined> {
		const sessions = await this.getSessions(authProviderId);
		consoleObservableLogger.debug(`findMatchingProviderSession(authProviderId=${authProviderId},allScopes=${allScopes}): sessions → ${sessions}`);
		const matchingSessions = [];
		for (const session of sessions) {
			consoleObservableLogger.debug(`>>> Entering findMatchingProviderSession(authProviderId=${authProviderId},allScopes=${allScopes})`);
			this.logService.debug('[DefaultAccount] Checking session with scopes', session.scopes);
			for (const scopes of allScopes) {
				if (this.scopesMatch(session.scopes, scopes)) {
					matchingSessions.push(session);
				}
			consoleObservableLogger.debug(`<<< Exiting findMatchingProviderSession(authProviderId=${authProviderId},allScopes=${allScopes})`);
			}
		}
		return matchingSessions.length > 0 ? matchingSessions : undefined;
	}

	private async getSessions(authProviderId: string): Promise<readonly AuthenticationSession[]> {
		for (let attempt = 1; attempt <= 3; attempt++) {
			consoleObservableLogger.debug(`>>> Entering getSessions(authProviderId=${authProviderId})`);
			try {
				let preferredAccount: AuthenticationSessionAccount | undefined;
				let preferredAccountName: string | undefined;
				for (const preferredExtension of this.defaultAccountConfig.preferredExtensions) {
					preferredAccountName = this.authenticationExtensionsService.getAccountPreference(preferredExtension, authProviderId);
					if (preferredAccountName) {
						break;
					}
				}
				for (const account of await this.authenticationService.getAccounts(authProviderId)) {
					if (account.label === preferredAccountName) {
						preferredAccount = account;
						break;
					}
				}

				return await this.authenticationService.getSessions(authProviderId, undefined, { account: preferredAccount }, true);
			} catch (error) {
				this.logService.warn(`[DefaultAccount] Attempt ${attempt} to get sessions failed:`, getErrorMessage(error));
				if (attempt === 3) {
					throw error;
				}
				await timeout(500);
			consoleObservableLogger.debug(`<<< Exiting getSessions(authProviderId=${authProviderId})`);
			}
		}
		throw new Error('Unable to get sessions after multiple attempts');
	}

	private scopesMatch(scopes: ReadonlyArray<string>, expectedScopes: string[]): boolean {
		consoleObservableLogger.debug(`>>> Entering scopesMatch(scopes=${scopes},expectedScopes=${expectedScopes})`);
		consoleObservableLogger.debug(`<<< Exiting scopesMatch(scopes=${scopes},expectedScopes=${expectedScopes})`);
		return expectedScopes.every(scope => scopes.includes(scope));
	}

	private async getTokenEntitlements(sessions: AuthenticationSession[], accountPolicyData: IAccountPolicyData | undefined, options?: { forceRefresh?: boolean }): Promise<{ data: { policyData: Partial<IPolicyData>; copilotTokenInfo: ICopilotTokenInfo } | undefined; fetchedAt: number }> {
		if (!options?.forceRefresh && accountPolicyData?.tokenEntitlementsFetchedAt && !this.isDataStale(accountPolicyData.tokenEntitlementsFetchedAt)) {
			consoleObservableLogger.debug(`>>> Entering getTokenEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`);
			this.logService.debug('[DefaultAccount] Using last fetched token entitlements data');
			consoleObservableLogger.debug(`<<< Exiting getTokenEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`);
			return { data: { policyData: accountPolicyData.policyData, copilotTokenInfo: this._copilotTokenInfo ?? {} }, fetchedAt: accountPolicyData.tokenEntitlementsFetchedAt };
		}
		const data = await this.requestTokenEntitlements(sessions);
		consoleObservableLogger.debug(`getTokenEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): data → ${data}`);
		return { data, fetchedAt: Date.now() };
	}

	private async requestTokenEntitlements(sessions: AuthenticationSession[]): Promise<{ policyData: Partial<IPolicyData>; copilotTokenInfo: ICopilotTokenInfo } | undefined> {
		const tokenEntitlementsUrl = this.getTokenEntitlementUrl();
		if (!tokenEntitlementsUrl) {
			consoleObservableLogger.debug(`>>> Entering requestTokenEntitlements(sessions=${sessions})`); const _start = Date.now();
			this.logService.debug('[DefaultAccount] No token entitlements URL found');
			consoleObservableLogger.debug(`<<< Exiting requestTokenEntitlements(sessions=${sessions})`);
			return undefined;
		}

		this.logService.debug('[DefaultAccount] Fetching token entitlements from:', tokenEntitlementsUrl);
		const response = await this.request(tokenEntitlementsUrl, 'GET', undefined, sessions, CancellationToken.None, 'defaultAccount.tokenEntitlements');
		consoleObservableLogger.debug(`requestTokenEntitlements(sessions=${sessions}): response → ${response}`);
		if (!response) {
			return undefined;
		}

		if (response.res.statusCode && response.res.statusCode !== 200) {
			this.logService.trace(`[DefaultAccount] unexpected status code ${response.res.statusCode} while fetching token entitlements`);
			return undefined;
		}

		try {
			const chatData = await asJson<ITokenEntitlementsResponse>(response);
			consoleObservableLogger.debug(`requestTokenEntitlements(sessions=${sessions}): chatData → ${chatData}`);
			if (chatData) {
				const tokenMap = this.extractFromToken(chatData.token);
				return {
					policyData: {
						// Editor preview features are disabled if the flag is present and set to 0
						chat_preview_features_enabled: tokenMap.get('editor_preview_features') !== '0',
						chat_agent_enabled: tokenMap.get('agent_mode') !== '0',
						// MCP is only enabled if the flag is explicitly present and set to 1
						mcp: tokenMap.get('mcp') === '1',
					},
					copilotTokenInfo: {
						sn: tokenMap.get('sn'),
						fcv1: tokenMap.get('fcv1'),
					},
				};
			}
			this.logService.error('Failed to fetch token entitlements', 'No data returned');
		} catch (error) {
			this.logService.error('Failed to fetch token entitlements', getErrorMessage(error));
		}

		consoleObservableLogger.info(`requestTokenEntitlements(sessions=${sessions}): API call took ${Date.now() - _start} ms`);
		return undefined;
	}

	private async getEntitlements(sessions: AuthenticationSession[], accountPolicyData: IAccountPolicyData | undefined, options?: { forceRefresh?: boolean }): Promise<{ data: IEntitlementsData | undefined | null; fetchedAt: number | undefined }> {
		const accountId = sessions[0].account.id;
		consoleObservableLogger.debug(`getEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): accountId → ${accountId}`);
		const existingData = this._defaultAccount?.accountId === accountId ? this._defaultAccount?.defaultAccount.entitlementsData : undefined;
		if (!options?.forceRefresh && existingData && accountPolicyData?.entitlementsFetchedAt && !this.isDataStale(accountPolicyData.entitlementsFetchedAt)) {
			consoleObservableLogger.debug(`>>> Entering getEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`); const _start = Date.now();
			this.logService.debug('[DefaultAccount] Using last fetched entitlements data');
			return { data: existingData, fetchedAt: accountPolicyData.entitlementsFetchedAt };
		}

		const entitlementUrl = this.getEntitlementUrl();
		consoleObservableLogger.debug(`getEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): entitlementUrl → ${entitlementUrl}`);
		if (!entitlementUrl) {
			this.logService.debug('[DefaultAccount] No chat entitlements URL found');
			return { data: undefined, fetchedAt: undefined };
		}

		this.logService.debug('[DefaultAccount] Fetching entitlements from:', entitlementUrl);
		const response = await this.request(entitlementUrl, 'GET', undefined, sessions, CancellationToken.None, 'defaultAccount.entitlements');
		consoleObservableLogger.debug(`getEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): response → ${response}`);
		if (!response) {
			return { data: undefined, fetchedAt: Date.now() };
		}

		if (response.res.statusCode && response.res.statusCode !== 200) {
			this.logService.trace(`[DefaultAccount] unexpected status code ${response.res.statusCode} while fetching entitlements`);
			const data = (
				response.res.statusCode === 401 || 	// oauth token being unavailable (expired/revoked)
				response.res.statusCode === 404		// missing scopes/permissions, service pretends the endpoint doesn't exist
			) ? null : undefined;
			return { data, fetchedAt: Date.now() };
		}

		try {
			const data = await asJson<IEntitlementsData>(response);
			consoleObservableLogger.debug(`getEntitlements(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): data → ${data}`);
			if (data) {
				return { data, fetchedAt: Date.now() };
			}
			this.logService.error('[DefaultAccount] Failed to fetch entitlements', 'No data returned');
		} catch (error) {
			this.logService.error('[DefaultAccount] Failed to fetch entitlements', getErrorMessage(error));
		}
		consoleObservableLogger.info(`getEntitlements(sessions=${sessions}, accountPolicyData=${accountPolicyData}, options=${options}): API call took ${Date.now() - _start} ms`);
		return { data: undefined, fetchedAt: Date.now() };
	}

	private async getMcpRegistryProvider(sessions: AuthenticationSession[], accountPolicyData: IAccountPolicyData | undefined, options?: { forceRefresh?: boolean }): Promise<{ data: IMcpRegistryProvider | null; fetchedAt: number } | undefined> {
		if (!options?.forceRefresh && accountPolicyData?.mcpRegistryDataFetchedAt && !this.isDataStale(accountPolicyData.mcpRegistryDataFetchedAt)) {
			consoleObservableLogger.debug(`>>> Entering getMcpRegistryProvider(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`);
			this.logService.debug('[DefaultAccount] Using last fetched MCP registry data');
			const data = accountPolicyData.policyData.mcpRegistryUrl && accountPolicyData.policyData.mcpAccess ? { url: accountPolicyData.policyData.mcpRegistryUrl, registry_access: accountPolicyData.policyData.mcpAccess } : null;
			consoleObservableLogger.debug(`<<< Exiting getMcpRegistryProvider(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`);
			return { data, fetchedAt: accountPolicyData.mcpRegistryDataFetchedAt };
		}
		const data = await this.requestMcpRegistryProvider(sessions);
		consoleObservableLogger.debug(`getMcpRegistryProvider(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): data → ${data}`);
		return !isUndefined(data) ? { data, fetchedAt: Date.now() } : undefined;
	}

	private async requestMcpRegistryProvider(sessions: AuthenticationSession[]): Promise<IMcpRegistryProvider | null | undefined> {
		const mcpRegistryDataUrl = this.getMcpRegistryDataUrl();
		consoleObservableLogger.debug(`requestMcpRegistryProvider(sessions=${sessions}): mcpRegistryDataUrl → ${mcpRegistryDataUrl}`);
		if (!mcpRegistryDataUrl) {
			consoleObservableLogger.debug(`>>> Entering requestMcpRegistryProvider(sessions=${sessions})`); const _start = Date.now();
			this.logService.debug('[DefaultAccount] No MCP registry data URL found');
			consoleObservableLogger.debug(`<<< Exiting requestMcpRegistryProvider(sessions=${sessions})`);
			return null;
		}

		this.logService.debug('[DefaultAccount] Fetching MCP registry data from:', mcpRegistryDataUrl);
		const response = await this.request(mcpRegistryDataUrl, 'GET', undefined, sessions, CancellationToken.None, 'defaultAccount.mcpRegistryProvider');
		consoleObservableLogger.debug(`requestMcpRegistryProvider(sessions=${sessions}): response → ${response}`);
		if (!response) {
			return undefined;
		}

		if (!isSuccess(response)) {
			if (isClientError(response)) {
				this.logService.debug(`[DefaultAccount] Received ${response.res.statusCode} for MCP registry data, treating as no registry available.`);
				return null;
			}
			this.logService.debug(`[DefaultAccount] unexpected status code ${response.res.statusCode} while fetching MCP registry data`);
			return undefined;
		}

		try {
			const data = await asJson<IMcpRegistryResponse>(response);
			consoleObservableLogger.debug(`requestMcpRegistryProvider(sessions=${sessions}): data → ${data}`);
			if (data) {
				this.logService.debug('Fetched MCP registry providers', data.mcp_registries);
				return data.mcp_registries[0] ?? null;
			}
			this.logService.debug('No MCP registry providers content found in response');
			return null;
		} catch (error) {
			consoleObservableLogger.info(`requestMcpRegistryProvider(sessions=${sessions}): API call took ${Date.now() - _start} ms`);
			this.logService.error('Failed to fetch MCP registry providers', getErrorMessage(error));
			return undefined;
		}
	}

	private async getManagedSettings(sessions: AuthenticationSession[], accountPolicyData: IAccountPolicyData | undefined, options?: { forceRefresh?: boolean }): Promise<{ data: Partial<IPolicyData> | undefined; fetchedAt: number | undefined; compatibilityError: IManagedSettingsCompatibilityError | null }> {
		const accountId = sessions[0].account.id;
		consoleObservableLogger.debug(`getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): accountId → ${accountId}`);
		const cachedManagedSettings = accountPolicyData?.managedSettingsFetchedAt !== undefined && !this.isDataStale(accountPolicyData.managedSettingsFetchedAt)
			? {
				data: {
					managedSettings: accountPolicyData.policyData.managedSettings,
				},
				fetchedAt: accountPolicyData.managedSettingsFetchedAt,
			}
			: undefined;
		const hasFetchedThisProcess = this.managedSettingsFetchAttemptedAccounts.has(accountId);
		consoleObservableLogger.debug(`getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): cachedManagedSettings → ${cachedManagedSettings}`);
		consoleObservableLogger.debug(`getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): hasFetchedThisProcess → ${hasFetchedThisProcess}`);
		if (!options?.forceRefresh && cachedManagedSettings && hasFetchedThisProcess) {
			consoleObservableLogger.debug(`>>> Entering getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`);
			this.logService.debug('[DefaultAccount] Using last fetched managed settings data');
			consoleObservableLogger.debug(`<<< Exiting getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options})`);
			return { ...cachedManagedSettings, compatibilityError: this._managedSettingsCompatibilityError };
		}

		this.managedSettingsFetchAttemptedAccounts.add(accountId);
		const result = await this.requestManagedSettings(sessions);
		const fetchedAt = Date.now();
		switch (result.kind) {
			case 'success':
				return { data: result.data, fetchedAt, compatibilityError: null };
			case 'noSettings':
				consoleObservableLogger.debug(`getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): result → ${result}`);
				return { data: { managedSettings: undefined }, fetchedAt, compatibilityError: null };
			case 'updateRequired':
				consoleObservableLogger.debug(`getManagedSettings(sessions=${sessions},accountPolicyData=${accountPolicyData},options=${options}): fetchedAt → ${fetchedAt}`);
				return { data: { managedSettings: undefined }, fetchedAt, compatibilityError: result.error };
			case 'unavailable': {
				// A failed fetch must not extend the life of the cached response: carry the cache's timestamp for expiry
				const retained = this._managedSettingsCompatibilityError ? undefined : cachedManagedSettings;
				return {
					data: { managedSettings: retained?.data.managedSettings },
					fetchedAt: retained?.fetchedAt,
					compatibilityError: this._managedSettingsCompatibilityError,
				};
			}
		}
	}

	private async requestManagedSettings(sessions: AuthenticationSession[]): Promise<ManagedSettingsRequestResult> {
		const managedSettingsUrl = this.getManagedSettingsUrl();
		consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): managedSettingsUrl → ${managedSettingsUrl}`);
		if (!managedSettingsUrl) {
			consoleObservableLogger.debug(`>>> Entering requestManagedSettings(sessions=${sessions})`); const _start = Date.now();
			this.logService.debug('[DefaultAccount] No managed settings URL configured; skipping enterprise policy fetch');
			consoleObservableLogger.debug(`<<< Exiting requestManagedSettings(sessions=${sessions})`);
			this._managedSettingsFetchStatus = 'no-url';
		consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): this._managedSettingsFetchStatus → ${this._managedSettingsFetchStatus}`);
			return { kind: 'unavailable' };
		}

		const requestUrl = appendManagedSettingsClientIdentity(managedSettingsUrl, this.productService);
		consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): requestUrl → ${requestUrl}`);
		this.logService.debug('[DefaultAccount] Fetching managed settings from:', requestUrl);
		const rateLimitBackoffActive = Date.now() < this._rateLimitBackoffUntil;
		consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): rateLimitBackoffActive → ${rateLimitBackoffActive}`);
		const response = await this.request(requestUrl, 'GET', undefined, sessions, CancellationToken.None, 'defaultAccount.managedSettings', MANAGED_SETTINGS_REQUEST_TIMEOUT_MS);
		consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): response → ${response}`);
		if (!response) {
			this.logService.debug('[DefaultAccount] Managed settings fetch returned no response (network error, all sessions rejected, or active rate-limit backoff); falling back to local-only policy');
			this.reportManagedSettingsOutcome('no-response', rateLimitBackoffActive);
			return { kind: 'unavailable' };
		}

		const status = response.res.statusCode ?? 0;
		consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): status → ${status}`);
		if (status === 404) {
			this.reportManagedSettingsOutcome(status, rateLimitBackoffActive);
			return { kind: 'noSettings' };
		}
		if (status === 466) {
			const error = await this.readManagedSettingsCompatibilityError(response);
			consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): error → ${error}`);
			this.setManagedSettingsCompatibilityError(error);
			this.reportManagedSettingsOutcome(status, rateLimitBackoffActive);
			return { kind: 'updateRequired', error };
		}

		if (!isSuccess(response)) {
			this.logService.warn(`[DefaultAccount] Managed settings fetch returned non-success status ${status}; falling back to local-only policy`);
			this.reportManagedSettingsOutcome(status, rateLimitBackoffActive);
			return { kind: 'unavailable' };
		}

		try {
			const data = await asJson<IManagedSettingsResponse>(response);
			consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): data → ${data}`);
			this.logService.trace('[DefaultAccount] Managed settings raw response:', JSON.stringify(data ?? null));
			this._managedSettingsRawResponse = data ?? null;
			const adapted = adaptManagedSettings(data ?? {}, msg => this.logService.warn(msg));
			consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): this._managedSettingsRawResponse → ${this._managedSettingsRawResponse}`);
			// An empty response (`{}`) is a successful "no policy file present" signal.
			const managedSettingsCount = adapted.managedSettings ? Object.keys(adapted.managedSettings).length : 0;
			consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): adapted → ${adapted}`);
			if (managedSettingsCount === 0) {
				consoleObservableLogger.debug(`requestManagedSettings(sessions=${sessions}): managedSettingsCount → ${managedSettingsCount}`);
				this.logService.debug('[DefaultAccount] Managed settings fetched (empty response — no enterprise policy file present)');
			} else {
				this.logService.info('[DefaultAccount] Managed settings applied');
				this.logService.trace('[DefaultAccount] Managed settings payload:', JSON.stringify(adapted));
			}
			this.reportManagedSettingsOutcome('ok', rateLimitBackoffActive);
			return { kind: 'success', data: adapted };
		} catch (error) {
			this.logService.error('[DefaultAccount] Failed to parse managed settings response', getErrorMessage(error));
			this.reportManagedSettingsOutcome('parse-error', rateLimitBackoffActive);
			consoleObservableLogger.info(`requestManagedSettings(sessions=${sessions}): API call took ${Date.now() - _start} ms`);
			return { kind: 'unavailable' };
		}
	}

	private async readManagedSettingsCompatibilityError(response: IRequestContext): Promise<IManagedSettingsCompatibilityError> {
		try {
			const text = await asText(response);
			consoleObservableLogger.debug(`readManagedSettingsCompatibilityError(response=${response}): text → ${text}`);
			const body: unknown = text ? JSON.parse(text) : undefined;
			const parsed = parseManagedSettingsCompatibilityError(body);
			consoleObservableLogger.debug(`readManagedSettingsCompatibilityError(response=${response}): parsed → ${parsed}`);
			if (parsed) {
				consoleObservableLogger.debug(`>>> Entering readManagedSettingsCompatibilityError(response=${response})`);
				consoleObservableLogger.debug(`<<< Exiting readManagedSettingsCompatibilityError(response=${response})`);
				return parsed;
			}
			this.logService.error('[DefaultAccount] Managed settings compatibility response did not contain the expected error code');
		} catch (error) {
			this.logService.error('[DefaultAccount] Failed to parse managed settings compatibility response', getErrorMessage(error));
		}
		return { errorCode: MANAGED_SETTINGS_UPDATE_REQUIRED_ERROR_CODE };
	}

	private reportManagedSettingsOutcome(status: Exclude<ManagedSettingsFetchStatus, null | 'no-url'>, rateLimitBackoffActive: boolean): void {
		consoleObservableLogger.debug(`>>> Entering reportManagedSettingsOutcome(status=${status},rateLimitBackoffActive=${rateLimitBackoffActive})`);
		this._managedSettingsFetchStatus = status;
		this.telemetryService.publicLog2<ManagedSettingsFetchTelemetry, ManagedSettingsFetchTelemetryClassification>('defaultaccount:managedSettings:fetch', {
			outcome: typeof status === 'number' ? `status:${status}` : status,
			rateLimitBackoffActive,
		});
		consoleObservableLogger.debug(`reportManagedSettingsOutcome(status=${status},rateLimitBackoffActive=${rateLimitBackoffActive}): this._managedSettingsFetchStatus → ${this._managedSettingsFetchStatus}`);
	}

	/**
	 * Detects a rate-limited GitHub response. Mirrors the public-API check in
	 * `githubRepoFetcher.ts`:
	 * - Canonical `429 Too Many Requests`.
	 * - Primary quota exhaustion: `403` with `X-RateLimit-Remaining: 0`.
	 * - Secondary throttling: GitHub omits `X-RateLimit-Remaining` but sets
	 *   `Retry-After` (on a non-2xx response). We treat any non-success status
	 *   that carries `Retry-After` as a back-off signal.
	 */
	private isRateLimited(response: IRequestContext): boolean {
		const status = response.res.statusCode;
		consoleObservableLogger.debug(`isRateLimited(response=${response}): status → ${status}`);
		if (status === 429) {
			consoleObservableLogger.debug(`>>> Entering isRateLimited(response=${response})`);
			consoleObservableLogger.debug(`<<< Exiting isRateLimited(response=${response})`);
			return true;
		}
		if (status === 403 && readHeader(response.res.headers, 'x-ratelimit-remaining') === '0') {
			return true;
		}
		// Secondary rate limit: the server explicitly asks the client to wait,
		// regardless of which non-2xx code it returned with.
		if (!isSuccess(response) && readHeader(response.res.headers, 'retry-after') !== undefined) {
			return true;
		}
		return false;
	}

	private _rateLimitBackoffUntil = 0;

	private async request(url: string, type: 'GET', body: undefined, sessions: AuthenticationSession[], token: CancellationToken, callSite: string, requestTimeoutMs?: number): Promise<IRequestContext | undefined>;
	private async request(url: string, type: 'POST', body: object, sessions: AuthenticationSession[], token: CancellationToken, callSite: string, requestTimeoutMs?: number): Promise<IRequestContext | undefined>;
	private async request(url: string, type: 'GET' | 'POST', body: object | undefined, sessions: AuthenticationSession[], token: CancellationToken, callSite: string, requestTimeoutMs?: number): Promise<IRequestContext | undefined> {
		// Rate-limit backoff: when any prior `/copilot_internal/*` request was
		// throttled (429 or 403 + `X-RateLimit-Remaining: 0`), every subsequent
		// request is short-circuited until the parsed `Retry-After` elapses.
		// All endpoints called from here share the same host and bearer token,
		// so backing off the bucket as a whole avoids piling on a server that
		// has already asked us to slow down. See `githubRepoFetcher.ts` for the
		// public-API analogue.
		if (Date.now() < this._rateLimitBackoffUntil) {
			const remainingSec = Math.ceil((this._rateLimitBackoffUntil - Date.now()) / 1000);
			this.logService.debug(`[DefaultAccount] Skipping request to ${url} — rate-limit backoff active for ${remainingSec}s more`);
			return undefined;
		}

		let lastResponse: IRequestContext | undefined;

		for (const session of sessions) {
			if (token.isCancellationRequested) {
				return lastResponse;
			}

			try {
				const response = await this.requestService.request({
					type,
					url,
					data: type === 'POST' ? JSON.stringify(body) : undefined,
					disableCache: true,
					timeout: requestTimeoutMs,
					headers: {
						'Authorization': `Bearer ${session.accessToken}`
					},
					callSite
				}, token);

				const status = response.res.statusCode;
				if (this.isRateLimited(response)) {
					const retryAfterSec = retryAfterFromHeaders(response.res.headers) ?? 60;
					this._rateLimitBackoffUntil = Date.now() + retryAfterSec * 1000;
					this.logService.warn(`[DefaultAccount] Rate limited by ${url} (status ${status}); backing off for ${retryAfterSec}s`);
					consoleObservableLogger.debug(`request(url=${url},type=${type},body=${body},sessions=${sessions},token=<redacted>,callSite=${callSite},requestTimeoutMs=${requestTimeoutMs}): retryAfterSec → ${retryAfterSec}`);
					return response;
				}
				if (status === 401 || status === 404) {
					this.logService.debug(`[DefaultAccount] Received ${status} for URL ${url} with session ${session.id}, likely due to expired/revoked token or insufficient permissions.`, 'Trying next session if available.');
					lastResponse = response;
					continue; // try next session
				}

				return response;
			} catch (error) {
				if (!token.isCancellationRequested) {
					this.logService.error(`[DefaultAccount] request: error ${error}`, url);
				}
			}
		}

		if (!lastResponse) {
			this.logService.trace('[DefaultAccount]: No response received for request', url);
			return undefined;
		}

		return lastResponse;
	}

	private isDataStale(fetchedAt: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isDataStale(fetchedAt=${fetchedAt})`);
		consoleObservableLogger.debug(`<<< Exiting isDataStale(fetchedAt=${fetchedAt})`);
		return (Date.now() - fetchedAt) >= ACCOUNT_DATA_POLL_INTERVAL_MS;
	}

	private getEntitlementUrl(): string | undefined {
		if (this.getDefaultAccountAuthenticationProvider().enterprise) {
			consoleObservableLogger.debug('>>> Entering getEntitlementUrl()');
			try {
				const enterpriseUrl = this.getEnterpriseUrl();
				consoleObservableLogger.debug(`getEntitlementUrl(): enterpriseUrl → ${enterpriseUrl}`);
				if (!enterpriseUrl) {
					return undefined;
				}
				return `${enterpriseUrl.protocol}//api.${enterpriseUrl.hostname}${enterpriseUrl.port ? ':' + enterpriseUrl.port : ''}/copilot_internal/user`;
			} catch (error) {
				this.logService.error(error);
			consoleObservableLogger.debug('<<< Exiting getEntitlementUrl()');
			}
		}

		return this.defaultAccountConfig.entitlementUrl;
	}

	private getTokenEntitlementUrl(): string | undefined {
		if (this.getDefaultAccountAuthenticationProvider().enterprise) {
			consoleObservableLogger.debug('>>> Entering getTokenEntitlementUrl()');
			try {
				const enterpriseUrl = this.getEnterpriseUrl();
				consoleObservableLogger.debug(`getTokenEntitlementUrl(): enterpriseUrl → ${enterpriseUrl}`);
				if (!enterpriseUrl) {
					return undefined;
				}
				return `${enterpriseUrl.protocol}//api.${enterpriseUrl.hostname}${enterpriseUrl.port ? ':' + enterpriseUrl.port : ''}/copilot_internal/v2/token`;
			} catch (error) {
				this.logService.error(error);
			consoleObservableLogger.debug('<<< Exiting getTokenEntitlementUrl()');
			}
		}

		return this.defaultAccountConfig.tokenEntitlementUrl;
	}

	private getMcpRegistryDataUrl(): string | undefined {
		if (this.getDefaultAccountAuthenticationProvider().enterprise) {
			consoleObservableLogger.debug('>>> Entering getMcpRegistryDataUrl()');
			try {
				const enterpriseUrl = this.getEnterpriseUrl();
				consoleObservableLogger.debug(`getMcpRegistryDataUrl(): enterpriseUrl → ${enterpriseUrl}`);
				if (!enterpriseUrl) {
					return undefined;
				}
				return `${enterpriseUrl.protocol}//api.${enterpriseUrl.hostname}${enterpriseUrl.port ? ':' + enterpriseUrl.port : ''}/copilot/mcp_registry`;
			} catch (error) {
				this.logService.error(error);
			consoleObservableLogger.debug('<<< Exiting getMcpRegistryDataUrl()');
			}
		}

		return this.defaultAccountConfig.mcpRegistryDataUrl;
	}

	private getManagedSettingsUrl(): string | undefined {
		if (this.getDefaultAccountAuthenticationProvider().enterprise) {
			consoleObservableLogger.debug('>>> Entering getManagedSettingsUrl()');
			try {
				const enterpriseUrl = this.getEnterpriseUrl();
				consoleObservableLogger.debug(`getManagedSettingsUrl(): enterpriseUrl → ${enterpriseUrl}`);
				if (!enterpriseUrl) {
					return undefined;
				}
				return `${enterpriseUrl.protocol}//api.${enterpriseUrl.hostname}${enterpriseUrl.port ? ':' + enterpriseUrl.port : ''}/copilot_internal/managed_settings`;
			} catch (error) {
				this.logService.error(error);
			consoleObservableLogger.debug('<<< Exiting getManagedSettingsUrl()');
			}
		}

		return this.defaultAccountConfig.managedSettingsUrl;
	}

	getDefaultAccountAuthenticationProvider(): IDefaultAccountAuthenticationProvider {
		if (this.configurationService.getValue<string | undefined>(this.defaultAccountConfig.authenticationProvider.enterpriseProviderConfig) === this.defaultAccountConfig.authenticationProvider.enterprise.id) {
			return {
				...this.defaultAccountConfig.authenticationProvider.enterprise,
				enterprise: true
			};
		}
		return {
			...this.defaultAccountConfig.authenticationProvider.default,
			enterprise: false
		};
	}

	resolveGitHubUrl(path: string): string {
		if (this.getDefaultAccountAuthenticationProvider().enterprise) {
			try {
				const enterpriseUrl = this.getEnterpriseUrl();
				if (enterpriseUrl) {
					return `${enterpriseUrl.protocol}//${enterpriseUrl.host}/${path}`;
				}
			} catch {
				// fall through to default
			}
		}

		return `https://github.com/${path}`;
	}

	private getEnterpriseUrl(): URL | undefined {
		const value = this.configurationService.getValue(this.defaultAccountConfig.authenticationProvider.enterpriseProviderUriSetting);
		consoleObservableLogger.debug(`getEnterpriseUrl(): value → ${value}`);
		consoleObservableLogger.debug('>>> Entering getEnterpriseUrl()');
		if (!isString(value)) {
		consoleObservableLogger.debug('<<< Exiting getEnterpriseUrl()');
			return undefined;
		}
		return new URL(value);
	}

	async signIn(options?: { additionalScopes?: readonly string[];[key: string]: unknown }): Promise<IDefaultAccount | null> {
		const authProvider = this.getDefaultAccountAuthenticationProvider();
		if (!authProvider) {
			throw new Error('No default account provider configured');
		}
		const { additionalScopes, ...sessionOptions } = options ?? {};
		const defaultAccountScopes = this.defaultAccountConfig.authenticationProvider.scopes[0];
		const scopes = additionalScopes ? distinct([...defaultAccountScopes, ...additionalScopes]) : defaultAccountScopes;
		const session = await this.authenticationService.createSession(authProvider.id, scopes, sessionOptions);
		for (const preferredExtension of this.defaultAccountConfig.preferredExtensions) {
			this.authenticationExtensionsService.updateAccountPreference(preferredExtension, authProvider.id, session.account);
		}
		await this.updateDefaultAccount();
		return this.defaultAccount;
	}

	async signOut(): Promise<void> {
		if (!this.defaultAccount) {
			return;
		}
		await this.commandService.executeCommand('_signOutOfAccount', { providerId: this.defaultAccount.authenticationProvider.id, accountLabel: this.defaultAccount.accountName });
	}

}

class DefaultAccountProviderContribution extends Disposable implements IWorkbenchContribution {

	static ID = 'workbench.contributions.defaultAccountProvider';

	constructor(
		@IProductService productService: IProductService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IDefaultAccountService defaultAccountService: IDefaultAccountService,
	) {
		super();
		const defaultAccountProvider = this._register(instantiationService.createInstance(DefaultAccountProvider, toDefaultAccountConfig(productService.defaultChatAgent)));
		defaultAccountService.setDefaultAccountProvider(defaultAccountProvider);
	}
}

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: DEFAULT_ACCOUNT_SIGN_IN_COMMAND,
			title: localize2('signIn', 'Sign In'),
		});
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
		const defaultAccountService = accessor.get(IDefaultAccountService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): defaultAccountService → ${defaultAccountService}`);
		await defaultAccountService.signIn();
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
	}
});

registerWorkbenchContribution2(DefaultAccountProviderContribution.ID, DefaultAccountProviderContribution, WorkbenchPhase.BlockStartup);
