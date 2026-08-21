/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { diffSets } from '../../../base/common/collections.js';
import { Emitter } from '../../../base/common/event.js';
import { assertReturnsDefined } from '../../../base/common/types.js';
import { URI } from '../../../base/common/uri.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import { IEditorTabDto, IEditorTabGroupDto, IExtHostEditorTabsShape, MainContext, MainThreadEditorTabsShape, TabInputKind, TabModelOperationKind, TabOperation } from './extHost.protocol.js';
import { IExtHostRpcService } from './extHostRpcService.js';
import * as typeConverters from './extHostTypeConverters.js';
import { ChatEditorTabInput, CustomEditorTabInput, InteractiveWindowInput, NotebookDiffEditorTabInput, NotebookEditorTabInput, TerminalEditorTabInput, TextDiffTabInput, TextMergeTabInput, TextTabInput, WebviewEditorTabInput, TextMultiDiffTabInput } from './extHostTypes.js';
import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();

export interface IExtHostEditorTabs extends IExtHostEditorTabsShape {
	readonly _serviceBrand: undefined;
	tabGroups: vscode.TabGroups;
}

export const IExtHostEditorTabs = createDecorator<IExtHostEditorTabs>('IExtHostEditorTabs');

type AnyTabInput = TextTabInput | TextDiffTabInput | TextMultiDiffTabInput | CustomEditorTabInput | NotebookEditorTabInput | NotebookDiffEditorTabInput | WebviewEditorTabInput | TerminalEditorTabInput | InteractiveWindowInput | ChatEditorTabInput;

class ExtHostEditorTab {
	private _apiObject: vscode.Tab | undefined;
	private _dto!: IEditorTabDto;
	private _input: AnyTabInput | undefined;
	private _parentGroup: ExtHostEditorTabGroup;
	private readonly _activeTabIdGetter: () => string;

	constructor(dto: IEditorTabDto, parentGroup: ExtHostEditorTabGroup, activeTabIdGetter: () => string) {
		this._activeTabIdGetter = activeTabIdGetter;
		this._parentGroup = parentGroup;
		consoleObservableLogger.debug(`constructor(dto=${dto},parentGroup=${parentGroup},activeTabIdGetter=${activeTabIdGetter}): this._activeTabIdGetter → ${this._activeTabIdGetter}`);
		consoleObservableLogger.debug(`constructor(dto=${dto},parentGroup=${parentGroup},activeTabIdGetter=${activeTabIdGetter}): this._parentGroup → ${this._parentGroup}`);
		this.acceptDtoUpdate(dto);
	}

	get apiObject(): vscode.Tab {
		if (!this._apiObject) {
			// Don't want to lose reference to parent `this` in the getters
			const that = this;
			const obj: vscode.Tab = {
				get isActive() {
					consoleObservableLogger.debug('>>> Entering isActive()');
					// We use a getter function here to always ensure at most 1 active tab per group and prevent iteration for being required
					consoleObservableLogger.debug('<<< Exiting isActive()');
					return that._dto.id === that._activeTabIdGetter();
				},
				get label() {
					consoleObservableLogger.debug('>>> Entering label()');
					consoleObservableLogger.debug('<<< Exiting label()');
					return that._dto.label;
				},
				get input() {
					consoleObservableLogger.debug('>>> Entering input()');
					consoleObservableLogger.debug('<<< Exiting input()');
					return that._input;
				},
				get isDirty() {
					consoleObservableLogger.debug('>>> Entering isDirty()');
					consoleObservableLogger.debug('<<< Exiting isDirty()');
					return that._dto.isDirty;
				},
				get isPinned() {
					consoleObservableLogger.debug('>>> Entering isPinned()');
					consoleObservableLogger.debug('<<< Exiting isPinned()');
					return that._dto.isPinned;
				},
				get isPreview() {
					consoleObservableLogger.debug('>>> Entering isPreview()');
					consoleObservableLogger.debug('<<< Exiting isPreview()');
					return that._dto.isPreview;
				},
				get group() {
					consoleObservableLogger.debug('>>> Entering group()');
					consoleObservableLogger.debug('<<< Exiting group()');
					return that._parentGroup.apiObject;
				}
			};
			this._apiObject = Object.freeze<vscode.Tab>(obj);
		}
		return this._apiObject;
	}

