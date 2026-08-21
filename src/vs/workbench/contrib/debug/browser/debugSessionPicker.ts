/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { matchesFuzzy } from '../../../../base/common/filters.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { IDebugService, IDebugSession, REPL_VIEW_ID } from '../common/debug.js';
import { IQuickInputService, IQuickPickSeparator } from '../../../../platform/quickinput/common/quickInput.js';

import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IPickerDebugItem } from '../common/loadedScriptsPicker.js';
import { IViewsService } from '../../../services/views/common/viewsService.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';


export async function showDebugSessionMenu(accessor: ServicesAccessor, selectAndStartID: string) {
	consoleObservableLogger.debug(`>>> Entering showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID})`);
	const quickInputService = accessor.get(IQuickInputService);
	const debugService = accessor.get(IDebugService);
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): quickInputService → ${quickInputService}`);
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): debugService → ${debugService}`);
	const viewsService = accessor.get(IViewsService);
	const commandService = accessor.get(ICommandService);
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): viewsService → ${viewsService}`);
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): commandService → ${commandService}`);

	const localDisposableStore = new DisposableStore();
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): localDisposableStore → ${localDisposableStore}`);
	const quickPick = quickInputService.createQuickPick<IPickerDebugItem>({ useSeparators: true });
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): quickPick → ${quickPick}`);
	localDisposableStore.add(quickPick);
	quickPick.matchOnLabel = quickPick.matchOnDescription = quickPick.matchOnDetail = quickPick.sortByLabel = false;
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): quickPick.matchOnLabel → ${quickPick.matchOnLabel}`);
	quickPick.placeholder = nls.localize('moveFocusedView.selectView', 'Search debug sessions by name');

	const pickItems = _getPicksAndActiveItem(quickPick.value, selectAndStartID, debugService, viewsService, commandService);
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): pickItems → ${pickItems}`);
	quickPick.items = pickItems.picks;
	quickPick.activeItems = pickItems.activeItems;
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): quickPick.items → ${quickPick.items}`);
	consoleObservableLogger.debug(`showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID}): quickPick.activeItems → ${quickPick.activeItems}`);

	localDisposableStore.add(quickPick.onDidChangeValue(async () => {
		quickPick.items = _getPicksAndActiveItem(quickPick.value, selectAndStartID, debugService, viewsService, commandService).picks;
	}));
	localDisposableStore.add(quickPick.onDidAccept(() => {
		const selectedItem = quickPick.selectedItems[0];
		selectedItem.accept();
		quickPick.hide();
		localDisposableStore.dispose();
	}));
	quickPick.show();
	consoleObservableLogger.debug(`<<< Exiting showDebugSessionMenu(accessor=${accessor},selectAndStartID=${selectAndStartID})`);
}

function _getPicksAndActiveItem(filter: string, selectAndStartID: string, debugService: IDebugService, viewsService: IViewsService, commandService: ICommandService): { picks: Array<IPickerDebugItem | IQuickPickSeparator>; activeItems: Array<IPickerDebugItem> } {
	const debugConsolePicks: Array<IPickerDebugItem | IQuickPickSeparator> = [];
	const headerSessions: IDebugSession[] = [];

	const currSession = debugService.getViewModel().focusedSession;
	consoleObservableLogger.debug(`_getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService}): currSession → ${currSession}`);
	const sessions = debugService.getModel().getSessions(false);
	consoleObservableLogger.debug(`_getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService}): sessions → ${sessions}`);
	const activeItems: Array<IPickerDebugItem> = [];

	sessions.forEach((session) => {
		consoleObservableLogger.debug(`>>> Entering _getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService})`);
		if (session.compact && session.parentSession) {
			headerSessions.push(session.parentSession);
		consoleObservableLogger.debug(`<<< Exiting _getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService})`);
		}
	});

	sessions.forEach((session) => {
		const isHeader = headerSessions.includes(session);
		consoleObservableLogger.debug(`_getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService}): isHeader → ${isHeader}`);
		if (!session.parentSession) {
			debugConsolePicks.push({ type: 'separator', label: isHeader ? session.name : undefined });
		}

		if (!isHeader) {
			const pick = _createPick(session, filter, debugService, viewsService, commandService);
			consoleObservableLogger.debug(`_getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService}): pick → ${pick}`);
			if (pick) {
				debugConsolePicks.push(pick);
				if (session.getId() === currSession?.getId()) {
					activeItems.push(pick);
				}
			}
		}
	});

	if (debugConsolePicks.length) {
		debugConsolePicks.push({ type: 'separator' });
	}

	const createDebugSessionLabel = nls.localize('workbench.action.debug.startDebug', 'Start a New Debug Session');
	debugConsolePicks.push({
		label: `$(plus) ${createDebugSessionLabel}`,
		ariaLabel: createDebugSessionLabel,
		accept: () => commandService.executeCommand(selectAndStartID)
	});

	consoleObservableLogger.debug(`_getPicksAndActiveItem(filter=${filter},selectAndStartID=${selectAndStartID},debugService=${debugService},viewsService=${viewsService},commandService=${commandService}): createDebugSessionLabel → ${createDebugSessionLabel}`);
	return { picks: debugConsolePicks, activeItems };
}


function _getSessionInfo(session: IDebugSession): { label: string; description: string; ariaLabel: string } {
	const label = (!session.configuration.name.length) ? session.name : session.configuration.name;
	consoleObservableLogger.debug(`_getSessionInfo(session=${session}): label → ${label}`);
	const parentName = session.compact ? undefined : session.parentSession?.configuration.name;
	let description = '';
	consoleObservableLogger.debug(`_getSessionInfo(session=${session}): description → ${description}`);
	let ariaLabel = '';
	consoleObservableLogger.debug(`_getSessionInfo(session=${session}): ariaLabel → ${ariaLabel}`);
	if (parentName) {
		consoleObservableLogger.debug(`>>> Entering _getSessionInfo(session=${session})`);
		ariaLabel = nls.localize('workbench.action.debug.spawnFrom', 'Session {0} spawned from {1}', label, parentName);
		consoleObservableLogger.debug(`<<< Exiting _getSessionInfo(session=${session})`);
		description = parentName;
	}

	return { label, description, ariaLabel };
}

function _createPick(session: IDebugSession, filter: string, debugService: IDebugService, viewsService: IViewsService, commandService: ICommandService): IPickerDebugItem | undefined {
	const pickInfo = _getSessionInfo(session);
	consoleObservableLogger.debug(`_createPick(session=${session},filter=${filter},debugService=${debugService},viewsService=${viewsService},commandService=${commandService}): pickInfo → ${pickInfo}`);
	const highlights = matchesFuzzy(filter, pickInfo.label, true);
	if (highlights) {
		consoleObservableLogger.debug(`>>> Entering _createPick(session=${session},filter=${filter},debugService=${debugService},viewsService=${viewsService},commandService=${commandService})`);
		return {
			label: pickInfo.label,
			description: pickInfo.description,
			ariaLabel: pickInfo.ariaLabel,
			highlights: { label: highlights },
			accept: () => {
				debugService.focusStackFrame(undefined, undefined, session, { explicit: true });
				if (!viewsService.isViewVisible(REPL_VIEW_ID)) {
					viewsService.openView(REPL_VIEW_ID, true);
				}
			}
		};
	}
	return undefined;
}


