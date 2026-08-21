consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { ChatInputNotificationActionKind, ChatInputNotificationSeverity, IChatInputNotificationCommandAction, IChatInputNotificationService } from '../../contrib/chat/browser/widget/input/chatInputNotificationService.js';
import { IExtHostContext, extHostNamedCustomer } from '../../services/extensions/common/extHostCustomers.js';
import { ChatInputNotificationDto, MainContext, MainThreadChatInputNotificationShape } from '../common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadChatInputNotification)
export class MainThreadChatInputNotification extends Disposable implements MainThreadChatInputNotificationShape {

	constructor(
		_extHostContext: IExtHostContext,
		@IChatInputNotificationService private readonly _chatInputNotificationService: IChatInputNotificationService,
	) {
		super();
	}

	$setNotification(notification: ChatInputNotificationDto): void {
		consoleObservableLogger.debug(`>>> Entering $setNotification(notification=${notification})`);
		this._chatInputNotificationService.setNotification({
			id: notification.id,
			severity: notification.severity as number as ChatInputNotificationSeverity,
			message: notification.message,
			description: notification.description,
			actions: notification.actions.map<IChatInputNotificationCommandAction>(action => ({ ...action, kind: ChatInputNotificationActionKind.Command })),
			dismissible: notification.dismissible,
			autoDismissOnMessage: notification.autoDismissOnMessage,
			sessionTypes: notification.sessionTypes,
		});
		consoleObservableLogger.debug(`<<< Exiting $setNotification(notification=${notification})`);
	}

	$disposeNotification(id: string): void {
		consoleObservableLogger.debug(`>>> Entering $disposeNotification(id=${id})`);
		this._chatInputNotificationService.deleteNotification(id);
		consoleObservableLogger.debug(`<<< Exiting $disposeNotification(id=${id})`);
	}
}
