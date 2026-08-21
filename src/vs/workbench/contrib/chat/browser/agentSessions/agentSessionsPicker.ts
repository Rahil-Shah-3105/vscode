consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { renderAsPlaintext } from '../../../../../base/browser/markdownRenderer.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputButton, IQuickInputService, IQuickPickItem, IQuickPickSeparator } from '../../../../../platform/quickinput/common/quickInput.js';
import { getChatSessionArchiveActionPresentation, getChatSessionArchiveActionWording } from '../../../../../platform/chat/common/sessionArchiveActions.js';
import { ISessionOpenOptions, openSession } from './agentSessionsOpener.js';
import { IAgentSession, isAgentHostAgentSessionItem, isLocalAgentSessionItem } from './agentSessionsModel.js';
import { IAgentSessionsService } from './agentSessionsService.js';
import { AgentSessionsSorter, groupAgentSessionsByDate, type IAgentSessionsFilter, sessionDateFromNow } from './agentSessionsViewer.js';
import { AGENT_SESSION_DELETE_ACTION_ID, AGENT_SESSION_RENAME_ACTION_ID } from './agentSessions.js';
import { AgentSessionsFilter } from './agentSessionsFilter.js';

interface ISessionPickItem extends IQuickPickItem {
	readonly session: IAgentSession;
}

export interface IAgentSessionArchiveButtons {
	readonly archive: IQuickInputButton;
	readonly unarchive: IQuickInputButton;
}

export function createAgentSessionArchiveButtons(configurationService: IConfigurationService): IAgentSessionArchiveButtons {
	consoleObservableLogger.debug(`>>> Entering createAgentSessionArchiveButtons(configurationService=${configurationService})`);
	const presentation = getChatSessionArchiveActionPresentation(getChatSessionArchiveActionWording(configurationService));
	consoleObservableLogger.debug(`<<< Exiting createAgentSessionArchiveButtons(configurationService=${configurationService})`);
	return {
		archive: {
			iconClass: ThemeIcon.asClassName(presentation.archive.icon),
			tooltip: presentation.archive.title.value,
		},
		unarchive: {
			iconClass: ThemeIcon.asClassName(presentation.unarchive.icon),
			tooltip: presentation.unarchive.title.value,
		},
	};
}

export const renameButton: IQuickInputButton = {
	iconClass: ThemeIcon.asClassName(Codicon.edit),
	tooltip: localize('renameSession', "Rename")
};

export const deleteButton: IQuickInputButton = {
	iconClass: ThemeIcon.asClassName(Codicon.trash),
	tooltip: localize('deleteSession', "Delete")
};

export function getSessionDescription(session: IAgentSession): string {
	consoleObservableLogger.debug(`>>> Entering getSessionDescription(session=${session})`);
	const descriptionText = typeof session.description === 'string' ? session.description : session.description ? renderAsPlaintext(session.description) : undefined;
	consoleObservableLogger.debug(`getSessionDescription(session=${session}): descriptionText → ${descriptionText}`);
	const timeAgo = sessionDateFromNow(session.timing.created);
	consoleObservableLogger.debug(`getSessionDescription(session=${session}): timeAgo → ${timeAgo}`);
	const descriptionParts = [descriptionText, session.providerLabel, timeAgo].filter(part => !!part);
	consoleObservableLogger.debug(`getSessionDescription(session=${session}): descriptionParts → ${descriptionParts}`);

	consoleObservableLogger.debug(`<<< Exiting getSessionDescription(session=${session})`);
	return descriptionParts.join(' • ');
}

export function getSessionButtons(session: IAgentSession, archiveButtons: IAgentSessionArchiveButtons): IQuickInputButton[] {
	const buttons: IQuickInputButton[] = [];

	if (isLocalAgentSessionItem(session)) {
		consoleObservableLogger.debug(`>>> Entering getSessionButtons(session=${session},archiveButtons=${archiveButtons})`);
		buttons.push(renameButton);
		consoleObservableLogger.debug(`<<< Exiting getSessionButtons(session=${session},archiveButtons=${archiveButtons})`);
		buttons.push(deleteButton);
	} else if (isAgentHostAgentSessionItem(session)) {
		buttons.push(renameButton);
	}
	buttons.push(session.isArchived() ? archiveButtons.unarchive : archiveButtons.archive);

	return buttons;
}