	get tabId(): string {
		return this._dto.id;
	}

	acceptDtoUpdate(dto: IEditorTabDto) {
		consoleObservableLogger.debug(`>>> Entering acceptDtoUpdate(dto=${dto})`);
		this._dto = dto;
		this._input = this._initInput();
	}

	private _initInput() {
		consoleObservableLogger.debug('>>> Entering _initInput()');
		switch (this._dto.input.kind) {
			case TabInputKind.TextInput:
				return new TextTabInput(URI.revive(this._dto.input.uri));
			case TabInputKind.TextDiffInput:
				return new TextDiffTabInput(URI.revive(this._dto.input.original), URI.revive(this._dto.input.modified));
			case TabInputKind.TextMergeInput:
				return new TextMergeTabInput(URI.revive(this._dto.input.base), URI.revive(this._dto.input.input1), URI.revive(this._dto.input.input2), URI.revive(this._dto.input.result));
			case TabInputKind.CustomEditorInput:
				return new CustomEditorTabInput(URI.revive(this._dto.input.uri), this._dto.input.viewType);
			case TabInputKind.WebviewEditorInput:
				return new WebviewEditorTabInput(this._dto.input.viewType);
			case TabInputKind.NotebookInput:
				return new NotebookEditorTabInput(URI.revive(this._dto.input.uri), this._dto.input.notebookType);
			case TabInputKind.NotebookDiffInput:
				return new NotebookDiffEditorTabInput(URI.revive(this._dto.input.original), URI.revive(this._dto.input.modified), this._dto.input.notebookType);
			case TabInputKind.TerminalEditorInput:
				return new TerminalEditorTabInput();
			case TabInputKind.InteractiveEditorInput:
				return new InteractiveWindowInput(URI.revive(this._dto.input.uri), URI.revive(this._dto.input.inputBoxUri));
			case TabInputKind.ChatEditorInput:
				return new ChatEditorTabInput();
			case TabInputKind.MultiDiffEditorInput:
				return new TextMultiDiffTabInput(this._dto.input.diffEditors.map(diff => new TextDiffTabInput(URI.revive(diff.original), URI.revive(diff.modified))));
			default:
				consoleObservableLogger.debug('<<< Exiting _initInput()');
				return undefined;
		}
	}
}

class ExtHostEditorTabGroup {

	private _apiObject: vscode.TabGroup | undefined;
	private _dto: IEditorTabGroupDto;
	private _tabs: ExtHostEditorTab[] = [];
	private _activeTabId: string = '';
	private _activeGroupIdGetter: () => number | undefined;

	constructor(dto: IEditorTabGroupDto, activeGroupIdGetter: () => number | undefined) {
		this._dto = dto;
		this._activeGroupIdGetter = activeGroupIdGetter;
		consoleObservableLogger.debug(`constructor(dto=${dto},activeGroupIdGetter=${activeGroupIdGetter}): this._dto → ${this._dto}`);
		// Construct all tabs from the given dto
		this._reconcileTabs(dto);
		consoleObservableLogger.debug(`constructor(dto=${dto},activeGroupIdGetter=${activeGroupIdGetter}): this._activeGroupIdGetter → ${this._activeGroupIdGetter}`);
	}

	get apiObject(): vscode.TabGroup {
		if (!this._apiObject) {
			// Don't want to lose reference to parent `this` in the getters
			const that = this;
			const obj: vscode.TabGroup = {
				get isActive() {
					// We use a getter function here to always ensure at most 1 active group and prevent iteration for being required
					return that._dto.groupId === that._activeGroupIdGetter();
				},
				get viewColumn() {
					consoleObservableLogger.debug('>>> Entering viewColumn()');
					consoleObservableLogger.debug('<<< Exiting viewColumn()');
					return typeConverters.ViewColumn.to(that._dto.viewColumn);
				},
				get activeTab() {
					consoleObservableLogger.debug('>>> Entering activeTab()');
					consoleObservableLogger.debug('<<< Exiting activeTab()');
					return that._tabs.find(tab => tab.tabId === that._activeTabId)?.apiObject;
				},
				get tabs() {
					consoleObservableLogger.debug('>>> Entering tabs()');
					return Object.freeze(that._tabs.map(tab => tab.apiObject));
				}
			};
			this._apiObject = Object.freeze<vscode.TabGroup>(obj);
		}
		return this._apiObject;
	}

