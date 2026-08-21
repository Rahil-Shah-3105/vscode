consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { IBrowserElementCommentsUpdate, IBrowserElementSelectionOptions, IBrowserViewAudience, IBrowserViewBounds, IBrowserViewState, IBrowserViewService, IBrowserViewCaptureScreenshotOptions, IBrowserViewFindInPageOptions, BrowserViewCommandId, IBrowserViewOwner, IBrowserViewInfo, IBrowserViewCreatedEvent, IBrowserViewOpenOptions, IBrowserViewCreateOptions, IBrowserViewWindowConfiguration, IBrowserDeviceProfile } from '../common/browserView.js';
import { clipboard, Menu, MenuItem } from 'electron';
import { IEnvironmentMainService } from '../../environment/electron-main/environmentMainService.js';
import { createDecorator, IInstantiationService } from '../../instantiation/common/instantiation.js';
import { BrowserView } from './browserView.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IWindowsMainService } from '../../windows/electron-main/windows.js';
import { BrowserSession } from './browserSession.js';
import { IApplicationStorageMainService } from '../../storage/electron-main/storageMainService.js';
import { IPermissionCategoryState } from '../common/browserPermissions.js';
import { IntegratedBrowserOpenSource, logBrowserOpen } from '../common/browserViewTelemetry.js';
import { ITelemetryService } from '../../telemetry/common/telemetry.js';
import { localize } from '../../../nls.js';
import { INativeHostMainService } from '../../native/electron-main/nativeHostMainService.js';
import { htmlAttributeEncodeValue } from '../../../base/common/strings.js';
import { BrowserViewInspectElementId } from './browserViewInspector.js';
import { equals } from '../../../base/common/objects.js';
import { URI } from '../../../base/common/uri.js';

export const IBrowserViewMainService = createDecorator<IBrowserViewMainService>('browserViewMainService');

export interface IBrowserViewMainService extends IBrowserViewService {
	readonly _serviceBrand: undefined;

	tryGetBrowserView(id: string): BrowserView | undefined;

	/** Create a new target and return it. */
	createTarget(url: string, owner: IBrowserViewOwner, browserContextId?: string, audience?: IBrowserViewAudience): Promise<BrowserView>;
}

export class BrowserViewMainService extends Disposable implements IBrowserViewMainService {
	declare readonly _serviceBrand: undefined;

	/**
	 * Check if a webContents belongs to an integrated browser view.
	 * Delegates to {@link BrowserSession.isBrowserViewWebContents}.
	 */
	static isBrowserViewWebContents(contents: Electron.WebContents): boolean {
		consoleObservableLogger.debug(`>>> Entering isBrowserViewWebContents(contents=${contents})`);
		consoleObservableLogger.debug(`<<< Exiting isBrowserViewWebContents(contents=${contents})`);
		return BrowserSession.isBrowserViewWebContents(contents);
	}

	private readonly browserViews = this._register(new DisposableMap<string, BrowserView>());

	/**
	 * Per-window configuration applied to the browser views that window owns.
	 * Entries are dropped when the window is destroyed.
	 */
	private readonly _windowConfigurations = new Map<number, IBrowserViewWindowConfiguration>();
	private readonly _windowCloseSubscriptions = this._register(new DisposableMap<number>());

	private readonly _onDidCreateBrowserView = this._register(new Emitter<IBrowserViewCreatedEvent>());
	readonly onDidCreateBrowserView: Event<IBrowserViewCreatedEvent> = this._onDidCreateBrowserView.event;

	constructor(
		@IEnvironmentMainService private readonly environmentMainService: IEnvironmentMainService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWindowsMainService private readonly windowsMainService: IWindowsMainService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@INativeHostMainService private readonly nativeHostMainService: INativeHostMainService,
		@IApplicationStorageMainService private readonly applicationStorageMainService: IApplicationStorageMainService
	) {
		super();
	}

