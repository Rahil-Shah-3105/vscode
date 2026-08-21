consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ISCMHistoryItem, SCMHistoryItemChangeViewModelTreeElement, SCMHistoryItemLoadMoreTreeElement, SCMHistoryItemViewModelTreeElement } from '../common/history.js';
import { ISCMResource, ISCMRepository, ISCMResourceGroup, ISCMInput, ISCMActionButton, ISCMViewService, ISCMProvider } from '../common/scm.js';
import { IMenu, MenuItemAction } from '../../../../platform/actions/common/actions.js';
import { IActionViewItemProvider } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { Action, IAction } from '../../../../base/common/actions.js';
import { createActionViewItem, getActionBarActions, getContextMenuActions } from '../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { equals } from '../../../../base/common/arrays.js';
import { ActionViewItem, IBaseActionViewItemOptions } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { renderLabelWithIcons } from '../../../../base/browser/ui/iconLabel/iconLabels.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { Command } from '../../../../editor/common/languages.js';
import { reset } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IResourceNode, ResourceTree } from '../../../../base/common/resourceTree.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { SCMArtifactGroupTreeElement, SCMArtifactTreeElement } from '../common/artifact.js';

export function isSCMViewService(element: unknown): element is ISCMViewService {
	consoleObservableLogger.debug(`>>> Entering isSCMViewService(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMViewService(element=${element})`);
	return Array.isArray((element as ISCMViewService).repositories) && Array.isArray((element as ISCMViewService).visibleRepositories);
}

export function isSCMRepository(element: unknown): element is ISCMRepository {
	consoleObservableLogger.debug(`>>> Entering isSCMRepository(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMRepository(element=${element})`);
	return !!(element as ISCMRepository).provider && !!(element as ISCMRepository).input;
}

export function isSCMInput(element: unknown): element is ISCMInput {
	consoleObservableLogger.debug(`>>> Entering isSCMInput(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMInput(element=${element})`);
	return !!(element as ISCMInput).validateInput && typeof (element as ISCMInput).value === 'string';
}

export function isSCMActionButton(element: unknown): element is ISCMActionButton {
	consoleObservableLogger.debug(`>>> Entering isSCMActionButton(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMActionButton(element=${element})`);
	return (element as ISCMActionButton).type === 'actionButton';
}

export function isSCMResourceGroup(element: unknown): element is ISCMResourceGroup {
	consoleObservableLogger.debug(`>>> Entering isSCMResourceGroup(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMResourceGroup(element=${element})`);
	return !!(element as ISCMResourceGroup).provider && !!(element as ISCMResourceGroup).resources;
}

export function isSCMResource(element: unknown): element is ISCMResource {
	consoleObservableLogger.debug(`>>> Entering isSCMResource(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMResource(element=${element})`);
	return !!(element as ISCMResource).sourceUri && isSCMResourceGroup((element as ISCMResource).resourceGroup);
}

export function isSCMResourceNode(element: unknown): element is IResourceNode<ISCMResource, ISCMResourceGroup> {
	consoleObservableLogger.debug(`>>> Entering isSCMResourceNode(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMResourceNode(element=${element})`);
	return ResourceTree.isResourceNode(element) && isSCMResourceGroup(element.context);
}

export function isSCMHistoryItemViewModelTreeElement(element: unknown): element is SCMHistoryItemViewModelTreeElement {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemViewModelTreeElement(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemViewModelTreeElement(element=${element})`);
	return (element as SCMHistoryItemViewModelTreeElement).type === 'historyItemViewModel';
}

export function isSCMHistoryItemLoadMoreTreeElement(element: unknown): element is SCMHistoryItemLoadMoreTreeElement {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemLoadMoreTreeElement(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemLoadMoreTreeElement(element=${element})`);
	return (element as SCMHistoryItemLoadMoreTreeElement).type === 'historyItemLoadMore';
}

export function isSCMHistoryItemChangeViewModelTreeElement(element: unknown): element is SCMHistoryItemChangeViewModelTreeElement {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemChangeViewModelTreeElement(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemChangeViewModelTreeElement(element=${element})`);
	return (element as SCMHistoryItemChangeViewModelTreeElement).type === 'historyItemChangeViewModel';
}

export function isSCMHistoryItemChangeNode(element: unknown): element is IResourceNode<ISCMHistoryItem, SCMHistoryItemChangeViewModelTreeElement> {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemChangeNode(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemChangeNode(element=${element})`);
	return ResourceTree.isResourceNode(element) && isSCMHistoryItemViewModelTreeElement(element.context);
}

