/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import electron, { Display, Rectangle } from 'electron';
consoleObservableLogger = new ConsoleObservableLogger();
import { Color } from '../../../base/common/color.js';
import { Event } from '../../../base/common/event.js';
import { join } from '../../../base/common/path.js';
import { IProcessEnvironment, isLinux, isMacintosh, isWindows } from '../../../base/common/platform.js';
import { URI } from '../../../base/common/uri.js';
import { IAuxiliaryWindow } from '../../auxiliaryWindow/electron-main/auxiliaryWindow.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { NativeParsedArgs } from '../../environment/common/argv.js';
import { IEnvironmentMainService } from '../../environment/electron-main/environmentMainService.js';
import { ServicesAccessor, createDecorator } from '../../instantiation/common/instantiation.js';
import { ILogService } from '../../log/common/log.js';
import { IProductService } from '../../product/common/productService.js';
import { IThemeMainService } from '../../theme/electron-main/themeMainService.js';
import { AgentsWindowOpenSource, IOpenEmptyWindowOptions, IWindowOpenable, IWindowSettings, TitlebarStyle, WindowMinimumSize, hasNativeTitlebar, useNativeFullScreen, useWindowControlsOverlay, zoomLevelToZoomFactor } from '../../window/common/window.js';
import { ICodeWindow, IWindowState, WindowMode, defaultWindowState } from '../../window/electron-main/window.js';

export const IWindowsMainService = createDecorator<IWindowsMainService>('windowsMainService');

export interface IWindowsMainService {

	readonly _serviceBrand: undefined;

	readonly onDidChangeWindowsCount: Event<IWindowsCountChangedEvent>;

	readonly onDidOpenWindow: Event<ICodeWindow>;
	readonly onDidSignalReadyWindow: Event<ICodeWindow>;
	readonly onDidMaximizeWindow: Event<ICodeWindow>;
	readonly onDidUnmaximizeWindow: Event<ICodeWindow>;
	readonly onDidChangeFullScreen: Event<{ window: ICodeWindow; fullscreen: boolean }>;
	readonly onDidTriggerSystemContextMenu: Event<{ readonly window: ICodeWindow; readonly x: number; readonly y: number }>;
	readonly onDidDestroyWindow: Event<ICodeWindow>;

	open(openConfig: IOpenConfiguration): Promise<ICodeWindow[]>;
	openEmptyWindow(openConfig: IOpenEmptyConfiguration, options?: IOpenEmptyWindowOptions): Promise<ICodeWindow[]>;
	openExtensionDevelopmentHostWindow(extensionDevelopmentPath: string[], openConfig: IOpenConfiguration): Promise<ICodeWindow[]>;
	openExistingWindow(window: ICodeWindow, openConfig: IOpenConfiguration): void;

	openAgentsWindow(openConfig: IOpenConfiguration, folderUri?: URI, sessionResource?: URI, source?: AgentsWindowOpenSource): Promise<ICodeWindow[]>;

	sendToFocused(channel: string, ...args: unknown[]): void;
	sendToOpeningWindow(channel: string, ...args: unknown[]): void;
	sendToAll(channel: string, payload?: unknown, windowIdsToIgnore?: number[]): void;

	getWindows(): ICodeWindow[];
	getWindowCount(): number;

	getFocusedWindow(): ICodeWindow | undefined;
	getLastActiveWindow(): ICodeWindow | undefined;

	getWindowById(windowId: number): ICodeWindow | undefined;
	getWindowByWebContents(webContents: electron.WebContents): ICodeWindow | undefined;
}

export interface IWindowsCountChangedEvent {
	readonly oldCount: number;
	readonly newCount: number;
}

export const enum OpenContext {

	// opening when running from the command line
	CLI,

	// macOS only: opening from the dock (also when opening files to a running instance from desktop)
	DOCK,

	// opening from the main application window
	MENU,

	// opening from a file or folder dialog
	DIALOG,

	// opening from the OS's UI
	DESKTOP,

	// opening through the API
	API,

	// opening from a protocol link
	LINK
}

export interface IBaseOpenConfiguration {
	readonly context: OpenContext;
	readonly contextWindowId?: number;
}

