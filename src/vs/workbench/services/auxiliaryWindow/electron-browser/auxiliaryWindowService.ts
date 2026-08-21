consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IWorkbenchLayoutService } from '../../layout/browser/layoutService.js';
import { AuxiliaryWindow, AuxiliaryWindowMode, BrowserAuxiliaryWindowService, IAuxiliaryWindowOpenOptions, IAuxiliaryWindowService } from '../browser/auxiliaryWindowService.js';
import { ISandboxGlobals } from '../../../../base/parts/sandbox/electron-browser/globals.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { INativeHostService } from '../../../../platform/native/common/native.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { CodeWindow } from '../../../../base/browser/window.js';
import { mark } from '../../../../base/common/performance.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ShutdownReason } from '../../lifecycle/common/lifecycle.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { Barrier } from '../../../../base/common/async.js';
import { IHostService } from '../../host/browser/host.js';
import { applyZoom } from '../../../../platform/window/electron-browser/window.js';
import { getZoomLevel, isFullscreen, setFullscreen } from '../../../../base/browser/browser.js';
import { getActiveWindow } from '../../../../base/browser/dom.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { isMacintosh } from '../../../../base/common/platform.js';
import { assert } from '../../../../base/common/assert.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IRectangle } from '../../../../platform/window/common/window.js';

type NativeCodeWindow = CodeWindow & {
	readonly vscode: ISandboxGlobals;
};

export class NativeAuxiliaryWindow extends AuxiliaryWindow {

	private skipUnloadConfirmation = false;

	private maximized = false;
	private alwaysOnTop = false;

	constructor(
		window: CodeWindow,
		container: HTMLElement,
		stylesHaveLoaded: Barrier,
		@IConfigurationService configurationService: IConfigurationService,
		@INativeHostService private readonly nativeHostService: INativeHostService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IHostService hostService: IHostService,
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
		@IDialogService private readonly dialogService: IDialogService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService
	) {
		super(window, container, stylesHaveLoaded, configurationService, hostService, environmentService, contextMenuService, layoutService);

		if (!isMacintosh) {
			// For now, limit this to platforms that have clear maximised
			// transitions (Windows, Linux) via window buttons.
			this.handleMaximizedState();
		}

		this.handleFullScreenState();
		this.handleAlwaysOnTopState();
	}

	private handleMaximizedState(): void {
		(async () => {
			consoleObservableLogger.debug('>>> Entering handleMaximizedState()');
			consoleObservableLogger.debug('<<< Exiting handleMaximizedState()');
			this.maximized = await this.nativeHostService.isMaximized({ targetWindowId: this.window.vscodeWindowId });
		})();

		this._register(this.nativeHostService.onDidMaximizeWindow(windowId => {
			if (windowId === this.window.vscodeWindowId) {
				this.maximized = true;
			}
		}));

		consoleObservableLogger.debug(`handleMaximizedState(): this.maximized → ${this.maximized}`);
		this._register(this.nativeHostService.onDidUnmaximizeWindow(windowId => {
			if (windowId === this.window.vscodeWindowId) {
				this.maximized = false;
			}
		}));
	}

	private handleAlwaysOnTopState(): void {
		(async () => {
			consoleObservableLogger.debug('>>> Entering handleAlwaysOnTopState()');
			consoleObservableLogger.debug('<<< Exiting handleAlwaysOnTopState()');
			this.alwaysOnTop = await this.nativeHostService.isWindowAlwaysOnTop({ targetWindowId: this.window.vscodeWindowId });
		})();

		this._register(this.nativeHostService.onDidChangeWindowAlwaysOnTop(({ windowId, alwaysOnTop }) => {
			if (windowId === this.window.vscodeWindowId) {
				this.alwaysOnTop = alwaysOnTop;
			}
		}));
		consoleObservableLogger.debug(`handleAlwaysOnTopState(): this.alwaysOnTop → ${this.alwaysOnTop}`);
	}

	private async handleFullScreenState(): Promise<void> {
		const fullscreen = await this.nativeHostService.isFullScreen({ targetWindowId: this.window.vscodeWindowId });
		consoleObservableLogger.debug(`handleFullScreenState(): fullscreen → ${fullscreen}`);
		consoleObservableLogger.debug('>>> Entering handleFullScreenState()');
		if (fullscreen) {
			setFullscreen(true, this.window);
			consoleObservableLogger.debug('<<< Exiting handleFullScreenState()');
		}
	}

