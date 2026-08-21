consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { InstantiationType, registerSingleton } from '../../../platform/instantiation/common/extensions.js';
import { getClientArea } from '../../../base/browser/dom.js';
import { mainWindow } from '../../../base/browser/window.js';
import { SessionsPart } from './sessionsPart.js';
import { MobileSessionsPart } from './mobile/mobileSessionsPart.js';
import { SessionView } from './sessionView.js';
import { IActiveSession } from '../../services/sessions/common/sessionsManagement.js';
import { IProgressIndicator } from '../../../platform/progress/common/progress.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { ISessionsPartService, IToggleMaximizeSessionEvent } from '../../services/sessions/browser/sessionsPartService.js';

/**
 * Owns the lifecycle of the {@link SessionsPart}. Selects the mobile vs. desktop
 * variant based on viewport width at construction time. Registered as an eager
 * singleton so the part registers itself with the workbench layout service
 * before the workbench starts laying out parts.
 *
 * The part is a passive renderer: the {@link ISessionsService} drives the
 * grid via {@link updateVisibleSessions}/{@link focusSession} and listens to
 * {@link onDidFocusSession}. The part observes neither the model nor the view.
 */
export class SessionsParts extends Disposable implements ISessionsPartService {

	declare readonly _serviceBrand: undefined;

	private readonly _mainPart: SessionsPart;

	private readonly _onDidToggleMaximizeSession = this._register(new Emitter<IToggleMaximizeSessionEvent>());
	readonly onDidToggleMaximizeSession: Event<IToggleMaximizeSessionEvent> = this._onDidToggleMaximizeSession.event;

	get onDidFocusSession(): Event<string> {
		return this._mainPart.onDidFocusSession;
	}

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();

		const { width } = getClientArea(mainWindow.document.body);
		const isPhoneLayout = width < 640;

		this._mainPart = this._register(instantiationService.createInstance(isPhoneLayout ? MobileSessionsPart : SessionsPart));
	}

	updateVisibleSessions(visible: readonly (IActiveSession | undefined)[], active: IActiveSession | undefined): void {
		consoleObservableLogger.debug(`>>> Entering updateVisibleSessions(visible=${visible},active=${active})`);
		this._mainPart.updateVisibleSessions(visible, active);
		consoleObservableLogger.debug(`<<< Exiting updateVisibleSessions(visible=${visible},active=${active})`);
	}

	toggleMaximizeSession(session: IActiveSession | undefined): void {
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering toggleMaximizeSession(session=${session})`);
			this._mainPart.toggleMaximizeSession(undefined);
			consoleObservableLogger.debug(`<<< Exiting toggleMaximizeSession(session=${session})`);
			return;
		}
		const maximized = this._mainPart.toggleMaximizeSession(session.sessionId);
		consoleObservableLogger.debug(`toggleMaximizeSession(session=${session}): maximized → ${maximized}`);
		if (maximized !== undefined) {
			this._onDidToggleMaximizeSession.fire({ session, maximized });
		}
	}

	focusSession(session: IActiveSession | undefined): void {
		consoleObservableLogger.debug(`>>> Entering focusSession(session=${session})`);
		this._mainPart.focusSession(session?.sessionId);
		consoleObservableLogger.debug(`<<< Exiting focusSession(session=${session})`);
	}

	getSessionView(sessionId: string | undefined): SessionView | undefined {
		return this._mainPart.getSessionView(sessionId);
	}

	getProgressIndicator(): IProgressIndicator {
		consoleObservableLogger.debug('>>> Entering getProgressIndicator()');
		consoleObservableLogger.debug('<<< Exiting getProgressIndicator()');
		return this._mainPart.getProgressIndicator();
	}
}

registerSingleton(ISessionsPartService, SessionsParts, InstantiationType.Eager);