export interface IOpenConfiguration extends IBaseOpenConfiguration {
	readonly cli: NativeParsedArgs;
	readonly userEnv?: IProcessEnvironment;
	readonly urisToOpen?: IWindowOpenable[];
	readonly waitMarkerFileURI?: URI;
	readonly preferNewWindow?: boolean;
	readonly forceNewWindow?: boolean;
	readonly forceNewTabbedWindow?: boolean;
	readonly forceReuseWindow?: boolean;
	readonly forceEmpty?: boolean;
	readonly diffMode?: boolean;
	readonly mergeMode?: boolean;
	addMode?: boolean;
	removeMode?: boolean;
	readonly gotoLineMode?: boolean;
	readonly initialStartup?: boolean;
	readonly noRecentEntry?: boolean;
	/**
	 * The remote authority to use when windows are opened with either
	 * - no workspace (empty window)
	 * - a workspace that is neither `file://` nor `vscode-remote://`
	 */
	readonly remoteAuthority?: string;
	readonly forceProfile?: string;
	readonly forceTempProfile?: boolean;
}

export interface IOpenEmptyConfiguration extends IBaseOpenConfiguration { }

export interface IDefaultBrowserWindowOptionsOverrides {
	forceNativeTitlebar?: boolean;
	disableFullscreen?: boolean;
	alwaysOnTop?: boolean;
	frameless?: boolean;
	transparent?: boolean;
	notResizable?: boolean;
	noBackgroundThrottling?: boolean;
	backgroundColor?: string;
}

