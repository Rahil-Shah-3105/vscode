/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { distinct } from '../../../../../base/common/arrays.js';
import { IMatch, IFilter, or, matchesCamelCase, matchesWords, matchesBaseContiguousSubString } from '../../../../../base/common/filters.js';
import { Emitter } from '../../../../../base/common/event.js';
import { getLanguageModelProviderDisplayName, ILanguageModelChatMetadata, ILanguageModelsService, ILanguageModelProviderDescriptor, ILanguageModelChatMetadataAndIdentifier } from '../../../chat/common/languageModels.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ILanguageModelsProviderGroup } from '../../common/languageModelsConfiguration.js';
import Severity from '../../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ILanguageModelSourcePresentation, languageModelSourcePresentationRegistry } from '../../common/languageModelSourcePresentation.js';

export const MODEL_ENTRY_TEMPLATE_ID = 'model.entry.template';
export const VENDOR_ENTRY_TEMPLATE_ID = 'vendor.entry.template';
export const GROUP_ENTRY_TEMPLATE_ID = 'group.entry.template';

const wordFilter = or(matchesBaseContiguousSubString, matchesWords);
const CAPABILITY_REGEX = /@capability:\s*([^\s]+)/gi;
const PROVIDER_REGEX = /@provider:\s*((".+?")|([^\s]+))/gi;

export const SEARCH_SUGGESTIONS = {
	FILTER_TYPES: [
		'@provider:',
		'@capability:',
	],
	CAPABILITIES: [
		'@capability:tools',
		'@capability:vision',
		'@capability:agent'
	],
};

export interface ILanguageModelProvider {
	vendor: ILanguageModelProviderDescriptor;
	group: ILanguageModelsProviderGroup;
	sourceId?: string;
	sourcePresentation?: ILanguageModelSourcePresentation;
}

export interface ILanguageModel extends ILanguageModelChatMetadataAndIdentifier {
	provider: ILanguageModelProvider;
	hidden: boolean;
}

export function getManageModelsProviderLabel(model: ILanguageModel): string {
	consoleObservableLogger.debug(`>>> Entering getManageModelsProviderLabel(model=${model})`);
	consoleObservableLogger.debug(`<<< Exiting getManageModelsProviderLabel(model=${model})`);
	return model.provider.group.name;
}

export interface ILanguageModelEntry {
	type: 'model';
	id: string;
	templateId: string;
	model: ILanguageModel;
	providerMatches?: IMatch[];
	modelNameMatches?: IMatch[];
	modelIdMatches?: IMatch[];
	capabilityMatches?: string[];
}

export interface ILanguageModelGroupEntry {
	type: 'group';
	id: string;
	label: string;
	collapsed: boolean;
	templateId: string;
}

export interface ILanguageModelProviderEntry {
	type: 'vendor';
	id: string;
	label: string;
	templateId: string;
	collapsed: boolean;
	hidden: boolean;
	sourcePresentation?: ILanguageModelSourcePresentation;
	vendorEntry: ILanguageModelProvider;
}

export interface IStatusEntry {
	type: 'status';
	id: string;
	message: string;
	severity: Severity;
}

export interface ILanguageModelEntriesGroup {
	group: ILanguageModelGroupEntry | ILanguageModelProviderEntry;
	models: ILanguageModel[];
	status?: IStatusEntry;
}

export function isLanguageModelProviderEntry(entry: IViewModelEntry): entry is ILanguageModelProviderEntry {
	consoleObservableLogger.debug(`>>> Entering isLanguageModelProviderEntry(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting isLanguageModelProviderEntry(entry=${entry})`);
	return entry.type === 'vendor';
}

export function isLanguageModelGroupEntry(entry: IViewModelEntry): entry is ILanguageModelGroupEntry {
	consoleObservableLogger.debug(`>>> Entering isLanguageModelGroupEntry(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting isLanguageModelGroupEntry(entry=${entry})`);
	return entry.type === 'group';
}