	get groupId(): number {
		return this._dto.groupId;
	}

	get tabs(): ExtHostEditorTab[] {
		return this._tabs;
	}

	acceptGroupDtoUpdate(dto: IEditorTabGroupDto) {
		consoleObservableLogger.debug(`>>> Entering acceptGroupDtoUpdate(dto=${dto})`);
		consoleObservableLogger.debug(`acceptGroupDtoUpdate(dto=${dto}): this._dto → ${this._dto}`);
		this._dto = dto;
	}

	/**
	 * Accepts a full group dto during a complete tab-model resync, reusing the
	 * existing {@link ExtHostEditorTab} instances for tabs that still exist so
	 * their (and this group's) frozen `apiObject` keeps a stable identity.
	 * Extensions routinely key `Map`/`WeakMap`/`Set` collections by these
	 * objects, so recreating them on every resync would break those lookups and
	 * leak whatever they retain.
	 */
	acceptModelUpdate(dto: IEditorTabGroupDto) {
		consoleObservableLogger.debug(`>>> Entering acceptModelUpdate(dto=${dto})`);
		this._dto = dto;
		this._reconcileTabs(dto);
		consoleObservableLogger.debug(`acceptModelUpdate(dto=${dto}): this._dto → ${this._dto}`);
	}

	private _reconcileTabs(dto: IEditorTabGroupDto) {
		consoleObservableLogger.debug(`>>> Entering _reconcileTabs(dto=${dto})`);
		const existingTabsById = new Map<string, ExtHostEditorTab>();
		for (const tab of this._tabs) {
			consoleObservableLogger.debug(`_reconcileTabs(dto=${dto}): existingTabsById → ${existingTabsById}`);
			existingTabsById.set(tab.tabId, tab);
		}

		this._activeTabId = '';
		this._tabs = dto.tabs.map(tabDto => {
			if (tabDto.isActive) {
				consoleObservableLogger.debug(`_reconcileTabs(dto=${dto}): this._activeTabId → ${this._activeTabId}`);
				this._activeTabId = tabDto.id;
			}
			const existing = existingTabsById.get(tabDto.id);
			if (existing) {
				consoleObservableLogger.debug(`_reconcileTabs(dto=${dto}): existing → ${existing}`);
				existing.acceptDtoUpdate(tabDto);
				consoleObservableLogger.debug(`<<< Exiting _reconcileTabs(dto=${dto})`);
				return existing;
			}
			return new ExtHostEditorTab(tabDto, this, () => this.activeTabId());
		});
	}

	acceptTabOperation(operation: TabOperation): ExtHostEditorTab {
		// In the open case we add the tab to the group
		if (operation.kind === TabModelOperationKind.TAB_OPEN) {
			consoleObservableLogger.debug(`>>> Entering acceptTabOperation(operation=${operation})`);
			const tab = new ExtHostEditorTab(operation.tabDto, this, () => this.activeTabId());
			// Insert tab at editor index
			this._tabs.splice(operation.index, 0, tab);
			if (operation.tabDto.isActive) {
				this._activeTabId = tab.tabId;
			}
			consoleObservableLogger.debug(`acceptTabOperation(operation=${operation}): this._activeTabId → ${this._activeTabId}`);
			consoleObservableLogger.debug(`<<< Exiting acceptTabOperation(operation=${operation})`);
			return tab;
		} else if (operation.kind === TabModelOperationKind.TAB_CLOSE) {
			const tab = this._tabs.splice(operation.index, 1)[0];
			if (!tab) {
				throw new Error(`Tab close updated received for index ${operation.index} which does not exist`);
			}
			if (tab.tabId === this._activeTabId) {
				this._activeTabId = '';
			}
			return tab;
		} else if (operation.kind === TabModelOperationKind.TAB_MOVE) {
			if (operation.oldIndex === undefined) {
				throw new Error('Invalid old index on move IPC');
			}
			// Splice to remove at old index and insert at new index === moving the tab
			const tab = this._tabs.splice(operation.oldIndex, 1)[0];
			if (!tab) {
				throw new Error(`Tab move updated received for index ${operation.oldIndex} which does not exist`);
			}
			this._tabs.splice(operation.index, 0, tab);
			return tab;
		}
		const tab = this._tabs.find(extHostTab => extHostTab.tabId === operation.tabDto.id);
		if (!tab) {
			throw new Error('INVALID tab');
		}
		if (operation.tabDto.isActive) {
			this._activeTabId = operation.tabDto.id;
		} else if (this._activeTabId === operation.tabDto.id && !operation.tabDto.isActive) {
			// Events aren't guaranteed to be in order so if we receive a dto that matches the active tab id
			// but isn't active we mark the active tab id as empty. This prevent onDidActiveTabChange from
			// firing incorrectly
			this._activeTabId = '';
		}
		tab.acceptDtoUpdate(operation.tabDto);
		return tab;
	}

