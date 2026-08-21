/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { URI } from '../../../base/common/uri.js';
import { Codicon } from '../../../base/common/codicons.js';
import type * as vscode from 'vscode';
import { BrowserTabDto, ExtHostBrowsersShape, IMainContext, MainContext, MainThreadBrowsersShape } from './extHost.protocol.js';
import { generateUuid } from '../../../base/common/uuid.js';
import * as extHostTypes from './extHostTypes.js';
import * as typeConverters from './extHostTypeConverters.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CDPEvent, CDPRequest, CDPResponse } from '../../../platform/browserView/common/cdp/types.js';

// #region Internal browser tab object

class ExtHostBrowserTab {
	private _url: string;
	private _title: string;
	private _favicon: string | undefined;

	readonly value: vscode.BrowserTab;

	constructor(
		readonly id: string,
		private readonly _proxy: MainThreadBrowsersShape,
		private readonly _sessions: DisposableMap<string, ExtHostBrowserCDPSession>,
		data: BrowserTabDto,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},_proxy=${_proxy},_sessions=${_sessions},data=${data})`);
		this._url = data.url;
		this._title = data.title;
		this._favicon = data.favicon;
		consoleObservableLogger.debug(`constructor(id=${id},_proxy=${_proxy},_sessions=${_sessions},data=${data}): this._url → ${this._url}`);

		const that = this;
		consoleObservableLogger.debug(`constructor(id=${id},_proxy=${_proxy},_sessions=${_sessions},data=${data}): this._title → ${this._title}`);
		this.value = {
			get url(): string { return that._url; },
			get title(): string { return that._title; },
			get icon(): vscode.IconPath {
				return that._favicon
					? URI.parse(that._favicon)
					: new extHostTypes.ThemeIcon(Codicon.globe.id) as vscode.ThemeIcon;
			},
			startCDPSession(): Promise<vscode.BrowserCDPSession> {
				consoleObservableLogger.debug('>>> Entering startCDPSession()');
				return that._startCDPSession();
			},
			close(): Promise<void> {
				consoleObservableLogger.debug('>>> Entering close()');
				return that._close();
			}
		};
	}

	update(data: BrowserTabDto): boolean {
		let changed = false;
		consoleObservableLogger.debug(`update(data=${data}): changed → ${changed}`);
		if (data.url !== this._url) {
			consoleObservableLogger.debug(`>>> Entering update(data=${data})`);
			this._url = data.url;
			changed = true;
			consoleObservableLogger.debug(`update(data=${data}): this._url → ${this._url}`);
		}
		if (data.title !== this._title) {
			this._title = data.title;
			changed = true;
			consoleObservableLogger.debug(`update(data=${data}): this._title → ${this._title}`);
		}
		if (data.favicon !== this._favicon) {
			this._favicon = data.favicon;
			changed = true;
			consoleObservableLogger.debug(`update(data=${data}): this._favicon → ${this._favicon}`);
		}
		return changed;
	}

	private async _startCDPSession(): Promise<vscode.BrowserCDPSession> {
		consoleObservableLogger.debug('>>> Entering _startCDPSession()');
		const sessionId = generateUuid();
		await this._proxy.$startCDPSession(sessionId, this.id);
		const session = new ExtHostBrowserCDPSession(sessionId, this._proxy);
		consoleObservableLogger.debug(`_startCDPSession(): session → ${session}`);
		this._sessions.set(sessionId, session);
		consoleObservableLogger.debug('<<< Exiting _startCDPSession()');
		return session.value;
	}

	private async _close(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering _close()');
		consoleObservableLogger.debug(`_close(): this._closed → ${this._closed}`);
		await this._proxy.$closeBrowserTab(this.id);
	}
}

// #endregion

// #region CDP Session

class ExtHostBrowserCDPSession {
	private readonly _onDidReceiveMessage = new Emitter<unknown>();
	private readonly _onDidClose = new Emitter<void>();

	private _closed = false;

	readonly value: vscode.BrowserCDPSession;

	constructor(
		readonly id: string,
		private readonly _proxy: MainThreadBrowsersShape,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},_proxy=${_proxy})`);
		const that = this;
		consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},_proxy=${_proxy})`);
		this.value = {
			get onDidReceiveMessage(): Event<unknown> { return that._onDidReceiveMessage.event; },
			get onDidClose(): Event<void> { return that._onDidClose.event; },
			sendMessage(message: unknown): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering sendMessage(message=${message})`);
				return that._sendMessage(message as CDPRequest);
			},
			close(): Promise<void> {
				return that._close();
			}
		};
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._onDidReceiveMessage.dispose();
		this._onDidClose.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private async _sendMessage(message: CDPRequest): Promise<void> {
		if (this._closed) {
			consoleObservableLogger.debug(`>>> Entering _sendMessage(message=${message})`);
			consoleObservableLogger.debug(`<<< Exiting _sendMessage(message=${message})`);
			throw new Error('Session is closed');
		}
		if (!message || typeof message !== 'object') {
			throw new Error('Message must be an object');
		}
		if (typeof message.id !== 'number') {
			throw new Error('Message must have a numeric id');
		}
		if (typeof message.method !== 'string') {
			throw new Error('Message must have a method string');
		}
		if (message.params !== undefined && typeof message.params !== 'object') {
			throw new Error('Message params must be an object');
		}
		if (message.sessionId !== undefined && typeof message.sessionId !== 'string') {
			throw new Error('Message sessionId must be a string');
		}
		await this._proxy.$sendCDPMessage(this.id, { id: message.id, method: message.method, params: message.params, sessionId: message.sessionId });
	}

	private async _close(): Promise<void> {
		this._closed = true;
		await this._proxy.$closeCDPSession(this.id);
	}

	// Called from main thread
	_acceptMessage(message: unknown): void {
		consoleObservableLogger.debug(`>>> Entering _acceptMessage(message=${message})`);
		this._onDidReceiveMessage.fire(message);
		consoleObservableLogger.debug(`<<< Exiting _acceptMessage(message=${message})`);
	}

	_acceptClosed(): void {
		consoleObservableLogger.debug('>>> Entering _acceptClosed()');
		this._closed = true;
		this._onDidClose.fire();
		consoleObservableLogger.debug('<<< Exiting _acceptClosed()');
	}
}

