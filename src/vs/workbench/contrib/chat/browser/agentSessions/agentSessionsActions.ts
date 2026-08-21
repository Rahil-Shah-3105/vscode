consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../../nls.js';
import { AgentSessionSection, IAgentSession, IAgentSessionSection, IMarshalledAgentSessionContext, isAgentHostAgentSessionItem, isAgentSessionSection, isLocalAgentSessionItem, isMarshalledAgentSessionContext } from './agentSessionsModel.js';
import { Action2, MenuId, MenuRegistry } from '../../../../../platform/actions/common/actions.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { AGENT_SESSION_DELETE_ACTION_ID, AGENT_SESSION_RENAME_ACTION_ID, AgentSessionProviders, AgentSessionsViewerOrientation, IAgentSessionsControl } from './agentSessions.js';
import { IChatService } from '../../common/chatService/chatService.js';
import { IChatSessionsService } from '../../common/chatSessionsService.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { ChatContextKeyExprs, ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { LocalChatSessionUri } from '../../common/model/chatUri.js';
import { IChatEditorOptions } from '../widgetHosts/editor/chatEditor.js';
import { ChatViewId, IChatWidgetService } from '../chat.js';
import { ACTIVE_GROUP, AUX_WINDOW_GROUP, PreferredGroup, SIDE_GROUP } from '../../../../services/editor/common/editorService.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../../common/views.js';
import { IWorkbenchLayoutService, Position } from '../../../../services/layout/browser/layoutService.js';
import { IAgentSessionsService } from './agentSessionsService.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { showClearEditingSessionConfirmation } from '../widgetHosts/editor/chatEditorInput.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ChatConfiguration } from '../../common/constants.js';
import { ACTION_ID_NEW_CHAT } from '../actions/chatActions.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { ChatViewPane } from '../widgetHosts/viewPane/chatViewPane.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IsSessionsWindowContext } from '../../../../common/contextkeys.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { coalesce } from '../../../../../base/common/arrays.js';
import { toErrorMessage } from '../../../../../base/common/errorMessage.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IPaneCompositePartService } from '../../../../services/panecomposite/browser/panecomposite.js';
import { ChatSessionArchiveActionWording, getChatSessionArchiveActionPresentation } from '../../../../../platform/chat/common/sessionArchiveActions.js';

const AGENT_SESSIONS_CATEGORY = localize2('chatSessions', "Chat Agent Sessions");

//#region Chat View

export class ToggleShowAgentSessionsAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.action.chat.toggleShowAgentSessions',
			title: localize2('chat.showSessions', "Show Sessions"),
			toggled: ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewSessionsEnabled}`, true),
			menu: {
				id: MenuId.ChatWelcomeContext,
				group: '0_sessions',
				order: 2,
				when: ChatContextKeys.inChatEditor.negate()
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
		const configurationService = accessor.get(IConfigurationService);
		const currentValue = configurationService.getValue<boolean>(ChatConfiguration.ChatViewSessionsEnabled);
		consoleObservableLogger.debug(`run(accessor=${accessor}): currentValue → ${currentValue}`);
		await configurationService.updateValue(ChatConfiguration.ChatViewSessionsEnabled, !currentValue);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
	}
}

const agentSessionsOrientationSubmenu = new MenuId('chatAgentSessionsOrientationSubmenu');
MenuRegistry.appendMenuItem(MenuId.ChatWelcomeContext, {
	submenu: agentSessionsOrientationSubmenu,
	title: localize2('chat.sessionsOrientation', "Sessions Orientation"),
	group: '0_sessions',
	order: 1,
	when: ChatContextKeys.inChatEditor.negate()
});

export class SetAgentSessionsOrientationStackedAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.action.chat.setAgentSessionsOrientationStacked',
			title: localize2('chat.sessionsOrientation.stacked', "Stacked"),
			toggled: ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewSessionsOrientation}`, 'stacked'),
			precondition: ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewSessionsEnabled}`, true),
			menu: {
				id: agentSessionsOrientationSubmenu,
				group: 'navigation',
				order: 2
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const commandService = accessor.get(ICommandService);

		await commandService.executeCommand(HideAgentSessionsSidebar.ID);
	}
}

export class SetAgentSessionsOrientationSideBySideAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.action.chat.setAgentSessionsOrientationSideBySide',
			title: localize2('chat.sessionsOrientation.sideBySide', "Side by Side"),
			toggled: ContextKeyExpr.notEquals(`config.${ChatConfiguration.ChatViewSessionsOrientation}`, 'stacked'),
			precondition: ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewSessionsEnabled}`, true),
			menu: {
				id: agentSessionsOrientationSubmenu,
				group: 'navigation',
				order: 1
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const commandService = accessor.get(ICommandService);

		await commandService.executeCommand(ShowAgentSessionsSidebar.ID);
	}
}

abstract class BaseArchiveAllAgentSessionsAction extends Action2 {

