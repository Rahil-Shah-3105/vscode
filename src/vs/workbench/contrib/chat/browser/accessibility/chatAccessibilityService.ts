/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { renderAsPlaintext } from '../../../../../base/browser/markdownRenderer.js';
import { alert, status } from '../../../../../base/browser/ui/aria/aria.js';
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, DisposableMap, DisposableSet, toDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { AccessibilitySignal, IAccessibilitySignalService } from '../../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { AccessibilityProgressSignalScheduler } from '../../../../../platform/accessibilitySignal/browser/progressAccessibilitySignalScheduler.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { FocusMode } from '../../../../../platform/native/common/native.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { AccessibilityVoiceSettingId } from '../../../accessibility/browser/accessibilityConfiguration.js';
import { ElicitationState, IChatElicitationRequest, IChatService } from '../../common/chatService/chatService.js';
import { IChatResponseViewModel } from '../../common/model/chatViewModel.js';
import { ChatConfiguration, ChatNotificationMode } from '../../common/constants.js';
import { IChatAccessibilityService, IChatWidgetService } from '../chat.js';
import { ChatWidget } from '../widget/chatWidget.js';
import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';

const CHAT_RESPONSE_PENDING_ALLOWANCE_MS = 4000;
export class ChatAccessibilityService extends Disposable implements IChatAccessibilityService {
	declare readonly _serviceBrand: undefined;

	private _pendingSignalMap: DisposableMap<URI, AccessibilityProgressSignalScheduler> = this._register(new DisposableMap());

	private readonly toasts = this._register(new DisposableSet());

	constructor(
		@IAccessibilitySignalService private readonly _accessibilitySignalService: IAccessibilitySignalService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IHostService private readonly _hostService: IHostService,
		@IChatWidgetService private readonly _widgetService: IChatWidgetService,
		@IChatService private readonly _chatService: IChatService,
	) {
		super();
		this._register(this._widgetService.onDidBackgroundSession(e => {
			const session = this._chatService.getSession(e);
			consoleObservableLogger.debug(`constructor(_accessibilitySignalService=${_accessibilitySignalService},_instantiationService=${_instantiationService},_configurationService=${_configurationService},_hostService=${_hostService},_widgetService=${_widgetService},_chatService=${_chatService}): session → ${session}`);
			if (!session) {
				return;
			}
			const requestInProgress = session.requestInProgress.get();
			if (!requestInProgress) {
				return;
			}
			this.disposeRequest(e);
			consoleObservableLogger.debug(`constructor(_accessibilitySignalService=${_accessibilitySignalService},_instantiationService=${_instantiationService},_configurationService=${_configurationService},_hostService=${_hostService},_widgetService=${_widgetService},_chatService=${_chatService}): requestInProgress → ${requestInProgress}`);
		}));
	}

	acceptRequest(uri: URI, skipRequestSignal?: boolean): void {
		if (!skipRequestSignal) {
			consoleObservableLogger.debug(`>>> Entering acceptRequest(uri=${uri},skipRequestSignal=${skipRequestSignal})`);
			consoleObservableLogger.debug(`<<< Exiting acceptRequest(uri=${uri},skipRequestSignal=${skipRequestSignal})`);
			this._accessibilitySignalService.playSignal(AccessibilitySignal.chatRequestSent, { allowManyInParallel: true });
		}
		this._pendingSignalMap.set(uri, this._instantiationService.createInstance(AccessibilityProgressSignalScheduler, CHAT_RESPONSE_PENDING_ALLOWANCE_MS, undefined));
	}

	disposeRequest(requestId: URI): void {
		consoleObservableLogger.debug(`>>> Entering disposeRequest(requestId=${requestId})`);
		this._pendingSignalMap.deleteAndDispose(requestId);
		consoleObservableLogger.debug(`<<< Exiting disposeRequest(requestId=${requestId})`);
	}

