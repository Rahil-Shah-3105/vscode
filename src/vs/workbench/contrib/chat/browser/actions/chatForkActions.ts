/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { revive } from '../../../../../base/common/marshalling.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ChatContextKeyExprs, ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { IChatService, ResponseModelState } from '../../common/chatService/chatService.js';
import type { ISerializableChatData } from '../../common/model/chatModel.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { isChatTreeItem, isRequestVM, isResponseVM } from '../../common/model/chatViewModel.js';
import { IChatSessionRequestHistoryItem, IChatSessionsService } from '../../common/chatSessionsService.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import { CHAT_CATEGORY } from './chatActions.js';
import { ChatTreeItem, ChatViewPaneTarget, IChatWidgetService } from '../chat.js';

export const ForkConversationActionId = 'workbench.action.chat.forkConversation';

export class ForkConversationAction extends Action2 {
	constructor() {
		super({
			id: ForkConversationActionId,
			title: localize2('chat.forkConversation.label', "Fork Conversation"),
			tooltip: localize2('chat.forkConversation.tooltip', "Fork conversation from this point"),
			f1: false,
			category: CHAT_CATEGORY,
			icon: Codicon.repoForked,
			precondition: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.readOnly.negate()),
			menu: [
				{
					id: MenuId.ChatMessageCheckpoint,
					group: 'navigation',
					order: 3,
					when: ContextKeyExpr.and(
						ChatContextKeys.isRequest,
						ChatContextKeys.isFirstRequest.negate(),
						ContextKeyExpr.or(
							ContextKeyExpr.or(ChatContextKeys.lockedToCodingAgent.negate(), ChatContextKeyExprs.isAgentHostSession),
							ChatContextKeys.chatSessionSupportsFork
						),
						ChatContextKeys.readOnly.negate()
					)
				}
			]
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor, ...args: unknown[]) {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
		const chatWidgetService = accessor.get(IChatWidgetService);
		const instantiationService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatWidgetService → ${chatWidgetService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): instantiationService → ${instantiationService}`);
		const chatService = accessor.get(IChatService);
		const chatSessionsService = accessor.get(IChatSessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatService → ${chatService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatSessionsService → ${chatSessionsService}`);
		const forkedTitlePrefix = localize('chat.forked.titlePrefix', "Forked: ");

		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): forkedTitlePrefix → ${forkedTitlePrefix}`);
		// When invoked via /fork slash command, args[0] is a URI (sessionResource).
		// Fork at the last request in that session.
		if (URI.isUri(args[0])) {
			const sourceSessionResource = args[0];

			// Check if this is a contributed session that supports forking
			const contentProviderSchemes = chatSessionsService.getContentProviderSchemes();
			if (contentProviderSchemes.includes(getChatSessionType(sourceSessionResource))) {
				if (await this._tryForkAsChat(instantiationService, sourceSessionResource, undefined)) {
					return;
				}
				return await this.forkContributedChatSession(sourceSessionResource, undefined, false, chatSessionsService, instantiationService);
			}

			const chatModel = chatService.getSession(sourceSessionResource);
			if (!chatModel) {
				return;
			}

			const serializedData = chatModel.toJSON();
			if (serializedData.requests.length === 0) {
				return;
			}

			const cleanData = revive(JSON.parse(JSON.stringify(serializedData))) as ISerializableChatData;
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): cleanData → ${cleanData}`);
			cleanData.sessionId = generateUuid();
			const forkTimestamp = Date.now();
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): forkTimestamp → ${forkTimestamp}`);
			cleanData.creationDate = forkTimestamp;
			cleanData.customTitle = chatModel.title.startsWith(forkedTitlePrefix)
				? chatModel.title
				: localize('chat.forked.title', "Forked: {0}", chatModel.title);
			for (const [index, req] of cleanData.requests.entries()) {
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): cleanData.creationDate → ${cleanData.creationDate}`);
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): req.shouldBeRemovedOnSend → ${req.shouldBeRemovedOnSend}`);
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): req.isHidden → ${req.isHidden}`);
				req.shouldBeRemovedOnSend = undefined;
				req.isHidden = undefined;
				// Generate fresh IDs so the tree doesn't reuse stale DOM from the source session
				req.requestId = generateUuid();
				req.responseId = req.responseId ? generateUuid() : undefined;
				req.timestamp = forkTimestamp + index;
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): req.timestamp → ${req.timestamp}`);
				if (req.response) {
					req.modelState = { value: ResponseModelState.Complete, completedAt: forkTimestamp + index };
					consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): req.modelState → ${req.modelState}`);
				}
			}

			const modelRef = chatService.loadSessionFromData(cleanData, 'ChatForkActions#forkCleanSession');

			// Defer navigation until after the slash command flow completes.
			const newSessionResource = modelRef.object.sessionResource;
			setTimeout(async () => {
				try {
					await this._openForkedSession(instantiationService, chatModel.sessionResource, newSessionResource);
				} finally {
					modelRef.dispose();
				}
			}, 0);
			return;
		}

		// When invoked from the checkpoint menu, args[0] is a ChatTreeItem.
		const arg = args[0] as { element?: unknown; context?: unknown; item?: unknown } | undefined;
		let item: ChatTreeItem | undefined = isChatTreeItem(arg)
			? arg
			: isChatTreeItem(arg?.element)
				? arg.element
				: isChatTreeItem(arg?.context)
					? arg.context
					: isChatTreeItem(arg?.item)
						? arg.item
						: undefined;
		const widget = (item && chatWidgetService.getWidgetBySessionResource(item.sessionResource)) || chatWidgetService.lastFocusedWidget;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): widget → ${widget}`);
		if (!isResponseVM(item) && !isRequestVM(item)) {
			item = widget?.getFocus();
		}

		if (!item) {
			return;
		}

		const sessionResource = widget?.viewModel?.sessionResource ?? (isChatTreeItem(item) ? item.sessionResource : undefined);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): sessionResource → ${sessionResource}`);
		if (!sessionResource) {
			return;
		}

		// Get all requests and find the target request index
		const targetRequestId = isRequestVM(item) ? item.id : isResponseVM(item) ? item.requestId : undefined;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): targetRequestId → ${targetRequestId}`);
		if (!targetRequestId) {
			return;
		}

		// Check if this is a contributed session that supports forking
		const contentProviderSchemes = chatSessionsService.getContentProviderSchemes();
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): contentProviderSchemes → ${contentProviderSchemes}`);
		if (contentProviderSchemes.includes(getChatSessionType(sessionResource))) {
			const contributedSession = await chatSessionsService.getOrCreateChatSession(sessionResource, CancellationToken.None);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): contributedSession → ${contributedSession}`);
			let request = contributedSession.history.find((entry): entry is IChatSessionRequestHistoryItem => entry.type === 'request' && entry.id === targetRequestId);
			if (!request) {
				const chatModel = chatService.getSession(sessionResource);
				const serializedData = chatModel?.toJSON();
				for (const [, entry] of serializedData?.requests.entries() ?? []) {
					if (entry.requestId === targetRequestId) {
						request = {
							id: entry.requestId,
							type: 'request',
							prompt: typeof entry.message === 'string' ? entry.message : entry.message.text,
							participant: entry.agent?.id ?? '',
							variableData: entry.variableData,
							modelId: entry.modelId,
						};
						break;
					}
				}
			}
			if (await this._tryForkAsChat(instantiationService, sessionResource, request)) {
				return;
			}
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): request → ${request}`);
			return await this.forkContributedChatSession(sessionResource, request, true, chatSessionsService, instantiationService);
		}

		const chatModel = chatService.getSession(sessionResource);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatModel → ${chatModel}`);
		if (!chatModel) {
			return;
		}

		// Export the full session data and truncate to include only requests up to and including the target
		const serializedData = chatModel.toJSON();
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): serializedData → ${serializedData}`);
		const isRequestItem = isRequestVM(item);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): isRequestItem → ${isRequestItem}`);
		let targetIndex = -1;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): targetIndex → ${targetIndex}`);
		if (widget?.viewModel) {
			let requestIndex = -1;
			for (const entry of widget.viewModel.getItems()) {
				if (isRequestVM(entry)) {
					requestIndex += 1;
				}
				if (entry.id === item?.id) {
					targetIndex = isRequestVM(entry) ? Math.max(0, requestIndex - 1) : requestIndex;
					break;
				}
			}
		}
		if (targetIndex < 0) {
			const requestIndex = chatModel.getRequests().findIndex(r => r.id === targetRequestId);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): requestIndex → ${requestIndex}`);
			targetIndex = isRequestItem ? Math.max(0, requestIndex - 1) : requestIndex;
		}
		if (targetIndex < 0) {
			return;
		}

		const forkedData = revive(JSON.parse(JSON.stringify({
			...serializedData,
			requests: serializedData.requests.slice(0, targetIndex + 1),
		}))) as ISerializableChatData;
		forkedData.sessionId = generateUuid();
		const forkedTimestamp = Date.now();
		forkedData.creationDate = forkedTimestamp;
		forkedData.customTitle = chatModel.title.startsWith(forkedTitlePrefix)
			? chatModel.title
			: localize('chat.forked.title', "Forked: {0}", chatModel.title);
		for (const [index, req] of forkedData.requests.entries()) {
			req.shouldBeRemovedOnSend = undefined;
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): forkedTimestamp → ${forkedTimestamp}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): forkedData.creationDate → ${forkedData.creationDate}`);
			req.isHidden = undefined;
			// Generate fresh IDs so the tree doesn't reuse stale DOM from the source session
			req.requestId = generateUuid();
			req.responseId = req.responseId ? generateUuid() : undefined;
			req.timestamp = forkedTimestamp + index;
			if (req.response) {
				req.modelState = { value: ResponseModelState.Complete, completedAt: forkedTimestamp + index };
			}
		}

		const modelRef = chatService.loadSessionFromData(forkedData, 'ChatForkActions#forkSession');
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): modelRef → ${modelRef}`);

		if (!modelRef) {
			return;
		}

		// Navigate to the new session in the chat view pane
		try {
			const newSessionResource = modelRef.object.sessionResource;
			await this._openForkedSession(instantiationService, chatModel.sessionResource, newSessionResource);
		} finally {
			modelRef.dispose();
		}
	}

	protected async _openForkedSession(instantiationService: IInstantiationService, parentSessionResource: URI, forkedSessionResource: URI): Promise<void> {
		await instantiationService.invokeFunction(async accessor => {
			consoleObservableLogger.debug(`>>> Entering _openForkedSession(instantiationService=${instantiationService},parentSessionResource=${parentSessionResource},forkedSessionResource=${forkedSessionResource})`);
			const chatWidgetService = accessor.get(IChatWidgetService);
			consoleObservableLogger.debug(`<<< Exiting _openForkedSession(instantiationService=${instantiationService},parentSessionResource=${parentSessionResource},forkedSessionResource=${forkedSessionResource})`);
			await chatWidgetService.openSession(forkedSessionResource, ChatViewPaneTarget);
		});
	}

	/**
	 * Hook for surfaces (the Agents window) that prefer to fork a multi-chat
	 * session into a new peer chat in the same session rather than a brand-new
	 * session. Returns `true` when it fully handled the fork; the default
	 * implementation does nothing and returns `false`, so the standard
	 * session-creating fork path runs.
	 */
	protected async _tryForkAsChat(_instantiationService: IInstantiationService, _sourceSessionResource: URI, _request: IChatSessionRequestHistoryItem | undefined): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering _tryForkAsChat(_instantiationService=${_instantiationService},_sourceSessionResource=${_sourceSessionResource},_request=${_request})`);
		consoleObservableLogger.debug(`<<< Exiting _tryForkAsChat(_instantiationService=${_instantiationService},_sourceSessionResource=${_sourceSessionResource},_request=${_request})`);
		return false;
	}

	private pendingFork = new Map<string, Promise<void>>();

	private async forkContributedChatSession(sourceSessionResource: URI, request: IChatSessionRequestHistoryItem | undefined, openForkedSessionImmediately: boolean, chatSessionsService: IChatSessionsService, instantiationService: IInstantiationService) {
		consoleObservableLogger.debug(`>>> Entering forkContributedChatSession(sourceSessionResource=${sourceSessionResource},request=${request},openForkedSessionImmediately=${openForkedSessionImmediately},chatSessionsService=${chatSessionsService},instantiationService=${instantiationService})`);
		const pendingKey = `${sourceSessionResource.toString()}@${request?.id ?? 'full'}`;
		const pending = this.pendingFork.get(pendingKey);
		consoleObservableLogger.debug(`forkContributedChatSession(sourceSessionResource=${sourceSessionResource},request=${request},openForkedSessionImmediately=${openForkedSessionImmediately},chatSessionsService=${chatSessionsService},instantiationService=${instantiationService}): pendingKey → ${pendingKey}`);
		consoleObservableLogger.debug(`forkContributedChatSession(sourceSessionResource=${sourceSessionResource},request=${request},openForkedSessionImmediately=${openForkedSessionImmediately},chatSessionsService=${chatSessionsService},instantiationService=${instantiationService}): pending → ${pending}`);
		if (pending) {
			consoleObservableLogger.debug(`<<< Exiting forkContributedChatSession(sourceSessionResource=${sourceSessionResource},request=${request},openForkedSessionImmediately=${openForkedSessionImmediately},chatSessionsService=${chatSessionsService},instantiationService=${instantiationService})`);
			return pending;
		}

		const forkPromise = (async () => {
			const cts = new CancellationTokenSource();
			consoleObservableLogger.debug(`forkContributedChatSession(sourceSessionResource=${sourceSessionResource},request=${request},openForkedSessionImmediately=${openForkedSessionImmediately},chatSessionsService=${chatSessionsService},instantiationService=${instantiationService}): cts → ${cts}`);
			try {
				const forkedItem = await chatSessionsService.forkChatSession(sourceSessionResource, request, cts.token);
				consoleObservableLogger.debug(`forkContributedChatSession(sourceSessionResource=${sourceSessionResource},request=${request},openForkedSessionImmediately=${openForkedSessionImmediately},chatSessionsService=${chatSessionsService},instantiationService=${instantiationService}): forkedItem → ${forkedItem}`);
				const open = () => this._openForkedSession(instantiationService, sourceSessionResource, forkedItem.resource);
				if (openForkedSessionImmediately) {
					await open();
				} else {
					setTimeout(open, 0);
				}
			} finally {
				cts.dispose();
			}
		})();

		this.pendingFork.set(pendingKey, forkPromise);
		try {
			await forkPromise;
		} finally {
			this.pendingFork.delete(pendingKey);
		}
	}
}
