consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../../../base/common/lifecycle.js';
import { IAgentSession, isLocalAgentSessionItem } from './agentSessionsModel.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { IChatEditorOptions } from '../widgetHosts/editor/chatEditor.js';
import { ChatViewPaneTarget, IChatWidget, IChatWidgetService } from '../chat.js';
import { ACTIVE_GROUP, SIDE_GROUP } from '../../../../services/editor/common/editorService.js';
import { IEditorOptions } from '../../../../../platform/editor/common/editor.js';
import { IChatSessionsService, localChatSessionType } from '../../common/chatSessionsService.js';
import { Schemas } from '../../../../../base/common/network.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { localize } from '../../../../../nls.js';
import { toErrorMessage } from '../../../../../base/common/errorMessage.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { URI } from '../../../../../base/common/uri.js';
import { IAgentSessionsService } from './agentSessionsService.js';

//#region Session Opener Registry

export interface ISessionOpenerParticipant {
	handleOpenSession(accessor: ServicesAccessor, session: IAgentSession, openOptions?: ISessionOpenOptions): Promise<boolean>;
	handleOpenSessionResource?(accessor: ServicesAccessor, resource: URI, openOptions?: ISessionOpenOptions): Promise<boolean>;
}

export interface ISessionOpenOptions {
	readonly sideBySide?: boolean;
	readonly editorOptions?: IEditorOptions;
}

class SessionOpenerRegistry {

	private readonly participants = new Set<ISessionOpenerParticipant>();

	registerParticipant(participant: ISessionOpenerParticipant): IDisposable {
		this.participants.add(participant);

		consoleObservableLogger.debug(`>>> Entering registerParticipant(participant=${participant})`);
		consoleObservableLogger.debug(`<<< Exiting registerParticipant(participant=${participant})`);
		return {
			dispose: () => {
				this.participants.delete(participant);
			}
		};
	}

	getParticipants(): readonly ISessionOpenerParticipant[] {
		consoleObservableLogger.debug('>>> Entering getParticipants()');
		consoleObservableLogger.debug('<<< Exiting getParticipants()');
		return Array.from(this.participants);
	}
}

export const sessionOpenerRegistry = new SessionOpenerRegistry();

//#endregion

export async function openSessionByResource(accessor: ServicesAccessor, resource: URI, openOptions?: ISessionOpenOptions): Promise<IChatWidget | undefined> {
	const instantiationService = accessor.get(IInstantiationService);
	consoleObservableLogger.debug(`openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions}): instantiationService → ${instantiationService}`);
	const logService = accessor.get(ILogService);
	consoleObservableLogger.debug(`openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions}): logService → ${logService}`);

	for (const participant of sessionOpenerRegistry.getParticipants()) {
		consoleObservableLogger.debug(`>>> Entering openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions})`);
		if (!participant.handleOpenSessionResource) {
			continue;
		}

		try {
			const handled = await instantiationService.invokeFunction(accessor => participant.handleOpenSessionResource?.(accessor, resource, openOptions));
			consoleObservableLogger.debug(`openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions}): handled → ${handled}`);
			if (handled) {
				return undefined;
			}
		} catch (error) {
			consoleObservableLogger.error(`Exception in openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions}): ${(error as Error).message}`, error);
			logService.error(error);
		consoleObservableLogger.debug(`<<< Exiting openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions})`);
		}
	}

	const session = instantiationService.invokeFunction(accessor => accessor.get(IAgentSessionsService).getSession(resource));
	consoleObservableLogger.debug(`openSessionByResource(accessor=${accessor},resource=${resource},openOptions=${openOptions}): session → ${session}`);
	if (!session) {
		throw new Error(`Chat session not found: ${resource.toString()}`);
	}

	return instantiationService.invokeFunction(openSession, session, openOptions);
}

