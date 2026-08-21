/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
consoleObservableLogger = new ConsoleObservableLogger();
import { exec } from 'child_process';
import { app, BrowserWindow, clipboard, contentTracing, Display, Menu, MessageBoxOptions, MessageBoxReturnValue, Notification, OpenDevToolsOptions, OpenDialogOptions, OpenDialogReturnValue, powerMonitor, powerSaveBlocker, SaveDialogOptions, SaveDialogReturnValue, screen, shell, systemPreferences, webContents } from 'electron';
import { arch, cpus, freemem, loadavg, platform, release, totalmem, type } from 'os';
import { promisify } from 'util';
import { memoize } from '../../../base/common/decorators.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '../../../base/common/lifecycle.js';
import { matchesSomeScheme, Schemas } from '../../../base/common/network.js';
import { dirname, join, posix, resolve, win32 } from '../../../base/common/path.js';
import { isLinux, isMacintosh, isWindows } from '../../../base/common/platform.js';
import { AddFirstParameterToFunctions, hasKey } from '../../../base/common/types.js';
import { URI } from '../../../base/common/uri.js';
import { virtualMachineHint } from '../../../base/node/id.js';
import { Promises, SymlinkSupport } from '../../../base/node/pfs.js';
import { findFreePort, isPortFree } from '../../../base/node/ports.js';
import { localize } from '../../../nls.js';
import { ISerializableCommandAction } from '../../action/common/action.js';
import { INativeOpenDialogOptions } from '../../dialogs/common/dialogs.js';
import { IDialogMainService } from '../../dialogs/electron-main/dialogMainService.js';
import { IEnvironmentMainService } from '../../environment/electron-main/environmentMainService.js';
import { createDecorator, IInstantiationService } from '../../instantiation/common/instantiation.js';
import { ILifecycleMainService, IRelaunchOptions } from '../../lifecycle/electron-main/lifecycleMainService.js';
import { ILogService } from '../../log/common/log.js';
import { FocusMode, ICommonNativeHostService, INativeHostOptions, INativeSystemWideKeybinding, INativeSystemWideKeybindingResult, INativeZipFile, IOpenAgentsWindowOptions, IOSProperties, IOSProxy, IOSProxyConfig, IOSStatistics, IStartTracingOptions, IToastOptions, IToastResult, PowerSaveBlockerType, SystemIdleState, ThermalState } from '../common/native.js';
import { IGlobalKeybindingsMainService } from '../../globalKeybindings/electron-main/globalKeybindingsMainService.js';
import { IProductService } from '../../product/common/productService.js';
import { IPartsSplash } from '../../theme/common/themeService.js';
import { IThemeMainService } from '../../theme/electron-main/themeMainService.js';
import { defaultWindowState, ICodeWindow } from '../../window/electron-main/window.js';
import { IColorScheme, IOpenedAuxiliaryWindow, IOpenedMainWindow, IOpenEmptyWindowOptions, IOpenWindowOptions, IPoint, IRectangle, IWindowOpenable } from '../../window/common/window.js';
import { defaultBrowserWindowOptions, IWindowsMainService, OpenContext } from '../../windows/electron-main/windows.js';
import { isWorkspaceIdentifier, toWorkspaceIdentifier } from '../../workspace/common/workspace.js';
import { IWorkspacesManagementMainService } from '../../workspaces/electron-main/workspacesManagementMainService.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { hasWSLFeatureInstalled } from '../../remote/node/wsl.js';
import { WindowProfiler } from '../../profiling/electron-main/windowProfiling.js';
import { IV8Profile } from '../../profiling/common/profiling.js';
import { IAuxiliaryWindowsMainService } from '../../auxiliaryWindow/electron-main/auxiliaryWindows.js';
import { IAuxiliaryWindow } from '../../auxiliaryWindow/electron-main/auxiliaryWindow.js';
import { CancellationError } from '../../../base/common/errors.js';
import { extract, validateZip, zip, type IFile } from '../../../base/node/zip.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { IProxyAuthService } from './auth.js';
import { AuthInfo, Credentials, IRequestService } from '../../request/common/request.js';
import { randomPath } from '../../../base/common/extpath.js';
import { CancellationToken, CancellationTokenSource } from '../../../base/common/cancellation.js';
import { AGENT_HOST_DEBUG_LOGS_MAX_ENTRIES, AGENT_HOST_DEBUG_LOGS_MAX_STAGED_BYTES } from '../../agentHost/common/agentService.js';

export interface INativeHostMainService extends AddFirstParameterToFunctions<ICommonNativeHostService, Promise<unknown> /* only methods, not events */, number | undefined /* window ID */> { }

export const INativeHostMainService = createDecorator<INativeHostMainService>('nativeHostMainService');
const MAX_MERGED_ZIP_SIZE = 16 * 1024 * 1024;

