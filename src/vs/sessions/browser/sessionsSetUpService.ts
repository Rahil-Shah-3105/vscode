consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../base/common/lifecycle.js';
import { CancellationTokenSource } from '../../base/common/cancellation.js';
import { IObservable, runOnChange } from '../../base/common/observable.js';
import { DeferredPromise, disposableTimeout } from '../../base/common/async.js';
import { createDecorator, IInstantiationService } from '../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../platform/storage/common/storage.js';
import { IUserDataProfileStorageService } from '../../platform/userDataProfile/common/userDataProfileStorageService.js';
import { IUserDataProfilesService } from '../../platform/userDataProfile/common/userDataProfile.js';
import { ServiceCollection } from '../../platform/instantiation/common/serviceCollection.js';
import { ChatEntitlementContext, IChatEntitlementService } from '../../workbench/services/chat/common/chatEntitlementService.js';
import { isWeb } from '../../base/common/platform.js';
import { GitHubPaths, IDefaultAccountService } from '../../platform/defaultAccount/common/defaultAccount.js';
import { IProductService } from '../../platform/product/common/productService.js';
import { IContextKeyService } from '../../platform/contextkey/common/contextkey.js';
import { IWorkbenchEnvironmentService } from '../../workbench/services/environment/common/environmentService.js';
import { IAuthenticationService } from '../../workbench/services/authentication/common/authentication.js';
import { ICommandService } from '../../platform/commands/common/commands.js';
import { IWorkbenchLayoutService } from '../../workbench/services/layout/browser/layoutService.js';
import { IKeybindingService } from '../../platform/keybinding/common/keybinding.js';
import { IHostService } from '../../workbench/services/host/browser/host.js';
import { IMarkdownRendererService } from '../../platform/markdown/browser/markdownRenderer.js';
import { WELCOME_COMPLETE_KEY } from '../common/welcome.js';
import { SessionsWelcomeVisibleContext } from '../common/contextkeys.js';
import { ConditionalAuthState, conditionalAuthState, observeAllowSignedOutWhenUsable, resolveSignedOutWindowGate, SignedOutWindowGate } from './sessionsAuthGate.js';

import { IConfigurationService } from '../../platform/configuration/common/configuration.js';
import { Codicon } from '../../base/common/codicons.js';
import { $, append } from '../../base/browser/dom.js';
import { Dialog, DialogContentsAlignment } from '../../base/browser/ui/dialog/dialog.js';
import { createWorkbenchDialogOptions } from '../../workbench/browser/parts/dialogs/dialog.js';
import { MarkdownString } from '../../base/common/htmlContent.js';
import { localize } from '../../nls.js';
import { createSessionsSignInDialogOptions, SessionsSigningInDialog } from './sessionsSignInDialog.js';
import { SHOULD_SHOW_RETURN_TO_VSCODE_EDITOR_COMMAND_ID } from '../common/sessionCommands.js';
import { ISessionsManagementService } from '../services/sessions/common/sessionsManagement.js';

const AIDisabledConfig = 'chat.disableAIFeatures';

export const ISessionsSetUpService = createDecorator<ISessionsSetUpService>('sessionsSetUpService');