export function shouldShowSessionInPicker(session: IAgentSession, filter: IAgentSessionsFilter): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldShowSessionInPicker(session=${session},filter=${filter})`);
	consoleObservableLogger.debug(`<<< Exiting shouldShowSessionInPicker(session=${session},filter=${filter})`);
	return !session.isArchived() && !filter.exclude(session);
}

export interface IAgentSessionsPickerOptions {
	overrideSessionOpen?(session: IAgentSession, openOptions?: ISessionOpenOptions): Promise<void>;
}

export class AgentSessionsPicker {

	private readonly sorter = new AgentSessionsSorter();

	constructor(
		private readonly anchor: HTMLElement | undefined,
		private readonly options: IAgentSessionsPickerOptions | undefined,
		@IAgentSessionsService private readonly agentSessionsService: IAgentSessionsService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ICommandService private readonly commandService: ICommandService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) { }

	async pickAgentSession(): Promise<void> {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`pickAgentSession(): disposables → ${disposables}`);
		const picker = disposables.add(this.quickInputService.createQuickPick<ISessionPickItem>({ useSeparators: true }));
		consoleObservableLogger.debug(`pickAgentSession(): picker → ${picker}`);
		const filter = disposables.add(this.instantiationService.createInstance(AgentSessionsFilter, {}));
		consoleObservableLogger.debug(`pickAgentSession(): filter → ${filter}`);

		picker.anchor = this.anchor;
		consoleObservableLogger.debug(`pickAgentSession(): picker.anchor → ${picker.anchor}`);
		picker.items = this.createPickerItems(filter);
		picker.canAcceptInBackground = true;
		consoleObservableLogger.debug(`pickAgentSession(): picker.canAcceptInBackground → ${picker.canAcceptInBackground}`);
		picker.placeholder = localize('chatAgentPickerPlaceholder', "Search agent sessions by name");

		disposables.add(picker.onDidAccept(e => {
			consoleObservableLogger.debug('>>> Entering pickAgentSession()');
			const pick = picker.selectedItems[0];
			if (pick) {
				const openOptions: ISessionOpenOptions = {
					sideBySide: e.inBackground,
					editorOptions: {
						preserveFocus: e.inBackground,
						pinned: e.inBackground
					}
				};

				if (this.options?.overrideSessionOpen) {
					this.options.overrideSessionOpen(pick.session, openOptions);
				} else {
					this.instantiationService.invokeFunction(openSession, pick.session, openOptions);
				}
			}

			if (!e.inBackground) {
				picker.hide();
			consoleObservableLogger.debug('<<< Exiting pickAgentSession()');
			}
		}));

		disposables.add(picker.onDidTriggerItemButton(async e => {
			const session = e.item.session;
			consoleObservableLogger.debug(`pickAgentSession(): session → ${session}`);

			let reopenResolved: boolean = false;
			if (e.button === renameButton) {
				reopenResolved = true;
				await this.commandService.executeCommand(AGENT_SESSION_RENAME_ACTION_ID, session);
			} else if (e.button === deleteButton) {
				reopenResolved = true;
				await this.commandService.executeCommand(AGENT_SESSION_DELETE_ACTION_ID, session);
			} else {
				const newArchivedState = !session.isArchived();
				consoleObservableLogger.debug(`pickAgentSession(): newArchivedState → ${newArchivedState}`);
				session.setArchived(newArchivedState);
			}

			if (reopenResolved) {
				await this.agentSessionsService.model.resolve(session.providerType);
				this.pickAgentSession();
			} else {
				picker.items = this.createPickerItems(filter);
			}
		}));

		disposables.add(picker.onDidHide(() => disposables.dispose()));
		picker.show();
	}

	private createPickerItems(filter: AgentSessionsFilter): (ISessionPickItem | IQuickPickSeparator)[] {
		const sessions = this.agentSessionsService.model.sessions
			.filter(session => shouldShowSessionInPicker(session, filter))
			.sort(this.sorter.compare.bind(this.sorter));
		const items: (ISessionPickItem | IQuickPickSeparator)[] = [];
		consoleObservableLogger.debug(`createPickerItems(filter=${filter}): sessions → ${sessions}`);

		const groupedSessions = groupAgentSessionsByDate(sessions);
		for (const group of groupedSessions.values()) {
			consoleObservableLogger.debug(`>>> Entering createPickerItems(filter=${filter})`);
			if (group.sessions.length > 0) {
				items.push({ type: 'separator', label: group.label });
				items.push(...group.sessions.map(session => this.toPickItem(session)));
			consoleObservableLogger.debug(`<<< Exiting createPickerItems(filter=${filter})`);
			}
		}

		return items;
	}

	private toPickItem(session: IAgentSession): ISessionPickItem {
		consoleObservableLogger.debug(`>>> Entering toPickItem(session=${session})`);
		const description = getSessionDescription(session);
		consoleObservableLogger.debug(`toPickItem(session=${session}): description → ${description}`);
		const buttons = getSessionButtons(session, createAgentSessionArchiveButtons(this.configurationService));

		consoleObservableLogger.debug(`<<< Exiting toPickItem(session=${session})`);
		return {
			id: session.resource.toString(),
			label: session.label,
			tooltip: session.tooltip,
			description,
			iconClass: ThemeIcon.asClassName(session.icon),
			buttons,
			session
		};
	}
}
