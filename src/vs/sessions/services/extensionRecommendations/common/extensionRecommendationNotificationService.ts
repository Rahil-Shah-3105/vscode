consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionRecommendationNotificationService, RecommendationsNotificationResult } from '../../../../platform/extensionRecommendations/common/extensionRecommendations.js';

export class NullExtensionRecommendationNotificationService implements IExtensionRecommendationNotificationService {
	readonly _serviceBrand: undefined;

	readonly ignoredRecommendations: string[] = [];

	hasToIgnoreRecommendationNotifications(): boolean {
		consoleObservableLogger.debug('>>> Entering hasToIgnoreRecommendationNotifications()');
		consoleObservableLogger.debug('<<< Exiting hasToIgnoreRecommendationNotifications()');
		return true;
	}

	async promptImportantExtensionsInstallNotification(): Promise<RecommendationsNotificationResult> {
		consoleObservableLogger.debug('>>> Entering promptImportantExtensionsInstallNotification()');
		consoleObservableLogger.debug('<<< Exiting promptImportantExtensionsInstallNotification()');
		return RecommendationsNotificationResult.Ignored;
	}

	async promptWorkspaceRecommendations(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering promptWorkspaceRecommendations()');
		// no-op
		consoleObservableLogger.debug('<<< Exiting promptWorkspaceRecommendations()');
	}
}