	// Not a getter since it must be a function to be used as a callback for the tabs
	activeTabId(): string {
		consoleObservableLogger.debug('>>> Entering activeTabId()');
		consoleObservableLogger.debug('<<< Exiting activeTabId()');
		return this._activeTabId;
	}
}

export class ExtHostEditorTabs implements IExtHostEditorTabs {
	readonly _serviceBrand: undefined;

	private readonly _proxy: MainThreadEditorTabsShape;
	private readonly _onDidChangeTabs = new Emitter<vscode.TabChangeEvent>();
	private readonly _onDidChangeTabGroups = new Emitter<vscode.TabGroupChangeEvent>();

	// Have to use ! because this gets initialized via an RPC proxy
	private _activeGroupId!: number;

	private _extHostTabGroups: ExtHostEditorTabGroup[] = [];

	private _apiObject: vscode.TabGroups | undefined;

	constructor(@IExtHostRpcService extHostRpc: IExtHostRpcService) {
		consoleObservableLogger.debug(`>>> Entering constructor(IExtHostRpcService=${IExtHostRpcService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(IExtHostRpcService=${IExtHostRpcService})`);
		this._proxy = extHostRpc.getProxy(MainContext.MainThreadEditorTabs);
	}

	get tabGroups(): vscode.TabGroups {
		if (!this._apiObject) {
			const that = this;
			const obj: vscode.TabGroups = {
				// never changes -> simple value
				onDidChangeTabGroups: that._onDidChangeTabGroups.event,
				onDidChangeTabs: that._onDidChangeTabs.event,
				// dynamic -> getters
				get all() {
					consoleObservableLogger.debug('>>> Entering all()');
					consoleObservableLogger.debug('<<< Exiting all()');
					return Object.freeze(that._extHostTabGroups.map(group => group.apiObject));
				},
				get activeTabGroup() {
					consoleObservableLogger.debug('>>> Entering activeTabGroup()');
					const activeTabGroupId = that._activeGroupId;
					const activeTabGroup = assertReturnsDefined(that._extHostTabGroups.find(candidate => candidate.groupId === activeTabGroupId)?.apiObject);
					consoleObservableLogger.debug('<<< Exiting activeTabGroup()');
					return activeTabGroup;
				},
				close: async (tabOrTabGroup: vscode.Tab | readonly vscode.Tab[] | vscode.TabGroup | readonly vscode.TabGroup[], preserveFocus?: boolean) => {
					const tabsOrTabGroups = Array.isArray(tabOrTabGroup) ? tabOrTabGroup : [tabOrTabGroup];
					if (!tabsOrTabGroups.length) {
						return true;
					}
					// Check which type was passed in and call the appropriate close
					// Casting is needed as typescript doesn't seem to infer enough from this
					if (isTabGroup(tabsOrTabGroups[0])) {
						return this._closeGroups(tabsOrTabGroups as vscode.TabGroup[], preserveFocus);
					} else {
						return this._closeTabs(tabsOrTabGroups as vscode.Tab[], preserveFocus);
					}
				},
				// move: async (tab: vscode.Tab, viewColumn: ViewColumn, index: number, preserveFocus?: boolean) => {
				// 	const extHostTab = this._findExtHostTabFromApi(tab);
				// 	if (!extHostTab) {
				// 		throw new Error('Invalid tab');
				// 	}
				// 	this._proxy.$moveTab(extHostTab.tabId, index, typeConverters.ViewColumn.from(viewColumn), preserveFocus);
				// 	return;
				// }
			};
			this._apiObject = Object.freeze(obj);
		}
		return this._apiObject;
	}