	constructor(private readonly wording: ChatSessionArchiveActionWording) {
		consoleObservableLogger.debug(`>>> Entering constructor(ChatSessionArchiveActionWording=${ChatSessionArchiveActionWording})`);
		const action = getChatSessionArchiveActionPresentation(wording).archiveAll;
		super({
			id: 'workbench.action.chat.archiveAllAgentSessions',
			title: action.title,
			icon: action.icon,
			precondition: ChatContextKeys.enabled,
			category: AGENT_SESSIONS_CATEGORY,
			f1: true,
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(ChatSessionArchiveActionWording=${ChatSessionArchiveActionWording})`);
	}
	async run(accessor: ServicesAccessor) {
		const agentSessionsService = accessor.get(IAgentSessionsService);
		const dialogService = accessor.get(IDialogService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): agentSessionsService → ${agentSessionsService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor}): dialogService → ${dialogService}`);

		const sessionsToArchive = agentSessionsService.model.sessions.filter(session => !session.isArchived());
		consoleObservableLogger.debug(`run(accessor=${accessor}): sessionsToArchive → ${sessionsToArchive}`);
		if (sessionsToArchive.length === 0) {
			return;
		}

		const confirmed = await dialogService.confirm({
			message: this.wording === ChatSessionArchiveActionWording.MarkAsDone
				? sessionsToArchive.length === 1
					? localize('markAllSessionsDone.confirmSingle', "Are you sure you want to mark 1 agent session as done?")
					: localize('markAllSessionsDone.confirm', "Are you sure you want to mark {0} agent sessions as done?", sessionsToArchive.length)
				: sessionsToArchive.length === 1
					? localize('archiveAllSessions.confirmSingle', "Are you sure you want to archive 1 agent session?")
					: localize('archiveAllSessions.confirm', "Are you sure you want to archive {0} agent sessions?", sessionsToArchive.length),
			detail: this.wording === ChatSessionArchiveActionWording.MarkAsDone
				? localize('markAllSessionsDone.detail', "You can restore sessions later if needed from the sessions view.")
				: localize('archiveAllSessions.detail', "You can unarchive sessions later if needed from the sessions view."),
			primaryButton: getChatSessionArchiveActionPresentation(this.wording).archiveAll.title.value
		});

		if (!confirmed.confirmed) {
			consoleObservableLogger.debug(`run(accessor=${accessor}): confirmed → ${confirmed}`);
			return;
		}

		for (const session of sessionsToArchive) {
			session.setArchived(true);
		}
	}
}

export class ArchiveAllAgentSessionsAction extends BaseArchiveAllAgentSessionsAction {
	constructor() {
		super(ChatSessionArchiveActionWording.Archive);
	}
}

export class MarkAllAgentSessionsDoneAction extends BaseArchiveAllAgentSessionsAction {
	constructor() {
		super(ChatSessionArchiveActionWording.MarkAsDone);
	}
}

export class MarkAllAgentSessionsReadAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.action.chat.markAllAgentSessionsRead',
			title: localize2('markAllRead.label', "Mark All as Read"),
			precondition: ChatContextKeys.enabled,
			category: AGENT_SESSIONS_CATEGORY,
			f1: true,
			menu: {
				id: MenuId.AgentSessionsContext,
				group: '0_read',
				order: 2,
				when: ChatContextKeys.isArchivedAgentSession.negate() // no read state for archived sessions
			}
		});
	}
	async run(accessor: ServicesAccessor) {
		const agentSessionsService = accessor.get(IAgentSessionsService);

		const sessionsToMarkRead = agentSessionsService.model.sessions.filter(session => !session.isArchived() && !session.isRead());
		consoleObservableLogger.debug(`run(accessor=${accessor}): sessionsToMarkRead → ${sessionsToMarkRead}`);
		if (sessionsToMarkRead.length === 0) {
			return;
		}

		for (const session of sessionsToMarkRead) {
			session.setRead(true);
		}
	}
}

const ConfirmArchiveStorageKey = 'chat.sessions.confirmArchive';

abstract class BaseArchiveAgentSessionSectionAction extends Action2 {

	constructor(private readonly wording: ChatSessionArchiveActionWording) {
		const action = getChatSessionArchiveActionPresentation(wording).archiveAll;
		super({
			id: 'agentSessionSection.archive',
			title: action.title,
			icon: action.icon,
			menu: [{
				id: MenuId.AgentSessionSectionToolbar,
				group: 'navigation',
				order: 1,
				when: ChatContextKeys.agentSessionSection.notEqualsTo(AgentSessionSection.Archived),
			}, {
				id: MenuId.AgentSessionSectionContext,
				group: '1_edit',
				order: 2,
				when: ChatContextKeys.agentSessionSection.notEqualsTo(AgentSessionSection.Archived),
			}]
		});
	}

	async run(accessor: ServicesAccessor, context?: IAgentSessionSection): Promise<void> {
		if (!context || !isAgentSessionSection(context)) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},context=${context})`);
			return;
		}

		const dialogService = accessor.get(IDialogService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): dialogService → ${dialogService}`);
		const storageService = accessor.get(IStorageService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): storageService → ${storageService}`);

		const skipConfirmation = storageService.getBoolean(ConfirmArchiveStorageKey, StorageScope.PROFILE, false);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): skipConfirmation → ${skipConfirmation}`);
		if (!skipConfirmation) {
			const confirmed = await dialogService.confirm({
				message: this.wording === ChatSessionArchiveActionWording.MarkAsDone
					? context.sessions.length === 1
						? localize('markSectionSessionsDone.confirmSingle', "Are you sure you want to mark 1 agent session from '{0}' as done?", context.label)
						: localize('markSectionSessionsDone.confirm', "Are you sure you want to mark {0} agent sessions from '{1}' as done?", context.sessions.length, context.label)
					: context.sessions.length === 1
						? localize('archiveSectionSessions.confirmSingle', "Are you sure you want to archive 1 agent session from '{0}'?", context.label)
						: localize('archiveSectionSessions.confirm', "Are you sure you want to archive {0} agent sessions from '{1}'?", context.sessions.length, context.label),
				detail: this.wording === ChatSessionArchiveActionWording.MarkAsDone
					? localize('markSectionSessionsDone.detail', "You can restore sessions later if needed from the sessions view.")
					: localize('archiveSectionSessions.detail', "You can unarchive sessions later if needed from the sessions view."),
				primaryButton: getChatSessionArchiveActionPresentation(this.wording).archiveAll.title.value,
				checkbox: {
					label: localize('doNotAskAgain', "Do not ask me again")
				}
			});

			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): confirmed → ${confirmed}`);
			if (!confirmed.confirmed) {
				return;
			}

			if (confirmed.checkboxChecked) {
				storageService.store(ConfirmArchiveStorageKey, true, StorageScope.PROFILE, StorageTarget.USER);
			}
		}

		for (const session of context.sessions) {
			session.setArchived(true);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},context=${context})`);
		}
	}
}

export class ArchiveAgentSessionSectionAction extends BaseArchiveAgentSessionSectionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.Archive);
	}
}

