consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceTimeout } from '../../../../base/common/async.js';
import { Event } from '../../../../base/common/event.js';
import { IViewsService } from '../../../services/views/common/viewsService.js';
import { ChatViewId, IChatWidget, IChatWidgetService } from '../../chat/browser/chat.js';
import { ChatAgentLocation } from '../../chat/common/constants.js';


export async function openPanelChatAndGetWidget(viewsService: IViewsService, chatService: IChatWidgetService): Promise<IChatWidget | undefined> {
	await viewsService.openView(ChatViewId, true);
	const widgets = chatService.getWidgetsByLocations(ChatAgentLocation.Chat);
	consoleObservableLogger.debug(`openPanelChatAndGetWidget(viewsService=${viewsService},chatService=${chatService}): widgets → ${widgets}`);
	if (widgets.length) {
		consoleObservableLogger.debug(`>>> Entering openPanelChatAndGetWidget(viewsService=${viewsService},chatService=${chatService})`);
		consoleObservableLogger.debug(`<<< Exiting openPanelChatAndGetWidget(viewsService=${viewsService},chatService=${chatService})`);
		return widgets[0];
	}

	const eventPromise = Event.toPromise(Event.filter(chatService.onDidAddWidget, e => e.location === ChatAgentLocation.Chat));
	consoleObservableLogger.debug(`openPanelChatAndGetWidget(viewsService=${viewsService},chatService=${chatService}): eventPromise → ${eventPromise}`);

	return await raceTimeout(
		eventPromise,
		10000, // should be enough time for chat to initialize...
		() => eventPromise.cancel()
	);
}
