/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/projectBarPart.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { Part } from '../../../workbench/browser/part.js';
import { IWorkbenchLayoutService, Position } from '../../../workbench/services/layout/browser/layoutService.js';
import { IColorTheme, IThemeService } from '../../../platform/theme/common/themeService.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../platform/storage/common/storage.js';
import { IWorkspaceContextService } from '../../../platform/workspace/common/workspace.js';
import { IHoverService } from '../../../platform/hover/browser/hover.js';
import { DisposableStore, MutableDisposable } from '../../../base/common/lifecycle.js';
import { $, addDisposableListener, append, clearNode, Dimension, EventType, getActiveDocument, getWindow } from '../../../base/browser/dom.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { ACTIVITY_BAR_BACKGROUND, ACTIVITY_BAR_BADGE_BACKGROUND, ACTIVITY_BAR_BADGE_FOREGROUND, ACTIVITY_BAR_BORDER, ACTIVITY_BAR_FOREGROUND, ACTIVITY_BAR_INACTIVE_FOREGROUND } from '../../../workbench/common/theme.js';
import { contrastBorder } from '../../../platform/theme/common/colorRegistry.js';
import { assertReturnsDefined } from '../../../base/common/types.js';
import { ThemeIcon } from '../../../base/common/themables.js';
import { Codicon } from '../../../base/common/codicons.js';
import { codiconsLibrary } from '../../../base/common/codiconsLibrary.js';
import { Lazy } from '../../../base/common/lazy.js';
import { HoverPosition } from '../../../base/browser/ui/hover/hoverWidget.js';
import { GlobalCompositeBar } from '../../../workbench/browser/parts/globalCompositeBar.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { IAction, Action, Separator } from '../../../base/common/actions.js';
import { URI } from '../../../base/common/uri.js';
import { IFileDialogService } from '../../../platform/dialogs/common/dialogs.js';
import { IPathService } from '../../../workbench/services/path/common/pathService.js';
import { IWorkspaceEditingService } from '../../../workbench/services/workspaces/common/workspaceEditing.js';
import { ILabelService } from '../../../platform/label/common/label.js';
import { basename } from '../../../base/common/resources.js';
import { IContextMenuService } from '../../../platform/contextview/browser/contextView.js';
import { StandardMouseEvent } from '../../../base/browser/mouseEvent.js';
import { IQuickInputService, IQuickPickItem } from '../../../platform/quickinput/common/quickInput.js';
import { getIconRegistry, IconContribution } from '../../../platform/theme/common/iconRegistry.js';
import { defaultInputBoxStyles } from '../../../platform/theme/browser/defaultStyles.js';
import { WorkbenchIconSelectBox } from '../../../workbench/services/userDataProfile/browser/iconSelectBox.js';
import { localize } from '../../../nls.js';
import { AgenticParts } from './parts.js';

const HOVER_GROUP_ID = 'projectbar';
const PROJECT_BAR_FOLDERS_KEY = 'workbench.agentsession.projectbar.folders';

type ProjectBarEntryDisplayType = 'letter' | 'icon';

interface IProjectBarEntryData {
	readonly uri: string;
	readonly displayType?: ProjectBarEntryDisplayType;
	readonly iconId?: string;
}

interface IProjectBarEntry {
	readonly uri: URI;
	readonly name: string;
	displayType: ProjectBarEntryDisplayType;
	iconId?: string;
}

const icons = new Lazy<IconContribution[]>(() => {
	const iconDefinitions = getIconRegistry().getIcons();
	const includedChars = new Set<string>();
	const dedupedIcons = iconDefinitions.filter(e => {
		if (e.id === codiconsLibrary.blank.id) {
			return false;
		}
		if (ThemeIcon.isThemeIcon(e.defaults)) {
			return false;
		}
		if (includedChars.has(e.defaults.fontCharacter)) {
			return false;
		}
		includedChars.add(e.defaults.fontCharacter);
		return true;
	});
	return dedupedIcons;
});

/**
 * ProjectBarPart displays project folder entries stored in workspace storage and allows selection between them.
 * When a folder is selected, the workspace editing service is used to replace the current workspace folder
 * with the selected one. It is positioned to the left of the sidebar and has the same visual style as the activity bar.
 * Also includes global activities (accounts, settings) at the bottom.
 */
export class ProjectBarPart extends Part {

	static readonly ACTION_HEIGHT = 48;

	//#region IView

