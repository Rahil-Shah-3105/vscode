/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '../../../base/common/async.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { debounce } from '../../../base/common/decorators.js';
import { Emitter } from '../../../base/common/event.js';
import { DisposableStore, MutableDisposable } from '../../../base/common/lifecycle.js';
import { MarshalledId } from '../../../base/common/marshallingIds.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { IRange } from '../../../editor/common/core/range.js';
import * as languages from '../../../editor/common/languages.js';
import { ExtensionIdentifierMap, IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { ExtHostDocuments } from './extHostDocuments.js';
import * as extHostTypeConverter from './extHostTypeConverters.js';
import * as types from './extHostTypes.js';
import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { ExtHostCommentsShape, IMainContext, MainContext, CommentThreadChanges, CommentChanges } from './extHost.protocol.js';
import { ExtHostCommands } from './extHostCommands.js';
import { checkProposedApiEnabled } from '../../services/extensions/common/extensions.js';
import { MarshalledCommentThread } from '../../common/comments.js';

type ProviderHandle = number;

interface ExtHostComments {
	createCommentController(extension: IExtensionDescription, id: string, label: string): vscode.CommentController;
}

export function createExtHostComments(mainContext: IMainContext, commands: ExtHostCommands, documents: ExtHostDocuments): ExtHostCommentsShape & ExtHostComments {
	const proxy = mainContext.getProxy(MainContext.MainThreadComments);
	consoleObservableLogger.debug(`createExtHostComments(mainContext=${mainContext},commands=${commands},documents=${documents}): proxy → ${proxy}`);

	class ExtHostCommentsImpl implements ExtHostCommentsShape, ExtHostComments {

		private static handlePool = 0;


		private _commentControllers: Map<ProviderHandle, ExtHostCommentController> = new Map<ProviderHandle, ExtHostCommentController>();

		private _commentControllersByExtension: ExtensionIdentifierMap<ExtHostCommentController[]> = new ExtensionIdentifierMap<ExtHostCommentController[]>();


		constructor(
		) {
			consoleObservableLogger.debug(`>>> Entering createExtHostComments(mainContext=${mainContext},commands=${commands},documents=${documents})`);
			commands.registerArgumentProcessor({
				processArgument: arg => {
					if (arg && arg.$mid === MarshalledId.CommentController) {
						const commentController = this._commentControllers.get(arg.handle);
						consoleObservableLogger.debug(`constructor(): commentController → ${commentController}`);

						if (!commentController) {
							return arg;
						}

						return commentController.value;
					} else if (arg && arg.$mid === MarshalledId.CommentThread) {
						const marshalledCommentThread: MarshalledCommentThread = arg;
						const commentController = this._commentControllers.get(marshalledCommentThread.commentControlHandle);

						if (!commentController) {
							return marshalledCommentThread;
						}

						const commentThread = commentController.getCommentThread(marshalledCommentThread.commentThreadHandle);
						consoleObservableLogger.debug(`constructor(): commentThread → ${commentThread}`);

						if (!commentThread) {
							return marshalledCommentThread;
						}

						return commentThread.value;
					} else if (arg && (arg.$mid === MarshalledId.CommentThreadReply || arg.$mid === MarshalledId.CommentThreadInstance)) {
						const commentController = this._commentControllers.get(arg.thread.commentControlHandle);

						if (!commentController) {
							return arg;
						}

						const commentThread = commentController.getCommentThread(arg.thread.commentThreadHandle);

						if (!commentThread) {
							return arg;
						}

						if (arg.$mid === MarshalledId.CommentThreadInstance) {
							return commentThread.value;
						}

						return {
							thread: commentThread.value,
							text: arg.text
						};
					} else if (arg && arg.$mid === MarshalledId.CommentNode) {
						const commentController = this._commentControllers.get(arg.thread.commentControlHandle);

						if (!commentController) {
							return arg;
						}

						const commentThread = commentController.getCommentThread(arg.thread.commentThreadHandle);

						if (!commentThread) {
							return arg;
						}

						const commentUniqueId = arg.commentUniqueId;

						const comment = commentThread.getCommentByUniqueId(commentUniqueId);
						consoleObservableLogger.debug(`constructor(): comment → ${comment}`);

						if (!comment) {
							return arg;
						}

						return comment;

					} else if (arg && arg.$mid === MarshalledId.CommentThreadNode) {
						const commentController = this._commentControllers.get(arg.thread.commentControlHandle);

						if (!commentController) {
							return arg;
						}

						const commentThread = commentController.getCommentThread(arg.thread.commentThreadHandle);

						if (!commentThread) {
							return arg;
						}

						const body: string = arg.text;
						const commentUniqueId = arg.commentUniqueId;

						const comment = commentThread.getCommentByUniqueId(commentUniqueId);

						if (!comment) {
							return arg;
						}

						// If the old comment body was a markdown string, use a markdown string here too.
						if (typeof comment.body === 'string') {
							comment.body = body;
						} else {
							consoleObservableLogger.debug(`constructor(): comment.body → ${comment.body}`);
							comment.body = new types.MarkdownString(body);
						}
						return comment;
					}

					return arg;
				}
			});
			consoleObservableLogger.debug(`constructor(commentControllerId=${commentControllerId},_commentControllerHandle=${_commentControllerHandle},_id=${_id},_uri=${_uri},_range=${_range},_comments=${_comments},extensionDescription=${extensionDescription},_isTemplate=${_isTemplate},editorId=${editorId}): this.value → ${this.value}`);
		}

		createCommentController(extension: IExtensionDescription, id: string, label: string): vscode.CommentController {
			consoleObservableLogger.debug(`>>> Entering createCommentController(extension=${extension},id=${id},label=${label})`);
			const handle = ExtHostCommentsImpl.handlePool++;
			const commentController = new ExtHostCommentController(extension, handle, id, label);
			consoleObservableLogger.debug(`createCommentController(extension=${extension},id=${id},label=${label}): commentController → ${commentController}`);
			this._commentControllers.set(commentController.handle, commentController);

			const commentControllers = this._commentControllersByExtension.get(extension.identifier) || [];
			consoleObservableLogger.debug(`createCommentController(extension=${extension},id=${id},label=${label}): commentControllers → ${commentControllers}`);
			commentControllers.push(commentController);
			this._commentControllersByExtension.set(extension.identifier, commentControllers);

			consoleObservableLogger.debug(`<<< Exiting createCommentController(extension=${extension},id=${id},label=${label})`);
			return commentController.value;
		}

		async $createCommentThreadTemplate(commentControllerHandle: number, uriComponents: UriComponents, range: IRange | undefined, editorId?: string): Promise<void> {
			const commentController = this._commentControllers.get(commentControllerHandle);
			consoleObservableLogger.debug(`$createCommentThreadTemplate(commentControllerHandle=${commentControllerHandle},uriComponents=${uriComponents},range=${range},editorId=${editorId}): commentController → ${commentController}`);

			if (!commentController) {
				consoleObservableLogger.debug(`>>> Entering $createCommentThreadTemplate(commentControllerHandle=${commentControllerHandle},uriComponents=${uriComponents},range=${range},editorId=${editorId})`);
				consoleObservableLogger.debug(`<<< Exiting $createCommentThreadTemplate(uriComponents=${uriComponents},range=${range},editorId=${editorId})`);
				return;
			}

			commentController.$createCommentThreadTemplate(uriComponents, range, editorId);
		}

		async $setActiveComment(controllerHandle: number, commentInfo: { commentThreadHandle: number; uniqueIdInThread?: number }): Promise<void> {
			const commentController = this._commentControllers.get(controllerHandle);
			consoleObservableLogger.debug(`$setActiveComment(controllerHandle=${controllerHandle},commentInfo=${commentInfo}): commentController → ${commentController}`);

			if (!commentController) {
				consoleObservableLogger.debug(`>>> Entering $setActiveComment(controllerHandle=${controllerHandle},commentInfo=${commentInfo})`);
				consoleObservableLogger.debug(`<<< Exiting $setActiveComment(controllerHandle=${controllerHandle},commentInfo=${commentInfo})`);
				return;
			}

			commentController.$setActiveComment(commentInfo ?? undefined);
		}

		async $updateCommentThreadTemplate(commentControllerHandle: number, threadHandle: number, range: IRange) {
			consoleObservableLogger.debug(`>>> Entering updateCommentThreadTemplate(commentControllerHandle=${commentControllerHandle},threadHandle=${threadHandle},range=${range})`);
			const commentController = this._commentControllers.get(commentControllerHandle);

			consoleObservableLogger.debug(`updateCommentThreadTemplate(commentControllerHandle=${commentControllerHandle},threadHandle=${threadHandle},range=${range}): commentController → ${commentController}`);
			if (!commentController) {
				return;
			}

			commentController.$updateCommentThreadTemplate(threadHandle, range);
		}

		$deleteCommentThread(commentControllerHandle: number, commentThreadHandle: number) {
			consoleObservableLogger.debug(`>>> Entering deleteCommentThread(commentControllerHandle=${commentControllerHandle},commentThreadHandle=${commentThreadHandle})`);
			const commentController = this._commentControllers.get(commentControllerHandle);

			consoleObservableLogger.debug(`deleteCommentThread(commentControllerHandle=${commentControllerHandle},commentThreadHandle=${commentThreadHandle}): commentController → ${commentController}`);
			commentController?.$deleteCommentThread(commentThreadHandle);
			consoleObservableLogger.debug(`<<< Exiting deleteCommentThread(commentControllerHandle=${commentControllerHandle},commentThreadHandle=${commentThreadHandle})`);
			consoleObservableLogger.debug(`>>> Entering $deleteCommentThread(threadHandle=${threadHandle})`);
			consoleObservableLogger.debug(`<<< Exiting $deleteCommentThread(threadHandle=${threadHandle})`);
		}

		async $updateCommentThread(commentControllerHandle: number, commentThreadHandle: number, changes: CommentThreadChanges) {
			consoleObservableLogger.debug(`>>> Entering updateCommentThread(commentControllerHandle=${commentControllerHandle},commentThreadHandle=${commentThreadHandle},changes=${changes})`);
			const commentController = this._commentControllers.get(commentControllerHandle);

			consoleObservableLogger.debug(`updateCommentThread(commentControllerHandle=${commentControllerHandle},commentThreadHandle=${commentThreadHandle},changes=${changes}): commentController → ${commentController}`);
			commentController?.$updateCommentThread(commentThreadHandle, changes);
			consoleObservableLogger.debug(`<<< Exiting updateCommentThread(commentControllerHandle=${commentControllerHandle},commentThreadHandle=${commentThreadHandle},changes=${changes})`);
		}

		async $provideCommentingRanges(commentControllerHandle: number, uriComponents: UriComponents, token: CancellationToken): Promise<{ ranges: IRange[]; fileComments: boolean } | undefined> {
			const commentController = this._commentControllers.get(commentControllerHandle);

			if (!commentController || !commentController.commentingRangeProvider) {
				return Promise.resolve(undefined);
			}

			const document = await documents.ensureDocumentData(URI.revive(uriComponents));
			return asPromise(async () => {
				const rangesResult = await commentController.commentingRangeProvider?.provideCommentingRanges(document.document, token);
				let ranges: { ranges: vscode.Range[]; fileComments: boolean } | undefined;
				if (Array.isArray(rangesResult)) {
					ranges = {
						ranges: rangesResult,
						fileComments: false
					};
				} else if (rangesResult) {
					ranges = {
						ranges: rangesResult.ranges || [],
						fileComments: rangesResult.enableFileComments || false
					};
				} else {
					ranges = rangesResult ?? undefined;
				}
				return ranges;
			}).then(ranges => {
				let convertedResult: { ranges: IRange[]; fileComments: boolean } | undefined = undefined;
				if (ranges) {
					convertedResult = {
						ranges: ranges.ranges.map(x => extHostTypeConverter.Range.from(x)),
						fileComments: ranges.fileComments
					};
				}
				return convertedResult;
			});
		}

		$toggleReaction(commentControllerHandle: number, threadHandle: number, uri: UriComponents, comment: languages.Comment, reaction: languages.CommentReaction): Promise<void> {
			const commentController = this._commentControllers.get(commentControllerHandle);

			if (!commentController || !commentController.reactionHandler) {
				return Promise.resolve(undefined);
			}

			return asPromise(() => {
				const commentThread = commentController.getCommentThread(threadHandle);
				if (commentThread) {
					const vscodeComment = commentThread.getCommentByUniqueId(comment.uniqueIdInThread);

					if (commentController !== undefined && vscodeComment) {
						if (commentController.reactionHandler) {
							return commentController.reactionHandler(vscodeComment, convertFromReaction(reaction));
						}
					}
				}

			consoleObservableLogger.debug(`<<< Exiting $toggleReaction(commentControllerHandle=${commentControllerHandle},threadHandle=${threadHandle},uri=${uri},comment=${comment},reaction=${reaction})`);
				return Promise.resolve(undefined);
			});
		}
	}
	type CommentThreadModification = Partial<{
		range: vscode.Range;
		label: string | undefined;
		contextValue: string | undefined;
		comments: vscode.Comment[];
		collapsibleState: vscode.CommentThreadCollapsibleState;
		canReply: boolean | vscode.CommentAuthorInformation;
		state: vscode.CommentThreadState;
		isTemplate: boolean;
		applicability: vscode.CommentThreadApplicability;
	}>;

	class ExtHostCommentThread implements vscode.CommentThread2 {
		private static _handlePool: number = 0;
		readonly handle = ExtHostCommentThread._handlePool++;
		public commentHandle: number = 0;

		private modifications: CommentThreadModification = Object.create(null);

		set threadId(id: string) {
			consoleObservableLogger.debug(`>>> Entering threadId(id=${id})`);
			consoleObservableLogger.debug(`threadId(id=${id}): this._id → ${this._id}`);
			this._id = id;
		}

		get threadId(): string {
			return this._id!;
		}

		get id(): string {
			return this._id!;
		}

		get resource(): vscode.Uri {
			return this._uri;
		}

		get uri(): vscode.Uri {
			return this._uri;
		}

		private readonly _onDidUpdateCommentThread = new Emitter<void>();
		readonly onDidUpdateCommentThread = this._onDidUpdateCommentThread.event;

		set range(range: vscode.Range | undefined) {
			consoleObservableLogger.debug(`>>> Entering range(range=${range})`);
			if (((range === undefined) !== (this._range === undefined)) || (!range || !this._range || !range.isEqual(this._range))) {
				this._range = range;
				this.modifications.range = range;
				consoleObservableLogger.debug(`range(range=${range}): this._range → ${this._range}`);
				this._onDidUpdateCommentThread.fire();
				consoleObservableLogger.debug(`<<< Exiting range(range=${range})`);
			}
		}

		get range(): vscode.Range | undefined {
			return this._range;
		}

		private _canReply: boolean | vscode.CommentAuthorInformation = true;

		set canReply(state: boolean | vscode.CommentAuthorInformation) {
			consoleObservableLogger.debug(`>>> Entering canReply(state=${state})`);
			consoleObservableLogger.debug('>>> Entering canReply()');
			if (this._canReply !== state) {
				this._canReply = state;
				this.modifications.canReply = state;
				consoleObservableLogger.debug(`canReply(state=${state}): this._canReply → ${this._canReply}`);
				this._onDidUpdateCommentThread.fire();
				consoleObservableLogger.debug(`<<< Exiting canReply(state=${state})`);
			}
			consoleObservableLogger.debug('<<< Exiting canReply()');
		}
		get canReply() {
			return this._canReply;
		}

		private _label: string | undefined;

		get label(): string | undefined {
			consoleObservableLogger.debug(`>>> Entering label(label=${label})`);
			return this._label;
		}

		set label(label: string | undefined) {
			this._label = label;
			this.modifications.label = label;
			this._onDidUpdateCommentThread.fire();
		}

		private _contextValue: string | undefined;

		get contextValue(): string | undefined {
			consoleObservableLogger.debug(`>>> Entering contextValue(context=${context})`);
			return this._contextValue;
		}

		set contextValue(context: string | undefined) {
			this._contextValue = context;
			this.modifications.contextValue = context;
			this._onDidUpdateCommentThread.fire();
		}

		get comments(): vscode.Comment[] {
			consoleObservableLogger.debug(`>>> Entering comments(newComments=${newComments})`);
			return this._comments;
		}

		set comments(newComments: vscode.Comment[]) {
			this._comments = newComments;
			this.modifications.comments = newComments;
			this._onDidUpdateCommentThread.fire();
		}

		private _collapseState?: vscode.CommentThreadCollapsibleState;

		get collapsibleState(): vscode.CommentThreadCollapsibleState {
			consoleObservableLogger.debug(`>>> Entering collapsibleState(newState=${newState})`);
			consoleObservableLogger.debug(`<<< Exiting collapsibleState(newState=${newState})`);
			return this._collapseState!;
		}

		set collapsibleState(newState: vscode.CommentThreadCollapsibleState) {
			if (this._collapseState === newState) {
				return;
			}
			this._collapseState = newState;
			this.modifications.collapsibleState = newState;
			this._onDidUpdateCommentThread.fire();
		}

		private _state?: vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability };

		get state(): vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability } | undefined {
			consoleObservableLogger.debug(`>>> Entering state(newState=${newState})`);
			return this._state!;
		}

		set state(newState: vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }) {
			this._state = newState;
			if (typeof newState === 'object') {
				checkProposedApiEnabled(this.extensionDescription, 'commentThreadApplicability');
				this.modifications.state = newState.resolved;
				this.modifications.applicability = newState.applicability;
			} else {
				this.modifications.state = newState;
			}
			this._onDidUpdateCommentThread.fire();
		}

		private _localDisposables: types.Disposable[];

		private _isDiposed: boolean;

		public get isDisposed(): boolean {
			return this._isDiposed;
		}

		private _commentsMap: Map<vscode.Comment, number> = new Map<vscode.Comment, number>();

		private readonly _acceptInputDisposables = new MutableDisposable<DisposableStore>();

		readonly value: vscode.CommentThread2;

		constructor(
			commentControllerId: string,
			private _commentControllerHandle: number,
			private _id: string | undefined,
			private _uri: vscode.Uri,
			private _range: vscode.Range | undefined,
			private _comments: vscode.Comment[],
			public readonly extensionDescription: IExtensionDescription,
			private _isTemplate: boolean,
			editorId?: string
		) {
			consoleObservableLogger.debug(`>>> Entering constructor(commentControllerId=${commentControllerId},_commentControllerHandle=${_commentControllerHandle},_id=${_id},_uri=${_uri},_range=${_range},_comments=${_comments},extensionDescription=${extensionDescription},_isTemplate=${_isTemplate},editorId=${editorId})`);
			this._acceptInputDisposables.value = new DisposableStore();

			if (this._id === undefined) {
				this._id = `${commentControllerId}.${this.handle}`;
			}

			proxy.$createCommentThread(
				_commentControllerHandle,
				this.handle,
				this._id,
				this._uri,
				extHostTypeConverter.Range.from(this._range),
				this._comments.map(cmt => convertToDTOComment(this, cmt, this._commentsMap, this.extensionDescription)),
				extensionDescription.identifier,
				this._isTemplate,
				editorId
			);

			consoleObservableLogger.debug(`constructor(commentControllerId=${commentControllerId},_commentControllerHandle=${_commentControllerHandle},_id=${_id},_uri=${_uri},_range=${_range},_comments=${_comments},extensionDescription=${extensionDescription},_isTemplate=${_isTemplate},editorId=${editorId}): this._id → ${this._id}`);
			this._localDisposables = [];
			this._isDiposed = false;
			consoleObservableLogger.debug(`constructor(commentControllerId=${commentControllerId},_commentControllerHandle=${_commentControllerHandle},_id=${_id},_uri=${_uri},_range=${_range},_comments=${_comments},extensionDescription=${extensionDescription},_isTemplate=${_isTemplate},editorId=${editorId}): this._localDisposables → ${this._localDisposables}`);

			this._localDisposables.push(this.onDidUpdateCommentThread(() => {
				consoleObservableLogger.debug(`constructor(commentControllerId=${commentControllerId},_commentControllerHandle=${_commentControllerHandle},_id=${_id},_uri=${_uri},_range=${_range},_comments=${_comments},extensionDescription=${extensionDescription},_isTemplate=${_isTemplate},editorId=${editorId}): this._isDiposed → ${this._isDiposed}`);
				this.eventuallyUpdateCommentThread();
			}));

			this._localDisposables.push({
				dispose: () => {
					proxy.$deleteCommentThread(
						_commentControllerHandle,
						this.handle
					);
					consoleObservableLogger.debug('<<< Exiting dispose()');
				}
			});

			const that = this;
			this.value = {
				get uri() { return that.uri; },
				get range() { return that.range; },
				set range(value: vscode.Range | undefined) { that.range = value; },
				get comments() { return that.comments; },
				set comments(value: vscode.Comment[]) { that.comments = value; },
				get collapsibleState() { return that.collapsibleState; },
				set collapsibleState(value: vscode.CommentThreadCollapsibleState) { that.collapsibleState = value; },
				get canReply() { return that.canReply; },
				set canReply(state: boolean | vscode.CommentAuthorInformation) { that.canReply = state; },
				get contextValue() { return that.contextValue; },
				set contextValue(value: string | undefined) { that.contextValue = value; },
				get label() { return that.label; },
				set label(value: string | undefined) { that.label = value; },
				get state(): vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability } | undefined { return that.state; },
				set state(value: vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability }) { that.state = value; },
				reveal: (comment?: vscode.Comment | vscode.CommentThreadRevealOptions, options?: vscode.CommentThreadRevealOptions) => that.reveal(comment, options),
				hide: () => that.hide(),
				dispose: () => {
					that.dispose();
					consoleObservableLogger.debug(`<<< Exiting constructor(commentControllerId=${commentControllerId},_commentControllerHandle=${_commentControllerHandle},_id=${_id},_uri=${_uri},_range=${_range},_comments=${_comments},extensionDescription=${extensionDescription},_isTemplate=${_isTemplate},editorId=${editorId})`);
					consoleObservableLogger.debug('>>> Entering dispose()');
					consoleObservableLogger.debug(`dispose(): this._isDiposed → ${this._isDiposed}`);
				}
			};
		}

		private updateIsTemplate() {
			consoleObservableLogger.debug('>>> Entering updateIsTemplate()');
			if (this._isTemplate) {
				this._isTemplate = false;
				this.modifications.isTemplate = false;
				consoleObservableLogger.debug(`updateIsTemplate(): this._isTemplate → ${this._isTemplate}`);
			}
		}

		@debounce(100)
		eventuallyUpdateCommentThread(): void {
			if (this._isDiposed) {
				consoleObservableLogger.debug('>>> Entering eventuallyUpdateCommentThread()');
				return;
			}
			this.updateIsTemplate();

			if (!this._acceptInputDisposables.value) {
				this._acceptInputDisposables.value = new DisposableStore();
			}

			const modified = (value: keyof CommentThreadModification): boolean =>
				Object.prototype.hasOwnProperty.call(this.modifications, value);

			const formattedModifications: CommentThreadChanges = {};
			if (modified('range')) {
				formattedModifications.range = extHostTypeConverter.Range.from(this._range);
			}
			if (modified('label')) {
				formattedModifications.label = this.label;
				consoleObservableLogger.debug(`eventuallyUpdateCommentThread(): formattedModifications.label → ${formattedModifications.label}`);
			}
			if (modified('contextValue')) {
				/*
				 * null -> cleared contextValue
				 * undefined -> no change
				 */
				formattedModifications.contextValue = this.contextValue ?? null;
				consoleObservableLogger.debug(`eventuallyUpdateCommentThread(): formattedModifications.contextValue → ${formattedModifications.contextValue}`);
			}
			if (modified('comments')) {
				formattedModifications.comments =
					this._comments.map(cmt => convertToDTOComment(this, cmt, this._commentsMap, this.extensionDescription));
			}
			if (modified('collapsibleState')) {
				formattedModifications.collapseState = convertToCollapsibleState(this._collapseState);
			}
			if (modified('canReply')) {
				formattedModifications.canReply = this.canReply;
				consoleObservableLogger.debug(`eventuallyUpdateCommentThread(): formattedModifications.canReply → ${formattedModifications.canReply}`);
			}
			if (modified('state')) {
				formattedModifications.state = convertToState(this._state);
			}
			if (modified('applicability')) {
				formattedModifications.applicability = convertToRelevance(this._state);
			}
			if (modified('isTemplate')) {
				formattedModifications.isTemplate = this._isTemplate;
				consoleObservableLogger.debug(`eventuallyUpdateCommentThread(): formattedModifications.isTemplate → ${formattedModifications.isTemplate}`);
			}
			this.modifications = {};

			proxy.$updateCommentThread(
				this._commentControllerHandle,
				this.handle,
				this._id!,
				this._uri,
				formattedModifications
			);
			consoleObservableLogger.debug(`eventuallyUpdateCommentThread(): this.modifications → ${this.modifications}`);
		}

		getCommentByUniqueId(uniqueId: number): vscode.Comment | undefined {
			for (const key of this._commentsMap) {
				consoleObservableLogger.debug(`>>> Entering getCommentByUniqueId(uniqueId=${uniqueId})`);
				const comment = key[0];
				const id = key[1];
				if (uniqueId === id) {
					return comment;
				consoleObservableLogger.debug(`<<< Exiting getCommentByUniqueId(uniqueId=${uniqueId})`);
				}
			}

			return;
		}

		async reveal(commentOrOptions?: vscode.Comment | vscode.CommentThreadRevealOptions, options?: vscode.CommentThreadRevealOptions): Promise<void> {
			checkProposedApiEnabled(this.extensionDescription, 'commentReveal');
			let comment: vscode.Comment | undefined;
			if (commentOrOptions && (commentOrOptions as vscode.Comment).body !== undefined) {
				consoleObservableLogger.debug(`>>> Entering reveal(commentOrOptions=${commentOrOptions},options=${options})`);
				comment = commentOrOptions as vscode.Comment;
			} else {
				options = options ?? commentOrOptions as vscode.CommentThreadRevealOptions;
			}
			let commentToReveal = comment ? this._commentsMap.get(comment) : undefined;
			consoleObservableLogger.debug(`reveal(commentOrOptions=${commentOrOptions},options=${options}): commentToReveal → ${commentToReveal}`);
			commentToReveal ??= this._commentsMap.get(this._comments[0])!;
			let preserveFocus: boolean = true;
			let focusReply: boolean = false;
			if (options?.focus === types.CommentThreadFocus.Reply) {
				focusReply = true;
				preserveFocus = false;
			} else if (options?.focus === types.CommentThreadFocus.Comment) {
				preserveFocus = false;
			}
			consoleObservableLogger.debug(`reveal(commentOrOptions=${commentOrOptions},options=${options}): preserveFocus → ${preserveFocus}`);
			return proxy.$revealCommentThread(this._commentControllerHandle, this.handle, commentToReveal, { preserveFocus, focusReply });
		}

		async hide(): Promise<void> {
			consoleObservableLogger.debug('>>> Entering hide()');
			consoleObservableLogger.debug('<<< Exiting hide()');
			return proxy.$hideCommentThread(this._commentControllerHandle, this.handle);
		}

		dispose() {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this._isDiposed = true;
			this._acceptInputDisposables.dispose();
			this._onDidUpdateCommentThread.dispose();
			this._localDisposables.forEach(disposable => disposable.dispose());
			consoleObservableLogger.debug('<<< Exiting dispose()');
		}
	}

	type ReactionHandler = (comment: vscode.Comment, reaction: vscode.CommentReaction) => Promise<void>;

	class ExtHostCommentController {
		get id(): string {
			return this._id;
		}

		get label(): string {
			return this._label;
		}

		public get handle(): number {
			return this._handle;
		}

		private _threads: Map<number, ExtHostCommentThread> = new Map<number, ExtHostCommentThread>();

		private _commentingRangeProvider?: vscode.CommentingRangeProvider;
		get commentingRangeProvider(): vscode.CommentingRangeProvider | undefined {
			consoleObservableLogger.debug(`>>> Entering commentingRangeProvider(provider=${provider})`);
			return this._commentingRangeProvider;
		}

		set commentingRangeProvider(provider: vscode.CommentingRangeProvider | undefined) {
			this._commentingRangeProvider = provider;
			if (provider?.resourceHints) {
				checkProposedApiEnabled(this._extension, 'commentingRangeHint');
			}
			proxy.$updateCommentingRanges(this.handle, provider?.resourceHints);
		}

		private _reactionHandler?: ReactionHandler;

		get reactionHandler(): ReactionHandler | undefined {
			consoleObservableLogger.debug(`>>> Entering reactionHandler(handler=${handler})`);
			return this._reactionHandler;
		}

		set reactionHandler(handler: ReactionHandler | undefined) {
			this._reactionHandler = handler;

			proxy.$updateCommentControllerFeatures(this.handle, { reactionHandler: !!handler });
		}

		private _options: languages.CommentOptions | undefined;

		get options() {
			consoleObservableLogger.debug('>>> Entering options()');
			consoleObservableLogger.debug(`options(options=${options}): this._options → ${this._options}`);
			return this._options;
		}

		set options(options: languages.CommentOptions | undefined) {
			this._options = options;

			proxy.$updateCommentControllerFeatures(this.handle, { options: this._options });
		}

		private _activeComment: vscode.Comment | undefined;

		get activeComment(): vscode.Comment | undefined {
			checkProposedApiEnabled(this._extension, 'activeComment');
			return this._activeComment;
		}

		private _activeThread: ExtHostCommentThread | undefined;

		get activeCommentThread(): vscode.CommentThread2 | undefined {
			checkProposedApiEnabled(this._extension, 'activeComment');
			return this._activeThread?.value;
		}

		private _localDisposables: types.Disposable[];
		readonly value: vscode.CommentController;

		constructor(
			private _extension: IExtensionDescription,
			private _handle: number,
			private _id: string,
			private _label: string
		) {
			proxy.$registerCommentController(this.handle, _id, _label, this._extension.identifier.value);

			const that = this;
			this.value = Object.freeze({
				id: that.id,
				label: that.label,
				get options() { return that.options; },
				set options(options: vscode.CommentOptions | undefined) { that.options = options; },
				get commentingRangeProvider(): vscode.CommentingRangeProvider | undefined { return that.commentingRangeProvider; },
				set commentingRangeProvider(commentingRangeProvider: vscode.CommentingRangeProvider | undefined) { that.commentingRangeProvider = commentingRangeProvider; },
				get reactionHandler(): ReactionHandler | undefined { return that.reactionHandler; },
				set reactionHandler(handler: ReactionHandler | undefined) { that.reactionHandler = handler; },
				// get activeComment(): vscode.Comment | undefined { return that.activeComment; },
				get activeCommentThread(): vscode.CommentThread | undefined { return that.activeCommentThread as vscode.CommentThread | undefined; },
				createCommentThread(uri: vscode.Uri, range: vscode.Range | undefined, comments: vscode.Comment[]): vscode.CommentThread {
					consoleObservableLogger.debug(`>>> Entering createCommentThread(uri=${uri},range=${range},comments=${comments})`);
					consoleObservableLogger.debug(`<<< Exiting createCommentThread(uri=${uri},range=${range},comments=${comments})`);
					consoleObservableLogger.debug(`<<< Exiting createCommentThread(resource=${resource},range=${range},comments=${comments})`);
					return that.createCommentThread(uri, range, comments).value as vscode.CommentThread;
				},
				dispose: () => { that.dispose(); },
			});

			this._localDisposables = [];
			this._localDisposables.push({
				dispose: () => {
					proxy.$unregisterCommentController(this.handle);
				}
			});
		}

		createCommentThread(resource: vscode.Uri, range: vscode.Range | undefined, comments: vscode.Comment[]): ExtHostCommentThread {
			const commentThread = new ExtHostCommentThread(this.id, this.handle, undefined, resource, range, comments, this._extension, false);
			this._threads.set(commentThread.handle, commentThread);
			return commentThread;
		}

		$setActiveComment(commentInfo: { commentThreadHandle: number; uniqueIdInThread?: number } | undefined) {
			consoleObservableLogger.debug(`>>> Entering setActiveComment(commentInfo=${commentInfo})`);
			if (!commentInfo) {
				this._activeComment = undefined;
				this._activeThread = undefined;
				return;
			}
			const thread = this._threads.get(commentInfo.commentThreadHandle);
			consoleObservableLogger.debug(`setActiveComment(commentInfo=${commentInfo}): thread → ${thread}`);
			consoleObservableLogger.debug(`setActiveComment(commentInfo=${commentInfo}): this._activeComment → ${this._activeComment}`);
			consoleObservableLogger.debug(`setActiveComment(commentInfo=${commentInfo}): this._activeThread → ${this._activeThread}`);
			if (thread) {
				this._activeComment = commentInfo.uniqueIdInThread ? thread.getCommentByUniqueId(commentInfo.uniqueIdInThread) : undefined;
				this._activeThread = thread;
			}
		}

		$createCommentThreadTemplate(uriComponents: UriComponents, range: IRange | undefined, editorId?: string): ExtHostCommentThread {
			const commentThread = new ExtHostCommentThread(this.id, this.handle, undefined, URI.revive(uriComponents), extHostTypeConverter.Range.to(range), [], this._extension, true, editorId);
			consoleObservableLogger.debug(`$createCommentThreadTemplate(uriComponents=${uriComponents},range=${range},editorId=${editorId}): commentThread → ${commentThread}`);
			commentThread.collapsibleState = languages.CommentThreadCollapsibleState.Expanded;
			this._threads.set(commentThread.handle, commentThread);
			consoleObservableLogger.debug(`$createCommentThreadTemplate(uriComponents=${uriComponents},range=${range},editorId=${editorId}): commentThread.collapsibleState → ${commentThread.collapsibleState}`);
			return commentThread;
		}

		$updateCommentThreadTemplate(threadHandle: number, range: IRange): void {
			const thread = this._threads.get(threadHandle);
			consoleObservableLogger.debug(`$updateCommentThreadTemplate(threadHandle=${threadHandle},range=${range}): thread → ${thread}`);
			if (thread) {
				consoleObservableLogger.debug(`>>> Entering $updateCommentThreadTemplate(threadHandle=${threadHandle},range=${range})`);
				consoleObservableLogger.debug(`<<< Exiting $updateCommentThreadTemplate(threadHandle=${threadHandle},range=${range})`);
				thread.range = extHostTypeConverter.Range.to(range);
			}
		}

		$updateCommentThread(threadHandle: number, changes: CommentThreadChanges): void {
			const thread = this._threads.get(threadHandle);
			consoleObservableLogger.debug(`$updateCommentThread(threadHandle=${threadHandle},changes=${changes}): thread → ${thread}`);
			if (!thread) {
				consoleObservableLogger.debug(`>>> Entering $updateCommentThread(threadHandle=${threadHandle},changes=${changes})`);
				consoleObservableLogger.debug(`<<< Exiting $updateCommentThread(threadHandle=${threadHandle},changes=${changes})`);
				return;
			}

			const modified = (value: keyof CommentThreadChanges): boolean =>
				Object.prototype.hasOwnProperty.call(changes, value);

			if (modified('collapseState')) {
				thread.collapsibleState = convertToCollapsibleState(changes.collapseState);
			}
		}

		$deleteCommentThread(threadHandle: number): void {
			const thread = this._threads.get(threadHandle);
			consoleObservableLogger.debug(`$deleteCommentThread(threadHandle=${threadHandle}): thread → ${thread}`);

			thread?.dispose();

			this._threads.delete(threadHandle);
		}

		getCommentThread(handle: number): ExtHostCommentThread | undefined {
			consoleObservableLogger.debug(`>>> Entering getCommentThread(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting getCommentThread(handle=${handle})`);
			return this._threads.get(handle);
		}

		dispose(): void {
			this._threads.forEach(value => {
				value.dispose();
			});

			this._localDisposables.forEach(disposable => disposable.dispose());
		}
	}

	function convertToDTOComment(thread: ExtHostCommentThread, vscodeComment: vscode.Comment, commentsMap: Map<vscode.Comment, number>, extension: IExtensionDescription): CommentChanges {
		let commentUniqueId = commentsMap.get(vscodeComment)!;
		consoleObservableLogger.debug(`convertToDTOComment(thread=${thread},vscodeComment=${vscodeComment},commentsMap=${commentsMap},extension=${extension}): commentUniqueId → ${commentUniqueId}`);
		if (!commentUniqueId) {
			consoleObservableLogger.debug(`>>> Entering convertToDTOComment(thread=${thread},vscodeComment=${vscodeComment},commentsMap=${commentsMap},extension=${extension})`);
			commentUniqueId = ++thread.commentHandle;
			consoleObservableLogger.debug(`<<< Exiting convertToDTOComment(thread=${thread},vscodeComment=${vscodeComment},commentsMap=${commentsMap},extension=${extension})`);
			commentsMap.set(vscodeComment, commentUniqueId);
		}

		if (vscodeComment.state !== undefined) {
			checkProposedApiEnabled(extension, 'commentsDraftState');
		}

		if (vscodeComment.reactions?.some(reaction => reaction.reactors !== undefined)) {
			checkProposedApiEnabled(extension, 'commentReactor');
		}

		return {
			mode: vscodeComment.mode,
			contextValue: vscodeComment.contextValue,
			uniqueIdInThread: commentUniqueId,
			body: (typeof vscodeComment.body === 'string') ? vscodeComment.body : extHostTypeConverter.MarkdownString.from(vscodeComment.body),
			userName: vscodeComment.author.name,
			userIconPath: vscodeComment.author.iconPath,
			label: vscodeComment.label,
			commentReactions: vscodeComment.reactions ? vscodeComment.reactions.map(reaction => convertToReaction(reaction)) : undefined,
			state: vscodeComment.state,
			timestamp: vscodeComment.timestamp?.toJSON()
		};
	}

	function convertToReaction(reaction: vscode.CommentReaction): languages.CommentReaction {
		consoleObservableLogger.debug(`>>> Entering convertToReaction(reaction=${reaction})`);
		consoleObservableLogger.debug(`<<< Exiting convertToReaction(reaction=${reaction})`);
		return {
			label: reaction.label,
			iconPath: reaction.iconPath ? extHostTypeConverter.pathOrURIToURI(reaction.iconPath) : undefined,
			count: reaction.count,
			hasReacted: reaction.authorHasReacted,
			reactors: ((reaction.reactors && (reaction.reactors.length > 0) && (typeof reaction.reactors[0] !== 'string')) ? (reaction.reactors as languages.CommentAuthorInformation[]).map(reactor => reactor.name) : reaction.reactors) as string[]
		};
	}

	function convertFromReaction(reaction: languages.CommentReaction): vscode.CommentReaction {
		consoleObservableLogger.debug(`>>> Entering convertFromReaction(reaction=${reaction})`);
		consoleObservableLogger.debug(`<<< Exiting convertFromReaction(reaction=${reaction})`);
		return {
			label: reaction.label || '',
			count: reaction.count || 0,
			iconPath: reaction.iconPath ? URI.revive(reaction.iconPath) : '',
			authorHasReacted: reaction.hasReacted || false,
			reactors: reaction.reactors?.map(reactor => ({ name: reactor }))
		};
	}

	function convertToCollapsibleState(kind: vscode.CommentThreadCollapsibleState | undefined): languages.CommentThreadCollapsibleState {
		if (kind !== undefined) {
			consoleObservableLogger.debug(`>>> Entering convertToCollapsibleState(kind=${kind})`);
			switch (kind) {
				case types.CommentThreadCollapsibleState.Expanded:
					return languages.CommentThreadCollapsibleState.Expanded;
				case types.CommentThreadCollapsibleState.Collapsed:
					return languages.CommentThreadCollapsibleState.Collapsed;
			consoleObservableLogger.debug(`<<< Exiting convertToCollapsibleState(kind=${kind})`);
			}
		}
		return languages.CommentThreadCollapsibleState.Collapsed;
	}

	function convertToState(kind: vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability } | undefined): languages.CommentThreadState {
		let resolvedKind: vscode.CommentThreadState | undefined;
		if (typeof kind === 'object') {
			consoleObservableLogger.debug(`>>> Entering convertToState(kind=${kind})`);
			consoleObservableLogger.debug(`<<< Exiting convertToState(kind=${kind})`);
			resolvedKind = kind.resolved;
		} else {
			resolvedKind = kind;
		}

		if (resolvedKind !== undefined) {
			switch (resolvedKind) {
				case types.CommentThreadState.Unresolved:
					return languages.CommentThreadState.Unresolved;
				case types.CommentThreadState.Resolved:
					return languages.CommentThreadState.Resolved;
			}
		}
		return languages.CommentThreadState.Unresolved;
	}

	function convertToRelevance(kind: vscode.CommentThreadState | { resolved?: vscode.CommentThreadState; applicability?: vscode.CommentThreadApplicability } | undefined): languages.CommentThreadApplicability {
		let applicabilityKind: vscode.CommentThreadApplicability | undefined = undefined;
		if (typeof kind === 'object') {
			consoleObservableLogger.debug(`>>> Entering convertToRelevance(kind=${kind})`);
			consoleObservableLogger.debug(`<<< Exiting convertToRelevance(kind=${kind})`);
			applicabilityKind = kind.applicability;
		}

		if (applicabilityKind !== undefined) {
			switch (applicabilityKind) {
				case types.CommentThreadApplicability.Current:
					return languages.CommentThreadApplicability.Current;
				case types.CommentThreadApplicability.Outdated:
					return languages.CommentThreadApplicability.Outdated;
			}
		}
		return languages.CommentThreadApplicability.Current;
	}

	return new ExtHostCommentsImpl();
}
