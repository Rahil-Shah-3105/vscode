consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getZoomFactor } from '../../../base/browser/browser.js';
import { $, addDisposableListener, append, EventType, getWindow, getWindowId, hide, show } from '../../../base/browser/dom.js';
import { Codicon } from '../../../base/common/codicons.js';
import { Event } from '../../../base/common/event.js';
import { ThemeIcon } from '../../../base/common/themables.js';
import { IConfigurationService } from '../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../platform/contextview/browser/contextView.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { INativeHostService } from '../../../platform/native/common/native.js';
import { IProductService } from '../../../platform/product/common/productService.js';
import { IStorageService } from '../../../platform/storage/common/storage.js';
import { IThemeService } from '../../../platform/theme/common/themeService.js';
import { hasNativeTitlebar, useWindowControlsOverlay } from '../../../platform/window/common/window.js';
import { IsWindowAlwaysOnTopContext } from '../../../workbench/common/contextkeys.js';
import { IHostService } from '../../../workbench/services/host/browser/host.js';
import { IWorkbenchLayoutService, Parts } from '../../../workbench/services/layout/browser/layoutService.js';
import { IAuxiliaryTitlebarPart } from '../../../workbench/browser/parts/titlebar/titlebarPart.js';
import { IEditorGroupsContainer } from '../../../workbench/services/editor/common/editorGroupsService.js';
import { CodeWindow, mainWindow } from '../../../base/browser/window.js';
import { TitlebarPart, TitleService } from '../../browser/parts/titlebarPart.js';
import { isMacintosh, isWindows } from '../../../base/common/platform.js';
import { localize } from '../../../nls.js';

export class NativeTitlebarPart extends TitlebarPart {

	private maxRestoreControl: HTMLElement | undefined;
	private resizer: HTMLElement | undefined;

	private cachedWindowControlStyles: { bgColor: string; fgColor: string } | undefined;
	private cachedWindowControlHeight: number | undefined;