export class MarkAgentSessionSectionDoneAction extends BaseArchiveAgentSessionSectionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.MarkAsDone);
	}
}

abstract class BaseUnarchiveAgentSessionSectionAction extends Action2 {

	constructor(private readonly wording: ChatSessionArchiveActionWording) {
		const action = getChatSessionArchiveActionPresentation(wording).unarchiveAll;
		super({
			id: 'agentSessionSection.unarchive',
			title: action.title,
			icon: action.icon,
			menu: [{
				id: MenuId.AgentSessionSectionToolbar,
				group: 'navigation',
				order: 1,
				when: ChatContextKeys.agentSessionSection.isEqualTo(AgentSessionSection.Archived),
			}, {
				id: MenuId.AgentSessionSectionContext,
				group: '1_edit',
				order: 2,
				when: ChatContextKeys.agentSessionSection.isEqualTo(AgentSessionSection.Archived),
			}]
		});
	}

	async run(accessor: ServicesAccessor, context?: IAgentSessionSection): Promise<void> {
		if (!context || !isAgentSessionSection(context)) {
			return;
		}

		const dialogService = accessor.get(IDialogService);
		const storageService = accessor.get(IStorageService);

		if (context.sessions.length > 1) {
			const skipConfirmation = storageService.getBoolean(ConfirmArchiveStorageKey, StorageScope.PROFILE, false);
			if (!skipConfirmation) {
				const confirmed = await dialogService.confirm({
					message: this.wording === ChatSessionArchiveActionWording.MarkAsDone
						? localize('restoreSectionSessions.confirm', "Are you sure you want to restore {0} agent sessions?", context.sessions.length)
						: localize('unarchiveSectionSessions.confirm', "Are you sure you want to unarchive {0} agent sessions?", context.sessions.length),
					primaryButton: getChatSessionArchiveActionPresentation(this.wording).unarchiveAll.title.value,
					checkbox: {
						label: localize('doNotAskAgain', "Do not ask me again")
					}
				});

				if (!confirmed.confirmed) {
					return;
				}

				if (confirmed.checkboxChecked) {
					storageService.store(ConfirmArchiveStorageKey, true, StorageScope.PROFILE, StorageTarget.USER);
				}
			}
		}

		for (const session of context.sessions) {
			session.setArchived(false);
		}
	}
}

export class UnarchiveAgentSessionSectionAction extends BaseUnarchiveAgentSessionSectionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.Archive);
	}
}

export class RestoreAgentSessionSectionAction extends BaseUnarchiveAgentSessionSectionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.MarkAsDone);
	}
}

export class MarkAgentSessionSectionReadAction extends Action2 {

	constructor() {
		super({
			id: 'agentSessionSection.markRead',
			title: localize2('markSectionRead', "Mark All as Read"),
			menu: [{
				id: MenuId.AgentSessionSectionContext,
				group: '1_edit',
				order: 1,
				when: ChatContextKeys.agentSessionSection.notEqualsTo(AgentSessionSection.Archived),
			}]
		});
	}

	async run(accessor: ServicesAccessor, context?: IAgentSessionSection): Promise<void> {
		if (!context || !isAgentSessionSection(context)) {
			return;
		}

		for (const session of context.sessions) {
			session.setRead(true);
		}
	}
}

export class CollapseAllAgentSessionSectionsAction extends Action2 {

	constructor() {
		super({
			id: 'agentSessionSection.collapseAll',
			title: localize2('collapseAll', "Collapse All"),
			menu: [{
				id: MenuId.AgentSessionSectionContext,
				group: '2_collapse',
				order: 1,
			}]
		});
	}

	async run(accessor: ServicesAccessor, _section: unknown, control?: IAgentSessionsControl): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},_section=${_section},control=${control})`);
		control?.collapseAllSections();
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},_section=${_section},control=${control})`);
	}
}

//#endregion

//#region Session Actions

abstract class BaseAgentSessionAction extends Action2 {

	async run(accessor: ServicesAccessor, context?: IAgentSession | IMarshalledAgentSessionContext): Promise<void> {
		const agentSessionsService = accessor.get(IAgentSessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): agentSessionsService → ${agentSessionsService}`);
		const viewsService = accessor.get(IViewsService);

		let sessions: IAgentSession[] = [];
		if (isMarshalledAgentSessionContext(context)) {
			sessions = coalesce((context.sessions ?? [context.session]).map(session => agentSessionsService.getSession(session.resource)));
		} else if (context) {
			sessions = [context];
		}

		if (sessions.length === 0) {
			const chatView = viewsService.getActiveViewWithId<ChatViewPane>(ChatViewId);
			const focused = chatView?.getFocusedSessions().at(0);
			if (focused) {
				sessions = [focused];
				consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): sessions → ${sessions}`);
			}
		}

		if (sessions.length > 0) {
			await this.runWithSessions(sessions, accessor);
		}
	}

	abstract runWithSessions(sessions: IAgentSession[], accessor: ServicesAccessor): Promise<void> | void;
}

export class MarkAgentSessionUnreadAction extends BaseAgentSessionAction {

	constructor() {
		super({
			id: 'agentSession.markUnread',
			title: localize2('markUnread', "Mark as Unread"),
			menu: {
				id: MenuId.AgentSessionsContext,
				group: '0_read',
				order: 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.isReadAgentSession,
					ChatContextKeys.isArchivedAgentSession.negate() // no read state for archived sessions
				),
			}
		});
	}

	runWithSessions(sessions: IAgentSession[]): void {
		for (const session of sessions) {
			consoleObservableLogger.debug(`>>> Entering runWithSessions(sessions=${sessions})`);
			session.setRead(false);
			consoleObservableLogger.debug(`<<< Exiting runWithSessions(sessions=${sessions})`);
		}
	}
}

export class MarkAgentSessionReadAction extends BaseAgentSessionAction {