	readonly minimumWidth: number = 48;
	readonly maximumWidth: number = 48;
	readonly minimumHeight: number = 0;
	readonly maximumHeight: number = Number.POSITIVE_INFINITY;

	//#endregion

	private content: HTMLElement | undefined;
	private actionsContainer: HTMLElement | undefined;
	private addFolderButton: HTMLElement | undefined;
	private entries: IProjectBarEntry[] = [];
	private _selectedFolderUri: URI | undefined;
	private readonly globalCompositeBar: GlobalCompositeBar;

	private readonly workspaceEntryDisposables = this._register(new MutableDisposable<DisposableStore>());

	private readonly _onDidSelectWorkspace = this._register(new Emitter<URI | undefined>());
	readonly onDidSelectWorkspace: Event<URI | undefined> = this._onDidSelectWorkspace.event;

	constructor(
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IThemeService themeService: IThemeService,
		@IStorageService private readonly storageService: IStorageService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IFileDialogService private readonly fileDialogService: IFileDialogService,
		@IPathService private readonly pathService: IPathService,
		@IWorkspaceEditingService private readonly workspaceEditingService: IWorkspaceEditingService,
		@ILabelService private readonly labelService: ILabelService,
		@IHoverService private readonly hoverService: IHoverService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super(AgenticParts.PROJECTBAR_PART, { hasTitle: false }, themeService, storageService, layoutService);

		// Create the global composite bar for accounts and settings at the bottom
		this.globalCompositeBar = this._register(instantiationService.createInstance(
			GlobalCompositeBar,
			() => this.getContextMenuActions(),
			(theme: IColorTheme) => ({
				activeForegroundColor: theme.getColor(ACTIVITY_BAR_FOREGROUND),
				inactiveForegroundColor: theme.getColor(ACTIVITY_BAR_INACTIVE_FOREGROUND),
				badgeBackground: theme.getColor(ACTIVITY_BAR_BADGE_BACKGROUND),
				badgeForeground: theme.getColor(ACTIVITY_BAR_BADGE_FOREGROUND),
				activeBackgroundColor: undefined,
				inactiveBackgroundColor: undefined,
				activeBorderBottomColor: undefined,
			}),
			{
				position: () => this.layoutService.getSideBarPosition() === Position.LEFT ? HoverPosition.RIGHT : HoverPosition.LEFT,
			}
		));

		// Load entries from storage
		this.loadEntriesFromStorage();
	}

	private getContextMenuActions(): IAction[] {
		consoleObservableLogger.debug('>>> Entering getContextMenuActions()');
		consoleObservableLogger.debug('<<< Exiting getContextMenuActions()');
		return this.globalCompositeBar.getContextMenuActions();
	}