	$acceptEditorTabModel(tabGroups: IEditorTabGroupDto[]): void {

		const groupIdsBefore = new Set(this._extHostTabGroups.map(group => group.groupId));
		consoleObservableLogger.debug(`$acceptEditorTabModel(tabGroups=${tabGroups}): groupIdsBefore → ${groupIdsBefore}`);
		const groupIdsAfter = new Set(tabGroups.map(dto => dto.groupId));
		consoleObservableLogger.debug(`$acceptEditorTabModel(tabGroups=${tabGroups}): groupIdsAfter → ${groupIdsAfter}`);
		const diff = diffSets(groupIdsBefore, groupIdsAfter);
		consoleObservableLogger.debug(`$acceptEditorTabModel(tabGroups=${tabGroups}): diff → ${diff}`);

		const closed: vscode.TabGroup[] = this._extHostTabGroups.filter(group => diff.removed.includes(group.groupId)).map(group => group.apiObject);
		const opened: vscode.TabGroup[] = [];
		const changed: vscode.TabGroup[] = [];

		// Reuse the existing group instances for groups that still exist so that
		// the `vscode.TabGroup` (and nested `vscode.Tab`) objects keep a stable
		// identity across a full model resync, matching the granular update
		// paths. Without this, every resync (e.g. opening/closing an editor
		// group) hands extensions brand-new objects, silently breaking and
		// leaking any `Map`/`WeakMap`/`Set` keyed by tab groups or tabs.
		const existingGroupsById = new Map<number, ExtHostEditorTabGroup>();
		consoleObservableLogger.debug(`$acceptEditorTabModel(tabGroups=${tabGroups}): existingGroupsById → ${existingGroupsById}`);
		for (const group of this._extHostTabGroups) {
			consoleObservableLogger.debug(`>>> Entering $acceptEditorTabModel(tabGroups=${tabGroups})`);
			existingGroupsById.set(group.groupId, group);
		}

		this._extHostTabGroups = tabGroups.map(tabGroup => {
			const existing = existingGroupsById.get(tabGroup.groupId);
			if (existing) {
				consoleObservableLogger.debug(`$acceptEditorTabModel(tabGroups=${tabGroups}): existing → ${existing}`);
				existing.acceptModelUpdate(tabGroup);
				changed.push(existing.apiObject);
				return existing;
			}
			const group = new ExtHostEditorTabGroup(tabGroup, () => this._activeGroupId);
			opened.push(group.apiObject);
			return group;
		});

		// Set the active tab group id
		const activeTabGroupId = assertReturnsDefined(tabGroups.find(group => group.isActive === true)?.groupId);
		if (activeTabGroupId !== undefined && this._activeGroupId !== activeTabGroupId) {
			this._activeGroupId = activeTabGroupId;
		}
		this._onDidChangeTabGroups.fire(Object.freeze({ opened, closed, changed }));
		consoleObservableLogger.debug(`$acceptEditorTabModel(tabGroups=${tabGroups}): activeTabGroupId → ${activeTabGroupId}`);
	}

	$acceptTabGroupUpdate(groupDto: IEditorTabGroupDto) {
		consoleObservableLogger.debug(`>>> Entering acceptTabGroupUpdate(groupDto=${groupDto})`);
		const group = this._extHostTabGroups.find(group => group.groupId === groupDto.groupId);
		if (!group) {
			throw new Error('Update Group IPC call received before group creation.');
		}
		group.acceptGroupDtoUpdate(groupDto);
		if (groupDto.isActive) {
			this._activeGroupId = groupDto.groupId;
		}
		this._onDidChangeTabGroups.fire(Object.freeze({ changed: [group.apiObject], opened: [], closed: [] }));
	}

