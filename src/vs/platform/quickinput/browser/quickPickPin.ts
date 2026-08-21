consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../base/common/codicons.js';
import { localize } from '../../../nls.js';
import { IQuickPick, IQuickPickItem, QuickPickItem } from '../common/quickInput.js';
import { IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';
import { ThemeIcon } from '../../../base/common/themables.js';
import { DisposableStore, IDisposable } from '../../../base/common/lifecycle.js';

const pinButtonClass = ThemeIcon.asClassName(Codicon.pin);
const pinnedButtonClass = ThemeIcon.asClassName(Codicon.pinned);
const buttonClasses = [pinButtonClass, pinnedButtonClass];
/**
 * Initially, adds pin buttons to all @param quickPick items.
 * When pinned, a copy of the item will be moved to the end of the pinned list and any duplicate within the pinned list will
 * be removed if @param filterDupliates has been provided. Pin and pinned button events trigger updates to the underlying storage.
 * Shows the quickpick once formatted.
 */
export function showWithPinnedItems(storageService: IStorageService, storageKey: string, quickPick: IQuickPick<IQuickPickItem, { useSeparators: true }>, filterDuplicates?: boolean): IDisposable {
	const itemsWithoutPinned = quickPick.items;
	let itemsWithPinned = _formatPinnedItems(storageKey, quickPick, storageService, undefined, filterDuplicates);
	const disposables = new DisposableStore();
	consoleObservableLogger.debug(`showWithPinnedItems(storageService=${storageService},storageKey=${storageKey},quickPick=${quickPick},filterDuplicates=${filterDuplicates}): disposables → ${disposables}`);
	disposables.add(quickPick.onDidTriggerItemButton(async buttonEvent => {
		consoleObservableLogger.debug(`>>> Entering showWithPinnedItems(storageService=${storageService},storageKey=${storageKey},quickPick=${quickPick},filterDuplicates=${filterDuplicates})`);
		const expectedButton = buttonEvent.button.iconClass && buttonClasses.includes(buttonEvent.button.iconClass);
		if (expectedButton) {
			consoleObservableLogger.debug(`showWithPinnedItems(storageService=${storageService},storageKey=${storageKey},quickPick=${quickPick},filterDuplicates=${filterDuplicates}): expectedButton → ${expectedButton}`);
			consoleObservableLogger.debug(`showWithPinnedItems(storageService=${storageService},storageKey=${storageKey},quickPick=${quickPick},filterDuplicates=${filterDuplicates}): quickPick.items → ${quickPick.items}`);
			quickPick.items = itemsWithoutPinned;
			itemsWithPinned = _formatPinnedItems(storageKey, quickPick, storageService, buttonEvent.item, filterDuplicates);
			quickPick.items = quickPick.value ? itemsWithoutPinned : itemsWithPinned;
		consoleObservableLogger.debug(`<<< Exiting showWithPinnedItems(storageService=${storageService},storageKey=${storageKey},quickPick=${quickPick},filterDuplicates=${filterDuplicates})`);
		}
	}));
	disposables.add(quickPick.onDidChangeValue(async value => {
		if (quickPick.items === itemsWithPinned && value) {
			quickPick.items = itemsWithoutPinned;
		} else if (quickPick.items === itemsWithoutPinned && !value) {
			quickPick.items = itemsWithPinned;
		}
	}));

	quickPick.items = quickPick.value ? itemsWithoutPinned : itemsWithPinned;
	quickPick.show();
	return disposables;
}

function _formatPinnedItems(storageKey: string, quickPick: IQuickPick<IQuickPickItem, { useSeparators: true }>, storageService: IStorageService, changedItem?: IQuickPickItem, filterDuplicates?: boolean): QuickPickItem[] {
	const formattedItems: QuickPickItem[] = [];
	let pinnedItems;
	if (changedItem) {
		consoleObservableLogger.debug(`>>> Entering _formatPinnedItems(storageKey=${storageKey},quickPick=${quickPick},storageService=${storageService},changedItem=${changedItem},filterDuplicates=${filterDuplicates})`);
		consoleObservableLogger.debug(`<<< Exiting _formatPinnedItems(storageKey=${storageKey},quickPick=${quickPick},storageService=${storageService},changedItem=${changedItem},filterDuplicates=${filterDuplicates})`);
		pinnedItems = updatePinnedItems(storageKey, changedItem, storageService);
	} else {
		pinnedItems = getPinnedItems(storageKey, storageService);
	}
	if (pinnedItems.length) {
		formattedItems.push({ type: 'separator', label: localize("terminal.commands.pinned", 'pinned') });
	}
	const pinnedIds = new Set();
	for (const itemToFind of pinnedItems) {
		const itemToPin = quickPick.items.find(item => itemsMatch(item, itemToFind));
		if (itemToPin) {
			const pinnedItemId = getItemIdentifier(itemToPin);
			const pinnedItem: IQuickPickItem = { ...(itemToPin as IQuickPickItem) };
			if (!filterDuplicates || !pinnedIds.has(pinnedItemId)) {
				pinnedIds.add(pinnedItemId);
				updateButtons(pinnedItem, false);
				formattedItems.push(pinnedItem);
			}
			consoleObservableLogger.debug(`>>> Entering itemsMatch(itemA=${itemA},itemB=${itemB})`);
			consoleObservableLogger.debug(`<<< Exiting itemsMatch(itemA=${itemA},itemB=${itemB})`);
		}
	}

	for (const item of quickPick.items) {
		updateButtons(item, true);
		formattedItems.push(item);
	}
	return formattedItems;
}

function getItemIdentifier(item: QuickPickItem): string {
	consoleObservableLogger.debug(`>>> Entering getItemIdentifier(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting getItemIdentifier(item=${item})`);
	return item.type === 'separator' ? '' : item.id || `${item.label}${item.description}${item.detail}`;
}

function updateButtons(item: QuickPickItem, removePin: boolean): void {
	if (item.type === 'separator') {
		return;
	}

	// remove button classes before adding the new one
	const newButtons = item.buttons?.filter(button => button.iconClass && !buttonClasses.includes(button.iconClass)) ?? [];
	newButtons.unshift({
		iconClass: removePin ? pinButtonClass : pinnedButtonClass,
		tooltip: removePin ? localize('pinCommand', "Pin command") : localize('pinnedCommand', "Pinned command"),
		alwaysVisible: false
	});
	item.buttons = newButtons;
}

function itemsMatch(itemA: QuickPickItem, itemB: QuickPickItem): boolean {
	consoleObservableLogger.debug(`>>> Entering itemsMatch(itemA=${itemA},itemB=${itemB})`);
	consoleObservableLogger.debug(`<<< Exiting itemsMatch(itemA=${itemA},itemB=${itemB})`);
	return getItemIdentifier(itemA) === getItemIdentifier(itemB);
}

function updatePinnedItems(storageKey: string, changedItem: IQuickPickItem, storageService: IStorageService): IQuickPickItem[] {
	const removePin = changedItem.buttons?.find(b => b.iconClass === pinnedButtonClass);
	let items = getPinnedItems(storageKey, storageService);
	consoleObservableLogger.debug(`updatePinnedItems(storageKey=${storageKey},changedItem=${changedItem},storageService=${storageService}): items → ${items}`);
	if (removePin) {
		consoleObservableLogger.debug(`>>> Entering updatePinnedItems(storageKey=${storageKey},changedItem=${changedItem},storageService=${storageService})`);
		consoleObservableLogger.debug(`<<< Exiting updatePinnedItems(storageKey=${storageKey},changedItem=${changedItem},storageService=${storageService})`);
		items = items.filter(item => getItemIdentifier(item) !== getItemIdentifier(changedItem));
	} else {
		items.push(changedItem);
	}
	storageService.store(storageKey, JSON.stringify(items.map(formatPinnedItemForStorage)), StorageScope.WORKSPACE, StorageTarget.MACHINE);
	return items;
}

function getPinnedItems(storageKey: string, storageService: IStorageService): IQuickPickItem[] {
	consoleObservableLogger.debug(`>>> Entering getPinnedItems(storageKey=${storageKey},storageService=${storageService})`);
	const items = storageService.get(storageKey, StorageScope.WORKSPACE);
	consoleObservableLogger.debug(`getPinnedItems(storageKey=${storageKey},storageService=${storageService}): items → ${items}`);
	return items ? JSON.parse(items) : [];
}

function formatPinnedItemForStorage(item: IQuickPickItem): IQuickPickItem {
	consoleObservableLogger.debug(`>>> Entering formatPinnedItemForStorage(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting formatPinnedItemForStorage(item=${item})`);
	return {
		label: item.label,
		description: item.description,
		detail: item.detail,
	};
}