	constructor() {
		super({
			id: 'agentSession.markRead',
			title: localize2('markRead', "Mark as Read"),
			menu: {
				id: MenuId.AgentSessionsContext,
				group: '0_read',
				order: 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.isReadAgentSession.negate(),
					ChatContextKeys.isArchivedAgentSession.negate() // no read state for archived sessions
				),
			}
		});
	}

	runWithSessions(sessions: IAgentSession[]): void {
		for (const session of sessions) {
			session.setRead(true);
		}
	}
}

abstract class BaseArchiveAgentSessionAction extends BaseAgentSessionAction {

	constructor(private readonly wording: ChatSessionArchiveActionWording) {
		const action = getChatSessionArchiveActionPresentation(wording).archive;
		super({
			id: 'agentSession.archive',
			title: action.title,
			icon: action.icon,
			keybinding: {
				primary: KeyCode.Delete,
				mac: { primary: KeyMod.CtrlCmd | KeyCode.Backspace },
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.agentSessionsViewerFocused,
					ChatContextKeys.isArchivedAgentSession.negate()
				)
			},
			menu: [{
				id: MenuId.AgentSessionItemToolbar,
				group: 'navigation',
				order: 1,
				when: ChatContextKeys.isArchivedAgentSession.negate(),
			}, {
				id: MenuId.AgentSessionsContext,
				group: '1_edit',
				order: 2,
				when: ChatContextKeys.isArchivedAgentSession.negate()
			}]
		});
	}

	async runWithSessions(sessions: IAgentSession[], accessor: ServicesAccessor): Promise<void> {
		const chatService = accessor.get(IChatService);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): chatService → ${chatService}`);
		const dialogService = accessor.get(IDialogService);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): dialogService → ${dialogService}`);

		// Archive all sessions
		for (const session of sessions) {
			consoleObservableLogger.debug(`>>> Entering runWithSessions(sessions=${sessions},accessor=${accessor})`);
			const chatModel = chatService.getSession(session.resource);
			if (chatModel && !await showClearEditingSessionConfirmation(chatModel, dialogService, {
				isArchiveAction: true,
				titleOverride: this.wording === ChatSessionArchiveActionWording.MarkAsDone
					? localize('markSessionDone', "Mark chat as done with pending edits?")
					: localize('archiveSession', "Archive chat with pending edits?"),
				messageOverride: localize('archiveSessionDescription', "You have pending changes in this chat session.")
			})) {
				consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): chatModel → ${chatModel}`);
				return;
			}

			session.setArchived(true);
			consoleObservableLogger.debug(`<<< Exiting runWithSessions(sessions=${sessions},accessor=${accessor})`);
		}
	}
}

export class ArchiveAgentSessionAction extends BaseArchiveAgentSessionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.Archive);
	}
}

export class MarkAgentSessionDoneAction extends BaseArchiveAgentSessionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.MarkAsDone);
		consoleObservableLogger.debug(`>>> Entering constructor(wording=${wording})`);
	}
}

abstract class BaseUnarchiveAgentSessionAction extends BaseAgentSessionAction {

	constructor(wording: ChatSessionArchiveActionWording) {
		const action = getChatSessionArchiveActionPresentation(wording).unarchive;
		super({
			id: 'agentSession.unarchive',
			title: action.title,
			icon: action.icon,
			keybinding: {
				primary: KeyMod.Shift | KeyCode.Delete,
				mac: {
					primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Backspace,
				},
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.agentSessionsViewerFocused,
					ChatContextKeys.isArchivedAgentSession
				)
			},
			menu: [{
				id: MenuId.AgentSessionItemToolbar,
				group: 'navigation',
				order: 1,
				when: ChatContextKeys.isArchivedAgentSession,
			}, {
				id: MenuId.AgentSessionsContext,
				group: '1_edit',
				order: 2,
				when: ChatContextKeys.isArchivedAgentSession,
			}]
		});
		consoleObservableLogger.debug(`<<< Exiting constructor(wording=${wording})`);
	}

	runWithSessions(sessions: IAgentSession[]): void {
		for (const session of sessions) {
			session.setArchived(false);
		}
	}
}

export class UnarchiveAgentSessionAction extends BaseUnarchiveAgentSessionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.Archive);
	}
}

export class RestoreAgentSessionAction extends BaseUnarchiveAgentSessionAction {
	constructor() {
		super(ChatSessionArchiveActionWording.MarkAsDone);
	}
}

export function getAgentSessionArchiveActionConstructors(wording: ChatSessionArchiveActionWording): readonly { new(): Action2 }[] {
	consoleObservableLogger.debug(`>>> Entering getAgentSessionArchiveActionConstructors(wording=${wording})`);
	consoleObservableLogger.debug(`<<< Exiting getAgentSessionArchiveActionConstructors(wording=${wording})`);
	return wording === ChatSessionArchiveActionWording.MarkAsDone
		? [
			MarkAllAgentSessionsDoneAction,
			MarkAgentSessionSectionDoneAction,
			RestoreAgentSessionSectionAction,
			MarkAgentSessionDoneAction,
			RestoreAgentSessionAction,
		]
		: [
			ArchiveAllAgentSessionsAction,
			ArchiveAgentSessionSectionAction,
			UnarchiveAgentSessionSectionAction,
			ArchiveAgentSessionAction,
			UnarchiveAgentSessionAction,
		];
}

export class PinAgentSessionAction extends BaseAgentSessionAction {

	constructor() {
		super({
			id: 'agentSession.pin',
			title: localize2('pin', "Pin"),
			icon: Codicon.pin,
			menu: [{
				id: MenuId.AgentSessionItemToolbar,
				group: 'navigation',
				order: 2,
				when: ContextKeyExpr.and(
					ChatContextKeys.isPinnedAgentSession.negate(),
					ChatContextKeys.isArchivedAgentSession.negate()
				),
			}, {
				id: MenuId.AgentSessionsContext,
				group: '0_pin',
				order: 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.isPinnedAgentSession.negate(),
					ChatContextKeys.isArchivedAgentSession.negate()
				),
			}]
		});
	}

	runWithSessions(sessions: IAgentSession[]): void {
		for (const session of sessions) {
			session.setPinned(true);
		}
	}
}

export class UnpinAgentSessionAction extends BaseAgentSessionAction {

	constructor() {
		super({
			id: 'agentSession.unpin',
			title: localize2('unpin', "Unpin"),
			icon: Codicon.pinned,
			menu: [{
				id: MenuId.AgentSessionItemToolbar,
				group: 'navigation',
				order: 2,
				when: ContextKeyExpr.and(
					ChatContextKeys.isPinnedAgentSession,
					ChatContextKeys.isArchivedAgentSession.negate()
				),
			}, {
				id: MenuId.AgentSessionsContext,
				group: '0_pin',
				order: 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.isPinnedAgentSession,
					ChatContextKeys.isArchivedAgentSession.negate()
				),
			}]
		});
	}

	runWithSessions(sessions: IAgentSession[]): void {
		for (const session of sessions) {
			session.setPinned(false);
		}
	}
}

/**
 * Matches every session type that supports renaming: local sessions and all
 * agent-host session types (`agent-host-*` and `remote-*`), mirroring the
 * generic `isAgentHostTarget` check used by the rename action body.
 */
const renameSupportedSessionTypes = ContextKeyExpr.or(
	ChatContextKeys.agentSessionType.isEqualTo(AgentSessionProviders.Local),
	ChatContextKeyExprs.isAgentHostSessionItem,
);

export class RenameAgentSessionAction extends BaseAgentSessionAction {

	constructor() {
		super({
			id: AGENT_SESSION_RENAME_ACTION_ID,
			title: localize2('rename', "Rename..."),
			precondition: ChatContextKeys.hasMultipleAgentSessionsSelected.negate(),
			keybinding: {
				primary: KeyCode.F2,
				mac: {
					primary: KeyCode.Enter
				},
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.agentSessionsViewerFocused,
					renameSupportedSessionTypes
				),
			},
			menu: {
				id: MenuId.AgentSessionsContext,
				group: '1_edit',
				order: 3,
				when: renameSupportedSessionTypes
			}
		});
	}

	async runWithSessions(sessions: IAgentSession[], accessor: ServicesAccessor): Promise<void> {
		const session = sessions.at(0);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): session → ${session}`);
		if (!session) {
			return;
		}

		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): quickInputService → ${quickInputService}`);
		const chatService = accessor.get(IChatService);
		const chatSessionsService = accessor.get(IChatSessionsService);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): chatSessionsService → ${chatSessionsService}`);

		const title = await quickInputService.input({ prompt: localize('newChatTitle', "New agent session title"), value: session.label });
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): title → ${title}`);
		if (title) {
			if (isAgentHostAgentSessionItem(session)) {
				await chatSessionsService.renameChatSession(session.resource, title, CancellationToken.None);
			} else {
				chatService.setChatSessionTitle(session.resource, title);
			}
		}
		consoleObservableLogger.error(`Exception in runWithSessions(sessions=${sessions},accessor=${accessor}): ${(err as Error).message}`, err);
	}
}

export class DeleteAgentSessionAction extends BaseAgentSessionAction {

	constructor() {
		super({
			id: AGENT_SESSION_DELETE_ACTION_ID,
			title: localize2('delete', "Delete..."),
			menu: {
				id: MenuId.AgentSessionsContext,
				group: '1_edit',
				order: 4,
				when: ContextKeyExpr.or(
					ChatContextKeys.agentSessionType.isEqualTo(AgentSessionProviders.Local),
					ChatContextKeyExprs.isAgentHostSessionItem,
				)
			}
		});
	}

	async runWithSessions(sessions: IAgentSession[], accessor: ServicesAccessor): Promise<void> {
		if (sessions.length === 0) {
			return;
		}

		const chatService = accessor.get(IChatService);
		const chatSessionsService = accessor.get(IChatSessionsService);
		const dialogService = accessor.get(IDialogService);
		const widgetService = accessor.get(IChatWidgetService);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): widgetService → ${widgetService}`);
		const commandService = accessor.get(ICommandService);

		const confirmed = await dialogService.confirm({
			message: sessions.length === 1
				? localize('deleteSession.confirm', "Are you sure you want to delete this chat session?")
				: localize('deleteSessions.confirm', "Are you sure you want to delete {0} chat sessions?", sessions.length),
			detail: localize('deleteSession.detail', "This action cannot be undone."),
			primaryButton: localize('deleteSession.delete', "Delete")
		});

		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): commandService → ${commandService}`);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): confirmed → ${confirmed}`);
		if (!confirmed.confirmed) {
			return;
		}

		const deletedSessionIds: string[] = [];

		for (const session of sessions) {
			if (isLocalAgentSessionItem(session)) {
				// Clear chat widget before deletion: local sessions are stored in-process and removal cannot fail.
				await widgetService.getWidgetBySessionResource(session.resource)?.clear();

				// Remove from storage
				await chatService.removeHistoryEntry(session.resource);

				// Track session ID for cloud cleanup
				const sessionId = LocalChatSessionUri.parseLocalSessionId(session.resource);
				if (sessionId) {
					deletedSessionIds.push(sessionId);
				}
			} else if (isAgentHostAgentSessionItem(session)) {
				// Delegate to the agent host session controller, which disposes the backend session and removes
				// the item from the sidebar. Only clear the chat widget after a successful delete so that a
				// failure (and the resulting error dialog) leaves the user on the still-existing session.
				try {
					await chatSessionsService.deleteChatSessionItem(session.resource, CancellationToken.None);
					await widgetService.getWidgetBySessionResource(session.resource)?.clear();
				} catch (err) {
					consoleObservableLogger.error(`Exception in runWithSessions(sessions=${sessions},accessor=${accessor}): ${(err as Error).message}`, err);
					dialogService.error(localize('deleteSession.error', "Failed to delete chat session: {0}", toErrorMessage(err)));
				}
			}
		}

		// Notify extensions to clean up cloud data (best effort)
		if (deletedSessionIds.length > 0) {
			commandService.executeCommand('github.copilot.sessionSync.deleteSessionFromCloud', deletedSessionIds).catch(() => { /* best effort */ });
		}
	}
}

export class DeleteAllLocalSessionsAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.action.chat.clearHistory',
			title: localize2('agentSessions.deleteAll', "Delete All Local Workspace Chat Sessions"),
			precondition: ChatContextKeys.enabled,
			category: AGENT_SESSIONS_CATEGORY,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, ...args: unknown[]) {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
		const chatService = accessor.get(IChatService);
		const widgetService = accessor.get(IChatWidgetService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatService → ${chatService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): widgetService → ${widgetService}`);
		const dialogService = accessor.get(IDialogService);
		const agentSessionsService = accessor.get(IAgentSessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): dialogService → ${dialogService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): agentSessionsService → ${agentSessionsService}`);

		const localSessionsCount = agentSessionsService.model.sessions.filter(session => isLocalAgentSessionItem(session)).length;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): localSessionsCount → ${localSessionsCount}`);
		if (localSessionsCount === 0) {
			return;
		}

		const confirmed = await dialogService.confirm({
			message: localSessionsCount === 1
				? localize('deleteAllChats.confirmSingle', "Are you sure you want to delete 1 local workspace chat session?")
				: localize('deleteAllChats.confirm', "Are you sure you want to delete {0} local workspace chat sessions?", localSessionsCount),
			detail: localize('deleteAllChats.detail', "This action cannot be undone."),
			primaryButton: localize('deleteAllChats.button', "Delete All")
		});

		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): confirmed → ${confirmed}`);
		if (!confirmed.confirmed) {
			return;
		}

		// Clear all chat widgets
		await Promise.all(widgetService.getAllWidgets().map(widget => widget.clear()));

		// Remove from storage
		await chatService.clearAllHistoryEntries();
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
		const startTime: number = Date.now();
	}
}

