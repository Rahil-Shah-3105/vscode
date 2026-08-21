consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { IMarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, dispose } from '../../../../../base/common/lifecycle.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { IObservable } from '../../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IChatRequestVariableEntry } from '../attachments/chatVariableEntries.js';
import { ChatAgentVoteDirection, ChatRequestQueueKind, IChatCodeCitation, IChatContentReference, IChatDisabledClaudeHooksPart, IChatFollowup, IChatMcpAuthenticationRequired, IChatMcpServersStarting, IChatMcpServersStartingSlow, IChatPlanReview, IChatProgressMessage, IChatQuestionCarousel, IChatResponseErrorDetails, IChatTask, IChatUsage, IChatUsedContext } from '../chatService/chatService.js';
import { getFullyQualifiedId, IChatAgentCommand, IChatAgentData, IChatAgentNameService, IChatAgentResult } from '../participants/chatAgents.js';
import { IParsedChatRequest } from '../requestParser/chatParserTypes.js';
import { IChatModel, IChatProgressRenderableResponseContent, IChatRequestDisablement, IChatRequestModel, IChatResponseModel, IChatTextEditGroup, IResponse } from './chatModel.js';
import { ChatStreamStatsTracker, IChatStreamStats } from './chatStreamStats.js';
import { countWords } from './chatWordCounter.js';

export function isRequestVM(item: unknown): item is IChatRequestViewModel {
	consoleObservableLogger.debug(`>>> Entering isRequestVM(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting isRequestVM(item=${item})`);
	return !!item && typeof item === 'object' && 'message' in item;
}

export function isResponseVM(item: unknown): item is IChatResponseViewModel {
	consoleObservableLogger.debug(`>>> Entering isResponseVM(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting isResponseVM(item=${item})`);
	return !!item && typeof (item as IChatResponseViewModel).setVote !== 'undefined';
}

export function isPendingDividerVM(item: unknown): item is IChatPendingDividerViewModel {
	consoleObservableLogger.debug(`>>> Entering isPendingDividerVM(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting isPendingDividerVM(item=${item})`);
	return !!item && typeof item === 'object' && (item as IChatPendingDividerViewModel).kind === 'pendingDivider';
}

interface IChatViewModelItemWithPendingState {
	readonly id: string;
	readonly kind?: string;
	readonly pendingKind?: ChatRequestQueueKind;
}

function isPendingChatViewModelItem(item: IChatViewModelItemWithPendingState): boolean {
	consoleObservableLogger.debug(`>>> Entering isPendingChatViewModelItem(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting isPendingChatViewModelItem(item=${item})`);
	return item.kind === 'pendingDivider' || item.pendingKind !== undefined;
}

/**
 * The active response that content streams into: the last non-pending item, ignoring
 * trailing queued/steering rows (and their dividers). Falls back to the last item when
 * everything is pending.
 */
export function getStickyScrollTargetItem<T extends IChatViewModelItemWithPendingState>(items: readonly T[]): T | undefined {
	for (let i = items.length - 1; i >= 0; i--) {
		const item = items[i];
		if (!isPendingChatViewModelItem(item)) {
			return item;
		}
	}
	return items.at(-1);
}

export function isChatTreeItem(item: unknown): item is IChatRequestViewModel | IChatResponseViewModel {
	consoleObservableLogger.debug(`>>> Entering isChatTreeItem(item=${item})`);
	consoleObservableLogger.debug(`<<< Exiting isChatTreeItem(item=${item})`);
	return isRequestVM(item) || isResponseVM(item);
}

export function assertIsResponseVM(item: unknown): asserts item is IChatResponseViewModel {
	if (!isResponseVM(item)) {
		consoleObservableLogger.debug(`>>> Entering assertIsResponseVM(item=${item})`);
		consoleObservableLogger.debug(`<<< Exiting assertIsResponseVM(item=${item})`);
		throw new Error('Expected item to be IChatResponseViewModel');
	}
}

export type IChatViewModelChangeEvent = IChatAddRequestEvent | IChangePlaceholderEvent | IChatSessionInitEvent | IChatSetHiddenEvent | null;

export interface IChatAddRequestEvent {
	kind: 'addRequest';
}

export interface IChangePlaceholderEvent {
	kind: 'changePlaceholder';
}