export class NativeHostMainService extends Disposable implements INativeHostMainService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IWindowsMainService private readonly windowsMainService: IWindowsMainService,
		@IAuxiliaryWindowsMainService private readonly auxiliaryWindowsMainService: IAuxiliaryWindowsMainService,
		@IDialogMainService private readonly dialogMainService: IDialogMainService,
		@ILifecycleMainService private readonly lifecycleMainService: ILifecycleMainService,
		@IEnvironmentMainService private readonly environmentMainService: IEnvironmentMainService,
		@ILogService private readonly logService: ILogService,
		@IProductService private readonly productService: IProductService,
		@IThemeMainService private readonly themeMainService: IThemeMainService,
		@IWorkspacesManagementMainService private readonly workspacesManagementMainService: IWorkspacesManagementMainService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IRequestService private readonly requestService: IRequestService,
		@IProxyAuthService private readonly proxyAuthService: IProxyAuthService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IGlobalKeybindingsMainService private readonly globalKeybindingsMainService: IGlobalKeybindingsMainService
	) {
		super();

		// Events
		{
			this.onDidOpenMainWindow = Event.map(this.windowsMainService.onDidOpenWindow, window => window.id);

			this.onDidTriggerWindowSystemContextMenu = Event.any(
				Event.map(this.windowsMainService.onDidTriggerSystemContextMenu, ({ window, x, y }) => ({ windowId: window.id, x, y })),
				Event.map(this.auxiliaryWindowsMainService.onDidTriggerSystemContextMenu, ({ window, x, y }) => ({ windowId: window.id, x, y }))
			);

			this.onDidMaximizeWindow = Event.any(
				Event.map(this.windowsMainService.onDidMaximizeWindow, window => window.id),
				Event.map(this.auxiliaryWindowsMainService.onDidMaximizeWindow, window => window.id)
			);
			this.onDidUnmaximizeWindow = Event.any(
				Event.map(this.windowsMainService.onDidUnmaximizeWindow, window => window.id),
				Event.map(this.auxiliaryWindowsMainService.onDidUnmaximizeWindow, window => window.id)
			);

			this.onDidChangeWindowFullScreen = Event.any(
				Event.map(this.windowsMainService.onDidChangeFullScreen, e => ({ windowId: e.window.id, fullscreen: e.fullscreen })),
				Event.map(this.auxiliaryWindowsMainService.onDidChangeFullScreen, e => ({ windowId: e.window.id, fullscreen: e.fullscreen }))
			);

			this.onDidChangeWindowAlwaysOnTop = Event.any(
				Event.None, // always on top is unsupported in main windows currently
				Event.map(this.auxiliaryWindowsMainService.onDidChangeAlwaysOnTop, e => ({ windowId: e.window.id, alwaysOnTop: e.alwaysOnTop }))
			);

			this.onDidBlurMainWindow = Event.filter(Event.fromNodeEventEmitter(app, 'browser-window-blur', (event, window: BrowserWindow) => window.id), windowId => !!this.windowsMainService.getWindowById(windowId));
			this.onDidFocusMainWindow = Event.any(
				Event.map(Event.filter(Event.map(this.windowsMainService.onDidChangeWindowsCount, () => this.windowsMainService.getLastActiveWindow()), window => !!window), window => window!.id),
				Event.filter(Event.fromNodeEventEmitter(app, 'browser-window-focus', (event, window: BrowserWindow) => window.id), windowId => !!this.windowsMainService.getWindowById(windowId))
			);

			this.onDidBlurMainOrAuxiliaryWindow = Event.any(
				this.onDidBlurMainWindow,
				Event.map(Event.filter(Event.fromNodeEventEmitter(app, 'browser-window-blur', (event, window: BrowserWindow) => this.auxiliaryWindowsMainService.getWindowByWebContents(window.webContents)), window => !!window), window => window!.id)
			);
			this.onDidFocusMainOrAuxiliaryWindow = Event.any(
				this.onDidFocusMainWindow,
				Event.map(Event.filter(Event.fromNodeEventEmitter(app, 'browser-window-focus', (event, window: BrowserWindow) => this.auxiliaryWindowsMainService.getWindowByWebContents(window.webContents)), window => !!window), window => window!.id)
			);

			this.onDidSuspendOS = Event.fromNodeEventEmitter(powerMonitor, 'suspend');
			this.onDidResumeOS = Event.fromNodeEventEmitter(powerMonitor, 'resume');

			// Battery power events (macOS and Windows only)
			this.onDidChangeOnBatteryPower = Event.any(
				Event.map(Event.fromNodeEventEmitter(powerMonitor, 'on-ac'), () => false),
				Event.map(Event.fromNodeEventEmitter(powerMonitor, 'on-battery'), () => true)
			);

			// Thermal state events (macOS only)
			this.onDidChangeThermalState = Event.map(
				Event.fromNodeEventEmitter<{ state: ThermalState }>(powerMonitor, 'thermal-state-change'),
				e => e.state
			);

			// Speed limit events (macOS and Windows only)
			this.onDidChangeSpeedLimit = Event.map(
				Event.fromNodeEventEmitter<{ limit: number }>(powerMonitor, 'speed-limit-change'),
				e => e.limit
			);

			// Shutdown event (Linux and macOS only)
			this.onWillShutdownOS = Event.fromNodeEventEmitter(powerMonitor, 'shutdown');

			// Screen lock events (macOS and Windows only)
			this.onDidLockScreen = Event.fromNodeEventEmitter(powerMonitor, 'lock-screen');
			this.onDidUnlockScreen = Event.fromNodeEventEmitter(powerMonitor, 'unlock-screen');

			this.onDidChangeColorScheme = this.themeMainService.onDidChangeColorScheme;

			this.onDidChangeDisplay = Event.debounce(Event.any(
				Event.filter(Event.fromNodeEventEmitter(screen, 'display-metrics-changed', (event: Electron.Event, display: Display, changedMetrics?: string[]) => changedMetrics), changedMetrics => {
					// Electron will emit 'display-metrics-changed' events even when actually
					// going fullscreen, because the dock hides. However, we do not want to
					// react on this event as there is no change in display bounds.
					return !(Array.isArray(changedMetrics) && changedMetrics.length === 1 && changedMetrics[0] === 'workArea');
				}),
				Event.fromNodeEventEmitter(screen, 'display-added'),
				Event.fromNodeEventEmitter(screen, 'display-removed')
			), () => { }, 100);
		}
	}


	//#region Properties

	get windowId(): never { throw new Error('Not implemented in electron-main'); }

	//#endregion


	//#region Events

	readonly onDidOpenMainWindow: Event<number>;

	readonly onDidTriggerWindowSystemContextMenu: Event<{ windowId: number; x: number; y: number }>;

	readonly onDidMaximizeWindow: Event<number>;
	readonly onDidUnmaximizeWindow: Event<number>;

	readonly onDidChangeWindowFullScreen: Event<{ readonly windowId: number; readonly fullscreen: boolean }>;

	readonly onDidBlurMainWindow: Event<number>;
	readonly onDidFocusMainWindow: Event<number>;

	readonly onDidBlurMainOrAuxiliaryWindow: Event<number>;
	readonly onDidFocusMainOrAuxiliaryWindow: Event<number>;

	readonly onDidChangeWindowAlwaysOnTop: Event<{ readonly windowId: number; readonly alwaysOnTop: boolean }>;

	readonly onDidSuspendOS: Event<void>;
	readonly onDidResumeOS: Event<void>;

	readonly onDidChangeOnBatteryPower: Event<boolean>;
	readonly onDidChangeThermalState: Event<ThermalState>;
	readonly onDidChangeSpeedLimit: Event<number>;
	readonly onWillShutdownOS: Event<void>;
	readonly onDidLockScreen: Event<void>;
	readonly onDidUnlockScreen: Event<void>;

	readonly onDidChangeColorScheme: Event<IColorScheme>;

	private readonly _onDidChangePassword = this._register(new Emitter<{ account: string; service: string }>());
	readonly onDidChangePassword = this._onDidChangePassword.event;

	readonly onDidChangeDisplay: Event<void>;

	//#endregion


	//#region Window

	getWindows(windowId: number | undefined, options: { includeAuxiliaryWindows: true }): Promise<Array<IOpenedMainWindow | IOpenedAuxiliaryWindow>>;
	getWindows(windowId: number | undefined, options: { includeAuxiliaryWindows: false }): Promise<Array<IOpenedMainWindow>>;
	async getWindows(windowId: number | undefined, options: { includeAuxiliaryWindows: boolean }): Promise<Array<IOpenedMainWindow | IOpenedAuxiliaryWindow>> {
		const mainWindows = this.windowsMainService.getWindows().map(window => ({
			id: window.id,
			workspace: window.openedWorkspace ?? toWorkspaceIdentifier(window.backupPath, window.isExtensionDevelopmentHost),
			title: window.win?.getTitle() ?? '',
			filename: window.getRepresentedFilename(),
			dirty: window.isDocumentEdited()
		}));

		consoleObservableLogger.debug(`getWindows(windowId=${windowId},options=${options}): mainWindows → ${mainWindows}`);
		const auxiliaryWindows = [];
		if (options.includeAuxiliaryWindows) {
			consoleObservableLogger.debug(`>>> Entering getWindows(windowId=${windowId},options=${options})`);
			auxiliaryWindows.push(...this.auxiliaryWindowsMainService.getWindows().map(window => ({
				id: window.id,
				parentId: window.parentId,
				title: window.win?.getTitle() ?? '',
				filename: window.getRepresentedFilename()
			})));
		}

		return [...mainWindows, ...auxiliaryWindows];
	}

	async getWindowCount(windowId: number | undefined): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering getWindowCount(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting getWindowCount(windowId=${windowId})`);
		return this.windowsMainService.getWindowCount();
	}

	async getActiveWindowId(windowId: number | undefined): Promise<number | undefined> {
		const activeWindow = this.windowsMainService.getFocusedWindow() || this.windowsMainService.getLastActiveWindow();
		if (activeWindow) {
			consoleObservableLogger.debug(`>>> Entering getActiveWindowId(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting getActiveWindowId(windowId=${windowId})`);
			return activeWindow.id;
		}

		return undefined;
	}

	async getActiveWindowPosition(): Promise<IRectangle | undefined> {
		const activeWindow = this.windowsMainService.getFocusedWindow() || this.windowsMainService.getLastActiveWindow();
		consoleObservableLogger.debug(`getActiveWindowPosition(): activeWindow → ${activeWindow}`);
		consoleObservableLogger.debug('>>> Entering getActiveWindowPosition()');
		if (activeWindow) {
		consoleObservableLogger.debug('<<< Exiting getActiveWindowPosition()');
			return activeWindow.getBounds();
		}
		return undefined;
	}

	async getNativeWindowHandle(fallbackWindowId: number | undefined, windowId: number): Promise<VSBuffer | undefined> {
		const window = this.windowById(windowId, fallbackWindowId);
		consoleObservableLogger.debug(`getNativeWindowHandle(fallbackWindowId=${fallbackWindowId},windowId=${windowId}): window → ${window}`);
		if (window?.win) {
			consoleObservableLogger.debug(`>>> Entering getNativeWindowHandle(fallbackWindowId=${fallbackWindowId},windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting getNativeWindowHandle(fallbackWindowId=${fallbackWindowId},windowId=${windowId})`);
			return VSBuffer.wrap(window.win.getNativeWindowHandle());
		}
		return undefined;
	}

	openWindow(windowId: number | undefined, options?: IOpenEmptyWindowOptions): Promise<void>;
	openWindow(windowId: number | undefined, toOpen: IWindowOpenable[], options?: IOpenWindowOptions): Promise<void>;
	openWindow(windowId: number | undefined, arg1?: IOpenEmptyWindowOptions | IWindowOpenable[], arg2?: IOpenWindowOptions): Promise<void> {
		if (Array.isArray(arg1)) {
			consoleObservableLogger.debug(`>>> Entering openWindow(windowId=${windowId},arg1=${arg1},arg2=${arg2})`);
		consoleObservableLogger.debug(`<<< Exiting openWindow(windowId=${windowId},arg1=${arg1},arg2=${arg2})`);
			return this.doOpenWindow(windowId, arg1, arg2);
		}

		return this.doOpenEmptyWindow(windowId, arg1);
	}

	private async doOpenWindow(windowId: number | undefined, toOpen: IWindowOpenable[], options: IOpenWindowOptions = Object.create(null)): Promise<void> {
		if (toOpen.length > 0) {
			consoleObservableLogger.debug(`>>> Entering doOpenWindow(windowId=${windowId},toOpen=${toOpen},options=${options})`);
			const windows = await this.windowsMainService.open({
				context: OpenContext.API,
				contextWindowId: windowId,
				urisToOpen: toOpen,
				cli: this.environmentMainService.args,
				forceNewWindow: options.forceNewWindow,
				forceReuseWindow: options.forceReuseWindow,
				preferNewWindow: options.preferNewWindow,
				diffMode: options.diffMode,
				mergeMode: options.mergeMode,
				addMode: options.addMode,
				removeMode: options.removeMode,
				gotoLineMode: options.gotoLineMode,
				noRecentEntry: options.noRecentEntry,
				waitMarkerFileURI: options.waitMarkerFileURI,
				remoteAuthority: options.remoteAuthority || undefined,
				forceProfile: options.forceProfile,
				forceTempProfile: options.forceTempProfile,
			});

			consoleObservableLogger.debug(`doOpenWindow(windowId=${windowId},toOpen=${toOpen},options=${options}): windows → ${windows}`);
			// Hand off a chat session to the opened window so it restores both the
			// folder and the session (e.g. the Agents window "Open in VS Code" flow).
			// Only meaningful when exactly one window is opened so the session is
			// not sent to an ambiguous target.
			const chatSessionToOpen = options.chatSessionToOpen;
			if (chatSessionToOpen && windows.length === 1) {
				windows[0].sendWhenReady('vscode:openChatSession', CancellationToken.None, URI.revive(chatSessionToOpen).toString());
				consoleObservableLogger.debug(`<<< Exiting doOpenWindow(windowId=${windowId},toOpen=${toOpen},options=${options})`);
			}
		}
	}

	private async doOpenEmptyWindow(windowId: number | undefined, options?: IOpenEmptyWindowOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering doOpenEmptyWindow(windowId=${windowId},options=${options})`);
		await this.windowsMainService.openEmptyWindow({
			context: OpenContext.API,
			contextWindowId: windowId
		}, options);
		consoleObservableLogger.debug(`<<< Exiting doOpenEmptyWindow(windowId=${windowId},options=${options})`);
	}

	async openAgentsWindow(windowId: number | undefined, options?: IOpenAgentsWindowOptions): Promise<void> {
		const windows = await this.windowsMainService.openAgentsWindow({
			context: OpenContext.API,
			contextWindowId: windowId,
			cli: this.environmentMainService.args,
		}, options?.folderUri ? URI.revive(options.folderUri) : undefined, options?.sessionResource ? URI.revive(options.sessionResource) : undefined, options?.source);
		if (windows.length > 0) {
			consoleObservableLogger.debug(`>>> Entering openAgentsWindow(windowId=${windowId},options=${options})`);
			windows[0].focus();
			consoleObservableLogger.debug(`<<< Exiting openAgentsWindow(windowId=${windowId},options=${options})`);
		}
	}

	async syncSystemWideKeybindings(windowId: number | undefined, keybindings: INativeSystemWideKeybinding[]): Promise<INativeSystemWideKeybindingResult> {
		if (typeof windowId !== 'number') {
			consoleObservableLogger.debug(`>>> Entering syncSystemWideKeybindings(windowId=${windowId},keybindings=${keybindings})`);
		consoleObservableLogger.debug(`<<< Exiting syncSystemWideKeybindings(windowId=${windowId},keybindings=${keybindings})`);
			return { failed: [] };
		}
		return this.globalKeybindingsMainService.updateKeybindings(windowId, keybindings);
	}

	async isFullScreen(windowId: number | undefined, options?: INativeHostOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering isFullScreen(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`isFullScreen(windowId=${windowId},options=${options}): window → ${window}`);
		return window?.isFullScreen ?? false;
	}

	async toggleFullScreen(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering toggleFullScreen(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`toggleFullScreen(windowId=${windowId},options=${options}): window → ${window}`);
		window?.toggleFullScreen();
		consoleObservableLogger.debug(`<<< Exiting toggleFullScreen(windowId=${windowId},options=${options})`);
	}

	async getCursorScreenPoint(windowId: number | undefined): Promise<{ readonly point: IPoint; readonly display: IRectangle }> {
		const point = screen.getCursorScreenPoint();
		const display = screen.getDisplayNearestPoint(point);

		return { point, display: display.bounds };
	}

	async isMaximized(windowId: number | undefined, options?: INativeHostOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering isMaximized(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`isMaximized(windowId=${windowId},options=${options}): window → ${window}`);
		return window?.win?.isMaximized() ?? false;
	}

	async maximizeWindow(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering maximizeWindow(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`maximizeWindow(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.maximize();
		consoleObservableLogger.debug(`<<< Exiting maximizeWindow(windowId=${windowId},options=${options})`);
	}

	async unmaximizeWindow(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering unmaximizeWindow(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`unmaximizeWindow(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.unmaximize();
		consoleObservableLogger.debug(`<<< Exiting unmaximizeWindow(windowId=${windowId},options=${options})`);
	}

	async minimizeWindow(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering minimizeWindow(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`minimizeWindow(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.minimize();
		consoleObservableLogger.debug(`<<< Exiting minimizeWindow(windowId=${windowId},options=${options})`);
	}

	async moveWindowTop(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering moveWindowTop(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`moveWindowTop(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.moveTop();
		consoleObservableLogger.debug(`<<< Exiting moveWindowTop(windowId=${windowId},options=${options})`);
	}

	async isWindowAlwaysOnTop(windowId: number | undefined, options?: INativeHostOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering isWindowAlwaysOnTop(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`isWindowAlwaysOnTop(windowId=${windowId},options=${options}): window → ${window}`);
		return window?.win?.isAlwaysOnTop() ?? false;
	}

	async toggleWindowAlwaysOnTop(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering toggleWindowAlwaysOnTop(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`toggleWindowAlwaysOnTop(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.setAlwaysOnTop(!window.win.isAlwaysOnTop());
		consoleObservableLogger.debug(`<<< Exiting toggleWindowAlwaysOnTop(windowId=${windowId},options=${options})`);
	}

	async setWindowAlwaysOnTop(windowId: number | undefined, alwaysOnTop: boolean, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setWindowAlwaysOnTop(windowId=${windowId},alwaysOnTop=${alwaysOnTop},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`setWindowAlwaysOnTop(windowId=${windowId},alwaysOnTop=${alwaysOnTop},options=${options}): window → ${window}`);
		window?.win?.setAlwaysOnTop(alwaysOnTop);
		consoleObservableLogger.debug(`<<< Exiting setWindowAlwaysOnTop(windowId=${windowId},alwaysOnTop=${alwaysOnTop},options=${options})`);
	}

	async positionWindow(windowId: number | undefined, position: IRectangle, options?: INativeHostOptions): Promise<void> {
		const window = this.windowById(options?.targetWindowId, windowId);
		if (window?.win) {
			consoleObservableLogger.debug(`>>> Entering positionWindow(windowId=${windowId},position=${position},options=${options})`);
			if (window.win.isFullScreen()) {
				const fullscreenLeftFuture = Event.toPromise(Event.once(Event.fromNodeEventEmitter(window.win, 'leave-full-screen')));
				consoleObservableLogger.debug(`positionWindow(windowId=${windowId},position=${position},options=${options}): fullscreenLeftFuture → ${fullscreenLeftFuture}`);
				window.win.setFullScreen(false);
				await fullscreenLeftFuture;
			}

			window.win.setBounds(position);
			consoleObservableLogger.debug(`<<< Exiting positionWindow(windowId=${windowId},position=${position},options=${options})`);
		}
	}

	async updateWindowControls(windowId: number | undefined, options: INativeHostOptions & { height?: number; backgroundColor?: string; foregroundColor?: string; dimmed?: boolean }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateWindowControls(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`updateWindowControls(windowId=${windowId},options=${options}): window → ${window}`);
		window?.updateWindowControls(options);
		consoleObservableLogger.debug(`<<< Exiting updateWindowControls(windowId=${windowId},options=${options})`);
	}

	async updateWindowAccentColor(windowId: number | undefined, color: 'default' | 'off' | string, inactiveColor: string | undefined): Promise<void> {
		if (!isWindows) {
			consoleObservableLogger.debug(`>>> Entering updateWindowAccentColor(windowId=${windowId},color=${color},inactiveColor=${inactiveColor})`);
			consoleObservableLogger.debug(`<<< Exiting updateWindowAccentColor(windowId=${windowId},color=${color},inactiveColor=${inactiveColor})`);
			return; // windows only
		}

		const window = this.windowById(windowId);
		consoleObservableLogger.debug(`updateWindowAccentColor(windowId=${windowId},color=${color},inactiveColor=${inactiveColor}): window → ${window}`);
		if (!window) {
			return;
		}

		let activeWindowAccentColor: string | boolean | null;
		let inactiveWindowAccentColor: string | boolean | null;

		if (color === 'default') {
			activeWindowAccentColor = null;
			inactiveWindowAccentColor = null;
		} else if (color === 'off') {
			activeWindowAccentColor = false;
			inactiveWindowAccentColor = false;
		} else {
			activeWindowAccentColor = color;
			inactiveWindowAccentColor = inactiveColor ?? color;
		}

		const windows = [window];
		for (const auxiliaryWindow of this.auxiliaryWindowsMainService.getWindows()) {
			if (auxiliaryWindow.parentId === windowId) {
				windows.push(auxiliaryWindow);
			}
		}

		for (const window of windows) {
			window.win?.setAccentColor(window.win.isFocused() ? activeWindowAccentColor : inactiveWindowAccentColor);
		}
	}

	async focusWindow(windowId: number | undefined, options?: INativeHostOptions & { mode?: FocusMode }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focusWindow(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`focusWindow(windowId=${windowId},options=${options}): window → ${window}`);
		window?.focus({ mode: options?.mode ?? FocusMode.Transfer });
		consoleObservableLogger.debug(`<<< Exiting focusWindow(windowId=${windowId},options=${options})`);
	}

	async setMinimumSize(windowId: number | undefined, width: number | undefined, height: number | undefined): Promise<void> {
		const window = this.codeWindowById(windowId);
		if (window?.win) {
			consoleObservableLogger.debug(`>>> Entering setMinimumSize(windowId=${windowId},width=${width},height=${height})`);
			const [windowWidth, windowHeight] = window.win.getSize();
			const [minWindowWidth, minWindowHeight] = window.win.getMinimumSize();
			const [newMinWindowWidth, newMinWindowHeight] = [width ?? minWindowWidth, height ?? minWindowHeight];
			const [newWindowWidth, newWindowHeight] = [Math.max(windowWidth, newMinWindowWidth), Math.max(windowHeight, newMinWindowHeight)];

			if (minWindowWidth !== newMinWindowWidth || minWindowHeight !== newMinWindowHeight) {
				window.win.setMinimumSize(newMinWindowWidth, newMinWindowHeight);
			}
			if (windowWidth !== newWindowWidth || windowHeight !== newWindowHeight) {
				window.win.setSize(newWindowWidth, newWindowHeight);
				consoleObservableLogger.debug(`<<< Exiting setMinimumSize(windowId=${windowId},width=${width},height=${height})`);
			}
		}
	}

	async saveWindowSplash(windowId: number | undefined, splash: IPartsSplash): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering saveWindowSplash(windowId=${windowId},splash=${splash})`);
		const window = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`saveWindowSplash(windowId=${windowId},splash=${splash}): window → ${window}`);

		this.themeMainService.saveWindowSplash(windowId, window?.openedWorkspace, splash);
		consoleObservableLogger.debug(`<<< Exiting saveWindowSplash(windowId=${windowId},splash=${splash})`);
	}

	async setBackgroundThrottling(windowId: number | undefined, allowed: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setBackgroundThrottling(windowId=${windowId},allowed=${allowed})`);
		const window = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`setBackgroundThrottling(windowId=${windowId},allowed=${allowed}): window → ${window}`);

		this.logService.trace(`Setting background throttling for window ${windowId} to '${allowed}'`);

		window?.win?.webContents?.setBackgroundThrottling(allowed);
		consoleObservableLogger.debug(`<<< Exiting setBackgroundThrottling(windowId=${windowId},allowed=${allowed})`);
	}

	//#endregion


	//#region macOS Shell Command

	async installShellCommand(windowId: number | undefined): Promise<void> {
		const { source, target } = await this.getShellCommandLink();

		// Only install unless already existing
		try {
			const { symbolicLink } = await SymlinkSupport.stat(source);
			if (symbolicLink && !symbolicLink.dangling) {
				consoleObservableLogger.debug(`>>> Entering installShellCommand(windowId=${windowId})`);
				const linkTargetRealPath = await Promises.realpath(source);
				if (target === linkTargetRealPath) {
					consoleObservableLogger.debug(`installShellCommand(windowId=${windowId}): linkTargetRealPath → ${linkTargetRealPath}`);
					return;
				consoleObservableLogger.error(`Exception in installShellCommand(windowId=${windowId}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting installShellCommand(windowId=${windowId})`);
				}
			}
		} catch (error) {
			if (error.code !== 'ENOENT') {
				throw error; // throw on any error but file not found
			}
		}

		await this.installShellCommandWithPrivileges(windowId, source, target);
	}

	private async installShellCommandWithPrivileges(windowId: number | undefined, source: string, target: string): Promise<void> {
		const { response } = await this.showMessageBox(windowId, {
			type: 'info',
			message: localize('warnEscalation', "{0} will now prompt with 'osascript' for Administrator privileges to install the shell command.", this.productService.nameShort),
			buttons: [
				localize({ key: 'ok', comment: ['&& denotes a mnemonic'] }, "&&OK"),
				localize('cancel', "Cancel")
			]
		});

		if (response === 1 /* Cancel */) {
			consoleObservableLogger.debug(`>>> Entering installShellCommandWithPrivileges(windowId=${windowId},source=${source},target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting installShellCommandWithPrivileges(windowId=${windowId},source=${source},target=${target})`);
			throw new CancellationError();
		}

		try {
			const command = `osascript -e "do shell script \\"mkdir -p /usr/local/bin && ln -sf \'${target}\' \'${source}\'\\" with administrator privileges"`;
			consoleObservableLogger.debug(`installShellCommandWithPrivileges(windowId=${windowId},source=${source},target=${target}): command → ${command}`);
			await promisify(exec)(command);
		} catch (error) {
			throw new Error(localize('cantCreateBinFolder', "Unable to install the shell command '{0}'.", source));
		}
	}

	async uninstallShellCommand(windowId: number | undefined): Promise<void> {
		const { source } = await this.getShellCommandLink();

		try {
			await fs.promises.unlink(source);
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering uninstallShellCommand(windowId=${windowId})`);
			switch (error.code) {
				case 'EACCES': {
					const { response } = await this.showMessageBox(windowId, {
						type: 'info',
						message: localize('warnEscalationUninstall', "{0} will now prompt with 'osascript' for Administrator privileges to uninstall the shell command.", this.productService.nameShort),
						buttons: [
							localize({ key: 'ok', comment: ['&& denotes a mnemonic'] }, "&&OK"),
							localize('cancel', "Cancel")
						]
					});

					if (response === 1 /* Cancel */) {
						throw new CancellationError();
					}

					try {
						const command = `osascript -e "do shell script \\"rm \'${source}\'\\" with administrator privileges"`;
						consoleObservableLogger.debug(`uninstallShellCommand(windowId=${windowId}): command → ${command}`);
						await promisify(exec)(command);
					} catch (error) {
						throw new Error(localize('cantUninstall', "Unable to uninstall the shell command '{0}'.", source));
					}
					break;
				}
				case 'ENOENT':
					break; // ignore file not found
				default:
					throw error;
			consoleObservableLogger.debug(`<<< Exiting uninstallShellCommand(windowId=${windowId})`);
			}
		}
	}

	private async getShellCommandLink(): Promise<{ readonly source: string; readonly target: string }> {
		const target = resolve(this.environmentMainService.appRoot, 'bin', 'code');
		const source = `/usr/local/bin/${this.productService.applicationName}`;

		// Ensure source exists
		const sourceExists = await Promises.exists(target);
		if (!sourceExists) {
			throw new Error(localize('sourceMissing', "Unable to find shell script in '{0}'", target));
		}

		return { source, target };
	}

	//#endregion

	//#region Dialog

	async showMessageBox(windowId: number | undefined, options: MessageBoxOptions & INativeHostOptions): Promise<MessageBoxReturnValue> {
		consoleObservableLogger.debug(`>>> Entering showMessageBox(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`showMessageBox(windowId=${windowId},options=${options}): window → ${window}`);
		consoleObservableLogger.debug(`<<< Exiting showMessageBox(windowId=${windowId},options=${options})`);
		return this.dialogMainService.showMessageBox(options, window?.win ?? undefined);
	}

	async showSaveDialog(windowId: number | undefined, options: SaveDialogOptions & INativeHostOptions): Promise<SaveDialogReturnValue> {
		consoleObservableLogger.debug(`>>> Entering showSaveDialog(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`showSaveDialog(windowId=${windowId},options=${options}): window → ${window}`);
		consoleObservableLogger.debug(`<<< Exiting showSaveDialog(windowId=${windowId},options=${options})`);
		return this.dialogMainService.showSaveDialog(options, window?.win ?? undefined);
	}

	async showOpenDialog(windowId: number | undefined, options: OpenDialogOptions & INativeHostOptions): Promise<OpenDialogReturnValue> {
		consoleObservableLogger.debug(`>>> Entering showOpenDialog(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`showOpenDialog(windowId=${windowId},options=${options}): window → ${window}`);
		consoleObservableLogger.debug(`<<< Exiting showOpenDialog(windowId=${windowId},options=${options})`);
		return this.dialogMainService.showOpenDialog(options, window?.win ?? undefined);
	}

	async pickFileFolderAndOpen(windowId: number | undefined, options: INativeOpenDialogOptions): Promise<void> {
		const paths = await this.dialogMainService.pickFileFolder(options);
		if (paths) {
			consoleObservableLogger.debug(`>>> Entering pickFileFolderAndOpen(windowId=${windowId},options=${options})`);
			await this.doOpenPicked(await Promise.all(paths.map(async path => (await SymlinkSupport.existsDirectory(path)) ? { folderUri: URI.file(path) } : { fileUri: URI.file(path) })), options, windowId);
			consoleObservableLogger.debug(`<<< Exiting pickFileFolderAndOpen(windowId=${windowId},options=${options})`);
		}
	}

	async pickFolderAndOpen(windowId: number | undefined, options: INativeOpenDialogOptions): Promise<void> {
		const paths = await this.dialogMainService.pickFolder(options);
		if (paths) {
			consoleObservableLogger.debug(`>>> Entering pickFolderAndOpen(windowId=${windowId},options=${options})`);
			await this.doOpenPicked(paths.map(path => ({ folderUri: URI.file(path) })), options, windowId);
			consoleObservableLogger.debug(`<<< Exiting pickFolderAndOpen(windowId=${windowId},options=${options})`);
		}
	}

	async pickFileAndOpen(windowId: number | undefined, options: INativeOpenDialogOptions): Promise<void> {
		const paths = await this.dialogMainService.pickFile(options);
		if (paths) {
			consoleObservableLogger.debug(`>>> Entering pickFileAndOpen(windowId=${windowId},options=${options})`);
			await this.doOpenPicked(paths.map(path => ({ fileUri: URI.file(path) })), options, windowId);
			consoleObservableLogger.debug(`<<< Exiting pickFileAndOpen(windowId=${windowId},options=${options})`);
		}
	}

	async pickWorkspaceAndOpen(windowId: number | undefined, options: INativeOpenDialogOptions): Promise<void> {
		const paths = await this.dialogMainService.pickWorkspace(options);
		if (paths) {
			consoleObservableLogger.debug(`>>> Entering pickWorkspaceAndOpen(windowId=${windowId},options=${options})`);
			await this.doOpenPicked(paths.map(path => ({ workspaceUri: URI.file(path) })), options, windowId);
			consoleObservableLogger.debug(`<<< Exiting pickWorkspaceAndOpen(windowId=${windowId},options=${options})`);
		}
	}

	private async doOpenPicked(openable: IWindowOpenable[], options: INativeOpenDialogOptions, windowId: number | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering doOpenPicked(openable=${openable},options=${options},windowId=${windowId})`);
		await this.windowsMainService.open({
			context: OpenContext.DIALOG,
			contextWindowId: windowId,
			cli: this.environmentMainService.args,
			urisToOpen: openable,
			forceNewWindow: options.forceNewWindow,
			/* remoteAuthority will be determined based on openable */
		});
		consoleObservableLogger.debug(`<<< Exiting doOpenPicked(openable=${openable},options=${options},windowId=${windowId})`);
	}

	//#endregion


	//#region OS

	async showItemInFolder(windowId: number | undefined, path: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering showItemInFolder(windowId=${windowId},path=${path})`);
		shell.showItemInFolder(path);
		consoleObservableLogger.debug(`<<< Exiting showItemInFolder(windowId=${windowId},path=${path})`);
	}

	async setRepresentedFilename(windowId: number | undefined, path: string, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setRepresentedFilename(windowId=${windowId},path=${path},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`setRepresentedFilename(windowId=${windowId},path=${path},options=${options}): window → ${window}`);
		window?.setRepresentedFilename(path);
		consoleObservableLogger.debug(`<<< Exiting setRepresentedFilename(windowId=${windowId},path=${path},options=${options})`);
	}

	async setDocumentEdited(windowId: number | undefined, edited: boolean, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setDocumentEdited(windowId=${windowId},edited=${edited},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`setDocumentEdited(windowId=${windowId},edited=${edited},options=${options}): window → ${window}`);
		window?.setDocumentEdited(edited);
		consoleObservableLogger.debug(`<<< Exiting setDocumentEdited(windowId=${windowId},edited=${edited},options=${options})`);
	}

	async openExternal(windowId: number | undefined, url: string, defaultApplication?: string): Promise<boolean> {
		this.environmentMainService.unsetSnapExportedVariables();
		try {
			if (matchesSomeScheme(url, Schemas.http, Schemas.https)) {
				consoleObservableLogger.debug(`>>> Entering openExternal(windowId=${windowId},url=${url},defaultApplication=${defaultApplication})`);
				consoleObservableLogger.debug(`<<< Exiting openExternal(windowId=${windowId},url=${url},defaultApplication=${defaultApplication})`);
				this.openExternalBrowser(windowId, url, defaultApplication);
			} else {
				this.doOpenShellExternal(windowId, url);
			}
		} finally {
			this.environmentMainService.restoreSnapExportedVariables();
		}

		return true;
	}

	private async openExternalBrowser(windowId: number | undefined, url: string, defaultApplication?: string): Promise<void> {
		const configuredBrowser = defaultApplication ?? this.configurationService.getValue<string>('workbench.externalBrowser');
		consoleObservableLogger.debug(`openExternalBrowser(windowId=${windowId},url=${url},defaultApplication=${defaultApplication}): configuredBrowser → ${configuredBrowser}`);
		if (!configuredBrowser) {
			consoleObservableLogger.debug(`>>> Entering openExternalBrowser(windowId=${windowId},url=${url},defaultApplication=${defaultApplication})`);
			consoleObservableLogger.debug(`<<< Exiting openExternalBrowser(windowId=${windowId},url=${url},defaultApplication=${defaultApplication})`);
			return this.doOpenShellExternal(windowId, url);
		}

		if (configuredBrowser.includes(posix.sep) || configuredBrowser.includes(win32.sep)) {
			const browserPathExists = await Promises.exists(configuredBrowser);
			consoleObservableLogger.debug(`openExternalBrowser(windowId=${windowId},url=${url},defaultApplication=${defaultApplication}): browserPathExists → ${browserPathExists}`);
			if (!browserPathExists) {
				this.logService.error(`Configured external browser path does not exist: ${configuredBrowser}`);
				return this.doOpenShellExternal(windowId, url);
			}
		}

		try {
			const { default: open, apps } = await import('open');
			const res = await open(url, {
				app: {
					// Use `open.apps` helper to allow cross-platform browser
					// aliases to be looked up properly. Fallback to the
					// configured value if not found.
					name: Object.hasOwn(apps, configuredBrowser) ? apps[(configuredBrowser as keyof typeof apps)] : configuredBrowser
				}
			});

			if (!isWindows) {
				// On Linux/macOS, listen to stderr and treat that as failure
				// for opening the browser to fallback to the default.
				// On Windows, unfortunately PowerShell seems to always write
				// to stderr so we cannot use it there
				// (see also https://github.com/microsoft/vscode/issues/230636)
				res.stderr?.once('data', (data: Buffer) => {
					this.logService.error(`Error openening external URL '${url}' using browser '${configuredBrowser}': ${data.toString()}`);
					return this.doOpenShellExternal(windowId, url);
				});
			}
		} catch (error) {
			this.logService.error(`Unable to open external URL '${url}' using browser '${configuredBrowser}' due to ${error}.`);
			return this.doOpenShellExternal(windowId, url);
		}
	}

	private async doOpenShellExternal(windowId: number | undefined, url: string): Promise<void> {
		try {
			await shell.openExternal(url);
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering doOpenShellExternal(windowId=${windowId},url=${url})`);
			let isLink: boolean;
			let message: string;
			if (matchesSomeScheme(url, Schemas.http, Schemas.https)) {
				isLink = true;
				message = localize('openExternalErrorLinkMessage', "An error occurred opening a link in your default browser.");
			} else {
				isLink = false;
				message = localize('openExternalProgramErrorMessage', "An error occurred opening an external program.");
			}

			const { response } = await this.dialogMainService.showMessageBox({
				type: 'error',
				message,
				detail: error.message,
				buttons: isLink ? [
					localize({ key: 'copyLink', comment: ['&& denotes a mnemonic'] }, "&&Copy Link"),
					localize('cancel', "Cancel")
				] : [
					localize({ key: 'ok', comment: ['&& denotes a mnemonic'] }, "&&OK")
				]
			}, this.windowById(windowId)?.win ?? undefined);

			if (response === 1 /* Cancel */) {
				return;
			}

			consoleObservableLogger.debug(`<<< Exiting doOpenShellExternal(windowId=${windowId},url=${url})`);
			this.writeClipboardText(windowId, url);
		}
	}

	moveItemToTrash(windowId: number | undefined, fullPath: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering moveItemToTrash(windowId=${windowId},fullPath=${fullPath})`);
		consoleObservableLogger.debug(`<<< Exiting moveItemToTrash(windowId=${windowId},fullPath=${fullPath})`);
		return shell.trashItem(fullPath);
	}

	async getMediaAccessStatus(windowId: number | undefined, mediaType: 'microphone' | 'camera' | 'screen'): Promise<'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown'> {
		// systemPreferences.getMediaAccessStatus is implemented on macOS only.
		// On Linux and Windows there's no per-app screen-recording permission
		// concept; the OS handles capture without an app-level gate, so report
		// 'granted' so the renderer can proceed straight to getDisplayMedia.
		if (isMacintosh) {
			return systemPreferences.getMediaAccessStatus(mediaType);
		}
		return 'granted';
	}

	async isAdmin(): Promise<boolean> {
		let isAdmin: boolean;
		if (isWindows) {
			consoleObservableLogger.debug('>>> Entering isAdmin()');
			consoleObservableLogger.debug('<<< Exiting isAdmin()');
			isAdmin = (await import('native-is-elevated')).default();
		} else {
			isAdmin = process.getuid?.() === 0;
		}

		return isAdmin;
	}

	async writeElevated(windowId: number | undefined, source: URI, target: URI, options?: { unlock?: boolean }): Promise<void> {
		const sudoPrompt = await import('@vscode/sudo-prompt');
		consoleObservableLogger.debug(`writeElevated(windowId=${windowId},source=${source},target=${target},options=${options}): sudoPrompt → ${sudoPrompt}`);

		const argsFile = randomPath(this.environmentMainService.userDataPath, 'code-elevated');
		consoleObservableLogger.debug(`writeElevated(windowId=${windowId},source=${source},target=${target},options=${options}): argsFile → ${argsFile}`);
		await Promises.writeFile(argsFile, JSON.stringify({ source: source.fsPath, target: target.fsPath }));

		try {
			await new Promise<void>((resolve, reject) => {
				consoleObservableLogger.debug(`>>> Entering writeElevated(windowId=${windowId},source=${source},target=${target},options=${options})`);
				const sudoCommand: string[] = [`"${this.cliPath}"`];
				if (options?.unlock) {
					sudoCommand.push('--file-chmod');
				}

				sudoCommand.push('--file-write', `"${argsFile}"`);

				const promptOptions = {
					name: this.productService.nameLong.replace('-', ''),
					icns: (isMacintosh && this.environmentMainService.isBuilt) ? join(dirname(this.environmentMainService.appRoot), `${this.productService.nameShort}.icns`) : undefined
				};

				this.logService.trace(`[sudo-prompt] running command: ${sudoCommand.join(' ')}`);

				sudoPrompt.exec(sudoCommand.join(' '), promptOptions, (error?, stdout?, stderr?) => {
					if (stdout) {
						this.logService.trace(`[sudo-prompt] received stdout: ${stdout}`);
					}

					if (stderr) {
						this.logService.error(`[sudo-prompt] received stderr: ${stderr}`);
					}

					if (error) {
						reject(error);
					} else {
						resolve(undefined);
					}
				consoleObservableLogger.debug(`<<< Exiting writeElevated(windowId=${windowId},source=${source},target=${target},options=${options})`);
				});
			});
		} finally {
			await fs.promises.unlink(argsFile);
		}
	}

	async isRunningUnderARM64Translation(): Promise<boolean> {
		if (isLinux || isWindows) {
			consoleObservableLogger.debug('>>> Entering isRunningUnderARM64Translation()');
		consoleObservableLogger.debug('<<< Exiting isRunningUnderARM64Translation()');
			return false;
		}

		return app.runningUnderARM64Translation;
	}

	@memoize
	private get cliPath(): string {

		// Windows
		if (isWindows) {
			if (this.environmentMainService.isBuilt) {
				return join(dirname(process.execPath), 'bin', `${this.productService.applicationName}.cmd`);
			}

			return join(this.environmentMainService.appRoot, 'scripts', 'code-cli.bat');
		}

		// Linux
		if (isLinux) {
			if (this.environmentMainService.isBuilt) {
				return join(dirname(process.execPath), 'bin', `${this.productService.applicationName}`);
			}

			return join(this.environmentMainService.appRoot, 'scripts', 'code-cli.sh');
		}

		// macOS
		if (this.environmentMainService.isBuilt) {
			return join(this.environmentMainService.appRoot, 'bin', 'code');
		}

		return join(this.environmentMainService.appRoot, 'scripts', 'code-cli.sh');
	}

	async getOSStatistics(): Promise<IOSStatistics> {
		consoleObservableLogger.debug('>>> Entering getOSStatistics()');
		consoleObservableLogger.debug('<<< Exiting getOSStatistics()');
		return {
			totalmem: totalmem(),
			freemem: freemem(),
			loadavg: loadavg()
		};
	}

	async getOSProperties(): Promise<IOSProperties> {
		consoleObservableLogger.debug('>>> Entering getOSProperties()');
		consoleObservableLogger.debug('<<< Exiting getOSProperties()');
		return {
			arch: arch(),
			platform: platform(),
			release: release(),
			type: type(),
			cpus: cpus()
		};
	}

	async getOSVirtualMachineHint(): Promise<number> {
		consoleObservableLogger.debug('>>> Entering getOSVirtualMachineHint()');
		consoleObservableLogger.debug('<<< Exiting getOSVirtualMachineHint()');
		return virtualMachineHint.value();
	}

	async getOSColorScheme(): Promise<IColorScheme> {
		consoleObservableLogger.debug('>>> Entering getOSColorScheme()');
		consoleObservableLogger.debug('<<< Exiting getOSColorScheme()');
		return this.themeMainService.getColorScheme();
	}

	// WSL
	async hasWSLFeatureInstalled(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering hasWSLFeatureInstalled()');
		consoleObservableLogger.debug('<<< Exiting hasWSLFeatureInstalled()');
		return isWindows && hasWSLFeatureInstalled();
	}

	//#endregion


	//#region Screenshots

	async getScreenshot(windowId: number | undefined, rect?: IRectangle, options?: INativeHostOptions): Promise<VSBuffer | undefined> {
		consoleObservableLogger.debug(`>>> Entering getScreenshot(windowId=${windowId},rect=${rect},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`getScreenshot(windowId=${windowId},rect=${rect},options=${options}): window → ${window}`);
		const captured = await window?.win?.webContents.capturePage(rect);
		consoleObservableLogger.debug(`getScreenshot(windowId=${windowId},rect=${rect},options=${options}): captured → ${captured}`);

		const buf = captured?.toJPEG(95);
		consoleObservableLogger.debug(`getScreenshot(windowId=${windowId},rect=${rect},options=${options}): buf → ${buf}`);
		return buf && VSBuffer.wrap(buf);
	}

	//#endregion


	//#region GitHub mobile upload API

	async uploadFileViaMobileApi(_windowId: number | undefined, token: string, repoId: string, fileName: string, fileBytes: VSBuffer, contentType: string): Promise<{ fileName: string; assetUrl: string; contentType: string }> {
		const { net } = await import('electron');

		// Step 1: Get upload policy
		const policyResponse = await net.fetch('https://api.github.com/mobile/upload/policy', {
			method: 'POST',
			headers: {
				'Authorization': `Bearer ${token}`,
				'Content-Type': 'application/json',
				'Accept': 'application/json',
			},
			body: JSON.stringify({
				name: fileName,
				size: fileBytes.byteLength,
				content_type: contentType,
				repository_id: parseInt(repoId, 10),
			}),
		});
		if (!policyResponse.ok) {
			const text = await policyResponse.text();
			throw new Error(`Policy request failed ${policyResponse.status}: ${text.substring(0, 300)}`);
		}
		const policy = await policyResponse.json();
		const asset = policy.asset as Record<string, unknown>;

		// Step 2: Upload to S3 (uses net.fetch which bypasses CORS)
		const formFields = policy.form as Record<string, string>;
		const boundary = `----VSCodeUpload${Date.now()}`;
		let multipartBody = '';
		for (const [key, value] of Object.entries(formFields)) {
			multipartBody += `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
		}
		// Sanitize the filename for multipart header safety: strip CR/LF (which would
		// terminate the header / inject extra fields) and escape backslashes and double
		// quotes (RFC 2616 quoted-string semantics).
		const safeName = String(asset.name).replace(/[\r\n]+/g, ' ').replace(/[\\"]/g, '_');
		multipartBody += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${contentType}\r\n\r\n`;
		const epilogue = `\r\n--${boundary}--\r\n`;

		const preambleBytes = Buffer.from(multipartBody, 'utf-8');
		const epilogueBytes = Buffer.from(epilogue, 'utf-8');
		// Pass fileBytes.buffer (Uint8Array) directly to Buffer.concat instead of wrapping
		// in Buffer.from(...) which would force an extra full-size copy of the payload.
		const bodyBuffer = Buffer.concat([preambleBytes, fileBytes.buffer, epilogueBytes]);

		const s3Response = await net.fetch(policy.upload_url as string, {
			method: 'POST',
			headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
			body: bodyBuffer,
		});
		if (s3Response.status !== 204 && s3Response.status !== 201) {
			const text = await s3Response.text();
			throw new Error(`S3 upload failed ${s3Response.status}: ${text.substring(0, 300)}`);
		}

		// Step 3: Confirm upload
		const confirmResponse = await net.fetch(`https://api.github.com${policy.asset_upload_url}`, {
			method: 'PUT',
			headers: {
				'Authorization': `Bearer ${token}`,
				'Accept': 'application/json',
			},
		});
		if (!confirmResponse.ok) {
			const text = await confirmResponse.text();
			throw new Error(`Asset upload confirmation failed ${confirmResponse.status}: ${text.substring(0, 300)}`);
		}

		return { fileName, assetUrl: asset.href as string, contentType };
	}

	//#endregion


	//#region Process

	async getProcessId(windowId: number | undefined): Promise<number | undefined> {
		consoleObservableLogger.debug(`>>> Entering getProcessId(windowId=${windowId})`);
		const window = this.windowById(undefined, windowId);
		consoleObservableLogger.debug(`getProcessId(windowId=${windowId}): window → ${window}`);
		return window?.win?.webContents.getOSProcessId();
	}

	async killProcess(windowId: number | undefined, pid: number, code: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering killProcess(windowId=${windowId},pid=${pid},code=${code})`);
		process.kill(pid, code);
		consoleObservableLogger.debug(`<<< Exiting killProcess(windowId=${windowId},pid=${pid},code=${code})`);
	}

	//#endregion


	//#region Clipboard

	async readClipboardText(windowId: number | undefined, type?: 'selection' | 'clipboard'): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering readClipboardText(windowId=${windowId},type=${type})`);
		this.logService.trace(`readClipboardText in window ${windowId} with type:`, type);
		const clipboardText = clipboard.readText(type);
		consoleObservableLogger.debug(`readClipboardText(windowId=${windowId},type=${type}): clipboardText → ${clipboardText}`);
		this.logService.trace(`clipboardText.length :`, clipboardText.length);
		consoleObservableLogger.debug(`<<< Exiting readClipboardText(windowId=${windowId},type=${type})`);
		return clipboardText;
	}

	async triggerPaste(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering triggerPaste(windowId=${windowId},options=${options})`);
		this.logService.trace(`Triggering paste in window ${windowId} with options:`, options);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`triggerPaste(windowId=${windowId},options=${options}): window → ${window}`);
		return window?.win?.webContents.paste() ?? Promise.resolve();
	}

	async readImage(): Promise<Uint8Array> {
		consoleObservableLogger.debug('>>> Entering readImage()');
		consoleObservableLogger.debug('<<< Exiting readImage()');
		return clipboard.readImage().toPNG();
	}

	async writeClipboardText(windowId: number | undefined, text: string, type?: 'selection' | 'clipboard'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeClipboardText(windowId=${windowId},text=${text},type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting writeClipboardText(windowId=${windowId},text=${text},type=${type})`);
		return clipboard.writeText(text, type);
	}

	async readClipboardFindText(windowId: number | undefined,): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering readClipboardFindText(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting readClipboardFindText(windowId=${windowId})`);
		return clipboard.readFindText();
	}

	async writeClipboardFindText(windowId: number | undefined, text: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeClipboardFindText(windowId=${windowId},text=${text})`);
		consoleObservableLogger.debug(`<<< Exiting writeClipboardFindText(windowId=${windowId},text=${text})`);
		return clipboard.writeFindText(text);
	}

	async writeClipboardBuffer(windowId: number | undefined, format: string, buffer: VSBuffer, type?: 'selection' | 'clipboard'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeClipboardBuffer(windowId=${windowId},format=${format},buffer=${buffer},type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting writeClipboardBuffer(windowId=${windowId},format=${format},buffer=${buffer},type=${type})`);
		return clipboard.writeBuffer(format, Buffer.from(buffer.buffer), type);
	}

	async readClipboardBuffer(windowId: number | undefined, format: string): Promise<VSBuffer> {
		consoleObservableLogger.debug(`>>> Entering readClipboardBuffer(windowId=${windowId},format=${format})`);
		consoleObservableLogger.debug(`<<< Exiting readClipboardBuffer(windowId=${windowId},format=${format})`);
		return VSBuffer.wrap(clipboard.readBuffer(format));
	}

	async hasClipboard(windowId: number | undefined, format: string, type?: 'selection' | 'clipboard'): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering hasClipboard(windowId=${windowId},format=${format},type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting hasClipboard(windowId=${windowId},format=${format},type=${type})`);
		return clipboard.has(format, type);
	}

	//#endregion


	//#region macOS Touchbar

	async newWindowTab(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering newWindowTab()');
		await this.windowsMainService.open({
			context: OpenContext.API,
			cli: this.environmentMainService.args,
			forceNewTabbedWindow: true,
			forceEmpty: true,
			remoteAuthority: this.environmentMainService.args.remote || undefined
		});
		consoleObservableLogger.debug('<<< Exiting newWindowTab()');
	}

	async showPreviousWindowTab(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering showPreviousWindowTab()');
		Menu.sendActionToFirstResponder('selectPreviousTab:');
		consoleObservableLogger.debug('<<< Exiting showPreviousWindowTab()');
	}

	async showNextWindowTab(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering showNextWindowTab()');
		Menu.sendActionToFirstResponder('selectNextTab:');
		consoleObservableLogger.debug('<<< Exiting showNextWindowTab()');
	}

	async moveWindowTabToNewWindow(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering moveWindowTabToNewWindow()');
		Menu.sendActionToFirstResponder('moveTabToNewWindow:');
		consoleObservableLogger.debug('<<< Exiting moveWindowTabToNewWindow()');
	}

	async mergeAllWindowTabs(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering mergeAllWindowTabs()');
		Menu.sendActionToFirstResponder('mergeAllWindows:');
		consoleObservableLogger.debug('<<< Exiting mergeAllWindowTabs()');
	}

	async toggleWindowTabsBar(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering toggleWindowTabsBar()');
		Menu.sendActionToFirstResponder('toggleTabBar:');
		consoleObservableLogger.debug('<<< Exiting toggleWindowTabsBar()');
	}

	async updateTouchBar(windowId: number | undefined, items: ISerializableCommandAction[][]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateTouchBar(windowId=${windowId},items=${items})`);
		const window = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`updateTouchBar(windowId=${windowId},items=${items}): window → ${window}`);
		window?.updateTouchBar(items);
		consoleObservableLogger.debug(`<<< Exiting updateTouchBar(windowId=${windowId},items=${items})`);
	}

	//#endregion


	//#region Lifecycle

	async notifyReady(windowId: number | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering notifyReady(windowId=${windowId})`);
		const window = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`notifyReady(windowId=${windowId}): window → ${window}`);
		window?.setReady();
		consoleObservableLogger.debug(`<<< Exiting notifyReady(windowId=${windowId})`);
	}

	async relaunch(windowId: number | undefined, options?: IRelaunchOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering relaunch(windowId=${windowId},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting relaunch(windowId=${windowId},options=${options})`);
		return this.lifecycleMainService.relaunch(options);
	}

	async reload(windowId: number | undefined, options?: { disableExtensions?: boolean }): Promise<void> {
		const window = this.codeWindowById(windowId);
		if (window) {
		consoleObservableLogger.debug(`>>> Entering reload(windowId=${windowId},options=${options})`);

			// Special case: support `transient` workspaces by preventing
			// the reload and rather go back to an empty window. Transient
			// workspaces should never restore, even when the user wants
			// to reload.
			// For: https://github.com/microsoft/vscode/issues/119695
			if (isWorkspaceIdentifier(window.openedWorkspace)) {
				const configPath = window.openedWorkspace.configPath;
				if (configPath.scheme === Schemas.file) {
					const workspace = await this.workspacesManagementMainService.resolveLocalWorkspace(configPath);
					if (workspace?.transient) {
						return this.openWindow(window.id, { forceReuseWindow: true });
					}
				}
			}

			// Proceed normally to reload the window
			consoleObservableLogger.debug(`<<< Exiting reload(windowId=${windowId},options=${options})`);
			return this.lifecycleMainService.reload(window, options?.disableExtensions !== undefined ? { _: [], 'disable-extensions': options.disableExtensions } : undefined);
		}
	}

	async closeWindow(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering closeWindow(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`closeWindow(windowId=${windowId},options=${options}): window → ${window}`);
		return window?.win?.close();
	}

	async quit(windowId: number | undefined): Promise<void> {

		// If the user selected to exit from an extension development host window, do not quit, but just
		// close the window unless this is the last window that is opened.
		const window = this.windowsMainService.getLastActiveWindow();
		consoleObservableLogger.debug(`quit(windowId=${windowId}): window → ${window}`);
		if (window?.isExtensionDevelopmentHost && this.windowsMainService.getWindowCount() > 1 && window.win) {
			consoleObservableLogger.debug(`>>> Entering quit(windowId=${windowId})`);
			consoleObservableLogger.debug(`<<< Exiting quit(windowId=${windowId})`);
			window.win.close();
		}

		// Otherwise: normal quit
		else {
			this.lifecycleMainService.quit();
		}
	}

	async exit(windowId: number | undefined, code: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering exit(windowId=${windowId},code=${code})`);
		await this.lifecycleMainService.kill(code);
		consoleObservableLogger.debug(`<<< Exiting exit(windowId=${windowId},code=${code})`);
	}

	//#endregion


	//#region Connectivity

	async resolveProxy(windowId: number | undefined, url: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering resolveProxy(windowId=${windowId},url=${url})`);
		const window = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`resolveProxy(windowId=${windowId},url=${url}): window → ${window}`);
		const session = window?.win?.webContents?.session;

		consoleObservableLogger.debug(`<<< Exiting resolveProxy(windowId=${windowId},url=${url})`);
		return session?.resolveProxy(url);
	}

	async resolveProxyWithPackage(_windowId: number | undefined, url: string): Promise<IOSProxy[]> {
		consoleObservableLogger.debug(`>>> Entering resolveProxyWithPackage(_windowId=${_windowId},url=${url})`);
		const { resolveProxy } = await import('@vscode/os-proxy-resolver');
		consoleObservableLogger.debug(`<<< Exiting resolveProxyWithPackage(_windowId=${_windowId},url=${url})`);
		return resolveProxy(url);
	}

	async readProxyConfigWithPackage(_windowId: number | undefined): Promise<IOSProxyConfig> {
		consoleObservableLogger.debug(`>>> Entering readProxyConfigWithPackage(_windowId=${_windowId})`);
		const { readProxyConfig } = await import('@vscode/os-proxy-resolver');
		consoleObservableLogger.debug(`<<< Exiting readProxyConfigWithPackage(_windowId=${_windowId})`);
		return readProxyConfig();
	}

	async lookupAuthorization(_windowId: number | undefined, authInfo: AuthInfo): Promise<Credentials | undefined> {
		consoleObservableLogger.debug(`>>> Entering lookupAuthorization(_windowId=${_windowId},authInfo=${authInfo})`);
		consoleObservableLogger.debug(`<<< Exiting lookupAuthorization(_windowId=${_windowId},authInfo=${authInfo})`);
		return this.proxyAuthService.lookupAuthorization(authInfo);
	}

	async lookupKerberosAuthorization(_windowId: number | undefined, url: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering lookupKerberosAuthorization(_windowId=${_windowId},url=${url})`);
		consoleObservableLogger.debug(`<<< Exiting lookupKerberosAuthorization(_windowId=${_windowId},url=${url})`);
		return this.requestService.lookupKerberosAuthorization(url);
	}

	async loadCertificates(_windowId: number | undefined): Promise<string[]> {
		consoleObservableLogger.debug(`>>> Entering loadCertificates(_windowId=${_windowId})`);
		consoleObservableLogger.debug(`<<< Exiting loadCertificates(_windowId=${_windowId})`);
		return this.requestService.loadCertificates();
	}

	isPortFree(windowId: number | undefined, port: number): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering isPortFree(windowId=${windowId},port=${port})`);
		consoleObservableLogger.debug(`<<< Exiting isPortFree(windowId=${windowId},port=${port})`);
		return isPortFree(port, 1_000);
	}

	findFreePort(windowId: number | undefined, startPort: number, giveUpAfter: number, timeout: number, stride = 1): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering findFreePort(windowId=${windowId},startPort=${startPort},giveUpAfter=${giveUpAfter},timeout=${timeout},stride=${stride})`);
		consoleObservableLogger.debug(`<<< Exiting findFreePort(windowId=${windowId},startPort=${startPort},giveUpAfter=${giveUpAfter},timeout=${timeout},stride=${stride})`);
		return findFreePort(startPort, giveUpAfter, timeout, stride);
	}

	//#endregion


	//#region Development

	private gpuInfoWindowId: number | undefined;
	private contentTracingWindowId: number | undefined;

	async openDevTools(windowId: number | undefined, options?: Partial<OpenDevToolsOptions> & INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering openDevTools(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`openDevTools(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.webContents.openDevTools(options?.mode ? { mode: options.mode, activate: options.activate } : undefined);
		consoleObservableLogger.debug(`<<< Exiting openDevTools(windowId=${windowId},options=${options})`);
	}

	async toggleDevTools(windowId: number | undefined, options?: INativeHostOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering toggleDevTools(windowId=${windowId},options=${options})`);
		const window = this.windowById(options?.targetWindowId, windowId);
		consoleObservableLogger.debug(`toggleDevTools(windowId=${windowId},options=${options}): window → ${window}`);
		window?.win?.webContents.toggleDevTools();
		consoleObservableLogger.debug(`<<< Exiting toggleDevTools(windowId=${windowId},options=${options})`);
	}

	async openDevToolsWindow(windowId: number | undefined, url: string): Promise<void> {
		const parentWindow = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`openDevToolsWindow(windowId=${windowId},url=${url}): parentWindow → ${parentWindow}`);
		if (!parentWindow) {
			consoleObservableLogger.debug(`>>> Entering openDevToolsWindow(windowId=${windowId},url=${url})`);
			consoleObservableLogger.debug(`<<< Exiting openDevToolsWindow(windowId=${windowId},url=${url})`);
			return;
		}

		this.openChildWindow(parentWindow.win, url);
	}

	private openChildWindow(parentWindow: BrowserWindow | null, url: string, overrideWindowOptions: Electron.BrowserWindowConstructorOptions = {}): BrowserWindow {
		consoleObservableLogger.debug(`>>> Entering openChildWindow(parentWindow=${parentWindow},url=${url},overrideWindowOptions=${overrideWindowOptions})`);
		const options = this.instantiationService.invokeFunction(defaultBrowserWindowOptions, defaultWindowState(), { forceNativeTitlebar: true });
		consoleObservableLogger.debug(`openChildWindow(parentWindow=${parentWindow},url=${url},overrideWindowOptions=${overrideWindowOptions}): options → ${options}`);

		const windowOptions: Electron.BrowserWindowConstructorOptions = {
			...options,
			parent: parentWindow ?? undefined,
			...overrideWindowOptions
		};

		const window = new BrowserWindow(windowOptions);
		consoleObservableLogger.debug(`openChildWindow(parentWindow=${parentWindow},url=${url},overrideWindowOptions=${overrideWindowOptions}): window → ${window}`);
		window.setMenuBarVisibility(false);
		window.loadURL(url);

		window.once('ready-to-show', () => window.show());

		consoleObservableLogger.debug(`<<< Exiting openChildWindow(parentWindow=${parentWindow},url=${url},overrideWindowOptions=${overrideWindowOptions})`);
		return window;
	}

	async openGPUInfoWindow(windowId: number | undefined): Promise<void> {
		const parentWindow = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`openGPUInfoWindow(windowId=${windowId}): parentWindow → ${parentWindow}`);
		if (!parentWindow) {
			consoleObservableLogger.debug(`>>> Entering openGPUInfoWindow(windowId=${windowId})`);
			return;
		}

		if (typeof this.gpuInfoWindowId !== 'number') {
			const gpuInfoWindow = this.openChildWindow(parentWindow.win, 'chrome://gpu');
			consoleObservableLogger.debug(`openGPUInfoWindow(windowId=${windowId}): gpuInfoWindow → ${gpuInfoWindow}`);
			gpuInfoWindow.once('close', () => this.gpuInfoWindowId = undefined);

			this.gpuInfoWindowId = gpuInfoWindow.id;
		}

		if (typeof this.gpuInfoWindowId === 'number') {
			consoleObservableLogger.debug(`openGPUInfoWindow(windowId=${windowId}): this.gpuInfoWindowId → ${this.gpuInfoWindowId}`);
			const window = BrowserWindow.fromId(this.gpuInfoWindowId);
			if (window?.isMinimized()) {
				window?.restore();
			}
			window?.focus();
			consoleObservableLogger.debug(`openGPUInfoWindow(windowId=${windowId}): window → ${window}`);
		}
	}

	async openContentTracingWindow(): Promise<void> {
		if (typeof this.contentTracingWindowId !== 'number') {
			consoleObservableLogger.debug('>>> Entering openContentTracingWindow()');
			// Disable ready-to-show event with paintWhenInitiallyHidden to
			// customize content tracing window below.
			const contentTracingWindow = this.openChildWindow(null, 'chrome://tracing', {
				paintWhenInitiallyHidden: false,
				webPreferences: {
					backgroundThrottling: false
				}
			});
			contentTracingWindow.webContents.once('did-finish-load', async () => {
				// Mock window.prompt to support save action from the tracing UI
				// since Electron by default doesn't provide the api.
				// See requestFilename_ implementation under
				// https://source.chromium.org/chromium/chromium/src/+/main:third_party/catapult/tracing/tracing/ui/extras/about_tracing/profiling_view.html;l=334-379
				await contentTracingWindow.webContents.executeJavaScript(`
					window.prompt = () => '';
					null
				`);
				contentTracingWindow.show();
			});
			contentTracingWindow.once('close', () => this.contentTracingWindowId = undefined);
			this.contentTracingWindowId = contentTracingWindow.id;
		}

		if (typeof this.contentTracingWindowId === 'number') {
			consoleObservableLogger.debug(`openContentTracingWindow(): this.contentTracingWindowId → ${this.contentTracingWindowId}`);
			const window = BrowserWindow.fromId(this.contentTracingWindowId);
			if (window?.isMinimized()) {
				window?.restore();
			}
			window?.focus();
			consoleObservableLogger.debug(`openContentTracingWindow(): window → ${window}`);
		}
	}

	private _isTracing = false;

	async startTracing(windowId: number | undefined, categories: string, options?: IStartTracingOptions): Promise<void> {
		if (this._isTracing) {
			consoleObservableLogger.debug(`>>> Entering startTracing(windowId=${windowId},categories=${categories},options=${options})`);
			throw new Error(localize('tracing.alreadyInProgress', 'A tracing session is already in progress. Use command `"{0}"` to stop it first.', 'workbench.action.stopTracing'));
		}

		if (options?.enableHeapProfiling) {
			await contentTracing.enableHeapProfiling();
			await contentTracing.startRecording({
				recording_mode: 'record-until-full',
				included_categories: categories.split(','),
				memory_dump_config: {
					triggers: [
						{ mode: 'detailed', type: 'periodic_interval', periodic_interval_ms: 10000 }
					]
				}
			});
		} else {
			const traceOptions = ['record-until-full', 'enable-sampling'];

			await contentTracing.startRecording({
				categoryFilter: categories,
				traceOptions: traceOptions.join(',')
			});
		}

		consoleObservableLogger.debug(`startTracing(windowId=${windowId},categories=${categories},options=${options}): this._isTracing → ${this._isTracing}`);
		this._isTracing = true;
	}

	async stopTracing(windowId: number | undefined): Promise<void> {
		if (!this._isTracing && !this.environmentMainService.args.trace) {
			consoleObservableLogger.debug(`>>> Entering stopTracing(windowId=${windowId})`);
			consoleObservableLogger.debug(`<<< Exiting stopTracing(windowId=${windowId})`);
			return; // no tracing in progress
		}

		this._isTracing = false;

		consoleObservableLogger.debug(`stopTracing(windowId=${windowId}): this._isTracing → ${this._isTracing}`);
		const path = await contentTracing.stopRecording(`${randomPath(this.environmentMainService.userHome.fsPath, this.productService.applicationName)}.trace.txt`);

		consoleObservableLogger.debug(`stopTracing(windowId=${windowId}): path → ${path}`);
		// Inform user to report an issue
		await this.dialogMainService.showMessageBox({
			type: 'info',
			message: localize('trace.message', "Successfully created the trace file"),
			detail: localize('trace.detail', "Please create an issue and manually attach the following file:\n{0}", path),
			buttons: [localize({ key: 'trace.ok', comment: ['&& denotes a mnemonic'] }, "&&OK")],
		}, BrowserWindow.getFocusedWindow() ?? undefined);

		// Show item in explorer
		this.showItemInFolder(undefined, path);
	}

	//#endregion

	// #region Performance

	async profileRenderer(windowId: number | undefined, session: string, duration: number): Promise<IV8Profile> {
		const window = this.codeWindowById(windowId);
		consoleObservableLogger.debug(`profileRenderer(windowId=${windowId},session=${session},duration=${duration}): window → ${window}`);
		if (!window?.win) {
			consoleObservableLogger.debug(`>>> Entering profileRenderer(windowId=${windowId},session=${session},duration=${duration})`);
			consoleObservableLogger.debug(`<<< Exiting profileRenderer(windowId=${windowId},session=${session},duration=${duration})`);
			throw new Error();
		}

		const profiler = new WindowProfiler(window.win, session, this.logService);
		const result = await profiler.inspect(duration);
		consoleObservableLogger.debug(`profileRenderer(windowId=${windowId},session=${session},duration=${duration}): profiler → ${profiler}`);
		return result;
	}

	// #endregion

	//#region Toast Notifications

	private readonly activeToasts = this._register(new DisposableMap<string>());

	async showToast(windowId: number | undefined, options: IToastOptions): Promise<IToastResult> {
		if (!Notification.isSupported()) {
			consoleObservableLogger.debug(`>>> Entering showToast(windowId=${windowId},options=${options})`);
			return { supported: false, clicked: false };
		}

		const toast = new Notification({
			title: options.title,
			body: options.body,
			silent: options.silent,
			actions: options.actions?.map(action => ({
				type: 'button',
				text: action
			}))
		});

		consoleObservableLogger.debug(`showToast(windowId=${windowId},options=${options}): toast → ${toast}`);
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`showToast(windowId=${windowId},options=${options}): disposables → ${disposables}`);
		this.activeToasts.set(options.id, disposables);

		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`showToast(windowId=${windowId},options=${options}): cts → ${cts}`);

		disposables.add(toDisposable(() => {
			this.activeToasts.deleteAndDispose(options.id);
			toast.removeAllListeners();
			toast.close();
			cts.dispose(true);
		}));

		return new Promise<IToastResult>(r => {
			const resolve = (result: IToastResult) => {
				r(result);				// first return the result before...
				disposables.dispose();	// ...disposing which would invalidate the result object
			};

			disposables.add(cts.token.onCancellationRequested(() => resolve({ supported: true, clicked: false })));

			toast.on('click', () => resolve({ supported: true, clicked: true }));
			toast.on('action', (_event, actionIndex) => resolve({ supported: true, clicked: true, actionIndex }));
			toast.on('close', () => resolve({ supported: true, clicked: false }));
			toast.on('failed', () => resolve({ supported: false, clicked: false }));

			toast.show();
		});
	}

	async clearToast(windowId: number | undefined, toastId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering clearToast(windowId=${windowId},toastId=${toastId})`);
		this.activeToasts.deleteAndDispose(toastId);
		consoleObservableLogger.debug(`<<< Exiting clearToast(windowId=${windowId},toastId=${toastId})`);
	}

	async clearToasts(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering clearToasts()');
		this.activeToasts.clearAndDisposeAll();
		consoleObservableLogger.debug('<<< Exiting clearToasts()');
	}

	//#endregion

	//#region Registry (windows)

	async windowsGetStringRegKey(windowId: number | undefined, hive: 'HKEY_CURRENT_USER' | 'HKEY_LOCAL_MACHINE' | 'HKEY_CLASSES_ROOT' | 'HKEY_USERS' | 'HKEY_CURRENT_CONFIG', path: string, name: string): Promise<string | undefined> {
		if (!isWindows) {
			consoleObservableLogger.debug(`>>> Entering windowsGetStringRegKey(windowId=${windowId},hive=${hive},path=${path},name=${name})`);
			consoleObservableLogger.debug(`<<< Exiting windowsGetStringRegKey(windowId=${windowId},hive=${hive},path=${path},name=${name})`);
			return undefined;
		}

		const Registry = await import('@vscode/windows-registry');
		try {
			return Registry.GetStringRegKey(hive, path, name);
		} catch {
			return undefined;
		}
	}

	//#endregion

	//#region Zip

	async createZipFile(windowId: number | undefined, zipPath: URI, files: INativeZipFile[]): Promise<void> {
		const zipFiles: IFile[] = [];
		const temporaryDirectories: string[] = [];
		try {
			for (const file of files) {
				consoleObservableLogger.debug(`>>> Entering createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files})`);
				if (hasKey(file, { contents: true })) {
					zipFiles.push(file);
					continue;
				}
				if (hasKey(file, { sourceArchive: true })) {
					const sourceArchive = URI.revive(file.sourceArchive);
					consoleObservableLogger.debug(`createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files}): sourceArchive → ${sourceArchive}`);
					if (sourceArchive.scheme !== Schemas.file) {
						throw new Error(`Cannot merge non-local archive '${sourceArchive.toString()}'`);
					}
					const temporaryDirectory = join(this.environmentMainService.tmpDir.fsPath, `vscode-zip-merge-${randomPath()}`);
					consoleObservableLogger.debug(`createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files}): temporaryDirectory → ${temporaryDirectory}`);
					temporaryDirectories.push(temporaryDirectory);
					const archiveSize = (await fs.promises.stat(sourceArchive.fsPath)).size;
					consoleObservableLogger.debug(`createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files}): archiveSize → ${archiveSize}`);
					if (archiveSize > MAX_MERGED_ZIP_SIZE) {
						throw new Error(`ZIP is too large to merge (${archiveSize} bytes; limit ${MAX_MERGED_ZIP_SIZE} bytes)`);
					}
					await validateZip(sourceArchive.fsPath, {
						maxEntries: AGENT_HOST_DEBUG_LOGS_MAX_ENTRIES,
						maxUncompressedSize: AGENT_HOST_DEBUG_LOGS_MAX_STAGED_BYTES,
					});
					await extract(sourceArchive.fsPath, temporaryDirectory, {}, CancellationToken.None);
					zipFiles.push(...await collectZipFiles(temporaryDirectory));
					continue;
				}
				const source = URI.revive(file.source);
				consoleObservableLogger.debug(`createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files}): source → ${source}`);
				if (source.scheme !== Schemas.file) {
					throw new Error(`Cannot add non-local resource '${source.toString()}' to a zip file`);
				}
				consoleObservableLogger.debug(`<<< Exiting createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files})`);
				zipFiles.push({ path: file.path, localPath: source.fsPath, localPathSize: file.size });
			}

			const paths = new Set<string>();
			consoleObservableLogger.debug(`createZipFile(windowId=${windowId},zipPath=${zipPath},files=${files}): paths → ${paths}`);
			for (const file of zipFiles) {
				if (paths.has(file.path)) {
					throw new Error(`Duplicate ZIP entry '${file.path}'`);
				}
				paths.add(file.path);
			}
			await zip(zipPath.fsPath, zipFiles);
		} finally {
			await Promise.all(temporaryDirectories.map(directory => Promises.rm(directory)));
		}
	}

	//#endregion


	//#region Power

	async getSystemIdleState(windowId: number | undefined, idleThreshold: number): Promise<SystemIdleState> {
		consoleObservableLogger.debug(`>>> Entering getSystemIdleState(windowId=${windowId},idleThreshold=${idleThreshold})`);
		consoleObservableLogger.debug(`<<< Exiting getSystemIdleState(windowId=${windowId},idleThreshold=${idleThreshold})`);
		return powerMonitor.getSystemIdleState(idleThreshold);
	}

	async getSystemIdleTime(windowId: number | undefined): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering getSystemIdleTime(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting getSystemIdleTime(windowId=${windowId})`);
		return powerMonitor.getSystemIdleTime();
	}

	async getCurrentThermalState(windowId: number | undefined): Promise<ThermalState> {
		consoleObservableLogger.debug(`>>> Entering getCurrentThermalState(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting getCurrentThermalState(windowId=${windowId})`);
		return powerMonitor.getCurrentThermalState();
	}

	async isOnBatteryPower(windowId: number | undefined): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering isOnBatteryPower(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting isOnBatteryPower(windowId=${windowId})`);
		return powerMonitor.isOnBatteryPower();
	}

	async startPowerSaveBlocker(windowId: number | undefined, type: PowerSaveBlockerType): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering startPowerSaveBlocker(windowId=${windowId},type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting startPowerSaveBlocker(windowId=${windowId},type=${type})`);
		return powerSaveBlocker.start(type);
	}

	async stopPowerSaveBlocker(windowId: number | undefined, id: number): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering stopPowerSaveBlocker(windowId=${windowId},id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting stopPowerSaveBlocker(windowId=${windowId},id=${id})`);
		return powerSaveBlocker.stop(id);
	}

	async isPowerSaveBlockerStarted(windowId: number | undefined, id: number): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering isPowerSaveBlockerStarted(windowId=${windowId},id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting isPowerSaveBlockerStarted(windowId=${windowId},id=${id})`);
		return powerSaveBlocker.isStarted(id);
	}

	//#endregion

	private windowById(windowId: number | undefined, fallbackCodeWindowId?: number): ICodeWindow | IAuxiliaryWindow | undefined {
		consoleObservableLogger.debug(`>>> Entering windowById(windowId=${windowId},fallbackCodeWindowId=${fallbackCodeWindowId})`);
		consoleObservableLogger.debug(`<<< Exiting windowById(windowId=${windowId},fallbackCodeWindowId=${fallbackCodeWindowId})`);
		return this.codeWindowById(windowId) ?? this.auxiliaryWindowById(windowId) ?? this.codeWindowById(fallbackCodeWindowId);
	}

	private codeWindowById(windowId: number | undefined): ICodeWindow | undefined {
		if (typeof windowId !== 'number') {
			consoleObservableLogger.debug(`>>> Entering codeWindowById(windowId=${windowId})`);
		consoleObservableLogger.debug(`<<< Exiting codeWindowById(windowId=${windowId})`);
			return undefined;
		}

		return this.windowsMainService.getWindowById(windowId);
	}

	private auxiliaryWindowById(windowId: number | undefined): IAuxiliaryWindow | undefined {
		if (typeof windowId !== 'number') {
			consoleObservableLogger.debug(`>>> Entering auxiliaryWindowById(windowId=${windowId})`);
			consoleObservableLogger.debug(`<<< Exiting auxiliaryWindowById(windowId=${windowId})`);
			return undefined;
		}

		const contents = webContents.fromId(windowId);
		if (!contents) {
		consoleObservableLogger.debug(`auxiliaryWindowById(windowId=${windowId}): contents → ${contents}`);
			return undefined;
		}

		return this.auxiliaryWindowsMainService.getWindowByWebContents(contents);
	}
}

async function collectZipFiles(root: string, relative = ''): Promise<IFile[]> {
	const entries = await fs.promises.readdir(join(root, relative), { withFileTypes: true });
	const files: IFile[] = [];
	for (const entry of entries) {
		const path = relative ? posix.join(relative, entry.name) : entry.name;
		if (entry.isDirectory()) {
			files.push(...await collectZipFiles(root, path));
		} else if (entry.isFile()) {
			files.push({ path, localPath: join(root, path) });
		}
	}
	return files;
}