abstract class BaseOpenAgentSessionAction extends BaseAgentSessionAction {

	async runWithSessions(sessions: IAgentSession[], accessor: ServicesAccessor): Promise<void> {
		const chatWidgetService = accessor.get(IChatWidgetService);
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): chatWidgetService → ${chatWidgetService}`);

		const targetGroup = this.getTargetGroup();
		consoleObservableLogger.debug(`runWithSessions(sessions=${sessions},accessor=${accessor}): targetGroup → ${targetGroup}`);
		for (const session of sessions) {
			const uri = session.resource;

			await chatWidgetService.openSession(uri, targetGroup, {
				...this.getOptions(),
				pinned: true
			});
		}
	}

	protected abstract getTargetGroup(): PreferredGroup;

	protected abstract getOptions(): IChatEditorOptions;
}

export class OpenAgentSessionInEditorGroupAction extends BaseOpenAgentSessionAction {

	static readonly id = 'workbench.action.chat.openSessionInEditorGroup';

	constructor() {
		super({
			id: OpenAgentSessionInEditorGroupAction.id,
			title: localize2('chat.openSessionInEditorGroup.label', "Open as Editor"),
			keybinding: {
				primary: KeyMod.CtrlCmd | KeyCode.Enter,
				mac: {
					primary: KeyMod.WinCtrl | KeyCode.Enter
				},
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(ChatContextKeys.agentSessionsViewerFocused, IsSessionsWindowContext.negate()),
			},
			menu: {
				id: MenuId.AgentSessionsContext,
				when: IsSessionsWindowContext.negate(),
				order: 1,
				group: 'navigation'
			}
		});
	}

	protected getTargetGroup(): PreferredGroup {
		consoleObservableLogger.debug('>>> Entering getTargetGroup()');
		consoleObservableLogger.debug('<<< Exiting getTargetGroup()');
		return ACTIVE_GROUP;
	}

	protected getOptions(): IChatEditorOptions {
		consoleObservableLogger.debug('>>> Entering getOptions()');
		consoleObservableLogger.debug('<<< Exiting getOptions()');
		return {};
	}
}

export class OpenAgentSessionInNewEditorGroupAction extends BaseOpenAgentSessionAction {

	static readonly id = 'workbench.action.chat.openSessionInNewEditorGroup';

	constructor() {
		super({
			id: OpenAgentSessionInNewEditorGroupAction.id,
			title: localize2('chat.openSessionInNewEditorGroup.label', "Open to the Side"),
			keybinding: {
				primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.Enter,
				mac: {
					primary: KeyMod.WinCtrl | KeyMod.Alt | KeyCode.Enter
				},
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(ChatContextKeys.agentSessionsViewerFocused, IsSessionsWindowContext.negate()),
			},
			menu: {
				id: MenuId.AgentSessionsContext,
				when: IsSessionsWindowContext.negate(),
				order: 2,
				group: 'navigation'
			}
		});
	}

	protected getTargetGroup(): PreferredGroup {
		return SIDE_GROUP;
	}

	protected getOptions(): IChatEditorOptions {
		return {};
	}
}

export class OpenAgentSessionInNewWindowAction extends BaseOpenAgentSessionAction {

	static readonly id = 'workbench.action.chat.openSessionInNewWindow';

	constructor() {
		super({
			id: OpenAgentSessionInNewWindowAction.id,
			title: localize2('chat.openSessionInNewWindow.label', "Open in New Window"),
			menu: {
				id: MenuId.AgentSessionsContext,
				order: 3,
				group: 'navigation'
			}
		});
	}

	protected getTargetGroup(): PreferredGroup {
		return AUX_WINDOW_GROUP;
	}

	protected getOptions(): IChatEditorOptions {
		return {
			auxiliary: { compact: true, bounds: { width: 800, height: 640 } }
		};
	}
}

//#endregion

//#region Agent Sessions Sidebar

export class RefreshAgentSessionsViewerAction extends Action2 {

	constructor() {
		super({
			id: 'agentSessionsViewer.refresh',
			title: localize2('refresh', "Refresh Agent Sessions"),
			icon: Codicon.refresh,
			menu: {
				id: MenuId.AgentSessionsToolbar,
				group: 'navigation',
				order: 1,
			},
		});
	}

	override run(accessor: ServicesAccessor, agentSessionsControl?: IAgentSessionsControl) {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},agentSessionsControl=${agentSessionsControl})`);
		const control = agentSessionsControl ?? accessor.get(IViewsService).getActiveViewWithId<ChatViewPane>(ChatViewId)?.agentSessionsControl;
		if (control) {
			control.refresh();
		} else {
			accessor.get(ICommandService).executeCommand('sessionsViewPane.refresh');
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},agentSessionsControl=${agentSessionsControl})`);
		}
	}
}

export class FindAgentSessionInViewerAction extends Action2 {

	constructor() {
		super({
			id: 'agentSessionsViewer.find',
			title: localize2('find', "Find Agent Session"),
			icon: Codicon.search,
			menu: {
				id: MenuId.AgentSessionsToolbar,
				group: 'navigation',
				order: 2,
			}
		});
	}

	override run(accessor: ServicesAccessor, agentSessionsControl?: IAgentSessionsControl) {
		const control = agentSessionsControl ?? accessor.get(IViewsService).getActiveViewWithId<ChatViewPane>(ChatViewId)?.agentSessionsControl;
		if (control) {
			return control.openFind();
		} else {
			return accessor.get(ICommandService).executeCommand('sessionsViewPane.find');
		}
	}
}

abstract class UpdateChatViewWidthAction extends Action2 {

	async run(accessor: ServicesAccessor): Promise<void> {
		const layoutService = accessor.get(IWorkbenchLayoutService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): layoutService → ${layoutService}`);
		const viewDescriptorService = accessor.get(IViewDescriptorService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): viewDescriptorService → ${viewDescriptorService}`);
		const configurationService = accessor.get(IConfigurationService);
		const viewsService = accessor.get(IViewsService);
		const paneCompositeService = accessor.get(IPaneCompositePartService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): paneCompositeService → ${paneCompositeService}`);

		const chatLocation = viewDescriptorService.getViewLocationById(ChatViewId);
		consoleObservableLogger.debug(`run(accessor=${accessor}): chatLocation → ${chatLocation}`);
		if (typeof chatLocation !== 'number') {
			return; // we need a view location
		}

		// Determine if we can resize the view: this is not possible
		// for when the chat view is in the panel at the top or bottom
		const panelPosition = layoutService.getPanelPosition();
		consoleObservableLogger.debug(`run(accessor=${accessor}): panelPosition → ${panelPosition}`);
		const canResizeView = chatLocation !== ViewContainerLocation.Panel || (panelPosition === Position.LEFT || panelPosition === Position.RIGHT);
		consoleObservableLogger.debug(`run(accessor=${accessor}): canResizeView → ${canResizeView}`);

		// Update configuration if needed
		const chatViewSessionsEnabled = configurationService.getValue<boolean>(ChatConfiguration.ChatViewSessionsEnabled);
		consoleObservableLogger.debug(`run(accessor=${accessor}): chatViewSessionsEnabled → ${chatViewSessionsEnabled}`);
		if (!chatViewSessionsEnabled) {
			await configurationService.updateValue(ChatConfiguration.ChatViewSessionsEnabled, true);
		}

		let chatView = viewsService.getActiveViewWithId<ChatViewPane>(ChatViewId);
		if (!chatView) {
			chatView = await viewsService.openView<ChatViewPane>(ChatViewId, false);
		}
		if (!chatView) {
			return; // we need the chat view
		}

		const configuredOrientation = configurationService.getValue<'stacked' | 'sideBySide' | unknown>(ChatConfiguration.ChatViewSessionsOrientation);
		consoleObservableLogger.debug(`run(accessor=${accessor}): configuredOrientation → ${configuredOrientation}`);
		let validatedConfiguredOrientation: 'stacked' | 'sideBySide';
		if (configuredOrientation === 'stacked' || configuredOrientation === 'sideBySide') {
			validatedConfiguredOrientation = configuredOrientation;
		} else {
			validatedConfiguredOrientation = 'sideBySide'; // default
			consoleObservableLogger.debug(`run(accessor=${accessor}): validatedConfiguredOrientation → ${validatedConfiguredOrientation}`);
		}

		const newOrientation = this.getOrientation();
		consoleObservableLogger.debug(`run(accessor=${accessor}): newOrientation → ${newOrientation}`);
		const lastWidthForOrientation = chatView?.getLastDimensions(newOrientation)?.width;
		consoleObservableLogger.debug(`run(accessor=${accessor}): lastWidthForOrientation → ${lastWidthForOrientation}`);

		if ((!canResizeView || validatedConfiguredOrientation === 'sideBySide') && newOrientation === AgentSessionsViewerOrientation.Stacked) {
			chatView.updateConfiguredSessionsViewerOrientation('stacked');
		} else if ((!canResizeView || validatedConfiguredOrientation === 'stacked') && newOrientation === AgentSessionsViewerOrientation.SideBySide) {
			chatView.updateConfiguredSessionsViewerOrientation('sideBySide');
		}

		if (!canResizeView) {
			return; // location does not allow for resize (panel top or bottom)
		}

		const part = paneCompositeService.getPartId(chatLocation);
		consoleObservableLogger.debug(`run(accessor=${accessor}): part → ${part}`);
		let currentSize = layoutService.getSize(part);
		consoleObservableLogger.debug(`run(accessor=${accessor}): currentSize → ${currentSize}`);

		const chatViewDefaultWidth = 300;
		const sessionsViewDefaultWidth = chatViewDefaultWidth;
		const sideBySideMinWidth = chatViewDefaultWidth + sessionsViewDefaultWidth + 1;	// account for possible theme border

		if (
			(newOrientation === AgentSessionsViewerOrientation.SideBySide && currentSize.width >= sideBySideMinWidth) ||													// already wide enough to show side by side
			(newOrientation === AgentSessionsViewerOrientation.Stacked && chatLocation === ViewContainerLocation.AuxiliaryBar && layoutService.isAuxiliaryBarMaximized()) 	// try to not leave maximized state if maximized
		) {
			return;
		}

		// Leave maximized state if applicable
		if (chatLocation === ViewContainerLocation.AuxiliaryBar) {
			layoutService.setAuxiliaryBarMaximized(false);
			currentSize = layoutService.getSize(part);
		}

		// Figure out the right new width
		let newWidth: number;
		if (newOrientation === AgentSessionsViewerOrientation.SideBySide) {
			newWidth = Math.max(sideBySideMinWidth, lastWidthForOrientation || Math.round(layoutService.mainContainerDimension.width / 2));
		} else {
			newWidth = lastWidthForOrientation || Math.max(chatViewDefaultWidth, currentSize.width - sessionsViewDefaultWidth);
			consoleObservableLogger.debug(`run(accessor=${accessor}): newWidth → ${newWidth}`);
		}

		// Apply the new width
		layoutService.setSize(part, { width: newWidth, height: currentSize.height });

		// If we figure out that the width was not applied due to constraints (such as window dimensions),
		// we maximize the auxiliary bar to ensure the side by side experience is optimal
		const actualSize = layoutService.getSize(part);
		if (
			chatLocation === ViewContainerLocation.AuxiliaryBar &&			// only applicable for auxiliary bar
			newOrientation === AgentSessionsViewerOrientation.SideBySide &&	// only applicable when going to side by side
			actualSize.width < sideBySideMinWidth							// width is still not enough for side by side
		) {
			consoleObservableLogger.debug(`run(accessor=${accessor}): actualSize → ${actualSize}`);
			layoutService.setAuxiliaryBarMaximized(true);
		}
	}

	abstract getOrientation(): AgentSessionsViewerOrientation;
}

