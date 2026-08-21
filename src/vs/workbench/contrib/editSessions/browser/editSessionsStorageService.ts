consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IEnvironmentService } from '../../../../platform/environment/common/environment.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IQuickInputService, IQuickPickItem, IQuickPickSeparator } from '../../../../platform/quickinput/common/quickInput.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { createSyncHeaders, IAuthenticationProvider, IResourceRefHandle } from '../../../../platform/userDataSync/common/userDataSync.js';
import { AuthenticationSession, AuthenticationSessionsChangeEvent, IAuthenticationService } from '../../../services/authentication/common/authentication.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { EDIT_SESSIONS_SIGNED_IN, EditSession, EDIT_SESSION_SYNC_CATEGORY, IEditSessionsStorageService, EDIT_SESSIONS_SIGNED_IN_KEY, IEditSessionsLogService, SyncResource, EDIT_SESSIONS_PENDING_KEY } from '../common/editSessions.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { getCurrentAuthenticationSessionInfo } from '../../../services/authentication/browser/authenticationService.js';
import { isWeb } from '../../../../base/common/platform.js';
import { IUserDataSyncMachinesService, UserDataSyncMachinesService } from '../../../../platform/userDataSync/common/userDataSyncMachines.js';
import { Emitter } from '../../../../base/common/event.js';
import { CancellationError } from '../../../../base/common/errors.js';
import { EditSessionsStoreClient } from '../common/editSessionsStorageClient.js';
import { ISecretStorageService } from '../../../../platform/secrets/common/secrets.js';

type ExistingSession = IQuickPickItem & { session: AuthenticationSession & { providerId: string } };
type AuthenticationProviderOption = IQuickPickItem & { provider: IAuthenticationProvider };

export class EditSessionsWorkbenchService extends Disposable implements IEditSessionsStorageService {

	declare _serviceBrand: undefined;

	public readonly SIZE_LIMIT = Math.floor(1024 * 1024 * 1.9); // 2 MB

	private serverConfiguration;
	private machineClient: IUserDataSyncMachinesService | undefined;

	private authenticationInfo: { sessionId: string; token: string; providerId: string } | undefined;
	private static CACHED_SESSION_STORAGE_KEY = 'editSessionAccountPreference';

	private initialized = false;
	private readonly signedInContext: IContextKey<boolean>;

	get isSignedIn() {
		consoleObservableLogger.debug('>>> Entering isSignedIn()');
		consoleObservableLogger.debug('<<< Exiting isSignedIn()');
		return this.existingSessionId !== undefined;
	}

	private _didSignIn = this._register(new Emitter<void>());
	get onDidSignIn() {
		consoleObservableLogger.debug('>>> Entering onDidSignIn()');
		consoleObservableLogger.debug('<<< Exiting onDidSignIn()');
		return this._didSignIn.event;
	}

	private _didSignOut = this._register(new Emitter<void>());
	get onDidSignOut() {
		consoleObservableLogger.debug('>>> Entering onDidSignOut()');
		consoleObservableLogger.debug('<<< Exiting onDidSignOut()');
		return this._didSignOut.event;
	}

	private _lastWrittenResources = new Map<SyncResource, { ref: string; content: string }>();
	get lastWrittenResources() {
		consoleObservableLogger.debug('>>> Entering lastWrittenResources()');
		consoleObservableLogger.debug('<<< Exiting lastWrittenResources()');
		return this._lastWrittenResources;
	}

	private _lastReadResources = new Map<SyncResource, { ref: string; content: string }>();
	get lastReadResources() {
		consoleObservableLogger.debug('>>> Entering lastReadResources()');
		consoleObservableLogger.debug('<<< Exiting lastReadResources()');
		return this._lastReadResources;
	}

