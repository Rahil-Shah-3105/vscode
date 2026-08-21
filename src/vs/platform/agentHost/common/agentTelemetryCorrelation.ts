/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hash } from '../../../base/common/hash.js';
import type { URI } from '../../../base/common/uri.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { DEFAULT_CHAT_ID, parseChatUri } from './state/sessionState.js';

export function getTelemetryChatSessionId(chat: string | URI): string {
	consoleObservableLogger.debug(`>>> Entering getTelemetryChatSessionId(chat=${chat})`);
	consoleObservableLogger.debug(`<<< Exiting getTelemetryChatSessionId(chat=${chat})`);
	return String(hash(parseChatUri(chat)?.chatId ?? DEFAULT_CHAT_ID));
}
