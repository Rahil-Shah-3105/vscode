consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { URI } from '../../../../base/common/uri.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { ServicesAccessor } from '../../../../editor/browser/editorExtensions.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IFileDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { IQuickInputService, IQuickPickItem, IQuickPickSeparator } from '../../../../platform/quickinput/common/quickInput.js';
import { IsSessionsWindowContext } from '../../../../workbench/common/contextkeys.js';
import { CHAT_CATEGORY } from '../../../../workbench/contrib/chat/browser/actions/chatActions.js';
import { ISessionsRecentWorkspacesService } from '../../../services/sessions/browser/sessionsRecentWorkspacesService.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';

export interface IFolderQuickPickItem extends IQuickPickItem {
	readonly folderUri?: URI;
	/** The provider that previously resolved this folder, so re-picking it keeps the same provider association. */
	readonly providerId?: string;
	readonly browse?: boolean;
}

/** Builds the flat folder quick pick list: own recents, then VS Code recents (deduplicated), then Browse. */
export function buildFolderQuickPickItems(
	recentWorkspacesService: ISessionsRecentWorkspacesService,
	labelService: ILabelService,
): (IFolderQuickPickItem | IQuickPickSeparator)[] {
	const recents = recentWorkspacesService.getRecentWorkspaces();

	const items: (IFolderQuickPickItem | IQuickPickSeparator)[] = [];
	if (recents.length > 0) {
		items.push({ type: 'separator', label: localize('sessions.newSession.pickFolderQuickPick.recent', "Recent") });
		for (const { workspace, providerId } of recents) {
			const folderUri = workspace.folders[0]?.root;
			if (!folderUri) {
				continue;
			}
			items.push({
				folderUri,
				providerId,
				label: `$(${workspace.icon.id}) ${workspace.label}`,
				description: labelService.getUriLabel(folderUri, { relative: false }),
			});
		}
		items.push({ type: 'separator', label: '' });
	}

	items.push({
		label: `$(${Codicon.folderOpened.id}) ${localize('sessions.newSession.pickFolderQuickPick.browse', "Browse...")}`,
		browse: true,
	});

	return items;
}

/** Alternative entry point to the new-session workspace picker via {@link IQuickInputService.pick}. */
class NewSessionPickFolderQuickPickAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.action.sessions.newSession.pickFolderQuickPick',
			title: localize2('sessions.newSession.pickFolderQuickPick.label', "New Session in Folder..."),
			category: CHAT_CATEGORY,
			f1: true,
			keybinding: {
				// Wins over the desktop Open File/Folder actions' Cmd+O when both match.
				weight: KeybindingWeight.SessionsContrib,
				when: IsSessionsWindowContext,
				primary: KeyMod.CtrlCmd | KeyCode.KeyO,
			},
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): quickInputService → ${quickInputService}`);
		const sessionsService = accessor.get(ISessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): sessionsService → ${sessionsService}`);
		const recentWorkspacesService = accessor.get(ISessionsRecentWorkspacesService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): recentWorkspacesService → ${recentWorkspacesService}`);
		const labelService = accessor.get(ILabelService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): labelService → ${labelService}`);
		const fileDialogService = accessor.get(IFileDialogService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): fileDialogService → ${fileDialogService}`);

		const items = buildFolderQuickPickItems(recentWorkspacesService, labelService);

		const picked = await quickInputService.pick(items, {
			placeHolder: localize('sessions.newSession.pickFolderQuickPick.placeholder', "Select a folder to start a new session in"),
			matchOnDescription: true,
		});
		if (!picked) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return;
		}

		let folderUri = picked.folderUri;
		consoleObservableLogger.debug(`run(accessor=${accessor}): folderUri → ${folderUri}`);
		let providerId = picked.providerId;
		consoleObservableLogger.debug(`run(accessor=${accessor}): providerId → ${providerId}`);
		if (picked.browse) {
			const result = await fileDialogService.showOpenDialog({
				canSelectFolders: true,
				canSelectFiles: false,
				canSelectMany: false,
			});
			folderUri = result?.[0];
			consoleObservableLogger.debug(`run(accessor=${accessor}): result → ${result}`);
			providerId = undefined;
		}
		if (!folderUri) {
			return;
		}

		await sessionsService.openNewSession({ folderUri, providerId });
	}
}

registerAction2(NewSessionPickFolderQuickPickAction);