export class ShowAgentSessionsSidebar extends UpdateChatViewWidthAction {

	static readonly ID = 'agentSessions.showAgentSessionsSidebar';
	static readonly TITLE = localize2('showAgentSessionsSidebar', "Show Agent Sessions Sidebar");

	constructor() {
		super({
			id: ShowAgentSessionsSidebar.ID,
			title: ShowAgentSessionsSidebar.TITLE,
			precondition: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.Stacked),
			),
			f1: true,
			category: AGENT_SESSIONS_CATEGORY,
		});
	}

	override getOrientation(): AgentSessionsViewerOrientation {
		consoleObservableLogger.debug('>>> Entering getOrientation()');
		consoleObservableLogger.debug('<<< Exiting getOrientation()');
		return AgentSessionsViewerOrientation.SideBySide;
	}
}

export class HideAgentSessionsSidebar extends UpdateChatViewWidthAction {

	static readonly ID = 'agentSessions.hideAgentSessionsSidebar';
	static readonly TITLE = localize2('hideAgentSessionsSidebar', "Hide Agent Sessions Sidebar");

	constructor() {
		super({
			id: HideAgentSessionsSidebar.ID,
			title: HideAgentSessionsSidebar.TITLE,
			precondition: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.SideBySide),
			),
			f1: true,
			category: AGENT_SESSIONS_CATEGORY,
		});
	}

	override getOrientation(): AgentSessionsViewerOrientation {
		return AgentSessionsViewerOrientation.Stacked;
	}
}