	async getOrCreateBrowserView(id: string, options: IBrowserViewCreateOptions): Promise<IBrowserViewInfo> {
		const associatedResource = URI.revive(options.associatedResource);
		consoleObservableLogger.debug(`getOrCreateBrowserView(id=${id},options=${options}): associatedResource → ${associatedResource}`);
		if (this.browserViews.has(id)) {
			consoleObservableLogger.debug(`>>> Entering getOrCreateBrowserView(id=${id},options=${options})`);
			const view = this.browserViews.get(id)!;
			consoleObservableLogger.debug(`<<< Exiting getOrCreateBrowserView(id=${id},options=${options})`);
			return this._getViewInfo(view);
		}

		const ownerWindow = this.windowsMainService.getWindowById(options.owner.mainWindowId);
		consoleObservableLogger.debug(`getOrCreateBrowserView(id=${id},options=${options}): ownerWindow → ${ownerWindow}`);
		if (!ownerWindow) {
			throw new Error(`Owner window with ID ${options.owner.mainWindowId} not found`);
		}

		const browserSession = BrowserSession.getOrCreate(
			this.instantiationService,
			id,
			options.sessionOptions,
			this.environmentMainService.workspaceStorageHome,
			ownerWindow.openedWorkspace?.id
		);

		const view = this.createBrowserView(id, options.owner, browserSession, associatedResource);
		consoleObservableLogger.debug(`getOrCreateBrowserView(id=${id},options=${options}): view → ${view}`);
		if (options.initialState?.audiences) {
			view.setAudiences(options.initialState.audiences);
		}

		if (options.initialState?.url) {
			void view.loadURL(options.initialState.url);
		}

		const info = {
			...this._getViewInfo(view),
			state: {
				...view.getState(),
				...options.initialState
			}
		};
		this._onDidCreateBrowserView.fire({ info });
		return info;
	}

	tryGetBrowserView(id: string): BrowserView | undefined {
		consoleObservableLogger.debug(`>>> Entering tryGetBrowserView(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting tryGetBrowserView(id=${id})`);
		return this.browserViews.get(id);
	}

	async createTarget(url: string, owner: IBrowserViewOwner, browserContextId?: string, audience?: IBrowserViewAudience): Promise<BrowserView> {
		consoleObservableLogger.debug(`>>> Entering createTarget(url=${url},owner=${owner},browserContextId=${browserContextId},audience=${audience})`);
		const browserSession = browserContextId ? BrowserSession.get(browserContextId) : undefined;

		consoleObservableLogger.debug(`<<< Exiting createTarget(url=${url},owner=${owner},browserContextId=${browserContextId},audience=${audience})`);
		return this.openNew(url, {
			owner,
			session: browserSession,
			openOptions: { preserveFocus: true },
			source: 'cdpCreated',
			audience
		});
	}

	/**
	 * Get a browser view or throw if not found
	 */
	private _getBrowserView(id: string): BrowserView {
		const view = this.browserViews.get(id);
		consoleObservableLogger.debug(`_getBrowserView(id=${id}): view → ${view}`);
		if (!view) {
			consoleObservableLogger.debug(`>>> Entering _getBrowserView(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting _getBrowserView(id=${id})`);
			throw new Error(`Browser view ${id} not found`);
		}
		return view;
	}

	private _getViewInfo(view: BrowserView): IBrowserViewInfo {
		consoleObservableLogger.debug(`>>> Entering _getViewInfo(view=${view})`);
		return {
			id: view.id,
			owner: view.owner,
			associatedResource: view.associatedResource,
			state: view.getState()
		};
		consoleObservableLogger.debug(`<<< Exiting _getViewInfo(view=${view})`);
	}

	async getBrowserViews(windowId?: number): Promise<IBrowserViewInfo[]> {
		const result: IBrowserViewInfo[] = [];
		for (const [, view] of this.browserViews) {
			consoleObservableLogger.debug(`>>> Entering getBrowserViews(windowId=${windowId})`);
			if (windowId !== undefined && view.owner.mainWindowId !== windowId) {
				continue;
			}
			consoleObservableLogger.debug(`<<< Exiting getBrowserViews(windowId=${windowId})`);
			result.push(this._getViewInfo(view));
		}
		return result;
	}

	onDynamicDidNavigate(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidNavigate(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidNavigate(id=${id})`);
		return this._getBrowserView(id).onDidNavigate;
	}

	onDynamicDidChangeLoadingState(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeLoadingState(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeLoadingState(id=${id})`);
		return this._getBrowserView(id).onDidChangeLoadingState;
	}