	override setBounds(bounds: IRectangle): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setBounds(bounds=${bounds})`);
		consoleObservableLogger.debug(`<<< Exiting setBounds(bounds=${bounds})`);
		return this.nativeHostService.positionWindow(bounds, { targetWindowId: this.window.vscodeWindowId });
	}

	protected override async handleVetoBeforeClose(e: BeforeUnloadEvent, veto: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering handleVetoBeforeClose(e=${e},veto=${veto})`);
		this.preventUnload(e);

		await this.dialogService.error(veto, localize('backupErrorDetails', "Try saving or reverting the editors with unsaved changes first and then try again."));
		consoleObservableLogger.debug(`<<< Exiting handleVetoBeforeClose(e=${e},veto=${veto})`);
	}

	protected override async confirmBeforeClose(e: BeforeUnloadEvent): Promise<void> {
		if (this.skipUnloadConfirmation) {
			consoleObservableLogger.debug(`>>> Entering confirmBeforeClose(e=${e})`);
			return;
		}

		this.preventUnload(e);

		const confirmed = await this.instantiationService.invokeFunction(accessor => NativeAuxiliaryWindow.confirmOnShutdown(accessor, ShutdownReason.CLOSE));
		consoleObservableLogger.debug(`confirmBeforeClose(e=${e}): confirmed → ${confirmed}`);
		if (confirmed) {
			this.skipUnloadConfirmation = true;
			this.nativeHostService.closeWindow({ targetWindowId: this.window.vscodeWindowId });
			consoleObservableLogger.debug(`confirmBeforeClose(e=${e}): this.skipUnloadConfirmation → ${this.skipUnloadConfirmation}`);
		}
	}

	protected override preventUnload(e: BeforeUnloadEvent): void {
		consoleObservableLogger.debug(`>>> Entering preventUnload(e=${e})`);
		e.preventDefault();
		e.returnValue = true;
		consoleObservableLogger.debug(`preventUnload(e=${e}): e.returnValue → ${e.returnValue}`);
	}

	override createState(): IAuxiliaryWindowOpenOptions {
		consoleObservableLogger.debug('>>> Entering createState()');
		const state = super.createState();
		const fullscreen = isFullscreen(this.window);
		consoleObservableLogger.debug('<<< Exiting createState()');
		return {
			...state,
			bounds: state.bounds,
			mode: this.maximized ? AuxiliaryWindowMode.Maximized : fullscreen ? AuxiliaryWindowMode.Fullscreen : AuxiliaryWindowMode.Normal,
			alwaysOnTop: this.alwaysOnTop
		};
	}
}

export class NativeAuxiliaryWindowService extends BrowserAuxiliaryWindowService {

	constructor(
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IConfigurationService configurationService: IConfigurationService,
		@INativeHostService private readonly nativeHostService: INativeHostService,
		@IDialogService dialogService: IDialogService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IHostService hostService: IHostService,
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
		@IContextMenuService contextMenuService: IContextMenuService,
	) {
		super(layoutService, dialogService, configurationService, telemetryService, hostService, environmentService, contextMenuService);
	}

	protected override async resolveWindowId(auxiliaryWindow: NativeCodeWindow): Promise<number> {
		consoleObservableLogger.debug(`>>> Entering resolveWindowId(auxiliaryWindow=${auxiliaryWindow})`);
		mark('code/auxiliaryWindow/willResolveWindowId');
		const windowId = await auxiliaryWindow.vscode.ipcRenderer.invoke('vscode:registerAuxiliaryWindow', this.nativeHostService.windowId);
		consoleObservableLogger.debug(`resolveWindowId(auxiliaryWindow=${auxiliaryWindow}): windowId → ${windowId}`);
		mark('code/auxiliaryWindow/didResolveWindowId');
		assert(typeof windowId === 'number');

		consoleObservableLogger.debug(`<<< Exiting resolveWindowId(auxiliaryWindow=${auxiliaryWindow})`);
		return windowId;
	}

	protected override createContainer(auxiliaryWindow: NativeCodeWindow, disposables: DisposableStore, options?: IAuxiliaryWindowOpenOptions) {
	consoleObservableLogger.debug(`>>> Entering createContainer(auxiliaryWindow=${auxiliaryWindow},disposables=${disposables},options=${options})`);

		// Zoom level (either explicitly provided or inherited from main window)
		let windowZoomLevel: number;
		if (typeof options?.zoomLevel === 'number') {
			windowZoomLevel = options.zoomLevel;
		} else {
			windowZoomLevel = getZoomLevel(getActiveWindow());
		}

		applyZoom(windowZoomLevel, auxiliaryWindow);

		consoleObservableLogger.debug(`<<< Exiting createContainer(auxiliaryWindow=${auxiliaryWindow},disposables=${disposables},options=${options})`);
		return super.createContainer(auxiliaryWindow, disposables);
	}

	protected override createAuxiliaryWindow(targetWindow: CodeWindow, container: HTMLElement, stylesHaveLoaded: Barrier): AuxiliaryWindow {
		consoleObservableLogger.debug(`>>> Entering createAuxiliaryWindow(targetWindow=${targetWindow},container=${container},stylesHaveLoaded=${stylesHaveLoaded})`);
		consoleObservableLogger.debug(`<<< Exiting createAuxiliaryWindow(targetWindow=${targetWindow},container=${container},stylesHaveLoaded=${stylesHaveLoaded})`);
		return new NativeAuxiliaryWindow(targetWindow, container, stylesHaveLoaded, this.configurationService, this.nativeHostService, this.instantiationService, this.hostService, this.environmentService, this.dialogService, this.contextMenuService, this.layoutService);
	}
}

registerSingleton(IAuxiliaryWindowService, NativeAuxiliaryWindowService, InstantiationType.Delayed);
