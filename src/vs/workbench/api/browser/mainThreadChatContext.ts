consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../base/common/cancellation.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IChatContextItem } from '../../contrib/chat/common/contextContrib/chatContext.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { ExtHostChatContextShape, ExtHostContext, IChatContextItemDto, ITabSelectorDto, MainContext, MainThreadChatContextShape } from '../common/extHost.protocol.js';
import { IChatContextService } from '../../contrib/chat/browser/contextContrib/chatContextService.js';
import { URI } from '../../../base/common/uri.js';
import { IconPath } from '../common/extHostTypeConverters.js';
import { Proxied } from '../../services/extensions/common/proxyIdentifier.js';

function reviveContextItem(item: IChatContextItemDto): IChatContextItem {
	consoleObservableLogger.debug(`>>> Entering reviveContextItem(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting reviveContextItem(item=${item})`);
	return {
		...item,
		iconPath: IconPath.to(item.iconPath),
		resourceUri: item.resourceUri ? URI.revive(item.resourceUri) : undefined
	};
}

function reviveContextItems(items: IChatContextItemDto[]): IChatContextItem[] {
	consoleObservableLogger.debug(`>>> Entering reviveContextItems(items=${items})`);
	consoleObservableLogger.debug(`<<< Exiting reviveContextItems(items=${items})`);
	return items.map(reviveContextItem);
}

@extHostNamedCustomer(MainContext.MainThreadChatContext)
export class MainThreadChatContext extends Disposable implements MainThreadChatContextShape {
	private readonly _proxy: Proxied<ExtHostChatContextShape>;
	private readonly _providers = new Map<number, { id: string; selector?: ITabSelectorDto }>();

	constructor(
		extHostContext: IExtHostContext,
		@IChatContextService private readonly _chatContextService: IChatContextService
	) {
		super();
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostChatContext);
		this._chatContextService.setExecuteCommandCallback((itemHandle) => this._proxy.$executeChatContextItemCommand(itemHandle));
	}

	$registerChatWorkspaceContextProvider(handle: number, id: string): void {
		this._providers.set(handle, { id });
		this._chatContextService.registerChatWorkspaceContextProvider(id, {
			provideWorkspaceChatContext: async (token: CancellationToken) => {
				consoleObservableLogger.debug(`>>> Entering $registerChatWorkspaceContextProvider(handle=${handle},id=${id})`);
				const items = await this._proxy.$provideWorkspaceChatContext(handle, token);
				consoleObservableLogger.debug(`$registerChatWorkspaceContextProvider(handle=${handle},id=${id}): items → ${items}`);
				consoleObservableLogger.debug(`<<< Exiting $registerChatWorkspaceContextProvider(handle=${handle},id=${id})`);
				return reviveContextItems(items);
			}
		});
	}

	$registerChatExplicitContextProvider(handle: number, id: string): void {
		this._providers.set(handle, { id });
		this._chatContextService.registerChatExplicitContextProvider(id, {
			provideChatContext: async (token: CancellationToken) => {
				consoleObservableLogger.debug(`>>> Entering $registerChatExplicitContextProvider(handle=${handle},id=${id})`);
				const items = await this._proxy.$provideExplicitChatContext(handle, token);
				consoleObservableLogger.debug(`$registerChatExplicitContextProvider(handle=${handle},id=${id}): items → ${items}`);
				consoleObservableLogger.debug(`<<< Exiting $registerChatExplicitContextProvider(handle=${handle},id=${id})`);
				return reviveContextItems(items);
			},
			resolveChatContext: async (context: IChatContextItem, token: CancellationToken) => {
				const result = await this._proxy.$resolveExplicitChatContext(handle, context, token);
				consoleObservableLogger.debug(`$registerChatExplicitContextProvider(handle=${handle},id=${id}): result → ${result}`);
				return reviveContextItem(result);
			}
		});
	}

	$registerChatResourceContextProvider(handle: number, id: string, selector: ITabSelectorDto): void {
		this._providers.set(handle, { id, selector });
		this._chatContextService.registerChatResourceContextProvider(id, selector, {
			provideChatContext: async (resource: URI, withValue: boolean, viewType: string | undefined, token: CancellationToken) => {
				consoleObservableLogger.debug(`>>> Entering $registerChatResourceContextProvider(handle=${handle},id=${id},selector=${selector})`);
				const result = await this._proxy.$provideResourceChatContext(handle, { resource, withValue, viewType }, token);
				consoleObservableLogger.debug(`<<< Exiting $registerChatResourceContextProvider(handle=${handle},id=${id},selector=${selector})`);
				return result ? reviveContextItem(result) : undefined;
			},
			resolveChatContext: async (context: IChatContextItem, token: CancellationToken) => {
				const result = await this._proxy.$resolveResourceChatContext(handle, context, token);
				consoleObservableLogger.debug(`$registerChatResourceContextProvider(handle=${handle},id=${id},selector=${selector}): result → ${result}`);
				return reviveContextItem(result);
			}
		});
	}

	$unregisterChatContextProvider(handle: number): void {
		const provider = this._providers.get(handle);
		consoleObservableLogger.debug(`$unregisterChatContextProvider(handle=${handle}): provider → ${provider}`);
		if (!provider) {
			consoleObservableLogger.debug(`>>> Entering $unregisterChatContextProvider(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting $unregisterChatContextProvider(handle=${handle})`);
			return;
		}
		this._chatContextService.unregisterChatContextProvider(provider.id);
		this._providers.delete(handle);
	}

	$updateWorkspaceContextItems(handle: number, items: IChatContextItemDto[]): void {
		const provider = this._providers.get(handle);
		if (!provider) {
			return;
		}
		this._chatContextService.updateWorkspaceContextItems(provider.id, reviveContextItems(items));
	}

	$executeChatContextItemCommand(itemHandle: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $executeChatContextItemCommand(itemHandle=${itemHandle})`);
		consoleObservableLogger.debug(`<<< Exiting $executeChatContextItemCommand(itemHandle=${itemHandle})`);
		return this._proxy.$executeChatContextItemCommand(itemHandle);
	}
}