	onDynamicDidChangeFocus(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeFocus(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeFocus(id=${id})`);
		return this._getBrowserView(id).onDidChangeFocus;
	}

	onDynamicDidChangeVisibility(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeVisibility(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeVisibility(id=${id})`);
		return this._getBrowserView(id).onDidChangeVisibility;
	}

	onDynamicDidChangeDevToolsState(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeDevToolsState(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeDevToolsState(id=${id})`);
		return this._getBrowserView(id).onDidChangeDevToolsState;
	}

	onDynamicDidKeyCommand(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidKeyCommand(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidKeyCommand(id=${id})`);
		return this._getBrowserView(id).onDidKeyCommand;
	}

	onDynamicDidChangeTitle(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeTitle(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeTitle(id=${id})`);
		return this._getBrowserView(id).onDidChangeTitle;
	}

	onDynamicDidChangeFavicon(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeFavicon(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeFavicon(id=${id})`);
		return this._getBrowserView(id).onDidChangeFavicon;
	}

	onDynamicDidFindInPage(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidFindInPage(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidFindInPage(id=${id})`);
		return this._getBrowserView(id).onDidFindInPage;
	}

	onDynamicDidClose(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidClose(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidClose(id=${id})`);
		return this._getBrowserView(id).onDidClose;
	}

	onDynamicDidSelectElement(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidSelectElement(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidSelectElement(id=${id})`);
		return this._getBrowserView(id).inspector.onDidSelectElement;
	}

	onDynamicDidRemoveElementComment(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidRemoveElementComment(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidRemoveElementComment(id=${id})`);
		return this._getBrowserView(id).inspector.onDidRemoveElementComment;
	}

	onDynamicDidChangeElementSelectionState(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeElementSelectionState(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeElementSelectionState(id=${id})`);
		return this._getBrowserView(id).inspector.onDidChangeElementSelectionState;
	}

	onDynamicDidPickArea(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidPickArea(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidPickArea(id=${id})`);
		return this._getBrowserView(id).inspector.onDidPickArea;
	}

	onDynamicDidChangeAreaSelectionActive(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeAreaSelectionActive(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeAreaSelectionActive(id=${id})`);
		return this._getBrowserView(id).inspector.onDidChangeAreaSelectionActive;
	}

	onDynamicDidChangeDeviceEmulation(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeDeviceEmulation(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeDeviceEmulation(id=${id})`);
		return this._getBrowserView(id).emulator.onDidChange;
	}

	onDynamicDidChangeRemoteStatus(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeRemoteStatus(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeRemoteStatus(id=${id})`);
		return this._getBrowserView(id).onDidChangeRemoteStatus;
	}

	onDynamicDidChangeAudiences(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangeAudiences(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangeAudiences(id=${id})`);
		return this._getBrowserView(id).onDidChangeAudiences;
	}

	onDynamicDidRequestPermission(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidRequestPermission(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidRequestPermission(id=${id})`);
		return this._getBrowserView(id).onDidRequestPermission;
	}

	onDynamicDidChangePermissions(id: string) {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidChangePermissions(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidChangePermissions(id=${id})`);
		return this._getBrowserView(id).onDidChangePermissions;
	}

	async getState(id: string): Promise<IBrowserViewState> {
		consoleObservableLogger.debug(`>>> Entering getState(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getState(id=${id})`);
		return this._getBrowserView(id).getState();
	}