// #endregion

export class ExtHostBrowsers extends Disposable implements ExtHostBrowsersShape {
	private readonly _proxy: MainThreadBrowsersShape;
	private readonly _browserTabs = new Map<string, ExtHostBrowserTab>();
	private readonly _sessions = this._register(new DisposableMap<string, ExtHostBrowserCDPSession>());

	private _activeBrowserTabId: string | undefined;

	private readonly _onDidOpenBrowserTab = this._register(new Emitter<vscode.BrowserTab>());
	readonly onDidOpenBrowserTab: Event<vscode.BrowserTab> = this._onDidOpenBrowserTab.event;

	private readonly _onDidCloseBrowserTab = this._register(new Emitter<vscode.BrowserTab>());
	readonly onDidCloseBrowserTab: Event<vscode.BrowserTab> = this._onDidCloseBrowserTab.event;

	private readonly _onDidChangeActiveBrowserTab = this._register(new Emitter<vscode.BrowserTab | undefined>());
	readonly onDidChangeActiveBrowserTab: Event<vscode.BrowserTab | undefined> = this._onDidChangeActiveBrowserTab.event;

	private readonly _onDidChangeBrowserTabState = this._register(new Emitter<vscode.BrowserTab>());
	readonly onDidChangeBrowserTabState: Event<vscode.BrowserTab> = this._onDidChangeBrowserTabState.event;