export interface IChatSessionInitEvent {
	kind: 'initialize';
}

export interface IChatSetHiddenEvent {
	kind: 'setHidden';
}

export interface IChatViewModel {
	readonly model: IChatModel;
	readonly sessionResource: URI;
	readonly onDidDisposeModel: Event<void>;
	readonly onDidChange: Event<IChatViewModelChangeEvent>;
	readonly inputPlaceholder?: string;
	getItems(): (IChatRequestViewModel | IChatResponseViewModel | IChatPendingDividerViewModel)[];
	setInputPlaceholder(text: string): void;
	resetInputPlaceholder(): void;
	editing?: IChatRequestViewModel;
	setEditing(editing: IChatRequestViewModel): void;
}

export interface IChatRequestViewModel {
	readonly id: string;
	readonly sessionResource: URI;
	/** This ID updates every time the underlying data changes */
	readonly dataId: string;
	readonly username: string;
	readonly avatarIcon?: URI | ThemeIcon;
	readonly message: IParsedChatRequest | IChatFollowup;
	readonly messageText: string;
	readonly attempt: number;
	readonly variables: readonly IChatRequestVariableEntry[];
	currentRenderedHeight: number | undefined;
	readonly contentReferences?: ReadonlyArray<IChatContentReference>;
	readonly confirmation?: string;
	readonly shouldBeRemovedOnSend: IChatRequestDisablement | undefined;
	readonly isHiddenFromTranscript: boolean;
	readonly isComplete: boolean;
	readonly isCompleteAddedRequest: boolean;
	readonly isTerminalCommand: boolean;
	readonly slashCommand: IChatAgentCommand | undefined;
	readonly agentOrSlashCommandDetected: boolean;
	readonly shouldBeBlocked: IObservable<boolean>;
	readonly attachedContext?: readonly IChatRequestVariableEntry[];
	readonly modelId?: string;
	readonly resolvedModelId?: string;
	readonly timestamp: number;
	readonly requestTimestamp: number | undefined;
	/** The kind of pending request, or undefined if not pending */
	readonly pendingKind?: ChatRequestQueueKind;
	readonly isSystemInitiated?: boolean;
	readonly systemInitiatedLabel?: string;
	readonly origin?: IChatRequestModel['origin'];
}

export interface IChatResponseMarkdownRenderData {
	renderedWordCount: number;
	lastRenderTime: number;
	isFullyRendered: boolean;
	originalMarkdown: IMarkdownString;
}

export interface IChatResponseMarkdownRenderData2 {
	renderedWordCount: number;
	lastRenderTime: number;
	isFullyRendered: boolean;
	originalMarkdown: IMarkdownString;
}

export interface IChatProgressMessageRenderData {
	progressMessage: IChatProgressMessage;

	/**
	 * Indicates whether this is part of a group of progress messages that are at the end of the response.
	 * (Not whether this particular item is the very last one in the response).
	 * Need to re-render and add to partsToRender when this changes.
	 */
	isAtEndOfResponse: boolean;

	/**
	 * Whether this progress message the very last item in the response.
	 * Need to re-render to update spinner vs check when this changes.
	 */
	isLast: boolean;
}

export interface IChatTaskRenderData {
	task: IChatTask;
	isSettled: boolean;
	progressLength: number;
}

export interface IChatResponseRenderData {
	renderedParts: IChatRendererContent[];

	renderedWordCount: number;
	lastRenderTime: number;
}

/**
 * Content type for references used during rendering, not in the model
 */
export interface IChatReferences {
	references: ReadonlyArray<IChatContentReference>;
	kind: 'references';
}

/**
 * Content type for the "Working" progress message
 */
export interface IChatWorkingProgress {
	kind: 'working';
	content?: IMarkdownString;
}


/**
 * Content type for citations used during rendering, not in the model
 */
export interface IChatCodeCitations {
	citations: ReadonlyArray<IChatCodeCitation>;
	kind: 'codeCitations';
}

export interface IChatErrorDetailsPart {
	kind: 'errorDetails';
	errorDetails: IChatResponseErrorDetails;
	isLast: boolean;
}

export interface IChatChangesSummaryPart {
	readonly kind: 'changesSummary';
	readonly requestId: string;
	readonly sessionResource: URI;
}