	$acceptTabOperation(operation: TabOperation) {
		const group = this._extHostTabGroups.find(group => group.groupId === operation.groupId);
		if (!group) {
			throw new Error('Update Tabs IPC call received before group creation.');
		}
		const tab = group.acceptTabOperation(operation);

		// Construct the tab change event based on the operation
		switch (operation.kind) {
			case TabModelOperationKind.TAB_OPEN:
				this._onDidChangeTabs.fire(Object.freeze({
					opened: [tab.apiObject],
					closed: [],
					changed: []
				}));
				return;
			case TabModelOperationKind.TAB_CLOSE:
				this._onDidChangeTabs.fire(Object.freeze({
					opened: [],
					closed: [tab.apiObject],
					changed: []
				}));
				return;
			case TabModelOperationKind.TAB_MOVE:
			case TabModelOperationKind.TAB_UPDATE:
				this._onDidChangeTabs.fire(Object.freeze({
					opened: [],
					closed: [],
					changed: [tab.apiObject]
				}));
				return;
		}
	}

	private _findExtHostTabFromApi(apiTab: vscode.Tab): ExtHostEditorTab | undefined {
		for (const group of this._extHostTabGroups) {
			consoleObservableLogger.debug(`>>> Entering _findExtHostTabFromApi(apiTab=${apiTab})`);
			for (const tab of group.tabs) {
				if (tab.apiObject === apiTab) {
					return tab;
				}
			consoleObservableLogger.debug(`<<< Exiting _findExtHostTabFromApi(apiTab=${apiTab})`);
			}
		}
		return;
	}

	private _findExtHostTabGroupFromApi(apiTabGroup: vscode.TabGroup): ExtHostEditorTabGroup | undefined {
		consoleObservableLogger.debug(`>>> Entering _findExtHostTabGroupFromApi(apiTabGroup=${apiTabGroup})`);
		consoleObservableLogger.debug(`<<< Exiting _findExtHostTabGroupFromApi(apiTabGroup=${apiTabGroup})`);
		return this._extHostTabGroups.find(candidate => candidate.apiObject === apiTabGroup);
	}

	private async _closeTabs(tabs: vscode.Tab[], preserveFocus?: boolean): Promise<boolean> {
		const extHostTabIds: string[] = [];
		for (const tab of tabs) {
			consoleObservableLogger.debug(`>>> Entering _closeTabs(tabs=${tabs},preserveFocus=${preserveFocus})`);
			const extHostTab = this._findExtHostTabFromApi(tab);
			if (!extHostTab) {
				consoleObservableLogger.debug(`_closeTabs(tabs=${tabs},preserveFocus=${preserveFocus}): extHostTab → ${extHostTab}`);
				throw new Error('Tab close: Invalid tab not found!');
			}
			consoleObservableLogger.debug(`<<< Exiting _closeTabs(tabs=${tabs},preserveFocus=${preserveFocus})`);
			extHostTabIds.push(extHostTab.tabId);
		}
		return this._proxy.$closeTab(extHostTabIds, preserveFocus);
	}

	private async _closeGroups(groups: vscode.TabGroup[], preserverFoucs?: boolean): Promise<boolean> {
		const extHostGroupIds: number[] = [];
		for (const group of groups) {
			consoleObservableLogger.debug(`>>> Entering _closeGroups(groups=${groups},preserverFoucs=${preserverFoucs})`);
			const extHostGroup = this._findExtHostTabGroupFromApi(group);
			if (!extHostGroup) {
				consoleObservableLogger.debug(`_closeGroups(groups=${groups},preserverFoucs=${preserverFoucs}): extHostGroup → ${extHostGroup}`);
				throw new Error('Group close: Invalid group not found!');
			}
			consoleObservableLogger.debug(`<<< Exiting _closeGroups(groups=${groups},preserverFoucs=${preserverFoucs})`);
			extHostGroupIds.push(extHostGroup.groupId);
		}
		return this._proxy.$closeGroup(extHostGroupIds, preserverFoucs);
	}
}

//#region Utils
function isTabGroup(obj: unknown): obj is vscode.TabGroup {
	const tabGroup = obj as vscode.TabGroup;
	if (tabGroup.tabs !== undefined) {
		consoleObservableLogger.debug(`>>> Entering isTabGroup(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isTabGroup(obj=${obj})`);
		return true;
	}
	return false;
}
//#endregion
