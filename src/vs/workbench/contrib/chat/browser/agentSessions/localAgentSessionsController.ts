consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { coalesce } from '../../../../../base/common/arrays.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableResourceMap } from '../../../../../base/common/lifecycle.js';
import { ResourceMap, ResourceSet } from '../../../../../base/common/map.js';
import { equals } from '../../../../../base/common/objects.js';
import { autorun, observableSignalFromEvent } from '../../../../../base/common/observable.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { convertLegacyChatSessionTiming, IChatDetail, IChatService, IChatSessionTiming } from '../../common/chatService/chatService.js';
import { chatModelToChatDetail } from '../../common/chatService/chatServiceImpl.js';
import { ChatSessionStatus, IChatSessionItem, IChatSessionItemController, IChatSessionItemMetadata, IChatSessionItemsDelta, IChatSessionsService, localChatSessionType } from '../../common/chatSessionsService.js';
import { IChatModel } from '../../common/model/chatModel.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import { getInProgressSessionDescription } from '../chatSessions/chatSessionDescription.js';
import { chatResponseStateToSessionStatus, getSessionStatusForModel } from '../chatSessions/chatSessions.contribution.js';
import { Schemas } from '../../../../../base/common/network.js';

export class LocalAgentsSessionsController extends Disposable implements IChatSessionItemController, IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.localAgentsSessionsController';

	readonly chatSessionType = localChatSessionType;

	readonly _onDidChangeChatSessionItems = this._register(new Emitter<IChatSessionItemsDelta>());
	readonly onDidChangeChatSessionItems = this._onDidChangeChatSessionItems.event;

	private readonly _modelListeners = this._register(new DisposableResourceMap());

	private _isDisposed = false;

	constructor(
		@IChatService private readonly chatService: IChatService,
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(chatService=${chatService},chatSessionsService=${chatSessionsService})`);

		this._register(this.chatSessionsService.registerChatSessionItemController(this.chatSessionType, this));

		this.registerListeners();
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._isDisposed = true;
		super.dispose();
		consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
	}

	private _items = new ResourceMap<LocalChatSessionItem>();
	get items(): readonly IChatSessionItem[] {
		return Array.from(this._items.values());
	}

	async refresh(token: CancellationToken): Promise<void> {
		const newItems = await this.provideChatSessionItems(token);

		const newResources = new ResourceSet(newItems.map(i => i.resource));
		const addedOrUpdated: LocalChatSessionItem[] = [];
		const removed: URI[] = [];

		for (const item of newItems) {
			if (!this._items.has(item.resource)) {
				addedOrUpdated.push(item);
			}
		}
		for (const resource of this._items.keys()) {
			if (!newResources.has(resource)) {
				removed.push(resource);
			}
		}

		this._items.clear();
		for (const item of newItems) {
			this._items.set(item.resource, item);
		}

		if (addedOrUpdated.length > 0 || removed.length > 0) {
			this._onDidChangeChatSessionItems.fire({
				...(addedOrUpdated.length > 0 ? { addedOrUpdated } : undefined),
				...(removed.length > 0 ? { removed } : undefined),
			});
		}
	}

	private registerListeners(): void {
		const addModelListeners = async (model: IChatModel) => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			if (getChatSessionType(model.sessionResource) !== this.chatSessionType) {
				return;
			}
			consoleObservableLogger.debug(`>>> Entering addModelListeners(model=${model})`);

			await this.refresh(CancellationToken.None);
			if (this._isDisposed) {
				return;
			}

			this.tryUpdateLiveSessionItem(model);

			const requestChangeListener = model.lastRequestObs.map(last => last?.response && observableSignalFromEvent('chatSessions.modelRequestChangeListener', last.response.onDidChange));
			consoleObservableLogger.debug(`addModelListeners(model=${model}): requestChangeListener → ${requestChangeListener}`);
			const modelChangeListener = observableSignalFromEvent('chatSessions.modelChangeListener', model.onDidChange);
			consoleObservableLogger.debug(`addModelListeners(model=${model}): modelChangeListener → ${modelChangeListener}`);
			this._modelListeners.set(model.sessionResource, autorun(reader => {
				requestChangeListener.read(reader)?.read(reader);
				modelChangeListener.read(reader);

				this.tryUpdateLiveSessionItem(model);
			}));
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			consoleObservableLogger.debug(`<<< Exiting addModelListeners(model=${model})`);
		};
		consoleObservableLogger.info(`addModelListeners(model)=${model}: database operation took ${Date.now() - startTime} ms`);

		this._register(this.chatService.onDidCreateModel(model => addModelListeners(model)));
		for (const model of this.chatService.chatModels.get()) {
			addModelListeners(model);
		}

		this._register(this.chatService.onDidDisposeSession(e => {
			for (const sessionResource of e.sessionResources) {
				this._modelListeners.deleteAndDispose(sessionResource);
			}

			const removedSessionResources = e.sessionResources.filter(resource => getChatSessionType(resource) === this.chatSessionType);
			consoleObservableLogger.debug(`registerListeners(): removedSessionResources → ${removedSessionResources}`);
			if (removedSessionResources.length) {
				for (const resource of removedSessionResources) {
					this._items.delete(resource);
				}
				this._onDidChangeChatSessionItems.fire({ removed: removedSessionResources });
			}
		}));
	}

	private async tryUpdateLiveSessionItem(model: IChatModel): Promise<void> {
		const updated = this.toChatSessionItem(await chatModelToChatDetail(model));
		consoleObservableLogger.debug(`tryUpdateLiveSessionItem(model=${model}): updated → ${updated}`);
		if (!updated) {
			consoleObservableLogger.debug(`>>> Entering tryUpdateLiveSessionItem(model=${model})`);
			// The session no longer qualifies as a list item (e.g. it has no requests
			// yet, or its requests were removed). Drop any stale item we were showing.
			if (this._items.has(model.sessionResource)) {
				this._items.delete(model.sessionResource);
				this._onDidChangeChatSessionItems.fire({ removed: [model.sessionResource] });
			}
			consoleObservableLogger.debug(`<<< Exiting tryUpdateLiveSessionItem(model=${model})`);
			return;
		}

		const existing = this._items.get(updated.resource);
		consoleObservableLogger.debug(`tryUpdateLiveSessionItem(model=${model}): existing → ${existing}`);
		if (existing?.isEqual(updated)) {
			return;
		}

		this._items.set(updated.resource, updated);
		this._onDidChangeChatSessionItems.fire({ addedOrUpdated: [updated] });
	}

	private async provideChatSessionItems(token: CancellationToken): Promise<LocalChatSessionItem[]> {
		const sessions: LocalChatSessionItem[] = [];
		const sessionsByResource = new ResourceSet();

		for (const sessionDetail of await this.chatService.getLiveSessionItems()) {
			const editorSession = this.toChatSessionItem(sessionDetail);
			if (!editorSession) {
				continue;
			}

			sessionsByResource.add(sessionDetail.sessionResource);
			sessions.push(editorSession);
		}

		if (!token.isCancellationRequested) {
			const history = await this.getHistoryItems();
			sessions.push(...history.filter(historyItem => !sessionsByResource.has(historyItem.resource)));
		}

		return sessions;
	}

	private async getHistoryItems(): Promise<LocalChatSessionItem[]> {
		try {
			const historyItems = await this.chatService.getHistorySessionItems();
			consoleObservableLogger.debug(`getHistoryItems(): historyItems → ${historyItems}`);

			return coalesce(historyItems.map(history => this.toChatSessionItem(history)));
		} catch (error) {
			consoleObservableLogger.debug('>>> Entering getHistoryItems()');
			consoleObservableLogger.debug('<<< Exiting getHistoryItems()');
			return [];
		}
	}

	private toChatSessionItem(chat: IChatDetail): LocalChatSessionItem | undefined {
		const model = this.chatService.getSession(chat.sessionResource);
		consoleObservableLogger.debug(`toChatSessionItem(chat=${chat}): model → ${model}`);

		if (model) {
			consoleObservableLogger.debug(`>>> Entering toChatSessionItem(chat=${chat})`);
			if (!model.hasRequests) {
				return undefined; // ignore sessions without requests
			consoleObservableLogger.debug(`<<< Exiting toChatSessionItem(chat=${chat})`);
			}
		} else if (chat.isActive) {
			// Sessions that are active but don't have a chat model are ultimately untitled with no requests
			return undefined;
		}

		return new LocalChatSessionItem(chat, model);
	}
}

class LocalChatSessionItem implements IChatSessionItem {
	readonly resource: URI;
	readonly iconPath = Codicon.chatSparkle;

	readonly label: string;
	readonly description: string | undefined;
	readonly status: ChatSessionStatus | undefined;
	readonly timing: IChatSessionTiming;
	readonly changes: IChatSessionItem['changes'];
	readonly metadata: IChatSessionItemMetadata | undefined;

	constructor(chatDetail: IChatDetail, model: IChatModel | undefined) {
		consoleObservableLogger.debug(`>>> Entering constructor(chatDetail=${chatDetail},model=${model})`);
		this.resource = chatDetail.sessionResource;
		this.label = chatDetail.title;
		this.description = model ? getInProgressSessionDescription(model) : undefined;
		consoleObservableLogger.debug(`constructor(chatDetail=${chatDetail},model=${model}): this.resource → ${this.resource}`);
		this.status = (model && getSessionStatusForModel(model)) ?? chatResponseStateToSessionStatus(chatDetail.lastResponseState);
		this.timing = convertLegacyChatSessionTiming(chatDetail.timing);
		this.changes = chatDetail.stats ? {
			insertions: chatDetail.stats.added,
			deletions: chatDetail.stats.removed,
			files: chatDetail.stats.fileCount,
		} : undefined;
		consoleObservableLogger.debug(`constructor(chatDetail=${chatDetail},model=${model}): this.label → ${this.label}`);
		const workingDirectoryPath = chatDetail.workingDirectory?.scheme === Schemas.file ? chatDetail.workingDirectory.fsPath : undefined;
		this.metadata = workingDirectoryPath ? { workingDirectoryPath: workingDirectoryPath } : undefined;
		consoleObservableLogger.debug(`constructor(chatDetail=${chatDetail},model=${model}): this.metadata → ${this.metadata}`);
	}

	isEqual(other: LocalChatSessionItem): boolean {
		consoleObservableLogger.debug(`>>> Entering isEqual(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting isEqual(other=${other})`);
		return isEqual(this.resource, other.resource)
			&& this.label === other.label
			&& this.description === other.description
			&& this.status === other.status
			&& this.timing.created === other.timing.created
			&& this.timing.lastRequestStarted === other.timing.lastRequestStarted
			&& this.timing.lastRequestEnded === other.timing.lastRequestEnded
			&& equals(this.changes, other.changes);
	}
}