export interface IChatTurnPillsPart {
	readonly kind: 'turnPills';
	readonly requestId: string;
	readonly sessionResource: URI;
	readonly isLastTurn: boolean;
}

/**
 * Type for content parts rendered by IChatListRenderer (not necessarily in the model)
 */
export type IChatRendererContent = IChatProgressRenderableResponseContent | IChatReferences | IChatCodeCitations | IChatErrorDetailsPart | IChatChangesSummaryPart | IChatWorkingProgress | IChatMcpServersStarting | IChatMcpAuthenticationRequired | IChatMcpServersStartingSlow | IChatQuestionCarousel | IChatPlanReview | IChatDisabledClaudeHooksPart | IChatTurnPillsPart;

export interface IChatResponseViewModel {
	readonly model: IChatResponseModel;
	readonly id: string;
	readonly session: IChatViewModel;
	readonly sessionResource: URI;
	/** This ID updates every time the underlying data changes */
	readonly dataId: string;
	/** The ID of the associated IChatRequestViewModel */
	readonly requestId: string;
	readonly username: string;
	readonly agent?: IChatAgentData;
	readonly slashCommand?: IChatAgentCommand;
	readonly agentOrSlashCommandDetected: boolean;
	readonly response: IResponse;
	readonly usedContext: IChatUsedContext | undefined;
	readonly contentReferences: ReadonlyArray<IChatContentReference>;
	readonly codeCitations: ReadonlyArray<IChatCodeCitation>;
	readonly progressMessages: ReadonlyArray<IChatProgressMessage>;
	readonly isComplete: boolean;
	readonly isCanceled: boolean;
	readonly isStale: boolean;
	readonly vote: ChatAgentVoteDirection | undefined;
	readonly replyFollowups?: IChatFollowup[];
	readonly errorDetails?: IChatResponseErrorDetails;
	readonly result?: IChatAgentResult;
	readonly contentUpdateTimings?: IChatStreamStats;
	readonly confirmationAdjustedTimestamp: IObservable<number>;
	readonly usageObs: IObservable<IChatUsage | undefined>;
	readonly completionTokenCountObs: IObservable<number | undefined>;
	readonly shouldBeRemovedOnSend: IChatRequestDisablement | undefined;
	readonly isHiddenFromTranscript: boolean;
	readonly isCompleteAddedRequest: boolean;
	readonly isTerminalCommand: boolean;
	renderData?: IChatResponseRenderData;
	currentRenderedHeight: number | undefined;
	setVote(vote: ChatAgentVoteDirection): void;
	usedReferencesExpanded?: boolean;
	vulnerabilitiesListExpanded: boolean;
	setEditApplied(edit: IChatTextEditGroup, editCount: number): void;
	readonly shouldBeBlocked: IObservable<boolean>;
}

export interface IChatPendingDividerViewModel {
	readonly kind: 'pendingDivider';
	readonly id: string; // e.g., 'pending-divider-steering' or 'pending-divider-queued'
	readonly sessionResource: URI;
	readonly isComplete: true;
	readonly dividerKind: ChatRequestQueueKind;
	readonly isSystemInitiated?: boolean;
	currentRenderedHeight: number | undefined;
}

export interface IChatViewModelOptions {
	/**
	 * Maximum number of items to return from getItems().
	 * When set, only the last N items are returned (most recent request/response pairs).
	 */
	readonly maxVisibleItems?: number;
}

export class ChatViewModel extends Disposable implements IChatViewModel {

	private readonly _onDidDisposeModel = this._register(new Emitter<void>());
	readonly onDidDisposeModel = this._onDidDisposeModel.event;

	private readonly _onDidChange = this._register(new Emitter<IChatViewModelChangeEvent>());
	readonly onDidChange = this._onDidChange.event;

	private readonly _items: (ChatRequestViewModel | ChatResponseViewModel)[] = [];

	private _inputPlaceholder: string | undefined = undefined;
	get inputPlaceholder(): string | undefined {
		return this._inputPlaceholder;
	}

	get model(): IChatModel {
		consoleObservableLogger.debug('<<< Exiting model()');
		return this._model;
	}

