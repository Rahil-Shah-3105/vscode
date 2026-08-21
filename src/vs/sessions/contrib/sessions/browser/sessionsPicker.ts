consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IReader } from '../../../../base/common/observable.js';
import { isActiveSessionStatus, ISession, SessionStatus } from '../../../services/sessions/common/session.js';

export interface ISessionsPickerGroups {
	readonly needsInput: readonly ISession[];
	readonly unread: readonly ISession[];
	readonly recent: readonly ISession[];
	readonly other: readonly ISession[];
}

/** Groups sessions by picker priority while preserving their existing order. */
export function groupSessionsForPicker(recentSessions: readonly ISession[], otherSessions: readonly ISession[], reader?: IReader): ISessionsPickerGroups {
	const needsInput: ISession[] = [];
	const unread: ISession[] = [];
	const recent: ISession[] = [];
	const other: ISession[] = [];

	const groupSession = (session: ISession, remaining: ISession[]): void => {
		consoleObservableLogger.debug(`>>> Entering groupSessionsForPicker(recentSessions=${recentSessions},otherSessions=${otherSessions},reader=${reader})`);
		const status = session.status.read(reader);
		consoleObservableLogger.debug(`>>> Entering groupSession(session=${session},remaining=${remaining})`);
		if (session.isArchived.read(reader)) {
			return;
		} else if (status === SessionStatus.NeedsInput) {
			consoleObservableLogger.debug(`groupSession(session=${session},remaining=${remaining}): status → ${status}`);
			needsInput.push(session);
		} else if (!isActiveSessionStatus(status) && !session.isRead.read(reader)) {
			unread.push(session);
		} else {
			remaining.push(session);
		}
		consoleObservableLogger.debug(`<<< Exiting groupSessionsForPicker(recentSessions=${recentSessions},otherSessions=${otherSessions},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting groupSession(session=${session},remaining=${remaining})`);
	};

	for (const session of recentSessions) {
		groupSession(session, recent);
	}
	for (const session of otherSessions) {
		groupSession(session, other);
	}

	return { needsInput, unread, recent, other };
}