export function defaultBrowserWindowOptions(accessor: ServicesAccessor, windowState: IWindowState, overrides?: IDefaultBrowserWindowOptionsOverrides, webPreferences?: electron.WebPreferences): electron.BrowserWindowConstructorOptions & { experimentalDarkMode: boolean } {
	const themeMainService = accessor.get(IThemeMainService);
	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): themeMainService → ${themeMainService}`);
	const productService = accessor.get(IProductService);
	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): productService → ${productService}`);
	const configurationService = accessor.get(IConfigurationService);
	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): configurationService → ${configurationService}`);
	const environmentMainService = accessor.get(IEnvironmentMainService);
	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): environmentMainService → ${environmentMainService}`);

	const windowSettings = configurationService.getValue<IWindowSettings | undefined>('window');
	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): windowSettings → ${windowSettings}`);

	const options: electron.BrowserWindowConstructorOptions & { experimentalDarkMode: boolean; accentColor?: boolean | string } = {
		backgroundColor: themeMainService.getBackgroundColor(),
		minWidth: WindowMinimumSize.WIDTH,
		minHeight: WindowMinimumSize.HEIGHT,
		title: productService.nameLong,
		show: windowState.mode !== WindowMode.Maximized && windowState.mode !== WindowMode.Fullscreen, // reduce flicker by showing later
		x: windowState.x,
		y: windowState.y,
		width: windowState.width,
		height: windowState.height,
		webPreferences: {
			...webPreferences,
			enableWebSQL: false,
			spellcheck: false,
			zoomFactor: zoomLevelToZoomFactor(windowState.zoomLevel ?? windowSettings?.zoomLevel),
			autoplayPolicy: 'user-gesture-required',
			// Enable experimental css highlight api https://chromestatus.com/feature/5436441440026624
			// Refs https://github.com/microsoft/vscode/issues/140098
			enableBlinkFeatures: 'HighlightAPI',
			sandbox: true,
			// TODO(deepak1556): Should be removed once migration is complete
			// https://github.com/microsoft/vscode/issues/239228
			enableDeprecatedPaste: true,
		},
		experimentalDarkMode: true
	};

	if (isWindows) {
		consoleObservableLogger.debug(`>>> Entering defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences})`);
		let borderSetting = windowSettings?.border || 'default';
		if (borderSetting === 'system') {
			consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): borderSetting → ${borderSetting}`);
			borderSetting = 'default';
		}
		if (borderSetting !== 'default') {
			if (borderSetting === 'off') {
				options.accentColor = false;
			} else if (typeof borderSetting === 'string') {
				options.accentColor = borderSetting;
			}
		consoleObservableLogger.debug(`<<< Exiting defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences})`);
		}
	}

	if (isLinux) {
		options.icon = join(environmentMainService.appRoot, 'resources/linux/code.png'); // always on Linux
	} else if (isWindows) {
		if (!environmentMainService.isBuilt) {
			options.icon = join(environmentMainService.appRoot, 'resources/win32/code_150x150.png'); // only when running out of sources on Windows
		}
	}

	if (isMacintosh) {
		options.acceptFirstMouse = true; // enabled by default
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.acceptFirstMouse → ${options.acceptFirstMouse}`);

		if (windowSettings?.clickThroughInactive === false) {
			options.acceptFirstMouse = false;
		}
	}

	if (overrides?.disableFullscreen) {
		options.fullscreen = false;
	} else if (isMacintosh && !useNativeFullScreen(configurationService)) {
		options.fullscreenable = false; // enables simple fullscreen mode
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.fullscreenable → ${options.fullscreenable}`);
	}

	const useNativeTabs = isMacintosh && windowSettings?.nativeTabs === true;
	if (useNativeTabs) {
		options.tabbingIdentifier = productService.nameShort; // this opts in to native macOS tabs
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.tabbingIdentifier → ${options.tabbingIdentifier}`);
	}

	const hideNativeTitleBar = !hasNativeTitlebar(configurationService, overrides?.forceNativeTitlebar ? TitlebarStyle.NATIVE : undefined);
	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): hideNativeTitleBar → ${hideNativeTitleBar}`);
	if (hideNativeTitleBar) {
		options.titleBarStyle = 'hidden';
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.titleBarStyle → ${options.titleBarStyle}`);
		if (!isMacintosh) {
			options.frame = false;
			consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.frame → ${options.frame}`);
		}

		if (useWindowControlsOverlay(configurationService)) {
			if (isMacintosh) {
				options.titleBarOverlay = true;
			} else {

				// This logic will not perfectly guess the right colors
				// to use on initialization, but prefer to keep things
				// simple as it is temporary and not noticeable

				const titleBarColor = themeMainService.getWindowSplash(undefined)?.colorInfo.titleBarBackground ?? themeMainService.getBackgroundColor();
				consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): titleBarColor → ${titleBarColor}`);
				const symbolColor = Color.fromHex(titleBarColor).isDarker() ? '#FFFFFF' : '#000000';
				consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): symbolColor → ${symbolColor}`);

				options.titleBarOverlay = {
					height: 29, // the smallest size of the title bar on windows accounting for the border on windows 11
					color: titleBarColor,
					symbolColor
				};
			}
		}
	}

	if (overrides?.alwaysOnTop) {
		options.alwaysOnTop = true;
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.alwaysOnTop → ${options.alwaysOnTop}`);
	}

	if (overrides?.frameless) {
		options.frame = false;
		options.titleBarStyle = undefined;
		options.titleBarOverlay = undefined;
		options.minWidth = 1;
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.minWidth → ${options.minWidth}`);
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.minHeight → ${options.minHeight}`);
		options.minHeight = 1;
	}

	if (overrides?.backgroundColor) {
		options.backgroundColor = overrides.backgroundColor;
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.backgroundColor → ${options.backgroundColor}`);
	}

	if (overrides?.transparent) {
		options.transparent = true;
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.transparent → ${options.transparent}`);
		options.backgroundColor = undefined!; // transparent requires no background color
	}

	if (overrides?.notResizable) {
		options.resizable = false;
		consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.resizable → ${options.resizable}`);
	}

	if (overrides?.noBackgroundThrottling) {
		options.webPreferences = {
			...options.webPreferences,
			backgroundThrottling: false,
		};
	}

	consoleObservableLogger.debug(`defaultBrowserWindowOptions(accessor=${accessor},windowState=${windowState},overrides=${overrides},webPreferences=${webPreferences}): options.webPreferences → ${options.webPreferences}`);
	return options;
}

export function getLastFocused(windows: ICodeWindow[]): ICodeWindow | undefined;
export function getLastFocused(windows: IAuxiliaryWindow[]): IAuxiliaryWindow | undefined;
export function getLastFocused(windows: ICodeWindow[] | IAuxiliaryWindow[]): ICodeWindow | IAuxiliaryWindow | undefined {
	let lastFocusedWindow: ICodeWindow | IAuxiliaryWindow | undefined = undefined;
	let maxLastFocusTime = Number.MIN_VALUE;
	consoleObservableLogger.debug(`getLastFocused(windows=${windows}): maxLastFocusTime → ${maxLastFocusTime}`);

	for (const window of windows) {
		consoleObservableLogger.debug(`>>> Entering getLastFocused(windows=${windows})`);
		if (window.lastFocusTime > maxLastFocusTime) {
			maxLastFocusTime = window.lastFocusTime;
			lastFocusedWindow = window;
		consoleObservableLogger.debug(`<<< Exiting getLastFocused(windows=${windows})`);
		}
	}

	return lastFocusedWindow;
}

