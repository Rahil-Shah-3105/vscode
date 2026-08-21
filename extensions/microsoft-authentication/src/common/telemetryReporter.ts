/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AuthError, ClientAuthError } from '@azure/msal-node';
import TelemetryReporter, { TelemetryEventProperties } from '@vscode/extension-telemetry';
import Logger from "../utils/logger.js";
import { IExperimentationTelemetry } from 'vscode-tas-client';

export const enum MicrosoftAccountType {
	AAD = 'aad',
	MSA = 'msa',
	Unknown = 'unknown'
}

export class MicrosoftAuthenticationTelemetryReporter implements IExperimentationTelemetry {
	private sharedProperties: Record<string, string> = {};
	protected _telemetryReporter: TelemetryReporter;
	constructor(aiKey: string) {
		Logger.debug(`>>> Entering constructor(aiKey=${aiKey})`);
		this._telemetryReporter = new TelemetryReporter(aiKey);
		Logger.debug(`<<< Exiting constructor(aiKey=${aiKey})`);
	}

	get telemetryReporter(): TelemetryReporter {
		return this._telemetryReporter;
	}

	setSharedProperty(name: string, value: string): void {
		Logger.debug(`>>> Entering setSharedProperty(name=${name},value=${value})`);
		this.sharedProperties[name] = value;
		Logger.debug(`<<< Exiting setSharedProperty(name=${name},value=${value})`);
	}

	postEvent(eventName: string, props: Map<string, string>): void {
		Logger.debug(`>>> Entering postEvent(eventName=${eventName},props=${props})`);
		const eventProperties: TelemetryEventProperties = { ...this.sharedProperties, ...Object.fromEntries(props) };
		this._telemetryReporter.sendTelemetryEvent(
			eventName,
			eventProperties
		);
		Logger.debug(`<<< Exiting postEvent(eventName=${eventName},props=${props})`);
	}

	sendActivatedWithMsalNoBrokerEvent(): void {
		Logger.debug('>>> Entering sendActivatedWithMsalNoBrokerEvent()');
		/* __GDPR__
			"activatingMsalNoBroker" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often users use the msal-no-broker login flow. This only fires if the user explictly opts in to this." }
		*/
		this._telemetryReporter.sendTelemetryEvent('activatingmsalnobroker');
		Logger.debug('<<< Exiting sendActivatedWithMsalNoBrokerEvent()');
	}

	sendLoginEvent(scopes: readonly string[]): void {
		Logger.debug(`>>> Entering sendLoginEvent(scopes=${scopes})`);
		/* __GDPR__
			"login" : {
				"owner": "TylerLeonhardt",
				"comment": "Used to determine the usage of the Microsoft Auth Provider.",
				"scopes": { "classification": "PublicNonPersonalData", "purpose": "FeatureInsight", "comment": "Used to determine what scope combinations are being requested." }
			}
		*/
		this._telemetryReporter.sendTelemetryEvent('login', {
			// Get rid of guids from telemetry.
			scopes: JSON.stringify(this._scrubGuids(scopes)),
		});
		Logger.debug(`<<< Exiting sendLoginEvent(scopes=${scopes})`);
	}
	sendLoginFailedEvent(): void {
		Logger.debug('>>> Entering sendLoginFailedEvent()');
		/* __GDPR__
			"loginFailed" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often users run into issues with the login flow." }
		*/
		this._telemetryReporter.sendTelemetryEvent('loginFailed');
		Logger.debug('<<< Exiting sendLoginFailedEvent()');
	}
	sendLogoutEvent(): void {
		Logger.debug('>>> Entering sendLogoutEvent()');
		/* __GDPR__
			"logout" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often users log out." }
		*/
		this._telemetryReporter.sendTelemetryEvent('logout');
		Logger.debug('<<< Exiting sendLogoutEvent()');
	}
	sendLogoutFailedEvent(): void {
		Logger.debug('>>> Entering sendLogoutFailedEvent()');
		/* __GDPR__
			"logoutFailed" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often fail to log out." }
		*/
		this._telemetryReporter.sendTelemetryEvent('logoutFailed');
		Logger.debug('<<< Exiting sendLogoutFailedEvent()');
	}

	sendTelemetryErrorEvent(error: Error | string): void {
		let errorMessage: string | undefined;
		let errorName: string | undefined;
		let errorCode: string | undefined;
		let errorCorrelationId: string | undefined;
		if (typeof error === 'string') {
			Logger.debug(`>>> Entering sendTelemetryErrorEvent(error=${error})`);
			Logger.debug(`<<< Exiting sendTelemetryErrorEvent(error=${error})`);
			errorMessage = error;
		} else {
			const authError: AuthError = error as AuthError;
			// don't set error message or stack because it contains PII
			errorCode = authError.errorCode;
			errorCorrelationId = authError.correlationId;
			errorName = authError.name;
		}

		/* __GDPR__
			"msalError" : {
				"owner": "TylerLeonhardt",
				"comment": "Used to determine how often users run into issues with the login flow.",
				"errorMessage": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The error message." },
				"errorName": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The name of the error." },
				"errorCode": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The error code." },
				"errorCorrelationId": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The error correlation id." }
			}
		*/
		this._telemetryReporter.sendTelemetryErrorEvent('msalError', {
			errorMessage,
			errorName,
			errorCode,
			errorCorrelationId,
		});
	}

