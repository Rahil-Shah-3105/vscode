/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerSingleton, InstantiationType } from '../../../../platform/instantiation/common/extensions.js';
import { IBrowserViewWorkbenchService, IBrowserViewCDPService, IBrowserViewModel, IBrowserEditorViewState, IBrowserViewContextualFilter, IBrowserViewOpenHandler } from '../common/browserView.js';
import type { PreferredGroup } from '../../../services/editor/common/editorService.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Event } from '../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../base/common/lifecycle.js';
import { CDPEvent, CDPRequest, CDPResponse } from '../../../../platform/browserView/common/cdp/types.js';
import { ITunnelProxyInfo } from '../../../../platform/tunnel/common/tunnelProxy.js';
import { BrowserEditorInput } from '../common/browserEditorInput.js';

class WebBrowserViewWorkbenchService implements IBrowserViewWorkbenchService {
	declare readonly _serviceBrand: undefined;

	willUseRemoteProxy(): boolean {
		consoleObservableLogger.debug('>>> Entering willUseRemoteProxy()');
		consoleObservableLogger.debug('<<< Exiting willUseRemoteProxy()');
		return false;
	}

	setRemoteProxyInfo(_info: ITunnelProxyInfo | undefined): void { }

	readonly onDidChangeBrowserViews = Event.None;
	readonly onDidChangeSharingAvailable = Event.None;
	readonly isSharingAvailable = false;

	private readonly _known = new Map<string, BrowserEditorInput>();

	getKnownBrowserViews(): Map<string, BrowserEditorInput> {
		consoleObservableLogger.debug('>>> Entering getKnownBrowserViews()');
		consoleObservableLogger.debug('<<< Exiting getKnownBrowserViews()');
		return this._known;
	}

	registerContextualFilter(_filter: IBrowserViewContextualFilter): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerContextualFilter(_filter=${_filter})`);
		consoleObservableLogger.debug(`<<< Exiting registerContextualFilter(_filter=${_filter})`);
		return Disposable.None;
	}

	getContextualBrowserViews(): Map<string, BrowserEditorInput> {
		consoleObservableLogger.debug('>>> Entering getContextualBrowserViews()');
		consoleObservableLogger.debug('<<< Exiting getContextualBrowserViews()');
		return this._known;
	}

	async getPreferredGroup(preferredGroup?: PreferredGroup): Promise<PreferredGroup | undefined> {
		consoleObservableLogger.debug(`>>> Entering getPreferredGroup(preferredGroup=${preferredGroup})`);
		consoleObservableLogger.debug(`<<< Exiting getPreferredGroup(preferredGroup=${preferredGroup})`);
		return preferredGroup;
	}

	registerOpenHandler(_handler: IBrowserViewOpenHandler): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerOpenHandler(_handler=${_handler})`);
		consoleObservableLogger.debug(`<<< Exiting registerOpenHandler(_handler=${_handler})`);
		return Disposable.None;
	}

	getOrCreateLazy(_id: string, _state: IBrowserEditorViewState): BrowserEditorInput {
		consoleObservableLogger.debug(`>>> Entering getOrCreateLazy(_id=${_id},_state=${_state})`);
		consoleObservableLogger.debug(`<<< Exiting getOrCreateLazy(_id=${_id},_state=${_state})`);
		throw new Error('Integrated Browser is not available in web.');
	}

	getBrowserViewModel(_id: string): IBrowserViewModel | undefined {
		consoleObservableLogger.debug(`>>> Entering getBrowserViewModel(_id=${_id})`);
		consoleObservableLogger.debug(`<<< Exiting getBrowserViewModel(_id=${_id})`);
		return undefined;
	}

	async clearGlobalStorage(): Promise<void> { }
	async clearWorkspaceStorage(): Promise<void> { }
}

class WebBrowserViewCDPService implements IBrowserViewCDPService {
	declare readonly _serviceBrand: undefined;

	async createSessionGroup(_browserId: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering createSessionGroup(_browserId=${_browserId})`);
		consoleObservableLogger.debug(`<<< Exiting createSessionGroup(_browserId=${_browserId})`);
		throw new Error('Integrated Browser is not available in web.');
	}

	async destroySessionGroup(_groupId: string): Promise<void> { }

	async sendCDPMessage(_groupId: string, _message: CDPRequest): Promise<void> { }

	onCDPMessage(_groupId: string): Event<CDPResponse | CDPEvent> {
		consoleObservableLogger.debug(`>>> Entering onCDPMessage(_groupId=${_groupId})`);
		consoleObservableLogger.debug(`<<< Exiting onCDPMessage(_groupId=${_groupId})`);
		return Event.None;
	}

	onDidDestroy(_groupId: string): Event<void> {
		consoleObservableLogger.debug(`>>> Entering onDidDestroy(_groupId=${_groupId})`);
		consoleObservableLogger.debug(`<<< Exiting onDidDestroy(_groupId=${_groupId})`);
		return Event.None;
	}
}

registerSingleton(IBrowserViewWorkbenchService, WebBrowserViewWorkbenchService, InstantiationType.Delayed);
registerSingleton(IBrowserViewCDPService, WebBrowserViewCDPService, InstantiationType.Delayed);
