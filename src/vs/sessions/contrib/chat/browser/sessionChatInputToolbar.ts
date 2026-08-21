/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from '../../../../base/browser/dom.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { autorun, derived, derivedOpts, IObservable, IReader, observableValue } from '../../../../base/common/observable.js';
import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IChatResponseFileChangesService } from '../../../../workbench/contrib/chat/browser/chatResponseFileChangesService.js';
import { isIChatSessionFileChange2 } from '../../../../workbench/contrib/chat/common/chatSessionsService.js';
import { ChatTurnPillsWidget, diffStatsEqual, EMPTY_DIFF_STATS, IChatTurnPillsModel, IDiffStats, IPreviewFile, observeTurnStatusPillsEnabled, openChatTurnFile, previewFilesEqual, previewKind } from '../../../../workbench/contrib/chat/browser/widget/chatTurnPills.js';
import { isAgentHostProviderId } from '../../../common/agentHostSessionsProvider.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { IChat, isActiveSessionStatus } from '../../../services/sessions/common/session.js';
import { IActiveSession } from '../../../services/sessions/common/sessionsManagement.js';
import { SessionBackgroundActivitiesControl } from './sessionBackgroundActivitiesControl.js';
import { SessionBrowsersControl } from './sessionBrowsersControl.js';
import type { ISessionChatPillsDebugData } from './sessionChatInputToolbarDebug.js';
import './media/sessionChatInputToolbar.css';
consoleObservableLogger = new ConsoleObservableLogger();

/** The per-turn data both pills reflect. */
interface ITurnData {
	readonly stats: IDiffStats;
	/** Previewable files changed in the turn, primary (first) first. */
	readonly previewFiles: readonly IPreviewFile[];
}

const EMPTY_TURN_DATA: ITurnData = { stats: EMPTY_DIFF_STATS, previewFiles: [] };

/**
 * Compute the current turn's diff stats and previewable files from the chat's
 * last-turn changes ({@link IChat.lastTurnChanges}), which the provider derives
 * from the live output stream. Files are classified as created vs. edited with
 * the same rules as the Changes view (an addition has no original; a deletion
 * has no modified resource). Created files are listed before edited ones so the
 * primary (first) file is the first created one, falling back to the first
 * edited one. Returns {@link EMPTY_TURN_DATA} when the chat exposes no last-turn
 * changes (e.g. before its first turn, or a provider that can't determine them).
 */
function computeTurnData(chat: IChat, reader: IReader): ITurnData {
	const changes = chat.lastTurnChanges?.read(reader) ?? [];
	consoleObservableLogger.debug(`computeTurnData(chat=${chat},reader=${reader}): changes → ${changes}`);

	let files = 0, insertions = 0, deletions = 0;
	const created: IPreviewFile[] = [];
	const edited: IPreviewFile[] = [];
	for (const change of changes) {
		consoleObservableLogger.debug(`>>> Entering computeTurnData(chat=${chat},reader=${reader})`);
		if (!change.isOutsideWorkspace) {
			files++;
			insertions += change.insertions;
			deletions += change.deletions;
			continue;
		}

		if (change.modifiedUri === undefined) {
			continue; // a deletion has nothing to preview
		}
		const uri = isIChatSessionFileChange2(change) ? change.uri : change.modifiedUri;
		consoleObservableLogger.debug(`computeTurnData(chat=${chat},reader=${reader}): uri → ${uri}`);
		const kind = previewKind(uri);
		consoleObservableLogger.debug(`computeTurnData(chat=${chat},reader=${reader}): kind → ${kind}`);
		if (!kind) {
			continue;
		}
		const isCreated = change.originalUri === undefined;
		consoleObservableLogger.debug(`<<< Exiting computeTurnData(chat=${chat},reader=${reader})`);
		(isCreated ? created : edited).push({ uri, kind, created: isCreated });
	}

	return {
		stats: { files, insertions, deletions },
		previewFiles: [...created, ...edited],
	};
}

function turnDataEqual(a: ITurnData, b: ITurnData): boolean {
	consoleObservableLogger.debug(`>>> Entering turnDataEqual(a=${a},b=${b})`);
	consoleObservableLogger.debug(`<<< Exiting turnDataEqual(a=${a},b=${b})`);
	return diffStatsEqual(a.stats, b.stats) && previewFilesEqual(a.previewFiles, b.previewFiles);
}