export class ToggleAgentSessionsSidebar extends Action2 {

	static readonly ID = 'agentSessions.toggleAgentSessionsSidebar';
	static readonly TITLE = localize2('toggleAgentSessionsSidebar', "Toggle Agent Sessions Sidebar");

	constructor() {
		super({
			id: ToggleAgentSessionsSidebar.ID,
			title: ToggleAgentSessionsSidebar.TITLE,
			precondition: ChatContextKeys.enabled,
			f1: true,
			category: AGENT_SESSIONS_CATEGORY,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const commandService = accessor.get(ICommandService);
		const viewsService = accessor.get(IViewsService);

		const chatView = viewsService.getActiveViewWithId<ChatViewPane>(ChatViewId);
		const currentOrientation = chatView?.getSessionsViewerOrientation();
		consoleObservableLogger.debug(`run(accessor=${accessor}): currentOrientation → ${currentOrientation}`);

		if (currentOrientation === AgentSessionsViewerOrientation.SideBySide) {
			await commandService.executeCommand(HideAgentSessionsSidebar.ID);
		} else {
			await commandService.executeCommand(ShowAgentSessionsSidebar.ID);
		}
	}
}

export class FocusAgentSessionsAction extends Action2 {

	static readonly id = 'workbench.action.chat.focusAgentSessionsViewer';

	constructor() {
		super({
			id: FocusAgentSessionsAction.id,
			title: localize2('chat.focusAgentSessionsViewer.label', "Focus Agent Sessions"),
			precondition: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewSessionsEnabled}`, true)
			),
			category: AGENT_SESSIONS_CATEGORY,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const viewsService = accessor.get(IViewsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): viewsService → ${viewsService}`);
		const configurationService = accessor.get(IConfigurationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): configurationService → ${configurationService}`);
		const commandService = accessor.get(ICommandService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): commandService → ${commandService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor}): viewsService → ${viewsService}`);

		const chatView = await viewsService.openView<ChatViewPane>(ChatViewId, true);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): chatView → ${chatView}`);
		const focused = chatView?.focusSessions();
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): focused → ${focused}`);
		consoleObservableLogger.debug(`run(accessor=${accessor}): chatView → ${chatView}`);
		if (focused) {
		consoleObservableLogger.debug(`run(accessor=${accessor}): focused → ${focused}`);
			return;
		}

		const configuredSessionsViewerOrientation = configurationService.getValue<'stacked' | 'sideBySide' | unknown>(ChatConfiguration.ChatViewSessionsOrientation);
		consoleObservableLogger.debug(`run(accessor=${accessor}): configuredSessionsViewerOrientation → ${configuredSessionsViewerOrientation}`);
		if (configuredSessionsViewerOrientation === 'stacked') {
			await commandService.executeCommand(ACTION_ID_NEW_CHAT);
		} else {
			await commandService.executeCommand(ShowAgentSessionsSidebar.ID);
		}

		chatView?.focusSessions();
	}
}

//#endregion