	constructor(
		id: string,
		targetWindow: CodeWindow,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IHostService hostService: IHostService,
		@IProductService private readonly productService: IProductService,
		@INativeHostService private readonly nativeHostService: INativeHostService,
	) {
		super(id, targetWindow, contextMenuService, configurationService, instantiationService, themeService, storageService, layoutService, contextKeyService, hostService);
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},targetWindow=${targetWindow},contextMenuService=${contextMenuService},configurationService=${configurationService},instantiationService=${instantiationService},themeService=${themeService},storageService=${storageService},layoutService=${layoutService},contextKeyService=${contextKeyService},hostService=${hostService},productService=${productService},nativeHostService=${nativeHostService})`);

		this.handleWindowsAlwaysOnTop(targetWindow.vscodeWindowId, contextKeyService);
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {

		// Workaround for macOS/Electron bug where the window does not
		// appear in the "Windows" menu if the first `document.title`
		// matches the BrowserWindow's initial title.
		// See: https://github.com/microsoft/vscode/issues/191288
		const window = getWindow(this.element);
		consoleObservableLogger.debug(`createContentArea(parent=${parent}): window → ${window}`);
		const agentsTitle = localize('agentsWindowTitle', "Agents");
		consoleObservableLogger.debug(`createContentArea(parent=${parent}): agentsTitle → ${agentsTitle}`);
		if (isMacintosh) {
			consoleObservableLogger.debug(`>>> Entering createContentArea(parent=${parent})`);
			const initialTitle = this.productService.nameLong;
			if (!window.document.title || window.document.title === initialTitle) {
				consoleObservableLogger.debug(`createContentArea(parent=${parent}): initialTitle → ${initialTitle}`);
				window.document.title = `${agentsTitle} \u200b`;
			consoleObservableLogger.debug(`<<< Exiting createContentArea(parent=${parent})`);
			}
		}
		window.document.title = agentsTitle;

		const result = super.createContentArea(parent);
		consoleObservableLogger.debug(`createContentArea(parent=${parent}): result → ${result}`);
		const targetWindow = getWindow(parent);
		consoleObservableLogger.debug(`createContentArea(parent=${parent}): targetWindow → ${targetWindow}`);
		const targetWindowId = getWindowId(targetWindow);
		consoleObservableLogger.debug(`createContentArea(parent=${parent}): targetWindowId → ${targetWindowId}`);

		// Custom Window Controls (Native Windows/Linux) when window.controlsStyle is "custom"
		if (
			!hasNativeTitlebar(this.configurationService) &&		// not for native title bars
			!useWindowControlsOverlay(this.configurationService) &&	// not when controls are natively drawn
			this.windowControlsContainer
		) {

			// Minimize
			const minimizeIcon = append(this.windowControlsContainer, $('div.window-icon.window-minimize' + ThemeIcon.asCSSSelector(Codicon.chromeMinimize)));
			consoleObservableLogger.debug(`createContentArea(parent=${parent}): minimizeIcon → ${minimizeIcon}`);
			this._register(addDisposableListener(minimizeIcon, EventType.CLICK, () => {
				this.nativeHostService.minimizeWindow({ targetWindowId });
			}));

			// Restore
			this.maxRestoreControl = append(this.windowControlsContainer, $('div.window-icon.window-max-restore'));
			this._register(addDisposableListener(this.maxRestoreControl, EventType.CLICK, async () => {
				const maximized = await this.nativeHostService.isMaximized({ targetWindowId });
				consoleObservableLogger.debug(`createContentArea(parent=${parent}): maximized → ${maximized}`);
				if (maximized) {
					return this.nativeHostService.unmaximizeWindow({ targetWindowId });
				}

				return this.nativeHostService.maximizeWindow({ targetWindowId });
			}));

			// Close
			const closeIcon = append(this.windowControlsContainer, $('div.window-icon.window-close' + ThemeIcon.asCSSSelector(Codicon.chromeClose)));
			consoleObservableLogger.debug(`createContentArea(parent=${parent}): closeIcon → ${closeIcon}`);
			this._register(addDisposableListener(closeIcon, EventType.CLICK, () => {
				this.nativeHostService.closeWindow({ targetWindowId });
			}));

			// Resizer
			this.resizer = append(this.rootContainer, $('div.resizer'));
			this._register(Event.runAndSubscribe(this.layoutService.onDidChangeWindowMaximized, ({ windowId, maximized }) => {
				if (windowId === targetWindowId) {
					this.onDidChangeWindowMaximized(maximized);
				}
			}, { windowId: targetWindowId, maximized: this.layoutService.isWindowMaximized(targetWindow) }));
		}

		// Window System Context Menu
		// See https://github.com/electron/electron/issues/24893
		if (isWindows && !hasNativeTitlebar(this.configurationService)) {
			this._register(this.nativeHostService.onDidTriggerWindowSystemContextMenu(({ windowId, x, y }) => {
				if (targetWindowId !== windowId) {
					return;
				}

				const zoomFactor = getZoomFactor(getWindow(this.element));
				consoleObservableLogger.debug(`createContentArea(parent=${parent}): zoomFactor → ${zoomFactor}`);
				this.onContextMenu(new MouseEvent(EventType.MOUSE_UP, { clientX: x / zoomFactor, clientY: y / zoomFactor }));
			}));
		}

		return result;
	}

	private onDidChangeWindowMaximized(maximized: boolean): void {
		if (this.maxRestoreControl) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeWindowMaximized(maximized=${maximized})`);
			if (maximized) {
				this.maxRestoreControl.classList.remove(...ThemeIcon.asClassNameArray(Codicon.chromeMaximize));
				this.maxRestoreControl.classList.add(...ThemeIcon.asClassNameArray(Codicon.chromeRestore));
			} else {
				this.maxRestoreControl.classList.remove(...ThemeIcon.asClassNameArray(Codicon.chromeRestore));
				this.maxRestoreControl.classList.add(...ThemeIcon.asClassNameArray(Codicon.chromeMaximize));
			consoleObservableLogger.debug(`<<< Exiting onDidChangeWindowMaximized(maximized=${maximized})`);
			}
		}

		if (this.resizer) {
			if (maximized) {
				hide(this.resizer);
			} else {
				show(this.resizer);
			}
		}
	}

	private async handleWindowsAlwaysOnTop(targetWindowId: number, contextKeyService: IContextKeyService): Promise<void> {
		const isWindowAlwaysOnTopContext = IsWindowAlwaysOnTopContext.bindTo(contextKeyService);
		consoleObservableLogger.debug(`handleWindowsAlwaysOnTop(targetWindowId=${targetWindowId},contextKeyService=${contextKeyService}): isWindowAlwaysOnTopContext → ${isWindowAlwaysOnTopContext}`);

		this._register(this.nativeHostService.onDidChangeWindowAlwaysOnTop(({ windowId, alwaysOnTop }) => {
			consoleObservableLogger.debug(`>>> Entering handleWindowsAlwaysOnTop(targetWindowId=${targetWindowId},contextKeyService=${contextKeyService})`);
			if (windowId === targetWindowId) {
				isWindowAlwaysOnTopContext.set(alwaysOnTop);
			consoleObservableLogger.debug(`<<< Exiting handleWindowsAlwaysOnTop(targetWindowId=${targetWindowId},contextKeyService=${contextKeyService})`);
			}
		}));

		isWindowAlwaysOnTopContext.set(await this.nativeHostService.isWindowAlwaysOnTop({ targetWindowId }));
	}

	override updateStyles(): void {
		super.updateStyles();

		if (this.element) {
			consoleObservableLogger.debug('>>> Entering updateStyles()');
			if (useWindowControlsOverlay(this.configurationService)) {
				if (
					!this.cachedWindowControlStyles ||
					this.cachedWindowControlStyles.bgColor !== this.element.style.backgroundColor ||
					this.cachedWindowControlStyles.fgColor !== this.element.style.color
				) {
					consoleObservableLogger.debug('<<< Exiting updateStyles()');
					this.cachedWindowControlStyles = {
						bgColor: this.element.style.backgroundColor,
						fgColor: this.element.style.color
					};
					this.nativeHostService.updateWindowControls({
						targetWindowId: getWindowId(getWindow(this.element)),
						backgroundColor: this.element.style.backgroundColor,
						foregroundColor: this.element.style.color
					});
				}
			}
		}
		consoleObservableLogger.debug(`updateStyles(): this.cachedWindowControlStyles → ${this.cachedWindowControlStyles}`);
	}

	override layout(width: number, height: number): void {
		super.layout(width, height);

		if (useWindowControlsOverlay(this.configurationService)) {
			consoleObservableLogger.debug(`>>> Entering layout(width=${width},height=${height})`);
			const newHeight = Math.round(height * getZoomFactor(getWindow(this.element)));
			if (newHeight !== this.cachedWindowControlHeight) {
				consoleObservableLogger.debug(`<<< Exiting layout(width=${width},height=${height})`);
				this.cachedWindowControlHeight = newHeight;
				this.nativeHostService.updateWindowControls({
					targetWindowId: getWindowId(getWindow(this.element)),
					height: newHeight
				});
			}
		}
	}
}