export async function openSession(accessor: ServicesAccessor, session: IAgentSession, openOptions?: ISessionOpenOptions): Promise<IChatWidget | undefined> {
	const instantiationService = accessor.get(IInstantiationService);
	consoleObservableLogger.debug(`openSession(accessor=${accessor},session=${session},openOptions=${openOptions}): instantiationService → ${instantiationService}`);
	const logService = accessor.get(ILogService);
	consoleObservableLogger.debug(`openSession(accessor=${accessor},session=${session},openOptions=${openOptions}): logService → ${logService}`);

	// First, give registered participants a chance to handle the session
	for (const participant of sessionOpenerRegistry.getParticipants()) {
		consoleObservableLogger.debug(`>>> Entering openSession(accessor=${accessor},session=${session},openOptions=${openOptions})`);
		try {
			const handled = await instantiationService.invokeFunction(accessor => participant.handleOpenSession(accessor, session, openOptions));
			consoleObservableLogger.debug(`openSession(accessor=${accessor},session=${session},openOptions=${openOptions}): handled → ${handled}`);
			if (handled) {
				return undefined; // Participant handled the session, skip default opening
			}
		} catch (error) {
			consoleObservableLogger.error(`Exception in openSession(accessor=${accessor},session=${session},openOptions=${openOptions}): ${(error as Error).message}`, error);
			logService.error(error); // log error but continue to support opening from default logic
		consoleObservableLogger.debug(`<<< Exiting openSession(accessor=${accessor},session=${session},openOptions=${openOptions})`);
		}
	}

	// Default session opening logic
	return instantiationService.invokeFunction(accessor => openSessionDefault(accessor, session, openOptions));
}

async function openSessionDefault(accessor: ServicesAccessor, session: IAgentSession, openOptions?: ISessionOpenOptions): Promise<IChatWidget | undefined> {
	const chatSessionsService = accessor.get(IChatSessionsService);
	consoleObservableLogger.debug(`openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions}): chatSessionsService → ${chatSessionsService}`);
	const chatWidgetService = accessor.get(IChatWidgetService);
	consoleObservableLogger.debug(`openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions}): chatWidgetService → ${chatWidgetService}`);
	const notificationService = accessor.get(INotificationService);
	consoleObservableLogger.debug(`openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions}): notificationService → ${notificationService}`);

	try {
		session.setRead(true); // mark as read when opened

		let sessionOptions: IChatEditorOptions;
		if (isLocalAgentSessionItem(session)) {
			consoleObservableLogger.debug(`>>> Entering openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions})`);
			consoleObservableLogger.error(`Exception in openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions})`);
			sessionOptions = {};
		} else {
			sessionOptions = { title: { preferred: session.label } };
		}

		let options: IChatEditorOptions = {
			...sessionOptions,
			...openOptions?.editorOptions,
			revealIfOpened: true, // always try to reveal if already opened
		};

		await chatSessionsService.activateChatSessionItemProvider(session.providerType); // ensure provider is activated before trying to open

		let target: typeof SIDE_GROUP | typeof ACTIVE_GROUP | typeof ChatViewPaneTarget | undefined;
		if (openOptions?.sideBySide) {
			target = ACTIVE_GROUP;
		} else {
			target = ChatViewPaneTarget;
		}

		const isLocalChatSession = session.resource.scheme === Schemas.vscodeChatEditor || getChatSessionType(session.resource) === localChatSessionType;
		consoleObservableLogger.debug(`openSessionDefault(accessor=${accessor},session=${session},openOptions=${openOptions}): isLocalChatSession → ${isLocalChatSession}`);
		if (!isLocalChatSession && !(await chatSessionsService.canResolveChatSession(getChatSessionType(session.resource)))) {
			target = openOptions?.sideBySide ? SIDE_GROUP : ACTIVE_GROUP; // force to open in editor if session cannot be resolved in panel
			options = { ...options, revealIfOpened: true };
		}

		return await chatWidgetService.openSession(session.resource, target, options);
	} catch (error) {
		notificationService.error(localize('chat.openSessionFailed', "Failed to open chat session: {0}", toErrorMessage(error)));
		return undefined;
	}
}