export function isSCMArtifactGroupTreeElement(element: unknown): element is SCMArtifactGroupTreeElement {
	consoleObservableLogger.debug(`>>> Entering isSCMArtifactGroupTreeElement(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMArtifactGroupTreeElement(element=${element})`);
	return (element as SCMArtifactGroupTreeElement).type === 'artifactGroup';
}

export function isSCMArtifactNode(element: unknown): element is IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement> {
	consoleObservableLogger.debug(`>>> Entering isSCMArtifactNode(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMArtifactNode(element=${element})`);
	return ResourceTree.isResourceNode(element) && isSCMArtifactGroupTreeElement(element.context);
}

export function isSCMArtifactTreeElement(element: unknown): element is SCMArtifactTreeElement {
	consoleObservableLogger.debug(`>>> Entering isSCMArtifactTreeElement(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMArtifactTreeElement(element=${element})`);
	return (element as SCMArtifactTreeElement).type === 'artifact';
}

const compareActions = (a: IAction, b: IAction) => {
	consoleObservableLogger.debug(`>>> Entering compareActions(a=${a},b=${b})`);
	if (a instanceof MenuItemAction && b instanceof MenuItemAction) {
	consoleObservableLogger.debug(`<<< Exiting compareActions(a=${a},b=${b})`);
		return a.id === b.id && a.enabled === b.enabled && a.hideActions?.isHidden === b.hideActions?.isHidden;
	}

	return a.id === b.id && a.enabled === b.enabled;
};

export function connectPrimaryMenu(menu: IMenu, callback: (primary: IAction[], secondary: IAction[]) => void, primaryGroup?: string, arg?: unknown): IDisposable {
	let cachedPrimary: IAction[] = [];
	let cachedSecondary: IAction[] = [];

	const updateActions = () => {
		consoleObservableLogger.debug('>>> Entering updateActions()');
		const { primary, secondary } = getActionBarActions(menu.getActions({ arg, shouldForwardArgs: true }), primaryGroup);

		if (equals(cachedPrimary, primary, compareActions) && equals(cachedSecondary, secondary, compareActions)) {
			return;
		}

		cachedPrimary = primary;
		cachedSecondary = secondary;

		callback(primary, secondary);
		consoleObservableLogger.debug('<<< Exiting updateActions()');
	};

	updateActions();

	return menu.onDidChange(updateActions);
}

export function collectContextMenuActions(menu: IMenu, arg?: unknown): IAction[] {
	consoleObservableLogger.debug(`>>> Entering collectContextMenuActions(menu=${menu},arg=${arg})`);
	consoleObservableLogger.debug(`<<< Exiting collectContextMenuActions(menu=${menu},arg=${arg})`);
	return getContextMenuActions(menu.getActions({ arg, shouldForwardArgs: true }), 'inline').secondary;
}

export class StatusBarAction extends Action {
	readonly commandTitle: string | undefined;

	constructor(
		private command: Command,
		private commandService: ICommandService
	) {
		super(`statusbaraction{${command.id}}`, getStatusBarCommandGenericName(command), '', true);
		consoleObservableLogger.debug(`>>> Entering constructor(command=${command},commandService=${commandService})`);

		this.commandTitle = command.title;
		this.tooltip = command.tooltip || '';
		consoleObservableLogger.debug(`constructor(command=${command},commandService=${commandService}): this.tooltip → ${this.tooltip}`);
	}

	override run(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering run()');
		consoleObservableLogger.debug('<<< Exiting run()');
		return this.commandService.executeCommand(this.command.id, ...(this.command.arguments || []));
	}
}

class StatusBarActionViewItem extends ActionViewItem {
	private readonly _commandTitle: string | undefined;

	constructor(action: StatusBarAction, options: IBaseActionViewItemOptions) {
		super(null, action, { ...options, icon: false, label: true });
		consoleObservableLogger.debug(`>>> Entering constructor(action=${action},options=${options})`);
		this._commandTitle = action.commandTitle;
		consoleObservableLogger.debug(`constructor(action=${action},options=${options}): this._commandTitle → ${this._commandTitle}`);
	}

