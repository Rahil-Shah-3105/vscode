/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { URI as ProtocolURI } from '../common/state/sessionState.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IAgentHostChangesetSubscriptionService } from '../common/agentHostChangesetSubscriptionService.js';

const EMPTY_SUBSCRIPTIONS: ReadonlySet<ProtocolURI> = new Set<ProtocolURI>();

export class AgentHostChangesetSubscriptionService implements IAgentHostChangesetSubscriptionService {
	declare readonly _serviceBrand: undefined;

	private readonly _subscriptions = new Map<ProtocolURI, Set<ProtocolURI>>();

	getSessionSubscriptions(session: ProtocolURI): ReadonlySet<ProtocolURI> {
		consoleObservableLogger.debug(`>>> Entering getSessionSubscriptions(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getSessionSubscriptions(session=${session})`);
		return this._subscriptions.get(session) ?? EMPTY_SUBSCRIPTIONS;
	}

	addSubscription(session: ProtocolURI, changeset: ProtocolURI): void {
		let subscriptions = this._subscriptions.get(session);
		consoleObservableLogger.debug(`addSubscription(session=${session},changeset=${changeset}): subscriptions → ${subscriptions}`);
		if (!subscriptions) {
			consoleObservableLogger.debug(`>>> Entering addSubscription(session=${session},changeset=${changeset})`);
			subscriptions = new Set();
			consoleObservableLogger.debug(`<<< Exiting addSubscription(session=${session},changeset=${changeset})`);
			this._subscriptions.set(session, subscriptions);
		}
		subscriptions.add(changeset);
	}

	removeSubscription(session: ProtocolURI, changeset: ProtocolURI): void {
		const subscriptions = this._subscriptions.get(session);
		consoleObservableLogger.debug(`removeSubscription(session=${session},changeset=${changeset}): subscriptions → ${subscriptions}`);
		if (!subscriptions) {
			consoleObservableLogger.debug(`>>> Entering removeSubscription(session=${session},changeset=${changeset})`);
			consoleObservableLogger.debug(`<<< Exiting removeSubscription(session=${session},changeset=${changeset})`);
			return;
		}

		subscriptions.delete(changeset);
		if (subscriptions.size === 0) {
			this._subscriptions.delete(session);
		}
	}

	clearSessionSubscriptions(session: ProtocolURI): void {
		consoleObservableLogger.debug(`>>> Entering clearSessionSubscriptions(session=${session})`);
		this._subscriptions.delete(session);
		consoleObservableLogger.debug(`<<< Exiting clearSessionSubscriptions(session=${session})`);
	}
}