export interface ISessionsSetUpService {
	readonly _serviceBrand: undefined;
	readonly initialSignInDialogShown: boolean;
	/**
	 * Resolves when the welcome/setup flow has completed (or immediately
	 * if it is not currently active). Use this to defer work until after
	 * the user has finished the initial sign-in or setup dialog.
	 */
	whenWelcomeDone(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Internal welcome widget — owns all the welcome UI logic.
// Receives service callbacks as constructor params to avoid circular injection.
// ---------------------------------------------------------------------------

function shouldSkipSessionsWelcome(environmentService: IWorkbenchEnvironmentService): boolean {
	if (environmentService.enableSmokeTestDriver) {
		consoleObservableLogger.debug(`>>> Entering shouldSkipSessionsWelcome(environmentService=${environmentService})`);
		return true;
	}
	const envArgs = (environmentService as IWorkbenchEnvironmentService & { args?: Record<string, unknown> }).args;
	if (envArgs?.['skip-sessions-welcome']) {
	consoleObservableLogger.debug(`shouldSkipSessionsWelcome(environmentService=${environmentService}): envArgs → ${envArgs}`);
		return true;
	}
	return typeof globalThis.location !== 'undefined' && new URLSearchParams(globalThis.location.search).has('skip-sessions-welcome');
}

class SessionsSetUpWidget extends Disposable {

	private readonly dialogRef = this._register(new MutableDisposable<DisposableStore>());
	private readonly watcherRef = this._register(new MutableDisposable());
	private readonly signInSetupCancellation = this._register(new MutableDisposable<CancellationTokenSource>());
	private _initialSetupFlow = true;
	/** True while the window is open for a signed-out user via the conditional-auth opt-in. */
	private _proceedingSignedOut = false;
	/**
	 * Set once the initial default-account resolution has completed. Until then
	 * the synchronous {@link IDefaultAccountService.currentDefaultAccount} snapshot
	 * is `null` even for a signed-in user, so a `null` reading means "not known
	 * yet", not "signed out". The conditional-auth reaction stays inert until this
	 * flips, otherwise it forces a sign-in modal on a signed-in user during the
	 * startup gap — one nothing can retire, since the account resolves silently.
	 */
	private _accountResolved = false;
	private _waitingForSessionTypes = false;
	/** Whether the window may proceed without GitHub sign-in. */
	private readonly _allowSignedOutWhenUsable: IObservable<boolean>;

	// Non-service params must come before @-decorated service params
	constructor(
		private readonly onCompleted: () => void,
		private readonly serviceWhenSetupDone: () => Promise<boolean>,
		private readonly serviceMarkDone: () => void,
		private readonly onInitialSignInDialogShown: () => void,
		@IDefaultAccountService private readonly defaultAccountService: IDefaultAccountService,
		@IProductService private readonly productService: IProductService,
		@IStorageService private readonly storageService: IStorageService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IAuthenticationService private readonly authenticationService: IAuthenticationService,
		@ILogService private readonly logService: ILogService,
		@ICommandService private readonly commandService: ICommandService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
		@IHostService private readonly hostService: IHostService,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ISessionsManagementService private readonly sessionsManagementService: ISessionsManagementService,
	) {
		super();
		this._allowSignedOutWhenUsable = observeAllowSignedOutWhenUsable(this.configurationService);
		this._register(runOnChange(this._allowSignedOutWhenUsable, () => this._onAllowSignedOutWhenUsableChanged()));
		this._register(this.sessionsManagementService.onDidChangeSessionTypes(() => this._onSessionTypesChanged()));
		this._start();
	}

	private _onSessionTypesChanged(): void {
		const signedIn = this.defaultAccountService.currentDefaultAccount !== null;
		consoleObservableLogger.debug(`_onSessionTypesChanged(): signedIn → ${signedIn}`);
		consoleObservableLogger.debug('>>> Entering _onSessionTypesChanged()');
		if (conditionalAuthState(this._accountResolved, signedIn) === ConditionalAuthState.SignedOut) {
			this._reevaluateSignedOut();
			consoleObservableLogger.debug('<<< Exiting _onSessionTypesChanged()');
		}
	}

	/**
	 * The opt-in was toggled while the window is open. Ignored until the account
	 * has resolved (see {@link _accountResolved}) and for signed-in users. For a
	 * signed-out user, turning it on retires an already-open sign-in modal (it was
	 * raised before the account resolved); turning it off falls back to demanding
	 * sign-in.
	 */
	private _onAllowSignedOutWhenUsableChanged(): void {
		// Only act once the account has resolved AND the user is signed out; while
		// unresolved or signed in, the sign-in watch owns the decision.
		const signedIn = this.defaultAccountService.currentDefaultAccount !== null;
		if (conditionalAuthState(this._accountResolved, signedIn) !== ConditionalAuthState.SignedOut) {
			consoleObservableLogger.debug('>>> Entering _onAllowSignedOutWhenUsableChanged()');
			return;
		}
		this._reevaluateSignedOut();
	}

	private _start(): void {
		if (!this.productService.defaultChatAgent?.chatExtensionId) {
			consoleObservableLogger.debug('>>> Entering _start()');
			this.onCompleted();
			consoleObservableLogger.debug('<<< Exiting _start()');
			return;
		}

		if (shouldSkipSessionsWelcome(this.environmentService)) {
			this.onCompleted();
			return;
		}

		// Learn when the default account resolves so the conditional-auth reaction
		// can tell "signed out" from "not resolved yet". On first load the account
		// is populated silently (no change event fires), so awaiting it once is the
		// only signal that resolution has happened.
		this.defaultAccountService.getDefaultAccount().then(() => {
			if (this._store.isDisposed) {
				return;
			}
			this._accountResolved = true;
			// The initial setup flow re-reads the setting after this account promise.
			if (!this._initialSetupFlow && this._allowSignedOutWhenUsable.get()) {
				consoleObservableLogger.debug(`_start(): this._accountResolved → ${this._accountResolved}`);
				this._onAllowSignedOutWhenUsableChanged();
			}
		});

		if (isWeb) {
			void this._checkWebAuth().finally(() => this._initialSetupFlow = false);
			this._watchWebAuth();
			return;
		}

		const isFirstLaunch = !this.storageService.getBoolean(WELCOME_COMPLETE_KEY, StorageScope.APPLICATION, false);
		consoleObservableLogger.debug(`_start(): isFirstLaunch → ${isFirstLaunch}`);

		if (isFirstLaunch) {
			void this._showWelcome(true).finally(() => this._initialSetupFlow = false);
		} else {
			void this._watchSignInState().finally(() => this._initialSetupFlow = false);
		}
	}

	private async _checkWebAuth(): Promise<void> {
		try {
			const sessions = await this.authenticationService.getSessions('github');
			consoleObservableLogger.debug(`_checkWebAuth(): sessions → ${sessions}`);
			consoleObservableLogger.debug('>>> Entering _checkWebAuth()');
			if (sessions.length > 0) {
				this.logService.info('[sessions welcome] GitHub session found on web, skipping welcome');
				this.storageService.store(WELCOME_COMPLETE_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
				this.onCompleted();
				return;
			consoleObservableLogger.error('Exception in _checkWebAuth()');
			consoleObservableLogger.debug('<<< Exiting _checkWebAuth()');
			}
		} catch {
			// Provider not available yet — show dialog
		}
		this._showWelcome(false);
	}

	private _watchWebAuth(): void {
		this._register(this.authenticationService.onDidChangeSessions(async e => {
			consoleObservableLogger.debug('>>> Entering _watchWebAuth()');
			if (e.providerId !== 'github' || !e.event.removed?.length) {
				return;
			}
			try {
				const remaining = await this.authenticationService.getSessions('github');
				consoleObservableLogger.debug(`_watchWebAuth(): remaining → ${remaining}`);
				if (remaining.length > 0) {
					return;
				}
			} catch {
				consoleObservableLogger.error('Exception in _watchWebAuth()');
				// Provider became unavailable — treat as signed out
			}
			this.logService.info('[sessions welcome] GitHub session removed on web, re-showing welcome');
			this.storageService.remove(WELCOME_COMPLETE_KEY, StorageScope.APPLICATION);
			this._showWelcome(false);
			consoleObservableLogger.debug('<<< Exiting _watchWebAuth()');
		}));
	}

	private async _watchSignInState(): Promise<void> {
		const initialAccount = await this.defaultAccountService.getDefaultAccount();
		consoleObservableLogger.debug(`_watchSignInState(): initialAccount → ${initialAccount}`);
		consoleObservableLogger.debug('>>> Entering _watchSignInState()');
		if (this.dialogRef.value) {
			return;
		}
		if (!initialAccount) {
			const welcomeComplete = this.storageService.getBoolean(WELCOME_COMPLETE_KEY, StorageScope.APPLICATION, false);
			consoleObservableLogger.debug(`_watchSignInState(): welcomeComplete → ${welcomeComplete}`);
			if (welcomeComplete && this._allowSignedOutWhenUsable.get()) {
				await this._proceedWithoutGitHub();
			} else {
				this._showWelcome(false);
			}
			return;
		}
		await this._ensureAIFeaturesEnabled();
		this.onCompleted();
		this.watcherRef.value = this._watchActiveState(true);
		consoleObservableLogger.debug('<<< Exiting _watchSignInState()');
	}

	private _watchActiveState(signedIn: boolean): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_watchActiveState(signedIn=${signedIn}): disposables → ${disposables}`);

		disposables.add(this.defaultAccountService.onDidChangeDefaultAccount(account => {
			consoleObservableLogger.debug(`>>> Entering _watchActiveState(signedIn=${signedIn})`);
			const nowSignedIn = account !== null;
			if (signedIn && !nowSignedIn) {
				// Signed out: drop the completion marker and re-consult the gate.
				this.storageService.remove(WELCOME_COMPLETE_KEY, StorageScope.APPLICATION);
				this._reevaluateSignedOut();
			} else if (!signedIn && nowSignedIn) {
				// Signed in while running signed-out: the window is already open.
				this._proceedingSignedOut = false;
			}
			signedIn = nowSignedIn;
			consoleObservableLogger.debug(`<<< Exiting _watchActiveState(signedIn=${signedIn})`);
			consoleObservableLogger.debug(`_watchActiveState(signedIn=${signedIn}): this._proceedingSignedOut → ${this._proceedingSignedOut}`);
		}));

		disposables.add(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AIDisabledConfig)) {
				if (this.configurationService.getValue<boolean>(AIDisabledConfig)) {
					this._showAIDisabledDialog();
				} else {
					// AI features re-enabled — dismiss any AI disabled dialog
					this.dialogRef.clear();
				}
			}
		}));

		return disposables;
	}

	/**
	 * Resolve the window-level signed-out gate from the opt-in and the live auth
	 * requirement of every advertised session type.
	 */
	private _signedOutWindowGate(): SignedOutWindowGate {
		consoleObservableLogger.debug('>>> Entering _signedOutWindowGate()');
		consoleObservableLogger.debug('<<< Exiting _signedOutWindowGate()');
		return resolveSignedOutWindowGate(
			this._allowSignedOutWhenUsable.get(),
			this.sessionsManagementService.getAllProviderSessionTypes().map(({ sessionType }) => sessionType.authRequirement),
		);
	}

	/**
	 * Re-run the signed-out decision after an input change: force GitHub sign-in
	 * when the gate demands it, otherwise open the window without GitHub. A no-op
	 * while a dialog is up — that dialog owns the next transition.
	 */
	private _reevaluateSignedOut(): void {
		if (this._initialSetupFlow) {
			consoleObservableLogger.debug('>>> Entering _reevaluateSignedOut()');
			consoleObservableLogger.debug('<<< Exiting _reevaluateSignedOut()');
			return;
		}
		if (this._proceedingSignedOut && this._allowSignedOutWhenUsable.get()) {
			return;
		}
		const gate = this._signedOutWindowGate();
		consoleObservableLogger.debug(`_reevaluateSignedOut(): gate → ${gate}`);
		if (gate === SignedOutWindowGate.Unresolved) {
			this._waitingForSessionTypes = true;
			return;
		}
		if (this._waitingForSessionTypes) {
			consoleObservableLogger.debug(`_reevaluateSignedOut(): this._waitingForSessionTypes → ${this._waitingForSessionTypes}`);
			this._waitingForSessionTypes = false;
			this.dialogRef.clear();
		}
		if (gate === SignedOutWindowGate.ForceGitHubSignIn) {
			if (this.dialogRef.value) {
				return;
			}
			this._proceedingSignedOut = false;
			void this._showWelcome(false);
		} else {
			this.signInSetupCancellation.value?.cancel();
			this.dialogRef.clear();
			void this._proceedWithoutGitHub();
		}
	}

	/**
	 * Open the Agents window for a signed-out user because the opt-in permits it.
	 * Mirrors the signed-in completion path and remains active until sign-in or the
	 * opt-in changes. Idempotent while already proceeding.
	 */
	private async _proceedWithoutGitHub(): Promise<void> {
		if (this._proceedingSignedOut) {
			consoleObservableLogger.debug('>>> Entering _proceedWithoutGitHub()');
			consoleObservableLogger.debug('<<< Exiting _proceedWithoutGitHub()');
			return;
		}
		this._proceedingSignedOut = true;
		this.logService.info('[sessions welcome] Proceeding without GitHub sign-in; signed-out operation is enabled');
		consoleObservableLogger.debug(`_proceedWithoutGitHub(): this._proceedingSignedOut → ${this._proceedingSignedOut}`);
		await this._ensureAIFeaturesEnabled();
		if (this._store.isDisposed) {
			return;
		}
		this.onCompleted();
		this.watcherRef.value = this._watchActiveState(false);
	}

	private async _ensureAIFeaturesEnabled(): Promise<void> {
		if (this.configurationService.getValue<boolean>(AIDisabledConfig)) {
			consoleObservableLogger.debug('>>> Entering _ensureAIFeaturesEnabled()');
			this.logService.info('[sessions welcome] AI features disabled, enabling');
			await this.configurationService.updateValue(AIDisabledConfig, false);
			consoleObservableLogger.debug('<<< Exiting _ensureAIFeaturesEnabled()');
		}
	}

	private async _showAIDisabledDialog(): Promise<void> {
		if (this.dialogRef.value) {
			consoleObservableLogger.debug('>>> Entering _showAIDisabledDialog()');
			consoleObservableLogger.debug('<<< Exiting _showAIDisabledDialog()');
			return;
		}

		this.logService.info('[sessions welcome] AI features disabled, showing enable dialog');

		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_showAIDisabledDialog(): disposables → ${disposables}`);
		this.dialogRef.value = disposables;

		const welcomeVisibleKey = SessionsWelcomeVisibleContext.bindTo(this.contextKeyService);
		consoleObservableLogger.debug(`_showAIDisabledDialog(): welcomeVisibleKey → ${welcomeVisibleKey}`);
		welcomeVisibleKey.set(true);
		disposables.add(toDisposable(() => welcomeVisibleKey.reset()));

		const dialog = disposables.add(new Dialog(
			this.layoutService.activeContainer,
			'',
			[localize('sessions.aiDisabled.enable', "Enable AI Features")],
			createWorkbenchDialogOptions({
				type: 'none',
				extraClasses: ['chat-setup-dialog', 'sessions-welcome-dialog'],
				detail: localize('sessions.aiDisabled.detail', "Enable AI features to continue using Agents."),
				icon: Codicon.agent,
				alignment: DialogContentsAlignment.Vertical,
				cancelId: 1,
				disableCloseButton: true,
				disableCloseAction: true,
			}, this.keybindingService, this.layoutService, this.hostService)
		));

		const { button } = await dialog.show();
		disposables.dispose();
		this.dialogRef.clear();

		if (button === 0) {
			this.logService.info('[sessions welcome] User chose to enable AI features');
			consoleObservableLogger.debug(`_showAIDisabledDialog(): dialog → ${dialog}`);
			await this.configurationService.updateValue(AIDisabledConfig, false);
		}
	}

	private async _showWelcome(isFirstLaunch: boolean): Promise<void> {
		if (this.dialogRef.value) {
			consoleObservableLogger.debug(`>>> Entering _showWelcome(isFirstLaunch=${isFirstLaunch})`);
			consoleObservableLogger.debug(`<<< Exiting _showWelcome(isFirstLaunch=${isFirstLaunch})`);
			return;
		}

		// A non-first-launch _showWelcome means the user is signed out. Consult the
		// last-resort GitHub gate before forcing sign-in: with the opt-in on, open
		// the window instead.
		if (!isFirstLaunch) {
			const gate = this._signedOutWindowGate();
			consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): gate → ${gate}`);
			if (gate === SignedOutWindowGate.Unresolved) {
				this._waitingForSessionTypes = true;
				return;
			}
			if (gate === SignedOutWindowGate.Proceed) {
				consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): this._waitingForSessionTypes → ${this._waitingForSessionTypes}`);
				await this._proceedWithoutGitHub();
				return;
			}
		}

		this.watcherRef.clear();
		this.dialogRef.value = new DisposableStore();

		const welcomeVisibleKey = SessionsWelcomeVisibleContext.bindTo(this.contextKeyService);
		consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): welcomeVisibleKey → ${welcomeVisibleKey}`);
		welcomeVisibleKey.set(true);
		this.dialogRef.value.add(toDisposable(() => welcomeVisibleKey.reset()));

		if (isFirstLaunch) {
			const overlay = this._showLoadingOverlay();
			consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): overlay → ${overlay}`);
			this.dialogRef.value.add(overlay);

			const account = await this.defaultAccountService.getDefaultAccount();
			consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): account → ${account}`);
			if (this._store.isDisposed) {
				return;
			}
			overlay.element.classList.add('sessions-loading-dismissed');
			this.dialogRef.value.add(disposableTimeout(() => overlay.element.remove(), 200));

			if (account) {
				const setupDone = await this.serviceWhenSetupDone();
				consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): setupDone → ${setupDone}`);
				if (this._store.isDisposed) {
					return;
				}

				if (setupDone) {
					this.storageService.store(WELCOME_COMPLETE_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
					this.dialogRef.clear();
					this._watchSignInState();
					return;
				}

				await this._showWelcomeDialog();
			} else {
				const allowContinueWithoutSignIn = this._allowSignedOutWhenUsable.get();
				consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): allowContinueWithoutSignIn → ${allowContinueWithoutSignIn}`);
				const continueWithoutSignIn = await this._showSignInDialog(allowContinueWithoutSignIn);
				consoleObservableLogger.debug(`_showWelcome(isFirstLaunch=${isFirstLaunch}): continueWithoutSignIn → ${continueWithoutSignIn}`);
				if (continueWithoutSignIn) {
					this.storageService.store(WELCOME_COMPLETE_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
					this.serviceMarkDone();
					this.dialogRef.clear();
					await this._proceedWithoutGitHub();
					return;
				}
			}
		} else {
			await this._showSignInDialog();
		}

		this.dialogRef.clear();
		await this._ensureAIFeaturesEnabled();
		this._watchSignInState();
	}

	private _showLoadingOverlay(): { element: HTMLElement } & IDisposable {
		consoleObservableLogger.debug('>>> Entering _showLoadingOverlay()');
		const overlay = append(this.layoutService.mainContainer, $('div.sessions-loading-overlay'));
		consoleObservableLogger.debug(`_showLoadingOverlay(): overlay → ${overlay}`);
		overlay.setAttribute('role', 'status');
		overlay.setAttribute('aria-busy', 'true');
		overlay.setAttribute('aria-label', localize('loading', "Loading"));
		append(overlay, $('div.sessions-loading-icon.codicon.codicon-agent'));
		consoleObservableLogger.debug('<<< Exiting _showLoadingOverlay()');
		return { element: overlay, dispose: () => overlay.remove() };
	}

	private async _showSignInDialog(allowContinueWithoutSignIn = false): Promise<boolean> {
		if (this._initialSetupFlow) {
			consoleObservableLogger.debug(`>>> Entering _showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn})`);
			consoleObservableLogger.debug(`<<< Exiting _showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn})`);
			this.onInitialSignInDialogShown();
		}
		this.logService.info('[sessions welcome] Showing sign-in dialog');

		const setupCancellation = new CancellationTokenSource();
		consoleObservableLogger.debug(`_showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn}): setupCancellation → ${setupCancellation}`);
		this.signInSetupCancellation.value = setupCancellation;
		while (true) {
			const attemptDisposables = new DisposableStore();
			consoleObservableLogger.debug(`_showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn}): attemptDisposables → ${attemptDisposables}`);
			const signingInDialogRef = attemptDisposables.add(new MutableDisposable<SessionsSigningInDialog>());
			consoleObservableLogger.debug(`_showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn}): signingInDialogRef → ${signingInDialogRef}`);
			let canceled = false;
			consoleObservableLogger.debug(`_showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn}): canceled → ${canceled}`);
			let continueWithoutSignIn = false;
			consoleObservableLogger.debug(`_showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn}): continueWithoutSignIn → ${continueWithoutSignIn}`);
			const showReturnToVSCodeEditor = !isWeb && (await this.commandService.executeCommand<boolean>(SHOULD_SHOW_RETURN_TO_VSCODE_EDITOR_COMMAND_ID)) === true;
			consoleObservableLogger.debug(`_showSignInDialog(allowContinueWithoutSignIn=${allowContinueWithoutSignIn}): showReturnToVSCodeEditor → ${showReturnToVSCodeEditor}`);
			const onContinueWithoutSignIn = () => {
				consoleObservableLogger.debug('>>> Entering onContinueWithoutSignIn()');
				if (!this._allowSignedOutWhenUsable.get()) {
					return;
				}
				continueWithoutSignIn = true;
				setupCancellation.cancel();
				consoleObservableLogger.debug(`onContinueWithoutSignIn(): continueWithoutSignIn → ${continueWithoutSignIn}`);
			};

			let success: boolean | undefined;
			try {
				success = await this.commandService.executeCommand<boolean>('workbench.action.chat.triggerSetup', undefined, {
					...createSessionsSignInDialogOptions(this.commandService, showReturnToVSCodeEditor, allowContinueWithoutSignIn, onContinueWithoutSignIn),
					cancellationToken: setupCancellation.token,
					onSignInStarted: (cancel: () => void) => {
						signingInDialogRef.value = this.instantiationService.createInstance(SessionsSigningInDialog, () => {
							canceled = true;
							cancel();
						});
					}
				});
			} finally {
				attemptDisposables.dispose();
			}
			if (continueWithoutSignIn) {
				this.logService.info('[sessions welcome] User chose to continue without GitHub sign-in');
				this.signInSetupCancellation.clear();
				return true;
			}
			if (setupCancellation.token.isCancellationRequested) {
				this.logService.info('[sessions welcome] Sign-in dialog retired because another agent became usable');
				this.signInSetupCancellation.clear();
				return false;
			}

			if (canceled) {
				this.logService.info('[sessions welcome] Sign-in canceled; returning to sign-in dialog');
				continue;
			}

			if (success) {
				this.logService.info('[sessions welcome] Sign-in completed successfully');
				this.storageService.store(WELCOME_COMPLETE_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
				this.serviceMarkDone();
			} else {
				this.logService.info('[sessions welcome] Sign-in was canceled or failed');
			}
			this.signInSetupCancellation.clear();
			return false;
		}
	}

	private async _showWelcomeDialog(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering _showWelcomeDialog()');
		this.logService.info('[sessions welcome] Showing welcome dialog');

		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_showWelcomeDialog(): disposables → ${disposables}`);
		const productName = localize('walkthrough.productName', "{0} - Agents", this.productService.nameLong);

		const dialog = disposables.add(new Dialog(
			this.layoutService.activeContainer,
			localize('sessions.welcome.title', "Welcome to {0}", productName),
			[localize('sessions.welcome.getStarted', "Get Started")],
			createWorkbenchDialogOptions({
				type: 'none',
				extraClasses: ['chat-setup-dialog', 'sessions-welcome-dialog', 'sessions-main-welcome-dialog'],
				detail: localize('sessions.welcome.detail', "Your AI-powered coding experience where agents explore, build, and iterate with you."),
				icon: Codicon.agent,
				alignment: DialogContentsAlignment.Vertical,
				cancelId: 1,
				disableCloseButton: true,
				renderFooter: footer => footer.appendChild(this._createWelcomeFooter(disposables)),
			}, this.keybindingService, this.layoutService, this.hostService)
		));

		await dialog.show();
		disposables.dispose();

		this.storageService.store(WELCOME_COMPLETE_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
		this.serviceMarkDone();
		consoleObservableLogger.debug('<<< Exiting _showWelcomeDialog()');
	}

	private _createWelcomeFooter(disposables: DisposableStore): HTMLElement {
		consoleObservableLogger.debug(`>>> Entering _createWelcomeFooter(disposables=${disposables})`);
		const element = $('.chat-setup-dialog-footer');
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): element → ${element}`);
		const defaultChatAgent = this.productService.defaultChatAgent;
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): defaultChatAgent → ${defaultChatAgent}`);
		const providerName = defaultChatAgent?.provider?.default?.name ?? 'GitHub';
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): providerName → ${providerName}`);
		const termsUrl = defaultChatAgent?.termsStatementUrl ?? '';
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): termsUrl → ${termsUrl}`);
		const privacyUrl = defaultChatAgent?.privacyStatementUrl ?? '';
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): privacyUrl → ${privacyUrl}`);
		const publicCodeUrl = defaultChatAgent?.publicCodeMatchesUrl ?? '';
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): publicCodeUrl → ${publicCodeUrl}`);
		const settingsUrl = this.defaultAccountService.resolveGitHubUrl(GitHubPaths.copilotSettings);

		const footer = localize(
			{ key: 'welcomeFooter', comment: ['{Locked="["}', '{Locked="]({1})"}', '{Locked="]({2})"}', '{Locked="]({4})"}', '{Locked="]({5})"}'] },
			"By continuing, you agree to {0}'s [Terms]({1}) and [Privacy Statement]({2}). {3} Copilot may show [public code]({4}) suggestions and use your data to improve the product. You can change these [settings]({5}) anytime.",
			providerName, termsUrl, privacyUrl, providerName, publicCodeUrl, settingsUrl
		);
		element.appendChild($('p', undefined, disposables.add(this.markdownRendererService.render(new MarkdownString(footer, { isTrusted: true }))).element));
		consoleObservableLogger.debug(`_createWelcomeFooter(disposables=${disposables}): settingsUrl → ${settingsUrl}`);

		consoleObservableLogger.debug(`<<< Exiting _createWelcomeFooter(disposables=${disposables})`);
		return element;
	}
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class SessionsSetUpService extends Disposable implements ISessionsSetUpService {

	declare readonly _serviceBrand: undefined;

	private readonly _initPromise: Promise<void>;
	private readonly _welcomeDoneDeferred = new DeferredPromise<void>();
	private _initialSignInDialogShown = false;

	get initialSignInDialogShown(): boolean {
		return this._initialSignInDialogShown;
	}

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IUserDataProfileStorageService private readonly userDataProfileStorageService: IUserDataProfileStorageService,
		@IUserDataProfilesService private readonly userDataProfilesService: IUserDataProfilesService,
		@IChatEntitlementService private readonly chatEntitlementService: IChatEntitlementService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(instantiationService=${instantiationService},userDataProfileStorageService=${userDataProfileStorageService},userDataProfilesService=${userDataProfilesService},chatEntitlementService=${chatEntitlementService},logService=${logService})`);

		consoleObservableLogger.debug(`<<< Exiting constructor(instantiationService=${instantiationService},userDataProfileStorageService=${userDataProfileStorageService},userDataProfilesService=${userDataProfilesService},chatEntitlementService=${chatEntitlementService},logService=${logService})`);
		this._initPromise = this.initialize();

		this._register(this.instantiationService.createInstance(
			SessionsSetUpWidget,
			() => this._welcomeDoneDeferred.complete(),
			() => this.whenSetupDone(),
			() => this.markDone(),
			() => this._initialSignInDialogShown = true
		));
	}

	private async whenSetupDone(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering whenSetupDone()');
		await this._initPromise;
		consoleObservableLogger.debug('<<< Exiting whenSetupDone()');
		return this.chatEntitlementService.sentiment.completed === true;
	}

	private markDone(): void {
		consoleObservableLogger.debug('>>> Entering markDone()');
		this.chatEntitlementService.markSetupCompleted();
		consoleObservableLogger.debug('<<< Exiting markDone()');
	}

	whenWelcomeDone(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering whenWelcomeDone()');
		consoleObservableLogger.debug('<<< Exiting whenWelcomeDone()');
		return this._welcomeDoneDeferred.p;
	}

	private async initialize(): Promise<void> {
		if (this.chatEntitlementService.sentiment.completed) {
			consoleObservableLogger.debug('>>> Entering initialize()');
			consoleObservableLogger.error('Exception in initialize():', (error as Error).message, error);
			consoleObservableLogger.debug('<<< Exiting initialize()');
			return;
		}

		try {
			const defaultProfile = this.userDataProfilesService.defaultProfile;
			consoleObservableLogger.debug(`initialize(): defaultProfile → ${defaultProfile}`);
			await this.userDataProfileStorageService.withProfileScopedStorageService(defaultProfile, async storageService => {
				const defaultContext = this.instantiationService
					.createChild(new ServiceCollection([IStorageService, storageService]))
					.createInstance(ChatEntitlementContext);
				try {
					consoleObservableLogger.debug(`initialize(): defaultContext → ${defaultContext}`);
					if (defaultContext.state.completed) {
						this.logService.info('[sessions welcome] Setup already completed in default profile, marking done locally');
						this.markDone();
					}
				} finally {
					defaultContext.dispose();
				}
			});
		} catch (error) {
			this.logService.error('[sessions welcome] Failed to read setup state from default profile:', error);
		}
	}
}