	constructor(mainContext: IMainContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext})`);
		this._proxy = mainContext.getProxy(MainContext.MainThreadBrowsers);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext})`);
	}

	// #region Public API (called from extension code)

	get browserTabs(): readonly vscode.BrowserTab[] {
		return [...this._browserTabs.values()].map(t => t.value);
	}

	get activeBrowserTab(): vscode.BrowserTab | undefined {
		if (this._activeBrowserTabId) {
			return this._browserTabs.get(this._activeBrowserTabId)?.value;
		}
		return undefined;
	}

	async openBrowserTab(url: string, options?: vscode.BrowserTabShowOptions): Promise<vscode.BrowserTab> {
		consoleObservableLogger.debug(`>>> Entering openBrowserTab(url=${url},options=${options})`);
		const viewColumn = typeConverters.ViewColumn.from(options?.viewColumn);
		const dto = await this._proxy.$openBrowserTab(url, viewColumn, {
			preserveFocus: options?.preserveFocus,
			inactive: options?.background,
		});

		consoleObservableLogger.debug(`openBrowserTab(url=${url},options=${options}): viewColumn → ${viewColumn}`);
		consoleObservableLogger.debug(`<<< Exiting openBrowserTab(url=${url},options=${options})`);
		return this._getOrCreateTab(dto).value;
	}

	// #endregion

	// #region Internal helpers

	private _getOrCreateTab(dto: BrowserTabDto): ExtHostBrowserTab {
		let tab = this._browserTabs.get(dto.id);
		consoleObservableLogger.debug(`_getOrCreateTab(dto=${dto}): tab → ${tab}`);
		if (!tab) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateTab(dto=${dto})`);
			tab = new ExtHostBrowserTab(dto.id, this._proxy, this._sessions, dto);
			this._browserTabs.set(dto.id, tab);
			consoleObservableLogger.debug(`<<< Exiting _getOrCreateTab(dto=${dto})`);
			this._onDidOpenBrowserTab.fire(tab.value);
		} else {
			tab.update(dto);
		}
		return tab;
	}

	// #endregion

	// #region Main thread callbacks

	$onDidOpenBrowserTab(dto: BrowserTabDto): void {
		this._getOrCreateTab(dto);
		consoleObservableLogger.debug(`<<< Exiting $onDidOpenBrowserTab(dto=${dto})`);
	}

	$onDidCloseBrowserTab(browserId: string): void {
		const tab = this._browserTabs.get(browserId);
		consoleObservableLogger.debug(`$onDidCloseBrowserTab(browserId=${browserId}): tab → ${tab}`);
		if (tab) {
			consoleObservableLogger.debug(`>>> Entering $onDidCloseBrowserTab(browserId=${browserId})`);
			this._browserTabs.delete(browserId);
			if (this._activeBrowserTabId === browserId) {
				this._activeBrowserTabId = undefined;
			}
			this._onDidCloseBrowserTab.fire(tab.value);
			consoleObservableLogger.debug(`$onDidCloseBrowserTab(browserId=${browserId}): this._activeBrowserTabId → ${this._activeBrowserTabId}`);
		}
	}

	$onDidChangeActiveBrowserTab(browserId: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering $onDidChangeActiveBrowserTab(browserId=${browserId})`);
		this._activeBrowserTabId = browserId;
		this._onDidChangeActiveBrowserTab.fire(this.activeBrowserTab);
		consoleObservableLogger.debug(`$onDidChangeActiveBrowserTab(browserId=${browserId}): this._activeBrowserTabId → ${this._activeBrowserTabId}`);
	}

	$onDidChangeBrowserTabState(data: BrowserTabDto): void {
		const tab = this._browserTabs.get(data.id);
		consoleObservableLogger.debug(`$onDidChangeBrowserTabState(data=${data}): tab → ${tab}`);
		if (tab && tab.update(data)) {
			consoleObservableLogger.debug(`>>> Entering $onDidChangeBrowserTabState(data=${data})`);
			this._onDidChangeBrowserTabState.fire(tab.value);
			consoleObservableLogger.debug(`<<< Exiting $onDidChangeBrowserTabState(data=${data})`);
		}
	}

	$onCDPSessionMessage(sessionId: string, message: CDPResponse | CDPEvent): void {
		const session = this._sessions.get(sessionId);
		if (session) {
			session._acceptMessage(message);
		}
	}

	$onCDPSessionClosed(sessionId: string): void {
		const session = this._sessions.get(sessionId);
		if (session) {
			session._acceptClosed();
			this._sessions.deleteAndDispose(sessionId);
		}
	}

	// #endregion
}