	override render(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
		container.classList.add('scm-status-bar-action');
		super.render(container);
		consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
	}

	protected override updateLabel(): void {
		if (this.options.label && this.label) {
			consoleObservableLogger.debug('>>> Entering updateLabel()');
			// Convert text nodes to span elements to enable
			// text overflow on the left hand side of the label
			const elements = renderLabelWithIcons(this._commandTitle ?? this.action.label)
				.map(element => {
					if (typeof element === 'string') {
						consoleObservableLogger.debug(`updateLabel(): elements → ${elements}`);
						const span = document.createElement('span');
						consoleObservableLogger.debug(`updateLabel(): span → ${span}`);
						span.textContent = element;
						consoleObservableLogger.debug(`updateLabel(): span.textContent → ${span.textContent}`);
						return span;
					}
					return element;
				});

			reset(this.label, ...elements);
			consoleObservableLogger.debug('<<< Exiting updateLabel()');
		}
	}
}

export function getActionViewItemProvider(instaService: IInstantiationService): IActionViewItemProvider {
	return (action, options) => {
	consoleObservableLogger.debug(`>>> Entering getActionViewItemProvider(instaService=${instaService})`);
		if (action instanceof StatusBarAction) {
			consoleObservableLogger.debug(`<<< Exiting getActionViewItemProvider(instaService=${instaService})`);
			return new StatusBarActionViewItem(action, options);
		}

		return createActionViewItem(instaService, action, options);
	};
}

export function getProviderKey(provider: ISCMProvider): string {
	consoleObservableLogger.debug(`>>> Entering getProviderKey(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting getProviderKey(provider=${provider})`);
	return `${provider.providerId}:${provider.label}${provider.rootUri ? `:${provider.rootUri.toString()}` : ''}`;
}

export function getRepositoryResourceCount(provider: ISCMProvider): number {
	consoleObservableLogger.debug(`>>> Entering getRepositoryResourceCount(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting getRepositoryResourceCount(provider=${provider})`);
	return provider.groups.reduce<number>((r, g) => r + g.resources.length, 0);
}

export function getHistoryItemEditorTitle(historyItem: ISCMHistoryItem): string {
	consoleObservableLogger.debug(`>>> Entering getHistoryItemEditorTitle(historyItem=${historyItem})`);
	consoleObservableLogger.debug(`<<< Exiting getHistoryItemEditorTitle(historyItem=${historyItem})`);
	return `${historyItem.displayId ?? historyItem.id} - ${historyItem.subject}`;
}

export function getSCMRepositoryIcon(
	activeRepository: { repository: ISCMRepository; pinned: boolean } | undefined,
	repository: ISCMRepository
): ThemeIcon {
	if (!ThemeIcon.isThemeIcon(repository.provider.iconPath)) {
		return Codicon.repo;
	}

	if (
		activeRepository?.pinned === true &&
		activeRepository?.repository.id === repository.id &&
		repository.provider.iconPath.id === Codicon.repo.id
	) {
		return Codicon.repoPinned;
	}

	return repository.provider.iconPath;
}

export function getStatusBarCommandGenericName(command: Command): string | undefined {
	let genericName: string | undefined = undefined;

	// Get a generic name for the status bar action, derive this from the first
	// command argument which is in the form of "<extension>.<command>/<number>"
	if (typeof command.arguments?.[0] === 'string') {
		consoleObservableLogger.debug(`>>> Entering getStatusBarCommandGenericName(command=${command})`);
		const lastIndex = command.arguments[0].lastIndexOf('/');

		consoleObservableLogger.debug(`getStatusBarCommandGenericName(command=${command}): lastIndex → ${lastIndex}`);
		genericName = lastIndex !== -1
			? command.arguments[0].substring(0, lastIndex)
			: command.arguments[0];

		genericName = genericName
			.replace(/^(?:git\.|remoteHub\.)/, '')
			.trim();

		if (genericName.length === 0) {
			return undefined;
		}

		// Capitalize first letter
		consoleObservableLogger.debug(`<<< Exiting getStatusBarCommandGenericName(command=${command})`);
		genericName = genericName[0].toLocaleUpperCase() + genericName.slice(1);
	}

	return genericName;
}