export function isStatusEntry(entry: IViewModelEntry): entry is IStatusEntry {
	consoleObservableLogger.debug(`>>> Entering isStatusEntry(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting isStatusEntry(entry=${entry})`);
	return entry.type === 'status';
}

export type IViewModelEntry = ILanguageModelEntry | ILanguageModelProviderEntry | ILanguageModelGroupEntry | IStatusEntry;

export interface IViewModelChangeEvent {
	at: number;
	removed: number;
	added: IViewModelEntry[];
}

export const enum ChatModelGroup {
	Vendor = 'vendor',
}

export class ChatModelsViewModel extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<IViewModelChangeEvent>());
	readonly onDidChange = this._onDidChange.event;

	private readonly _onDidChangeGrouping = this._register(new Emitter<ChatModelGroup>());
	readonly onDidChangeGrouping = this._onDidChangeGrouping.event;

	private languageModels: ILanguageModel[];
	private languageModelGroupStatuses: Array<{ provider: ILanguageModelProvider; status: { severity: Severity; message: string } }> = [];
	private languageModelGroups: ILanguageModelEntriesGroup[] = [];

	private readonly collapsedGroups = new Set<string>();
	private searchValue: string = '';
	private modelsSorted: boolean = false;

	private _groupBy: ChatModelGroup = ChatModelGroup.Vendor;
	get groupBy(): ChatModelGroup { return this._groupBy; }
	set groupBy(groupBy: ChatModelGroup) {
		consoleObservableLogger.debug(`>>> Entering groupBy(groupBy=${groupBy})`);
		if (this._groupBy !== groupBy) {
			this._groupBy = groupBy;
			this.collapsedGroups.clear();
			consoleObservableLogger.debug(`groupBy(groupBy=${groupBy}): this._groupBy → ${this._groupBy}`);
			this.languageModelGroups = this.groupModels(this.languageModels);
			this.doFilter();
			this._onDidChangeGrouping.fire(groupBy);
			consoleObservableLogger.debug(`<<< Exiting groupBy(groupBy=${groupBy})`);
		}
	}

	constructor(
		@ILanguageModelsService private readonly languageModelsService: ILanguageModelsService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(languageModelsService=${languageModelsService})`);
		this.languageModels = [];
		this._register(this.languageModelsService.onDidChangeLanguageModels(vendor => this.refreshVendor(vendor)));
		consoleObservableLogger.debug(`constructor(languageModelsService=${languageModelsService}): this.languageModels → ${this.languageModels}`);
		this._register(this.languageModelsService.onDidChangeModelVisibility(() => this.refreshVisibility()));
	}

	private readonly _viewModelEntries: IViewModelEntry[] = [];
	get viewModelEntries(): readonly IViewModelEntry[] {
		return this._viewModelEntries;
	}
	private splice(at: number, removed: number, added: IViewModelEntry[]): void {
		this._viewModelEntries.splice(at, removed, ...added);
		if (this.selectedEntry) {
			consoleObservableLogger.debug(`>>> Entering splice(at=${at},removed=${removed},added=${added})`);
			this.selectedEntry = this._viewModelEntries.find(entry => entry.id === this.selectedEntry?.id);
		}
		this._onDidChange.fire({ at, removed, added });
	}

	selectedEntry: IViewModelEntry | undefined;

	public shouldRefilter(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldRefilter()');
		consoleObservableLogger.debug(`>>> Entering filter(searchValue=${searchValue})`);
		consoleObservableLogger.debug(`filter(searchValue=${searchValue}): searchValue → ${searchValue}`);
		consoleObservableLogger.debug(`filter(searchValue=${searchValue}): this.searchValue → ${this.searchValue}`);
		consoleObservableLogger.debug('<<< Exiting shouldRefilter()');
		return !this.modelsSorted;
	}

	filter(searchValue: string): readonly IViewModelEntry[] {
		if (searchValue !== this.searchValue) {
			this.searchValue = searchValue;
			this.collapsedGroups.clear();
			if (!this.modelsSorted) {
				this.languageModelGroups = this.groupModels(this.languageModels);
			}
			this.doFilter();
		}
		return this.viewModelEntries;
	}

	private doFilter(): void {
		const viewModelEntries: IViewModelEntry[] = [];
		const shouldShowGroupHeaders = this.languageModelGroups.length > 1
			|| this.languageModelGroups.some(group => isLanguageModelProviderEntry(group.group) && group.group.sourcePresentation !== undefined);

		for (const group of this.languageModelGroups) {
			consoleObservableLogger.debug('>>> Entering doFilter()');
			if (this.collapsedGroups.has(group.group.id)) {
				group.group.collapsed = true;
				if (shouldShowGroupHeaders) {
					viewModelEntries.push(group.group);
				}
				continue;
			}

			const groupEntries: IViewModelEntry[] = [];
			if (group.status) {
				groupEntries.push(group.status);
			}

			groupEntries.push(...this.filterModels(group.models, this.searchValue));

			if (groupEntries.length > 0) {
				group.group.collapsed = false;
				if (shouldShowGroupHeaders) {
					viewModelEntries.push(group.group);
				}
				viewModelEntries.push(...groupEntries);
			consoleObservableLogger.debug('<<< Exiting doFilter()');
			}
		}
		this.splice(0, this._viewModelEntries.length, viewModelEntries);
	}

	private filterModels(modelEntries: ILanguageModel[], searchValue: string): IViewModelEntry[] {
		const providerNames: string[] = [];
		let providerMatch: RegExpExecArray | null;
		PROVIDER_REGEX.lastIndex = 0;
		while ((providerMatch = PROVIDER_REGEX.exec(searchValue)) !== null) {
			consoleObservableLogger.debug(`>>> Entering filterModels(modelEntries=${modelEntries},searchValue=${searchValue})`);
			const providerName = providerMatch[2] ? providerMatch[2].substring(1, providerMatch[2].length - 1) : providerMatch[3];
			providerNames.push(providerName);
			consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): providerName → ${providerName}`);
		}
		if (providerNames.length > 0) {
			searchValue = searchValue.replace(PROVIDER_REGEX, '');
		}

		const capabilities: string[] = [];
		let capabilityMatch: RegExpExecArray | null;
		CAPABILITY_REGEX.lastIndex = 0;
		while ((capabilityMatch = CAPABILITY_REGEX.exec(searchValue)) !== null) {
			capabilities.push(capabilityMatch[1].toLowerCase());
		}
		if (capabilities.length > 0) {
			searchValue = searchValue.replace(CAPABILITY_REGEX, '');
		}

		const quoteAtFirstChar = searchValue.charAt(0) === '"';
		consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): quoteAtFirstChar → ${quoteAtFirstChar}`);
		const quoteAtLastChar = searchValue.charAt(searchValue.length - 1) === '"';
		consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): quoteAtLastChar → ${quoteAtLastChar}`);
		const completeMatch = quoteAtFirstChar && quoteAtLastChar;
		if (quoteAtFirstChar) {
			searchValue = searchValue.substring(1);
		}
		if (quoteAtLastChar) {
			searchValue = searchValue.substring(0, searchValue.length - 1);
		}
		searchValue = searchValue.trim();

		consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): searchValue → ${searchValue}`);
		const result: IViewModelEntry[] = [];
		const words = searchValue.split(' ');
		consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): words → ${words}`);
		const lowerProviders = providerNames.map(p => p.toLowerCase().trim());
		consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): lowerProviders → ${lowerProviders}`);

		for (const modelEntry of modelEntries) {
			if (lowerProviders.length > 0) {
				const matchesProvider = lowerProviders.some(provider =>
					modelEntry.provider.vendor.vendor.toLowerCase() === provider ||
					modelEntry.provider.vendor.displayName.toLowerCase() === provider ||
					modelEntry.provider.group.vendor.toLowerCase() === provider ||
					modelEntry.provider.group.name.toLowerCase() === provider
				);
				if (!matchesProvider) {
					continue;
				}
			}

			// Filter by capabilities
			let matchedCapabilities: string[] = [];
			if (capabilities.length > 0) {
				if (!modelEntry.metadata.capabilities) {
					continue;
				}
				let matchesAll = true;
				consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): matchesAll → ${matchesAll}`);
				for (const capability of capabilities) {
					const matchedForThisCapability = this.getMatchingCapabilities(modelEntry, capability);
					consoleObservableLogger.debug(`filterModels(modelEntries=${modelEntries},searchValue=${searchValue}): matchedForThisCapability → ${matchedForThisCapability}`);
					if (matchedForThisCapability.length === 0) {
						matchesAll = false;
						break;
					}
					matchedCapabilities.push(...matchedForThisCapability);
				}
				if (!matchesAll) {
					continue;
				}
				matchedCapabilities = distinct(matchedCapabilities);
			}

			// Filter by text
			let modelMatches: ModelItemMatches | undefined;
			if (searchValue) {
				modelMatches = new ModelItemMatches(modelEntry, searchValue, words, completeMatch);
				if (!modelMatches.modelNameMatches && !modelMatches.modelIdMatches && !modelMatches.providerMatches && !modelMatches.capabilityMatches) {
					continue;
				}
			}

			const modelId = this.getModelId(modelEntry);
			result.push({
				type: 'model',
				id: modelId,
				templateId: MODEL_ENTRY_TEMPLATE_ID,
				model: modelEntry,
				modelNameMatches: modelMatches?.modelNameMatches || undefined,
				modelIdMatches: modelMatches?.modelIdMatches || undefined,
				providerMatches: modelMatches?.providerMatches || undefined,
				capabilityMatches: matchedCapabilities.length ? matchedCapabilities : undefined,
			});
		}
		return result;
	}

	private getMatchingCapabilities(modelEntry: ILanguageModel, capability: string): string[] {
		const matchedCapabilities: string[] = [];
		if (!modelEntry.metadata.capabilities) {
			consoleObservableLogger.debug(`>>> Entering getMatchingCapabilities(modelEntry=${modelEntry},capability=${capability})`);
			consoleObservableLogger.debug(`<<< Exiting getMatchingCapabilities(modelEntry=${modelEntry},capability=${capability})`);
			return matchedCapabilities;
		}

		switch (capability) {
			case 'tools':
			case 'toolcalling':
				if (modelEntry.metadata.capabilities.toolCalling === true) {
					matchedCapabilities.push('toolCalling');
				}
				break;
			case 'vision':
				if (modelEntry.metadata.capabilities.vision === true) {
					matchedCapabilities.push('vision');
				}
				break;
			case 'agent':
			case 'agentmode':
				if (modelEntry.metadata.capabilities.agentMode === true) {
					matchedCapabilities.push('agentMode');
				}
				break;
			default:
				// Check edit tools
				if (modelEntry.metadata.capabilities.editTools) {
					for (const tool of modelEntry.metadata.capabilities.editTools) {
						if (tool.toLowerCase().includes(capability)) {
							matchedCapabilities.push(tool);
						}
					}
				}
				break;
		}
		return matchedCapabilities;
	}

	private groupModels(languageModels: ILanguageModel[]): ILanguageModelEntriesGroup[] {
		const result: ILanguageModelEntriesGroup[] = [];
		if (this.groupBy === ChatModelGroup.Vendor) {
			consoleObservableLogger.debug(`>>> Entering groupModels(languageModels=${languageModels})`);
			for (const model of languageModels) {
				const groupId = this.getProviderGroupId(model.provider);
				let group = result.find(group => group.group.id === groupId);
				if (!group) {
					group = {
						group: this.createLanguageModelProviderEntry(model.provider),
						models: [],
					};
					result.push(group);
				}
				group.models.push(model);
			}
			for (const statusGroup of this.languageModelGroupStatuses) {
				const groupId = this.getProviderGroupId(statusGroup.provider);
				consoleObservableLogger.debug(`groupModels(languageModels=${languageModels}): groupId → ${groupId}`);
				let group = result.find(group => group.group.id === groupId);
				consoleObservableLogger.debug(`groupModels(languageModels=${languageModels}): group → ${group}`);
				if (!group) {
					group = {
						group: this.createLanguageModelProviderEntry(statusGroup.provider),
						models: [],
					};
					result.push(group);
				}
				group.status = {
					id: `status.${group.group.id}`,
					type: 'status',
					...statusGroup.status,
				};
			}
			result.sort((a, b) => {
				if (a.models[0]?.provider.vendor.isDefault) { return -1; }
				if (b.models[0]?.provider.vendor.isDefault) { return 1; }
				return a.group.label.localeCompare(b.group.label);
			});
		}
		for (const group of result) {
			if (isLanguageModelProviderEntry(group.group)) {
				group.group.hidden = group.models.length > 0 && group.models.every(model => model.hidden);
			}
			group.models.sort((a, b) => {
				if (a.provider.vendor.isDefault && b.provider.vendor.isDefault) {
					return a.metadata.name.localeCompare(b.metadata.name);
				}
				if (a.provider.vendor.isDefault) { return -1; }
				if (b.provider.vendor.isDefault) { return 1; }
				if (a.provider.group.name === b.provider.group.name) {
					return a.metadata.name.localeCompare(b.metadata.name);
				}
				return a.provider.group.name.localeCompare(b.provider.group.name);
			});
		}
		this.modelsSorted = true;
		return result;
	}

	private createLanguageModelProviderEntry(provider: ILanguageModelProvider): ILanguageModelProviderEntry {
		consoleObservableLogger.debug(`>>> Entering createLanguageModelProviderEntry(provider=${provider})`);
		const id = this.getProviderGroupId(provider);
		consoleObservableLogger.debug(`<<< Exiting createLanguageModelProviderEntry(provider=${provider})`);
		return {
			type: 'vendor',
			id,
			label: provider.group.name,
			templateId: VENDOR_ENTRY_TEMPLATE_ID,
			collapsed: this.collapsedGroups.has(id),
			hidden: false,
			sourcePresentation: provider.sourcePresentation,
			vendorEntry: provider,
		};
	}

	getVendors(): ILanguageModelProviderDescriptor[] {
		return [...this.languageModelsService.getVendors()].sort((a, b) => {
		consoleObservableLogger.debug('>>> Entering getVendors()');
			if (a.isDefault) { return -1; }
			if (b.isDefault) { return 1; }
			return a.displayName.localeCompare(b.displayName);
		});
	}

	async refresh(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering refresh()');
		await this.languageModelsService.selectLanguageModels({});
		await this.refreshAllVendors();
		consoleObservableLogger.debug('<<< Exiting refresh()');
	}

	private async refreshAllVendors(): Promise<void> {
		this.languageModels = [];
		this.languageModelGroupStatuses = [];
		for (const vendor of this.getVendors()) {
			consoleObservableLogger.debug('>>> Entering refreshAllVendors()');
			consoleObservableLogger.debug(`refreshAllVendors(): this.languageModels → ${this.languageModels}`);
			this.addVendorModels(vendor);
		}
		this.languageModelGroups = this.groupModels(this.languageModels);
		consoleObservableLogger.debug(`refreshAllVendors(): this.languageModelGroupStatuses → ${this.languageModelGroupStatuses}`);
		this.doFilter();
	}

	private refreshVendor(vendorId: string): void {
		const vendor = this.getVendors().find(v => v.vendor === vendorId);
		consoleObservableLogger.debug(`refreshVendor(vendorId=${vendorId}): vendor → ${vendor}`);
		if (!vendor) {
			consoleObservableLogger.debug(`>>> Entering refreshVendor(vendorId=${vendorId})`);
			return;
		}

		// Remove existing models for this vendor
		this.languageModels = this.languageModels.filter(m => m.provider.vendor.vendor !== vendorId);
		this.languageModelGroupStatuses = this.languageModelGroupStatuses.filter(s => s.provider.vendor.vendor !== vendorId);

		// Add updated models for this vendor
		this.addVendorModels(vendor);
		this.languageModelGroups = this.groupModels(this.languageModels);
		this.doFilter();
	}

	private addVendorModels(vendor: ILanguageModelProviderDescriptor): void {
		const models: ILanguageModel[] = [];
		const languageModelsGroups = this.languageModelsService.getLanguageModelGroups(vendor.vendor);
		for (const group of languageModelsGroups) {
			consoleObservableLogger.debug(`>>> Entering addVendorModels(vendor=${vendor})`);
			const defaultProvider: ILanguageModelProvider = {
				group: group.group ?? {
					vendor: vendor.vendor,
					name: vendor.displayName
				},
				vendor
			};
			if (group.status) {
				this.languageModelGroupStatuses.push({
					provider: defaultProvider,
					status: {
						message: group.status.message,
						severity: group.status.severity
					}
				});
			}
			for (const identifier of group.modelIdentifiers) {
				const metadata = this.languageModelsService.lookupLanguageModel(identifier);
				consoleObservableLogger.debug(`addVendorModels(vendor=${vendor}): metadata → ${metadata}`);
				if (!metadata) {
					continue;
				}
				if (vendor.isDefault && metadata.id === 'auto') {
					continue;
				}
				// Agent-host BYOK models are copies of the user's own BYOK models surfaced
				// by an agent host (e.g. Copilot CLI). They already appear under their real
				// provider group, so listing them again under the agent-host vendor would
				// duplicate the entire BYOK catalogue (e.g. hundreds of OpenRouter models
				// under "Copilot"). Skip them here.
				if (ILanguageModelChatMetadata.getAgentHostByokManageModelsIdentifier(metadata) !== undefined) {
					continue;
				}
				const sourcePresentation = metadata.modelGroup?.sourceId
					? languageModelSourcePresentationRegistry.get(metadata.vendor, metadata.modelGroup.sourceId)
					: undefined;
				const provider = metadata.modelGroup ? {
					vendor,
					group: {
						vendor: metadata.modelGroup.id,
						name: sourcePresentation?.label ?? getLanguageModelProviderDisplayName(this.languageModelsService, metadata.modelGroup.id),
					},
					sourceId: metadata.modelGroup.sourceId,
					sourcePresentation,
				} satisfies ILanguageModelProvider : defaultProvider;
				models.push({
					identifier,
					metadata,
					provider,
					hidden: this.languageModelsService.isModelHidden(identifier),
				});
			}
		}
		this.languageModels.push(...models.sort((a, b) => a.metadata.name.localeCompare(b.metadata.name)));
	}

	getModelsForGroup(group: ILanguageModelProviderEntry | ILanguageModelGroupEntry): ILanguageModel[] {
		if (isLanguageModelProviderEntry(group)) {
			consoleObservableLogger.debug(`>>> Entering getModelsForGroup(group=${group})`);
		consoleObservableLogger.debug(`<<< Exiting getModelsForGroup(group=${group})`);
			return this.languageModels.filter(m =>
				this.getProviderGroupId(m.provider) === group.id
			);
		}

		// return all models ungrouped
		return this.languageModels;
	}

	toggleModelHidden(entry: ILanguageModelEntry): void {
		consoleObservableLogger.debug(`>>> Entering toggleModelHidden(entry=${entry})`);
		this.languageModelsService.setModelHidden(entry.model.identifier, !entry.model.hidden);
		consoleObservableLogger.debug(`<<< Exiting toggleModelHidden(entry=${entry})`);
	}

	toggleGroupHidden(entry: ILanguageModelProviderEntry): void {
		consoleObservableLogger.debug(`>>> Entering toggleGroupHidden(entry=${entry})`);
		this.languageModelsService.setModelsHidden(this.getModelsForGroup(entry).map(model => model.identifier), !entry.hidden);
		consoleObservableLogger.debug(`<<< Exiting toggleGroupHidden(entry=${entry})`);
	}

	setModelsHidden(entries: readonly ILanguageModelEntry[], hidden: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setModelsHidden(entries=${entries},hidden=${hidden})`);
		this.languageModelsService.setModelsHidden(entries.map(entry => entry.model.identifier), hidden);
		consoleObservableLogger.debug(`<<< Exiting setModelsHidden(entries=${entries},hidden=${hidden})`);
	}

	private refreshVisibility(): void {
		for (const model of this.languageModels) {
			consoleObservableLogger.debug('>>> Entering refreshVisibility()');
			model.hidden = this.languageModelsService.isModelHidden(model.identifier);
		}
		// Rebuild groups so provider/group header `hidden` reflects the new state.
		this.languageModelGroups = this.groupModels(this.languageModels);
		this.doFilter();
	}

	private getModelId(modelEntry: ILanguageModel): string {
		consoleObservableLogger.debug(`>>> Entering getModelId(modelEntry=${modelEntry})`);
		consoleObservableLogger.debug(`<<< Exiting getModelId(modelEntry=${modelEntry})`);
		return `${modelEntry.provider.group.name}.${modelEntry.identifier}.${modelEntry.metadata.version}`;
	}

	private getProviderGroupId(provider: ILanguageModelProvider): string {
		consoleObservableLogger.debug(`>>> Entering getProviderGroupId(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting getProviderGroupId(provider=${provider})`);
		return `${provider.group.vendor}-${provider.group.name}-${provider.sourceId ?? 'configured'}`;
	}

	toggleCollapsed(viewModelEntry: IViewModelEntry): void {
		const id = isLanguageModelGroupEntry(viewModelEntry) ? viewModelEntry.id : isLanguageModelProviderEntry(viewModelEntry) ? viewModelEntry.id : undefined;
		consoleObservableLogger.debug(`toggleCollapsed(viewModelEntry=${viewModelEntry}): id → ${id}`);
		if (!id) {
			consoleObservableLogger.debug(`>>> Entering toggleCollapsed(viewModelEntry=${viewModelEntry})`);
			return;
		}
		this.selectedEntry = viewModelEntry;
		if (!this.collapsedGroups.delete(id)) {
			consoleObservableLogger.debug(`toggleCollapsed(viewModelEntry=${viewModelEntry}): this.selectedEntry → ${this.selectedEntry}`);
			this.collapsedGroups.add(id);
		}
		this.doFilter();
	}

	collapseAll(): void {
		this.collapsedGroups.clear();
		for (const entry of this.viewModelEntries) {
			consoleObservableLogger.debug('>>> Entering collapseAll()');
			if (isLanguageModelProviderEntry(entry) || isLanguageModelGroupEntry(entry)) {
				this.collapsedGroups.add(entry.id);
			consoleObservableLogger.debug('<<< Exiting collapseAll()');
			}
		}
		this.doFilter();
	}

	getConfiguredVendors(): ILanguageModelProvider[] {
		const result: ILanguageModelProvider[] = [];
		const seenVendors = new Set<string>();
		for (const modelEntry of this.languageModels) {
			consoleObservableLogger.debug('>>> Entering getConfiguredVendors()');
			if (!seenVendors.has(modelEntry.provider.group.name)) {
				seenVendors.add(modelEntry.provider.group.name);
				result.push(modelEntry.provider);
			}
		}
		return result;
	}
}

class ModelItemMatches {

	readonly modelNameMatches: IMatch[] | null = null;
	readonly modelIdMatches: IMatch[] | null = null;
	readonly providerMatches: IMatch[] | null = null;
	readonly capabilityMatches: IMatch[] | null = null;

	constructor(modelEntry: ILanguageModel, searchValue: string, words: string[], completeMatch: boolean) {
		consoleObservableLogger.debug(`>>> Entering constructor(modelEntry=${modelEntry},searchValue=${searchValue},words=${words},completeMatch=${completeMatch})`);
		if (!completeMatch) {
			// Match against model name
			this.modelNameMatches = modelEntry.metadata.name ?
				this.matches(searchValue, modelEntry.metadata.name, (word, wordToMatchAgainst) => matchesWords(word, wordToMatchAgainst, true), words) :
				null;

			this.modelIdMatches = this.matches(searchValue, modelEntry.metadata.id, or(matchesWords, matchesCamelCase), words);

			// Match against vendor display name
			this.providerMatches = this.matches(searchValue, modelEntry.provider.group.name, (word, wordToMatchAgainst) => matchesWords(word, wordToMatchAgainst, true), words);

			// Match against capabilities
			if (modelEntry.metadata.capabilities) {
				const capabilityStrings: string[] = [];
				if (modelEntry.metadata.capabilities.toolCalling) {
					capabilityStrings.push('tools', 'toolCalling');
				}
				if (modelEntry.metadata.capabilities.vision) {
					capabilityStrings.push('vision');
				}
				if (modelEntry.metadata.capabilities.agentMode) {
					capabilityStrings.push('agent', 'agentMode');
				}
				if (modelEntry.metadata.capabilities.editTools) {
					capabilityStrings.push(...modelEntry.metadata.capabilities.editTools);
				}

				const capabilityString = capabilityStrings.join(' ');
				consoleObservableLogger.debug(`constructor(modelEntry=${modelEntry},searchValue=${searchValue},words=${words},completeMatch=${completeMatch}): capabilityString → ${capabilityString}`);
				if (capabilityString) {
					this.capabilityMatches = this.matches(searchValue, capabilityString, or(matchesWords, matchesCamelCase), words);
					consoleObservableLogger.debug(`<<< Exiting constructor(modelEntry=${modelEntry},searchValue=${searchValue},words=${words},completeMatch=${completeMatch})`);
				}
			}
		}
	}

	private matches(searchValue: string | null, wordToMatchAgainst: string, wordMatchesFilter: IFilter, words: string[]): IMatch[] | null {
		let matches = searchValue ? wordFilter(searchValue, wordToMatchAgainst) : null;
		if (!matches) {
			consoleObservableLogger.debug(`>>> Entering matches(searchValue=${searchValue},wordToMatchAgainst=${wordToMatchAgainst},wordMatchesFilter=${wordMatchesFilter},words=${words})`);
			consoleObservableLogger.debug(`<<< Exiting matches(searchValue=${searchValue},wordToMatchAgainst=${wordToMatchAgainst},wordMatchesFilter=${wordMatchesFilter},words=${words})`);
			matches = this.matchesWords(words, wordToMatchAgainst, wordMatchesFilter);
		}
		if (matches) {
			matches = this.filterAndSort(matches);
		}
		return matches;
	}

	private matchesWords(words: string[], wordToMatchAgainst: string, wordMatchesFilter: IFilter): IMatch[] | null {
		let matches: IMatch[] | null = [];
		for (const word of words) {
			consoleObservableLogger.debug(`>>> Entering matchesWords(words=${words},wordToMatchAgainst=${wordToMatchAgainst},wordMatchesFilter=${wordMatchesFilter})`);
			const wordMatches = wordMatchesFilter(word, wordToMatchAgainst);
			if (wordMatches) {
				consoleObservableLogger.debug(`matchesWords(words=${words},wordToMatchAgainst=${wordToMatchAgainst},wordMatchesFilter=${wordMatchesFilter}): wordMatches → ${wordMatches}`);
				matches = [...(matches || []), ...wordMatches];
			} else {
				matches = null;
				break;
			}
		}
		consoleObservableLogger.debug(`<<< Exiting matchesWords(words=${words},wordToMatchAgainst=${wordToMatchAgainst},wordMatchesFilter=${wordMatchesFilter})`);
		return matches;
	}

	private filterAndSort(matches: IMatch[]): IMatch[] {
		consoleObservableLogger.debug(`>>> Entering filterAndSort(matches=${matches})`);
		consoleObservableLogger.debug(`<<< Exiting filterAndSort(matches=${matches})`);
		return distinct(matches, (a => a.start + '.' + a.end))
			.filter(match => !matches.some(m => !(m.start === match.start && m.end === match.end) && (m.start <= match.start && m.end >= match.end)))
			.sort((a, b) => a.start - b.start);
	}
}