export namespace WindowStateValidator {

	export function validateWindowState(logService: ILogService, state: IWindowState, displays = electron.screen.getAllDisplays()): IWindowState | undefined {
		logService.trace(`window#validateWindowState: validating window state on ${displays.length} display(s)`, state);

		if (
			typeof state.x !== 'number' ||
			typeof state.y !== 'number' ||
			typeof state.width !== 'number' ||
			typeof state.height !== 'number'
		) {
			consoleObservableLogger.debug(`>>> Entering validateWindowState(logService=${logService},state=${state},displays=${displays})`);
			logService.trace('window#validateWindowState: unexpected type of state values');

			consoleObservableLogger.debug(`<<< Exiting validateWindowState(logService=${logService},state=${state},displays=${displays})`);
			return undefined;
		}

		if (state.width <= 0 || state.height <= 0) {
			logService.trace('window#validateWindowState: unexpected negative values');

			return undefined;
		}

		// Single Monitor: be strict about x/y positioning
		// macOS & Linux: these OS seem to be pretty good in ensuring that a window is never outside of it's bounds.
		// Windows: it is possible to have a window with a size that makes it fall out of the window. our strategy
		//          is to try as much as possible to keep the window in the monitor bounds. we are not as strict as
		//          macOS and Linux and allow the window to exceed the monitor bounds as long as the window is still
		//          some pixels (128) visible on the screen for the user to drag it back.
		if (displays.length === 1) {
			const displayWorkingArea = getWorkingArea(displays[0]);
			consoleObservableLogger.debug(`validateWindowState(logService=${logService},state=${state},displays=${displays}): displayWorkingArea → ${displayWorkingArea}`);
			logService.trace('window#validateWindowState: single monitor working area', displayWorkingArea);

			if (displayWorkingArea) {

				function ensureStateInDisplayWorkingArea(): void {
					if (!state || typeof state.x !== 'number' || typeof state.y !== 'number' || !displayWorkingArea) {
						consoleObservableLogger.debug('>>> Entering ensureStateInDisplayWorkingArea()');
						return;
					}

					if (state.x < displayWorkingArea.x) {
						// prevent window from falling out of the screen to the left
						state.x = displayWorkingArea.x;
						consoleObservableLogger.debug(`ensureStateInDisplayWorkingArea(): state.x → ${state.x}`);
					}

					if (state.y < displayWorkingArea.y) {
						// prevent window from falling out of the screen to the top
						state.y = displayWorkingArea.y;
						consoleObservableLogger.debug(`ensureStateInDisplayWorkingArea(): state.y → ${state.y}`);
					}
				}

				// ensure state is not outside display working area (top, left)
				ensureStateInDisplayWorkingArea();

				if (state.width > displayWorkingArea.width) {
					// prevent window from exceeding display bounds width
					state.width = displayWorkingArea.width;
				}

				if (state.height > displayWorkingArea.height) {
					// prevent window from exceeding display bounds height
					state.height = displayWorkingArea.height;
				}

				if (state.x > (displayWorkingArea.x + displayWorkingArea.width - 128)) {
					// prevent window from falling out of the screen to the right with
					// 128px margin by positioning the window to the far right edge of
					// the screen
					state.x = displayWorkingArea.x + displayWorkingArea.width - state.width;
				}

				if (state.y > (displayWorkingArea.y + displayWorkingArea.height - 128)) {
					// prevent window from falling out of the screen to the bottom with
					// 128px margin by positioning the window to the far bottom edge of
					// the screen
					state.y = displayWorkingArea.y + displayWorkingArea.height - state.height;
				}

				// again ensure state is not outside display working area
				// (it may have changed from the previous validation step)
				ensureStateInDisplayWorkingArea();
			}

			return state;
		}

		// Multi Montior (fullscreen): try to find the previously used display
		if (state.display && state.mode === WindowMode.Fullscreen) {
			const display = displays.find(d => d.id === state.display);
			if (display && typeof display.bounds?.x === 'number' && typeof display.bounds?.y === 'number') {
				logService.trace('window#validateWindowState: restoring fullscreen to previous display');

				const defaults = defaultWindowState(WindowMode.Fullscreen); // make sure we have good values when the user restores the window
				defaults.x = display.bounds.x; // carefull to use displays x/y position so that the window ends up on the correct monitor
				defaults.y = display.bounds.y;

				return defaults;
			}
		}

		// Multi Monitor (non-fullscreen): ensure window is within display bounds
		let display: electron.Display | undefined;
		let displayWorkingArea: electron.Rectangle | undefined;
		try {
			display = electron.screen.getDisplayMatching({ x: state.x, y: state.y, width: state.width, height: state.height });
			displayWorkingArea = getWorkingArea(display);

			logService.trace('window#validateWindowState: multi-monitor working area', displayWorkingArea);
		} catch (error) {
			// Electron has weird conditions under which it throws errors
			// e.g. https://github.com/microsoft/vscode/issues/100334 when
			// large numbers are passed in
			logService.error('window#validateWindowState: error finding display for window state', error);
		}

		if (display && validateWindowStateOnDisplay(state, display)) {
			consoleObservableLogger.debug(`>>> Entering validateWindowStateOnDisplay(state=${state},display=${display})`);
			consoleObservableLogger.debug(`<<< Exiting validateWindowStateOnDisplay(state=${state},display=${display})`);
			return state;
		}

		logService.trace('window#validateWindowState: state is outside of the multi-monitor working area');

		return undefined;
	}