/** A floating toolbar for the viewed chat's active-turn status and background activity. */
export class SessionChatInputToolbar extends Disposable {

	readonly element: HTMLElement;

	/** Sentinel distinguishing "no override" from an explicit `undefined` session. */
	private readonly _sessionOverride = observableValue<IActiveSession | undefined | 'unset'>('sessionOverride', 'unset');
	/** The chat whose last-turn changes are reflected. */
	private readonly _chat = observableValue<IChat | undefined>('chat', undefined);
	private readonly _debugData = observableValue<ISessionChatPillsDebugData | undefined>(this, undefined);
	private readonly _browsers: SessionBrowsersControl;
	private readonly _backgroundActivities: SessionBackgroundActivitiesControl;

	/** The session that owns the reflected chat, from an explicit override or resolved from the chat. */
	private readonly _session: IObservable<IActiveSession | undefined> = derived(reader => {
		const override = this._sessionOverride.read(reader);
		if (override !== 'unset') {
			return override;
		}
		const chat = this._chat.read(reader);
		if (!chat) {
			return undefined;
		}
		return this._findOwningSession(chat.resource, reader);
	});

	/** The current turn's diff stats and previewable files. */
	private readonly _turnData: IObservable<ITurnData>;
	private readonly _diffStats: IObservable<IDiffStats>;
	private readonly _previewFiles: IObservable<readonly IPreviewFile[]>;

	/** Whether pills may show at all: an agent host session with an active turn. */
	private readonly _active = derived(reader => {
		const session = this._session.read(reader);
		const chat = this._chat.read(reader);
		if (!session || !chat || !isAgentHostProviderId(session.providerId)) {
			return false;
		}
		return isActiveSessionStatus(chat.status.read(reader));
	});

	constructor(
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IOpenerService private readonly _openerService: IOpenerService,
		@ISessionsService private readonly _sessionsService: ISessionsService,
		@IChatResponseFileChangesService private readonly _chatResponseFileChangesService: IChatResponseFileChangesService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();

		this.element = $('.session-chat-input-toolbar.hidden');

		this._turnData = derivedOpts<ITurnData>({ owner: this, equalsFn: turnDataEqual }, reader => {
			const debugData = this._debugData.read(reader);
			if (debugData) {
				consoleObservableLogger.debug(`constructor(_configurationService=${_configurationService},_openerService=${_openerService},_sessionsService=${_sessionsService},_chatResponseFileChangesService=${_chatResponseFileChangesService},instantiationService=${instantiationService}): debugData → ${debugData}`);
				return {
					stats: debugData.stats,
					previewFiles: debugData.markdownFiles.map(name => ({
						uri: URI.from({ scheme: 'session-chat-pills-debug', path: `/${name}` }),
						kind: 'markdown',
						created: true,
					})),
				};
			}
			const chat = this._chat.read(reader);
			return chat ? computeTurnData(chat, reader) : EMPTY_TURN_DATA;
		});
		this._diffStats = derivedOpts<IDiffStats>({ owner: this, equalsFn: diffStatsEqual }, reader => this._turnData.read(reader).stats);
		this._previewFiles = derivedOpts<readonly IPreviewFile[]>({ owner: this, equalsFn: previewFilesEqual }, reader => this._turnData.read(reader).previewFiles);

		const turnStatusPillsEnabled = observeTurnStatusPillsEnabled(this._configurationService);
		consoleObservableLogger.debug(`constructor(_configurationService=${_configurationService},_openerService=${_openerService},_sessionsService=${_sessionsService},_chatResponseFileChangesService=${_chatResponseFileChangesService},instantiationService=${instantiationService}): turnStatusPillsEnabled → ${turnStatusPillsEnabled}`);
		const model: IChatTurnPillsModel = {
			stats: this._diffStats,
			previewFiles: this._previewFiles,
			changesEnabled: derived(reader => this._debugData.read(reader) !== undefined || this._active.read(reader) && turnStatusPillsEnabled.read(reader)),
			previewEnabled: derived(reader => this._debugData.read(reader) !== undefined || this._active.read(reader) && turnStatusPillsEnabled.read(reader)),
			openChanges: () => this._debugData.get() ? undefined : this._openChanges(),
			openFile: file => this._debugData.get() ? undefined : openChatTurnFile(file, this._openerService, this._configurationService),
		};

		const pills = this._register(instantiationService.createInstance(ChatTurnPillsWidget, model));
		consoleObservableLogger.debug(`constructor(_configurationService=${_configurationService},_openerService=${_openerService},_sessionsService=${_sessionsService},_chatResponseFileChangesService=${_chatResponseFileChangesService},instantiationService=${instantiationService}): pills → ${pills}`);
		this.element.appendChild(pills.element);

		this._browsers = this._register(instantiationService.createInstance(SessionBrowsersControl, this._session, this._chat, turnStatusPillsEnabled));
		this.element.appendChild(this._browsers.element);

		this._backgroundActivities = this._register(instantiationService.createInstance(SessionBackgroundActivitiesControl, this._session, this._chat, turnStatusPillsEnabled));
		this.element.appendChild(this._backgroundActivities.element);

		this._register(autorun(reader => {
			const anyVisible = pills.isVisible.read(reader) || this._browsers.isVisible.read(reader) || this._backgroundActivities.isVisible.read(reader);
			this.element.classList.toggle('hidden', !anyVisible);
			consoleObservableLogger.debug(`constructor(_configurationService=${_configurationService},_openerService=${_openerService},_sessionsService=${_sessionsService},_chatResponseFileChangesService=${_chatResponseFileChangesService},instantiationService=${instantiationService}): anyVisible → ${anyVisible}`);
		}));
	}