	private loadEntriesFromStorage(): void {
		const raw = this.storageService.get(PROJECT_BAR_FOLDERS_KEY, StorageScope.WORKSPACE);
		consoleObservableLogger.debug(`loadEntriesFromStorage(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering loadEntriesFromStorage()'); const _start = Date.now();
		if (raw) {
			try {
				const data: (string | IProjectBarEntryData)[] = JSON.parse(raw);
				this.entries = data.map(item => {
					// Support legacy format (just URIs as strings) and new format (objects with display settings)
					if (typeof item === 'string') {
						const uri = URI.parse(item);
						return { uri, name: basename(uri), displayType: 'letter' as ProjectBarEntryDisplayType };
					} else {
						const uri = URI.parse(item.uri);
						return {
							uri,
							name: basename(uri),
							displayType: item.displayType ?? 'letter',
							iconId: item.iconId
						};
					}
				});
			} catch {
				consoleObservableLogger.info(`loadEntriesFromStorage(): API call took ${Date.now() - _start} ms`);
				this.entries = [];
				consoleObservableLogger.error('Exception in loadEntriesFromStorage()');
			}
		} else {
			consoleObservableLogger.debug(`loadEntriesFromStorage(): this.entries → ${this.entries}`);
			this.entries = [];
		}

		// The selected folder is always the first workspace folder
		const currentFolders = this.workspaceContextService.getWorkspace().folders;
		this._selectedFolderUri = currentFolders.length > 0 ? currentFolders[0].uri : undefined;
		consoleObservableLogger.debug(`loadEntriesFromStorage(): currentFolders → ${currentFolders}`);
	}

	private saveEntriesToStorage(): void {
		consoleObservableLogger.debug('>>> Entering saveEntriesToStorage()');
		const data: IProjectBarEntryData[] = this.entries.map(e => ({
			uri: e.uri.toString(),
			displayType: e.displayType,
			iconId: e.iconId
		}));
		this.storageService.store(PROJECT_BAR_FOLDERS_KEY, JSON.stringify(data), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug('<<< Exiting saveEntriesToStorage()');
	}

	private addFolderEntry(uri: URI): void {
		// Don't add duplicates
		if (this.entries.some(e => e.uri.toString() === uri.toString())) {
			consoleObservableLogger.debug(`>>> Entering addFolderEntry(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting addFolderEntry(uri=${uri})`);
			return;
		}

		this.entries.push({ uri, name: basename(uri), displayType: 'letter' });
		this.saveEntriesToStorage();

		// Select the newly added folder
		this._selectedFolderUri = uri;
		this.saveEntriesToStorage();
		consoleObservableLogger.debug(`addFolderEntry(uri=${uri}): this._selectedFolderUri → ${this._selectedFolderUri}`);
		this.applySelectedFolder();
		this._onDidSelectWorkspace.fire(this._selectedFolderUri);

		this.renderContent();
	}

	private async applySelectedFolder(): Promise<void> {
		if (!this._selectedFolderUri) {
			consoleObservableLogger.debug('>>> Entering applySelectedFolder()');
			consoleObservableLogger.debug('<<< Exiting applySelectedFolder()');
			return;
		}

		const currentFolders = this.workspaceContextService.getWorkspace().folders;
		consoleObservableLogger.debug(`applySelectedFolder(): currentFolders → ${currentFolders}`);
		const foldersToRemove = currentFolders.map(f => f.uri);

		consoleObservableLogger.debug(`applySelectedFolder(): foldersToRemove → ${foldersToRemove}`);
		// Remove existing workspace folders and add the selected one
		await this.workspaceEditingService.updateFolders(
			0,
			foldersToRemove.length,
			[{ uri: this._selectedFolderUri }]
		);
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		consoleObservableLogger.debug(`>>> Entering createContentArea(parent=${parent})`);
		this.element = parent;
		this.content = append(this.element, $('.content'));

		// Create actions container for workspace folders and add button
		this.actionsContainer = append(this.content, $('.actions-container'));
		consoleObservableLogger.debug(`createContentArea(parent=${parent}): this.element → ${this.element}`);

		// Create the UI for workspace folders
		this.renderContent();

		// Create global composite bar at the bottom (accounts, settings)
		this.globalCompositeBar.create(this.content);

		consoleObservableLogger.debug(`<<< Exiting createContentArea(parent=${parent})`);
		return this.content;
	}

	private renderContent(): void {
		if (!this.actionsContainer) {
			consoleObservableLogger.debug('>>> Entering renderContent()');
			consoleObservableLogger.debug('<<< Exiting renderContent()');
			return;
		}

		// Clear existing content
		clearNode(this.actionsContainer);
		this.workspaceEntryDisposables.value = new DisposableStore();

		// Create add folder button
		this.createAddFolderButton(this.actionsContainer);

		// Create workspace folder entries
		this.createWorkspaceEntries(this.actionsContainer);
	}

	private createAddFolderButton(container: HTMLElement): void {
		this.addFolderButton = append(container, $('.action-item.add-folder'));
		const actionLabel = append(this.addFolderButton, $('span.action-label'));

		consoleObservableLogger.debug(`createAddFolderButton(container=${container}): actionLabel → ${actionLabel}`);
		// Add the plus icon using codicon
		actionLabel.classList.add(...ThemeIcon.asClassNameArray(Codicon.add));

		// Add hover tooltip
		this.workspaceEntryDisposables.value?.add(
			this.hoverService.setupDelayedHover(
				this.addFolderButton,
				{
					appearance: { showPointer: true },
					position: { hoverPosition: HoverPosition.RIGHT },
					content: 'Add Folder to Project'
				},
				{ groupId: HOVER_GROUP_ID }
			)
		);

		// Click handler to add folder
		this.workspaceEntryDisposables.value?.add(
			addDisposableListener(this.addFolderButton, EventType.CLICK, () => {
				consoleObservableLogger.debug(`>>> Entering createAddFolderButton(container=${container})`);
				consoleObservableLogger.debug(`<<< Exiting createAddFolderButton(container=${container})`);
				this.pickAndAddFolder();
			})
		);

		// Keyboard support
		this.addFolderButton.setAttribute('tabindex', '0');
		this.addFolderButton.setAttribute('role', 'button');
		this.addFolderButton.setAttribute('aria-label', 'Add Folder to Project');
		this.workspaceEntryDisposables.value?.add(
			addDisposableListener(this.addFolderButton, EventType.KEY_DOWN, (e: KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					this.pickAndAddFolder();
				}
			})
		);
	}

	private async pickAndAddFolder(): Promise<void> {
		const folders = await this.fileDialogService.showOpenDialog({
			openLabel: 'Add',
			title: 'Add Folder to Project',
			canSelectFolders: true,
			canSelectMany: false,
			defaultUri: await this.fileDialogService.defaultFolderPath(),
			availableFileSystems: [this.pathService.defaultUriScheme]
		});

		consoleObservableLogger.debug(`pickAndAddFolder(): folders → ${folders}`);
		consoleObservableLogger.debug('>>> Entering pickAndAddFolder()');
		if (folders?.length) {
			this.addFolderEntry(folders[0]);
			consoleObservableLogger.debug('<<< Exiting pickAndAddFolder()');
		}
	}

	private createWorkspaceEntries(container: HTMLElement): void {
		for (let i = 0; i < this.entries.length; i++) {
			consoleObservableLogger.debug(`>>> Entering createWorkspaceEntries(container=${container})`);
			consoleObservableLogger.debug(`<<< Exiting createWorkspaceEntries(container=${container})`);
			this.createWorkspaceEntry(container, this.entries[i], i);
		}

		// Auto-select first entry if available and none selected
		if (this.entries.length > 0 && this._selectedFolderUri) {
			this._onDidSelectWorkspace.fire(this._selectedFolderUri);
		}
	}

	private createWorkspaceEntry(container: HTMLElement, entry: IProjectBarEntry, index: number): void {
		const entryDisposables = this.workspaceEntryDisposables.value!;

		const entryElement = append(container, $('.action-item.workspace-entry'));
		consoleObservableLogger.debug(`createWorkspaceEntry(container=${container},entry=${entry},index=${index}): entryElement → ${entryElement}`);
		const actionLabel = append(entryElement, $('span.action-label.workspace-icon'));
		consoleObservableLogger.debug(`createWorkspaceEntry(container=${container},entry=${entry},index=${index}): actionLabel → ${actionLabel}`);
		append(entryElement, $('span.active-item-indicator'));

		// Render based on display type
		const folderName = entry.name;
		if (entry.displayType === 'icon' && entry.iconId) {
			consoleObservableLogger.debug(`>>> Entering createWorkspaceEntry(container=${container},entry=${entry},index=${index})`);
			// Render codicon
			const icon = ThemeIcon.fromId(entry.iconId);
			consoleObservableLogger.debug(`createWorkspaceEntry(container=${container},entry=${entry},index=${index}): icon → ${icon}`);
			actionLabel.classList.add(...ThemeIcon.asClassNameArray(icon));
			actionLabel.classList.add('codicon-icon');
			consoleObservableLogger.debug(`<<< Exiting createWorkspaceEntry(container=${container},entry=${entry},index=${index})`);
			actionLabel.textContent = '';
		} else {
			// Default: render first letter of folder name
			const firstLetter = folderName.charAt(0).toUpperCase();
			consoleObservableLogger.debug(`createWorkspaceEntry(container=${container},entry=${entry},index=${index}): firstLetter → ${firstLetter}`);
			actionLabel.textContent = firstLetter;
		}

		// Set selected state
		const isSelected = this._selectedFolderUri?.toString() === entry.uri.toString();
		consoleObservableLogger.debug(`createWorkspaceEntry(container=${container},entry=${entry},index=${index}): isSelected → ${isSelected}`);
		if (isSelected) {
			entryElement.classList.add('checked');
		}

		// Build hover content with full path
		const folderPath = this.labelService.getUriLabel(entry.uri, { relative: false });
		consoleObservableLogger.debug(`createWorkspaceEntry(container=${container},entry=${entry},index=${index}): folderPath → ${folderPath}`);

		// Add hover tooltip with folder name
		entryDisposables.add(
			this.hoverService.setupDelayedHover(
				entryElement,
				{
					appearance: { showPointer: true },
					position: { hoverPosition: HoverPosition.RIGHT },
					content: folderPath
				},
				{ groupId: HOVER_GROUP_ID }
			)
		);

		// Click handler to select workspace
		entryDisposables.add(
			addDisposableListener(entryElement, EventType.CLICK, () => {
				this.selectWorkspace(index);
			})
		);

		// Keyboard support
		entryElement.setAttribute('tabindex', '0');
		entryElement.setAttribute('role', 'button');
		entryElement.setAttribute('aria-label', folderName);
		entryElement.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
		entryDisposables.add(
			addDisposableListener(entryElement, EventType.KEY_DOWN, (e: KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					this.selectWorkspace(index);
				}
			})
		);

		// Context menu with customize and remove actions
		entryDisposables.add(
			addDisposableListener(entryElement, EventType.CONTEXT_MENU, (e: MouseEvent) => {
				e.preventDefault();
				e.stopPropagation();
				const event = new StandardMouseEvent(getWindow(entryElement), e);
				this.contextMenuService.showContextMenu({
					getAnchor: () => event,
					getActions: () => [
						new Action('projectbar.customize', localize('projectbar.customize', "Customize"), undefined, true, () => this.showCustomizeQuickPick(index)),
						new Separator(),
						new Action('projectbar.removeFolder', localize('projectbar.removeFolder', "Remove Folder"), undefined, true, () => this.removeFolderEntry(index))
					]
				});
			})
		);
	}

	private selectWorkspace(index: number): void {
		if (index < 0 || index >= this.entries.length) {
			consoleObservableLogger.debug(`>>> Entering selectWorkspace(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting selectWorkspace(index=${index})`);
			return;
		}

		const entry = this.entries[index];
		if (this._selectedFolderUri?.toString() === entry.uri.toString()) {
			return; // Already selected
		}

		this._selectedFolderUri = entry.uri;
		this.saveEntriesToStorage();
		consoleObservableLogger.debug(`selectWorkspace(index=${index}): this._selectedFolderUri → ${this._selectedFolderUri}`);

		// Re-render to update visual state
		this.renderContent();

		// Apply the selected folder as the workspace folder
		this.applySelectedFolder();

		// Fire selection event
		this._onDidSelectWorkspace.fire(this._selectedFolderUri);
	}

	private removeFolderEntry(index: number): void {
		if (index < 0 || index >= this.entries.length) {
			consoleObservableLogger.debug(`>>> Entering removeFolderEntry(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting removeFolderEntry(index=${index})`);
			return;
		}

		const removedUri = this.entries[index].uri;
		this.entries.splice(index, 1);
		this.saveEntriesToStorage();

		// If the removed entry was the selected one, select the first remaining entry
		if (this._selectedFolderUri?.toString() === removedUri.toString()) {
			if (this.entries.length > 0) {
				this._selectedFolderUri = this.entries[0].uri;
				this.applySelectedFolder();
				consoleObservableLogger.debug(`removeFolderEntry(index=${index}): this._selectedFolderUri → ${this._selectedFolderUri}`);
				this._onDidSelectWorkspace.fire(this._selectedFolderUri);
			} else {
				this._selectedFolderUri = undefined;
				this._onDidSelectWorkspace.fire(undefined);
			}
		}

		this.renderContent();
	}

	private async showCustomizeQuickPick(index: number): Promise<void> {
		if (index < 0 || index >= this.entries.length) {
			consoleObservableLogger.debug(`>>> Entering showCustomizeQuickPick(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting showCustomizeQuickPick(index=${index})`);
			return;
		}

		const entry = this.entries[index];

		interface ICustomizeQuickPickItem extends IQuickPickItem {
			customType: 'letter' | 'icon';
		}

		const items: ICustomizeQuickPickItem[] = [
			{
				customType: 'letter',
				label: localize('projectbar.customize.letter', "Letter"),
				description: localize('projectbar.customize.letter.description', "Show the first letter of the workspace name")
			},
			{
				customType: 'icon',
				label: localize('projectbar.customize.icon', "Icon"),
				description: localize('projectbar.customize.icon.description', "Choose a codicon to represent the workspace")
			}
		];

		const picked = await this.quickInputService.pick(items, {
			placeHolder: localize('projectbar.customize.placeholder', "Choose how to display the workspace in the project bar"),
			title: localize('projectbar.customize.title', "Customize Workspace Appearance")
		});

		consoleObservableLogger.debug(`showCustomizeQuickPick(index=${index}): picked → ${picked}`);
		if (!picked) {
			return;
		}

		if (picked.customType === 'letter') {
			entry.displayType = 'letter';
			consoleObservableLogger.debug(`showCustomizeQuickPick(index=${index}): entry.displayType → ${entry.displayType}`);
			consoleObservableLogger.debug(`showCustomizeQuickPick(index=${index}): entry.iconId → ${entry.iconId}`);
			entry.iconId = undefined;
			this.saveEntriesToStorage();
			this.renderContent();
		} else if (picked.customType === 'icon') {
			const icon = await this.pickIcon();
			consoleObservableLogger.debug(`showCustomizeQuickPick(index=${index}): icon → ${icon}`);
			if (icon) {
				entry.displayType = 'icon';
				entry.iconId = icon.id;
				this.saveEntriesToStorage();
				this.renderContent();
			}
		}
	}

	private async pickIcon(): Promise<ThemeIcon | undefined> {
		const iconSelectBox = this.instantiationService.createInstance(WorkbenchIconSelectBox, {
			icons: icons.value,
			inputBoxStyles: defaultInputBoxStyles
		});

		consoleObservableLogger.debug(`pickIcon(): iconSelectBox → ${iconSelectBox}`);
		consoleObservableLogger.debug('>>> Entering pickIcon()');
		const dimension = new Dimension(486, 260);
		consoleObservableLogger.debug(`pickIcon(): dimension → ${dimension}`);
		return new Promise<ThemeIcon | undefined>(resolve => {
			const disposables = new DisposableStore();

			disposables.add(iconSelectBox.onDidSelect(e => {
				consoleObservableLogger.debug(`pickIcon(): disposables → ${disposables}`);
				resolve(e);
				consoleObservableLogger.debug('<<< Exiting pickIcon()');
				disposables.dispose();
				iconSelectBox.dispose();
			}));

			iconSelectBox.clearInput();
			const body = getActiveDocument().body;
			const bodyRect = body.getBoundingClientRect();
			const hoverWidget = this.hoverService.showInstantHover({
				content: iconSelectBox.domNode,
				target: {
					targetElements: [body],
					x: bodyRect.left + (bodyRect.width - dimension.width) / 2,
					y: bodyRect.top + this.layoutService.activeContainerOffset.top
				},
				position: {
					hoverPosition: HoverPosition.BELOW,
				},
				persistence: {
					sticky: true,
				},
			}, true);

			if (hoverWidget) {
				consoleObservableLogger.debug(`pickIcon(): body → ${body}`);
				consoleObservableLogger.debug(`pickIcon(): bodyRect → ${bodyRect}`);
				disposables.add(hoverWidget);
			}

			iconSelectBox.layout(dimension);
			iconSelectBox.focus();
		});
	}

	get selectedWorkspaceFolder(): URI | undefined {
		return this._selectedFolderUri;
	}

	override updateStyles(): void {
		consoleObservableLogger.debug('>>> Entering updateStyles()');
		super.updateStyles();

		const container = assertReturnsDefined(this.getContainer());
		consoleObservableLogger.debug(`updateStyles(): container → ${container}`);
		const background = this.getColor(ACTIVITY_BAR_BACKGROUND) || '';
		consoleObservableLogger.debug(`updateStyles(): background → ${background}`);
		container.style.backgroundColor = background;

		const borderColor = this.getColor(ACTIVITY_BAR_BORDER) || this.getColor(contrastBorder) || '';
		consoleObservableLogger.debug(`updateStyles(): borderColor → ${borderColor}`);
		container.classList.toggle('bordered', !!borderColor);
		container.style.borderColor = borderColor ? borderColor : '';
		consoleObservableLogger.debug('<<< Exiting updateStyles()');
	}

	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		// Focus the add folder button (first focusable element)
		this.addFolderButton?.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	focusGlobalCompositeBar(): void {
		consoleObservableLogger.debug('>>> Entering focusGlobalCompositeBar()');
		this.globalCompositeBar.focus();
		consoleObservableLogger.debug('<<< Exiting focusGlobalCompositeBar()');
	}

	override layout(width: number, height: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(width=${width},height=${height})`);
		super.layout(width, height, 0, 0);

		// The global composite bar takes some height at the bottom
		// The actions container will take the remaining space due to CSS flex layout
		consoleObservableLogger.debug(`<<< Exiting layout(width=${width},height=${height})`);
	}

	toJSON(): object {
		consoleObservableLogger.debug('>>> Entering toJSON()');
		consoleObservableLogger.debug('<<< Exiting toJSON()');
		return {
			type: AgenticParts.PROJECTBAR_PART
		};
	}
}