	async setAudience(id: string, audience: IBrowserViewAudience, enabled: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setAudience(id=${id},audience=${audience},enabled=${enabled})`);
		this._getBrowserView(id).setAudience(audience, enabled);
		consoleObservableLogger.debug(`<<< Exiting setAudience(id=${id},audience=${audience},enabled=${enabled})`);
	}

	async destroyBrowserView(id: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering destroyBrowserView(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting destroyBrowserView(id=${id})`);
		return this.browserViews.deleteAndDispose(id);
	}

	async layout(id: string, bounds: IBrowserViewBounds): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering layout(id=${id},bounds=${bounds})`);
		consoleObservableLogger.debug(`<<< Exiting layout(id=${id},bounds=${bounds})`);
		return this._getBrowserView(id).layout(bounds);
	}

	async setVisible(id: string, visible: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setVisible(id=${id},visible=${visible})`);
		consoleObservableLogger.debug(`<<< Exiting setVisible(id=${id},visible=${visible})`);
		return this._getBrowserView(id).setVisible(visible);
	}

	async loadURL(id: string, url: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering loadURL(id=${id},url=${url})`);
		consoleObservableLogger.debug(`<<< Exiting loadURL(id=${id},url=${url})`);
		return this._getBrowserView(id).loadURL(url);
	}

	async getURL(id: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getURL(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getURL(id=${id})`);
		return this._getBrowserView(id).getURL();
	}

	async goBack(id: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering goBack(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting goBack(id=${id})`);
		return this._getBrowserView(id).goBack();
	}

	async goForward(id: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering goForward(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting goForward(id=${id})`);
		return this._getBrowserView(id).goForward();
	}

	async reload(id: string, hard?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering reload(id=${id},hard=${hard})`);
		consoleObservableLogger.debug(`<<< Exiting reload(id=${id},hard=${hard})`);
		return this._getBrowserView(id).reload(hard);
	}

	async toggleDevTools(id: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering toggleDevTools(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting toggleDevTools(id=${id})`);
		return this._getBrowserView(id).toggleDevTools();
	}

	async canGoBack(id: string): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering canGoBack(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting canGoBack(id=${id})`);
		return this._getBrowserView(id).canGoBack();
	}

	async canGoForward(id: string): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering canGoForward(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting canGoForward(id=${id})`);
		return this._getBrowserView(id).canGoForward();
	}

	async captureScreenshot(id: string, options?: IBrowserViewCaptureScreenshotOptions): Promise<VSBuffer> {
		consoleObservableLogger.debug(`>>> Entering captureScreenshot(id=${id},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting captureScreenshot(id=${id},options=${options})`);
		return this._getBrowserView(id).captureScreenshot(options);
	}

	async focus(id: string, force?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering focus(id=${id},force=${force})`);
		consoleObservableLogger.debug(`<<< Exiting focus(id=${id},force=${force})`);
		return this._getBrowserView(id).focus(force);
	}

	async findInPage(id: string, text: string, options?: IBrowserViewFindInPageOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering findInPage(id=${id},text=${text},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting findInPage(id=${id},text=${text},options=${options})`);
		return this._getBrowserView(id).findInPage(text, options);
	}

	async stopFindInPage(id: string, keepSelection?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering stopFindInPage(id=${id},keepSelection=${keepSelection})`);
		consoleObservableLogger.debug(`<<< Exiting stopFindInPage(id=${id},keepSelection=${keepSelection})`);
		return this._getBrowserView(id).stopFindInPage(keepSelection);
	}

	async getSelectedText(id: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getSelectedText(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getSelectedText(id=${id})`);
		return this._getBrowserView(id).getSelectedText();
	}

	async clearStorage(id: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering clearStorage(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting clearStorage(id=${id})`);
		return this._getBrowserView(id).clearStorage();
	}

	async setBrowserZoomIndex(id: string, zoomIndex: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setBrowserZoomIndex(id=${id},zoomIndex=${zoomIndex})`);
		consoleObservableLogger.debug(`<<< Exiting setBrowserZoomIndex(id=${id},zoomIndex=${zoomIndex})`);
		return this._getBrowserView(id).setBrowserZoomIndex(zoomIndex);
	}

	async setDeviceEmulation(id: string, device: IBrowserDeviceProfile | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setDeviceEmulation(id=${id},device=${device})`);
		consoleObservableLogger.debug(`<<< Exiting setDeviceEmulation(id=${id},device=${device})`);
		return this._getBrowserView(id).emulator.setDevice(device);
	}

	async trustCertificate(id: string, host: string, fingerprint: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering trustCertificate(id=${id},host=${host},fingerprint=${fingerprint})`);
		consoleObservableLogger.debug(`<<< Exiting trustCertificate(id=${id},host=${host},fingerprint=${fingerprint})`);
		return this._getBrowserView(id).trustCertificate(host, fingerprint);
	}

	async untrustCertificate(id: string, host: string, fingerprint: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering untrustCertificate(id=${id},host=${host},fingerprint=${fingerprint})`);
		consoleObservableLogger.debug(`<<< Exiting untrustCertificate(id=${id},host=${host},fingerprint=${fingerprint})`);
		return this._getBrowserView(id).untrustCertificate(host, fingerprint);
	}

	async deleteBrowserHistory(id: string, entryIds?: readonly number[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering deleteBrowserHistory(id=${id},entryIds=${entryIds})`);
		this._getBrowserView(id).session.history.delete(entryIds);
		consoleObservableLogger.debug(`<<< Exiting deleteBrowserHistory(id=${id},entryIds=${entryIds})`);
	}

	async setPermissions(id: string, origin: string, grants: readonly IPermissionCategoryState[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setPermissions(id=${id},origin=${origin},grants=${grants})`);
		this._getBrowserView(id).session.permissions.set(origin, grants);
		consoleObservableLogger.debug(`<<< Exiting setPermissions(id=${id},origin=${origin},grants=${grants})`);
	}

	async selectDevice(id: string, requestId: string, deviceId: string | null): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering selectDevice(id=${id},requestId=${requestId},deviceId=${deviceId})`);
		this._getBrowserView(id).selectDevice(requestId, deviceId);
		consoleObservableLogger.debug(`<<< Exiting selectDevice(id=${id},requestId=${requestId},deviceId=${deviceId})`);
	}

	async clearGlobalStorage(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering clearGlobalStorage()');
		const browserSession = BrowserSession.getOrCreateGlobal(this.instantiationService);
		consoleObservableLogger.debug(`clearGlobalStorage(): browserSession → ${browserSession}`);
		browserSession.connectStorage(this.applicationStorageMainService);
		await browserSession.clearData();
		consoleObservableLogger.debug('<<< Exiting clearGlobalStorage()');
	}

	async clearWorkspaceStorage(workspaceId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering clearWorkspaceStorage(workspaceId=${workspaceId})`);
		const browserSession = BrowserSession.getOrCreateWorkspace(
			this.instantiationService,
			workspaceId,
			this.environmentMainService.workspaceStorageHome
		);
		browserSession.connectStorage(this.applicationStorageMainService);
		await browserSession.clearData();
		consoleObservableLogger.debug(`<<< Exiting clearWorkspaceStorage(workspaceId=${workspaceId})`);
	}

	async getConsoleLogs(id: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering getConsoleLogs(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getConsoleLogs(id=${id})`);
		return this._getBrowserView(id).getConsoleLogs();
	}

	async toggleElementSelection(id: string, enabled?: boolean, options?: IBrowserElementSelectionOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering toggleElementSelection(id=${id},enabled=${enabled},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting toggleElementSelection(id=${id},enabled=${enabled},options=${options})`);
		return this._getBrowserView(id).inspector.toggleElementSelection(enabled, options);
	}

	async setElementComments(id: string, update: IBrowserElementCommentsUpdate): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setElementComments(id=${id},update=${update})`);
		this._getBrowserView(id).inspector.setElementComments(update);
		consoleObservableLogger.debug(`<<< Exiting setElementComments(id=${id},update=${update})`);
	}

	async toggleAreaSelection(id: string, enabled?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering toggleAreaSelection(id=${id},enabled=${enabled})`);
		consoleObservableLogger.debug(`<<< Exiting toggleAreaSelection(id=${id},enabled=${enabled})`);
		return this._getBrowserView(id).inspector.toggleAreaSelection(enabled);
	}

	async updateWindowConfiguration(windowId: number, config: IBrowserViewWindowConfiguration): Promise<void> {
		const oldConfig = this._windowConfigurations.get(windowId);
		consoleObservableLogger.debug(`updateWindowConfiguration(windowId=${windowId},config=${config}): oldConfig → ${oldConfig}`);
		const didThemeChange = !equals(oldConfig?.theme, config.theme);
		consoleObservableLogger.debug(`updateWindowConfiguration(windowId=${windowId},config=${config}): didThemeChange → ${didThemeChange}`);
		const didProxyChange = !equals(oldConfig?.proxyInfo, config.proxyInfo);
		consoleObservableLogger.debug(`updateWindowConfiguration(windowId=${windowId},config=${config}): didProxyChange → ${didProxyChange}`);

		this._windowConfigurations.set(windowId, config);
		this._ensureWindowCloseSubscription(windowId);

		for (const [, view] of this.browserViews) {
			consoleObservableLogger.debug(`>>> Entering updateWindowConfiguration(windowId=${windowId},config=${config})`);
			if (view.owner.mainWindowId === windowId) {
				if (didThemeChange) {
					view.inspector.setTheme(config.theme);
				}
				if (didProxyChange) {
					view.session.remote.acquire(view.id, config.proxyInfo);
				}
				if (typeof config.maxHistoryEntries === 'number') {
					view.session.history.setMaxEntries(config.maxHistoryEntries);
				}
			consoleObservableLogger.debug(`<<< Exiting updateWindowConfiguration(windowId=${windowId},config=${config})`);
			}
		}

		this._recomputeTrustedFileRoots();
	}

	private _ensureWindowCloseSubscription(windowId: number): void {
		if (this._windowCloseSubscriptions.has(windowId)) {
			consoleObservableLogger.debug(`>>> Entering _ensureWindowCloseSubscription(windowId=${windowId})`);
			consoleObservableLogger.debug(`<<< Exiting _ensureWindowCloseSubscription(windowId=${windowId})`);
			return;
		}
		const window = this.windowsMainService.getWindowById(windowId);
		consoleObservableLogger.debug(`_ensureWindowCloseSubscription(windowId=${windowId}): window → ${window}`);
		if (!window) {
			return;
		}
		const onWindowGone = Event.any(window.onDidClose, window.onDidDestroy);
		consoleObservableLogger.debug(`_ensureWindowCloseSubscription(windowId=${windowId}): onWindowGone → ${onWindowGone}`);
		this._windowCloseSubscriptions.set(windowId, Event.once(onWindowGone)(() => {
			this._windowCloseSubscriptions.deleteAndDispose(windowId);
			if (this._windowConfigurations.delete(windowId)) {
				this._recomputeTrustedFileRoots();
			}
		}));
	}

	private _recomputeTrustedFileRoots(): void {
		const roots = new Set<string>();
		consoleObservableLogger.debug(`_recomputeTrustedFileRoots(): roots → ${roots}`);
		let trustAllFiles = false;
		for (const configuration of this._windowConfigurations.values()) {
			consoleObservableLogger.debug('>>> Entering _recomputeTrustedFileRoots()');
			for (const root of configuration.trustedFileRoots) {
				roots.add(root);
			}
			consoleObservableLogger.debug('<<< Exiting _recomputeTrustedFileRoots()');
			trustAllFiles ||= configuration.trustAllFiles;
		}
		BrowserSession.setTrustedFileRoots([...roots], trustAllFiles);
	}

	/**
	 * Create a browser view backed by the given {@link BrowserSession}.
	 */
	private createBrowserView(id: string, owner: IBrowserViewOwner, browserSession: BrowserSession, associatedResource?: URI, options?: Electron.WebContentsViewConstructorOptions): BrowserView {
		if (this.browserViews.has(id)) {
			consoleObservableLogger.debug(`>>> Entering createBrowserView(id=${id},owner=${owner},browserSession=${browserSession},associatedResource=${associatedResource},options=${options})`);
			consoleObservableLogger.error(`Exception in createBrowserView(id=${id},owner=${owner},browserSession=${browserSession},associatedResource=${associatedResource},options=${options}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting createBrowserView(id=${id},owner=${owner},browserSession=${browserSession},associatedResource=${associatedResource},options=${options})`);
			throw new Error(`Browser view with id ${id} already exists`);
		}

		browserSession.connectStorage(this.applicationStorageMainService);
		const windowConfiguration = this._windowConfigurations.get(owner.mainWindowId);
		consoleObservableLogger.debug(`createBrowserView(id=${id},owner=${owner},browserSession=${browserSession},associatedResource=${associatedResource},options=${options}): windowConfiguration → ${windowConfiguration}`);
		if (typeof windowConfiguration?.maxHistoryEntries === 'number') {
			browserSession.history.setMaxEntries(windowConfiguration.maxHistoryEntries);
		}

		// Hold a ref to the tunnel proxy for as long as this view is alive.
		browserSession.remote.acquire(id, windowConfiguration?.proxyInfo);

		const view = this.instantiationService.createInstance(
			BrowserView,
			id,
			owner,
			associatedResource,
			browserSession,
			// Recursive factory for nested windows (child views share the same session and owner).
			(url, electronOptions, openOptions) => {
				const child = this.createBrowserView(generateUuid(), owner, browserSession, undefined, electronOptions);
				consoleObservableLogger.debug(`createBrowserView(id=${id},owner=${owner},browserSession=${browserSession},associatedResource=${associatedResource},options=${options}): child → ${child}`);
				// child.setAudiences(view.audiences);

				if (url) {
					void child.loadURL(url).catch(() => { });
				}

				const info = this._getViewInfo(child);
				this._onDidCreateBrowserView.fire({
					info: url ? { ...info, state: { ...info.state, url } } : info,
					openOptions
				});

				consoleObservableLogger.debug(`createBrowserView(id=${id},owner=${owner},browserSession=${browserSession},associatedResource=${associatedResource},options=${options}): info → ${info}`);
				return child;
			},
			(v, params) => this.showContextMenu(v, params),
			options
		);
		this.browserViews.set(id, view);
		if (windowConfiguration?.theme) {
			view.inspector.setTheme(windowConfiguration.theme);
		}

		Event.once(view.onDidClose)(() => {
			browserSession.remote.release(id);
			this.browserViews.deleteAndDispose(id);
		});

		return view;
	}

	private async openNew(
		url: string,
		{
			owner,
			session,
			openOptions,
			source,
			audience
		}: {
			owner: IBrowserViewOwner;
			session: BrowserSession | undefined;
			openOptions: IBrowserViewOpenOptions | undefined;
			source: IntegratedBrowserOpenSource;
			audience?: IBrowserViewAudience;
		}
	): Promise<BrowserView> {
		const targetId = generateUuid();
		consoleObservableLogger.debug(`openNew(url=${url}): targetId → ${targetId}`);
		const view = this.createBrowserView(targetId, owner, session || BrowserSession.getOrCreateEphemeral(this.instantiationService, targetId));
		consoleObservableLogger.debug(`openNew(url=${url}): view → ${view}`);
		if (audience) {
			consoleObservableLogger.debug(`>>> Entering openNew(url=${url})`);
			consoleObservableLogger.error(`Exception in openNew(url=${url}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting openNew(url=${url})`);
			view.setAudience(audience, true);
		}

		if (url) {
			void view.loadURL(url).catch(() => { });
		}

		logBrowserOpen(this.telemetryService, source);

		// Fire creation event so the workbench can open an editor tab
		const info = this._getViewInfo(view);
		this._onDidCreateBrowserView.fire({
			info: url ? { ...info, state: { ...info.state, url } } : info,
			openOptions
		});

		consoleObservableLogger.debug(`openNew(url=${url}): info → ${info}`);
		return view;
	}

	private async showContextMenu(view: BrowserView, params: Electron.ContextMenuParams): Promise<void> {
		const win = view.getElectronWindow();
		consoleObservableLogger.debug(`showContextMenu(view=${view},params=${params}): win → ${win}`);
		if (!win) {
			consoleObservableLogger.debug(`>>> Entering showContextMenu(view=${view},params=${params})`);
			consoleObservableLogger.error(`Exception in showContextMenu(view=${view},params=${params}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting showContextMenu(view=${view},params=${params})`);
			return;
		}
		const webContents = view.webContents;
		if (webContents.isDestroyed()) {
			return;
		}

		const windowConfiguration = this._windowConfigurations.get(view.owner.mainWindowId);
		consoleObservableLogger.debug(`showContextMenu(view=${view},params=${params}): windowConfiguration → ${windowConfiguration}`);
		const inspectTarget = windowConfiguration?.aiFeaturesDisabled
			? undefined
			: params.frame && await view.inspector.getElementHandle(BrowserViewInspectElementId.ContextMenuTarget, params.frame);
		const menu = new Menu();
		consoleObservableLogger.debug(`showContextMenu(view=${view},params=${params}): menu → ${menu}`);

		if (params.linkURL) {
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.openLinkInNewTab', 'Open Link in New Tab'),
				click: () => {
					void this.openNew(params.linkURL, {
						owner: view.owner,
						session: view.session,
						openOptions: { preserveFocus: true, background: true },
						source: 'browserLinkBackground'
					});
				}
			}));
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.openLinkInExternalBrowser', 'Open Link in External Browser'),
				click: () => { void this.nativeHostMainService.openExternal(undefined, params.linkURL); }
			}));
			menu.append(new MenuItem({ type: 'separator' }));
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.copyLink', 'Copy Link'),
				click: () => {
					clipboard.write({
						text: params.linkURL,
						html: `<a href="${encodeURI(params.linkURL)}">${htmlAttributeEncodeValue(params.linkText || params.linkURL)}</a>`
					});
				}
			}));
		}

		if (params.hasImageContents && params.srcURL) {
			if (menu.items.length > 0) {
				menu.append(new MenuItem({ type: 'separator' }));
			}
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.openImageInNewTab', 'Open Image in New Tab'),
				click: () => {
					void this.openNew(params.srcURL!, {
						owner: view.owner,
						session: view.session,
						openOptions: { preserveFocus: true, background: true },
						source: 'browserLinkBackground'
					});
				}
			}));
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.copyImage', 'Copy Image'),
				click: () => { view.webContents.copyImageAt(params.x, params.y); }
			}));
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.copyImageUrl', 'Copy Image URL'),
				click: () => { clipboard.writeText(params.srcURL!); }
			}));
		}

		if (params.isEditable) {
			menu.append(new MenuItem({ role: 'cut', enabled: params.editFlags.canCut }));
			menu.append(new MenuItem({ role: 'copy', enabled: params.editFlags.canCopy }));
			menu.append(new MenuItem({ role: 'paste', enabled: params.editFlags.canPaste }));
			menu.append(new MenuItem({ role: 'pasteAndMatchStyle', enabled: params.editFlags.canPaste }));
			menu.append(new MenuItem({ role: 'selectAll', enabled: params.editFlags.canSelectAll }));
		} else if (params.selectionText) {
			menu.append(new MenuItem({ role: 'copy' }));
		}

		// Add navigation items as defaults
		if (menu.items.length === 0) {
			if (webContents.navigationHistory.canGoBack()) {
				menu.append(new MenuItem({
					label: localize('browser.contextMenu.back', 'Back'),
					accelerator: windowConfiguration?.keybindings[BrowserViewCommandId.GoBack],
					click: () => webContents.navigationHistory.goBack()
				}));
			}
			if (webContents.navigationHistory.canGoForward()) {
				menu.append(new MenuItem({
					label: localize('browser.contextMenu.forward', 'Forward'),
					accelerator: windowConfiguration?.keybindings[BrowserViewCommandId.GoForward],
					click: () => webContents.navigationHistory.goForward()
				}));
			}
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.reload', 'Reload'),
				accelerator: windowConfiguration?.keybindings[BrowserViewCommandId.Reload],
				click: () => webContents.reload()
			}));
		}

		if (inspectTarget) {
			menu.append(new MenuItem({ type: 'separator' }));
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.addElementToChat', 'Add Element to Chat'),
				click: () => inspectTarget.addToChat()
			}));
			menu.append(new MenuItem({
				label: localize('browser.contextMenu.addComment', 'Add Comment...'),
				click: () => inspectTarget.addComment()
			}));
			void inspectTarget.highlight().catch(() => { });
			menu.on('menu-will-close', () => inspectTarget.dispose());
		}

		menu.append(new MenuItem({ type: 'separator' }));
		menu.append(new MenuItem({
			label: localize('browser.contextMenu.inspect', 'Inspect'),
			click: () => webContents.inspectElement(params.x, params.y)
		}));

		const viewBounds = view.getWebContentsView().getBounds();
		menu.popup({
			window: win,
			x: viewBounds.x + params.x,
			y: viewBounds.y + params.y,
			sourceType: params.menuSourceType
		});
	}
}
