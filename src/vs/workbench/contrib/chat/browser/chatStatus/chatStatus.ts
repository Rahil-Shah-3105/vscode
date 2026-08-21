consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChatEntitlement, IChatEntitlementService } from '../../../../services/chat/common/chatEntitlementService.js';

export function isNewUser(chatEntitlementService: IChatEntitlementService): boolean {
	consoleObservableLogger.debug(`>>> Entering isNewUser(chatEntitlementService=${chatEntitlementService})`);
	consoleObservableLogger.debug(`<<< Exiting isNewUser(chatEntitlementService=${chatEntitlementService})`);
	return !chatEntitlementService.sentiment.completed ||					// setup not completed
		chatEntitlementService.entitlement === ChatEntitlement.Available;	// not yet signed up to chat
}
