consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThemeIcon } from '../../../../../base/common/themables.js';
import { LanguageSelector, score } from '../../../../../editor/common/languageSelector.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IChatContextPicker, IChatContextPickerItem, IChatContextPickService } from '../attachments/chatContextPickService.js';
import { IChatContextItem, IChatExplicitContextProvider, IChatResourceContextProvider, IChatWorkspaceContextProvider } from '../../common/contextContrib/chatContext.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { IChatRequestWorkspaceVariableEntry, IGenericChatRequestVariableEntry, StringChatContextValue } from '../../common/attachments/chatVariableEntries.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '../../../../../platform/instantiation/common/extensions.js';
import { Disposable, DisposableMap, IDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { basename } from '../../../../../base/common/resources.js';

export const IChatContextService = createDecorator<IChatContextService>('chatContextService');

export interface IChatContextService extends ChatContextService { }

/**
 * A selector describing which tabs a resource context provider applies to. Either a
 * {@link LanguageSelector} matched against a resource's URI, or a webview `viewType`.
 */
export type ChatTabSelector = { uri: LanguageSelector } | { viewType: string };

function isViewTypeTabSelector(selector: ChatTabSelector): selector is { viewType: string } {
	consoleObservableLogger.debug(`>>> Entering isViewTypeTabSelector(selector=${selector})`);
	consoleObservableLogger.debug(`<<< Exiting isViewTypeTabSelector(selector=${selector})`);
	return (selector as { viewType?: string }).viewType !== undefined;
}

interface IChatContextProviderEntry {
	picker?: { title: string; icon: ThemeIcon };
	workspaceProvider?: IChatWorkspaceContextProvider;
	explicitProvider?: IChatExplicitContextProvider;
	resourceProvider?: {
		selector: ChatTabSelector;
		provider: IChatResourceContextProvider;
	};
}

export class ChatContextService extends Disposable {
	_serviceBrand: undefined;

	private readonly _providers = new Map<string, IChatContextProviderEntry>();
	private readonly _workspaceContext = new Map<string, IChatContextItem[]>();
	private readonly _registeredPickers = this._register(new DisposableMap<string, IDisposable>());
	private _lastResourceContext: Map<StringChatContextValue, { originalItem: IChatContextItem; provider: IChatResourceContextProvider }> = new Map();
	private _executeCommandCallback: ((itemHandle: number) => Promise<void>) | undefined;

	constructor(
		@IChatContextPickService private readonly _contextPickService: IChatContextPickService,
		@IExtensionService private readonly _extensionService: IExtensionService
	) {
		super();
	}

	setExecuteCommandCallback(callback: (itemHandle: number) => Promise<void>): void {
		this._executeCommandCallback = callback;
		consoleObservableLogger.debug(`setExecuteCommandCallback(callback=${callback}): this._executeCommandCallback → ${this._executeCommandCallback}`);
	}

	async executeChatContextItemCommand(handle: number): Promise<void> {
		if (!this._executeCommandCallback) {
			consoleObservableLogger.debug(`>>> Entering executeChatContextItemCommand(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting executeChatContextItemCommand(handle=${handle})`);
			return;
		}
		await this._executeCommandCallback(handle);
	}

	setChatContextProvider(id: string, picker: { title: string; icon: ThemeIcon }): void {
		consoleObservableLogger.debug(`>>> Entering setChatContextProvider(id=${id},picker=${picker})`);
		const providerEntry = this._providers.get(id) ?? {};
		consoleObservableLogger.debug(`setChatContextProvider(id=${id},picker=${picker}): providerEntry → ${providerEntry}`);
		providerEntry.picker = picker;
		this._providers.set(id, providerEntry);
		consoleObservableLogger.debug(`setChatContextProvider(id=${id},picker=${picker}): providerEntry.picker → ${providerEntry.picker}`);
		this._registerWithPickService(id);
		consoleObservableLogger.debug(`<<< Exiting setChatContextProvider(id=${id},picker=${picker})`);
	}

	private _registerWithPickService(id: string): void {
		const providerEntry = this._providers.get(id);
		consoleObservableLogger.debug(`_registerWithPickService(id=${id}): providerEntry → ${providerEntry}`);
		if (!providerEntry || !providerEntry.picker || !providerEntry.explicitProvider) {
			consoleObservableLogger.debug(`>>> Entering _registerWithPickService(id=${id})`);
			return;
		}
		const title = `${providerEntry.picker.title.replace(/\.+$/, '')}...`;
		this._registeredPickers.set(id, this._contextPickService.registerChatContextItem(this._asPicker(title, providerEntry.picker.icon, id)));
		consoleObservableLogger.debug(`_registerWithPickService(id=${id}): title → ${title}`);
	}

	registerChatWorkspaceContextProvider(id: string, provider: IChatWorkspaceContextProvider): void {
		consoleObservableLogger.debug(`>>> Entering registerChatWorkspaceContextProvider(id=${id},provider=${provider})`);
		const providerEntry = this._providers.get(id) ?? {};
		consoleObservableLogger.debug(`registerChatWorkspaceContextProvider(id=${id},provider=${provider}): providerEntry → ${providerEntry}`);
		providerEntry.workspaceProvider = provider;
		this._providers.set(id, providerEntry);
		consoleObservableLogger.debug(`registerChatWorkspaceContextProvider(id=${id},provider=${provider}): providerEntry.workspaceProvider → ${providerEntry.workspaceProvider}`);
	}

	registerChatExplicitContextProvider(id: string, provider: IChatExplicitContextProvider): void {
		consoleObservableLogger.debug(`>>> Entering registerChatExplicitContextProvider(id=${id},provider=${provider})`);
		const providerEntry = this._providers.get(id) ?? {};
		consoleObservableLogger.debug(`registerChatExplicitContextProvider(id=${id},provider=${provider}): providerEntry → ${providerEntry}`);
		providerEntry.explicitProvider = provider;
		this._providers.set(id, providerEntry);
		consoleObservableLogger.debug(`registerChatExplicitContextProvider(id=${id},provider=${provider}): providerEntry.explicitProvider → ${providerEntry.explicitProvider}`);
		this._registerWithPickService(id);
		consoleObservableLogger.debug(`<<< Exiting registerChatExplicitContextProvider(id=${id},provider=${provider})`);
	}

	registerChatResourceContextProvider(id: string, selector: ChatTabSelector, provider: IChatResourceContextProvider): void {
		consoleObservableLogger.debug(`>>> Entering registerChatResourceContextProvider(id=${id},selector=${selector},provider=${provider})`);
		const providerEntry = this._providers.get(id) ?? {};
		consoleObservableLogger.debug(`registerChatResourceContextProvider(id=${id},selector=${selector},provider=${provider}): providerEntry → ${providerEntry}`);
		providerEntry.resourceProvider = { selector, provider };
		this._providers.set(id, providerEntry);
		consoleObservableLogger.debug(`registerChatResourceContextProvider(id=${id},selector=${selector},provider=${provider}): providerEntry.resourceProvider → ${providerEntry.resourceProvider}`);
	}

	unregisterChatContextProvider(id: string): void {
		consoleObservableLogger.debug(`>>> Entering unregisterChatContextProvider(id=${id})`);
		this._providers.delete(id);
		this._registeredPickers.deleteAndDispose(id);
		consoleObservableLogger.debug(`<<< Exiting unregisterChatContextProvider(id=${id})`);
	}

	updateWorkspaceContextItems(id: string, items: IChatContextItem[]): void {
		consoleObservableLogger.debug(`>>> Entering updateWorkspaceContextItems(id=${id},items=${items})`);
		this._workspaceContext.set(id, items);
		consoleObservableLogger.debug(`<<< Exiting updateWorkspaceContextItems(id=${id},items=${items})`);
	}

	getWorkspaceContextItems(): IChatRequestWorkspaceVariableEntry[] {
		const items: IChatRequestWorkspaceVariableEntry[] = [];
		for (const workspaceContexts of this._workspaceContext.values()) {
			consoleObservableLogger.debug('>>> Entering getWorkspaceContextItems()');
			for (const item of workspaceContexts) {
				if (!item.value) {
					continue;
				}
				// Derive label from resourceUri if label is not set
				const derivedLabel = item.label ?? (item.resourceUri ? basename(item.resourceUri) : 'Unknown');
				items.push({
					value: item.value,
					name: derivedLabel,
					modelDescription: item.modelDescription,
					id: derivedLabel,
					kind: 'workspace'
				});
			}
		}
		return items;
	}

	async contextForResource(uri: URI, language?: string, viewType?: string): Promise<StringChatContextValue | undefined> {
		consoleObservableLogger.debug(`>>> Entering contextForResource(uri=${uri},language=${language},viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting contextForResource(uri=${uri},language=${language},viewType=${viewType})`);
		return this._contextForResource(uri, false, language, viewType);
	}

	private async _contextForResource(uri: URI, withValue: boolean, language?: string, viewType?: string): Promise<StringChatContextValue | undefined> {
		const scoredProviders: Array<{ score: number; provider: IChatResourceContextProvider }> = [];
		for (const providerEntry of this._providers.values()) {
			consoleObservableLogger.debug(`>>> Entering _contextForResource(uri=${uri},withValue=${withValue},language=${language},viewType=${viewType})`);
			if (!providerEntry.resourceProvider) {
				continue;
			}
			const selector = providerEntry.resourceProvider.selector;
			const matchScore = isViewTypeTabSelector(selector)
				? (viewType !== undefined && selector.viewType === viewType ? 10 : 0)
				: score(selector.uri, uri, language ?? '', true, undefined, undefined);
			scoredProviders.push({ score: matchScore, provider: providerEntry.resourceProvider.provider });
			consoleObservableLogger.debug(`<<< Exiting _contextForResource(uri=${uri},withValue=${withValue},language=${language},viewType=${viewType})`);
			consoleObservableLogger.debug(`_contextForResource(uri=${uri},withValue=${withValue},language=${language},viewType=${viewType}): matchScore → ${matchScore}`);
		}
		scoredProviders.sort((a, b) => b.score - a.score);
		if (scoredProviders.length === 0 || scoredProviders[0].score <= 0) {
			return;
		}
		const provider = scoredProviders[0].provider;
		const context = (await provider.provideChatContext(uri, withValue, viewType, CancellationToken.None));
		consoleObservableLogger.debug(`_contextForResource(uri=${uri},withValue=${withValue},language=${language},viewType=${viewType}): context → ${context}`);
		if (!context) {
			return;
		}
		// Derive label from resourceUri if label is not set
		const effectiveResourceUri = context.resourceUri ?? uri;
		const derivedLabel = context.label ?? basename(effectiveResourceUri);
		consoleObservableLogger.debug(`_contextForResource(uri=${uri},withValue=${withValue},language=${language},viewType=${viewType}): derivedLabel → ${derivedLabel}`);
		const contextValue: StringChatContextValue = {
			value: undefined,
			name: derivedLabel,
			iconPath: context.iconPath,
			uri: uri,
			resourceUri: context.resourceUri,
			modelDescription: context.modelDescription,
			tooltip: context.tooltip,
			commandId: context.command?.id,
			handle: context.handle
		};
		this._lastResourceContext.clear();
		this._lastResourceContext.set(contextValue, { originalItem: context, provider });
		return contextValue;
	}

	async resolveChatContext(context: StringChatContextValue, language?: string): Promise<StringChatContextValue> {
		if (context.value !== undefined) {
			consoleObservableLogger.debug(`>>> Entering resolveChatContext(context=${context},language=${language})`);
			consoleObservableLogger.debug(`<<< Exiting resolveChatContext(context=${context},language=${language})`);
			return context;
		}

		const item = this._lastResourceContext.get(context);
		consoleObservableLogger.debug(`resolveChatContext(context=${context},language=${language}): item → ${item}`);
		if (!item) {
			const resolved = await this._contextForResource(context.uri, true, language);
			context.value = resolved?.value;
			context.modelDescription = resolved?.modelDescription;
			consoleObservableLogger.debug(`resolveChatContext(context=${context},language=${language}): context.value → ${context.value}`);
			consoleObservableLogger.debug(`resolveChatContext(context=${context},language=${language}): context.modelDescription → ${context.modelDescription}`);
			consoleObservableLogger.debug(`resolveChatContext(context=${context},language=${language}): context.tooltip → ${context.tooltip}`);
			context.tooltip = resolved?.tooltip;
			return context;
		} else {
			const resolved = await item.provider.resolveChatContext(item.originalItem, CancellationToken.None);
			consoleObservableLogger.debug(`resolveChatContext(context=${context},language=${language}): resolved → ${resolved}`);
			if (resolved) {
				context.value = resolved.value;
				context.modelDescription = resolved.modelDescription;
				context.tooltip = resolved.tooltip;
				return context;
			}
		}
		return context;
	}

	private _asPicker(title: string, icon: ThemeIcon, id: string): IChatContextPickerItem {
		const asPicker = (): IChatContextPicker => {
			consoleObservableLogger.debug(`>>> Entering _asPicker(title=${title},icon=${icon},id=${id})`);
			let providerEntry = this._providers.get(id);
			consoleObservableLogger.debug('>>> Entering asPicker()');
			if (!providerEntry) {
				throw new Error('No chat context provider registered');
			}

			const picks = async (): Promise<IChatContextItem[]> => {
				consoleObservableLogger.debug('>>> Entering picks()');
				if (providerEntry && !providerEntry.explicitProvider) {
					// Activate the extension providing the chat context provider
					await this._extensionService.activateByEvent(`onChatContextProvider:${id}`);
					providerEntry = this._providers.get(id);
					if (!providerEntry?.explicitProvider) {
						return [];
					}
				}
				const results = await providerEntry?.explicitProvider!.provideChatContext(CancellationToken.None);
				consoleObservableLogger.debug(`picks(): results → ${results}`);
				return results || [];
			};

			return {
				picks: picks().then(items => {
					return items.map(item => {
						// Derive label from resourceUri if label is not set
						const derivedLabel = item.label ?? (item.resourceUri ? basename(item.resourceUri) : 'Unknown');
						const iconPath = item.iconPath;
						const isThemeIcon = ThemeIcon.isThemeIcon(iconPath);
						return {
							label: derivedLabel,
							iconClass: isThemeIcon ? ThemeIcon.asClassName(iconPath) : undefined,
							iconPath: (!isThemeIcon && iconPath)
								? (URI.isUri(iconPath) ? { dark: iconPath, light: iconPath } : { dark: iconPath.dark, light: iconPath.light })
								: undefined,
							asAttachment: async (): Promise<IGenericChatRequestVariableEntry> => {
								let contextValue = item;
								if ((contextValue.value === undefined) && providerEntry?.explicitProvider) {
									contextValue = await providerEntry.explicitProvider.resolveChatContext(item, CancellationToken.None);
								}
								// Derive label from resourceUri if label is not set
								const resolvedLabel = contextValue.label ?? (contextValue.resourceUri ? basename(contextValue.resourceUri) : 'Unknown');
								return {
									kind: 'generic',
									id: resolvedLabel,
									name: resolvedLabel,
									iconPath: contextValue.iconPath ?? item.iconPath,
									value: contextValue.value,
									tooltip: contextValue.tooltip ?? item.tooltip,
								};
							}
						};
					});
				}),
				placeholder: title
			};
			consoleObservableLogger.debug(`<<< Exiting _asPicker(title=${title},icon=${icon},id=${id})`);
			consoleObservableLogger.debug('<<< Exiting asPicker()');
		};

		const picker: IChatContextPickerItem = {
			asPicker,
			type: 'pickerPick',
			label: title,
			icon
		};

		return picker;
	}
}

registerSingleton(IChatContextService, ChatContextService, InstantiationType.Delayed);