	setInputPlaceholder(text: string): void {
		consoleObservableLogger.debug(`>>> Entering setInputPlaceholder(text=${text})`);
		this._inputPlaceholder = text;
		this._onDidChange.fire({ kind: 'changePlaceholder' });
		consoleObservableLogger.debug(`setInputPlaceholder(text=${text}): this._inputPlaceholder → ${this._inputPlaceholder}`);
	}

	resetInputPlaceholder(): void {
		consoleObservableLogger.debug('>>> Entering resetInputPlaceholder()');
		this._inputPlaceholder = undefined;
		this._onDidChange.fire({ kind: 'changePlaceholder' });
		consoleObservableLogger.debug(`resetInputPlaceholder(): this._inputPlaceholder → ${this._inputPlaceholder}`);
	}

	get sessionResource(): URI {
		consoleObservableLogger.debug('<<< Exiting sessionResource()');
		return this._model.sessionResource;
	}

	constructor(
		private readonly _model: IChatModel,
		private readonly _options: IChatViewModelOptions | undefined,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_model=${_model},_options=${_options},instantiationService=${instantiationService})`);

		_model.getRequests().forEach((request, i) => {
			const requestModel = this.instantiationService.createInstance(ChatRequestViewModel, request);
			consoleObservableLogger.debug(`constructor(_model=${_model},_options=${_options},instantiationService=${instantiationService}): requestModel → ${requestModel}`);
			this._items.push(requestModel);

			if (request.response) {
				this.onAddResponse(request.response);
			}
		});

		this._register(_model.onDidDispose(() => this._onDidDisposeModel.fire()));
		this._register(_model.onDidChangePendingRequests(() => this._onDidChange.fire(null)));
		this._register(_model.onDidChange(e => {
			if (e.kind === 'addRequest') {
				const requestModel = this.instantiationService.createInstance(ChatRequestViewModel, e.request);
				this._items.push(requestModel);

				if (e.request.response) {
					this.onAddResponse(e.request.response);
				}
			} else if (e.kind === 'addResponse') {
				this.onAddResponse(e.response);
			} else if (e.kind === 'removeRequest') {
				const requestIdx = this._items.findIndex(item => isRequestVM(item) && item.id === e.requestId);
				consoleObservableLogger.debug(`constructor(_model=${_model},_options=${_options},instantiationService=${instantiationService}): requestIdx → ${requestIdx}`);
				if (requestIdx >= 0) {
					this._items.splice(requestIdx, 1);
				}

				const responseIdx = e.responseId && this._items.findIndex(item => isResponseVM(item) && item.id === e.responseId);
				consoleObservableLogger.debug(`constructor(_model=${_model},_options=${_options},instantiationService=${instantiationService}): responseIdx → ${responseIdx}`);
				if (typeof responseIdx === 'number' && responseIdx >= 0) {
					const items = this._items.splice(responseIdx, 1);
					consoleObservableLogger.debug(`constructor(_model=${_model},_options=${_options},instantiationService=${instantiationService}): items → ${items}`);
					const item = items[0];
					if (item instanceof ChatResponseViewModel) {
						item.dispose();
					}
				}
			}

			const modelEventToVmEvent: IChatViewModelChangeEvent =
				e.kind === 'addRequest' ? { kind: 'addRequest' }
					: e.kind === 'initialize' ? { kind: 'initialize' }
						: e.kind === 'setHidden' ? { kind: 'setHidden' }
							: null;
			this._onDidChange.fire(modelEventToVmEvent);
			consoleObservableLogger.debug(`<<< Exiting constructor(_model=${_model},_options=${_options},instantiationService=${instantiationService})`);
		}));
	}

	private onAddResponse(responseModel: IChatResponseModel) {
		consoleObservableLogger.debug(`>>> Entering onAddResponse(responseModel=${responseModel})`);
		const response = this.instantiationService.createInstance(ChatResponseViewModel, responseModel, this);
		this._register(response.onDidChange(() => {
			return this._onDidChange.fire(null);
		}));
		this._items.push(response);
		consoleObservableLogger.debug(`onAddResponse(responseModel=${responseModel}): response → ${response}`);
	}

	getItems(): (IChatRequestViewModel | IChatResponseViewModel | IChatPendingDividerViewModel)[] {
		let items: (IChatRequestViewModel | IChatResponseViewModel | IChatPendingDividerViewModel)[] = this._items.filter((item) => {
			consoleObservableLogger.debug('>>> Entering getItems()');
			if (item.isHiddenFromTranscript || (item.shouldBeRemovedOnSend && !item.shouldBeRemovedOnSend.afterUndoStop)) {
				return false;
			}
			consoleObservableLogger.debug('<<< Exiting getItems()');
			return true;
		});
		if (this._options?.maxVisibleItems !== undefined && items.length > this._options.maxVisibleItems) {
			items = items.slice(-this._options.maxVisibleItems);
		}

		const pendingRequests = this._model.getPendingRequests().filter(pending => !pending.request.isHiddenFromTranscript);
		consoleObservableLogger.debug(`getItems(): pendingRequests → ${pendingRequests}`);
		if (pendingRequests.length > 0) {
			// Separate steering and queued requests
			const steeringRequests = pendingRequests.filter(p => p.kind === ChatRequestQueueKind.Steering);
			consoleObservableLogger.debug(`getItems(): steeringRequests → ${steeringRequests}`);
			const queuedRequests = pendingRequests.filter(p => p.kind === ChatRequestQueueKind.Queued);
			consoleObservableLogger.debug(`getItems(): queuedRequests → ${queuedRequests}`);

			// Add steering requests with their divider first
			if (steeringRequests.length > 0) {
				const isSystemInitiated = steeringRequests.every(p => p.request.isSystemInitiated);
				items.push({ kind: 'pendingDivider', id: 'pending-divider-steering', sessionResource: this._model.sessionResource, isComplete: true, dividerKind: ChatRequestQueueKind.Steering, isSystemInitiated, currentRenderedHeight: undefined });
				for (const pending of steeringRequests) {
					const requestVM = this.instantiationService.createInstance(ChatRequestViewModel, pending.request, pending.kind);
					items.push(requestVM);
					consoleObservableLogger.debug('>>> Entering isSystemInitiated()');
					consoleObservableLogger.debug('<<< Exiting isSystemInitiated()');
				}
			}

			// Add queued requests with their divider
			if (queuedRequests.length > 0) {
				items.push({ kind: 'pendingDivider', id: 'pending-divider-queued', sessionResource: this._model.sessionResource, isComplete: true, dividerKind: ChatRequestQueueKind.Queued, currentRenderedHeight: undefined });
				for (const pending of queuedRequests) {
					const requestVM = this.instantiationService.createInstance(ChatRequestViewModel, pending.request, pending.kind);
					consoleObservableLogger.debug(`getItems(): requestVM → ${requestVM}`);
					items.push(requestVM);
				}
			}
		}

		return items;
	}


	private _editing: IChatRequestViewModel | undefined = undefined;
	get editing(): IChatRequestViewModel | undefined {
		return this._editing;
	}

	setEditing(editing: IChatRequestViewModel | undefined): void {
		if (this.editing && editing && this.editing.id === editing.id) {
			consoleObservableLogger.debug(`>>> Entering setEditing(editing=${editing})`);
			return; // already editing this request
		}

		this._editing = editing;
		consoleObservableLogger.debug(`setEditing(editing=${editing}): this._editing → ${this._editing}`);
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		dispose(this._items.filter((item): item is ChatResponseViewModel => item instanceof ChatResponseViewModel));
		this._items.length = 0;
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class ChatRequestViewModel implements IChatRequestViewModel {
	get id() {
		consoleObservableLogger.debug('>>> Entering id()');
		consoleObservableLogger.debug('<<< Exiting id()');
		return this._model.id;
	}

	/**
	 * An ID that changes when the request should be re-rendered.
	 */
	get dataId() {
		consoleObservableLogger.debug('>>> Entering dataId()');
		consoleObservableLogger.debug('<<< Exiting dataId()');
		return `${this.id}_${this._model.version + (this._model.response?.isComplete ? 1 : 0)}`;
	}

	get sessionResource() {
		return this._model.session.sessionResource;
	}

	get username() {
		consoleObservableLogger.debug('>>> Entering username()');
		consoleObservableLogger.debug('<<< Exiting username()');
		return 'User';
	}

	get avatarIcon(): ThemeIcon {
		return Codicon.account;
	}

	get message() {
		consoleObservableLogger.debug('>>> Entering message()');
		consoleObservableLogger.debug('<<< Exiting message()');
		return this._model.message;
	}

	get messageText() {
		consoleObservableLogger.debug('>>> Entering messageText()');
		consoleObservableLogger.debug('<<< Exiting messageText()');
		return this.message.text;
	}

	get attempt() {
		consoleObservableLogger.debug('>>> Entering attempt()');
		consoleObservableLogger.debug('<<< Exiting attempt()');
		return this._model.attempt;
	}

	get variables() {
		consoleObservableLogger.debug('>>> Entering variables()');
		consoleObservableLogger.debug('<<< Exiting variables()');
		return this._model.variableData.variables;
	}

	get contentReferences() {
		consoleObservableLogger.debug('>>> Entering contentReferences()');
		consoleObservableLogger.debug('<<< Exiting contentReferences()');
		return this._model.response?.contentReferences;
	}

	get confirmation() {
		consoleObservableLogger.debug('>>> Entering confirmation()');
		consoleObservableLogger.debug('<<< Exiting confirmation()');
		return this._model.confirmation;
	}

	get isComplete() {
		consoleObservableLogger.debug('>>> Entering isComplete()');
		consoleObservableLogger.debug('<<< Exiting isComplete()');
		return this._model.response?.isComplete ?? false;
	}

	get isCompleteAddedRequest() {
		consoleObservableLogger.debug('>>> Entering isCompleteAddedRequest()');
		consoleObservableLogger.debug('<<< Exiting isCompleteAddedRequest()');
		return this._model.isCompleteAddedRequest;
	}

	get isTerminalCommand() {
		consoleObservableLogger.debug('>>> Entering isTerminalCommand()');
		consoleObservableLogger.debug('<<< Exiting isTerminalCommand()');
		return this._model.isTerminalCommand;
	}

	get shouldBeRemovedOnSend() {
		consoleObservableLogger.debug('>>> Entering shouldBeRemovedOnSend()');
		consoleObservableLogger.debug('<<< Exiting shouldBeRemovedOnSend()');
		return this._model.shouldBeRemovedOnSend;
	}

	get isHiddenFromTranscript() {
		consoleObservableLogger.debug('>>> Entering isHiddenFromTranscript()');
		consoleObservableLogger.debug('<<< Exiting isHiddenFromTranscript()');
		return this._model.isHiddenFromTranscript;
	}

	get shouldBeBlocked() {
		consoleObservableLogger.debug('>>> Entering shouldBeBlocked()');
		consoleObservableLogger.debug('<<< Exiting shouldBeBlocked()');
		return this._model.shouldBeBlocked;
	}

	get slashCommand(): IChatAgentCommand | undefined {
		consoleObservableLogger.debug('<<< Exiting slashCommand()');
		return this._model.response?.slashCommand;
	}

	get agentOrSlashCommandDetected(): boolean {
		consoleObservableLogger.debug('<<< Exiting agentOrSlashCommandDetected()');
		return this._model.response?.agentOrSlashCommandDetected ?? false;
	}

	currentRenderedHeight: number | undefined;

	get attachedContext() {
		consoleObservableLogger.debug('>>> Entering attachedContext()');
		consoleObservableLogger.debug('<<< Exiting attachedContext()');
		return this._model.attachedContext;
	}

	get modelId() {
		consoleObservableLogger.debug('>>> Entering modelId()');
		consoleObservableLogger.debug('<<< Exiting modelId()');
		return this._model.modelId;
	}

	get resolvedModelId() {
		consoleObservableLogger.debug('>>> Entering resolvedModelId()');
		const resolvedModel = this._model.response?.result?.metadata?.resolvedModel;
		consoleObservableLogger.debug('<<< Exiting resolvedModelId()');
		return typeof resolvedModel === 'string' ? resolvedModel : undefined;
	}

	get timestamp() {
		consoleObservableLogger.debug('>>> Entering timestamp()');
		consoleObservableLogger.debug('<<< Exiting timestamp()');
		return this._model.timestamp;
	}

	get requestTimestamp() {
		consoleObservableLogger.debug('>>> Entering requestTimestamp()');
		consoleObservableLogger.debug('<<< Exiting requestTimestamp()');
		return this._model.requestTimestamp;
	}

	get origin() {
		consoleObservableLogger.debug('>>> Entering origin()');
		consoleObservableLogger.debug('<<< Exiting origin()');
		return this._model.origin;
	}

	get pendingKind() {
		consoleObservableLogger.debug('>>> Entering pendingKind()');
		consoleObservableLogger.debug('<<< Exiting pendingKind()');
		return this._pendingKind;
	}

	get isSystemInitiated() {
		consoleObservableLogger.debug('>>> Entering isSystemInitiated()');
		consoleObservableLogger.debug('<<< Exiting isSystemInitiated()');
		return this._model.isSystemInitiated;
	}

	get systemInitiatedLabel() {
		consoleObservableLogger.debug('>>> Entering systemInitiatedLabel()');
		consoleObservableLogger.debug('<<< Exiting systemInitiatedLabel()');
		return this._model.systemInitiatedLabel;
	}

	constructor(
		private readonly _model: IChatRequestModel,
		private readonly _pendingKind?: ChatRequestQueueKind,
	) { }
}

export class ChatResponseViewModel extends Disposable implements IChatResponseViewModel {
	private _modelChangeCount = 0;

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange = this._onDidChange.event;

	get model() {
		return this._model;
	}

	get id() {
		return this._model.id;
	}

	get dataId() {
		return this._model.id +
			`_${this._modelChangeCount}` +
			(this.isLast ? '_last' : '');
	}

	get sessionResource(): URI {
		return this._model.session.sessionResource;
	}

	get username() {
		if (this.agent) {
			const isAllowed = this.chatAgentNameService.getAgentNameRestriction(this.agent);
			if (isAllowed) {
				return this.agent.fullName || this.agent.name;
			} else {
				return getFullyQualifiedId(this.agent);
			}
		}

		return this._model.username;
	}

	get agent() {
		consoleObservableLogger.debug('>>> Entering agent()');
		consoleObservableLogger.debug('<<< Exiting agent()');
		return this._model.agent;
	}

	get slashCommand() {
		return this._model.slashCommand;
	}

	get agentOrSlashCommandDetected() {
		return this._model.agentOrSlashCommandDetected;
	}

	get response(): IResponse {
		return this._model.response;
	}

	get usedContext(): IChatUsedContext | undefined {
		return this._model.usedContext;
	}

	get contentReferences(): ReadonlyArray<IChatContentReference> {
		return this._model.contentReferences;
	}

	get codeCitations(): ReadonlyArray<IChatCodeCitation> {
		return this._model.codeCitations;
	}

	get progressMessages(): ReadonlyArray<IChatProgressMessage> {
		return this._model.progressMessages;
	}

	get isComplete() {
		return this._model.isComplete;
	}

	get isCanceled() {
		consoleObservableLogger.debug('>>> Entering isCanceled()');
		consoleObservableLogger.debug('<<< Exiting isCanceled()');
		return this._model.isCanceled;
	}

	get shouldBeBlocked() {
		return this._model.shouldBeBlocked;
	}

	get shouldBeRemovedOnSend() {
		return this._model.shouldBeRemovedOnSend;
	}

	get isHiddenFromTranscript() {
		return this._model.isHiddenFromTranscript;
	}

	get isCompleteAddedRequest() {
		return this._model.isCompleteAddedRequest;
	}

	get isTerminalCommand() {
		return this._model.request?.isTerminalCommand ?? false;
	}

	get replyFollowups() {
		consoleObservableLogger.debug('>>> Entering replyFollowups()');
		consoleObservableLogger.debug('<<< Exiting replyFollowups()');
		return this._model.followups?.filter((f): f is IChatFollowup => f.kind === 'reply');
	}

	get result() {
		consoleObservableLogger.debug('>>> Entering result()');
		consoleObservableLogger.debug('<<< Exiting result()');
		return this._model.result;
	}

	get errorDetails(): IChatResponseErrorDetails | undefined {
		return this.result?.errorDetails;
	}

	get vote() {
		consoleObservableLogger.debug('>>> Entering vote()');
		consoleObservableLogger.debug('<<< Exiting vote()');
		return this._model.vote;
	}

	get requestId() {
		consoleObservableLogger.debug('>>> Entering requestId()');
		consoleObservableLogger.debug('<<< Exiting requestId()');
		return this._model.requestId;
	}

	get isStale() {
		consoleObservableLogger.debug('>>> Entering isStale()');
		consoleObservableLogger.debug('<<< Exiting isStale()');
		return this._model.isStale;
	}

	get isLast(): boolean {
		// NOTE: this is used in `dataId` to force a re-render when the response transitions
		// between being the last row and not, e.g. when a queued/steering row is added below
		// it. It must reflect the actual last row so the row re-renders and drops the
		// reserved-space filler class. Progressive rendering targets the streaming response
		// separately (see `getStickyScrollTargetItem`).
		return this.session.getItems().at(-1) === this;
	}

	renderData: IChatResponseRenderData | undefined = undefined;
	currentRenderedHeight: number | undefined;

	private _usedReferencesExpanded: boolean | undefined;
	get usedReferencesExpanded(): boolean | undefined {
		if (typeof this._usedReferencesExpanded === 'boolean') {
			return this._usedReferencesExpanded;
		}

		consoleObservableLogger.debug(`>>> Entering usedReferencesExpanded(v=${v})`);
		return undefined;
	}

	set usedReferencesExpanded(v: boolean) {
		this._usedReferencesExpanded = v;
	}

	private _vulnerabilitiesListExpanded: boolean = false;
	get vulnerabilitiesListExpanded(): boolean {
		consoleObservableLogger.debug(`>>> Entering vulnerabilitiesListExpanded(v=${v})`);
		return this._vulnerabilitiesListExpanded;
	}

	set vulnerabilitiesListExpanded(v: boolean) {
		this._vulnerabilitiesListExpanded = v;
	}

	private readonly liveUpdateTracker: ChatStreamStatsTracker | undefined;

	get contentUpdateTimings(): IChatStreamStats | undefined {
		return this.liveUpdateTracker?.data;
	}

	get confirmationAdjustedTimestamp(): IObservable<number> {
		return this._model.confirmationAdjustedTimestamp;
	}

	get usageObs(): IObservable<IChatUsage | undefined> {
		return this._model.usageObs;
	}

	get completionTokenCountObs(): IObservable<number | undefined> {
		return this._model.completionTokenCountObs;
	}

	constructor(
		private readonly _model: IChatResponseModel,
		public readonly session: IChatViewModel,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IChatAgentNameService private readonly chatAgentNameService: IChatAgentNameService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_model=${_model},session=${session},instantiationService=${instantiationService},chatAgentNameService=${chatAgentNameService})`);

		if (!_model.isComplete) {
			this.liveUpdateTracker = this.instantiationService.createInstance(ChatStreamStatsTracker);
		}

		const wordCountScheduler = this.liveUpdateTracker ? this._register(new RunOnceScheduler(() => {
			const wordCount = countWords(_model.entireResponse.getMarkdown());
			consoleObservableLogger.debug(`constructor(_model=${_model},session=${session},instantiationService=${instantiationService},chatAgentNameService=${chatAgentNameService}): wordCount → ${wordCount}`);
			this.liveUpdateTracker!.update({ totalWordCount: wordCount });
		}, 0)) : undefined;

		consoleObservableLogger.debug(`constructor(_model=${_model},session=${session},instantiationService=${instantiationService},chatAgentNameService=${chatAgentNameService}): wordCountScheduler → ${wordCountScheduler}`);
		this._register(_model.onDidChange(() => {
			wordCountScheduler?.schedule();

			// new data -> new id, new content to render
			this._modelChangeCount++;

			this._onDidChange.fire();
			consoleObservableLogger.debug(`<<< Exiting constructor(_model=${_model},session=${session},instantiationService=${instantiationService},chatAgentNameService=${chatAgentNameService})`);
		}));
	}

	setVote(vote: ChatAgentVoteDirection): void {
		consoleObservableLogger.debug(`>>> Entering setVote(vote=${vote})`);
		this._modelChangeCount++;
		this._model.setVote(vote);
		consoleObservableLogger.debug(`<<< Exiting setVote(vote=${vote})`);
	}

	setEditApplied(edit: IChatTextEditGroup, editCount: number) {
		consoleObservableLogger.debug(`>>> Entering setEditApplied(edit=${edit},editCount=${editCount})`);
		this._modelChangeCount++;
		this._model.setEditApplied(edit, editCount);
		consoleObservableLogger.debug(`<<< Exiting setEditApplied(edit=${edit},editCount=${editCount})`);
	}
}