	/**
	 * Track the currently-viewed chat; the toolbar reflects that chat's last-turn
	 * changes and status, resolving the owning session for provider gating and the
	 * open-changes action. Clears any explicit {@link setSession} override.
	 */
	setChat(chat: IChat | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setChat(chat=${chat})`);
		this.setDebugData(undefined);
		this._sessionOverride.set('unset', undefined);
		this._chat.set(chat, undefined);
		consoleObservableLogger.debug(`<<< Exiting setChat(chat=${chat})`);
	}

	/**
	 * Explicitly set the session and chat to reflect, bypassing chat-to-session
	 * resolution. Intended for component fixtures and callers that already hold
	 * both.
	 */
	setSession(session: IActiveSession | undefined, chat: IChat | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setSession(session=${session},chat=${chat})`);
		this.setDebugData(undefined);
		this._sessionOverride.set(session, undefined);
		this._chat.set(chat, undefined);
		consoleObservableLogger.debug(`<<< Exiting setSession(session=${session},chat=${chat})`);
	}

	setDebugData(data: ISessionChatPillsDebugData | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setDebugData(data=${data})`);
		this._debugData.set(data, undefined);
		this._browsers.setDebugData(data);
		this._backgroundActivities.setDebugData(data);
		consoleObservableLogger.debug(`<<< Exiting setDebugData(data=${data})`);
	}

	getDebugData(): ISessionChatPillsDebugData | undefined {
		consoleObservableLogger.debug('>>> Entering getDebugData()');
		consoleObservableLogger.debug('<<< Exiting getDebugData()');
		return this._debugData.get();
	}

	private _findOwningSession(chatResource: URI, reader: IReader): IActiveSession | undefined {
		for (const session of this._sessionsService.visibleSessions.read(reader)) {
			consoleObservableLogger.debug(`>>> Entering _findOwningSession(chatResource=${chatResource},reader=${reader})`);
			if (session?.chats.read(reader).some(c => isEqual(c.resource, chatResource))) {
				return session;
			consoleObservableLogger.debug(`<<< Exiting _findOwningSession(chatResource=${chatResource},reader=${reader})`);
			}
		}
		const active = this._sessionsService.activeSession.read(reader);
		consoleObservableLogger.debug(`_findOwningSession(chatResource=${chatResource},reader=${reader}): active → ${active}`);
		return active?.chats.read(reader).some(c => isEqual(c.resource, chatResource)) ? active : undefined;
	}

	private _openChanges(): void {
		const chat = this._chat.get();
		consoleObservableLogger.debug(`_openChanges(): chat → ${chat}`);
		consoleObservableLogger.debug('>>> Entering _openChanges()');
		if (!chat) {
			return;
		}

		this._chatResponseFileChangesService.openChangesForRequest(chat.resource, undefined, { isLastTurn: true });
		consoleObservableLogger.debug('<<< Exiting _openChanges()');
	}

}