class MainNativeTitlebarPart extends NativeTitlebarPart {

	constructor(
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IHostService hostService: IHostService,
		@IProductService productService: IProductService,
		@INativeHostService nativeHostService: INativeHostService,
	) {
		super(Parts.TITLEBAR_PART, mainWindow, contextMenuService, configurationService, instantiationService, themeService, storageService, layoutService, contextKeyService, hostService, productService, nativeHostService);
	}
}

class AuxiliaryNativeTitlebarPart extends NativeTitlebarPart implements IAuxiliaryTitlebarPart {

	private static COUNTER = 1;

	get height() { return this.minimumHeight; }

	constructor(
		readonly container: HTMLElement,
		private readonly mainTitlebar: TitlebarPart,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IHostService hostService: IHostService,
		@IProductService productService: IProductService,
		@INativeHostService nativeHostService: INativeHostService,
	) {
		const id = AuxiliaryNativeTitlebarPart.COUNTER++;
		super(`workbench.parts.auxiliaryTitle.${id}`, getWindow(container), contextMenuService, configurationService, instantiationService, themeService, storageService, layoutService, contextKeyService, hostService, productService, nativeHostService);
	}

	override get preventZoom(): boolean {
		return getZoomFactor(getWindow(this.element)) < 1 || !this.mainTitlebar.hasZoomableElements;
	}
}

export class NativeTitleService extends TitleService {

	protected override createMainTitlebarPart(): MainNativeTitlebarPart {
		consoleObservableLogger.debug('>>> Entering createMainTitlebarPart()');
		consoleObservableLogger.debug('<<< Exiting createMainTitlebarPart()');
		return this.instantiationService.createInstance(MainNativeTitlebarPart);
	}

	protected override doCreateAuxiliaryTitlebarPart(container: HTMLElement, _editorGroupsContainer: IEditorGroupsContainer, instantiationService: IInstantiationService): AuxiliaryNativeTitlebarPart {
		consoleObservableLogger.debug(`>>> Entering doCreateAuxiliaryTitlebarPart(container=${container},_editorGroupsContainer=${_editorGroupsContainer},instantiationService=${instantiationService})`);
		consoleObservableLogger.debug(`<<< Exiting doCreateAuxiliaryTitlebarPart(container=${container},_editorGroupsContainer=${_editorGroupsContainer},instantiationService=${instantiationService})`);
		return instantiationService.createInstance(AuxiliaryNativeTitlebarPart, container, this.mainPart);
	}
}