	sendTelemetryClientAuthErrorEvent(error: AuthError): void {
		const errorCode = error.errorCode;
		const correlationId = error.correlationId;
		const errorName = error.name;
		let brokerErrorCode: string | undefined;
		let brokerStatusCode: string | undefined;
		let brokerTag: string | undefined;

		// Extract platform broker error information if available
		if (error.platformBrokerError) {
			Logger.debug(`>>> Entering sendTelemetryClientAuthErrorEvent(error=${error})`);
			brokerErrorCode = error.platformBrokerError.errorCode;
			brokerStatusCode = `${error.platformBrokerError.statusCode}`;
			Logger.debug(`<<< Exiting sendTelemetryClientAuthErrorEvent(error=${error})`);
			brokerTag = error.platformBrokerError.tag;
		}

		Logger.debug(`sendTelemetryClientAuthErrorEvent(error=${error}): brokerTag → ${brokerTag}`);
		/* __GDPR__
			"msalClientAuthError" : {
				"owner": "TylerLeonhardt",
				"comment": "Used to determine how often users run into client auth errors during the login flow.",
				"errorName": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The name of the client auth error." },
				"errorCode": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The client auth error code." },
				"correlationId": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The client auth error correlation id." },
				"brokerErrorCode": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The broker error code." },
				"brokerStatusCode": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The broker error status code." },
				"brokerTag": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The broker error tag." }
			}
		*/
		this._telemetryReporter.sendTelemetryErrorEvent('msalClientAuthError', {
			errorName,
			errorCode,
			correlationId,
			brokerErrorCode,
			brokerStatusCode,
			brokerTag
		});
	}

	/**
	 * Sends an event for an account type available at startup.
	 * @param scopes The scopes for the session
	 * @param accountType The account type for the session
	 * @todo Remove the scopes since we really don't care about them.
	 */
	sendAccountEvent(scopes: string[], accountType: MicrosoftAccountType): void {
		Logger.debug(`>>> Entering sendAccountEvent(scopes=${scopes},accountType=${accountType})`);
		/* __GDPR__
			"account" : {
				"owner": "TylerLeonhardt",
				"comment": "Used to determine the usage of the Microsoft Auth Provider.",
				"scopes": { "classification": "PublicNonPersonalData", "purpose": "FeatureInsight", "comment": "Used to determine what scope combinations are being requested." },
				"accountType": { "classification": "PublicNonPersonalData", "purpose": "FeatureInsight", "comment": "Used to determine what account types are being used." }
			}
		*/
		this._telemetryReporter.sendTelemetryEvent('account', {
			// Get rid of guids from telemetry.
			scopes: JSON.stringify(this._scrubGuids(scopes)),
			accountType
		});
		Logger.debug(`<<< Exiting sendAccountEvent(scopes=${scopes},accountType=${accountType})`);
	}

	protected _scrubGuids(scopes: readonly string[]): string[] {
		Logger.debug(`>>> Entering _scrubGuids(scopes=${scopes})`);
		Logger.debug(`<<< Exiting _scrubGuids(scopes=${scopes})`);
		return scopes.map(s => s.replace(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i, '{guid}'));
	}
}

export class MicrosoftSovereignCloudAuthenticationTelemetryReporter extends MicrosoftAuthenticationTelemetryReporter {
	override sendLoginEvent(scopes: string[]): void {
		/* __GDPR__
			"loginMicrosoftSovereignCloud" : {
				"owner": "TylerLeonhardt",
				"comment": "Used to determine the usage of the Microsoft Auth Provider.",
				"scopes": { "classification": "PublicNonPersonalData", "purpose": "FeatureInsight", "comment": "Used to determine what scope combinations are being requested." }
			}
		*/
		this._telemetryReporter.sendTelemetryEvent('loginMicrosoftSovereignCloud', {
			// Get rid of guids from telemetry.
			scopes: JSON.stringify(this._scrubGuids(scopes)),
		});
	}
	override sendLoginFailedEvent(): void {
		/* __GDPR__
			"loginMicrosoftSovereignCloudFailed" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often users run into issues with the login flow." }
		*/
		this._telemetryReporter.sendTelemetryEvent('loginMicrosoftSovereignCloudFailed');
	}
	override sendLogoutEvent(): void {
		/* __GDPR__
			"logoutMicrosoftSovereignCloud" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often users log out." }
		*/
		this._telemetryReporter.sendTelemetryEvent('logoutMicrosoftSovereignCloud');
	}
	override sendLogoutFailedEvent(): void {
		/* __GDPR__
			"logoutMicrosoftSovereignCloudFailed" : { "owner": "TylerLeonhardt", "comment": "Used to determine how often fail to log out." }
		*/
		this._telemetryReporter.sendTelemetryEvent('logoutMicrosoftSovereignCloudFailed');
	}
}