	acceptResponse(widget: ChatWidget, container: HTMLElement, response: IChatResponseViewModel | string | undefined, requestId: URI, isVoiceInput?: boolean): void {
		this._pendingSignalMap.deleteAndDispose(requestId);
		const isPanelChat = typeof response !== 'string';
		consoleObservableLogger.debug(`acceptResponse(widget=${widget},container=${container},response=${response},requestId=${requestId},isVoiceInput=${isVoiceInput}): isPanelChat → ${isPanelChat}`);
		const responseContent = typeof response === 'string' ? response : response?.response.toString();
		consoleObservableLogger.debug(`acceptResponse(widget=${widget},container=${container},response=${response},requestId=${requestId},isVoiceInput=${isVoiceInput}): responseContent → ${responseContent}`);
		this._accessibilitySignalService.playSignal(AccessibilitySignal.chatResponseReceived, { allowManyInParallel: true });
		if (!response || !responseContent) {
			consoleObservableLogger.debug(`>>> Entering acceptResponse(widget=${widget},container=${container},response=${response},requestId=${requestId},isVoiceInput=${isVoiceInput})`);
			consoleObservableLogger.debug(`<<< Exiting acceptResponse(widget=${widget},container=${container},response=${response},requestId=${requestId},isVoiceInput=${isVoiceInput})`);
			return;
		}
		const plainTextResponse = renderAsPlaintext(new MarkdownString(responseContent));
		consoleObservableLogger.debug(`acceptResponse(widget=${widget},container=${container},response=${response},requestId=${requestId},isVoiceInput=${isVoiceInput}): plainTextResponse → ${plainTextResponse}`);
		const errorDetails = isPanelChat && response.errorDetails ? ` ${response.errorDetails.message}` : '';
		consoleObservableLogger.debug(`acceptResponse(widget=${widget},container=${container},response=${response},requestId=${requestId},isVoiceInput=${isVoiceInput}): errorDetails → ${errorDetails}`);
		this._showOSNotification(widget, container, plainTextResponse + errorDetails);
		if (!isVoiceInput || this._configurationService.getValue(AccessibilityVoiceSettingId.AutoSynthesize) !== 'on') {
			status(plainTextResponse + errorDetails);
		}
	}
	acceptElicitation(elicitation: IChatElicitationRequest): void {
		if (elicitation.state.get() !== ElicitationState.Pending) {
			consoleObservableLogger.debug(`>>> Entering acceptElicitation(elicitation=${elicitation})`);
			consoleObservableLogger.debug(`<<< Exiting acceptElicitation(elicitation=${elicitation})`);
			return;
		}
		const title = typeof elicitation.title === 'string' ? elicitation.title : elicitation.title.value;
		consoleObservableLogger.debug(`acceptElicitation(elicitation=${elicitation}): title → ${title}`);
		const message = typeof elicitation.message === 'string' ? elicitation.message : elicitation.message.value;
		consoleObservableLogger.debug(`acceptElicitation(elicitation=${elicitation}): message → ${message}`);
		alert(title + ' ' + message);
		this._accessibilitySignalService.playSignal(AccessibilitySignal.chatUserActionRequired, { allowManyInParallel: true });
	}

	private async _showOSNotification(widget: ChatWidget, container: HTMLElement, responseContent: string): Promise<void> {
		const mode = this._configurationService.getValue<ChatNotificationMode>(ChatConfiguration.NotifyWindowOnResponseReceived);
		consoleObservableLogger.debug(`_showOSNotification(widget=${widget},container=${container},responseContent=${responseContent}): mode → ${mode}`);
		if (mode === ChatNotificationMode.Off) {
			consoleObservableLogger.debug(`>>> Entering _showOSNotification(widget=${widget},container=${container},responseContent=${responseContent})`);
			consoleObservableLogger.debug(`<<< Exiting _showOSNotification(widget=${widget},container=${container},responseContent=${responseContent})`);
			return;
		}

		const targetWindow = dom.getWindow(container);
		consoleObservableLogger.debug(`_showOSNotification(widget=${widget},container=${container},responseContent=${responseContent}): targetWindow → ${targetWindow}`);
		if (!targetWindow) {
			return;
		}

		const isFocused = targetWindow.document.hasFocus();
		consoleObservableLogger.debug(`_showOSNotification(widget=${widget},container=${container},responseContent=${responseContent}): isFocused → ${isFocused}`);
		if (mode !== ChatNotificationMode.Always && isFocused) {
			return;
		}

		// Don't show notification if there's no meaningful content
		if (!responseContent || !responseContent.trim()) {
			return;
		}

		// Focus window in notify mode (flash taskbar/dock) if not already focused
		if (!isFocused) {
			await this._hostService.focus(targetWindow, { mode: FocusMode.Notify });
		}

		// Dispose any previous unhandled notifications to avoid replacement/coalescing.
		this.toasts.clearAndDisposeAll();

		const title = widget?.viewModel?.model.title ? localize('chatTitle', "Chat: {0}", widget.viewModel.model.title) : localize('chat.untitledChat', "Untitled Chat");
		consoleObservableLogger.debug(`_showOSNotification(widget=${widget},container=${container},responseContent=${responseContent}): title → ${title}`);

		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`_showOSNotification(widget=${widget},container=${container},responseContent=${responseContent}): cts → ${cts}`);
		const disposable = toDisposable(() => cts.dispose(true));
		consoleObservableLogger.debug(`_showOSNotification(widget=${widget},container=${container},responseContent=${responseContent}): disposable → ${disposable}`);
		this.toasts.add(disposable);

		const { clicked } = await this._hostService.showToast({ title, body: localize('notificationDetail', "New chat response.") }, cts.token);
		this.toasts.deleteAndDispose(disposable);
		if (clicked) {
			await this._hostService.focus(targetWindow, { mode: FocusMode.Force });
			await this._widgetService.reveal(widget);
			widget.focusInput();
		}
	}

}