	storeClient: EditSessionsStoreClient | undefined; // TODO@joyceerhl lifecycle hack

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IStorageService private readonly storageService: IStorageService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IAuthenticationService private readonly authenticationService: IAuthenticationService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IEnvironmentService private readonly environmentService: IEnvironmentService,
		@IEditSessionsLogService private readonly logService: IEditSessionsLogService,
		@IProductService private readonly productService: IProductService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IDialogService private readonly dialogService: IDialogService,
		@ISecretStorageService private readonly secretStorageService: ISecretStorageService
	) {
		super();
		this.serverConfiguration = this.productService['editSessions.store'];
		// If the user signs out of the current session, reset our cached auth state in memory and on disk
		this._register(this.authenticationService.onDidChangeSessions((e) => this.onDidChangeSessions(e.event)));

		// If another window changes the preferred session storage, reset our cached auth state in memory
		this._register(this.storageService.onDidChangeValue(StorageScope.APPLICATION, EditSessionsWorkbenchService.CACHED_SESSION_STORAGE_KEY, this._store)(() => this.onDidChangeStorage()));

		this.registerSignInAction();
		this.registerResetAuthenticationAction();

		this.signedInContext = EDIT_SESSIONS_SIGNED_IN.bindTo(this.contextKeyService);
		this.signedInContext.set(this.existingSessionId !== undefined);
	}

	/**
	 * @param resource: The resource to retrieve content for.
	 * @param content An object representing resource state to be restored.
	 * @returns The ref of the stored state.
	 */
	async write(resource: SyncResource, content: string | EditSession): Promise<string> {
		await this.initialize('write', false);
		if (!this.initialized) {
			consoleObservableLogger.debug(`>>> Entering write(resource=${resource},content=${content})`);
			consoleObservableLogger.debug(`<<< Exiting write(resource=${resource},content=${content})`);
			throw new Error('Please sign in to store your edit session.');
		}

		if (typeof content !== 'string' && content.machine === undefined) {
			content.machine = await this.getOrCreateCurrentMachineId();
		}

		content = typeof content === 'string' ? content : JSON.stringify(content);
		const ref = await this.storeClient!.writeResource(resource, content, null, undefined, createSyncHeaders(generateUuid()));
		consoleObservableLogger.debug(`write(resource=${resource},content=${content}): content → ${content}`);

		this._lastWrittenResources.set(resource, { ref, content });

		return ref;
	}

	/**
	 * @param resource: The resource to retrieve content for.
	 * @param ref: A specific content ref to retrieve content for, if it exists.
	 * If undefined, this method will return the latest saved edit session, if any.
	 *
	 * @returns An object representing the requested or latest state, if any.
	 */
	async read(resource: SyncResource, ref: string | undefined): Promise<{ ref: string; content: string } | undefined> {
		await this.initialize('read', false);
		if (!this.initialized) {
			consoleObservableLogger.debug(`>>> Entering read(resource=${resource},ref=${ref})`);
			consoleObservableLogger.error(`Exception in read(resource=${resource},ref=${ref}): ${(ex as Error).message}`, ex);
			consoleObservableLogger.debug(`<<< Exiting read(resource=${resource},ref=${ref})`);
			throw new Error('Please sign in to apply your latest edit session.');
		}

		let content: string | undefined | null;
		const headers = createSyncHeaders(generateUuid());
		consoleObservableLogger.debug(`read(resource=${resource},ref=${ref}): headers → ${headers}`);
		try {
			if (ref !== undefined) {
				content = await this.storeClient?.resolveResourceContent(resource, ref, undefined, headers);
			} else {
				const result = await this.storeClient?.readResource(resource, null, undefined, headers);
				consoleObservableLogger.debug(`read(resource=${resource},ref=${ref}): result → ${result}`);
				content = result?.content;
				ref = result?.ref;
			}
		} catch (ex) {
			this.logService.error(ex);
		}

		// TODO@joyceerhl Validate session data, check schema version
		if (content !== undefined && content !== null && ref !== undefined) {
			this._lastReadResources.set(resource, { ref, content });
			return { ref, content };
		}
		return undefined;
	}

	async delete(resource: SyncResource, ref: string | null) {
		consoleObservableLogger.debug(`>>> Entering delete(resource=${resource},ref=${ref})`);
		await this.initialize('write', false);
		if (!this.initialized) {
			throw new Error(`Unable to delete edit session with ref ${ref}.`);
		}

		try {
			await this.storeClient?.deleteResource(resource, ref);
		} catch (ex) {
			consoleObservableLogger.error(`Exception in delete(resource=${resource},ref=${ref}): ${(ex as Error).message}`, ex);
			this.logService.error(ex);
			consoleObservableLogger.debug(`<<< Exiting delete(resource=${resource},ref=${ref})`);
		}
	}

	async list(resource: SyncResource): Promise<IResourceRefHandle[]> {
		await this.initialize('read', false);
		if (!this.initialized) {
			consoleObservableLogger.debug(`>>> Entering list(resource=${resource})`);
			consoleObservableLogger.error(`Exception in list(resource=${resource}): ${(ex as Error).message}`, ex);
			consoleObservableLogger.debug(`<<< Exiting list(resource=${resource})`);
			throw new Error(`Unable to list edit sessions.`);
		}

		try {
			return this.storeClient?.getAllResourceRefs(resource) ?? [];
		} catch (ex) {
			this.logService.error(ex);
		}

		return [];
	}

	public async initialize(reason: 'read' | 'write', silent: boolean = false) {
		consoleObservableLogger.debug(`>>> Entering initialize(reason=${reason},silent=${silent})`);
		if (this.initialized) {
			return true;
		}
		this.initialized = await this.doInitialize(reason, silent);
		this.signedInContext.set(this.initialized);
		if (this.initialized) {
			this._didSignIn.fire();
		}
		consoleObservableLogger.debug(`<<< Exiting initialize(reason=${reason},silent=${silent})`);
		return this.initialized;

	}

	/**
	 *
	 * Ensures that the store client is initialized,
	 * meaning that authentication is configured and it
	 * can be used to communicate with the remote storage service
	 */
	private async doInitialize(reason: 'read' | 'write', silent: boolean): Promise<boolean> {
		// Wait for authentication extensions to be registered
		await this.extensionService.whenInstalledExtensionsRegistered();

		if (!this.serverConfiguration?.url) {
			consoleObservableLogger.debug(`>>> Entering doInitialize(reason=${reason},silent=${silent})`);
			consoleObservableLogger.debug(`<<< Exiting doInitialize(reason=${reason},silent=${silent})`);
			throw new Error('Unable to initialize sessions sync as session sync preference is not configured in product.json.');
		}

		if (this.storeClient === undefined) {
			return false;
		}

		this._register(this.storeClient.onTokenFailed(() => {
			this.logService.info('Clearing edit sessions authentication preference because of successive token failures.');
			this.clearAuthenticationPreference();
		}));

		if (this.machineClient === undefined) {
			this.machineClient = new UserDataSyncMachinesService(this.environmentService, this.fileService, this.storageService, this.storeClient, this.logService, this.productService);
		}

		// If we already have an existing auth session in memory, use that
		if (this.authenticationInfo !== undefined) {
			return true;
		}

		const authenticationSession = await this.getAuthenticationSession(reason, silent);
		consoleObservableLogger.debug(`doInitialize(reason=${reason},silent=${silent}): authenticationSession → ${authenticationSession}`);
		if (authenticationSession !== undefined) {
			this.authenticationInfo = authenticationSession;
			this.storeClient.setAuthToken(authenticationSession.token, authenticationSession.providerId);
			consoleObservableLogger.debug(`doInitialize(reason=${reason},silent=${silent}): this.authenticationInfo → ${this.authenticationInfo}`);
		}

		return authenticationSession !== undefined;
	}

	private cachedMachines: Map<string, string> | undefined;

	async getMachineById(machineId: string) {
		consoleObservableLogger.debug(`>>> Entering getMachineById(machineId=${machineId})`);
		await this.initialize('read', false);

		if (!this.cachedMachines) {
			const machines = await this.machineClient!.getMachines();
			consoleObservableLogger.debug(`getMachineById(machineId=${machineId}): machines → ${machines}`);
			this.cachedMachines = machines.reduce((map, machine) => map.set(machine.id, machine.name), new Map<string, string>());
		}

		consoleObservableLogger.debug(`<<< Exiting getMachineById(machineId=${machineId})`);
		return this.cachedMachines.get(machineId);
	}

	private async getOrCreateCurrentMachineId(): Promise<string> {
		const currentMachineId = await this.machineClient!.getMachines().then((machines) => machines.find((m) => m.isCurrent)?.id);
		consoleObservableLogger.debug(`getOrCreateCurrentMachineId(): currentMachineId → ${currentMachineId}`);

		if (currentMachineId === undefined) {
			consoleObservableLogger.debug('>>> Entering getOrCreateCurrentMachineId()');
			consoleObservableLogger.debug('<<< Exiting getOrCreateCurrentMachineId()');
			await this.machineClient!.addCurrentMachine();
			return await this.machineClient!.getMachines().then((machines) => machines.find((m) => m.isCurrent)!.id);
		}

		return currentMachineId;
	}

	private async getAuthenticationSession(reason: 'read' | 'write', silent: boolean) {
		consoleObservableLogger.debug(`>>> Entering getAuthenticationSession(reason=${reason},silent=${silent})`);
		// If the user signed in previously and the session is still available, reuse that without prompting the user again
		if (this.existingSessionId) {
			this.logService.info(`Searching for existing authentication session with ID ${this.existingSessionId}`);
			const existingSession = await this.getExistingSession();
			consoleObservableLogger.debug(`getAuthenticationSession(reason=${reason},silent=${silent}): existingSession → ${existingSession}`);
			if (existingSession) {
				this.logService.info(`Found existing authentication session with ID ${existingSession.session.id}`);
				return { sessionId: existingSession.session.id, token: existingSession.session.idToken ?? existingSession.session.accessToken, providerId: existingSession.session.providerId };
			} else {
				this._didSignOut.fire();
			}
		}

		// If settings sync is already enabled, avoid asking again to authenticate
		if (this.shouldAttemptEditSessionInit()) {
			this.logService.info(`Reusing user data sync enablement`);
			const authenticationSessionInfo = await getCurrentAuthenticationSessionInfo(this.secretStorageService, this.productService);
			consoleObservableLogger.debug(`getAuthenticationSession(reason=${reason},silent=${silent}): authenticationSessionInfo → ${authenticationSessionInfo}`);
			if (authenticationSessionInfo !== undefined) {
				this.logService.info(`Using current authentication session with ID ${authenticationSessionInfo.id}`);
				this.existingSessionId = authenticationSessionInfo.id;
				consoleObservableLogger.debug(`getAuthenticationSession(reason=${reason},silent=${silent}): this.existingSessionId → ${this.existingSessionId}`);
				return { sessionId: authenticationSessionInfo.id, token: authenticationSessionInfo.accessToken, providerId: authenticationSessionInfo.providerId };
			}
		}

		// If we aren't supposed to prompt the user because
		// we're in a silent flow, just return here
		if (silent) {
			return;
		}

		// Ask the user to pick a preferred account
		const authenticationSession = await this.getAccountPreference(reason);
		consoleObservableLogger.debug(`getAuthenticationSession(reason=${reason},silent=${silent}): authenticationSession → ${authenticationSession}`);
		if (authenticationSession !== undefined) {
			this.existingSessionId = authenticationSession.id;
		consoleObservableLogger.debug(`<<< Exiting getAuthenticationSession(reason=${reason},silent=${silent})`);
			return { sessionId: authenticationSession.id, token: authenticationSession.idToken ?? authenticationSession.accessToken, providerId: authenticationSession.providerId };
		}

		return undefined;
	}

	private shouldAttemptEditSessionInit(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldAttemptEditSessionInit()');
		consoleObservableLogger.debug('<<< Exiting shouldAttemptEditSessionInit()');
		return isWeb && this.storageService.isNew(StorageScope.APPLICATION) && this.storageService.isNew(StorageScope.WORKSPACE);
	}

	/**
	 *
	 * Prompts the user to pick an authentication option for storing and getting edit sessions.
	 */
	private async getAccountPreference(reason: 'read' | 'write'): Promise<AuthenticationSession & { providerId: string } | undefined> {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`getAccountPreference(reason=${reason}): disposables → ${disposables}`);
		const quickpick = disposables.add(this.quickInputService.createQuickPick<ExistingSession | AuthenticationProviderOption | IQuickPickItem>({ useSeparators: true }));
		consoleObservableLogger.debug(`getAccountPreference(reason=${reason}): quickpick → ${quickpick}`);
		quickpick.ok = false;
		quickpick.placeholder = reason === 'read' ? localize('choose account read placeholder', "Select an account to restore your working changes from the cloud") : localize('choose account placeholder', "Select an account to store your working changes in the cloud");
		quickpick.ignoreFocusOut = true;
		quickpick.items = await this.createQuickpickItems();
		consoleObservableLogger.debug(`getAccountPreference(reason=${reason}): quickpick.ok → ${quickpick.ok}`);
		consoleObservableLogger.debug(`getAccountPreference(reason=${reason}): quickpick.ignoreFocusOut → ${quickpick.ignoreFocusOut}`);

		return new Promise((resolve, reject) => {
		consoleObservableLogger.debug(`>>> Entering getAccountPreference(reason=${reason})`);
			disposables.add(quickpick.onDidHide((e) => {
				consoleObservableLogger.debug(`<<< Exiting getAccountPreference(reason=${reason})`);
				reject(new CancellationError());
				disposables.dispose();
			}));

			disposables.add(quickpick.onDidAccept(async (e) => {
				const selection = quickpick.selectedItems[0];
				const session = 'provider' in selection ? { ...await this.authenticationService.createSession(selection.provider.id, selection.provider.scopes), providerId: selection.provider.id } : ('session' in selection ? selection.session : undefined);
				resolve(session);
				quickpick.hide();
			}));

			quickpick.show();
		});
	}

	private async createQuickpickItems(): Promise<(ExistingSession | AuthenticationProviderOption | IQuickPickSeparator | IQuickPickItem & { canceledAuthentication: boolean })[]> {
		const options: (ExistingSession | AuthenticationProviderOption | IQuickPickSeparator | IQuickPickItem & { canceledAuthentication: boolean })[] = [];

		options.push({ type: 'separator', label: localize('signed in', "Signed In") });

		const sessions = await this.getAllSessions();
		consoleObservableLogger.debug(`createQuickpickItems(): sessions → ${sessions}`);
		options.push(...sessions);

		options.push({ type: 'separator', label: localize('others', "Others") });

		for (const authenticationProvider of (await this.getAuthenticationProviders())) {
			consoleObservableLogger.debug('>>> Entering createQuickpickItems()');
			const signedInForProvider = sessions.some(account => account.session.providerId === authenticationProvider.id);
			if (!signedInForProvider || this.authenticationService.getProvider(authenticationProvider.id).supportsMultipleAccounts) {
				consoleObservableLogger.debug(`createQuickpickItems(): signedInForProvider → ${signedInForProvider}`);
				const providerName = this.authenticationService.getProvider(authenticationProvider.id).label;
				consoleObservableLogger.debug(`createQuickpickItems(): providerName → ${providerName}`);
				options.push({ label: localize('sign in using account', "Sign in with {0}", providerName), provider: authenticationProvider });
			consoleObservableLogger.debug('<<< Exiting createQuickpickItems()');
			}
		}

		return options;
	}

	/**
	 *
	 * Returns all authentication sessions available from {@link getAuthenticationProviders}.
	 */
	private async getAllSessions() {
		consoleObservableLogger.debug('>>> Entering getAllSessions()');
		const authenticationProviders = await this.getAuthenticationProviders();
		const accounts = new Map<string, ExistingSession>();
		consoleObservableLogger.debug(`getAllSessions(): authenticationProviders → ${authenticationProviders}`);
		consoleObservableLogger.debug(`getAllSessions(): accounts → ${accounts}`);
		let currentSession: ExistingSession | undefined;

		for (const provider of authenticationProviders) {
			const sessions = await this.authenticationService.getSessions(provider.id, provider.scopes);
			consoleObservableLogger.debug(`getAllSessions(): sessions → ${sessions}`);

			for (const session of sessions) {
				const item = {
					label: session.account.label,
					description: this.authenticationService.getProvider(provider.id).label,
					session: { ...session, providerId: provider.id }
				};
				accounts.set(item.session.account.id, item);
				if (this.existingSessionId === session.id) {
					currentSession = item;
				}
			}
		}

		if (currentSession !== undefined) {
			accounts.set(currentSession.session.account.id, currentSession);
		}

		consoleObservableLogger.debug('<<< Exiting getAllSessions()');
		return [...accounts.values()].sort((a, b) => a.label.localeCompare(b.label));
	}

	/**
	 *
	 * Returns all authentication providers which can be used to authenticate
	 * to the remote storage service, based on product.json configuration
	 * and registered authentication providers.
	 */
	private async getAuthenticationProviders() {
		consoleObservableLogger.debug('>>> Entering getAuthenticationProviders()');
		if (!this.serverConfiguration) {
			throw new Error('Unable to get configured authentication providers as session sync preference is not configured in product.json.');
		}

		// Get the list of authentication providers configured in product.json
		const authenticationProviders = this.serverConfiguration.authenticationProviders;
		const configuredAuthenticationProviders = Object.keys(authenticationProviders).reduce<IAuthenticationProvider[]>((result, id) => {
			result.push({ id, scopes: authenticationProviders[id].scopes });
		consoleObservableLogger.debug(`getAuthenticationProviders(): configuredAuthenticationProviders → ${configuredAuthenticationProviders}`);
			return result;
		}, []);

		// Filter out anything that isn't currently available through the authenticationService
		const availableAuthenticationProviders = this.authenticationService.declaredProviders;
		consoleObservableLogger.debug(`getAuthenticationProviders(): availableAuthenticationProviders → ${availableAuthenticationProviders}`);

		consoleObservableLogger.debug('<<< Exiting getAuthenticationProviders()');
		return configuredAuthenticationProviders.filter(({ id }) => availableAuthenticationProviders.some(provider => provider.id === id));
	}

	private get existingSessionId() {
		consoleObservableLogger.debug('>>> Entering existingSessionId()'); const _start = Date.now();
		consoleObservableLogger.debug('<<< Exiting existingSessionId()');
		return this.storageService.get(EditSessionsWorkbenchService.CACHED_SESSION_STORAGE_KEY, StorageScope.APPLICATION);
	}

	private set existingSessionId(sessionId: string | undefined) {
		this.logService.trace(`Saving authentication session preference for ID ${sessionId}.`);
		if (sessionId === undefined) {
			this.storageService.remove(EditSessionsWorkbenchService.CACHED_SESSION_STORAGE_KEY, StorageScope.APPLICATION);
		} else {
			this.storageService.store(EditSessionsWorkbenchService.CACHED_SESSION_STORAGE_KEY, sessionId, StorageScope.APPLICATION, StorageTarget.MACHINE);
		}
	}

	private async getExistingSession() {
		consoleObservableLogger.debug('>>> Entering getExistingSession()');
		const accounts = await this.getAllSessions();
		consoleObservableLogger.debug(`getExistingSession(): accounts → ${accounts}`);
		return accounts.find((account) => account.session.id === this.existingSessionId);
	}

	private async onDidChangeStorage(): Promise<void> {
		const newSessionId = this.existingSessionId;
		const previousSessionId = this.authenticationInfo?.sessionId;

		if (previousSessionId !== newSessionId) {
			consoleObservableLogger.debug('>>> Entering onDidChangeStorage()');
			this.logService.trace(`Resetting authentication state because authentication session ID preference changed from ${previousSessionId} to ${newSessionId}.`);
			this.authenticationInfo = undefined;
			this.initialized = false;
			consoleObservableLogger.debug(`onDidChangeStorage(): this.initialized → ${this.initialized}`);
			consoleObservableLogger.debug(`onDidChangeStorage(): this.authenticationInfo → ${this.authenticationInfo}`);
		}
	}

	private clearAuthenticationPreference(): void {
		consoleObservableLogger.debug('>>> Entering clearAuthenticationPreference()');
		this.authenticationInfo = undefined;
		this.initialized = false;
		this.existingSessionId = undefined;
		consoleObservableLogger.debug(`clearAuthenticationPreference(): this.authenticationInfo → ${this.authenticationInfo}`);
		consoleObservableLogger.debug(`clearAuthenticationPreference(): this.initialized → ${this.initialized}`);
		this.signedInContext.set(false);
	}

	private onDidChangeSessions(e: AuthenticationSessionsChangeEvent): void {
		if (this.authenticationInfo?.sessionId && e.removed?.find(session => session.id === this.authenticationInfo?.sessionId)) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeSessions(e=${e})`);
			this.clearAuthenticationPreference();
			consoleObservableLogger.debug(`<<< Exiting onDidChangeSessions(e=${e})`);
		}
	}

	private registerSignInAction() {
		consoleObservableLogger.debug('>>> Entering registerSignInAction()');
		if (!this.serverConfiguration?.url) {
			return;
		}
		const that = this;
		const id = 'workbench.editSessions.actions.signIn';
		const when = ContextKeyExpr.and(ContextKeyExpr.equals(EDIT_SESSIONS_PENDING_KEY, false), ContextKeyExpr.equals(EDIT_SESSIONS_SIGNED_IN_KEY, false));
		consoleObservableLogger.debug(`registerSignInAction(): id → ${id}`);
		consoleObservableLogger.debug(`registerSignInAction(): when → ${when}`);
		this._register(registerAction2(class ResetEditSessionAuthenticationAction extends Action2 {
			constructor() {
				super({
					id,
					title: localize('sign in', 'Turn on Cloud Changes...'),
					category: EDIT_SESSION_SYNC_CATEGORY,
					precondition: when,
					menu: [{
						id: MenuId.CommandPalette,
					},
					{
						id: MenuId.AccountsContext,
						group: '2_editSessions',
						when,
					}]
				});
			}

			async run() {
				consoleObservableLogger.debug('>>> Entering run()');
				consoleObservableLogger.debug('<<< Exiting run()');
				return await that.initialize('write', false);
			}
		}));

		this._register(MenuRegistry.appendMenuItem(MenuId.AccountsContext, {
			group: '2_editSessions',
			command: {
				id,
				title: localize('sign in badge', 'Turn on Cloud Changes... (1)'),
			},
			when: ContextKeyExpr.and(ContextKeyExpr.equals(EDIT_SESSIONS_PENDING_KEY, true), ContextKeyExpr.equals(EDIT_SESSIONS_SIGNED_IN_KEY, false))
		}));
		consoleObservableLogger.debug('<<< Exiting registerSignInAction()');
	}

	private registerResetAuthenticationAction() {
		consoleObservableLogger.debug('>>> Entering registerResetAuthenticationAction()');
		const that = this;
		this._register(registerAction2(class ResetEditSessionAuthenticationAction extends Action2 {
			constructor() {
				super({
					id: 'workbench.editSessions.actions.resetAuth',
					title: localize('reset auth.v3', 'Turn off Cloud Changes...'),
					category: EDIT_SESSION_SYNC_CATEGORY,
					precondition: ContextKeyExpr.equals(EDIT_SESSIONS_SIGNED_IN_KEY, true),
					menu: [{
						id: MenuId.CommandPalette,
					},
					{
						id: MenuId.AccountsContext,
						group: '2_editSessions',
						when: ContextKeyExpr.equals(EDIT_SESSIONS_SIGNED_IN_KEY, true),
					}]
				});
			}

			async run() {
				const result = await that.dialogService.confirm({
					message: localize('sign out of cloud changes clear data prompt', 'Do you want to disable storing working changes in the cloud?'),
					checkbox: { label: localize('delete all cloud changes', 'Delete all stored data from the cloud.') }
				});
				if (result.confirmed) {
					if (result.checkboxChecked) {
						that.storeClient?.deleteResource('editSessions', null);
					}
					that.clearAuthenticationPreference();
				}
			}
		}));
	}
}