	export function validateWindowStateOnDisplay(state: IWindowState, display: Display): state is Rectangle {
		if (
			typeof state.x !== 'number' ||
			typeof state.y !== 'number' ||
			typeof state.width !== 'number' ||
			typeof state.height !== 'number' ||
			state.width <= 0 || state.height <= 0
		) {
			return false;
		}

		const displayWorkingArea = getWorkingArea(display);
		consoleObservableLogger.debug(`validateWindowStateOnDisplay(state=${state},display=${display}): displayWorkingArea → ${displayWorkingArea}`);
		return Boolean(
			displayWorkingArea &&											// we have valid working area bounds
			state.x + state.width > displayWorkingArea.x &&					// prevent window from falling out of the screen to the left
			state.y + state.height > displayWorkingArea.y &&				// prevent window from falling out of the screen to the top
			state.x < displayWorkingArea.x + displayWorkingArea.width &&	// prevent window from falling out of the screen to the right
			state.y < displayWorkingArea.y + displayWorkingArea.height		// prevent window from falling out of the screen to the bottom
		);
	}

	function getWorkingArea(display: electron.Display): electron.Rectangle | undefined {

		// Prefer the working area of the display to account for taskbars on the
		// desktop being positioned somewhere (https://github.com/microsoft/vscode/issues/50830).
		//
		// Linux X11 sessions sometimes report wrong display bounds, so we validate
		// the reported sizes are positive.
		if (display.workArea.width > 0 && display.workArea.height > 0) {
			consoleObservableLogger.debug(`>>> Entering getWorkingArea(display=${display})`);
			consoleObservableLogger.debug(`<<< Exiting getWorkingArea(display=${display})`);
			return display.workArea;
		}

		if (display.bounds.width > 0 && display.bounds.height > 0) {
			return display.bounds;
		}

		return undefined;
	}
}

/**
 * We have some components like `NativeWebContentExtractorService` that create offscreen windows
 * to extract content from web pages. These windows are not visible to the user and are not
 * considered part of the main application window. This function filters out those offscreen
 * windows from the list of all windows.
 * @returns An array of all BrowserWindow instances that are not offscreen.
 */
export function getAllWindowsExcludingOffscreen() {
	consoleObservableLogger.debug('>>> Entering getAllWindowsExcludingOffscreen()');
	consoleObservableLogger.debug('<<< Exiting getAllWindowsExcludingOffscreen()');
	return electron.BrowserWindow.getAllWindows().filter(win => !win.webContents.isOffscreen());
}
