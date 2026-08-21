consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CommentThreadChangedEvent, CommentInfo, Comment, CommentReaction, CommentingRanges, CommentThread, CommentOptions, PendingCommentThread, CommentingRangeResourceHint } from '../../../../editor/common/languages.js';
import { createDecorator, IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { Event, Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../../base/common/uri.js';
import { Range, IRange } from '../../../../editor/common/core/range.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { ICommentThreadChangedEvent } from '../common/commentModel.js';
import { CommentMenus } from './commentMenus.js';
import { ICellRange } from '../../notebook/common/notebookRange.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { COMMENTS_SECTION, ICommentsConfiguration } from '../common/commentsConfiguration.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { CommentContextKeys } from '../common/commentContextKeys.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { CommentsModel, ICommentsModel } from './commentsModel.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { Schemas } from '../../../../base/common/network.js';

export const ICommentService = createDecorator<ICommentService>('commentService');

interface IResourceCommentThreadEvent {
	resource: URI;
	commentInfos: ICommentInfo[];
}

export interface ICommentInfo<T = IRange> extends CommentInfo<T> {
	uniqueOwner: string;
	label?: string;
}

export interface INotebookCommentInfo {
	extensionId?: string;
	threads: CommentThread<ICellRange>[];
	uniqueOwner: string;
	label?: string;
}

export interface IWorkspaceCommentThreadsEvent {
	ownerId: string;
	ownerLabel: string;
	commentThreads: CommentThread[];
}

export interface INotebookCommentThreadChangedEvent extends CommentThreadChangedEvent<ICellRange> {
	uniqueOwner: string;
}

export interface ICommentController {
	id: string;
	label: string;
	features: {
		reactionGroup?: CommentReaction[];
		reactionHandler?: boolean;
		options?: CommentOptions;
	};
	options?: CommentOptions;
	contextValue?: string;
	owner: string;
	activeComment: { thread: CommentThread; comment?: Comment } | undefined;
	createCommentThreadTemplate(resource: UriComponents, range: IRange | undefined, editorId?: string): Promise<void>;
	updateCommentThreadTemplate(threadHandle: number, range: IRange): Promise<void>;
	deleteCommentThreadMain(commentThreadId: string): void;
	toggleReaction(uri: URI, thread: CommentThread, comment: Comment, reaction: CommentReaction, token: CancellationToken): Promise<void>;
	getDocumentComments(resource: URI, token: CancellationToken): Promise<ICommentInfo<IRange>>;
	getNotebookComments(resource: URI, token: CancellationToken): Promise<INotebookCommentInfo>;
	setActiveCommentAndThread(commentInfo: { thread: CommentThread; comment?: Comment } | undefined): Promise<void>;
}

export interface IContinueOnCommentProvider {
	provideContinueOnComments(): PendingCommentThread[];
}

export interface ICommentService {
	readonly _serviceBrand: undefined;
	readonly onDidSetResourceCommentInfos: Event<IResourceCommentThreadEvent>;
	readonly onDidSetAllCommentThreads: Event<IWorkspaceCommentThreadsEvent>;
	readonly onDidUpdateCommentThreads: Event<ICommentThreadChangedEvent>;
	readonly onDidUpdateNotebookCommentThreads: Event<INotebookCommentThreadChangedEvent>;
	readonly onDidChangeActiveEditingCommentThread: Event<CommentThread | null>;
	readonly onDidChangeCurrentCommentThread: Event<CommentThread | undefined>;
	readonly onDidUpdateCommentingRanges: Event<{ uniqueOwner: string }>;
	readonly onDidChangeActiveCommentingRange: Event<{ range: Range; commentingRangesInfo: CommentingRanges }>;
	readonly onDidSetDataProvider: Event<void>;
	readonly onDidDeleteDataProvider: Event<string | undefined>;
	readonly onDidChangeCommentingEnabled: Event<boolean>;
	readonly onResourceHasCommentingRanges: Event<void>;
	readonly isCommentingEnabled: boolean;
	readonly commentsModel: ICommentsModel;
	readonly lastActiveCommentcontroller: ICommentController | undefined;
	setDocumentComments(resource: URI, commentInfos: ICommentInfo[]): void;
	setWorkspaceComments(uniqueOwner: string, commentsByResource: CommentThread<IRange | ICellRange>[]): void;
	removeWorkspaceComments(uniqueOwner: string): void;
	registerCommentController(uniqueOwner: string, commentControl: ICommentController): void;
	unregisterCommentController(uniqueOwner?: string): void;
	getCommentController(uniqueOwner: string): ICommentController | undefined;
	createCommentThreadTemplate(uniqueOwner: string, resource: URI, range: Range | undefined, editorId?: string): Promise<void>;
	updateCommentThreadTemplate(uniqueOwner: string, threadHandle: number, range: Range): Promise<void>;
	getCommentMenus(uniqueOwner: string): CommentMenus;
	updateComments(ownerId: string, event: CommentThreadChangedEvent<IRange>): void;
	updateNotebookComments(ownerId: string, event: CommentThreadChangedEvent<ICellRange>): void;
	disposeCommentThread(ownerId: string, threadId: string): void;
	getDocumentComments(resource: URI): Promise<(ICommentInfo | null)[]>;
	getNotebookComments(resource: URI): Promise<(INotebookCommentInfo | null)[]>;
	updateCommentingRanges(ownerId: string, resourceHints?: CommentingRangeResourceHint): void;
	hasReactionHandler(uniqueOwner: string): boolean;
	toggleReaction(uniqueOwner: string, resource: URI, thread: CommentThread<IRange | ICellRange>, comment: Comment, reaction: CommentReaction): Promise<void>;
	setActiveEditingCommentThread(commentThread: CommentThread<IRange | ICellRange> | null): void;
	setCurrentCommentThread(commentThread: CommentThread<IRange | ICellRange> | undefined): void;
	setActiveCommentAndThread(uniqueOwner: string, commentInfo: { thread: CommentThread<IRange | ICellRange>; comment?: Comment } | undefined): Promise<void>;
	enableCommenting(enable: boolean): void;
	registerContinueOnCommentProvider(provider: IContinueOnCommentProvider): IDisposable;
	removeContinueOnComment(pendingComment: { range: IRange | undefined; uri: URI; uniqueOwner: string; isReply?: boolean }): PendingCommentThread | undefined;
	resourceHasCommentingRanges(resource: URI): boolean;
}

const CONTINUE_ON_COMMENTS = 'comments.continueOnComments';

export class CommentService extends Disposable implements ICommentService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidSetDataProvider: Emitter<void> = this._register(new Emitter<void>());
	readonly onDidSetDataProvider: Event<void> = this._onDidSetDataProvider.event;

	private readonly _onDidDeleteDataProvider: Emitter<string | undefined> = this._register(new Emitter<string | undefined>());
	readonly onDidDeleteDataProvider: Event<string | undefined> = this._onDidDeleteDataProvider.event;

	private readonly _onDidSetResourceCommentInfos: Emitter<IResourceCommentThreadEvent> = this._register(new Emitter<IResourceCommentThreadEvent>());
	readonly onDidSetResourceCommentInfos: Event<IResourceCommentThreadEvent> = this._onDidSetResourceCommentInfos.event;

	private readonly _onDidSetAllCommentThreads: Emitter<IWorkspaceCommentThreadsEvent> = this._register(new Emitter<IWorkspaceCommentThreadsEvent>());
	readonly onDidSetAllCommentThreads: Event<IWorkspaceCommentThreadsEvent> = this._onDidSetAllCommentThreads.event;

	private readonly _onDidUpdateCommentThreads: Emitter<ICommentThreadChangedEvent> = this._register(new Emitter<ICommentThreadChangedEvent>());
	readonly onDidUpdateCommentThreads: Event<ICommentThreadChangedEvent> = this._onDidUpdateCommentThreads.event;

	private readonly _onDidUpdateNotebookCommentThreads: Emitter<INotebookCommentThreadChangedEvent> = this._register(new Emitter<INotebookCommentThreadChangedEvent>());
	readonly onDidUpdateNotebookCommentThreads: Event<INotebookCommentThreadChangedEvent> = this._onDidUpdateNotebookCommentThreads.event;

	private readonly _onDidUpdateCommentingRanges: Emitter<{ uniqueOwner: string }> = this._register(new Emitter<{ uniqueOwner: string }>());
	readonly onDidUpdateCommentingRanges: Event<{ uniqueOwner: string }> = this._onDidUpdateCommentingRanges.event;

	private readonly _onDidChangeActiveEditingCommentThread = this._register(new Emitter<CommentThread | null>());
	readonly onDidChangeActiveEditingCommentThread = this._onDidChangeActiveEditingCommentThread.event;

	private readonly _onDidChangeCurrentCommentThread = this._register(new Emitter<CommentThread | undefined>());
	readonly onDidChangeCurrentCommentThread = this._onDidChangeCurrentCommentThread.event;

	private readonly _onDidChangeCommentingEnabled = this._register(new Emitter<boolean>());
	readonly onDidChangeCommentingEnabled = this._onDidChangeCommentingEnabled.event;

	private readonly _onResourceHasCommentingRanges = this._register(new Emitter<void>());
	readonly onResourceHasCommentingRanges = this._onResourceHasCommentingRanges.event;

	private readonly _onDidChangeActiveCommentingRange: Emitter<{
		range: Range; commentingRangesInfo:
		CommentingRanges;
	}> = this._register(new Emitter<{
		range: Range; commentingRangesInfo:
		CommentingRanges;
	}>());
	readonly onDidChangeActiveCommentingRange: Event<{ range: Range; commentingRangesInfo: CommentingRanges }> = this._onDidChangeActiveCommentingRange.event;

	private _commentControls = new Map<string, ICommentController>();
	private _commentMenus = new Map<string, CommentMenus>();
	private _isCommentingEnabled: boolean = true;
	private _workspaceHasCommenting: IContextKey<boolean>;
	private _commentingEnabled: IContextKey<boolean>;

	private _continueOnComments = new Map<string, PendingCommentThread[]>(); // uniqueOwner -> PendingCommentThread[]
	private _continueOnCommentProviders = new Set<IContinueOnCommentProvider>();

	private readonly _commentsModel: CommentsModel = this._register(new CommentsModel());
	public readonly commentsModel: ICommentsModel = this._commentsModel;

	private _commentingRangeResources = new Set<string>(); // URIs
	private _commentingRangeResourceHintSchemes = new Set<string>(); // schemes

	constructor(
		@IInstantiationService protected readonly instantiationService: IInstantiationService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IStorageService private readonly storageService: IStorageService,
		@ILogService private readonly logService: ILogService,
		@IModelService private readonly modelService: IModelService
	) {
		super();
		this._handleConfiguration();
		this._handleZenMode();
		this._workspaceHasCommenting = CommentContextKeys.WorkspaceHasCommenting.bindTo(contextKeyService);
		this._commentingEnabled = CommentContextKeys.commentingEnabled.bindTo(contextKeyService);
		const storageListener = this._register(new DisposableStore());

		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService},layoutService=${layoutService},configurationService=${configurationService},contextKeyService=${contextKeyService},storageService=${storageService},logService=${logService},modelService=${modelService}): storageListener → ${storageListener}`);
		const storageEvent = Event.debounce(this.storageService.onDidChangeValue(StorageScope.WORKSPACE, CONTINUE_ON_COMMENTS, storageListener), (last, event) => last?.external ? last : event, 500);
		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService},layoutService=${layoutService},configurationService=${configurationService},contextKeyService=${contextKeyService},storageService=${storageService},logService=${logService},modelService=${modelService}): storageEvent → ${storageEvent}`);
		storageListener.add(storageEvent(v => {
			if (!v.external) {
				return;
			}
			const commentsToRestore: PendingCommentThread[] | undefined = this.storageService.getObject(CONTINUE_ON_COMMENTS, StorageScope.WORKSPACE);
			if (!commentsToRestore) {
				return;
			}
			this.logService.debug(`Comments: URIs of continue on comments from storage ${commentsToRestore.map(thread => thread.uri.toString()).join(', ')}.`);
			const changedOwners = this._addContinueOnComments(commentsToRestore, this._continueOnComments);
			consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService},layoutService=${layoutService},configurationService=${configurationService},contextKeyService=${contextKeyService},storageService=${storageService},logService=${logService},modelService=${modelService}): changedOwners → ${changedOwners}`);
			for (const uniqueOwner of changedOwners) {
				const control = this._commentControls.get(uniqueOwner);
				consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService},layoutService=${layoutService},configurationService=${configurationService},contextKeyService=${contextKeyService},storageService=${storageService},logService=${logService},modelService=${modelService}): control → ${control}`);
				if (!control) {
					continue;
				}
				const evt: ICommentThreadChangedEvent = {
					uniqueOwner: uniqueOwner,
					owner: control.owner,
					ownerLabel: control.label,
					pending: this._continueOnComments.get(uniqueOwner) || [],
					added: [],
					removed: [],
					changed: []
				};
				this.updateModelThreads(evt);
			}
		}));
		this._register(storageService.onWillSaveState(() => {
			const map: Map<string, PendingCommentThread[]> = new Map();
			for (const provider of this._continueOnCommentProviders) {
				const pendingComments = provider.provideContinueOnComments();
				consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService},layoutService=${layoutService},configurationService=${configurationService},contextKeyService=${contextKeyService},storageService=${storageService},logService=${logService},modelService=${modelService}): pendingComments → ${pendingComments}`);
				this._addContinueOnComments(pendingComments, map);
			}
			this._saveContinueOnComments(map);
		}));

		this._register(this.modelService.onModelAdded(model => {
			// Excluded schemes
			if ((model.uri.scheme === Schemas.vscodeSourceControl)) {
				return;
			}
			// Allows comment providers to cause their commenting ranges to be prefetched by opening text documents in the background.
			if (!this._commentingRangeResources.has(model.uri.toString())) {
				this.getDocumentComments(model.uri);
			}
		}));
	}

	private _updateResourcesWithCommentingRanges(resource: URI, commentInfos: (ICommentInfo | null)[]) {
		consoleObservableLogger.debug(`>>> Entering _updateResourcesWithCommentingRanges(resource=${resource},commentInfos=${commentInfos})`);
		let addedResources = false;
		for (const comments of commentInfos) {
			consoleObservableLogger.debug(`_updateResourcesWithCommentingRanges(resource=${resource},commentInfos=${commentInfos}): addedResources → ${addedResources}`);
			if (comments && (comments.commentingRanges.ranges.length > 0 || comments.threads.length > 0)) {
				this._commentingRangeResources.add(resource.toString());
				addedResources = true;
			}
		}
		if (addedResources) {
			this._onResourceHasCommentingRanges.fire();
			consoleObservableLogger.debug(`<<< Exiting _updateResourcesWithCommentingRanges(resource=${resource},commentInfos=${commentInfos})`);
		}
	}

	private _handleConfiguration() {
		consoleObservableLogger.debug('>>> Entering _handleConfiguration()');
		this._isCommentingEnabled = this._defaultCommentingEnablement;
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('comments.visible')) {
				consoleObservableLogger.debug(`_handleConfiguration(): this._isCommentingEnabled → ${this._isCommentingEnabled}`);
				this.enableCommenting(this._defaultCommentingEnablement);
				consoleObservableLogger.debug('<<< Exiting _handleConfiguration()');
			}
		}));
	}

	private _handleZenMode() {
		consoleObservableLogger.debug('>>> Entering _handleZenMode()');
		let preZenModeValue: boolean = this._isCommentingEnabled;
		this._register(this.layoutService.onDidChangeZenMode(e => {
			if (e) {
				preZenModeValue = this._isCommentingEnabled;
				this.enableCommenting(false);
			} else {
				this.enableCommenting(preZenModeValue);
				consoleObservableLogger.debug('<<< Exiting _handleZenMode()');
			}
		}));
	}

	private get _defaultCommentingEnablement(): boolean {
		return !!this.configurationService.getValue<ICommentsConfiguration | undefined>(COMMENTS_SECTION)?.visible;
	}

	get isCommentingEnabled(): boolean {
		return this._isCommentingEnabled;
	}

	enableCommenting(enable: boolean): void {
		if (enable !== this._isCommentingEnabled) {
			consoleObservableLogger.debug(`>>> Entering enableCommenting(enable=${enable})`);
			this._isCommentingEnabled = enable;
			this._commentingEnabled.set(enable);
			consoleObservableLogger.debug(`enableCommenting(enable=${enable}): this._isCommentingEnabled → ${this._isCommentingEnabled}`);
			this._onDidChangeCommentingEnabled.fire(enable);
			consoleObservableLogger.debug(`<<< Exiting enableCommenting(enable=${enable})`);
		}
	}

	/**
	 * The current comment thread is the thread that has focus or is being hovered.
	 * @param commentThread
	 */
	setCurrentCommentThread(commentThread: CommentThread | undefined) {
		consoleObservableLogger.debug(`>>> Entering setCurrentCommentThread(commentThread=${commentThread})`);
		this._onDidChangeCurrentCommentThread.fire(commentThread);
		consoleObservableLogger.debug(`<<< Exiting setCurrentCommentThread(commentThread=${commentThread})`);
	}

	/**
	 * The active comment thread is the thread that is currently being edited.
	 * @param commentThread
	 */
	setActiveEditingCommentThread(commentThread: CommentThread | null) {
		consoleObservableLogger.debug(`>>> Entering setActiveEditingCommentThread(commentThread=${commentThread})`);
		this._onDidChangeActiveEditingCommentThread.fire(commentThread);
		consoleObservableLogger.debug(`<<< Exiting setActiveEditingCommentThread(commentThread=${commentThread})`);
	}

	get lastActiveCommentcontroller() {
		consoleObservableLogger.debug('>>> Entering lastActiveCommentcontroller()');
		consoleObservableLogger.debug('<<< Exiting lastActiveCommentcontroller()');
		return this._lastActiveCommentController;
	}

	private _lastActiveCommentController: ICommentController | undefined;
	async setActiveCommentAndThread(uniqueOwner: string, commentInfo: { thread: CommentThread<IRange>; comment?: Comment } | undefined) {
		consoleObservableLogger.debug(`>>> Entering setActiveCommentAndThread(uniqueOwner=${uniqueOwner},commentInfo=${commentInfo})`);
		const commentController = this._commentControls.get(uniqueOwner);

		consoleObservableLogger.debug(`setActiveCommentAndThread(uniqueOwner=${uniqueOwner},commentInfo=${commentInfo}): commentController → ${commentController}`);
		if (!commentController) {
			return;
		}

		if (commentController !== this._lastActiveCommentController) {
			await this._lastActiveCommentController?.setActiveCommentAndThread(undefined);
		}
		this._lastActiveCommentController = commentController;
		return commentController.setActiveCommentAndThread(commentInfo);
	}

	setDocumentComments(resource: URI, commentInfos: ICommentInfo[]): void {
		consoleObservableLogger.debug(`>>> Entering setDocumentComments(resource=${resource},commentInfos=${commentInfos})`);
		this._onDidSetResourceCommentInfos.fire({ resource, commentInfos });
		consoleObservableLogger.debug(`<<< Exiting setDocumentComments(resource=${resource},commentInfos=${commentInfos})`);
	}

	private setModelThreads(ownerId: string, owner: string, ownerLabel: string, commentThreads: CommentThread<IRange>[]) {
		consoleObservableLogger.debug(`>>> Entering setModelThreads(ownerId=${ownerId},owner=${owner},ownerLabel=${ownerLabel},commentThreads=${commentThreads})`);
		this._commentsModel.setCommentThreads(ownerId, owner, ownerLabel, commentThreads);
		this._onDidSetAllCommentThreads.fire({ ownerId, ownerLabel, commentThreads });
		consoleObservableLogger.debug(`<<< Exiting setModelThreads(ownerId=${ownerId},owner=${owner},ownerLabel=${ownerLabel},commentThreads=${commentThreads})`);
	}

	private updateModelThreads(event: ICommentThreadChangedEvent) {
		consoleObservableLogger.debug(`>>> Entering updateModelThreads(event=${event})`);
		this._commentsModel.updateCommentThreads(event);
		this._onDidUpdateCommentThreads.fire(event);
		consoleObservableLogger.debug(`<<< Exiting updateModelThreads(event=${event})`);
	}

	setWorkspaceComments(uniqueOwner: string, commentsByResource: CommentThread[]): void {

		if (commentsByResource.length) {
			consoleObservableLogger.debug(`>>> Entering setWorkspaceComments(uniqueOwner=${uniqueOwner},commentsByResource=${commentsByResource})`);
			consoleObservableLogger.debug(`<<< Exiting setWorkspaceComments(uniqueOwner=${uniqueOwner},commentsByResource=${commentsByResource})`);
			this._workspaceHasCommenting.set(true);
		}
		const control = this._commentControls.get(uniqueOwner);
		consoleObservableLogger.debug(`setWorkspaceComments(uniqueOwner=${uniqueOwner},commentsByResource=${commentsByResource}): control → ${control}`);
		if (control) {
			this.setModelThreads(uniqueOwner, control.owner, control.label, commentsByResource);
		}
	}

	removeWorkspaceComments(uniqueOwner: string): void {
		const control = this._commentControls.get(uniqueOwner);
		consoleObservableLogger.debug(`removeWorkspaceComments(uniqueOwner=${uniqueOwner}): control → ${control}`);
		if (control) {
			consoleObservableLogger.debug(`>>> Entering removeWorkspaceComments(uniqueOwner=${uniqueOwner})`);
			this.setModelThreads(uniqueOwner, control.owner, control.label, []);
			consoleObservableLogger.debug(`<<< Exiting removeWorkspaceComments(uniqueOwner=${uniqueOwner})`);
		}
	}

	registerCommentController(uniqueOwner: string, commentControl: ICommentController): void {
		consoleObservableLogger.debug(`>>> Entering registerCommentController(uniqueOwner=${uniqueOwner},commentControl=${commentControl})`);
		this._commentControls.set(uniqueOwner, commentControl);
		this._onDidSetDataProvider.fire();
		consoleObservableLogger.debug(`<<< Exiting registerCommentController(uniqueOwner=${uniqueOwner},commentControl=${commentControl})`);
	}

	unregisterCommentController(uniqueOwner?: string): void {
		if (uniqueOwner) {
			consoleObservableLogger.debug(`>>> Entering unregisterCommentController(uniqueOwner=${uniqueOwner})`);
			consoleObservableLogger.debug(`<<< Exiting unregisterCommentController(uniqueOwner=${uniqueOwner})`);
			this._commentControls.delete(uniqueOwner);
		} else {
			this._commentControls.clear();
		}
		this._commentsModel.deleteCommentsByOwner(uniqueOwner);
		this._onDidDeleteDataProvider.fire(uniqueOwner);
	}

	getCommentController(uniqueOwner: string): ICommentController | undefined {
		consoleObservableLogger.debug(`>>> Entering getCommentController(uniqueOwner=${uniqueOwner})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentController(uniqueOwner=${uniqueOwner})`);
		return this._commentControls.get(uniqueOwner);
	}

	async createCommentThreadTemplate(uniqueOwner: string, resource: URI, range: Range | undefined, editorId?: string): Promise<void> {
		const commentController = this._commentControls.get(uniqueOwner);
		consoleObservableLogger.debug(`createCommentThreadTemplate(uniqueOwner=${uniqueOwner},resource=${resource},range=${range},editorId=${editorId}): commentController → ${commentController}`);

		if (!commentController) {
			consoleObservableLogger.debug(`>>> Entering createCommentThreadTemplate(uniqueOwner=${uniqueOwner},resource=${resource},range=${range},editorId=${editorId})`);
		consoleObservableLogger.debug(`<<< Exiting createCommentThreadTemplate(uniqueOwner=${uniqueOwner},resource=${resource},range=${range},editorId=${editorId})`);
			return;
		}

		return commentController.createCommentThreadTemplate(resource, range, editorId);
	}

	async updateCommentThreadTemplate(uniqueOwner: string, threadHandle: number, range: Range) {
		consoleObservableLogger.debug(`>>> Entering updateCommentThreadTemplate(uniqueOwner=${uniqueOwner},threadHandle=${threadHandle},range=${range})`);
		const commentController = this._commentControls.get(uniqueOwner);

		consoleObservableLogger.debug(`updateCommentThreadTemplate(uniqueOwner=${uniqueOwner},threadHandle=${threadHandle},range=${range}): commentController → ${commentController}`);
		if (!commentController) {
			return;
		}

		await commentController.updateCommentThreadTemplate(threadHandle, range);
		consoleObservableLogger.debug(`<<< Exiting updateCommentThreadTemplate(uniqueOwner=${uniqueOwner},threadHandle=${threadHandle},range=${range})`);
	}

	disposeCommentThread(uniqueOwner: string, threadId: string) {
		consoleObservableLogger.debug(`>>> Entering disposeCommentThread(uniqueOwner=${uniqueOwner},threadId=${threadId})`);
		const controller = this.getCommentController(uniqueOwner);
		controller?.deleteCommentThreadMain(threadId);
		consoleObservableLogger.debug(`disposeCommentThread(uniqueOwner=${uniqueOwner},threadId=${threadId}): controller → ${controller}`);
	}

	getCommentMenus(uniqueOwner: string): CommentMenus {
		if (this._commentMenus.get(uniqueOwner)) {
			consoleObservableLogger.debug(`>>> Entering getCommentMenus(uniqueOwner=${uniqueOwner})`);
			consoleObservableLogger.debug(`<<< Exiting getCommentMenus(uniqueOwner=${uniqueOwner})`);
			return this._commentMenus.get(uniqueOwner)!;
		}

		const menu = this.instantiationService.createInstance(CommentMenus);
		this._commentMenus.set(uniqueOwner, menu);
		consoleObservableLogger.debug(`getCommentMenus(uniqueOwner=${uniqueOwner}): menu → ${menu}`);
		return menu;
	}

	updateComments(ownerId: string, event: CommentThreadChangedEvent<IRange>): void {
		const control = this._commentControls.get(ownerId);
		consoleObservableLogger.debug(`updateComments(ownerId=${ownerId},event=${event}): control → ${control}`);
		if (control) {
			consoleObservableLogger.debug(`>>> Entering updateComments(ownerId=${ownerId},event=${event})`);
			const evt: ICommentThreadChangedEvent = Object.assign({}, event, { uniqueOwner: ownerId, ownerLabel: control.label, owner: control.owner });
			this.updateModelThreads(evt);
			consoleObservableLogger.debug(`<<< Exiting updateComments(ownerId=${ownerId},event=${event})`);
		}
	}

	updateNotebookComments(ownerId: string, event: CommentThreadChangedEvent<ICellRange>): void {
		consoleObservableLogger.debug(`>>> Entering updateNotebookComments(ownerId=${ownerId},event=${event})`);
		const evt: INotebookCommentThreadChangedEvent = Object.assign({}, event, { uniqueOwner: ownerId });
		this._onDidUpdateNotebookCommentThreads.fire(evt);
		consoleObservableLogger.debug(`<<< Exiting updateNotebookComments(ownerId=${ownerId},event=${event})`);
	}

	updateCommentingRanges(ownerId: string, resourceHints?: CommentingRangeResourceHint) {
		consoleObservableLogger.debug(`>>> Entering updateCommentingRanges(ownerId=${ownerId},resourceHints=${resourceHints})`);
		if (resourceHints?.schemes && resourceHints.schemes.length > 0) {
			for (const scheme of resourceHints.schemes) {
				this._commentingRangeResourceHintSchemes.add(scheme);
			}
		}
		this._workspaceHasCommenting.set(true);
		this._onDidUpdateCommentingRanges.fire({ uniqueOwner: ownerId });
		consoleObservableLogger.debug(`<<< Exiting updateCommentingRanges(ownerId=${ownerId},resourceHints=${resourceHints})`);
	}

	async toggleReaction(uniqueOwner: string, resource: URI, thread: CommentThread, comment: Comment, reaction: CommentReaction): Promise<void> {
		const commentController = this._commentControls.get(uniqueOwner);
		consoleObservableLogger.debug(`toggleReaction(uniqueOwner=${uniqueOwner},resource=${resource},thread=${thread},comment=${comment},reaction=${reaction}): commentController → ${commentController}`);

		if (commentController) {
			consoleObservableLogger.debug(`>>> Entering toggleReaction(uniqueOwner=${uniqueOwner},resource=${resource},thread=${thread},comment=${comment},reaction=${reaction})`);
			consoleObservableLogger.debug(`<<< Exiting toggleReaction(uniqueOwner=${uniqueOwner},resource=${resource},thread=${thread},comment=${comment},reaction=${reaction})`);
			return commentController.toggleReaction(resource, thread, comment, reaction, CancellationToken.None);
		} else {
			throw new Error('Not supported');
		}
	}

	hasReactionHandler(uniqueOwner: string): boolean {
		const commentProvider = this._commentControls.get(uniqueOwner);
		consoleObservableLogger.debug(`hasReactionHandler(uniqueOwner=${uniqueOwner}): commentProvider → ${commentProvider}`);

		if (commentProvider) {
			consoleObservableLogger.debug(`>>> Entering hasReactionHandler(uniqueOwner=${uniqueOwner})`);
		consoleObservableLogger.debug(`<<< Exiting hasReactionHandler(uniqueOwner=${uniqueOwner})`);
			return !!commentProvider.features.reactionHandler;
		}

		return false;
	}

	async getDocumentComments(resource: URI): Promise<(ICommentInfo | null)[]> {
		const commentControlResult: Promise<ICommentInfo | null>[] = [];

		for (const control of this._commentControls.values()) {
			consoleObservableLogger.debug(`>>> Entering getDocumentComments(resource=${resource})`);
			commentControlResult.push(control.getDocumentComments(resource, CancellationToken.None)
				.then(documentComments => {
					// Check that there aren't any continue on comments in the provided comments
					// This can happen because continue on comments are stored separately from local un-submitted comments.
					for (const documentCommentThread of documentComments.threads) {
						if (documentCommentThread.comments?.length === 0 && documentCommentThread.range) {
							this.removeContinueOnComment({ range: documentCommentThread.range, uri: resource, uniqueOwner: documentComments.uniqueOwner });
						}
					}
					const pendingComments = this._continueOnComments.get(documentComments.uniqueOwner);
					consoleObservableLogger.debug(`getDocumentComments(resource=${resource}): pendingComments → ${pendingComments}`);
					documentComments.pendingCommentThreads = pendingComments?.filter(pendingComment => pendingComment.uri.toString() === resource.toString());
					return documentComments;
				})
				.catch(_ => {
					consoleObservableLogger.error(`Exception in getDocumentComments(resource=${resource}): (no error binding)`);
					return null;
			consoleObservableLogger.debug(`<<< Exiting getDocumentComments(resource=${resource})`);
				}));
		}

		const commentInfos = await Promise.all(commentControlResult);
		consoleObservableLogger.debug(`getDocumentComments(resource=${resource}): commentInfos → ${commentInfos}`);
		this._updateResourcesWithCommentingRanges(resource, commentInfos);
		return commentInfos;
	}

	async getNotebookComments(resource: URI): Promise<(INotebookCommentInfo | null)[]> {
		const commentControlResult: Promise<INotebookCommentInfo | null>[] = [];

		this._commentControls.forEach(control => {
			consoleObservableLogger.debug(`>>> Entering getNotebookComments(resource=${resource})`);
			commentControlResult.push(control.getNotebookComments(resource, CancellationToken.None)
				.catch(_ => {
					consoleObservableLogger.error(`Exception in getNotebookComments(resource=${resource}): (no error binding)`);
					return null;
			consoleObservableLogger.debug(`<<< Exiting getNotebookComments(resource=${resource})`);
				}));
		});

		return Promise.all(commentControlResult);
	}

	registerContinueOnCommentProvider(provider: IContinueOnCommentProvider): IDisposable {
		this._continueOnCommentProviders.add(provider);
		consoleObservableLogger.debug(`>>> Entering registerContinueOnCommentProvider(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting registerContinueOnCommentProvider(provider=${provider})`);
		return {
			dispose: () => {
				this._continueOnCommentProviders.delete(provider);
			}
		};
	}

	private _saveContinueOnComments(map: Map<string, PendingCommentThread[]>) {
		consoleObservableLogger.debug(`>>> Entering _saveContinueOnComments(map=${map})`);
		const commentsToSave: PendingCommentThread[] = [];
		for (const pendingComments of map.values()) {
			commentsToSave.push(...pendingComments);
		}
		this.logService.debug(`Comments: URIs of continue on comments to add to storage ${commentsToSave.map(thread => thread.uri.toString()).join(', ')}.`);
		this.storageService.store(CONTINUE_ON_COMMENTS, commentsToSave, StorageScope.WORKSPACE, StorageTarget.USER);
		consoleObservableLogger.debug(`<<< Exiting _saveContinueOnComments(map=${map})`);
	}

	removeContinueOnComment(pendingComment: { range: IRange; uri: URI; uniqueOwner: string; isReply?: boolean }): PendingCommentThread | undefined {
		const pendingComments = this._continueOnComments.get(pendingComment.uniqueOwner);
		consoleObservableLogger.debug(`removeContinueOnComment(pendingComment=${pendingComment}): pendingComments → ${pendingComments}`);
		if (pendingComments) {
			consoleObservableLogger.debug(`>>> Entering removeContinueOnComment(pendingComment=${pendingComment})`);
			const commentIndex = pendingComments.findIndex(comment => comment.uri.toString() === pendingComment.uri.toString() && Range.equalsRange(comment.range, pendingComment.range) && (pendingComment.isReply === undefined || comment.isReply === pendingComment.isReply));
			if (commentIndex > -1) {
				consoleObservableLogger.debug(`removeContinueOnComment(pendingComment=${pendingComment}): commentIndex → ${commentIndex}`);
				return pendingComments.splice(commentIndex, 1)[0];
			consoleObservableLogger.debug(`<<< Exiting removeContinueOnComment(pendingComment=${pendingComment})`);
			}
		}
		return undefined;
	}

	private _addContinueOnComments(pendingComments: PendingCommentThread[], map: Map<string, PendingCommentThread[]>): Set<string> {
		const changedOwners = new Set<string>();
		consoleObservableLogger.debug(`_addContinueOnComments(pendingComments=${pendingComments},map=${map}): changedOwners → ${changedOwners}`);
		for (const pendingComment of pendingComments) {
			consoleObservableLogger.debug(`>>> Entering _addContinueOnComments(pendingComments=${pendingComments},map=${map})`);
			if (!map.has(pendingComment.uniqueOwner)) {
				map.set(pendingComment.uniqueOwner, [pendingComment]);
				changedOwners.add(pendingComment.uniqueOwner);
			} else {
				const commentsForOwner = map.get(pendingComment.uniqueOwner)!;
				consoleObservableLogger.debug(`_addContinueOnComments(pendingComments=${pendingComments},map=${map}): commentsForOwner → ${commentsForOwner}`);
				if (commentsForOwner.every(comment => (comment.uri.toString() !== pendingComment.uri.toString()) || !Range.equalsRange(comment.range, pendingComment.range))) {
					commentsForOwner.push(pendingComment);
					changedOwners.add(pendingComment.uniqueOwner);
				}
			consoleObservableLogger.debug(`<<< Exiting _addContinueOnComments(pendingComments=${pendingComments},map=${map})`);
			}
		}
		return changedOwners;
	}

	resourceHasCommentingRanges(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering resourceHasCommentingRanges(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting resourceHasCommentingRanges(resource=${resource})`);
		return this._commentingRangeResourceHintSchemes.has(resource.scheme) || this._commentingRangeResources.has(resource.toString());
	}
}
