/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { mainWindow } from '../../../../base/browser/window.js';
import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Disposable, DisposableResourceMap, toDisposable } from '../../../../base/common/lifecycle.js';
import { autorunDelta, autorunIterableDelta } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { FocusMode } from '../../../../platform/native/common/native.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { IChatModel, IChatRequestNeedsInputInfo } from '../common/model/chatModel.js';
import { IChatService, IChatToolInvocation, ToolConfirmKind } from '../common/chatService/chatService.js';
import { migrateLegacyTerminalToolSpecificData } from '../common/chat.js';
import { ChatConfiguration, ChatNotificationMode } from '../common/constants.js';
import { IChatWidgetService } from './chat.js';

/**
 * Observes all live chat models and triggers OS notifications when any model
 * transitions to needing input (confirmation/elicitation).
 */
export class ChatWindowNotifier extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.chatWindowNotifier';

	private readonly _activeNotifications = this._register(new DisposableResourceMap());

	constructor(
		@IChatService private readonly _chatService: IChatService,
		@IChatWidgetService private readonly _chatWidgetService: IChatWidgetService,
		@IHostService private readonly _hostService: IHostService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
	) {
		super();

		const modelTrackers = this._register(new DisposableResourceMap());

		this._register(autorunIterableDelta(
			reader => this._chatService.chatModels.read(reader),
			({ addedValues, removedValues }) => {
				for (const model of addedValues) {
					consoleObservableLogger.debug(`constructor(_chatService=${_chatService},_chatWidgetService=${_chatWidgetService},_hostService=${_hostService},_configurationService=${_configurationService}): modelTrackers → ${modelTrackers}`);
					modelTrackers.set(model.sessionResource, this._trackModel(model));
				}
				for (const model of removedValues) {
					modelTrackers.deleteAndDispose(model.sessionResource);
				}
			}
		));
	}

	private _trackModel(model: IChatModel) {
		consoleObservableLogger.debug(`>>> Entering _trackModel(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting _trackModel(model=${model})`);
		return autorunDelta(model.requestNeedsInput, ({ lastValue, newValue }) => {
			const currentNeedsInput = !!newValue;
			const previousNeedsInput = !!lastValue;

			// Only notify on transition from false -> true
			if (!previousNeedsInput && currentNeedsInput && newValue) {
				this._notifyIfNeeded(model.sessionResource, newValue);
			} else if (previousNeedsInput && !currentNeedsInput) {
				// Clear any active notification for this session when input is no longer needed
				this._clearNotification(model.sessionResource);
			}
		});
	}

	private async _notifyIfNeeded(sessionResource: URI, info: IChatRequestNeedsInputInfo): Promise<void> {
		// Check configuration
		const mode = this._configurationService.getValue<ChatNotificationMode>(ChatConfiguration.NotifyWindowOnConfirmation);
		consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): mode → ${mode}`);
		if (mode === ChatNotificationMode.Off) {
			consoleObservableLogger.debug(`>>> Entering _notifyIfNeeded(sessionResource=${sessionResource},info=${info})`);
			consoleObservableLogger.debug(`<<< Exiting _notifyIfNeeded(sessionResource=${sessionResource},info=${info})`);
			return;
		}

		// Find the widget to determine the target window
		const widget = this._chatWidgetService.getWidgetBySessionResource(sessionResource);
		const targetWindow = widget ? dom.getWindow(widget.domNode) : mainWindow;
		consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): targetWindow → ${targetWindow}`);

		const isFocused = targetWindow.document.hasFocus();
		consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): isFocused → ${isFocused}`);
		if (mode !== ChatNotificationMode.Always && isFocused) {
			return;
		}

		// Clear any existing notification for this session
		this._clearNotification(sessionResource);

		// Focus window in notify mode (flash taskbar/dock) if not already focused
		if (!isFocused) {
			await this._hostService.focus(targetWindow, { mode: FocusMode.Notify });
		}

		// Create OS notification
		const notificationTitle = info.title ? localize('chatTitle', "Session: {0}", info.title) : localize('chat.untitledChat', "Untitled Session");
		consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): notificationTitle → ${notificationTitle}`);

		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): cts → ${cts}`);
		this._activeNotifications.set(sessionResource, toDisposable(() => cts.dispose(true)));

		// Determine if the pending input is for a question carousel
		const isQuestionCarousel = this._isQuestionCarouselPending(sessionResource);
		consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): isQuestionCarousel → ${isQuestionCarousel}`);

		try {
			const actionLabel = isQuestionCarousel
				? localize('openChatAction', "Open Session")
				: localize('allowAction', "Allow");

			const result = await this._hostService.showToast({
				title: this._sanitizeOSToastText(notificationTitle),
				body: this._getNotificationBody(sessionResource, info, isQuestionCarousel),
				actions: [actionLabel],
			}, cts.token);

			if (result.actionIndex === 0 && !isQuestionCarousel && this._confirmAllow(sessionResource)) {
				consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): result → ${result}`);
				return; // skip focusing/opening chat if we successfully confirmed the tool invocation from the toast action
			}

			if (result.clicked || typeof result.actionIndex === 'number') {
				await this._hostService.focus(targetWindow, { mode: FocusMode.Force });

				const widget = await this._chatWidgetService.openSession(sessionResource);
				consoleObservableLogger.debug(`_notifyIfNeeded(sessionResource=${sessionResource},info=${info}): widget → ${widget}`);
				widget?.focusInput();
			}
		} finally {
			this._clearNotification(sessionResource);
		}
	}

	private _confirmAllow(sessionResource: URI): boolean {
		const model = this._chatService.getSession(sessionResource);
		consoleObservableLogger.debug(`_confirmAllow(sessionResource=${sessionResource}): model → ${model}`);
		const lastResponse = model?.lastRequest?.response;
		if (!lastResponse) {
			consoleObservableLogger.debug(`>>> Entering _confirmAllow(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _confirmAllow(sessionResource=${sessionResource})`);
			return false;
		}
		for (const part of lastResponse.response.value) {
			const state = part.kind === 'toolInvocation' ? part.state.get() : undefined;
			if (state?.type === IChatToolInvocation.StateKind.WaitingForConfirmation || state?.type === IChatToolInvocation.StateKind.WaitingForPostApproval) {
				state.confirm({ type: ToolConfirmKind.UserAction });
				return true;
			}
		}
		return false;
	}

	private _getNotificationBody(sessionResource: URI, info: IChatRequestNeedsInputInfo, isQuestionCarousel: boolean): string {
		if (isQuestionCarousel) {
			consoleObservableLogger.debug(`>>> Entering _getNotificationBody(sessionResource=${sessionResource},info=${info},isQuestionCarousel=${isQuestionCarousel})`);
			consoleObservableLogger.debug(`<<< Exiting _getNotificationBody(sessionResource=${sessionResource},info=${info},isQuestionCarousel=${isQuestionCarousel})`);
			return localize('questionCarouselDetail', "Questions need your input.");
		}
		const terminalCommand = this._getPendingTerminalCommand(sessionResource);
		consoleObservableLogger.debug(`_getNotificationBody(sessionResource=${sessionResource},info=${info},isQuestionCarousel=${isQuestionCarousel}): terminalCommand → ${terminalCommand}`);
		if (terminalCommand) {
			return this._sanitizeOSToastText(terminalCommand);
		}
		if (info.detail) {
			return this._sanitizeOSToastText(info.detail);
		}
		return localize('notificationDetail', "Approval needed to continue.");
	}

	private _getPendingTerminalCommand(sessionResource: URI): string | undefined {
		const model = this._chatService.getSession(sessionResource);
		consoleObservableLogger.debug(`_getPendingTerminalCommand(sessionResource=${sessionResource}): model → ${model}`);
		const lastResponse = model?.lastRequest?.response;
		if (!lastResponse?.response?.value) {
			consoleObservableLogger.debug(`>>> Entering _getPendingTerminalCommand(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _getPendingTerminalCommand(sessionResource=${sessionResource})`);
			return undefined;
		}
		for (const part of lastResponse.response.value) {
			if (part.kind === 'toolInvocation' && part.toolSpecificData?.kind === 'terminal') {
				const state = part.state.get();
				if (state?.type !== IChatToolInvocation.StateKind.WaitingForConfirmation && state?.type !== IChatToolInvocation.StateKind.WaitingForPostApproval) {
					continue;
				}
				const terminalData = migrateLegacyTerminalToolSpecificData(part.toolSpecificData);
				consoleObservableLogger.debug(`_getPendingTerminalCommand(sessionResource=${sessionResource}): terminalData → ${terminalData}`);
				return terminalData.commandLine.forDisplay ?? terminalData.commandLine.userEdited ?? terminalData.commandLine.toolEdited ?? terminalData.commandLine.original;
			}
		}
		return undefined;
	}

	private _isQuestionCarouselPending(sessionResource: URI): boolean {
		const model = this._chatService.getSession(sessionResource);
		consoleObservableLogger.debug(`_isQuestionCarouselPending(sessionResource=${sessionResource}): model → ${model}`);
		const lastResponse = model?.lastRequest?.response;
		if (!lastResponse) {
			consoleObservableLogger.debug(`>>> Entering _isQuestionCarouselPending(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting _isQuestionCarouselPending(sessionResource=${sessionResource})`);
			return false;
		}
		return lastResponse.response.value.some(
			part => part.kind === 'questionCarousel' && !part.isUsed
		);
	}

	private _sanitizeOSToastText(text: string): string {
		consoleObservableLogger.debug(`>>> Entering _sanitizeOSToastText(text=${text})`);
		return text.replace(/`/g, '\''); // convert backticks to single quotes
	}

	private _clearNotification(sessionResource: URI): void {
		this._activeNotifications.deleteAndDispose(sessionResource);
	}
}
